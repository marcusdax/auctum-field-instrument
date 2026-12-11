/**
 * Evidence chain core: canonical JSON, SHA-256, hash-linked records and
 * Merkle roots. Inherited from Fieldwright; the roof-survey bundle builders
 * now live in legacy/field/chain.ts.
 */

export type RecordKind =
  | "CONSENT" | "CAPTURE" | "PHOTO" | "VOICE_FINDING" | "ATTEST" | "CORRECTION" | "CUSTODY" | "SEAL"
  // AUCTUM field kinds (see docs/ARCHITECTURE.md §3)
  | "PLOT_WALK" | "HARVEST" | "INTAKE_QC" | "AUDIT_FINDING" | "PAYMENT_ATTEST" | "CONTAINER_STUFF";

export type EvidenceRecord = {
  seq: number;
  kind: RecordKind;
  at: string;
  body: Record<string, string | number | boolean>;
  prev: string;
  hash: string;
};

export function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canon(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canon(obj[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function digestHex(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This session has no Web Crypto digest. Open the instrument in a secure context.");
  }
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function digestBytesHex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This session has no Web Crypto digest. Open the instrument in a secure context.");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const buf = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function appendRecord(
  prev: EvidenceRecord | null,
  kind: RecordKind,
  body: Record<string, string | number | boolean>,
  at: string,
): Promise<EvidenceRecord> {
  const seq = prev ? prev.seq + 1 : 1;
  const previous = prev?.hash ?? "0".repeat(64);
  const hash = await digestHex(canon({ seq, kind, at, body, prev: previous }));
  return { seq, kind, at, body, prev: previous, hash };
}

export async function merkleRoot(hashes: string[]): Promise<string> {
  if (hashes.length === 0) return "0".repeat(64);
  let level = hashes.slice();
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i] ?? "";
      const right = level[i + 1] ?? left;
      next.push(await digestHex(left + right));
    }
    level = next;
  }
  return level[0] ?? "0".repeat(64);
}

export async function verifyChain(records: EvidenceRecord[]): Promise<{ ok: boolean; reason: string; failedSeq?: number }> {
  let prev = "0".repeat(64);
  for (const rec of records) {
    if (rec.prev !== prev) {
      return { ok: false, reason: `Record ${rec.seq} (${rec.kind}) points at the wrong parent.`, failedSeq: rec.seq };
    }
    const hash = await digestHex(canon({ seq: rec.seq, kind: rec.kind, at: rec.at, body: rec.body, prev: rec.prev }));
    if (hash !== rec.hash) {
      return { ok: false, reason: `Record ${rec.seq} (${rec.kind}) hash does not match its body.`, failedSeq: rec.seq };
    }
    prev = rec.hash;
  }
  const root = await merkleRoot(records.map((r) => r.hash));
  return { ok: true, reason: `Chain intact (${records.length} records). Merkle ${root.slice(0, 16)}.` };
}

export function downloadTextFile(filename: string, content: string, mime: string) {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
  downloadBlobFile(filename, blob);
}

export function downloadBlobFile(filename: string, blob: Blob) {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
