import { useEffect, useMemo, useState } from "react";
import { Camera, Download, Minus, Plus, ShieldCheck, X } from "lucide-react";
import { downloadBlobFile, downloadTextFile, verifyChain } from "@/field/chain";
import { assessIntake, GRADING_TABLE, INTAKE_RULES, isPlotId, sealIntake, type IntakeInput, type SealedIntake } from "@/auctum/intakeQc";
import { emptyForm, useIntake, type IntakeForm } from "@/auctum/intakeStore";
import { loadPhoto, prepareTrayPhoto } from "@/auctum/photo";
import { usePlotWalk } from "@/auctum/plotStore";

const btn = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm";

const grams = (kg: string) => Math.round(Number(kg) * 1000);
const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));

export function toIntakeInput(f: IntakeForm): IntakeInput {
  return {
    lotId: f.lotId.trim(),
    collectorRef: f.collectorRef.trim(),
    qcRef: f.qcRef.trim(),
    plotIds: f.plotIds,
    bags: Math.floor(num(f.bags)),
    grossG: grams(f.grossKg || "NaN"),
    tarePerBagG: grams(f.tarePerBagKg || "NaN"),
    statedNetG: grams(f.statedNetKg || "NaN"),
    moisturePct: num(f.moisturePct),
    sampleG: num(f.sampleG),
    counts: f.counts,
    retainedSampleRef: f.retainedSampleRef,
    photo: f.photo,
  };
}

export function IntakeQcScreen() {
  const { form, sealed, setForm, addSealed, status, notice, saveError, hydrate, dismissNotice } = useIntake();
  const plots = usePlotWalk();
  useEffect(() => {
    void hydrate();
    void plots.hydrate();
  }, [hydrate, plots.hydrate]);

  const [preview, setPreview] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [plotText, setPlotText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [sealing, setSealing] = useState(false);

  const data = useMemo(() => toIntakeInput(form), [form]);
  const result = useMemo(() => assessIntake(data), [data]);
  const touched = form.lotId !== "" || form.grossKg !== "" || Object.keys(form.counts).length > 0;

  // Show the stored photo again after a reload.
  useEffect(() => {
    let url: string | null = null;
    if (form.photo && !preview) {
      void loadPhoto(form.photo.sha256).then((b) => {
        if (b) {
          url = URL.createObjectURL(b);
          setPreview(url);
        }
      });
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [form.photo, preview]);

  if (status === "loading") return <p className="mx-auto max-w-3xl p-4 text-sm text-sage">Unlocking intake records on this phone…</p>;

  const set = (patch: Partial<IntakeForm>) => setForm({ ...form, ...patch });
  const bump = (id: keyof IntakeForm["counts"], d: number) =>
    set({ counts: { ...form.counts, [id]: Math.max(0, (form.counts[id] ?? 0) + d) } });
  const addPlot = (id: string) => {
    const p = id.trim().toUpperCase();
    if (p && !form.plotIds.includes(p)) set({ plotIds: [...form.plotIds, p] });
  };
  const phonePlots = plots.sealed.filter((s) => !s.demo && !form.plotIds.includes(s.plotId));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header>
        <p className="eyebrow">Intake QC · {GRADING_TABLE.name}</p>
        <h1 className="wordmark mt-1 text-3xl">Weigh, test, grade a lot</h1>
        <p className="mt-2 text-sm text-sage">
          Weigh the delivery, test moisture, then count defects on a {GRADING_TABLE.sampleG} g tray. Every check shows its working,
          and anything that holds the lot says what to do.
        </p>
      </header>

      {notice && (
        <div role="status" className="border-l-2 border-review bg-paper-warm p-3 text-sm">
          <p>{notice}</p>
          <button type="button" className="mt-2 text-xs underline" onClick={dismissNotice}>
            Dismiss
          </button>
        </div>
      )}
      {saveError && (
        <p role="alert" className="border-l-2 border-oxblood bg-paper-warm p-3 text-sm">
          {saveError}
        </p>
      )}

      <section className="border border-line p-4">
        <p className="eyebrow">1 · Lot</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Field label="Lot code" value={form.lotId} placeholder="LOT-0007" onChange={(v) => set({ lotId: v })} />
          <Field label="Collector code" value={form.collectorRef} placeholder="COL-07" onChange={(v) => set({ collectorRef: v })} />
          <Field label="Your QC code" value={form.qcRef} placeholder="QC-02" onChange={(v) => set({ qcRef: v })} />
        </div>
        <p className="mt-3 text-sm">Plots this coffee came from</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {form.plotIds.map((p) => (
            <span key={p} className={`inline-flex min-h-9 items-center gap-1 border px-2 stat text-xs ${isPlotId(p) ? "border-line-strong" : "border-oxblood text-oxblood"}`}>
              {p}
              <button type="button" aria-label={`Remove ${p}`} onClick={() => set({ plotIds: form.plotIds.filter((x) => x !== p) })}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <input className={input} value={plotText} onChange={(e) => setPlotText(e.target.value)} placeholder="PLOT-261211-AB12" autoComplete="off" />
          <button
            type="button"
            className={`${btn} mt-1`}
            onClick={() => {
              addPlot(plotText);
              setPlotText("");
            }}
          >
            Add
          </button>
        </div>
        {phonePlots.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="text-xs text-sage">Sealed on this phone:</span>
            {phonePlots.slice(0, 6).map((p) => (
              <button key={p.plotId} type="button" className="min-h-9 border border-line px-2 stat text-xs" onClick={() => addPlot(p.plotId)}>
                + {p.plotId}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="border border-line p-4">
        <p className="eyebrow">2 · Weight and moisture</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="Bags" value={form.bags} inputMode="numeric" onChange={(v) => set({ bags: v })} />
          <Field label="Gross on scale (kg)" value={form.grossKg} inputMode="decimal" onChange={(v) => set({ grossKg: v })} />
          <Field label="Empty bag (kg)" value={form.tarePerBagKg} inputMode="decimal" onChange={(v) => set({ tarePerBagKg: v })} />
          <Field label="Collector's stated net (kg)" value={form.statedNetKg} inputMode="decimal" onChange={(v) => set({ statedNetKg: v })} />
          <Field label="Moisture (%)" value={form.moisturePct} inputMode="decimal" onChange={(v) => set({ moisturePct: v })} />
        </div>
        <p className="mt-2 text-xs text-sage">
          Held outside {INTAKE_RULES.moistureHoldBelowPct}–{INTAKE_RULES.moistureHoldAbovePct}%. {INTAKE_RULES.moistureHoldBelowPct}–
          {INTAKE_RULES.moistureDisputedBelowPct}% is accepted with a flag until the moisture spec is decided.
        </p>
      </section>

      <section className="border border-line p-4">
        <p className="eyebrow">3 · Sample tray</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="Tray weight (g)" value={form.sampleG} inputMode="decimal" onChange={(v) => set({ sampleG: v })} />
          <Field label="Retained sample label" value={form.retainedSampleRef} placeholder="RS-0007" onChange={(v) => set({ retainedSampleRef: v })} />
        </div>
        <label className={`${btnPrimary} mt-3 w-full cursor-pointer`}>
          <Camera className="size-4" /> {photoBusy ? "Saving photo…" : form.photo ? "Retake tray photo" : "Photograph the tray"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setPhotoBusy(true);
              try {
                const out = await prepareTrayPhoto(file);
                setPreview(out.previewUrl);
                set({ photo: out.photo });
              } catch (err) {
                setMsg(`The photo could not be saved: ${err instanceof Error ? err.message : String(err)}. Try again.`);
              } finally {
                setPhotoBusy(false);
              }
            }}
          />
        </label>
        <p className="mt-1 text-xs text-sage">Flat, from above, in daylight, beans in one layer. The photo is stored encrypted and fingerprinted.</p>
        {preview && <img src={preview} alt="Sample tray" className="mt-2 max-h-64 w-full border border-line object-contain" />}

        <div className="mt-3 border border-dashed border-line-strong p-3 text-xs text-sage">
          <p className="stat text-ink">Defect model: not installed</p>
          <p className="mt-1">
            Count by hand for now. Each sealed tray (photo plus your counts) becomes training data for the on-phone defect model
            (docs/VISION_PIPELINE.md). Your counts stay the grade of record either way.
          </p>
        </div>

        {[1, 2].map((cat) => (
          <div key={cat} className="mt-3">
            <p className="text-sm">
              Category {cat} {cat === 1 ? "(primary)" : "(secondary)"}
            </p>
            <ul className="mt-1 divide-y divide-line border border-line">
              {GRADING_TABLE.defects
                .filter((d) => d.category === cat)
                .map((d) => {
                  const n = form.counts[d.id] ?? 0;
                  return (
                    <li key={d.id} className="flex items-center gap-2 px-2 py-1">
                      <span className="flex-1 text-sm">
                        {d.label}
                        <span className="ml-1 stat text-xs text-sage">{d.perFull === 1 ? "1 = 1 full" : `${d.perFull} = 1 full`}</span>
                      </span>
                      <button type="button" aria-label={`One fewer ${d.label}`} className="size-11 border border-line-strong" onClick={() => bump(d.id, -1)}>
                        <Minus className="mx-auto size-4" />
                      </button>
                      <span className="w-8 text-center stat text-lg" aria-live="polite">
                        {n}
                      </span>
                      <button type="button" aria-label={`One more ${d.label}`} className="size-11 border border-ink bg-ink text-paper" onClick={() => bump(d.id, 1)}>
                        <Plus className="mx-auto size-4" />
                      </button>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
        <p className="mt-2 text-xs text-sage">A bean with more than one defect counts once, as its worst defect.</p>
      </section>

      <section className="border border-line p-4">
        <p className="eyebrow">4 · Result</p>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <p className="wordmark text-2xl">{result.grade}</p>
          <p className="stat text-sm">
            {result.cat1Full} cat 1 · {result.totalFull} full defects
          </p>
        </div>
        <p className={`mt-1 text-xs ${result.euTraceable ? "text-verified" : "text-review"}`}>
          {result.euTraceable ? "Linked to mapped plots: EU-traceable" : "Not linked to mapped plots: not EU-traceable"}
        </p>
        <ul className="mt-2 border border-line bg-paper p-2 stat text-xs">
          {result.working.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        {touched && result.findings.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2">
            {result.findings.map((f) => (
              <li key={f.code + f.message} className={`border-l-2 p-2 text-sm ${f.severity === "block" ? "border-oxblood bg-paper-warm" : "border-review"}`}>
                <p>
                  <span className="stat text-xs">{f.severity === "block" ? "HOLDS SEAL" : "CHECK"}</span> {f.message}
                </p>
                <p className="mt-1 text-xs text-sage">What to do: {f.remedy}</p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className={btnPrimary}
            disabled={!result.sealable || sealing}
            onClick={async () => {
              setSealing(true);
              const out = await sealIntake(data, new Date().toISOString());
              if (out.ok) {
                const saved = await addSealed(out.sealed);
                setMsg(saved ? null : "Sealed, but not saved on this phone. Fix the storage problem above, then seal again.");
                if (saved) setPreview(null);
              } else setMsg(out.findings.map((f) => f.remedy).join(" "));
              setSealing(false);
            }}
          >
            <ShieldCheck className="size-4" /> {sealing ? "Sealing" : "Seal intake"}
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => {
              if (window.confirm("Clear this form? Nothing has been sealed.")) {
                setForm(emptyForm(form.qcRef));
                setPreview(null);
              }
            }}
          >
            Clear form
          </button>
        </div>
        {!result.sealable && touched && (
          <p className="mt-2 text-xs text-oxblood">Can't seal yet: each item marked HOLDS SEAL says what to do.</p>
        )}
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </section>

      <SealedLots sealed={sealed} />
    </div>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  inputMode?: "decimal" | "numeric";
}) {
  return (
    <label className="block text-sm">
      {props.label}
      <input
        className={input}
        value={props.value}
        placeholder={props.placeholder}
        inputMode={props.inputMode}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

function SealedLots({ sealed }: { sealed: SealedIntake[] }) {
  const [verdict, setVerdict] = useState<Record<string, string>>({});
  if (sealed.length === 0) return null;
  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Sealed on this phone · {sealed.length}</p>
      <ul className="mt-2 flex flex-col gap-3">
        {sealed.map((s) => (
          <li key={s.lotId + s.sealedAt} className="border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="stat text-sm">{s.lotId}</p>
              <span className="stamp text-xs">{s.grade}</span>
            </div>
            <p className="mt-1 text-xs text-sage">
              {(s.netG / 1000).toLocaleString("en-US")} kg net · {s.totalFull} full defects · {s.euTraceable ? "EU-traceable" : "not EU-traceable"} · sealed{" "}
              {new Date(s.sealedAt).toLocaleString()}
            </p>
            {s.warnings.length > 0 && <p className="mt-1 text-xs text-review">Sealed with notes: {s.warnings.join(", ")}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  const v = await verifyChain(s.records);
                  const photo = await loadPhoto(s.photoSha256);
                  setVerdict((m) => ({
                    ...m,
                    [s.lotId]: !v.ok ? v.reason : photo ? `Intact: records and tray photo match the seal.` : "Records intact, but the tray photo is missing or changed.",
                  }));
                }}
              >
                <ShieldCheck className="size-4" /> Verify
              </button>
              <button
                type="button"
                className={btn}
                onClick={() =>
                  downloadTextFile(`${s.lotId}-intake.json`, JSON.stringify({ lotId: s.lotId, merkleRoot: s.merkleRoot, records: s.records }, null, 2), "application/json")
                }
              >
                <Download className="size-4" /> Evidence
              </button>
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  const b = await loadPhoto(s.photoSha256);
                  if (b) downloadBlobFile(`${s.lotId}-tray-${s.photoSha256.slice(0, 8)}.jpg`, b);
                }}
              >
                <Download className="size-4" /> Tray photo
              </button>
            </div>
            {verdict[s.lotId] && <p className="mt-2 text-xs">{verdict[s.lotId]}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
