import { useEffect, useMemo, useState } from "react";
import { Camera, CheckCircle2, Download, FileText, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { downloadBlobFile, downloadTextFile, verifyChain } from "@/field/chain";
import { useAudit } from "@/auctum/auditStore";
import {
  CORRECTION_DAYS,
  keyFor,
  PACKS,
  reviewAudit,
  sealAudit,
  type Answer,
  type AuditDraft,
  type ChecklistItem,
  type ItemResponse,
  type PaymentSample,
  type SealedAudit,
} from "@/auctum/originAudit";
import { loadPhoto, preparePhoto } from "@/auctum/photo";
import { usePlotWalk } from "@/auctum/plotStore";
import { loadReportFonts } from "@/auctum/reportFonts";

const btn = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm";

const blankResponse: ItemResponse = { answer: null, note: "", photoShas: [] };

export function OriginAuditScreen() {
  const { draft, sealed, setDraft, addSealed, discard, status, notice, saveError, hydrate, dismissNotice } = useAudit();
  const plots = usePlotWalk();
  useEffect(() => {
    void hydrate();
    void plots.hydrate();
  }, [hydrate, plots.hydrate]);

  const review = useMemo(() => reviewAudit(draft), [draft]);
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<"spoken" | "signed" | "thumbprint">("spoken");
  const [plotText, setPlotText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [sealing, setSealing] = useState(false);

  if (status === "loading") return <p className="mx-auto max-w-3xl p-4 text-sm text-sage">Unlocking audits on this phone…</p>;

  const set = (patch: Partial<AuditDraft>) => setDraft({ ...draft, ...patch });
  const respond = (key: string, patch: Partial<ItemResponse>) =>
    set({ responses: { ...draft.responses, [key]: { ...(draft.responses[key] ?? blankResponse), ...patch } } });
  const addPlot = (id: string) => {
    const p = id.trim().toUpperCase();
    if (p && !draft.plotIds.includes(p)) set({ plotIds: [...draft.plotIds, p] });
  };
  const phonePlots = plots.sealed.filter((s) => !s.demo && !draft.plotIds.includes(s.plotId));
  const started = draft.consent !== null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header>
        <p className="eyebrow">Origin Audit · {draft.auditId}</p>
        <h1 className="wordmark mt-1 text-3xl">Audit a farm</h1>
        <p className="mt-2 text-sm text-sage">
          Answer each checklist item from what you see and hear. A "no" becomes a finding with its action and deadline; the
          sealed audit produces a PDF report.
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
        <p className="eyebrow">1 · Visit</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="block text-sm">
            Your auditor code
            <input className={input} value={draft.auditorRef} onChange={(e) => set({ auditorRef: e.target.value })} placeholder="AUD-03" autoComplete="off" />
          </label>
          <label className="block text-sm">
            Farmer code
            <input className={input} value={draft.farmerRef} onChange={(e) => set({ farmerRef: e.target.value })} placeholder="DL-0142" autoComplete="off" />
          </label>
        </div>
        <p className="mt-3 text-sm">Plots audited</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {draft.plotIds.map((p) => (
            <span key={p} className="inline-flex min-h-9 items-center gap-1 border border-line-strong px-2 stat text-xs">
              {p}
              <button type="button" aria-label={`Remove ${p}`} onClick={() => set({ plotIds: draft.plotIds.filter((x) => x !== p) })}>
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

        <p className="mt-3 text-sm">Checklists</p>
        <div className="mt-1 flex flex-col gap-1">
          {PACKS.map((p) => (
            <label key={p.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5"
                checked={draft.packIds.includes(p.id)}
                onChange={(e) => set({ packIds: e.target.checked ? [...draft.packIds, p.id] : draft.packIds.filter((x) => x !== p.id) })}
              />
              {p.title} <span className="stat text-xs text-sage">{p.items.length} items</span>
            </label>
          ))}
        </div>

        {started ? (
          <p className="mt-3 text-sm text-verified">
            <CheckCircle2 className="inline size-4" /> Consent recorded ({draft.consent!.method}).
          </p>
        ) : (
          <div className="mt-3 border-l-2 border-gold bg-paper-warm p-3 text-sm">
            <p>
              Ask the farmer: may we look around the farm, talk with workers privately, and take photos of what we see? Photos will
              not show faces or documents with personal details.
            </p>
            <label className="mt-2 block text-sm">
              How the farmer agreed
              <select className={input} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                <option value="spoken">Spoke their agreement</option>
                <option value="signed">Signed</option>
                <option value="thumbprint">Thumbprint</option>
              </select>
            </label>
            <label className="mt-2 flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              The farmer agreed.
            </label>
            <button type="button" className={`${btnPrimary} mt-2 w-full`} disabled={!agreed} onClick={() => set({ consent: { method, at: new Date().toISOString() } })}>
              Record consent and start
            </button>
            <p className="mt-1 text-xs text-sage">If the farmer says no, stop here; nothing is recorded.</p>
          </div>
        )}
      </section>

      {started &&
        PACKS.filter((p) => draft.packIds.includes(p.id)).map((pack) => (
          <section key={pack.id} className="border border-line p-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="eyebrow">{pack.title}</p>
              <p className="stat text-xs text-sage">
                {pack.items.filter((i) => draft.responses[keyFor(pack.id, i.id)]?.answer).length}/{pack.items.length}
              </p>
            </div>
            <ol className="mt-2 flex flex-col gap-3">
              {pack.items.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  response={draft.responses[keyFor(pack.id, item.id)] ?? blankResponse}
                  onChange={(patch) => respond(keyFor(pack.id, item.id), patch)}
                  onPhoto={(photo) =>
                    setDraft({
                      ...draft,
                      photos: [...draft.photos.filter((x) => x.sha256 !== photo.sha256), photo],
                      responses: {
                        ...draft.responses,
                        [keyFor(pack.id, item.id)]: {
                          ...(draft.responses[keyFor(pack.id, item.id)] ?? blankResponse),
                          photoShas: [...(draft.responses[keyFor(pack.id, item.id)]?.photoShas ?? []), photo.sha256],
                        },
                      },
                    })
                  }
                />
              ))}
            </ol>
          </section>
        ))}

      {started && draft.packIds.includes("fair-payment") && (
        <Payments draft={draft} set={set} working={review.paymentWorking} />
      )}

      {started && (
        <section className="border border-line p-4">
          <p className="eyebrow">Review and seal</p>
          <p
            className={`wordmark mt-2 text-2xl ${review.outcome === "Pass" ? "text-verified" : review.outcome === "Pass with actions" ? "text-review" : "text-oxblood"}`}
          >
            {review.outcome}
          </p>
          <p className="stat text-xs text-sage">
            {review.answered}/{review.total} answered · {review.findings.length} findings
          </p>
          {review.findings.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {review.findings.map((f) => (
                <li key={f.ref} className={`border-l-2 p-2 text-sm ${f.severity === "critical" ? "border-oxblood bg-paper-warm" : f.severity === "major" ? "border-review" : "border-line-strong"}`}>
                  <p className="stat text-xs">
                    {f.severity.toUpperCase()} · {f.dueDays === 0 ? "stop purchases now" : `correct within ${f.dueDays} days`}
                  </p>
                  <p>{f.source === "checklist" ? `Not met: ${f.title}` : f.title}</p>
                  <p className="mt-1 text-xs text-sage">Action: {f.remedy}</p>
                </li>
              ))}
            </ul>
          )}
          {review.blockers.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1">
              {review.blockers.map((b, i) => (
                <li key={b.code + i} className="text-xs">
                  <span className="text-oxblood">{b.message}</span> <span className="text-sage">{b.remedy}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-sage">
            Deadlines (proposed, for the importer to confirm): critical stops purchases now; major {CORRECTION_DAYS.major} days; minor{" "}
            {CORRECTION_DAYS.minor} days.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={!review.sealable || sealing}
              onClick={async () => {
                setSealing(true);
                const out = await sealAudit(draft, new Date().toISOString());
                if (out.ok) {
                  const saved = await addSealed(out.sealed);
                  setMsg(saved ? null : "Sealed, but not saved on this phone. Fix the storage problem above, then seal again.");
                  if (saved) setAgreed(false);
                } else setMsg(out.blockers.map((b) => b.remedy).join(" "));
                setSealing(false);
              }}
            >
              <ShieldCheck className="size-4" /> {sealing ? "Sealing" : "Seal audit"}
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => {
                if (window.confirm("Discard this audit? Nothing has been sealed.")) discard();
              }}
            >
              Discard audit
            </button>
          </div>
          {msg && <p className="mt-2 text-sm">{msg}</p>}
        </section>
      )}

      <SealedAudits sealed={sealed} />
    </div>
  );
}

function ItemCard(props: {
  item: ChecklistItem;
  response: ItemResponse;
  onChange: (p: Partial<ItemResponse>) => void;
  onPhoto: (p: AuditDraft["photos"][number]) => void;
}) {
  const { item, response: r } = props;
  const [busy, setBusy] = useState(false);
  const choices: { a: Answer; label: string }[] = [
    { a: "yes", label: "Yes" },
    { a: "no", label: "No" },
    ...(item.allowNa ? [{ a: "na" as Answer, label: "N/A" }] : []),
  ];
  const sev = item.severity === "critical" ? "text-oxblood" : item.severity === "major" ? "text-review" : "text-sage";
  return (
    <li className="border border-line p-3">
      <p className="text-sm">{item.question}</p>
      <p className="mt-1 text-xs text-sage">
        <span className={`stat ${sev}`}>{item.severity}</span> · {item.howToCheck}
      </p>
      <div className="mt-2 flex gap-2" role="radiogroup" aria-label={item.question}>
        {choices.map((c) => (
          <button
            key={c.a}
            type="button"
            role="radio"
            aria-checked={r.answer === c.a}
            className={`min-h-11 flex-1 border text-sm ${r.answer === c.a ? (c.a === "no" ? "border-oxblood bg-oxblood text-paper" : "border-ink bg-ink text-paper") : "border-line-strong bg-paper"}`}
            onClick={() => props.onChange({ answer: c.a })}
          >
            {c.label}
          </button>
        ))}
      </div>
      {r.answer && r.answer !== "yes" && (
        <label className="mt-2 block text-xs">
          {r.answer === "na" ? "Why it does not apply" : "What you saw"}
          <textarea className={`${input} min-h-16 py-2`} value={r.note} onChange={(e) => props.onChange({ note: e.target.value })} />
        </label>
      )}
      {r.answer === "no" && (
        <div className="mt-2 flex items-center gap-2">
          <label className={`${btn} cursor-pointer`}>
            <Camera className="size-4" /> {busy ? "Saving…" : "Add photo"}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true);
                try {
                  props.onPhoto((await preparePhoto(f)).photo);
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          <span className="text-xs text-sage">
            {r.photoShas.length} photo{r.photoShas.length === 1 ? "" : "s"}
            {item.photoOnFail && r.photoShas.length === 0 ? " (required)" : ""}
          </span>
        </div>
      )}
    </li>
  );
}

function Payments(props: { draft: AuditDraft; set: (p: Partial<AuditDraft>) => void; working: ReturnType<typeof reviewAudit>["paymentWorking"] }) {
  const { draft, set } = props;
  const update = (i: number, patch: Partial<PaymentSample>) => set({ payments: draft.payments.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const blank: PaymentSample = {
    farmerRef: draft.farmerRef,
    lotId: "",
    grams: "",
    cupScore: 80,
    verified: true,
    paidToFarmer: "",
    shareToFarmer: "0",
    shareToCollector: "0",
  };
  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Payments checked</p>
      <p className="mt-1 text-xs text-sage">Enter a recent delivery from the farmer's own receipt. The floor and share checks run as you type.</p>
      {draft.payments.map((p, i) => {
        const w = props.working.find((x) => x.lotId === p.lotId);
        return (
          <div key={i} className="mt-3 border border-line p-3">
            <div className="grid grid-cols-2 gap-2">
              <PField label="Lot code" value={p.lotId} onChange={(v) => update(i, { lotId: v })} />
              <PField
                label="Weight (kg)"
                value={p.grams === "" ? "" : String(Number(p.grams) / 1000)}
                inputMode="decimal"
                onChange={(v) => update(i, { grams: v.trim() === "" ? "" : String(Math.round(Number(v) * 1000)) })}
              />
              <PField label="Cup score" value={String(p.cupScore)} inputMode="decimal" onChange={(v) => update(i, { cupScore: Number(v) || 0 })} />
              <label className="flex min-h-11 items-end gap-2 pb-2 text-sm">
                <input type="checkbox" className="size-5" checked={p.verified} onChange={(e) => update(i, { verified: e.target.checked })} />
                Verified lot
              </label>
              <PField label="Paid to farmer ($)" value={p.paidToFarmer} inputMode="decimal" onChange={(v) => update(i, { paidToFarmer: v })} />
              <span />
              <PField label="Share to farmer ($)" value={p.shareToFarmer} inputMode="decimal" onChange={(v) => update(i, { shareToFarmer: v })} />
              <PField label="Share to collector ($)" value={p.shareToCollector} inputMode="decimal" onChange={(v) => update(i, { shareToCollector: v })} />
            </div>
            {w && (
              <ul className={`mt-2 border-l-2 p-2 stat text-xs ${w.ok ? "border-verified" : "border-oxblood"}`}>
                {w.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            <button type="button" className={`${btn} mt-2`} onClick={() => set({ payments: draft.payments.filter((_, j) => j !== i) })}>
              <Trash2 className="size-4" /> Remove
            </button>
          </div>
        );
      })}
      <button type="button" className={`${btn} mt-3`} onClick={() => set({ payments: [...draft.payments, blank] })}>
        <Plus className="size-4" /> Add a payment
      </button>
    </section>
  );
}

function PField(props: { label: string; value: string; onChange: (v: string) => void; inputMode?: "decimal" }) {
  return (
    <label className="block text-xs">
      {props.label}
      <input className={input} value={props.value} inputMode={props.inputMode} autoComplete="off" onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

function SealedAudits({ sealed }: { sealed: SealedAudit[] }) {
  const [verdict, setVerdict] = useState<Record<string, string>>({});
  if (sealed.length === 0) return null;
  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Sealed on this phone · {sealed.length}</p>
      <ul className="mt-2 flex flex-col gap-3">
        {sealed.map((a) => (
          <li key={a.auditId} className="border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="stat text-sm">{a.auditId}</p>
              <span className="stamp text-xs">{a.outcome}</span>
            </div>
            <p className="mt-1 text-xs text-sage">
              Farmer {a.farmerRef} · {a.findings.length} findings · sealed {new Date(a.sealedAt).toLocaleString()}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  try {
                    const shas = [...new Set(a.findings.flatMap((f) => f.photoShas))];
                    const photos = new Map<string, Uint8Array>();
                    for (const sha of shas) {
                      const b = await loadPhoto(sha);
                      if (b) photos.set(sha, new Uint8Array(await b.arrayBuffer()));
                    }
                    const { buildAuditReport } = await import("@/auctum/auditReport");
                    const pdf = buildAuditReport(a, await loadReportFonts(), photos);
                    downloadBlobFile(`${a.auditId}-report.pdf`, new Blob([pdf], { type: "application/pdf" }));
                  } catch (err) {
                    setVerdict((m) => ({ ...m, [a.auditId]: `The report could not be made: ${err instanceof Error ? err.message : String(err)}` }));
                  }
                }}
              >
                <FileText className="size-4" /> PDF report
              </button>
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  const v = await verifyChain(a.records);
                  setVerdict((m) => ({ ...m, [a.auditId]: v.ok ? `Intact: ${a.records.length} records match the seal.` : v.reason }));
                }}
              >
                <ShieldCheck className="size-4" /> Verify
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => downloadTextFile(`${a.auditId}-evidence.json`, JSON.stringify(a, null, 2), "application/json")}
              >
                <Download className="size-4" /> Evidence
              </button>
            </div>
            {verdict[a.auditId] && <p className="mt-2 text-xs">{verdict[a.auditId]}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
