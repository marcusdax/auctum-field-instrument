import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { jsPDF } from "jspdf";
import {
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  FileDown,
  Images,
  Mail,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { auth, loadFormTemplatesFromFirestore, syncFormSubmissionToFirestore } from "@/field/firebase";
import { triggerHaptic } from "@/field/haptics";
import {
  resolveAutoPopulatedValues,
  type FormSubmission,
  type FormTemplate,
  type Job,
  type SitePhoto,
  type Walk,
} from "@/field/model";
import { useField, type Packet } from "@/field/store";

function generateFormPdf(input: {
  template: FormTemplate;
  values: Record<string, string | boolean>;
  job: Job;
  photos: SitePhoto[];
  inspectorName: string;
  companyName: string;
  companyAddress: string;
  disclaimer: string;
}) {
  const { template, values, job, photos, inspectorName, companyName, companyAddress, disclaimer } = input;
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

  // Masthead
  doc.setFillColor("#17231d");
  doc.rect(margin, y, contentWidth, 56, "F");
  doc.setFont("courier", "bold");
  doc.setFontSize(8);
  doc.setTextColor("#d5dac6");
  doc.text(`${companyName.toUpperCase()} · ${template.code} (v${template.version})`, margin + 12, y + 18);
  doc.setFont("times", "bold");
  doc.setFontSize(16);
  doc.setTextColor("#f1f2ea");
  doc.text(template.title.slice(0, 56), margin + 12, y + 40);
  doc.setFont("courier", "normal");
  doc.setFontSize(8);
  doc.text(job.code, pageWidth - margin - 12, y + 40, { align: "right" });
  y += 70;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor("#526055");
  doc.text(`Inspector: ${inspectorName} · ${companyAddress}`, margin, y);
  y += 18;

  // Populated fields
  for (const fld of template.fields) {
    const raw = values[fld.id];
    const displayVal =
      typeof raw === "boolean" ? (raw ? "YES — Verified" : "NO / Unchecked") : String(raw ?? "—");
    const wrapped = doc.splitTextToSize(displayVal || "—", contentWidth - 16) as string[];
    const boxH = 22 + wrapped.length * 12;
    ensureSpace(boxH + 6);
    doc.setFillColor("#f9f9f3");
    doc.setDrawColor("#c7cabd");
    doc.rect(margin, y, contentWidth, boxH, "FD");
    doc.setFont("courier", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor("#8c2f22");
    doc.text(
      `${fld.label.toUpperCase()}${fld.autoBind !== "none" ? "  [AUTO]" : ""}`,
      margin + 8,
      y + 13,
    );
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor("#17231d");
    doc.text(wrapped, margin + 8, y + 26);
    y += boxH + 6;
  }

  // Auto-populated survey images
  if (photos.length > 0) {
    y += 10;
    ensureSpace(40);
    doc.setFont("courier", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor("#8c2f22");
    doc.text(`AUTO-POPULATED SITE PHOTOGRAPHY (${photos.length})`, margin, y);
    y += 14;
    const thumbW = (contentWidth - 14) / 2;
    const thumbImgH = 108;
    const thumbBoxH = 152;
    for (let i = 0; i < photos.length; i += 2) {
      ensureSpace(thumbBoxH + 8);
      for (let col = 0; col < 2; col += 1) {
        const photo = photos[i + col];
        if (!photo) continue;
        const x = margin + col * (thumbW + 14);
        doc.setFillColor("#f7f7f0");
        doc.setDrawColor("#b8bcad");
        doc.rect(x, y, thumbW, thumbBoxH, "FD");
        if (photo.dataUrl.startsWith("data:image/")) {
          const fmt = photo.dataUrl.includes("image/png") ? "PNG" : "JPEG";
          try {
            doc.addImage(photo.dataUrl, fmt, x + 6, y + 6, thumbW - 12, thumbImgH, undefined, "FAST");
          } catch {
            // ignore image embed error
          }
        }
        doc.setFont("courier", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor("#17231d");
        doc.text(`#${photo.seq} · ${photo.filename.slice(0, 26)}`, x + 8, y + thumbImgH + 20);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor("#2a3a32");
        doc.text((photo.caption || "Geotagged inspection photo").slice(0, 40), x + 8, y + thumbImgH + 32);
        doc.setFont("courier", "normal");
        doc.setFontSize(7);
        doc.setTextColor("#526055");
        doc.text(
          `${photo.lat != null && photo.lon != null ? `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}` : "No GNSS"} · ${photo.sha256.slice(0, 12)}`,
          x + 8,
          y + thumbImgH + 43,
        );
      }
      y += thumbBoxH + 8;
    }
  }

  // Disclaimer
  ensureSpace(42);
  y += 10;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(7.5);
  doc.setTextColor("#526055");
  const discLines = doc.splitTextToSize(disclaimer, contentWidth) as string[];
  doc.text(discLines, margin, y);

  doc.save(`${job.code.toLowerCase()}-${template.code.toLowerCase()}.pdf`);
}

export function FieldFormsDrawer({
  open,
  onClose,
  job,
  walk,
  packet,
  onOpenSettingsEmail,
}: {
  open: boolean;
  onClose: () => void;
  job: Job;
  walk: Walk;
  packet?: Packet;
  onOpenSettingsEmail?: () => void;
}) {
  const field = useField();
  const importRef = useRef<HTMLInputElement>(null);
  const [showAllDrafts, setShowAllDrafts] = useState(false);

  const availableTemplates = useMemo(
    () =>
      showAllDrafts
        ? field.formTemplates
        : field.formTemplates.filter((t) => t.transferredToField),
    [field.formTemplates, showAllDrafts],
  );

  const [selectedTplId, setSelectedTplId] = useState<string>(availableTemplates[0]?.id ?? "");
  const activeTemplate =
    availableTemplates.find((t) => t.id === selectedTplId) ?? availableTemplates[0] ?? null;

  const photos = useMemo(() => walk.photos ?? [], [walk.photos]);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [recipientEmail, setRecipientEmail] = useState(
    field.userCompanyProfile.companyEmail || field.userCompanyProfile.replyToEmail || "desk@auctum.atlas",
  );
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [pullingCloud, setPullingCloud] = useState(false);

  const repopulate = (tpl: FormTemplate | null) => {
    if (!tpl) {
      setValues({});
      setSelectedPhotoIds([]);
      return;
    }
    const resolved = resolveAutoPopulatedValues(tpl, {
      job,
      walk,
      unitCostPerSquare: field.unitCostPerSquare,
      wasteOverride: field.wasteOverride,
      merkleRootHex: packet?.merkle,
      profile: field.userCompanyProfile,
      authEmail: auth.currentUser?.email,
    });
    setValues(resolved);
    setSelectedPhotoIds(tpl.includeSurveyImages ? photos.map((p) => p.id) : []);
  };

  useEffect(() => {
    if (!open) return;
    setStatusMsg("");
    setErrorMsg("");
    if (activeTemplate) {
      repopulate(activeTemplate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeTemplate?.id, job.id, photos.length]);

  if (!open) return null;

  const selectedPhotos = photos.filter((p) => selectedPhotoIds.includes(p.id));
  const jobSubmissions = field.formSubmissions.filter((s) => s.jobId === job.id);

  const handleTogglePhoto = (photoId: string) => {
    setSelectedPhotoIds((prev) =>
      prev.includes(photoId) ? prev.filter((id) => id !== photoId) : [...prev, photoId],
    );
  };

  const handleSaveSubmission = async (status: "draft" | "submitted") => {
    if (!activeTemplate) return;
    setErrorMsg("");
    const submission: FormSubmission = {
      id: `sub-${job.id}-${activeTemplate.id}-${Date.now()}`.slice(0, 64),
      templateId: activeTemplate.id,
      templateTitle: activeTemplate.title,
      jobId: job.id,
      jobCode: job.code,
      submittedAt: new Date().toISOString(),
      inspectorName: field.userCompanyProfile.inspectorName,
      companyName: field.userCompanyProfile.companyName,
      values,
      attachedPhotoIds: selectedPhotoIds,
      status,
    };
    field.saveFormSubmission(submission);
    const hapticNote = triggerHaptic("success", field.integrationSettings.hapticSoundEnabled);
    if (field.online && auth.currentUser?.emailVerified) {
      try {
        await syncFormSubmissionToFirestore(auth.currentUser, submission);
        setStatusMsg(
          `Saved "${activeTemplate.code}" for ${job.code} (${selectedPhotos.length} photos) & synced to cloud · ${hapticNote}.`,
        );
        return;
      } catch {
        // Saved locally cleanly
      }
    }
    setStatusMsg(
      `Saved "${activeTemplate.code}" locally with ${selectedPhotos.length} photo(s) · ${hapticNote}.`,
    );
  };

  const handleDownloadPdf = () => {
    if (!activeTemplate) return;
    generateFormPdf({
      template: activeTemplate,
      values,
      job,
      photos: selectedPhotos,
      inspectorName: field.userCompanyProfile.inspectorName,
      companyName: field.userCompanyProfile.companyName,
      companyAddress: field.userCompanyProfile.companyAddress,
      disclaimer: field.userCompanyProfile.reportDisclaimer,
    });
    setStatusMsg(`Downloaded ${job.code.toLowerCase()}-${activeTemplate.code.toLowerCase()}.pdf with ${selectedPhotos.length} survey photo(s).`);
  };

  const handleEmailForm = async () => {
    if (!activeTemplate) return;
    setErrorMsg("");
    if (!recipientEmail.trim() || !recipientEmail.includes("@")) {
      setErrorMsg("Enter a valid recipient email address.");
      return;
    }
    const fieldSummary = activeTemplate.fields
      .map((f) => {
        const val = values[f.id];
        return `${f.label}: ${typeof val === "boolean" ? (val ? "Yes" : "No") : val || "—"}`;
      })
      .join("\n");
    const photoSummary =
      selectedPhotos.length > 0
        ? `\n\nAuto-Attached Survey Photos (${selectedPhotos.length}):\n` +
          selectedPhotos
            .map(
              (p) =>
                `- #${p.seq} ${p.filename} (${p.lat?.toFixed(4) ?? "n/a"}, ${p.lon?.toFixed(4) ?? "n/a"}) · SHA256:${p.sha256.slice(0, 14)}`,
            )
            .join("\n")
        : "";

    const queued = await field.queueEmail({
      to: recipientEmail.trim(),
      cc: field.userCompanyProfile.replyToEmail,
      subject: `${job.code} · ${activeTemplate.title} (${job.address})`,
      body: `Company: ${field.userCompanyProfile.companyName}\nInspector: ${field.userCompanyProfile.inspectorName} (${field.userCompanyProfile.licenseId})\n\n${fieldSummary}${photoSummary}`,
      jobCode: job.code,
      attachmentKind: "populated-form",
      attachmentNames: [
        `${job.code.toLowerCase()}-${activeTemplate.code.toLowerCase()}.pdf`,
        ...selectedPhotos.map((p) => p.filename),
      ],
    });
    if (queued.status === "queued") {
      setStatusMsg(`Offline: Form email queued for ${queued.to}. It will send automatically when back online.`);
    } else {
      setStatusMsg(queued.dispatchDetail || `Dispatched form email for ${queued.to}.`);
    }
  };

  const handlePullCloudTemplates = async () => {
    if (!field.online || !auth.currentUser?.emailVerified) {
      setErrorMsg("Sign in online to pull paired templates from Auctum.atlas cloud.");
      return;
    }
    setPullingCloud(true);
    setErrorMsg("");
    try {
      const remote = await loadFormTemplatesFromFirestore(auth.currentUser);
      if (remote.length > 0) {
        field.importFormTemplates(remote);
        setStatusMsg(`Pulled ${remote.length} paired template(s) from Auctum.atlas cloud.`);
      } else {
        setStatusMsg("No cloud templates found yet; using local paired templates.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load cloud templates.");
    } finally {
      setPullingCloud(false);
    }
  };

  const handleImportTemplateFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { templates?: FormTemplate[] } | FormTemplate[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.templates)
          ? parsed.templates
          : [];
      const valid = list.filter((t) => t && typeof t.id === "string" && Array.isArray(t.fields));
      if (valid.length === 0) {
        setErrorMsg("Invalid .fwform.json file.");
        return;
      }
      field.importFormTemplates(valid.map((t) => ({ ...t, transferredToField: true })));
      setSelectedTplId(valid[0]!.id);
      setStatusMsg(`Imported ${valid.length} Atlas form template(s) onto this Fieldwright device.`);
    } catch {
      setErrorMsg("Could not parse .fwform.json template file.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-label="Fieldwright Auto-Populated Survey Forms"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-ink bg-paper text-ink shadow-xl">
        <input
          ref={importRef}
          type="file"
          accept=".json,.fwform.json,application/json"
          className="hidden"
          onChange={(e) => void handleImportTemplateFile(e)}
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line bg-paper-warm px-4 py-3">
          <div>
            <p className="eyebrow text-oxblood">{job.code} · Auto-populated field forms</p>
            <h2 className="wordmark text-xl">{job.address}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close survey forms"
            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-line-strong bg-paper text-ink"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Template Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {availableTemplates.map((tpl) => {
              const active = activeTemplate?.id === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTplId(tpl.id)}
                  className={`min-h-9 border px-2.5 text-xs ${
                    active ? "border-ink bg-ink text-paper font-medium" : "border-line-strong bg-paper text-ink"
                  }`}
                >
                  {tpl.code}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-sage mr-1">
              <input
                type="checkbox"
                checked={showAllDrafts}
                onChange={(e) => setShowAllDrafts(e.target.checked)}
                className="size-3.5 accent-ink"
              />
              <span>Show Atlas drafts</span>
            </label>
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-paper px-2 text-[11px] text-ink"
            >
              <Upload className="size-3" aria-hidden />
              <span>Import</span>
            </button>
            <button
              type="button"
              disabled={pullingCloud}
              onClick={() => void handlePullCloudTemplates()}
              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-paper px-2 text-[11px] text-ink disabled:opacity-40"
            >
              <Cloud className="size-3" aria-hidden />
              <span>Pull</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {statusMsg && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-verified bg-elevated px-3 py-2 text-xs text-verified">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                <span>{statusMsg}</span>
              </span>
              {onOpenSettingsEmail && (
                <button
                  type="button"
                  onClick={onOpenSettingsEmail}
                  className="border border-verified bg-paper px-2 py-0.5 text-[11px] text-ink"
                >
                  View Email Queue
                </button>
              )}
            </div>
          )}
          {errorMsg && <p className="border border-oxblood bg-elevated px-3 py-2 text-xs text-oxblood">{errorMsg}</p>}

          {activeTemplate ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2 border border-line p-3 bg-paper-warm">
                <div>
                  <p className="eyebrow">
                    {activeTemplate.category} · v{activeTemplate.version} · Paired to {activeTemplate.pairedDeviceTag}
                  </p>
                  <h3 className="wordmark text-lg">{activeTemplate.title}</h3>
                  <p className="text-xs text-sage mt-0.5">{activeTemplate.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => repopulate(activeTemplate)}
                  className="inline-flex min-h-9 items-center gap-1.5 border border-line-strong bg-paper px-2.5 text-xs text-ink"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  <span>Re-populate from Survey</span>
                </button>
              </div>

              {/* Fields */}
              <div className="grid gap-3 sm:grid-cols-2">
                {activeTemplate.fields.map((fld) => {
                  const val = values[fld.id];
                  const isWide = fld.type === "textarea" || fld.type === "checkbox";
                  return (
                    <div key={fld.id} className={isWide ? "sm:col-span-2" : ""}>
                      {fld.type === "checkbox" ? (
                        <label className="flex min-h-10 cursor-pointer items-center gap-2 border border-line-strong bg-elevated px-3 py-2 text-xs text-ink">
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => setValues((prev) => ({ ...prev, [fld.id]: e.target.checked }))}
                            className="size-4 accent-ink"
                          />
                          <span>
                            {fld.label}
                            {fld.required ? " *" : ""}
                          </span>
                        </label>
                      ) : (
                        <label className="block text-xs text-sage">
                          <span className="flex items-center justify-between gap-1">
                            <span>
                              {fld.label}
                              {fld.required ? " *" : ""}
                            </span>
                            {fld.autoBind !== "none" && (
                              <span className="font-mono text-[9px] text-teal">AUTO-FILLED</span>
                            )}
                          </span>
                          {fld.type === "textarea" ? (
                            <textarea
                              rows={3}
                              value={String(val ?? "")}
                              onChange={(e) => setValues((prev) => ({ ...prev, [fld.id]: e.target.value }))}
                              className="mt-1 w-full border border-line-strong bg-paper p-2 text-xs text-ink"
                            />
                          ) : fld.type === "select" ? (
                            <select
                              value={String(val ?? "")}
                              onChange={(e) => setValues((prev) => ({ ...prev, [fld.id]: e.target.value }))}
                              className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                            >
                              {(fld.options ?? []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={fld.type === "number" ? "number" : fld.type === "date" ? "date" : "text"}
                              value={String(val ?? "")}
                              onChange={(e) => setValues((prev) => ({ ...prev, [fld.id]: e.target.value }))}
                              className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                            />
                          )}
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Auto-Populated Survey Photos */}
              {activeTemplate.includeSurveyImages && (
                <section className="border border-line p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="eyebrow flex items-center gap-1.5">
                      <Images className="size-3.5 text-teal" aria-hidden />
                      <span>
                        Auto-populated survey images ({selectedPhotos.length}/{photos.length})
                      </span>
                    </p>
                    {photos.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedPhotoIds(
                            selectedPhotoIds.length === photos.length ? [] : photos.map((p) => p.id),
                          )
                        }
                        className="text-[11px] text-teal underline"
                      >
                        {selectedPhotoIds.length === photos.length ? "Clear all" : "Select all"}
                      </button>
                    )}
                  </div>
                  {photos.length === 0 ? (
                    <p className="text-xs text-sage">
                      No geotagged survey photos on {job.code} yet. Capture frames on the camera rig or upload in Photos to auto-attach here.
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {photos.map((photo) => {
                        const checked = selectedPhotoIds.includes(photo.id);
                        return (
                          <label
                            key={photo.id}
                            className={`flex cursor-pointer items-start gap-2 border p-2 text-xs ${
                              checked ? "border-ink bg-elevated" : "border-line bg-paper opacity-70"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleTogglePhoto(photo.id)}
                              className="mt-1 size-4 shrink-0 accent-ink"
                            />
                            <img
                              src={photo.dataUrl}
                              alt={photo.caption || photo.filename}
                              className="size-16 shrink-0 border border-line object-cover"
                            />
                            <div className="min-w-0">
                              <p className="font-mono text-[10px] font-semibold truncate">
                                #{photo.seq} · {photo.filename}
                              </p>
                              <p className="text-xs text-ink truncate">
                                {photo.caption || "Geotagged inspection photo"}
                              </p>
                              <p className="font-mono text-[10px] text-sage">
                                {photo.lat != null && photo.lon != null
                                  ? `${photo.lat.toFixed(4)}, ${photo.lon.toFixed(4)}`
                                  : "No GNSS"}{" "}
                                · {photo.sha256.slice(0, 10)}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Delivery / Action Bar */}
              <section className="border border-ink bg-paper-warm p-3 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveSubmission("submitted")}
                    className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 bg-ink px-3 text-xs font-medium text-paper"
                  >
                    <ClipboardCheck className="size-4" aria-hidden />
                    <span>Save Populated Form</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-paper px-3 text-xs font-medium text-ink"
                  >
                    <FileDown className="size-4" aria-hidden />
                    <span>Export PDF ({selectedPhotos.length} img)</span>
                  </button>
                </div>

                <div className="grid gap-2 border-t border-line pt-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="Recipient email (queues offline till online)"
                    className="min-h-10 w-full border border-line-strong bg-paper px-2.5 text-xs text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => void handleEmailForm()}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 border border-ink bg-elevated px-3 text-xs font-medium text-ink"
                  >
                    <Mail className="size-3.5" aria-hidden />
                    <span>{field.online ? "Email Form Now" : "Queue Email Offline"}</span>
                  </button>
                </div>
              </section>

              {/* Saved Submissions History for Active Job */}
              {jobSubmissions.length > 0 && (
                <section className="border border-line p-3 space-y-2">
                  <p className="eyebrow">Saved forms on {job.code} ({jobSubmissions.length})</p>
                  <ul className="divide-y divide-line text-xs">
                    {jobSubmissions.slice(0, 6).map((sub) => (
                      <li key={sub.id} className="flex items-center justify-between gap-2 py-2">
                        <div>
                          <p className="font-medium text-ink">{sub.templateTitle}</p>
                          <p className="stat text-[11px] text-sage">
                            {new Date(sub.submittedAt).toLocaleString()} · {sub.attachedPhotoIds.length} photo(s)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTplId(sub.templateId);
                            setValues(sub.values);
                            setSelectedPhotoIds(sub.attachedPhotoIds);
                            setStatusMsg(`Loaded saved form record from ${new Date(sub.submittedAt).toLocaleTimeString()}.`);
                          }}
                          className="border border-line-strong bg-paper px-2 py-1 text-[11px] text-ink"
                        >
                          Reload
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <p className="border border-line p-4 text-xs text-sage">
              No templates transferred to this paired device yet. Toggle &ldquo;Show Atlas drafts&rdquo; or transfer a template from Atlas.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
