/**
 * Container Seal: no seal until the weights balance.
 *
 * All arithmetic runs in integer grams so a long container never drifts.
 * The result carries its working line by line (house rule: arithmetic is
 * rendered as working, never collapsed to a total).
 */

export type StuffedLot = {
  lotId: string;
  bags: number;
  /** Net coffee per bag, in kilograms, as recorded at intake. */
  netKgPerBag: number;
};

export type SealInput = {
  containerId: string;
  lots: StuffedLot[];
  /** Weight of one empty bag, in kilograms. */
  bagTareKg: number;
  /** Cargo weight read from the scale, in kilograms. */
  scaleKg: number;
  /** Allowed difference as a percentage of expected cargo, e.g. 0.5. */
  tolerancePct: number;
};

export type SealResult = {
  status: "sealable" | "blocked";
  expectedGrams: number;
  scaleGrams: number;
  differenceGrams: number;
  /** Difference as a percentage of expected cargo, rounded to two places. */
  differencePct: number;
  working: string[];
  remedy: string | null;
};

const g = (kg: number) => Math.round(kg * 1000);
const kgText = (grams: number) =>
  (grams / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });

export function checkContainer(input: SealInput): SealResult {
  if (input.lots.length === 0) {
    return {
      status: "blocked",
      expectedGrams: 0,
      scaleGrams: g(input.scaleKg),
      differenceGrams: 0,
      differencePct: 0,
      working: ["No lots scanned into the container."],
      remedy: "Scan each lot's bag tags before weighing the container.",
    };
  }

  const working: string[] = [];
  let netGrams = 0;
  let bags = 0;
  for (const lot of input.lots) {
    const lotGrams = lot.bags * g(lot.netKgPerBag);
    netGrams += lotGrams;
    bags += lot.bags;
    working.push(`${lot.lotId}: ${lot.bags} × ${kgText(g(lot.netKgPerBag))} kg = ${kgText(lotGrams)} kg`);
  }
  const tareGrams = bags * g(input.bagTareKg);
  const expectedGrams = netGrams + tareGrams;
  const scaleGrams = g(input.scaleKg);
  const differenceGrams = scaleGrams - expectedGrams;
  const differencePct = Math.round((Math.abs(differenceGrams) / expectedGrams) * 10_000) / 100;

  working.push(`Net coffee: ${kgText(netGrams)} kg`);
  working.push(`Bags: ${bags} × ${kgText(g(input.bagTareKg))} kg = ${kgText(tareGrams)} kg`);
  working.push(`Expected cargo: ${kgText(netGrams)} + ${kgText(tareGrams)} = ${kgText(expectedGrams)} kg`);
  working.push(`Scale reading: ${kgText(scaleGrams)} kg`);
  const sign = differenceGrams >= 0 ? "+" : "−";
  working.push(
    `Difference: ${sign}${kgText(Math.abs(differenceGrams))} kg = ${differencePct}% (tolerance ${input.tolerancePct}%)`,
  );

  const within = differencePct <= input.tolerancePct;
  return {
    status: within ? "sealable" : "blocked",
    expectedGrams,
    scaleGrams,
    differenceGrams,
    differencePct,
    working,
    remedy: within
      ? null
      : differenceGrams > 0
        ? "The container is heavier than its lots: check for an unscanned lot or a wet lot, then reweigh."
        : "The container is lighter than its lots: check for a lot scanned but not loaded, then recount bags.",
  };
}
