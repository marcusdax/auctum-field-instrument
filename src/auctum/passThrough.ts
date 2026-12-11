/**
 * Floor and pass-through checks for one lot.
 *
 * Money is handled as decimal strings and integer cents (BigInt): no floats
 * touch a payment. House rules:
 *  - the $3.00/lb floor applies to verified lots scoring 80 points or more;
 *  - at least 80% of each share dollar reaches the named farmer; a collector
 *    keeps at most 20%;
 *  - rounding always favours the farmer (floor amounts round UP to the cent).
 */

export const FLOOR_CENTS_PER_LB = 300n;
export const FLOOR_MIN_SCORE = 80;
export const MIN_FARMER_SHARE_BPS = 8000n; // 80.00%

/** Pounds per kilogram, scaled by 1e11: 2.20462262185 lb/kg. */
const LB_PER_KG_E11 = 220462262185n;

export function toCents(amount: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`"${amount}" is not a dollar amount like 1234.56.`);
  const whole = BigInt(m[1]);
  const frac = BigInt((m[2] ?? "").padEnd(2, "0"));
  return whole * 100n + frac;
}

export function centsText(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = (abs / 100n).toLocaleString("en-US");
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "−" : ""}$${whole}.${frac}`;
}

/** Floor owed for a weight in grams, rounded up to the cent. */
export function floorCents(grams: bigint): bigint {
  // cents = grams/1000 kg × 2.20462262185 lb/kg × 300 c/lb
  const numerator = grams * LB_PER_KG_E11 * FLOOR_CENTS_PER_LB;
  const denominator = 1000n * 100_000_000_000n;
  return (numerator + denominator - 1n) / denominator;
}

export type LotPayment = {
  lotId: string;
  grams: bigint;
  cupScore: number;
  verified: boolean;
  /** Base payment to the farmer, dollars as a string. */
  paidToFarmer: string;
  /** Share-of-upside dollars paid on this lot, split by recipient. */
  shareToFarmer: string;
  shareToCollector: string;
};

export type PassThroughFinding = { code: "FLOOR_SHORT" | "SHARE_SHORT"; message: string; remedy: string };

export type PassThroughResult = {
  lotId: string;
  floorApplies: boolean;
  ok: boolean;
  working: string[];
  findings: PassThroughFinding[];
};

export function checkLotPayment(p: LotPayment): PassThroughResult {
  const working: string[] = [];
  const findings: PassThroughFinding[] = [];

  const floorApplies = p.verified && p.cupScore >= FLOOR_MIN_SCORE;
  const paid = toCents(p.paidToFarmer);
  if (floorApplies) {
    const owed = floorCents(p.grams);
    working.push(
      `Floor: ${(Number(p.grams) / 1000).toLocaleString("en-US")} kg × 2.20462 lb/kg × $3.00/lb = ${centsText(owed)} (rounded up)`,
    );
    working.push(`Paid to farmer: ${centsText(paid)}`);
    if (paid < owed) {
      findings.push({
        code: "FLOOR_SHORT",
        message: `Farmer paid ${centsText(owed - paid)} below the floor on lot ${p.lotId}.`,
        remedy: `Pay the farmer the ${centsText(owed - paid)} difference before the lot is offered.`,
      });
    }
  } else {
    working.push(
      `Floor not applied: ${p.verified ? "" : "lot not verified; "}${p.cupScore < FLOOR_MIN_SCORE ? `score ${p.cupScore} under ${FLOOR_MIN_SCORE}` : ""}`.trim(),
    );
  }

  const toFarmer = toCents(p.shareToFarmer);
  const toCollector = toCents(p.shareToCollector);
  const total = toFarmer + toCollector;
  if (total > 0n) {
    const bps = (toFarmer * 10_000n) / total;
    working.push(
      `Share: ${centsText(toFarmer)} farmer + ${centsText(toCollector)} collector = ${centsText(total)}; farmer ${(Number(bps) / 100).toFixed(2)}%`,
    );
    if (bps < MIN_FARMER_SHARE_BPS) {
      const need = (total * MIN_FARMER_SHARE_BPS + 9_999n) / 10_000n;
      findings.push({
        code: "SHARE_SHORT",
        message: `Farmer received ${(Number(bps) / 100).toFixed(2)}% of the share on lot ${p.lotId}; at least 80% is required.`,
        remedy: `Move ${centsText(need - toFarmer)} from the collector's share to the farmer.`,
      });
    }
  }

  return { lotId: p.lotId, floorApplies, ok: findings.length === 0, working, findings };
}
