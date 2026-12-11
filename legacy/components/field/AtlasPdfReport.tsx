import { useState } from "react";
import { jsPDF } from "jspdf";
import { CheckCircle2, Eye, EyeOff, FileDown, Mail, Printer } from "lucide-react";
import {
  feet,
  liveFindings,
  livePlanes,
  money,
  takeoff,
  type Fix,
  type Job,
  type Walk,
} from "@/field/model";
import { useField, type Packet } from "@/field/store";

export interface ReportOptions {
  clientName: string;
  inspectorName: string;
  companyName?: string;
  companyContact?: string;
  licenseId?: string;
  disclaimer?: string;
  summaryNotes: string;
  includePhotos: boolean;
  includeChain: boolean;
}

function formatShortDate(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toLocaleDateString("en-US");
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildExecutiveSummary(job: Job, walk: Walk, packet: Packet | undefined, sheet: ReturnType<typeof takeoff>, customNotes: string): string {
  const base = [
    `Parcel ${job.code} at ${job.address} (${job.place}) comprises a ${job.roofClass.toLowerCase()} system pitched at ${sheet.pitchLabel} (${sheet.pitchDeg.toFixed(1)} deg).`,
    `Measured surface area totals ${Math.round(sheet.areaSqFt).toLocaleString()} sq ft (${sheet.squares.toFixed(2)} net squares; ${sheet.orderSquares.toFixed(2)} squares including ${Math.round(sheet.waste * 100)}% waste factor).`,
    packet
      ? `Field evidence is cryptographically sealed (${packet.tier}) under Merkle root ${packet.merkle.slice(0, 18)}... across ${packet.records.length} hash-linked records.`
      : `Survey is currently a provisional field draft (${walk.frames}/${job.frameTarget} perimeter keyframes recorded); seal in Vault to lock Merkle custody.`,
  ].join(" ");
  return customNotes.trim() ? `${base} Field remarks: ${customNotes.trim()}` : base;
}

export function generateInspectionPdf(input: {
  job: Job;
  walk: Walk;
  fix: Fix;
  packet?: Packet;
  unitCostPerSquare: number;
  wasteOverride: number | null;
  options: ReportOptions;
}) {
  const { job, walk, fix, packet, unitCostPerSquare, wasteOverride, options } = input;
  const planes = livePlanes(job, walk);
  const findings = liveFindings(job, walk).filter((f) => f.visible);
  const sheet = takeoff(job, walk, wasteOverride);
  const photos = walk.photos ?? [];
  const estMaterial = sheet.orderSquares * unitCostPerSquare;
  const labelText = walk.ocrConfirmed ? job.truthLabel : `${job.misread} (unconfirmed)`;
  const lat = fix.mode === "gnss" && fix.lat != null ? fix.lat : job.lat;
  const lon = fix.mode === "gnss" && fix.lon != null ? fix.lon : job.lon;

  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
  const margin = 42;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 48) {
      doc.addPage();
      y = margin;
    }
  };

  const drawRule = (colorHex = "#c7cabd", width = 0.7) => {
    doc.setDrawColor(colorHex);
    doc.setLineWidth(width);
    doc.line(margin, y, pageWidth - margin, y);
  };

  const drawSectionHeading = (eyebrow: string, title: string) => {
    ensureSpace(40);
    doc.setFont("courier", "bold");
    doc.setFontSize(8);
    doc.setTextColor("#8c2f22");
    doc.text(eyebrow.toUpperCase(), margin, y);
    y += 14;
    doc.setFont("times", "bold");
    doc.setFontSize(14);
    doc.setTextColor("#17231d");
    doc.text(title, margin, y);
    y += 7;
    drawRule("#17231d", 0.9);
    y += 14;
  };

  // Masthead Band
  doc.setFillColor("#17231d");
  doc.rect(margin, y, contentWidth, 56, "F");
  doc.setFont("courier", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor("#d5dac6");
  doc.text(
    `${(options.companyName || "FIELDWRIGHT · AUCTUM ATLAS DESK").toUpperCase()}`,
    margin + 12,
    y + 18,
  );
  doc.setFont("times", "bold");
  doc.setFontSize(17);
  doc.setTextColor("#f1f2ea");
  doc.text("Client Roof & Structure Inspection Summary", margin + 12, y + 40);

  doc.setFont("courier", "bold");
  doc.setFontSize(9);
  doc.setTextColor(packet ? "#9bd6c5" : "#f5d38a");
  doc.text(packet ? `SEALED · ${packet.tier.toUpperCase()}` : "PROVISIONAL DRAFT", pageWidth - margin - 12, y + 26, {
    align: "right",
  });
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.setTextColor("#d5dac6");
  doc.text(job.code, pageWidth - margin - 12, y + 41, { align: "right" });
  y += 72;

  // Property & Stakeholder Grid
  doc.setFillColor("#f7f7f0");
  doc.setDrawColor("#b8bcad");
  doc.setLineWidth(0.7);
  doc.rect(margin, y, contentWidth, 74, "FD");

  const colMid = margin + contentWidth / 2;
  doc.setFont("courier", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor("#526055");
  doc.text("PROPERTY & PARCEL", margin + 10, y + 14);
  doc.text("PREPARED FOR / INSPECTOR", colMid + 10, y + 14);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor("#17231d");
  doc.text(job.address, margin + 10, y + 29);
  doc.text(options.clientName.trim() || "Property Owner / Claims Desk", colMid + 10, y + 29);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.8);
  doc.setTextColor("#2a3a32");
  doc.text(`${job.place} · ${job.roofClass}`, margin + 10, y + 43);
  doc.text(
    `Inspector: ${options.inspectorName.trim() || "Fieldwright Survey Unit"}${options.licenseId ? ` (${options.licenseId})` : ""}`,
    colMid + 10,
    y + 43,
  );

  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.setTextColor("#526055");
  doc.text(`GNSS: ${lat.toFixed(5)}, ${lon.toFixed(5)} (${fix.mode.toUpperCase()})`, margin + 10, y + 58);
  doc.text(options.companyContact || `Generated: ${formatShortDate()}`, colMid + 10, y + 58);
  y += 92;

  // Executive Summary
  drawSectionHeading("01 · Executive Overview", "Inspection Summary & Condition Remarks");
  const execText = buildExecutiveSummary(job, walk, packet, sheet, options.summaryNotes);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor("#17231d");
  const execLines = doc.splitTextToSize(execText, contentWidth) as string[];
  doc.text(execLines, margin, y);
  y += execLines.length * 13 + 10;

  // 4-Box Metric Strip
  ensureSpace(60);
  const kpis = [
    { label: "NET ROOF AREA", val: `${Math.round(sheet.areaSqFt).toLocaleString()} sq ft` },
    { label: `ORDER (+${Math.round(sheet.waste * 100)}% WASTE)`, val: `${sheet.orderSquares.toFixed(2)} sq` },
    { label: "PITCH / SLOPE", val: `${sheet.pitchLabel} (${sheet.pitchDeg.toFixed(1)}°)` },
    { label: "MATERIAL ALLOWANCE", val: money(estMaterial) },
  ];
  const boxW = contentWidth / 4;
  kpis.forEach((k, idx) => {
    const x = margin + idx * boxW;
    doc.setFillColor("#eceee3");
    doc.setDrawColor("#b8bcad");
    doc.rect(x, y, boxW, 44, "FD");
    doc.setFont("courier", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor("#526055");
    doc.text(k.label, x + 8, y + 15);
    doc.setFont("courier", "bold");
    doc.setFontSize(11);
    doc.setTextColor("#17231d");
    doc.text(k.val, x + 8, y + 33);
  });
  y += 62;

  // Section 02: Takeoff & Geometry Specifications
  drawSectionHeading("02 · Spatial Takeoff & Linear Edges", "Roof Specifications & Roof Plane Schedule");
  const specRows: Array<[string, string, string, string]> = [
    ["Material Spec", labelText, "Bundles / Pack", sheet.bundles == null ? "Membrane (not bundled)" : `${sheet.bundles} bundles`],
    ["Ridge Length", feet(sheet.ridgeLf), "Hip Length", feet(sheet.hipLf)],
    ["Eave Length", feet(sheet.eaveLf), "Eave Scale Datum", walk.scaleFt != null ? `${walk.scaleFt.toFixed(1)} ft locked` : `${job.storyFt.toFixed(1)} ft nominal`],
    ["Installed Rate", `${money(unitCostPerSquare)} / square`, "Storm Note", job.storm],
  ];

  specRows.forEach(([k1, v1, k2, v2]) => {
    ensureSpace(22);
    doc.setDrawColor("#d5dac6");
    doc.setLineWidth(0.5);
    doc.rect(margin, y, contentWidth, 20, "S");
    doc.setFont("courier", "bold");
    doc.setFontSize(8);
    doc.setTextColor("#526055");
    doc.text(k1, margin + 8, y + 13);
    doc.text(k2, colMid + 8, y + 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor("#17231d");
    doc.text(v1.slice(0, 34), margin + 96, y + 13);
    doc.text(v2.slice(0, 34), colMid + 96, y + 13);
    y += 20;
  });
  y += 12;

  // Roof Planes Table
  ensureSpace(44);
  doc.setFillColor("#e6e9dc");
  doc.rect(margin, y, contentWidth, 20, "F");
  doc.setFont("courier", "bold");
  doc.setFontSize(8);
  doc.setTextColor("#17231d");
  doc.text("PLANE ID", margin + 8, y + 13);
  doc.text("SURFACE NAME", margin + 74, y + 13);
  doc.text("CLASS", margin + 258, y + 13);
  doc.text("AREA", margin + 332, y + 13);
  doc.text("NORMAL CONF.", margin + 402, y + 13);
  doc.text("STATUS", margin + 476, y + 13);
  y += 20;

  for (const plane of planes.filter((p) => !p.ambiguous || walk.frames >= 4)) {
    ensureSpace(20);
    doc.setDrawColor("#d5dac6");
    doc.line(margin, y + 19, pageWidth - margin, y + 19);
    doc.setFont("courier", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor("#17231d");
    doc.text(plane.id.toUpperCase(), margin + 8, y + 13);
    doc.setFont("helvetica", "normal");
    doc.text(plane.name.slice(0, 30), margin + 74, y + 13);
    doc.text(plane.kind, margin + 258, y + 13);
    doc.setFont("courier", "normal");
    doc.text(`${plane.areaSqFt} sq ft`, margin + 332, y + 13);
    doc.text(plane.confidence.toFixed(2), margin + 402, y + 13);
    doc.setTextColor(plane.locked ? "#27693b" : "#7e5415");
    doc.text(plane.locked ? "LOCKED" : "OPEN", margin + 476, y + 13);
    y += 19;
  }
  y += 16;

  // Section 03: Findings & Voice-to-JSON Defects
  drawSectionHeading("03 · Condition & Defect Schedule", "Observed Roof Findings & Voice-Extracted Defects");
  if (findings.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor("#526055");
    doc.text("No localized structural defects or storm breaches recorded during this inspection.", margin, y);
    y += 18;
  } else {
    for (const f of findings) {
      const detailLines = doc.splitTextToSize(f.detail, contentWidth - 20) as string[];
      const cardHeight = 28 + detailLines.length * 12;
      ensureSpace(cardHeight + 8);
      doc.setFillColor("#f9f9f3");
      doc.setDrawColor(f.id.startsWith("vf-") ? "#1a6666" : "#b8bcad");
      doc.rect(margin, y, contentWidth, cardHeight, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor("#17231d");
      doc.text(`${f.label}${f.id.startsWith("vf-") ? "  [VOICE JSON]" : ""}`, margin + 10, y + 15);
      doc.setFont("courier", "normal");
      doc.setFontSize(8);
      doc.setTextColor("#8c2f22");
      doc.text(`PLANE ${f.planeId.toUpperCase()} · ${f.confidence.toFixed(2)} CONF`, pageWidth - margin - 10, y + 15, {
        align: "right",
      });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.7);
      doc.setTextColor("#2a3a32");
      doc.text(detailLines, margin + 10, y + 29);
      y += cardHeight + 8;
    }
  }
  y += 8;

  // Section 04: Photo Evidence Grid
  if (options.includePhotos && photos.length > 0) {
    drawSectionHeading("04 · Geotagged Site Photography", `Annotated Inspection Plates (${photos.length})`);
    const thumbW = (contentWidth - 14) / 2;
    const thumbImgH = 112;
    const thumbBoxH = 158;

    for (let i = 0; i < photos.length; i += 2) {
      ensureSpace(thumbBoxH + 10);
      for (let col = 0; col < 2; col += 1) {
        const photo = photos[i + col];
        if (!photo) continue;
        const x = margin + col * (thumbW + 14);
        doc.setFillColor("#f7f7f0");
        doc.setDrawColor("#b8bcad");
        doc.rect(x, y, thumbW, thumbBoxH, "FD");

        let rendered = false;
        if (photo.dataUrl.startsWith("data:image/")) {
          const fmt = photo.dataUrl.includes("image/png") ? "PNG" : "JPEG";
          try {
            doc.addImage(photo.dataUrl, fmt, x + 6, y + 6, thumbW - 12, thumbImgH, undefined, "FAST");
            rendered = true;
          } catch {
            rendered = false;
          }
        }
        if (!rendered) {
          doc.setFillColor("#e6e9dc");
          doc.rect(x + 6, y + 6, thumbW - 12, thumbImgH, "F");
          doc.setFont("courier", "normal");
          doc.setFontSize(8);
          doc.setTextColor("#526055");
          doc.text("Image preview unavailable", x + 14, y + 62);
        }

        doc.setFont("courier", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor("#17231d");
        doc.text(`#${photo.seq} · ${photo.filename.slice(0, 26)}`, x + 8, y + thumbImgH + 20);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor("#2a3a32");
        doc.text((photo.caption || "Geotagged inspection photo").slice(0, 44), x + 8, y + thumbImgH + 32);
        doc.setFont("courier", "normal");
        doc.setFontSize(7);
        doc.setTextColor("#526055");
        doc.text(
          `${photo.lat != null && photo.lon != null ? `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}` : "No GNSS fix"} · SHA256:${photo.sha256.slice(0, 12)}`,
          x + 8,
          y + thumbImgH + 44,
        );
      }
      y += thumbBoxH + 10;
    }
  }

  // Section 05: Cryptographic Chain Certificate & Sign-off
  if (options.includeChain) {
    drawSectionHeading("05 · Evidentiary Custody Certificate", "SHA-256 Ledger & Inspector Sign-Off");
    ensureSpace(94);
    doc.setFillColor("#f1f2ea");
    doc.setDrawColor(packet ? "#27693b" : "#7e5415");
    doc.setLineWidth(1);
    doc.rect(margin, y, contentWidth, 64, "FD");

    doc.setFont("courier", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(packet ? "#27693b" : "#7e5415");
    doc.text(
      packet
        ? `CUSTODY SEALED · ${packet.records.length} CHAINED RECORDS · TIER: ${packet.tier.toUpperCase()}`
        : "UNSEALED PROVISIONAL SURVEY · SEAL PACKET IN VAULT FOR MERKLE CERTIFICATE",
      margin + 10,
      y + 18,
    );
    doc.setFont("courier", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor("#17231d");
    doc.text(
      packet ? `Merkle Root: ${packet.merkle}` : `Active Keyframes: ${walk.frames}/${job.frameTarget} · Photos: ${photos.length}`,
      margin + 10,
      y + 34,
    );
    doc.setTextColor("#526055");
    doc.text(
      packet
        ? `Sealed At: ${formatShortDate(packet.sealedAt)} · Head/Delegate: ${packet.head.toUpperCase()} / ${packet.delegate.toUpperCase()}`
        : `Prepared: ${formatShortDate()} · Spatial Reference: ${job.code}`,
      margin + 10,
      y + 50,
    );
    y += 84;
  }

  // Footer Signature Lines
  ensureSpace(46);
  doc.setDrawColor("#17231d");
  doc.setLineWidth(0.6);
  doc.line(margin, y + 18, margin + 210, y + 18);
  doc.line(pageWidth - margin - 210, y + 18, pageWidth - margin, y + 18);
  doc.setFont("courier", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor("#526055");
  doc.text(`INSPECTOR: ${options.inspectorName.trim() || "FIELDWRIGHT OPERATOR"}`, margin, y + 30);
  doc.text(`CLIENT / RECIPIENT ACKNOWLEDGEMENT`, pageWidth - margin - 210, y + 30);

  // Page numbers
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont("courier", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor("#526055");
    doc.text(
      `Fieldwright Spatial Instrument · ${job.code} · Page ${p} of ${pageCount}`,
      pageWidth / 2,
      pageHeight - 22,
      { align: "center" },
    );
  }

  doc.save(`${job.code.toLowerCase()}-inspection-report.pdf`);
}

export function AtlasPdfReportPanel({
  job,
  walk,
  fix,
  packet,
  unitCostPerSquare,
  wasteOverride,
  defaultInspector,
}: {
  job: Job;
  walk: Walk;
  fix: Fix;
  packet?: Packet;
  unitCostPerSquare: number;
  wasteOverride: number | null;
  defaultInspector: string;
}) {
  const field = useField();
  const profile = field.userCompanyProfile;
  const [clientName, setClientName] = useState("");
  const [inspectorName, setInspectorName] = useState(profile.inspectorName || defaultInspector);
  const [summaryNotes, setSummaryNotes] = useState(walk.fieldNotes ?? "");
  const [recipientEmail, setRecipientEmail] = useState(profile.companyEmail || profile.replyToEmail || "desk@auctum.atlas");
  const [includePhotos, setIncludePhotos] = useState(true);
  const [includeChain, setIncludeChain] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [downloadedMsg, setDownloadedMsg] = useState("");

  const planes = livePlanes(job, walk).filter((p) => !p.ambiguous || walk.frames >= 4);
  const findings = liveFindings(job, walk).filter((f) => f.visible);
  const sheet = takeoff(job, walk, wasteOverride);
  const photos = walk.photos ?? [];
  const estMaterial = sheet.orderSquares * unitCostPerSquare;
  const lat = fix.mode === "gnss" && fix.lat != null ? fix.lat : job.lat;
  const lon = fix.mode === "gnss" && fix.lon != null ? fix.lon : job.lon;
  const execText = buildExecutiveSummary(job, walk, packet, sheet, summaryNotes);

  const handleDownloadPdf = () => {
    setDownloadedMsg("");
    generateInspectionPdf({
      job,
      walk,
      fix,
      packet,
      unitCostPerSquare,
      wasteOverride,
      options: {
        clientName,
        inspectorName,
        companyName: profile.companyName,
        companyContact: `${profile.companyPhone}${profile.companyEmail ? ` · ${profile.companyEmail}` : ""}`,
        licenseId: profile.licenseId,
        disclaimer: profile.reportDisclaimer,
        summaryNotes,
        includePhotos,
        includeChain,
      },
    });
    setDownloadedMsg(`Saved ${job.code.toLowerCase()}-inspection-report.pdf to your device.`);
  };

  const handleEmailReport = async () => {
    if (!recipientEmail.trim() || !recipientEmail.includes("@")) {
      setDownloadedMsg("Enter a valid recipient email address to queue or send report.");
      return;
    }
    const created = await field.queueEmail({
      to: recipientEmail.trim(),
      cc: profile.replyToEmail,
      subject: `${job.code} · Inspection Summary Report (${job.address})`,
      body: `${execText}\n\nPrepared by: ${inspectorName} (${profile.companyName}${profile.licenseId ? `, Cert ${profile.licenseId}` : ""})\nEstimated Material Allowance: ${money(estMaterial)}\nAttached Photos: ${photos.length}\n\n${profile.reportDisclaimer}`,
      jobCode: job.code,
      attachmentKind: "pdf-summary",
      attachmentNames: [
        `${job.code.toLowerCase()}-inspection-report.pdf`,
        ...photos.map((p) => p.filename),
      ],
    });
    setDownloadedMsg(
      created.status === "queued"
        ? `Offline: Report email queued for ${created.to} and will auto-send when signal returns.`
        : created.dispatchDetail || `Dispatched report summary email for ${created.to}.`,
    );
  };

  return (
    <section className="mt-5 border border-line bg-paper">
      {/* Controls (hidden in @media print) */}
      <div className="no-print border-b border-line bg-paper-warm p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-oxblood">Client deliverable · PDF generator</p>
            <h3 className="wordmark mt-1 text-2xl">Inspection Summary Report</h3>
            <p className="mt-1 max-w-xl text-xs text-sage">
              Generate a client-ready inspection report with geometry schedule, defect findings, geotagged site plates, and Merkle custody seal—works offline on device.
            </p>
          </div>
          <span className={`stamp ${packet ? "text-verified" : "text-review"}`}>
            {packet ? `Sealed · ${packet.tier}` : "Provisional Draft"}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-sage">
            Client / Owner / Adjuster Name
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="e.g. Oakridge Homeowners Assoc. / Claim #4419"
              className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
            />
          </label>
          <label className="block text-xs text-sage">
            Prepared By (Inspector / Firm)
            <input
              type="text"
              value={inspectorName}
              onChange={(e) => setInspectorName(e.target.value)}
              placeholder="Fieldwright Certified Survey"
              className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
            />
          </label>
        </div>

        <label className="mt-3 block text-xs text-sage">
          Custom Client Remarks (appended to Executive Overview)
          <textarea
            rows={2}
            value={summaryNotes}
            onChange={(e) => setSummaryNotes(e.target.value)}
            placeholder="Optional site context, recommended repair scope, or warranty notes..."
            className="mt-1 w-full border border-line-strong bg-paper p-2.5 text-sm text-ink"
          />
        </label>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-ink">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={includePhotos}
              onChange={(e) => setIncludePhotos(e.target.checked)}
              className="size-4 accent-ink"
            />
            <span>Include inspection photos ({photos.length})</span>
          </label>
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={includeChain}
              onChange={(e) => setIncludeChain(e.target.checked)}
              className="size-4 accent-ink"
            />
            <span>Include SHA-256 custody certificate</span>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex min-h-11 items-center gap-2 bg-ink px-4 text-xs font-medium text-paper sm:text-sm"
          >
            <FileDown className="size-4" aria-hidden />
            <span>Download Client PDF (.pdf)</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className="inline-flex min-h-11 items-center gap-2 border border-line-strong bg-paper px-4 text-xs font-medium text-ink sm:text-sm"
          >
            {previewOpen ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            <span>{previewOpen ? "Hide Print Sheet" : "Preview & Print Sheet"}</span>
          </button>
          {previewOpen && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center gap-2 border border-teal bg-teal px-4 text-xs font-medium text-paper sm:text-sm"
            >
              <Printer className="size-4" aria-hidden />
              <span>Print / Save as PDF</span>
            </button>
          )}
        </div>

        <div className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <input
            type="email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            placeholder="Client / carrier email (queues offline till online)"
            className="min-h-10 w-full border border-line-strong bg-paper px-3 text-xs text-ink"
          />
          <button
            type="button"
            onClick={() => void handleEmailReport()}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 border border-ink bg-paper px-3.5 text-xs font-medium text-ink"
          >
            <Mail className="size-3.5" aria-hidden />
            <span>{field.online ? "Email Report Now" : "Queue Report Email Offline"}</span>
          </button>
        </div>

        {downloadedMsg && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-verified">
            <CheckCircle2 className="size-3.5" aria-hidden />
            <span>{downloadedMsg}</span>
          </p>
        )}
      </div>

      {/* Client-Ready Printable Preview Sheet */}
      {previewOpen && (
        <div className="print-report-sheet bg-white p-5 text-[#17231d] sm:p-8">
          {/* Masthead */}
          <div className="print-avoid-break flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#17231d] pb-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8c2f22]">
                {profile.companyName || "Fieldwright · Auctum Atlas Desk"}
              </p>
              <h4 className="wordmark mt-1 text-2xl text-[#17231d]">
                Client Roof &amp; Structure Inspection Summary
              </h4>
              <p className="mt-1 text-xs text-[#526055]">
                {job.address} · {job.place}
              </p>
            </div>
            <div className="text-right font-mono text-xs">
              <p className="font-semibold text-[#17231d]">{job.code}</p>
              <p className={packet ? "text-[#27693b]" : "text-[#7e5415]"}>
                {packet ? `SEALED · ${packet.tier.toUpperCase()}` : "PROVISIONAL DRAFT"}
              </p>
              <p className="text-[#526055]">{formatShortDate()}</p>
            </div>
          </div>

          {/* Stakeholder Metadata */}
          <div className="print-avoid-break mt-4 grid gap-4 border border-[#d5dac6] bg-[#f7f7f0] p-3 text-xs sm:grid-cols-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#526055]">Prepared For</p>
              <p className="mt-0.5 text-sm font-semibold">{clientName.trim() || "Property Owner / Claims Desk"}</p>
              <p className="mt-0.5 text-[#526055]">
                GNSS: {lat.toFixed(5)}, {lon.toFixed(5)} ({fix.mode.toUpperCase()})
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#526055]">Inspecting Unit</p>
              <p className="mt-0.5 text-sm font-semibold">
                {inspectorName.trim() || "Fieldwright Survey Unit"}
                {profile.licenseId ? ` · ${profile.licenseId}` : ""}
              </p>
              <p className="mt-0.5 text-[#526055]">
                {job.roofClass} · {walk.ocrConfirmed ? job.truthLabel : `${job.misread} (unconfirmed)`}
              </p>
            </div>
          </div>

          {/* Executive Summary & Metrics */}
          <div className="print-avoid-break mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8c2f22]">01 · Executive Overview</p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#17231d]">{execText}</p>
            <div className="mt-3 grid grid-cols-2 gap-px border border-[#b8bcad] bg-[#b8bcad] sm:grid-cols-4">
              <div className="bg-white p-2.5">
                <p className="font-mono text-[10px] text-[#526055]">NET ROOF AREA</p>
                <p className="stat mt-1 text-base font-semibold">{Math.round(sheet.areaSqFt).toLocaleString()} sq ft</p>
              </div>
              <div className="bg-white p-2.5">
                <p className="font-mono text-[10px] text-[#526055]">ORDER (+{Math.round(sheet.waste * 100)}% WASTE)</p>
                <p className="stat mt-1 text-base font-semibold">{sheet.orderSquares.toFixed(2)} sq</p>
              </div>
              <div className="bg-white p-2.5">
                <p className="font-mono text-[10px] text-[#526055]">SLOPE / PITCH</p>
                <p className="stat mt-1 text-base font-semibold">
                  {sheet.pitchLabel} · {sheet.pitchDeg.toFixed(1)}°
                </p>
              </div>
              <div className="bg-white p-2.5">
                <p className="font-mono text-[10px] text-[#526055]">MATERIAL ESTIMATE</p>
                <p className="stat mt-1 text-base font-semibold">{money(estMaterial)}</p>
              </div>
            </div>
          </div>

          {/* Plane & Linear Edge Schedule */}
          <div className="print-avoid-break mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8c2f22]">
              02 · Spatial Takeoff &amp; Roof Plane Schedule
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 border border-[#d5dac6] bg-[#f7f7f0] px-3 py-2 font-mono text-xs sm:grid-cols-6">
              <div>
                <span className="block text-[10px] text-[#526055]">RIDGE</span>
                <span>{feet(sheet.ridgeLf)}</span>
              </div>
              <div>
                <span className="block text-[10px] text-[#526055]">HIP</span>
                <span>{feet(sheet.hipLf)}</span>
              </div>
              <div>
                <span className="block text-[10px] text-[#526055]">EAVE</span>
                <span>{feet(sheet.eaveLf)}</span>
              </div>
              <div>
                <span className="block text-[10px] text-[#526055]">BUNDLES</span>
                <span>{sheet.bundles == null ? "Membrane" : sheet.bundles}</span>
              </div>
              <div>
                <span className="block text-[10px] text-[#526055]">EAVE SCALE</span>
                <span>{walk.scaleFt != null ? `${walk.scaleFt.toFixed(1)} ft` : "Unscaled"}</span>
              </div>
              <div>
                <span className="block text-[10px] text-[#526055]">RATE / SQ</span>
                <span>{money(unitCostPerSquare)}</span>
              </div>
            </div>

            <div className="mt-2 overflow-x-auto border border-[#d5dac6]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#d5dac6] bg-[#eceee3] font-mono text-[10px] text-[#526055]">
                    <th className="px-2.5 py-1.5">PLANE</th>
                    <th className="px-2.5 py-1.5">SURFACE</th>
                    <th className="px-2.5 py-1.5">CLASS</th>
                    <th className="px-2.5 py-1.5">AREA</th>
                    <th className="px-2.5 py-1.5">CONF.</th>
                    <th className="px-2.5 py-1.5">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {planes.map((plane) => (
                    <tr key={plane.id} className="border-b border-[#eceee3] last:border-b-0">
                      <td className="stat px-2.5 py-1.5">{plane.id.toUpperCase()}</td>
                      <td className="px-2.5 py-1.5">{plane.name}</td>
                      <td className="px-2.5 py-1.5 capitalize text-[#526055]">{plane.kind}</td>
                      <td className="stat px-2.5 py-1.5">{plane.areaSqFt} sq ft</td>
                      <td className="stat px-2.5 py-1.5">{plane.confidence.toFixed(2)}</td>
                      <td className={`stat px-2.5 py-1.5 ${plane.locked ? "text-[#27693b]" : "text-[#7e5415]"}`}>
                        {plane.locked ? "LOCKED" : "OPEN"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Condition & Findings */}
          <div className="print-avoid-break mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8c2f22]">
              03 · Condition &amp; Defect Findings ({findings.length})
            </p>
            {findings.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#526055]">
                No structural defects or storm breaches flagged during this inspection.
              </p>
            ) : (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {findings.map((f) => (
                  <div key={f.id} className="border border-[#d5dac6] bg-[#f9f9f3] p-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold">
                        {f.label}
                        {f.id.startsWith("vf-") && (
                          <span className="ml-1.5 border border-[#1a6666] px-1 py-0.5 font-mono text-[9px] text-[#1a6666]">
                            VOICE JSON
                          </span>
                        )}
                      </p>
                      <span className="font-mono text-[10px] text-[#8c2f22]">
                        {f.planeId.toUpperCase()} · {f.confidence.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#526055]">{f.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Annotated Site Photos */}
          {includePhotos && photos.length > 0 && (
            <div className="mt-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8c2f22]">
                04 · Geotagged Site Photography ({photos.length})
              </p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {photos.map((photo) => (
                  <figure key={photo.id} className="print-avoid-break border border-[#d5dac6] bg-[#f7f7f0] p-2">
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || photo.filename}
                      className="h-36 w-full object-cover"
                    />
                    <figcaption className="mt-1.5 text-xs">
                      <p className="font-mono text-[10px] font-semibold">
                        #{photo.seq} · {photo.filename}
                      </p>
                      <p className="text-[#17231d]">{photo.caption || "Site photo evidence"}</p>
                      <p className="font-mono text-[10px] text-[#526055]">
                        {photo.lat != null && photo.lon != null
                          ? `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}`
                          : "No GNSS fix"}{" "}
                        · SHA256:{photo.sha256.slice(0, 12)}
                      </p>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}

          {/* Cryptographic Certificate & Signature Block */}
          {includeChain && (
            <div className="print-avoid-break mt-5 border border-[#17231d] bg-[#f1f2ea] p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#27693b]">
                05 · Evidentiary Custody Certificate
              </p>
              <p className="stat mt-1 break-all text-xs">
                {packet
                  ? `Merkle Root: ${packet.merkle} (${packet.records.length} hash-linked records · Sealed ${formatShortDate(packet.sealedAt)})`
                  : `Draft survey (${walk.frames}/${job.frameTarget} perimeter frames recorded). Seal in Vault to bind cryptographic Merkle custody.`}
              </p>
            </div>
          )}

          <div className="print-avoid-break mt-8 grid gap-6 sm:grid-cols-2">
            <div>
              <div className="h-8 border-b border-[#17231d]" />
              <p className="mt-1 font-mono text-[10px] text-[#526055]">
                INSPECTOR SIGNATURE · {inspectorName.trim() || "FIELDWRIGHT UNIT"}
              </p>
            </div>
            <div>
              <div className="h-8 border-b border-[#17231d]" />
              <p className="mt-1 font-mono text-[10px] text-[#526055]">CLIENT / ADJUSTER ACKNOWLEDGEMENT</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
