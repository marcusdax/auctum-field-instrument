/**
 * Intake QC: weigh a lot on arrival, check moisture, grade a 350 g tray.
 *
 * Grading table: SCA Green Arabica Coffee Classification System with the
 * 2004 Defect Handbook equivalents ("heritage" SCA grading). The pilot
 * coffee is Robusta; the CQI Fine Robusta table must be confirmed by a
 * Q Robusta grader before it replaces this one (see docs/PLAN.md slice 4).
 *
 * Weights are integer grams. Every result carries its working, and every
 * blocked state says what to do.
 */
import { appendRecord, merkleRoot, type EvidenceRecord } from "../field/chain";

export type DefectId =
  | "full_black" | "full_sour" | "dried_cherry" | "fungus" | "foreign_matter" | "severe_insect"
  | "partial_black" | "partial_sour" | "parchment" | "floater" | "immature" | "withered"
  | "shell" | "broken" | "hull_husk" | "slight_insect";

export type DefectDef = { id: DefectId; label: string; category: 1 | 2; perFull: number };

/** Number of beans (or items) that make one full defect. */
export const GRADING_TABLE = {
  id: "SCA-GACCS-2004",
  name: "SCA green grading (2004 Defect Handbook)",
  sampleG: 350,
  defects: [
    { id: "full_black", label: "Full black", category: 1, perFull: 1 },
    { id: "full_sour", label: "Full sour", category: 1, perFull: 1 },
    { id: "dried_cherry", label: "Dried cherry / pod", category: 1, perFull: 1 },
    { id: "fungus", label: "Fungus damaged", category: 1, perFull: 1 },
    { id: "foreign_matter", label: "Foreign matter", category: 1, perFull: 1 },
    { id: "severe_insect", label: "Severe insect damage", category: 1, perFull: 5 },
    { id: "partial_black", label: "Partial black", category: 2, perFull: 3 },
    { id: "partial_sour", label: "Partial sour", category: 2, perFull: 3 },
    { id: "parchment", label: "Parchment", category: 2, perFull: 5 },
    { id: "floater", label: "Floater", category: 2, perFull: 5 },
    { id: "immature", label: "Immature / unripe", category: 2, perFull: 5 },
    { id: "withered", label: "Withered", category: 2, perFull: 5 },
    { id: "shell", label: "Shell", category: 2, perFull: 5 },
    { id: "broken", label: "Broken / chipped / cut", category: 2, perFull: 5 },
    { id: "hull_husk", label: "Hull / husk", category: 2, perFull: 5 },
    { id: "slight_insect", label: "Slight insect damage", category: 2, perFull: 10 },
  ] satisfies DefectDef[],
} as const;

export const INTAKE_RULES = {
  /** A sample outside this range is not graded against a 350 g table. */
  sampleMinG: 340,
  sampleMaxG: 360,
  /** Outside this range the lot is held. */
  moistureHoldBelowPct: 10.5,
  moistureHoldAbovePct: 12.5,
  /**
   * Open decision: the spec is 11.0–12.5% or 10.5–12.5%. Until it is made,
   * 10.5–11.0% passes with a flag rather than being held or silently accepted.
   */
  moistureDisputedBelowPct: 11.0,
  /** Weighed net vs the collector's stated net, as a percentage. */
  weightTolerancePct: 0.5,
} as const;

export type Grade = "Specialty" | "Premium" | "Below premium";

export type IntakeInput = {
  lotId: string;
  collectorRef: string;
  qcRef: string;
  /** Plots the lot came from (sealed in Plot Walk). */
  plotIds: string[];
  bags: number;
  grossG: number;
  tarePerBagG: number;
  /** Net weight the collector stated on delivery. */
  statedNetG: number;
  moisturePct: number;
  sampleG: number;
  counts: Partial<Record<DefectId, number>>;
  /** Label on the retained sample bag. */
  retainedSampleRef: string;
  photo: { sha256: string; width: number; height: number; bytes: number } | null;
};

export type IntakeFinding = {
  code:
    | "NO_PHOTO" | "SAMPLE_WEIGHT" | "MOISTURE_HOLD" | "MOISTURE_DISPUTED" | "WEIGHT_MISMATCH"
    | "NO_PLOT_LINK" | "BAD_PLOT_ID" | "BAD_CODE" | "BAD_NUMBER" | "NO_RETAINED_SAMPLE";
  severity: "block" | "warn";
  message: string;
  remedy: string;
};

export type DefectLine = { id: DefectId; label: string; category: 1 | 2; count: number; perFull: number; full: number };

export type IntakeResult = {
  netG: number;
  lines: DefectLine[];
  cat1Full: number;
  cat2Full: number;
  totalFull: number;
  grade: Grade;
  /** Lot can be offered into the EU only when linked to sealed plots. */
  euTraceable: boolean;
  working: string[];
  findings: IntakeFinding[];
  sealable: boolean;
};

const kg = (g: number) => (g / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const isCode = (s: string) => /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(s.trim());
export const isPlotId = (s: string) => /^PLOT-\d{6}-[A-Z0-9]{4}$/.test(s.trim());

/** Full defects round down per type: 4 broken beans are not yet one full defect. */
export function defectLines(counts: IntakeInput["counts"]): DefectLine[] {
  return GRADING_TABLE.defects.map((d) => {
    const count = Math.max(0, Math.floor(counts[d.id] ?? 0));
    return { ...d, count, full: Math.floor(count / d.perFull) };
  });
}

export function gradeFor(cat1Full: number, totalFull: number): Grade {
  if (cat1Full === 0 && totalFull <= 5) return "Specialty";
  if (totalFull <= 8) return "Premium";
  return "Below premium";
}

export function assessIntake(input: IntakeInput, rules = INTAKE_RULES): IntakeResult {
  const findings: IntakeFinding[] = [];
  const working: string[] = [];

  for (const [field, value] of [["Lot", input.lotId], ["Collector", input.collectorRef], ["QC", input.qcRef]] as const) {
    if (!isCode(value)) {
      findings.push({
        code: "BAD_CODE",
        severity: "block",
        message: `${field} code "${value}" is not a register code.`,
        remedy: "Use the code from the register or bag tag (letters, digits and dashes, no names).",
      });
    }
  }
  const numbers: [string, number][] = [
    ["bags", input.bags], ["gross weight", input.grossG], ["tare per bag", input.tarePerBagG],
    ["stated net", input.statedNetG], ["moisture", input.moisturePct], ["sample weight", input.sampleG],
  ];
  for (const [name, n] of numbers) {
    if (!Number.isFinite(n) || n < 0) {
      findings.push({ code: "BAD_NUMBER", severity: "block", message: `The ${name} is missing or negative.`, remedy: `Enter the ${name}.` });
    }
  }

  // Weight
  const tareG = input.bags * input.tarePerBagG;
  const netG = input.grossG - tareG;
  working.push(`Tare: ${input.bags} bags × ${kg(input.tarePerBagG)} kg = ${kg(tareG)} kg`);
  working.push(`Net: ${kg(input.grossG)} − ${kg(tareG)} = ${kg(netG)} kg (stated ${kg(input.statedNetG)} kg)`);
  if (input.statedNetG > 0 && netG > 0) {
    const diffPct = Math.round((Math.abs(netG - input.statedNetG) / input.statedNetG) * 10_000) / 100;
    working.push(`Weight difference: ${kg(Math.abs(netG - input.statedNetG))} kg = ${diffPct}% (tolerance ${rules.weightTolerancePct}%)`);
    if (diffPct > rules.weightTolerancePct) {
      findings.push({
        code: "WEIGHT_MISMATCH",
        severity: "warn",
        message: `Weighed net is ${netG > input.statedNetG ? "more" : "less"} than stated by ${diffPct}%.`,
        remedy: "Re-weigh with the collector present. Payment uses the weighed net; both figures are kept.",
      });
    }
  }

  // Moisture
  working.push(`Moisture: ${input.moisturePct}% (hold outside ${rules.moistureHoldBelowPct}–${rules.moistureHoldAbovePct}%)`);
  if (input.moisturePct < rules.moistureHoldBelowPct || input.moisturePct > rules.moistureHoldAbovePct) {
    findings.push({
      code: "MOISTURE_HOLD",
      severity: "block",
      message: `Moisture ${input.moisturePct}% is outside ${rules.moistureHoldBelowPct}–${rules.moistureHoldAbovePct}%.`,
      remedy:
        input.moisturePct > rules.moistureHoldAbovePct
          ? "Hold the lot and dry it further, then re-test before grading."
          : "Hold the lot: over-dried coffee needs a cup test before it is accepted. Re-test the meter on a reference sample first.",
    });
  } else if (input.moisturePct < rules.moistureDisputedBelowPct) {
    findings.push({
      code: "MOISTURE_DISPUTED",
      severity: "warn",
      message: `Moisture ${input.moisturePct}% is in the 10.5–11.0% range the moisture spec has not settled.`,
      remedy: "Accepted for now and flagged. It will be re-checked once the importer confirms the moisture spec.",
    });
  }

  // Sample and defects
  if (input.sampleG < rules.sampleMinG || input.sampleG > rules.sampleMaxG) {
    findings.push({
      code: "SAMPLE_WEIGHT",
      severity: "block",
      message: `Sample weighs ${input.sampleG} g; the grading table is for ${GRADING_TABLE.sampleG} g.`,
      remedy: `Add or remove beans until the tray weighs ${rules.sampleMinG}–${rules.sampleMaxG} g, then count again.`,
    });
  }
  const lines = defectLines(input.counts);
  const cat1Full = lines.filter((l) => l.category === 1).reduce((s, l) => s + l.full, 0);
  const cat2Full = lines.filter((l) => l.category === 2).reduce((s, l) => s + l.full, 0);
  const totalFull = cat1Full + cat2Full;
  for (const l of lines.filter((x) => x.count > 0)) {
    working.push(`${l.label}: ${l.count} ÷ ${l.perFull} = ${l.full} full (category ${l.category})`);
  }
  working.push(`Full defects: ${cat1Full} category 1 + ${cat2Full} category 2 = ${totalFull} in ${input.sampleG} g`);
  const grade = gradeFor(cat1Full, totalFull);
  working.push(`Grade: ${grade} (Specialty: 0 category 1 and ≤5 full; Premium: ≤8 full)`);

  if (!input.photo) {
    findings.push({
      code: "NO_PHOTO",
      severity: "block",
      message: "No photo of the sample tray.",
      remedy: "Photograph the tray from above, flat, in good light, before sealing.",
    });
  }
  if (!input.retainedSampleRef.trim()) {
    findings.push({
      code: "NO_RETAINED_SAMPLE",
      severity: "block",
      message: "No retained sample recorded.",
      remedy: "Bag and label a retained sample and enter its label.",
    });
  }

  // Traceability
  const badIds = input.plotIds.filter((p) => !isPlotId(p));
  if (badIds.length > 0) {
    findings.push({
      code: "BAD_PLOT_ID",
      severity: "block",
      message: `Not a plot ID: ${badIds.join(", ")}.`,
      remedy: "Copy plot IDs exactly as sealed (PLOT-YYMMDD-XXXX), or remove them.",
    });
  }
  const euTraceable = input.plotIds.length > 0 && badIds.length === 0;
  if (input.plotIds.length === 0) {
    findings.push({
      code: "NO_PLOT_LINK",
      severity: "warn",
      message: "This lot is not linked to any mapped plot, so it cannot be sold into the EU.",
      remedy: "Ask the collector which plots the coffee came from and add their plot IDs. The lot can be graded meanwhile.",
    });
  }

  return {
    netG,
    lines,
    cat1Full,
    cat2Full,
    totalFull,
    grade,
    euTraceable,
    working,
    findings,
    sealable: findings.every((f) => f.severity !== "block"),
  };
}

export type SealedIntake = {
  lotId: string;
  sealedAt: string;
  grade: Grade;
  totalFull: number;
  netG: number;
  euTraceable: boolean;
  photoSha256: string;
  warnings: string[];
  records: EvidenceRecord[];
  merkleRoot: string;
};

export async function sealIntake(
  input: IntakeInput,
  sealedAt: string,
): Promise<{ ok: true; sealed: SealedIntake } | { ok: false; findings: IntakeFinding[] }> {
  const r = assessIntake(input);
  if (!r.sealable || !input.photo) return { ok: false, findings: r.findings.filter((f) => f.severity === "block") };

  const photo = await appendRecord(
    null,
    "PHOTO",
    { lotId: input.lotId, subject: "sample_tray", sha256: input.photo.sha256, width: input.photo.width, height: input.photo.height, bytes: input.photo.bytes },
    sealedAt,
  );
  const counts = Object.fromEntries(r.lines.filter((l) => l.count > 0).map((l) => [l.id, l.count]));
  const qc = await appendRecord(
    photo,
    "INTAKE_QC",
    {
      lotId: input.lotId,
      collectorRef: input.collectorRef,
      qcRef: input.qcRef,
      plotIds: input.plotIds.join(","),
      bags: input.bags,
      grossG: input.grossG,
      tareG: input.bags * input.tarePerBagG,
      netG: r.netG,
      statedNetG: input.statedNetG,
      moisturePct: input.moisturePct,
      sampleG: input.sampleG,
      gradingTable: GRADING_TABLE.id,
      counts: JSON.stringify(counts),
      cat1Full: r.cat1Full,
      cat2Full: r.cat2Full,
      grade: r.grade,
      retainedSampleRef: input.retainedSampleRef.trim(),
      euTraceable: r.euTraceable,
      warnings: r.findings.map((f) => f.code).join(","),
    },
    sealedAt,
  );
  const root = await merkleRoot([photo.hash, qc.hash]);
  const seal = await appendRecord(qc, "SEAL", { lotId: input.lotId, merkleRoot: root, recordCount: 2 }, sealedAt);
  return {
    ok: true,
    sealed: {
      lotId: input.lotId,
      sealedAt,
      grade: r.grade,
      totalFull: r.totalFull,
      netG: r.netG,
      euTraceable: r.euTraceable,
      photoSha256: input.photo.sha256,
      warnings: r.findings.map((f) => f.code),
      records: [photo, qc, seal],
      merkleRoot: root,
    },
  };
}
