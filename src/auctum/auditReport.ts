/**
 * Audit report PDF (A4). Pure: give it the sealed audit, the font bytes and
 * the photo bytes; it returns the PDF. Runs on the phone offline and in tests.
 */
import { jsPDF } from "jspdf";
import { CORRECTION_DAYS, PACKS, keyFor, type SealedAudit, type Severity } from "./originAudit";

export type ReportFonts = { regular: Uint8Array; bold: Uint8Array };

const INK: [number, number, number] = [23, 35, 29];
const SAGE: [number, number, number] = [82, 96, 85];
const OXBLOOD: [number, number, number] = [140, 47, 34];
const REVIEW: [number, number, number] = [126, 84, 21];
const VERIFIED: [number, number, number] = [39, 105, 59];
const LINE: [number, number, number] = [205, 209, 196];

const toB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

const sevColor = (s: Severity) => (s === "critical" ? OXBLOOD : s === "major" ? REVIEW : SAGE);

export function buildAuditReport(a: SealedAudit, fonts: ReportFonts, photos: Map<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.addFileToVFS("Report-Regular.ttf", toB64(fonts.regular));
  doc.addFileToVFS("Report-Bold.ttf", toB64(fonts.bold));
  doc.addFont("Report-Regular.ttf", "Report", "normal");
  doc.addFont("Report-Bold.ttf", "Report", "bold");

  const W = 210;
  const M = 16;
  const CW = W - 2 * M;
  const BOTTOM = 280;
  let y = M;

  const font = (style: "normal" | "bold", size: number, color = INK) => {
    doc.setFont("Report", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const ensure = (h: number) => {
    if (y + h > BOTTOM) {
      footer();
      doc.addPage();
      y = M;
    }
  };
  const text = (t: string, style: "normal" | "bold" = "normal", size = 10, color = INK, indent = 0) => {
    font(style, size, color);
    const lines = doc.splitTextToSize(t, CW - indent) as string[];
    const lh = size * 0.42;
    for (const l of lines) {
      ensure(lh);
      doc.text(l, M + indent, y + lh * 0.8);
      y += lh;
    }
  };
  const gap = (h = 3) => (y += h);
  const rule = () => {
    ensure(2);
    doc.setDrawColor(...LINE);
    doc.line(M, y, W - M, y);
    y += 2;
  };
  const heading = (t: string) => {
    gap(4);
    ensure(12);
    text(t.toUpperCase(), "bold", 8.5, SAGE);
    rule();
  };
  const footer = () => {
    font("normal", 7.5, SAGE);
    doc.text(`AUCTUM · Origin audit ${a.auditId} · seal ${a.merkleRoot.slice(0, 16)}…`, M, 290);
    doc.text(`Page ${doc.getNumberOfPages()}`, W - M, 290, { align: "right" });
  };

  // Title
  text("AUCTUM", "bold", 9, SAGE);
  text("Origin audit report", "bold", 20);
  gap(1);
  text(`Audit ${a.auditId} · sealed ${new Date(a.sealedAt).toISOString().replace("T", " ").slice(0, 16)} UTC`, "normal", 9, SAGE);
  gap(4);

  // Outcome box
  const outColor = a.outcome === "Pass" ? VERIFIED : a.outcome === "Pass with actions" ? REVIEW : OXBLOOD;
  ensure(18);
  doc.setDrawColor(...outColor);
  doc.setLineWidth(0.6);
  doc.rect(M, y, CW, 16);
  doc.setLineWidth(0.2);
  font("bold", 14, outColor);
  doc.text(a.outcome, M + 4, y + 7);
  font("normal", 9, INK);
  const crit = a.findings.filter((f) => f.severity === "critical").length;
  doc.text(`${a.findings.length} finding${a.findings.length === 1 ? "" : "s"} (${crit} critical)`, M + 4, y + 12.5);
  y += 20;

  heading("Visit");
  text(`Farmer: ${a.farmerRef}    Auditor: ${a.auditorRef}`);
  text(`Plots: ${a.plotIds.length ? a.plotIds.join(", ") : "none linked"}`);
  text(`Checklists: ${a.packs.map((p) => `${p.title} (${p.version})`).join("; ")}`);
  text("Consent to the visit and photos was recorded before the audit. No names or contact details are held in this report.", "normal", 9, SAGE);

  heading("Findings and required actions");
  if (a.findings.length === 0) text("No findings.", "normal", 10, VERIFIED);
  a.findings.forEach((f, i) => {
    ensure(20);
    text(`${i + 1}. ${f.severity.toUpperCase()} · ${f.dueDays === 0 ? "stop purchases now" : `correct within ${f.dueDays} days`}`, "bold", 9, sevColor(f.severity));
    text(f.source === "checklist" ? `Not met: ${f.title}` : f.title, "bold", 10);
    if (f.note) text(`Seen: ${f.note}`, "normal", 9.5, INK, 4);
    text(`Action: ${f.remedy}`, "normal", 9.5, INK, 4);
    for (const sha of f.photoShas) {
      const img = photos.get(sha);
      if (!img) {
        text(`Photo ${sha.slice(0, 12)}… not available on this device.`, "normal", 8.5, SAGE, 4);
        continue;
      }
      ensure(48);
      doc.addImage(img, "JPEG", M + 4, y + 1, 60, 45);
      font("normal", 7.5, SAGE);
      doc.text(`SHA-256 ${sha.slice(0, 24)}…`, M + 67, y + 44);
      y += 48;
    }
    gap(2);
  });
  text(
    `Correction deadlines: critical ${CORRECTION_DAYS.critical === 0 ? "stops purchases until resolved" : `${CORRECTION_DAYS.critical} days`}, major ${CORRECTION_DAYS.major} days, minor ${CORRECTION_DAYS.minor} days.`,
    "normal",
    8.5,
    SAGE,
  );

  if (a.paymentWorking.length > 0) {
    heading("Payments checked");
    for (const p of a.paymentWorking) {
      ensure(12);
      text(`${p.lotId} · farmer ${p.farmerRef} · ${p.ok ? "correct" : "short"}`, "bold", 9.5, p.ok ? VERIFIED : OXBLOOD);
      for (const l of p.lines) text(l, "normal", 9, INK, 4);
      gap(1);
    }
  }

  heading("Checklist answers");
  for (const sp of a.packs) {
    const pack = PACKS.find((p) => p.id === sp.id);
    if (!pack) continue;
    ensure(10);
    text(pack.title, "bold", 10);
    for (const item of pack.items) {
      const r = a.responses[keyFor(pack.id, item.id)];
      const ans = r?.answer === "yes" ? "Yes" : r?.answer === "no" ? "No" : r?.answer === "na" ? "N/A" : "—";
      ensure(8);
      font("bold", 9, ans === "No" ? sevColor(item.severity) : ans === "Yes" ? VERIFIED : SAGE);
      doc.text(ans, M, y + 3.4);
      const before = y;
      text(item.question, "normal", 9, INK, 12);
      if (r?.note && r.answer !== "no") text(r.note, "normal", 8.5, SAGE, 12);
      if (y === before) y += 4;
      gap(0.8);
    }
    gap(2);
  }

  heading("Evidence");
  text(
    `This report is generated from a sealed record of ${a.records.length} hash-linked entries (consent, photos, findings, attestation, seal). ` +
      "Any change to the answers, findings or photos changes the fingerprints below.",
    "normal",
    9,
  );
  gap(1);
  text(`Seal (Merkle root): ${a.merkleRoot}`, "normal", 8, SAGE);
  text(`Answers fingerprint: ${a.answersSha256}`, "normal", 8, SAGE);
  footer();

  return new Uint8Array(doc.output("arraybuffer"));
}
