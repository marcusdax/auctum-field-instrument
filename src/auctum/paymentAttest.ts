/**
 * Payment Attest: record what each farmer was paid for their share of a lot,
 * and check it against the $3.00/lb floor and the 80% pass-through.
 *
 * A shortfall is sealed as it is (fairness is never hidden). It is fixed by
 * paying the difference and sealing a new attestation for the lot with the
 * new totals; the newest attestation for a lot is the one that counts.
 */
import { appendRecord, merkleRoot, type EvidenceRecord } from "../field/chain";
import { checkLotPayment, toCents, centsText, type PassThroughFinding } from "./passThrough";

export type PaymentLine = {
  farmerRef: string;
  /** Coffee this farmer delivered into the lot, in whole grams. */
  grams: number;
  paidToFarmer: string;
  shareToFarmer: string;
  shareToCollector: string;
  /** Payment reference (transfer or receipt number). Not a bank account number. */
  receiptRef: string;
};

export type AttestInput = {
  lotId: string;
  attestedBy: string;
  /** From the lot's cupping; the floor applies to verified lots of 80+. */
  cupScore: number;
  verified: boolean;
  /** Weighed net of the lot at intake, if known, to check the lines add up. */
  lotNetG: number | null;
  lines: PaymentLine[];
};

export type AttestFinding = { code: string; severity: "block" | "warn" | "shortfall"; message: string; remedy: string };

export type AttestReview = {
  perLine: { farmerRef: string; working: string[]; findings: PassThroughFinding[]; floorApplies: boolean }[];
  findings: AttestFinding[];
  /** True when every farmer got the floor (where it applies) and their 80% share. */
  fair: boolean;
  sealable: boolean;
  totalPaid: string;
  totalGrams: number;
};

const isCode = (s: string) => /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(s.trim());
/** Long runs of digits look like account numbers; receipt refs should be short or mixed. */
export const looksLikeAccountNumber = (s: string) => /\d{9,}/.test(s.replace(/[\s-]/g, ""));

export function reviewAttest(a: AttestInput): AttestReview {
  const findings: AttestFinding[] = [];
  const perLine: AttestReview["perLine"] = [];
  for (const [label, v] of [["Lot", a.lotId], ["Your", a.attestedBy]] as const) {
    if (!isCode(v)) findings.push({ code: "BAD_CODE", severity: "block", message: `${label} code "${v}" is not a register code.`, remedy: "Use register codes, not names." });
  }
  if (a.lines.length === 0) findings.push({ code: "NO_LINES", severity: "block", message: "No farmer payments entered.", remedy: "Add a line for each farmer whose coffee is in this lot." });

  let totalCents = 0n;
  let totalGrams = 0;
  const seen = new Set<string>();
  a.lines.forEach((l, i) => {
    const n = i + 1;
    if (!isCode(l.farmerRef)) findings.push({ code: "BAD_CODE", severity: "block", message: `Line ${n}: farmer code "${l.farmerRef}" is not a register code.`, remedy: "Use the farmer's register code." });
    if (seen.has(l.farmerRef)) findings.push({ code: "DUPLICATE_FARMER", severity: "block", message: `Line ${n}: ${l.farmerRef} appears twice.`, remedy: "Combine the farmer's payments into one line." });
    seen.add(l.farmerRef);
    if (!l.receiptRef.trim()) findings.push({ code: "NO_RECEIPT", severity: "block", message: `Line ${n}: no payment reference.`, remedy: "Enter the transfer or receipt number." });
    else if (looksLikeAccountNumber(l.receiptRef)) {
      findings.push({
        code: "ACCOUNT_NUMBER",
        severity: "block",
        message: `Line ${n}: the payment reference looks like a bank account number.`,
        remedy: "Enter the transfer or receipt reference, not account details.",
      });
    }
    if (!Number.isInteger(l.grams) || l.grams <= 0) {
      findings.push({ code: "BAD_WEIGHT", severity: "block", message: `Line ${n}: weight is missing.`, remedy: "Enter the weight this farmer delivered." });
      return;
    }
    try {
      const r = checkLotPayment({
        lotId: a.lotId,
        grams: BigInt(l.grams),
        cupScore: a.cupScore,
        verified: a.verified,
        paidToFarmer: l.paidToFarmer,
        shareToFarmer: l.shareToFarmer,
        shareToCollector: l.shareToCollector,
      });
      perLine.push({ farmerRef: l.farmerRef, working: r.working, findings: r.findings, floorApplies: r.floorApplies });
      for (const f of r.findings) findings.push({ code: f.code, severity: "shortfall", message: `${l.farmerRef}: ${f.message}`, remedy: f.remedy });
      totalCents += toCents(l.paidToFarmer) + toCents(l.shareToFarmer);
      totalGrams += l.grams;
    } catch (err) {
      findings.push({ code: "BAD_AMOUNT", severity: "block", message: `Line ${n}: ${err instanceof Error ? err.message : String(err)}`, remedy: "Enter dollars and cents, like 1234.50." });
    }
  });

  if (a.lotNetG !== null && a.lotNetG > 0 && totalGrams > 0 && totalGrams !== a.lotNetG) {
    const diff = totalGrams - a.lotNetG;
    findings.push({
      code: "LINES_DONT_ADD_UP",
      severity: "warn",
      message: `Farmers' weights add up to ${(totalGrams / 1000).toLocaleString("en-US")} kg; the lot weighed ${(a.lotNetG / 1000).toLocaleString("en-US")} kg at intake (${diff > 0 ? "+" : "−"}${(Math.abs(diff) / 1000).toLocaleString("en-US")} kg).`,
      remedy: "Check for a missing farmer or a wrong weight. A farmer's floor is worked out from their own weight.",
    });
  }

  return {
    perLine,
    findings,
    fair: !findings.some((f) => f.severity === "shortfall"),
    sealable: !findings.some((f) => f.severity === "block"),
    totalPaid: centsText(totalCents),
    totalGrams,
  };
}

export type SealedAttest = {
  lotId: string;
  sealedAt: string;
  fair: boolean;
  totalPaid: string;
  farmers: number;
  shortfalls: string[];
  records: EvidenceRecord[];
  merkleRoot: string;
};

export async function sealAttest(a: AttestInput, sealedAt: string): Promise<{ ok: true; sealed: SealedAttest } | { ok: false; findings: AttestFinding[] }> {
  const review = reviewAttest(a);
  if (!review.sealable) return { ok: false, findings: review.findings.filter((f) => f.severity === "block") };
  const records: EvidenceRecord[] = [];
  let prev: EvidenceRecord | null = null;
  for (const l of a.lines) {
    const line = review.perLine.find((p) => p.farmerRef === l.farmerRef)!;
    prev = await appendRecord(
      prev,
      "PAYMENT_ATTEST",
      {
        lotId: a.lotId,
        attestedBy: a.attestedBy,
        farmerRef: l.farmerRef,
        grams: l.grams,
        cupScore: a.cupScore,
        verified: a.verified,
        paidToFarmer: l.paidToFarmer,
        shareToFarmer: l.shareToFarmer,
        shareToCollector: l.shareToCollector,
        receiptRef: l.receiptRef.trim(),
        floorApplies: line.floorApplies,
        shortfalls: line.findings.map((f) => f.code).join(","),
      },
      sealedAt,
    );
    records.push(prev);
  }
  const root = await merkleRoot(records.map((r) => r.hash));
  records.push(await appendRecord(prev, "SEAL", { lotId: a.lotId, merkleRoot: root, recordCount: records.length, fair: review.fair }, sealedAt));
  return {
    ok: true,
    sealed: {
      lotId: a.lotId,
      sealedAt,
      fair: review.fair,
      totalPaid: review.totalPaid,
      farmers: a.lines.length,
      shortfalls: review.findings.filter((f) => f.severity === "shortfall").map((f) => f.message),
      records,
      merkleRoot: root,
    },
  };
}

/** The attestation that counts for a lot: the newest one. */
export function latestAttest(all: SealedAttest[], lotId: string): SealedAttest | null {
  return all.filter((a) => a.lotId === lotId).sort((x, y) => y.sealedAt.localeCompare(x.sealedAt))[0] ?? null;
}
