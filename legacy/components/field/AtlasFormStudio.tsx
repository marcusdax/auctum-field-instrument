import { useRef, useState, type ChangeEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FilePlus2,
  Plus,
  Send,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import { auth, loadFormTemplatesFromFirestore, syncFormTemplateToFirestore } from "@/field/firebase";
import { triggerHaptic } from "@/field/haptics";
import {
  FORM_BIND_LABELS,
  type FormAutoBind,
  type FormFieldDef,
  type FormFieldType,
  type FormTemplate,
} from "@/field/model";
import { useField } from "@/field/store";

const BIND_KEYS = Object.keys(FORM_BIND_LABELS) as FormAutoBind[];
const FIELD_TYPES: FormFieldType[] = ["text", "textarea", "number", "select", "checkbox", "date"];

function createBlankTemplate(pairedDeviceTag: string, count: number): FormTemplate {
  const num = count + 1;
  return {
    id: `tpl-custom-${Date.now()}`,
    code: `ATLAS-TPL-${String(num).padStart(2, "0")}`,
    title: `Custom Field Form #${num}`,
    category: "Custom Inspection",
    description: "Created in Auctum.atlas template designer for paired Fieldwright survey handsets.",
    source: "auctum.atlas",
    version: 1,
    updatedAt: new Date().toISOString(),
    transferredToField: false,
    pairedDeviceTag,
    includeSurveyImages: true,
    fields: [
      { id: `fld-${Date.now()}-1`, label: "Parcel Code", type: "text", required: true, autoBind: "job.code" },
      { id: `fld-${Date.now()}-2`, label: "Site Street Address", type: "text", required: true, autoBind: "job.address" },
      { id: `fld-${Date.now()}-3`, label: "Measured Roof Pitch", type: "text", autoBind: "takeoff.pitch" },
      { id: `fld-${Date.now()}-4`, label: "Field Defects & Findings", type: "textarea", autoBind: "findings.summary" },
      { id: `fld-${Date.now()}-5`, label: "Inspector Full Name", type: "text", autoBind: "user.name" },
    ],
  };
}

export function AtlasFormStudio({
  onJumpToSurveyForms,
}: {
  onJumpToSurveyForms?: () => void;
}) {
  const field = useField();
  const templates = field.formTemplates;
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id ?? "");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const selected = templates.find((t) => t.id === selectedId) ?? templates[0] ?? null;

  const updateSelected = (patch: Partial<FormTemplate>) => {
    if (!selected) return;
    field.upsertFormTemplate({
      ...selected,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCreateTemplate = () => {
    const next = createBlankTemplate(field.integrationSettings.pairedDeviceTag, templates.length);
    field.upsertFormTemplate(next);
    setSelectedId(next.id);
    setErrorMsg("");
    setStatusMsg(`Created draft template ${next.code} on Auctum.atlas.`);
  };

  const handleCloneTemplate = () => {
    if (!selected) return;
    const clone: FormTemplate = {
      ...selected,
      id: `tpl-copy-${Date.now()}`,
      code: `${selected.code}-COPY`,
      title: `${selected.title} (Copy)`,
      version: 1,
      transferredToField: false,
      updatedAt: new Date().toISOString(),
      fields: selected.fields.map((f) => ({ ...f })),
    };
    field.upsertFormTemplate(clone);
    setSelectedId(clone.id);
    setStatusMsg(`Cloned "${selected.title}" as a new editable template.`);
  };

  const handleTransferToField = async () => {
    if (!selected) return;
    setErrorMsg("");
    field.transferTemplateToField(selected.id);
    const hapticLabel = triggerHaptic("success", field.integrationSettings.hapticSoundEnabled);
    const updated = useField.getState().formTemplates.find((t) => t.id === selected.id) ?? selected;
    let cloudNote = "";
    if (field.online && auth.currentUser?.emailVerified) {
      try {
        await syncFormTemplateToFirestore(auth.currentUser, updated);
        cloudNote = " & synced to Firestore cloud";
      } catch {
        cloudNote = " (saved locally; cloud sync queued)";
      }
    }
    setStatusMsg(
      `Transferred ${updated.code} (v${updated.version}) to paired handset ${field.integrationSettings.pairedDeviceTag}${cloudNote} · Haptic: ${hapticLabel}.`,
    );
  };

  const handleCloudSyncTemplates = async () => {
    if (!field.online || !auth.currentUser?.emailVerified) {
      setErrorMsg("Sign in with Google while online to sync Atlas templates across devices.");
      return;
    }
    setCloudBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      for (const tpl of templates) {
        await syncFormTemplateToFirestore(auth.currentUser, tpl);
      }
      const remote = await loadFormTemplatesFromFirestore(auth.currentUser);
      if (remote.length > 0) {
        field.importFormTemplates(remote);
      }
      setStatusMsg(`Synchronized ${templates.length} Atlas template(s) with Firestore.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Cloud template sync failed.");
    } finally {
      setCloudBusy(false);
    }
  };

  const handleExportTemplateJson = (bundleAll: boolean) => {
    if (!bundleAll && !selected) return;
    const payload = bundleAll ? templates : [selected!];
    const filename = bundleAll
      ? `auctum-atlas-templates-${new Date().toISOString().slice(0, 10)}.fwform.json`
      : `${selected!.code.toLowerCase()}.fwform.json`;
    downloadTextFile(
      filename,
      JSON.stringify(
        {
          schema: "fieldwright.atlas-form-bundle/v1",
          workspaceId: field.integrationSettings.atlasWorkspaceId,
          pairedDeviceTag: field.integrationSettings.pairedDeviceTag,
          exportedAt: new Date().toISOString(),
          templates: payload,
        },
        null,
        2,
      ),
      "application/json",
    );
    setStatusMsg(`Exported ${payload.length} template(s) to ${filename} for offline handset transfer.`);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg("");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { templates?: FormTemplate[] } | FormTemplate[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.templates)
          ? parsed.templates
          : [];
      const valid = list.filter((t) => t && typeof t.id === "string" && typeof t.title === "string" && Array.isArray(t.fields));
      if (valid.length === 0) {
        setErrorMsg("File does not contain valid Fieldwright .fwform.json templates.");
        return;
      }
      field.importFormTemplates(valid);
      setSelectedId(valid[0]!.id);
      setStatusMsg(`Imported ${valid.length} template(s) into Auctum.atlas studio.`);
    } catch {
      setErrorMsg("Unable to parse imported .fwform.json template file.");
    }
  };

  const updateFieldItem = (idx: number, patch: Partial<FormFieldDef>) => {
    if (!selected) return;
    const nextFields = selected.fields.map((f, i) => (i === idx ? { ...f, ...patch } : f));
    updateSelected({ fields: nextFields });
  };

  const addFieldItem = () => {
    if (!selected) return;
    const nextField: FormFieldDef = {
      id: `fld-${Date.now()}`,
      label: `Inspection Field ${selected.fields.length + 1}`,
      type: "text",
      autoBind: "none",
      required: false,
    };
    updateSelected({ fields: [...selected.fields, nextField] });
  };

  const moveFieldItem = (idx: number, dir: -1 | 1) => {
    if (!selected) return;
    const target = idx + dir;
    if (target < 0 || target >= selected.fields.length) return;
    const copy = [...selected.fields];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved!);
    updateSelected({ fields: copy });
  };

  const removeFieldItem = (idx: number) => {
    if (!selected) return;
    updateSelected({ fields: selected.fields.filter((_, i) => i !== idx) });
  };

  return (
    <div className="space-y-4">
      <input
        ref={importRef}
        type="file"
        accept=".json,.fwform.json,application/json"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      {/* Top Studio Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border border-line bg-paper-warm p-4">
        <div>
          <p className="eyebrow text-oxblood">Auctum.atlas · Template Designer &amp; Handset Pairing</p>
          <h3 className="wordmark mt-1 text-2xl">Create &amp; Transfer Field Forms</h3>
          <p className="mt-1 max-w-2xl text-xs text-sage">
            Author reusable inspection templates on Atlas with automatic bindings to roof geometry, GNSS site locks, voice findings, company credentials, and geotagged photos. Push directly to paired handset <span className="stat text-ink">{field.integrationSettings.pairedDeviceTag}</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCreateTemplate}
            className="inline-flex min-h-10 items-center gap-1.5 bg-ink px-3 text-xs font-medium text-paper"
          >
            <FilePlus2 className="size-3.5" aria-hidden />
            <span>New Template</span>
          </button>
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="inline-flex min-h-10 items-center gap-1.5 border border-line-strong bg-paper px-3 text-xs text-ink"
          >
            <Upload className="size-3.5" aria-hidden />
            <span>Import .fwform</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportTemplateJson(true)}
            className="inline-flex min-h-10 items-center gap-1.5 border border-line-strong bg-paper px-3 text-xs text-ink"
          >
            <Download className="size-3.5" aria-hidden />
            <span>Export Bundle</span>
          </button>
          <button
            type="button"
            disabled={cloudBusy}
            onClick={() => void handleCloudSyncTemplates()}
            className="inline-flex min-h-10 items-center gap-1.5 border border-ink bg-elevated px-3 text-xs font-medium text-ink disabled:opacity-40"
          >
            <Cloud className="size-3.5" aria-hidden />
            <span>{cloudBusy ? "Syncing..." : "Cloud Sync"}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-verified bg-elevated px-3 py-2 text-xs text-verified">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            <span>{statusMsg}</span>
          </span>
          {onJumpToSurveyForms && (
            <button
              type="button"
              onClick={onJumpToSurveyForms}
              className="border border-verified bg-paper px-2.5 py-1 font-medium text-ink"
            >
              Open in Fieldwright Survey
            </button>
          )}
        </div>
      )}
      {errorMsg && <p className="border border-oxblood bg-elevated px-3 py-2 text-xs text-oxblood">{errorMsg}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,0.68fr)_minmax(0,1.32fr)]">
        {/* Left: Template Roster */}
        <section className="border border-line bg-paper">
          <div className="border-b border-line px-3 py-2 flex items-center justify-between">
            <p className="eyebrow">Atlas templates ({templates.length})</p>
            <span className="stat text-[11px] text-teal">
              {templates.filter((t) => t.transferredToField).length} paired
            </span>
          </div>
          <ul className="divide-y divide-line">
            {templates.map((tpl) => {
              const active = selected?.id === tpl.id;
              return (
                <li key={tpl.id} className={active ? "bg-elevated" : ""}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(tpl.id)}
                    className="flex w-full flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="stat text-[11px] text-sage">
                        {tpl.code} · v{tpl.version}
                      </span>
                      <span className={`stamp ${tpl.transferredToField ? "text-verified" : "text-review"}`}>
                        {tpl.transferredToField ? "Paired" : "Atlas Draft"}
                      </span>
                    </div>
                    <p className="wordmark text-base text-ink">{tpl.title}</p>
                    <p className="text-xs text-sage">
                      {tpl.category} · {tpl.fields.length} field{tpl.fields.length === 1 ? "" : "s"}
                      {tpl.includeSurveyImages ? " · Auto-Photos" : ""}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Right: Active Template Editor */}
        {selected ? (
          <section className="border border-line bg-paper p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
              <div>
                <p className="eyebrow">Editing template</p>
                <h4 className="wordmark text-xl">{selected.title}</h4>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleCloneTemplate}
                  className="inline-flex min-h-9 items-center gap-1 border border-line-strong bg-paper px-2.5 text-xs text-ink"
                >
                  <Copy className="size-3.5" aria-hidden />
                  <span>Clone</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportTemplateJson(false)}
                  className="inline-flex min-h-9 items-center gap-1 border border-line-strong bg-paper px-2.5 text-xs text-ink"
                >
                  <Download className="size-3.5" aria-hidden />
                  <span>.fwform.json</span>
                </button>
                {templates.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = templates.filter((t) => t.id !== selected.id);
                      field.deleteFormTemplate(selected.id);
                      setSelectedId(remaining[0]?.id ?? "");
                    }}
                    aria-label="Delete template"
                    className="inline-flex min-h-9 items-center border border-oxblood px-2.5 text-xs text-oxblood"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-sage">
                Template Title
                <input
                  type="text"
                  value={selected.title}
                  onChange={(e) => updateSelected({ title: e.target.value })}
                  className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                />
              </label>
              <label className="block text-xs text-sage">
                Form Code
                <input
                  type="text"
                  value={selected.code}
                  onChange={(e) => updateSelected({ code: e.target.value.toUpperCase() })}
                  className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                />
              </label>
              <label className="block text-xs text-sage">
                Workflow Category
                <input
                  type="text"
                  value={selected.category}
                  onChange={(e) => updateSelected({ category: e.target.value })}
                  className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                />
              </label>
              <label className="block text-xs text-sage">
                Target Paired Device Tag
                <input
                  type="text"
                  value={selected.pairedDeviceTag}
                  onChange={(e) => updateSelected({ pairedDeviceTag: e.target.value })}
                  className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                />
              </label>
              <label className="block text-xs text-sage sm:col-span-2">
                Instructions / Description
                <textarea
                  rows={2}
                  value={selected.description}
                  onChange={(e) => updateSelected({ description: e.target.value })}
                  className="mt-1 w-full border border-line-strong bg-paper p-2 text-xs text-ink"
                />
              </label>
            </div>

            <label className="flex min-h-9 cursor-pointer items-center gap-2 border border-line bg-elevated px-3 py-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={selected.includeSurveyImages}
                onChange={(e) => updateSelected({ includeSurveyImages: e.target.checked })}
                className="size-4 accent-ink"
              />
              <span>Automatically populate &amp; embed active parcel survey photos when opened on Fieldwright</span>
            </label>

            {/* Fields Designer */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="eyebrow">Form fields &amp; survey auto-population bindings ({selected.fields.length})</p>
                <button
                  type="button"
                  onClick={addFieldItem}
                  className="inline-flex min-h-9 items-center gap-1 border border-ink bg-elevated px-2.5 text-xs font-medium text-ink"
                >
                  <Plus className="size-3.5" aria-hidden />
                  <span>Add Field</span>
                </button>
              </div>

              <div className="space-y-2">
                {selected.fields.map((f, idx) => (
                  <div key={f.id} className="border border-line bg-paper-warm p-2.5 space-y-2">
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_8rem_minmax(0,1.1fr)]">
                      <label className="block text-[11px] text-sage">
                        Label
                        <input
                          type="text"
                          value={f.label}
                          onChange={(e) => updateFieldItem(idx, { label: e.target.value })}
                          className="mt-0.5 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
                        />
                      </label>
                      <label className="block text-[11px] text-sage">
                        Input Type
                        <select
                          value={f.type}
                          onChange={(e) => updateFieldItem(idx, { type: e.target.value as FormFieldType })}
                          className="mt-0.5 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-[11px] text-sage">
                        Auto-Populate From Survey
                        <select
                          value={f.autoBind}
                          onChange={(e) => updateFieldItem(idx, { autoBind: e.target.value as FormAutoBind })}
                          className="mt-0.5 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
                        >
                          {BIND_KEYS.map((key) => (
                            <option key={key} value={key}>
                              {FORM_BIND_LABELS[key]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {f.type === "select" && (
                      <label className="block text-[11px] text-sage">
                        Dropdown Options (comma separated)
                        <input
                          type="text"
                          value={(f.options ?? []).join(", ")}
                          onChange={(e) =>
                            updateFieldItem(idx, {
                              options: e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="Option A, Option B, Option C"
                          className="mt-0.5 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
                        />
                      </label>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-sage">
                        <input
                          type="checkbox"
                          checked={Boolean(f.required)}
                          onChange={(e) => updateFieldItem(idx, { required: e.target.checked })}
                          className="size-3.5 accent-ink"
                        />
                        <span>Required</span>
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveFieldItem(idx, -1)}
                          aria-label="Move field up"
                          className="border border-line-strong bg-paper p-1 text-ink disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          disabled={idx === selected.fields.length - 1}
                          onClick={() => moveFieldItem(idx, 1)}
                          aria-label="Move field down"
                          className="border border-line-strong bg-paper p-1 text-ink disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFieldItem(idx)}
                          aria-label="Remove field"
                          className="border border-oxblood/50 bg-paper p-1 text-oxblood"
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Transfer Action Bar */}
            <div className="border-t border-oxblood bg-elevated p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <p className="font-medium text-ink flex items-center gap-1.5">
                  <Smartphone className="size-3.5 text-teal" aria-hidden />
                  <span>
                    {selected.transferredToField
                      ? `Paired v${selected.version} active on Fieldwright`
                      : "Draft waiting transfer to Fieldwright app"}
                  </span>
                </p>
                <p className="text-[11px] text-sage">
                  Target: {selected.pairedDeviceTag || field.integrationSettings.pairedDeviceTag} · Auto-binds {selected.fields.filter((f) => f.autoBind !== "none").length}/{selected.fields.length} fields
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleTransferToField()}
                className="inline-flex min-h-11 items-center gap-2 bg-ink px-4 text-xs font-medium text-paper"
              >
                <Send className="size-4" aria-hidden />
                <span>Transfer to Paired Fieldwright App</span>
              </button>
            </div>
          </section>
        ) : (
          <div className="border border-line p-6 text-sm text-sage">
            Create or import a form template to begin designing.
          </div>
        )}
      </div>
    </div>
  );
}
