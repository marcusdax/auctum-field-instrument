/**
 * Comprehensive EUDR Compliance Summary PDF Report (A4).
 *
 * Pure: accepts sealed plots, optional supply-chain records (intakes, audits,
 * containers), optional bulk verification output, and bundled fonts; returns a
 * signed-style A4 PDF ready for offline download from the Evidence Vault.
 */
import { jsPDF } from "jspdf";
import type { ReportFonts } from "./auditReport";
import type { BulkVerifySummary } from "./bulkVerify";
import type { SealedContainer } from "./containerStuff";
import { POLYGON_THRESHOLD_HA } from "./eudrPlot";
import type { SealedIntake } from "./intakeQc";
import type { SealedAudit } from "./originAudit";
import type { SealedPlot } from "./plotWalk";

export type EudrSummaryInput = {
  plots: SealedPlot[];
  intakes?: SealedIntake[];
  audits?: SealedAudit[];
  containers?: SealedContainer[];
  verification?: BulkVerifySummary | null;
  generatedAt: string;
};

const INK: [number, number, number] = [23, 35, 29];
const SAGE: [number, number, number] = [82, 96, 85];
const OXBLOOD: [number, number, number] = [140, 47, 34];
const REVIEW: [number, number, number] = [126, 84, 21];
const VERIFIED: [number, number, number] = [39, 105, 59];
const LINE: [number, number, number] = [205, 209, 196];
const PAPER_WARM: [number, number, number] = [233, 226, 214];

const toB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

function fmtUtc(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function plotAreaHa(p: SealedPlot): number {
  return p.measuredAreaHa ?? p.plot.declaredAreaHa ?? 0;
}

export function intakePlotIds(intake: SealedIntake): string[] {
  const qc = intake.records.find((r) => r.kind === "INTAKE_QC");
  const raw = qc?.body.plotIds;
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildEudrSummaryReport(input: EudrSummaryInput, fonts: ReportFonts): Uint8Array<ArrayBuffer> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.addFileToVFS("Report-Regular.ttf", toB64(fonts.regular));
  doc.addFileToVFS("Report-Bold.ttf", toB64(fonts.bold));
  doc.addFont("Report-Regular.ttf", "Report", "normal");
  doc.addFont("Report-Bold.ttf", "Report", "bold");

  const W = 210;
  const M = 16;
  const CW = W - 2 * M;
  const BOTTOM = 279;
  let y = M;

  const plots = input.plots;
  const intakes = input.intakes ?? [];
  const audits = input.audits ?? [];
  const containers = input.containers ?? [];
  const verification = input.verification ?? null;

  const verifyMap = new Map(verification?.items.map((item) => [item.plotId, item]) ?? []);
  const batchSeal = verification?.batchMerkleRoot ?? (plots[0]?.merkleRoot ?? "0".repeat(64));

  const font = (style: "normal" | "bold", size: number, color = INK) => {
    doc.setFont("Report", style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const footer = () => {
    font("normal", 7.5, SAGE);
    doc.text(`AUCTUM · EUDR Compliance Summary · ${plots.length} plots · batch seal ${batchSeal.slice(0, 16)}…`, M, 290);
    doc.text(`Page ${doc.getNumberOfPages()}`, W - M, 290, { align: "right" });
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

  // Title
  text("AUCTUM · REGULATION (EU) 2023/1115", "bold", 8.5, SAGE);
  text("EUDR Compliance Summary Report", "bold", 20);
  gap(1);
  text(`Generated ${fmtUtc(input.generatedAt)} · On-device Evidence Vault export`, "normal", 9, SAGE);
  gap(4);

  const realPlots = plots.filter((p) => !p.demo);
  const demoPlots = plots.filter((p) => p.demo);
  const cleanPlots = plots.filter((p) => p.warnings.length === 0);
  const warningPlots = plots.filter((p) => p.warnings.length > 0);
  const polygonPlots = plots.filter((p) => p.plot.geometry.kind === "polygon");
  const over4HaPlots = plots.filter((p) => plotAreaHa(p) > POLYGON_THRESHOLD_HA);
  const totalMeasuredHa = plots.reduce((acc, p) => acc + plotAreaHa(p), 0);
  const totalDeclaredHa = plots.reduce((acc, p) => acc + (p.plot.declaredAreaHa || 0), 0);

  const failedCrypt = verification ? verification.failed : 0;
  const overlapsCount = verification ? verification.overlapPairs.length : 0;
  const overallLabel =
    plots.length === 0
      ? "No sealed plots in selection"
      : failedCrypt > 0 || overlapsCount > 0
        ? "Action required: integrity or overlap exception"
        : warningPlots.length > 0
          ? "Compliant with field notes"
          : "EUDR geolocation & custody compliant";
  const bannerColor =
    plots.length === 0 ? SAGE : failedCrypt > 0 || overlapsCount > 0 ? OXBLOOD : warningPlots.length > 0 ? REVIEW : VERIFIED;

  // Executive Status Box
  ensure(22);
  doc.setFillColor(...PAPER_WARM);
  doc.rect(M, y, CW, 19, "F");
  doc.setDrawColor(...bannerColor);
  doc.setLineWidth(0.6);
  doc.rect(M, y, CW, 19);
  doc.setLineWidth(0.2);
  font("bold", 13, bannerColor);
  doc.text(overallLabel, M + 4, y + 7.5);
  font("normal", 9, INK);
  doc.text(
    `${plots.length} sealed plot${plots.length === 1 ? "" : "s"} (${realPlots.length} production, ${demoPlots.length} practice) · ${totalMeasuredHa.toFixed(2)} ha total`,
    M + 4,
    y + 13.5,
  );
  y += 23;

  // Executive KPI Grid (2x2 summary lines)
  heading("Portfolio & Compliance Overview");
  text(`Geolocation readiness: ${cleanPlots.length}/${plots.length} plots clean without warnings · ${warningPlots.length} with field notes`);
  text(`Geometry split (Art. 2(28)): ${polygonPlots.length} boundary polygons, ${plots.length - polygonPlots.length} single points (${over4HaPlots.length} plots > ${POLYGON_THRESHOLD_HA} ha)`);
  text(`Total area: ${totalMeasuredHa.toFixed(2)} ha measured / ${totalDeclaredHa.toFixed(2)} ha declared`);
  if (verification) {
    text(
      `Cryptographic batch check: ${verification.passed}/${verification.total} intact (${verification.durationMs} ms) · ${overlapsCount} overlap pair${overlapsCount === 1 ? "" : "s"}`,
      "bold",
      9.5,
      failedCrypt > 0 || overlapsCount > 0 ? OXBLOOD : VERIFIED,
    );
  } else {
    text("Cryptographic batch check: run Verify in Vault for live chain validation", "normal", 9.5, SAGE);
  }

  // Supply-chain linkage counts
  const linkedIntakes = intakes.filter((i) => intakePlotIds(i).some((id) => plots.some((p) => p.plotId === id)));
  const linkedAudits = audits.filter((a) => a.plotIds.some((id) => plots.some((p) => p.plotId === id)));
  const linkedIntakeIds = new Set(linkedIntakes.map((i) => i.lotId));
  const euContainers = containers.filter((c) => c.euShipment && c.lots.some((l) => linkedIntakeIds.has(l.lotId)));

  heading("Supply-Chain Traceability & Privacy Safeguards");
  text(`Linked Intake QC lots: ${linkedIntakes.length} (${linkedIntakes.filter((i) => i.euTraceable).length} marked EU-traceable)`);
  text(`Linked Origin Audits: ${linkedAudits.length} · Linked EU Containers: ${euContainers.length}`);
  text(
    "Privacy & FPIC: All plots carry a chained CONSENT record prior to boundary capture, using pseudonymous farmer and collector register codes with zero personal names or phone numbers.",
    "normal",
    9,
    SAGE,
  );
  text(
    "Geolocation standard: Coordinates are canonicalized at 6 decimal places in WGS84 GeoJSON with SHA-256 geometry fingerprints and chained Merkle seals.",
    "normal",
    9,
    SAGE,
  );

  // Plot-by-plot register
  heading(`Plot Compliance Register (${plots.length})`);
  if (plots.length === 0) {
    text("No sealed coffee plots were included in this export.", "normal", 10, SAGE);
  }

  plots.forEach((p, idx) => {
    const consentRec = p.records.find((r) => r.kind === "CONSENT");
    const walkRec = p.records.find((r) => r.kind === "PLOT_WALK");
    const v = verifyMap.get(p.plotId);
    const plotIntakes = intakes.filter((i) => intakePlotIds(i).includes(p.plotId));
    const plotAudits = audits.filter((a) => a.plotIds.includes(p.plotId));
    const plotLotIds = new Set(plotIntakes.map((i) => i.lotId));
    const plotContainers = containers.filter((c) => c.lots.some((l) => plotLotIds.has(l.lotId)));

    const areaHa = plotAreaHa(p);
    const ruleMode = areaHa > POLYGON_THRESHOLD_HA ? `> ${POLYGON_THRESHOLD_HA} ha (polygon required)` : `<= ${POLYGON_THRESHOLD_HA} ha`;
    const statusText = v && !v.ok
      ? "CRYPTOGRAPHIC EXCEPTION"
      : p.demo
        ? "PRACTICE RECORD"
        : p.warnings.length === 0
          ? "COMPLIANT"
          : `NOTES: ${p.warnings.join(", ")}`;
    const statusColor = v && !v.ok ? OXBLOOD : p.demo ? SAGE : p.warnings.length === 0 ? VERIFIED : REVIEW;

    ensure(34);
    doc.setDrawColor(...LINE);
    doc.line(M, y, W - M, y);
    y += 2;

    text(`${idx + 1}. ${p.plotId} · Farmer ${p.farmerRef} · ${statusText}`, "bold", 10, statusColor);

    const collector = String(consentRec?.body.collectorRef ?? "—");
    const method = String(consentRec?.body.method ?? "—");
    const lang = String(consentRec?.body.language ?? "—");
    const scriptVer = String(consentRec?.body.scriptVersion ?? "—");
    const fixCount = String(walkRec?.body.fixCount ?? "—");
    const worstAcc = walkRec?.body.worstAccuracyM !== undefined ? `${walkRec.body.worstAccuracyM} m` : "—";
    const gapM = walkRec?.body.closingGapM !== undefined ? `${walkRec.body.closingGapM} m` : "—";

    text(
      `Mode: ${p.plot.geometry.kind} (${fixCount} fixes, worst GPS ${worstAcc}, closing gap ${gapM}) · Measured ${p.measuredAreaHa === null ? "point" : `${p.measuredAreaHa.toFixed(2)} ha`} vs Declared ${p.plot.declaredAreaHa} ha · ${ruleMode}`,
      "normal",
      8.8,
      INK,
      3,
    );
    text(
      `FPIC Consent: ${method} (${lang}, script ${scriptVer}) · Collector ${collector} · Sealed ${fmtUtc(p.sealedAt)}`,
      "normal",
      8.5,
      SAGE,
      3,
    );

    if (plotIntakes.length > 0 || plotAudits.length > 0 || plotContainers.length > 0) {
      const lotStr = plotIntakes.length ? `Lots: ${plotIntakes.map((i) => `${i.lotId} (${i.grade})`).join(", ")}` : "Lots: none";
      const audStr = plotAudits.length ? `Audits: ${plotAudits.map((a) => `${a.auditId} (${a.outcome})`).join(", ")}` : "Audits: none";
      const ctrStr = plotContainers.length ? `Containers: ${plotContainers.map((c) => c.containerNo).join(", ")}` : "";
      text([lotStr, audStr, ctrStr].filter(Boolean).join(" · "), "normal", 8.5, INK, 3);
    }

    if (v) {
      text(
        `Verification: ${v.ok ? "INTACT" : "FAILED"} — ${v.reason}`,
        v.ok ? "normal" : "bold",
        8.5,
        v.ok ? VERIFIED : OXBLOOD,
        3,
      );
    }
    text(`Merkle seal: ${p.merkleRoot} · Geo SHA-256: ${p.geometrySha256}`, "normal", 7.5, SAGE, 3);
    gap(2);
  });

  heading("Cryptographic Attestation");
  text(
    "Each plot above comprises three hash-linked records (CONSENT, PLOT_WALK, SEAL) whose SHA-256 digests and WGS84 6-decimal GeoJSON geometry hashes bind into the plot Merkle root.",
    "normal",
    9,
  );
  gap(1);
  text(`Batch Merkle root: ${batchSeal}`, "normal", 8, SAGE);
  footer();

  return new Uint8Array(doc.output("arraybuffer"));
}
