/**
 * Origin Audit: an auditor's farm visit, checklist by checklist.
 *
 * Packs are versioned; a sealed audit names the pack versions it used.
 * The EUDR pack follows the Regulation's tests: no deforestation after
 * 31 December 2020, and production in line with the "relevant legislation"
 * of the country of production (land use, environment, labour, human
 * rights, third-party rights and FPIC, tax and trade).
 *
 * Correction deadlines per severity are proposed defaults for the importer
 * to confirm (docs/PLAN.md slice 5).
 */
import { appendRecord, canon, digestHex, merkleRoot, type EvidenceRecord } from "../field/chain";
import { checkLotPayment, type LotPayment } from "./passThrough";

export type Severity = "critical" | "major" | "minor";
export type Answer = "yes" | "no" | "na";

export type ChecklistItem = {
  id: string;
  question: string;
  /** What the auditor looks at to answer. */
  howToCheck: string;
  severity: Severity;
  /** What must happen when the answer is "no". */
  remedy: string;
  /** A "no" needs a photo as well as a note. */
  photoOnFail?: boolean;
  /** "Not applicable" is a valid answer (with a reason). */
  allowNa?: boolean;
};

export type ChecklistPack = { id: string; version: string; title: string; items: ChecklistItem[] };

export const PACKS: ChecklistPack[] = [
  {
    id: "eudr-farm",
    version: "2026-12-a",
    title: "EUDR: deforestation-free and legal",
    items: [
      {
        id: "plot_matches",
        question: "The boundary on the ground matches the sealed plot map.",
        howToCheck: "Walk part of the edge with the farmer and compare with the plot sketch.",
        severity: "critical",
        remedy: "Re-walk the plot in Plot Walk with the farmer and record a correction to the sealed plot.",
      },
      {
        id: "no_clearing_after_2020",
        question: "No sign that forest was cleared for this plot after 31 December 2020.",
        howToCheck: "Look for stumps, burn scars, or young coffee planted at a forest edge; ask when each part was planted.",
        severity: "critical",
        remedy: "Stop buying from this plot and open a review with satellite history before any purchase.",
        photoOnFail: true,
      },
      {
        id: "land_right",
        question: "The farmer has a right to use this land (land-use certificate or written commune confirmation).",
        howToCheck: "See the document; note its type and whether the plot is covered. Do not photograph personal details.",
        severity: "major",
        remedy: "Hold EU sales from this plot until the commune confirms the land use in writing.",
      },
      {
        id: "no_child_forced_labour",
        question: "No sign of child labour or forced labour.",
        howToCheck: "Observe work in progress; interview workers privately with their consent, without recording names.",
        severity: "critical",
        remedy: "Stop purchases and tell the importer's responsible-sourcing lead the same day.",
      },
      {
        id: "workers_paid_safe",
        question: "Workers are paid as agreed and have shade, drinking water and safe tools.",
        howToCheck: "Ask workers privately; look at rest areas and water.",
        severity: "major",
        remedy: "Agree a fix with the farmer (back pay, shade, water) and check it on the next visit.",
      },
      {
        id: "chemicals_stored",
        question: "Agrochemicals are labelled and locked away from water, food and drying areas.",
        howToCheck: "See the storage place.",
        severity: "major",
        remedy: "Move chemicals to a locked, labelled store away from water and drying areas.",
        photoOnFail: true,
        allowNa: true,
      },
      {
        id: "no_land_dispute",
        question: "No dispute with neighbours or communities over this land.",
        howToCheck: "Ask the farmer and, where possible, a neighbour or the village head.",
        severity: "major",
        remedy: "Record the dispute and hold EU sales from the plot until it is resolved in writing.",
      },
      {
        id: "sales_recorded",
        question: "Coffee sales are recorded (receipts, invoices or a sales book).",
        howToCheck: "See the record for the last delivery.",
        severity: "minor",
        remedy: "Give the farmer a receipt book and record every delivery from now on.",
      },
    ],
  },
  {
    id: "fair-payment",
    version: "2026-12-a",
    title: "Fair payment: floor and pass-through",
    items: [
      {
        id: "floor_known",
        question: "The farmer knows the $3.00/lb floor and how share payments reach them.",
        howToCheck: "Ask the farmer to explain it in their own words.",
        severity: "minor",
        remedy: "Explain the floor and share again and leave the printed summary in Vietnamese.",
      },
      {
        id: "receipts_match",
        question: "The farmer's own payment record matches what the collector reported.",
        howToCheck: "Compare the farmer's receipts with the collector's report for the same deliveries.",
        severity: "major",
        remedy: "Reconcile with the collector within the deadline; pay any shortfall to the farmer.",
      },
    ],
  },
  {
    id: "post-harvest",
    version: "2026-12-a",
    title: "Post-harvest: picking, drying, storage",
    items: [
      {
        id: "ripe_picking",
        question: "Mostly ripe cherry is picked.",
        howToCheck: "Look at a picking basket.",
        severity: "minor",
        remedy: "Agree selective picking with the farmer for the rest of the harvest.",
      },
      {
        id: "drying_raised",
        question: "Coffee dries on raised beds, tarps or clean patios, not bare soil.",
        howToCheck: "See the drying area.",
        severity: "major",
        remedy: "Move drying off bare soil before the next batch.",
        photoOnFail: true,
      },
      {
        id: "drying_covered",
        question: "Drying coffee is covered at night and in rain.",
        howToCheck: "Ask and look for covers.",
        severity: "minor",
        remedy: "Provide covers and agree when to use them.",
      },
      {
        id: "fermentation_logged",
        question: "Fermentation time and temperature are logged for each batch.",
        howToCheck: "See the log for the last batch.",
        severity: "minor",
        remedy: "Start a batch log (start, end, temperature) from the next batch.",
        allowNa: true,
      },
      {
        id: "storage_dry",
        question: "Stored coffee is dry, off the floor and away from fuel and chemicals.",
        howToCheck: "See the store.",
        severity: "major",
        remedy: "Raise bags on pallets and move fuel and chemicals out before the next collection.",
        photoOnFail: true,
      },
    ],
  },
];

/** Proposed: days to correct after the audit, by severity. Critical stops purchases now. */
export const CORRECTION_DAYS: Record<Severity, number> = { critical: 0, major: 30, minor: 90 };

export type ItemResponse = { answer: Answer | null; note: string; photoShas: string[] };

export type PaymentSample = Omit<LotPayment, "grams"> & { farmerRef: string; grams: string };

export type AuditDraft = {
  auditId: string;
  auditorRef: string;
  farmerRef: string;
  plotIds: string[];
  packIds: string[];
  consent: { method: "spoken" | "signed" | "thumbprint"; at: string } | null;
  responses: Record<string, ItemResponse>;
  payments: PaymentSample[];
  photos: { sha256: string; width: number; height: number; bytes: number }[];
};

export type AuditFinding = {
  ref: string;
  source: "checklist" | "payment";
  severity: Severity;
  title: string;
  note: string;
  remedy: string;
  dueDays: number;
  photoShas: string[];
};

export type Blocker = { code: string; message: string; remedy: string };

export type Outcome = "Pass" | "Pass with actions" | "Fail: stop purchases";

export type AuditReview = {
  answered: number;
  total: number;
  findings: AuditFinding[];
  paymentWorking: { farmerRef: string; lotId: string; lines: string[]; ok: boolean }[];
  outcome: Outcome;
  blockers: Blocker[];
  sealable: boolean;
};

export const keyFor = (packId: string, itemId: string) => `${packId}/${itemId}`;
const isCode = (s: string) => /^[A-Za-z0-9][A-Za-z0-9-]{2,31}$/.test(s.trim());

export function packsFor(draft: AuditDraft) {
  return PACKS.filter((p) => draft.packIds.includes(p.id));
}

export function reviewAudit(draft: AuditDraft): AuditReview {
  const blockers: Blocker[] = [];
  const findings: AuditFinding[] = [];

  if (!draft.consent) {
    blockers.push({ code: "NO_CONSENT", message: "No consent recorded for the visit.", remedy: "Ask the farmer for consent to the visit and photos, and record it." });
  }
  for (const [label, v] of [["Auditor", draft.auditorRef], ["Farmer", draft.farmerRef]] as const) {
    if (!isCode(v)) blockers.push({ code: "BAD_CODE", message: `${label} code "${v}" is not a register code.`, remedy: "Use register codes, not names." });
  }
  if (draft.packIds.length === 0) {
    blockers.push({ code: "NO_PACK", message: "No checklist chosen.", remedy: "Choose at least one checklist." });
  }

  let answered = 0;
  let total = 0;
  for (const pack of packsFor(draft)) {
    for (const item of pack.items) {
      total++;
      const r = draft.responses[keyFor(pack.id, item.id)];
      if (!r?.answer) continue;
      answered++;
      const ref = keyFor(pack.id, item.id);
      if (r.answer === "na" && !item.allowNa) {
        blockers.push({ code: "NA_NOT_ALLOWED", message: `"${item.question}" cannot be marked not applicable.`, remedy: "Answer yes or no." });
      }
      if (r.answer !== "yes" && !r.note.trim()) {
        blockers.push({
          code: "NOTE_NEEDED",
          message: `"${item.question}" needs a note.`,
          remedy: r.answer === "na" ? "Say why it does not apply." : "Write what you saw.",
        });
      }
      if (r.answer === "no" && item.photoOnFail && r.photoShas.length === 0) {
        blockers.push({ code: "PHOTO_NEEDED", message: `"${item.question}" needs a photo when the answer is no.`, remedy: "Take a photo of what you saw." });
      }
      if (r.answer === "no") {
        findings.push({
          ref,
          source: "checklist",
          severity: item.severity,
          title: item.question,
          note: r.note.trim(),
          remedy: item.remedy,
          dueDays: CORRECTION_DAYS[item.severity],
          photoShas: r.photoShas,
        });
      }
    }
  }
  if (answered < total) {
    blockers.push({
      code: "UNANSWERED",
      message: `${total - answered} of ${total} checklist items are unanswered.`,
      remedy: "Answer every item, or mark it not applicable with a reason where allowed.",
    });
  }

  const paymentWorking: AuditReview["paymentWorking"] = [];
  if (draft.packIds.includes("fair-payment")) {
    if (draft.payments.length === 0) {
      blockers.push({ code: "NO_PAYMENT_SAMPLE", message: "No payments checked.", remedy: "Check at least one recent delivery against the farmer's receipt." });
    }
    draft.payments.forEach((p, i) => {
      let grams: bigint;
      try {
        grams = BigInt(p.grams);
      } catch {
        blockers.push({ code: "BAD_PAYMENT", message: `Payment ${i + 1}: weight is not whole grams.`, remedy: "Enter the delivered weight." });
        return;
      }
      try {
        const r = checkLotPayment({ ...p, grams });
        paymentWorking.push({ farmerRef: p.farmerRef, lotId: p.lotId, lines: r.working, ok: r.ok });
        for (const f of r.findings) {
          findings.push({
            ref: `payment/${p.lotId}/${f.code}`,
            source: "payment",
            severity: "critical",
            title: f.message,
            note: r.working.join(" | "),
            remedy: f.remedy,
            dueDays: CORRECTION_DAYS.critical,
            photoShas: [],
          });
        }
      } catch (err) {
        blockers.push({ code: "BAD_PAYMENT", message: `Payment ${i + 1}: ${err instanceof Error ? err.message : String(err)}`, remedy: "Correct the amount (dollars and cents, like 1234.50)." });
      }
    });
  }

  const outcome: Outcome = findings.some((f) => f.severity === "critical")
    ? "Fail: stop purchases"
    : findings.length > 0
      ? "Pass with actions"
      : "Pass";

  return { answered, total, findings, paymentWorking, outcome, blockers, sealable: blockers.length === 0 };
}

export type SealedAudit = {
  auditId: string;
  auditorRef: string;
  farmerRef: string;
  plotIds: string[];
  packs: { id: string; version: string; title: string }[];
  sealedAt: string;
  outcome: Outcome;
  findings: AuditFinding[];
  responses: AuditDraft["responses"];
  paymentWorking: AuditReview["paymentWorking"];
  answersSha256: string;
  records: EvidenceRecord[];
  merkleRoot: string;
};

export async function sealAudit(draft: AuditDraft, sealedAt: string): Promise<{ ok: true; sealed: SealedAudit } | { ok: false; blockers: Blocker[] }> {
  const review = reviewAudit(draft);
  if (!review.sealable || !draft.consent) return { ok: false, blockers: review.blockers };

  const packs = packsFor(draft).map((p) => ({ id: p.id, version: p.version, title: p.title }));
  const answersSha256 = await digestHex(canon({ responses: draft.responses, payments: draft.payments, packs }));

  let last = await appendRecord(
    null,
    "CONSENT",
    { auditId: draft.auditId, farmerRef: draft.farmerRef, method: draft.consent.method, scope: "visit_and_photos" },
    draft.consent.at,
  );
  const records: EvidenceRecord[] = [last];
  for (const p of draft.photos) {
    last = await appendRecord(last, "PHOTO", { auditId: draft.auditId, sha256: p.sha256, width: p.width, height: p.height, bytes: p.bytes }, sealedAt);
    records.push(last);
  }
  for (const f of review.findings) {
    last = await appendRecord(
      last,
      "AUDIT_FINDING",
      { auditId: draft.auditId, ref: f.ref, severity: f.severity, dueDays: f.dueDays, noteSha256: await digestHex(f.note), photos: f.photoShas.join(",") },
      sealedAt,
    );
    records.push(last);
  }
  last = await appendRecord(
    last,
    "ATTEST",
    {
      auditId: draft.auditId,
      auditorRef: draft.auditorRef,
      farmerRef: draft.farmerRef,
      plotIds: draft.plotIds.join(","),
      packs: packs.map((p) => `${p.id}@${p.version}`).join(","),
      answered: review.answered,
      findings: review.findings.length,
      outcome: review.outcome,
      answersSha256,
    },
    sealedAt,
  );
  records.push(last);
  const root = await merkleRoot(records.map((r) => r.hash));
  records.push(await appendRecord(last, "SEAL", { auditId: draft.auditId, merkleRoot: root, recordCount: records.length }, sealedAt));

  return {
    ok: true,
    sealed: {
      auditId: draft.auditId,
      auditorRef: draft.auditorRef,
      farmerRef: draft.farmerRef,
      plotIds: draft.plotIds,
      packs,
      sealedAt,
      outcome: review.outcome,
      findings: review.findings,
      responses: draft.responses,
      paymentWorking: review.paymentWorking,
      answersSha256,
      records,
      merkleRoot: root,
    },
  };
}

export function newAudit(auditId: string): AuditDraft {
  return { auditId, auditorRef: "", farmerRef: "", plotIds: [], packIds: PACKS.map((p) => p.id), consent: null, responses: {}, payments: [], photos: [] };
}
