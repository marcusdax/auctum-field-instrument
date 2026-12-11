/**
 * Container Stuffing: load sealed lots, weigh, check, seal, print a QR.
 *
 * A lot may go in only if it was graded and sealed at intake and its newest
 * payment attestation is fair. For an EU shipment every lot must also be
 * linked to mapped plots. The mass balance is containerSeal.checkContainer.
 *
 * The QR carries the container's fingerprint, not its contents. Anyone with
 * the evidence file can check that the file and the QR belong together.
 */
import { appendRecord, canon, digestHex, merkleRoot, type EvidenceRecord } from "../field/chain";
import { checkContainer, type SealResult } from "./containerSeal";
import type { SealedIntake } from "./intakeQc";
import { latestAttest, type SealedAttest } from "./paymentAttest";

/* ---------- ISO 6346 container numbers ---------- */

const LETTER_VALUES: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++;
    out[ch] = v++;
  }
  return out;
})();

/** Check digit for the first 10 characters (owner code, category, serial). */
export function iso6346CheckDigit(first10: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = first10[i];
    const val = /\d/.test(ch) ? Number(ch) : LETTER_VALUES[ch];
    sum += val * 2 ** i;
  }
  return (sum % 11) % 10;
}

export function containerNumberProblem(raw: string): string | null {
  const s = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(s)) return "A container number is 4 letters (ending U, J or Z) and 7 digits, like CSQU3054383.";
  const expected = iso6346CheckDigit(s.slice(0, 10));
  if (Number(s[10]) !== expected) return `The last digit should be ${expected}. Re-read the number on the container door.`;
  return null;
}

/* ---------- stuffing ---------- */

export type LoadedLot = { lotId: string; bags: number; netKgPerBag: number };

export type StuffInput = {
  containerNo: string;
  sealNo: string;
  stuffedBy: string;
  euShipment: boolean;
  lots: LoadedLot[];
  bagTareKg: number;
  scaleKg: number;
  tolerancePct: number;
};

export type StuffFinding = { code: string; severity: "block" | "warn"; message: string; remedy: string };

export type StuffReview = { mass: SealResult; findings: StuffFinding[]; sealable: boolean };

export function reviewStuffing(input: StuffInput, intakes: SealedIntake[], attests: SealedAttest[]): StuffReview {
  const findings: StuffFinding[] = [];
  const cnProblem = containerNumberProblem(input.containerNo);
  if (cnProblem) findings.push({ code: "BAD_CONTAINER_NO", severity: "block", message: `Container number ${input.containerNo || "(empty)"} is not valid.`, remedy: cnProblem });
  if (!/^[A-Za-z0-9-]{4,20}$/.test(input.sealNo.trim())) {
    findings.push({ code: "NO_SEAL_NO", severity: "block", message: "No bolt-seal number.", remedy: "Enter the number printed on the bolt seal fitted to the door." });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(input.stuffedBy.trim())) {
    findings.push({ code: "BAD_CODE", severity: "block", message: "Your code is not a register code.", remedy: "Use your register code, not your name." });
  }

  const ids = new Set<string>();
  for (const lot of input.lots) {
    if (ids.has(lot.lotId)) findings.push({ code: "DUPLICATE_LOT", severity: "block", message: `${lot.lotId} is listed twice.`, remedy: "Combine the bags into one line." });
    ids.add(lot.lotId);
    const intake = intakes.find((i) => i.lotId === lot.lotId);
    if (!intake) {
      findings.push({ code: "NOT_GRADED", severity: "block", message: `${lot.lotId} has no sealed intake.`, remedy: "Weigh and grade the lot in Intake QC before loading it." });
      continue;
    }
    if (input.euShipment && !intake.euTraceable) {
      findings.push({
        code: "NOT_EU_TRACEABLE",
        severity: "block",
        message: `${lot.lotId} is not linked to mapped plots, so it cannot ship to the EU.`,
        remedy: "Take it off this container, or seal a new intake for it with its plot IDs.",
      });
    }
    const att = latestAttest(attests, lot.lotId);
    if (!att) {
      findings.push({ code: "NOT_ATTESTED", severity: "block", message: `${lot.lotId} has no payment attestation.`, remedy: "Record what each farmer was paid in Payment Attest." });
    } else if (!att.fair) {
      findings.push({
        code: "UNPAID_SHORTFALL",
        severity: "block",
        message: `${lot.lotId}: a farmer was paid below the floor or their share.`,
        remedy: "Pay the difference, then seal a new attestation for the lot with the new totals.",
      });
    }
    const loadedKg = lot.bags * lot.netKgPerBag;
    if (intake && loadedKg * 1000 > intake.netG) {
      findings.push({
        code: "MORE_THAN_RECEIVED",
        severity: "block",
        message: `${lot.lotId}: ${loadedKg.toLocaleString("en-US")} kg loaded but only ${(intake.netG / 1000).toLocaleString("en-US")} kg was received.`,
        remedy: "Recount the bags for this lot.",
      });
    }
  }

  const mass = checkContainer({ containerId: input.containerNo, lots: input.lots, bagTareKg: input.bagTareKg, scaleKg: input.scaleKg, tolerancePct: input.tolerancePct });
  if (mass.status === "blocked") findings.push({ code: "MASS_BALANCE", severity: "block", message: "The scale does not match the lots loaded.", remedy: mass.remedy ?? "Recount and reweigh." });

  return { mass, findings, sealable: findings.every((f) => f.severity !== "block") };
}

/** What the QR holds. Short field names keep the code small enough to scan on a dusty door. */
export type ContainerQr = { v: 1; c: string; s: string; r: string; n: number; t: string };

export type SealedContainer = {
  containerNo: string;
  sealNo: string;
  sealedAt: string;
  euShipment: boolean;
  lots: { lotId: string; bags: number; intakeRoot: string; attestRoot: string }[];
  mass: { expectedGrams: number; scaleGrams: number; differencePct: number; working: string[] };
  records: EvidenceRecord[];
  merkleRoot: string;
  qr: ContainerQr;
};

export async function sealContainer(
  input: StuffInput,
  intakes: SealedIntake[],
  attests: SealedAttest[],
  sealedAt: string,
): Promise<{ ok: true; sealed: SealedContainer } | { ok: false; findings: StuffFinding[] }> {
  const review = reviewStuffing(input, intakes, attests);
  if (!review.sealable) return { ok: false, findings: review.findings.filter((f) => f.severity === "block") };
  const containerNo = input.containerNo.replace(/\s/g, "").toUpperCase();
  const lots = input.lots.map((l) => ({
    lotId: l.lotId,
    bags: l.bags,
    intakeRoot: intakes.find((i) => i.lotId === l.lotId)!.merkleRoot,
    attestRoot: latestAttest(attests, l.lotId)!.merkleRoot,
  }));
  const stuff = await appendRecord(
    null,
    "CONTAINER_STUFF",
    {
      containerNo,
      sealNo: input.sealNo.trim(),
      stuffedBy: input.stuffedBy.trim(),
      euShipment: input.euShipment,
      lots: lots.map((l) => `${l.lotId}:${l.bags}`).join(","),
      lotRoots: lots.map((l) => `${l.intakeRoot}.${l.attestRoot}`).join(","),
      expectedGrams: review.mass.expectedGrams,
      scaleGrams: review.mass.scaleGrams,
      differencePct: review.mass.differencePct,
      tolerancePct: input.tolerancePct,
      workingSha256: await digestHex(canon(review.mass.working)),
    },
    sealedAt,
  );
  // The container's root covers its own record and every lot's intake and payment seals.
  const root = await merkleRoot([stuff.hash, ...lots.flatMap((l) => [l.intakeRoot, l.attestRoot])]);
  const seal = await appendRecord(stuff, "SEAL", { containerNo, merkleRoot: root, lotCount: lots.length }, sealedAt);
  return {
    ok: true,
    sealed: {
      containerNo,
      sealNo: input.sealNo.trim(),
      sealedAt,
      euShipment: input.euShipment,
      lots,
      mass: { expectedGrams: review.mass.expectedGrams, scaleGrams: review.mass.scaleGrams, differencePct: review.mass.differencePct, working: review.mass.working },
      records: [stuff, seal],
      merkleRoot: root,
      qr: { v: 1, c: containerNo, s: input.sealNo.trim(), r: root, n: lots.length, t: sealedAt },
    },
  };
}

export const qrText = (q: ContainerQr) => `AUCTUM1|${q.c}|${q.s}|${q.n}|${q.t}|${q.r}`;

export function parseQr(text: string): ContainerQr | null {
  const m = /^AUCTUM1\|([A-Z]{4}\d{7})\|([A-Za-z0-9-]{4,20})\|(\d+)\|([0-9T:.\-Z]+)\|([a-f0-9]{64})$/.exec(text.trim());
  return m ? { v: 1, c: m[1], s: m[2], n: Number(m[3]), t: m[4], r: m[5] } : null;
}

/**
 * Desk-side check: does this evidence file belong to this QR, and is it intact?
 * Recomputes every hash; trusts nothing in the file.
 */
export async function verifyContainer(qrRaw: string, file: SealedContainer): Promise<{ ok: boolean; reason: string }> {
  const qr = parseQr(qrRaw);
  if (!qr) return { ok: false, reason: "This is not an AUCTUM container code." };
  const [stuff, seal] = file.records;
  if (!stuff || !seal || stuff.kind !== "CONTAINER_STUFF" || seal.kind !== "SEAL") return { ok: false, reason: "The evidence file is incomplete." };
  if (stuff.prev !== "0".repeat(64) || seal.prev !== stuff.hash) return { ok: false, reason: "The records are not linked." };
  for (const r of file.records) {
    const h = await digestHex(canon({ seq: r.seq, kind: r.kind, at: r.at, body: r.body, prev: r.prev }));
    if (h !== r.hash) return { ok: false, reason: `Record ${r.seq} (${r.kind}) was changed after sealing.` };
  }
  const lotRoots = String(stuff.body.lotRoots).split(",").flatMap((p) => p.split("."));
  const root = await merkleRoot([stuff.hash, ...lotRoots]);
  if (root !== seal.body.merkleRoot) return { ok: false, reason: "The seal does not cover these records." };
  if (root !== qr.r) return { ok: false, reason: "The code on the container belongs to a different seal." };
  if (stuff.body.containerNo !== qr.c || stuff.body.sealNo !== qr.s) return { ok: false, reason: "Container or bolt-seal number does not match the code." };
  return { ok: true, reason: `Container ${qr.c}, bolt seal ${qr.s}: ${qr.n} ${qr.n === 1 ? "lot" : "lots"}, records intact and matching the code.` };
}
