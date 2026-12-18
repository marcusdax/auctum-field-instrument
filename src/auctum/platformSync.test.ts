import test from "node:test";
import assert from "node:assert/strict";
import { MemoryBlobStore, MemoryKeyProvider, Vault } from "./vault";
import { addFix, CONSENT_SCRIPT_VERSION, newDraft, practiceFixes, sealPlotWalk, type PlotDraft } from "./plotWalk";
import {
  base64Url,
  platformPlotPayload,
  canonicalJson,
  forgetLink,
  heartbeat,
  loadLink,
  pairWithPlatform,
  readPairingInput,
  saveLink,
  sendPackets,
  sha256Hex,
  type PlatformLink,
} from "./platformSync";

// Same vector as the platform's scripts/fieldSync.test.ts: both sides must hash identically.
const VECTOR = { b: [3, { z: 1, a: "é" }], a: null, n: 1.5, s: "PLOT-261218-AB12" };
const VECTOR_CANON = '{"a":null,"b":[3,{"a":"é","z":1}],"n":1.5,"s":"PLOT-261218-AB12"}';

test("canonical JSON matches the platform's shared vector", () => {
  assert.equal(canonicalJson(VECTOR), VECTOR_CANON);
});

test("pairing input: typed code, scanned QR, nothing else", () => {
  assert.deepEqual(readPairingInput(" auct-7kq2-m9xd "), { code: "AUCT-7KQ2-M9XD", expiresAt: null });
  assert.equal(readPairingInput("auctum://pair?v=1&c=AUCT-7KQ2-M9XD&exp=2026-12-18T15:00:00Z")?.code, "AUCT-7KQ2-M9XD");
  assert.equal(readPairingInput("https://example.com/?c=AUCT-7KQ2-M9XD"), null);
  assert.equal(readPairingInput("AUCT-7KQ2-M9XU"), null);
});

/** A stand-in for the platform's field-sync function: checks hashes and signatures the same way. */
function fakePlatform() {
  const devices = new Map<string, { publicKey: string | null; revoked: boolean; modes: string[] }>();
  const stored = new Map<string, string>();
  const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}"));
    const token = new Headers(init?.headers).get("x-auctum-device-token");
    if (url.endsWith("/pair")) {
      if (body.pairingCode !== "AUCT-7KQ2-M9XD") return respond(404, { ok: false, code: "PAIRING_CODE_UNKNOWN", reason: "Not found.", remedy: "Ask again." });
      devices.set("tok-" + body.deviceId, { publicKey: body.publicKeyEd25519, revoked: false, modes: ["PLOT_WALK", "HARVEST", "INTAKE_QC"] });
      return respond(201, { ok: true, deviceId: body.deviceId, deviceToken: "tok-" + body.deviceId, actorRole: "collector", allowedModes: ["PLOT_WALK", "HARVEST", "INTAKE_QC"], regionShard: "vn-central-highlands", label: body.label });
    }
    const d = token ? devices.get(token) : undefined;
    if (!d) return respond(401, { ok: false, code: "DEVICE_TOKEN_UNKNOWN", reason: "Unknown.", remedy: "Pair again." });
    if (d.revoked) return respond(403, { ok: false, code: "DEVICE_REVOKED", reason: "Revoked.", remedy: "Ask the desk.", revoked: true });
    if (url.endsWith("/packets")) {
      const results = [];
      for (const p of body.packets) {
        if ((await sha256Hex(canonicalJson(p.payload))) !== p.payloadSha256) {
          results.push({ idempotencyKey: p.idempotencyKey, status: "rejected", code: "PAYLOAD_HASH_MISMATCH", reason: "x", remedy: "y" });
          continue;
        }
        if (p.signatureEd25519) {
          const key = await crypto.subtle.importKey("raw", decode(d.publicKey!), { name: "Ed25519" }, false, ["verify"]);
          const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, decode(p.signatureEd25519), new TextEncoder().encode(p.payloadSha256));
          if (!ok) {
            results.push({ idempotencyKey: p.idempotencyKey, status: "rejected", code: "SIGNATURE_MISMATCH", reason: "x", remedy: "y" });
            continue;
          }
        }
        const prior = stored.get(p.idempotencyKey);
        stored.set(p.idempotencyKey, p.payloadSha256);
        results.push({ idempotencyKey: p.idempotencyKey, status: prior ? "replayed" : "accepted" });
      }
      return respond(200, { ok: true, results });
    }
    if (url.endsWith("/heartbeat")) return respond(200, { ok: true, inbox: [{ id: "00000000-0000-4000-8000-000000000001", topic: "register.updated.v1", payload: {}, payloadSha256: "0".repeat(64), createdAt: "" }], allowedModes: d.modes });
    if (url.endsWith("/inbox/ack")) return respond(200, { ok: true });
    return respond(404, {});
  }) as typeof fetch;
  return { impl, devices, stored };
}

test("pair, then send signed records the platform verifies; resend is a replay", async () => {
  const platform = fakePlatform();
  const paired = await pairWithPlatform({ input: "AUCT-7KQ2-M9XD", label: "Phone 1", appVersion: "0.8.0", endpoint: "https://p/field-sync", fetchImpl: platform.impl });
  assert.equal(paired.ok, true);
  if (!paired.ok) return;
  assert.deepEqual(paired.link.allowedModes, ["PLOT_WALK", "HARVEST", "INTAKE_QC"]);
  assert.ok(paired.link.signingKeyJwk, "Ed25519 key made on the phone");
  assert.equal(platform.devices.get(paired.link.deviceToken)?.publicKey?.length, 43);

  const plot = { idempotencyKey: "PLOT-261218-AB12", kind: "plot_walk" as const, capturedAt: new Date().toISOString(), payload: { plotId: "PLOT-261218-AB12", areaHa: 1.24 } };
  const first = await sendPackets(paired.link, [plot], platform.impl);
  assert.deepEqual(first.ok && first.results.map((r) => r.status), ["accepted"]);
  const again = await sendPackets(paired.link, [plot], platform.impl);
  assert.deepEqual(again.ok && again.results.map((r) => r.status), ["replayed"]);

  const hb = await heartbeat(paired.link, { outboxPendingCount: 0, appVersion: "0.8.0" }, platform.impl);
  assert.equal(hb.ok && hb.inbox[0].topic, "register.updated.v1");
});

test("a wrong code, an expired QR and a revoked handset each come back with code, reason, remedy", async () => {
  const platform = fakePlatform();
  const wrong = await pairWithPlatform({ input: "AUCT-0000-0000", label: "x", appVersion: "0.8.0", endpoint: "https://p/field-sync", fetchImpl: platform.impl });
  assert.equal(!wrong.ok && wrong.blocked.code, "PAIRING_CODE_UNKNOWN");

  const expired = await pairWithPlatform({ input: "auctum://pair?c=AUCT-7KQ2-M9XD&exp=2020-01-01T00:00:00Z", label: "x", appVersion: "0.8.0", fetchImpl: platform.impl });
  assert.equal(!expired.ok && expired.blocked.code, "PAIRING_CODE_EXPIRED");

  const paired = await pairWithPlatform({ input: "AUCT-7KQ2-M9XD", label: "x", appVersion: "0.8.0", endpoint: "https://p/field-sync", fetchImpl: platform.impl });
  assert.ok(paired.ok);
  if (!paired.ok) return;
  platform.devices.get(paired.link.deviceToken)!.revoked = true;
  const sent = await sendPackets(paired.link, [{ idempotencyKey: "PLOT-1234", kind: "plot_walk", capturedAt: new Date().toISOString(), payload: {} }], platform.impl);
  assert.equal(!sent.ok && sent.revoked, true);
  assert.ok(!sent.ok && sent.blocked.reason && sent.blocked.remedy);
});

test("offline: nothing is lost, the app is told plainly", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  const r = await pairWithPlatform({ input: "AUCT-7KQ2-M9XD", label: "x", appVersion: "0.8.0", fetchImpl: down });
  assert.equal(!r.ok && r.blocked.code, "PLATFORM_UNREACHABLE");
});

test("the link (token and private key) is stored only in the encrypted vault", async () => {
  const blobs = new MemoryBlobStore();
  const vault = new Vault(new MemoryKeyProvider(), blobs);
  const link: PlatformLink = {
    deviceId: "d", deviceToken: "SECRET-TOKEN-VALUE", actorRole: "collector", allowedModes: ["PLOT_WALK"], regionShard: "vn",
    label: "x", pairedAt: "", endpoint: "https://p", signingKeyJwk: { kty: "OKP", crv: "Ed25519", d: "PRIVATE-PART", x: "pub" },
  };
  await saveLink(vault, link);
  for (const v of blobs.data.values()) assert.doesNotMatch(v, /SECRET-TOKEN-VALUE|PRIVATE-PART/);
  assert.deepEqual(await loadLink(vault), link);
  await forgetLink(vault);
  assert.equal(await loadLink(vault), null);
  assert.equal(base64Url(new Uint8Array([251, 255])), "-_8");
});

test("a sealed plot goes to the platform without its raw GPS polygon", async () => {
  const center = { lat: 12.666731, lon: 108.037219 };
  const draft: PlotDraft = {
    ...newDraft("PLOT-1"),
    consent: { farmerRef: "FR-0042", collectorRef: "COL-07", method: "spoken", language: "vi", scriptVersion: CONSENT_SCRIPT_VERSION, consentedAt: "2026-12-11T00:58:00Z" },
    declaredAreaHa: 1,
  };
  const walked = practiceFixes(center, 100, new Date("2026-12-11T01:00:00Z")).reduce((d, f) => addFix(d, f).draft, draft);
  const out = await sealPlotWalk(walked, [], "2026-12-11T02:00:00Z");
  assert.ok(out.ok);
  if (!out.ok) return;
  const text = JSON.stringify(platformPlotPayload(out.sealed));
  assert.doesNotMatch(text, /12\.66|108\.03/, "no coordinates");
  assert.match(text, new RegExp(out.sealed.geometrySha256), "the geometry hash goes instead");
  assert.match(text, /FR-0042/);
  assert.equal(JSON.parse(text).records.length, 3);
});
