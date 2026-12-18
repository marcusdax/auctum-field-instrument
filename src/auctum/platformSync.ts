/**
 * Link this handset to the AUCTUM platform and send sealed records to it (Phase 1 · Connect).
 *
 * The desk issues a single-use code (AUCT-XXXX-XXXX, or its auctum://pair QR). Pairing sends the
 * code, a fresh device id and this handset's Ed25519 public key to the platform's field-sync
 * function and gets back a device token. The token and the private key live only in the encrypted
 * vault. Records are sent as packets: canonical JSON, its SHA-256, and an Ed25519 signature over
 * that hash. The platform stores them insert-only; resending the same packet is harmless.
 *
 * The canonical JSON here must match the platform's (supabase/functions/_shared/field-sync-core.ts);
 * platformSync.test.ts checks the shared test vector.
 */
import type { Vault } from "./vault";
import type { SealedPlot } from "./plotWalk";

export const LINK_SLOT = "platform-link";
export const DEFAULT_FIELD_SYNC_URL = "https://mgibqeyjobhbuepxnoam.supabase.co/functions/v1/field-sync";

export type PlatformLink = {
  deviceId: string;
  deviceToken: string;
  actorRole: string;
  allowedModes: string[];
  regionShard: string;
  label: string;
  pairedAt: string;
  endpoint: string;
  /** Ed25519 private key as JWK; null when this WebView has no Ed25519 (packets go unsigned). */
  signingKeyJwk: JsonWebKey | null;
};

export type Blocked = { code: string; reason: string; remedy: string };
export type PacketKind = "plot_walk" | "harvest_log" | "intake_qc" | "audio_memo" | "tool_action";
export type OutgoingPacket = {
  idempotencyKey: string;
  kind: PacketKind;
  capturedAt: string;
  payload: unknown;
  merkleRoot?: string | null;
};
export type PacketResult =
  | { idempotencyKey: string; status: "accepted" | "replayed" }
  | ({ idempotencyKey: string | null; status: "rejected" } & Blocked);

type Fetch = typeof fetch;

const PAIR_CODE = /^AUCT-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** Same rules as the platform: object keys sorted at every level, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function base64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A typed code or a scanned/pasted auctum://pair URI → the code, or null. */
export function readPairingInput(input: string): { code: string; expiresAt: string | null } | null {
  const t = String(input ?? "").trim();
  if (PAIR_CODE.test(t.toUpperCase())) return { code: t.toUpperCase(), expiresAt: null };
  const m = t.match(/^auctum:\/\/pair\?(.*)$/i);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const code = (q.get("c") ?? "").trim().toUpperCase();
  return PAIR_CODE.test(code) ? { code, expiresAt: q.get("exp") } : null;
}

async function makeSigningKey(): Promise<{ publicKey: string; jwk: JsonWebKey } | null> {
  try {
    const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    return { publicKey: base64Url(raw), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey) };
  } catch {
    return null; // older WebView without Ed25519: pair anyway, packets go unsigned
  }
}

async function sign(jwk: JsonWebKey, payloadSha256: string): Promise<string | null> {
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["sign"]);
    return base64Url(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(payloadSha256))));
  } catch {
    return null;
  }
}

const offline = (): Blocked => ({
  code: "PLATFORM_UNREACHABLE",
  reason: "The AUCTUM platform could not be reached.",
  remedy: "Records stay on the phone. Sync again when you have signal.",
});

async function post(f: Fetch, url: string, body: unknown, token?: string): Promise<{ status: number; json: Record<string, unknown> } | null> {
  try {
    const res = await f(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "x-auctum-device-token": token } : {}) },
      body: JSON.stringify(body),
    });
    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      // non-JSON reply: treated as a failure below
    }
    return { status: res.status, json };
  } catch {
    return null;
  }
}

const asBlocked = (j: Record<string, unknown>, fallback: Blocked): Blocked =>
  typeof j.code === "string" && typeof j.reason === "string" && typeof j.remedy === "string"
    ? { code: j.code, reason: j.reason, remedy: j.remedy }
    : fallback;

export async function pairWithPlatform(opts: {
  input: string;
  label: string;
  appVersion: string;
  endpoint?: string;
  fetchImpl?: Fetch;
  now?: number;
}): Promise<{ ok: true; link: PlatformLink } | { ok: false; blocked: Blocked }> {
  const parsed = readPairingInput(opts.input);
  if (!parsed) {
    return { ok: false, blocked: { code: "PAIRING_CODE_FORMAT", reason: "That is not a pairing code.", remedy: "Type it exactly as the desk shows it, like AUCT-7KQ2-M9XD, or scan its QR code." } };
  }
  if (parsed.expiresAt && Date.parse(parsed.expiresAt) < (opts.now ?? Date.now())) {
    return { ok: false, blocked: { code: "PAIRING_CODE_EXPIRED", reason: "That pairing code has expired.", remedy: "Ask the desk for a new code; codes last 15 minutes." } };
  }
  const endpoint = (opts.endpoint ?? DEFAULT_FIELD_SYNC_URL).replace(/\/$/, "");
  const key = await makeSigningKey();
  const deviceId = crypto.randomUUID();
  const r = await post(opts.fetchImpl ?? fetch, `${endpoint}/pair`, {
    pairingCode: parsed.code,
    deviceId,
    label: opts.label.trim().slice(0, 80) || "AUCTUM Field handset",
    publicKeyEd25519: key?.publicKey ?? null,
    keyAttestationLevel: key ? "webcrypto" : "software",
    appVersion: opts.appVersion,
  });
  if (!r) return { ok: false, blocked: offline() };
  if (r.status !== 201 || typeof r.json.deviceToken !== "string") {
    return { ok: false, blocked: asBlocked(r.json, { code: "PAIR_FAILED", reason: "The platform did not accept this code.", remedy: "Ask the desk for a new code and try again." }) };
  }
  return {
    ok: true,
    link: {
      deviceId: String(r.json.deviceId ?? deviceId),
      deviceToken: r.json.deviceToken,
      actorRole: String(r.json.actorRole ?? ""),
      allowedModes: Array.isArray(r.json.allowedModes) ? (r.json.allowedModes as string[]) : [],
      regionShard: String(r.json.regionShard ?? ""),
      label: String(r.json.label ?? opts.label),
      pairedAt: String(r.json.pairedAt ?? new Date().toISOString()),
      endpoint,
      signingKeyJwk: key?.jwk ?? null,
    },
  };
}

/** Hash and sign a record for sending. */
export async function buildPacket(link: PlatformLink, p: OutgoingPacket) {
  const payloadSha256 = await sha256Hex(canonicalJson(p.payload));
  const signatureEd25519 = link.signingKeyJwk ? await sign(link.signingKeyJwk, payloadSha256) : null;
  return { ...p, merkleRoot: p.merkleRoot ?? null, payloadSha256, signatureEd25519 };
}

export async function sendPackets(
  link: PlatformLink,
  packets: OutgoingPacket[],
  fetchImpl: Fetch = fetch,
): Promise<{ ok: true; results: PacketResult[] } | { ok: false; blocked: Blocked; revoked: boolean }> {
  const results: PacketResult[] = [];
  for (let i = 0; i < packets.length; i += 25) {
    const batch = await Promise.all(packets.slice(i, i + 25).map((p) => buildPacket(link, p)));
    const r = await post(fetchImpl, `${link.endpoint}/packets`, { packets: batch }, link.deviceToken);
    if (!r) return { ok: false, blocked: offline(), revoked: false };
    if (r.status !== 200 || !Array.isArray(r.json.results)) {
      return {
        ok: false,
        revoked: r.json.revoked === true || r.json.code === "DEVICE_REVOKED",
        blocked: asBlocked(r.json, { code: "SYNC_FAILED", reason: "The platform did not accept the records.", remedy: "Records stay on the phone; try again later." }),
      };
    }
    results.push(...(r.json.results as PacketResult[]));
  }
  return { ok: true, results };
}

export type InboxMessage = { id: string; topic: string; payload: unknown; payloadSha256: string; createdAt: string };

export async function heartbeat(
  link: PlatformLink,
  fields: { latencyMs?: number; outboxPendingCount: number; appVersion: string },
  fetchImpl: Fetch = fetch,
): Promise<{ ok: true; inbox: InboxMessage[]; allowedModes: string[] } | { ok: false; blocked: Blocked; revoked: boolean }> {
  const r = await post(fetchImpl, `${link.endpoint}/heartbeat`, fields, link.deviceToken);
  if (!r) return { ok: false, blocked: offline(), revoked: false };
  if (r.status !== 200) {
    return {
      ok: false,
      revoked: r.json.revoked === true || r.json.code === "DEVICE_REVOKED",
      blocked: asBlocked(r.json, { code: "HEARTBEAT_FAILED", reason: "The platform did not answer the check-in.", remedy: "Try again later." }),
    };
  }
  const inbox = Array.isArray(r.json.inbox) ? (r.json.inbox as InboxMessage[]) : [];
  if (inbox.length) await post(fetchImpl, `${link.endpoint}/inbox/ack`, { ids: inbox.map((m) => m.id) }, link.deviceToken);
  return { ok: true, inbox, allowedModes: Array.isArray(r.json.allowedModes) ? (r.json.allowedModes as string[]) : link.allowedModes };
}

export async function loadLink(vault: Vault): Promise<PlatformLink | null> {
  const r = await vault.read<PlatformLink>(LINK_SLOT);
  return r.status === "ok" ? r.value : null;
}

export function saveLink(vault: Vault, link: PlatformLink): Promise<void> {
  return vault.write(LINK_SLOT, link);
}

export function forgetLink(vault: Vault): Promise<void> {
  return vault.remove(LINK_SLOT);
}

/**
 * What a sealed plot sends to the platform: the evidence chain, hashes and areas, never the raw
 * GPS polygon (plot.geometry, geojson). Same fields as the Firestore upload. Raw coordinates stay
 * in the phone's vault until AUCTUM decides where EUDR polygons are stored (house rule 7).
 */
export function platformPlotPayload(sealed: SealedPlot) {
  return {
    plotId: sealed.plotId,
    farmerRef: sealed.farmerRef,
    mode: sealed.plot.geometry.kind,
    sealedAt: sealed.sealedAt,
    geometrySha256: sealed.geometrySha256,
    merkleRoot: sealed.merkleRoot,
    measuredAreaHa: sealed.measuredAreaHa,
    declaredAreaHa: sealed.plot.declaredAreaHa,
    warnings: sealed.warnings.slice(0, 20),
    records: sealed.records,
  };
}
