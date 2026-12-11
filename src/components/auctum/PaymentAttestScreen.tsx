import { useEffect, useMemo, useState } from "react";
import { Download, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { downloadTextFile, verifyChain } from "@/field/chain";
import { useIntake } from "@/auctum/intakeStore";
import { reviewAttest, sealAttest, type AttestInput } from "@/auctum/paymentAttest";
import { blankLine, emptyAttest, usePayments, type AttestForm, type AttestLineForm } from "@/auctum/shippingStores";

const btn = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm";

export function toAttestInput(f: AttestForm, lotNetG: number | null): AttestInput {
  return {
    lotId: f.lotId.trim(),
    attestedBy: f.attestedBy.trim(),
    cupScore: Number(f.cupScore) || 0,
    verified: f.verified,
    lotNetG,
    lines: f.lines.map((l) => ({
      farmerRef: l.farmerRef.trim(),
      grams: l.kg.trim() === "" ? 0 : Math.round(Number(l.kg) * 1000),
      paidToFarmer: l.paidToFarmer.trim() || "0",
      shareToFarmer: l.shareToFarmer.trim() || "0",
      shareToCollector: l.shareToCollector.trim() || "0",
      receiptRef: l.receiptRef,
    })),
  };
}

export function PaymentAttestScreen() {
  const { draft, sealed, setDraft, addSealed, status, notice, saveError, hydrate, dismissNotice } = usePayments();
  const intakes = useIntake();
  useEffect(() => {
    void hydrate();
    void intakes.hydrate();
  }, [hydrate, intakes.hydrate]);
  const [msg, setMsg] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<Record<string, string>>({});

  const intake = intakes.sealed.find((i) => i.lotId === draft.lotId.trim());
  const data = useMemo(() => toAttestInput(draft, intake?.netG ?? null), [draft, intake]);
  const review = useMemo(() => reviewAttest(data), [data]);

  if (status === "loading") return <p className="mx-auto max-w-3xl p-4 text-sm text-sage">Unlocking payment records on this phone…</p>;

  const set = (p: Partial<AttestForm>) => setDraft({ ...draft, ...p });
  const setLine = (i: number, p: Partial<AttestLineForm>) => set({ lines: draft.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const touched = draft.lotId !== "" || draft.lines.some((l) => l.farmerRef || l.kg);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header>
        <p className="eyebrow">Payment Attest</p>
        <h1 className="wordmark mt-1 text-3xl">Record what farmers were paid</h1>
        <p className="mt-2 text-sm text-sage">
          One line per farmer in the lot. Each line is checked against the $3.00/lb floor (verified lots of 80+) and the 80% share. A
          shortfall can be sealed, but the lot can't be loaded until it is paid and attested again.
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
      {saveError && <p role="alert" className="border-l-2 border-oxblood bg-paper-warm p-3 text-sm">{saveError}</p>}

      <section className="border border-line p-4">
        <p className="eyebrow">Lot</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="block text-sm">
            Lot code
            <input className={input} value={draft.lotId} list="sealed-lots" onChange={(e) => set({ lotId: e.target.value })} placeholder="LOT-0007" autoComplete="off" />
            <datalist id="sealed-lots">
              {intakes.sealed.map((i) => (
                <option key={i.lotId + i.sealedAt} value={i.lotId} />
              ))}
            </datalist>
          </label>
          <label className="block text-sm">
            Your code
            <input className={input} value={draft.attestedBy} onChange={(e) => set({ attestedBy: e.target.value })} placeholder="FIN-01" autoComplete="off" />
          </label>
          <label className="block text-sm">
            Cup score
            <input className={input} value={draft.cupScore} inputMode="decimal" onChange={(e) => set({ cupScore: e.target.value })} placeholder="84" />
          </label>
          <label className="flex min-h-11 items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="size-5" checked={draft.verified} onChange={(e) => set({ verified: e.target.checked })} />
            Verified lot
          </label>
        </div>
        <p className="mt-2 text-xs text-sage">
          {intake ? `Intake on this phone: ${(intake.netG / 1000).toLocaleString("en-US")} kg net, ${intake.grade}.` : "No sealed intake for this lot on this phone; farmer weights can't be checked against it."}
        </p>
      </section>

      {draft.lines.map((l, i) => {
        const pl = review.perLine.find((p) => p.farmerRef === l.farmerRef.trim());
        const short = pl && pl.findings.length > 0;
        return (
          <section key={i} className="border border-line p-4">
            <p className="eyebrow">Farmer {i + 1}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <F label="Farmer code" value={l.farmerRef} placeholder="DL-0142" onChange={(v) => setLine(i, { farmerRef: v })} />
              <F label="Delivered (kg)" value={l.kg} decimal onChange={(v) => setLine(i, { kg: v })} />
              <F label="Paid to farmer ($)" value={l.paidToFarmer} decimal onChange={(v) => setLine(i, { paidToFarmer: v })} />
              <F label="Payment reference" value={l.receiptRef} placeholder="TT-2612-0042" onChange={(v) => setLine(i, { receiptRef: v })} />
              <F label="Share to farmer ($)" value={l.shareToFarmer} decimal onChange={(v) => setLine(i, { shareToFarmer: v })} />
              <F label="Share to collector ($)" value={l.shareToCollector} decimal onChange={(v) => setLine(i, { shareToCollector: v })} />
            </div>
            {pl && (
              <ul className={`mt-2 border-l-2 p-2 stat text-xs ${short ? "border-oxblood" : "border-verified"}`}>
                {pl.working.map((w) => (
                  <li key={w}>{w}</li>
                ))}
                {pl.findings.map((f) => (
                  <li key={f.code} className="text-oxblood">
                    {f.remedy}
                  </li>
                ))}
              </ul>
            )}
            {draft.lines.length > 1 && (
              <button type="button" className={`${btn} mt-2`} onClick={() => set({ lines: draft.lines.filter((_, j) => j !== i) })}>
                <Trash2 className="size-4" /> Remove farmer
              </button>
            )}
          </section>
        );
      })}
      <button type="button" className={btn} onClick={() => set({ lines: [...draft.lines, blankLine()] })}>
        <Plus className="size-4" /> Add a farmer
      </button>

      <section className="border border-line p-4">
        <p className="eyebrow">Check and seal</p>
        <p className={`wordmark mt-2 text-2xl ${review.fair ? "text-verified" : "text-oxblood"}`}>{review.fair ? "Every farmer paid fairly" : "Shortfall to pay"}</p>
        <p className="stat text-xs text-sage">
          {draft.lines.length} farmers · {(review.totalGrams / 1000).toLocaleString("en-US")} kg · {review.totalPaid} paid
        </p>
        {touched && review.findings.filter((f) => f.severity !== "shortfall").length > 0 && (
          <ul className="mt-3 flex flex-col gap-2">
            {review.findings
              .filter((f) => f.severity !== "shortfall")
              .map((f, i) => (
                <li key={f.code + i} className={`border-l-2 p-2 text-sm ${f.severity === "block" ? "border-oxblood bg-paper-warm" : "border-review"}`}>
                  <p>
                    <span className="stat text-xs">{f.severity === "block" ? "HOLDS SEAL" : "CHECK"}</span> {f.message}
                  </p>
                  <p className="mt-1 text-xs text-sage">What to do: {f.remedy}</p>
                </li>
              ))}
          </ul>
        )}
        <button
          type="button"
          className={`${btnPrimary} mt-3`}
          disabled={!review.sealable}
          onClick={async () => {
            const out = await sealAttest(data, new Date().toISOString());
            if (!out.ok) return setMsg(out.findings.map((f) => f.remedy).join(" "));
            const ok = await addSealed(
              out.sealed,
              emptyAttest(draft.attestedBy),
              out.sealed.fair ? `Sealed ${out.sealed.lotId}: every farmer paid fairly.` : `Sealed ${out.sealed.lotId} with a shortfall. Pay it, then attest the lot again.`,
            );
            setMsg(ok ? null : "Sealed, but not saved on this phone.");
          }}
        >
          <ShieldCheck className="size-4" /> Seal attestation
        </button>
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </section>

      {sealed.length > 0 && (
        <section className="border border-line p-4">
          <p className="eyebrow">Sealed on this phone · {sealed.length}</p>
          <ul className="mt-2 flex flex-col gap-3">
            {sealed.map((s) => {
              const key = s.lotId + s.sealedAt;
              return (
                <li key={key} className="border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="stat text-sm">{s.lotId}</p>
                    <span className={`stamp text-xs ${s.fair ? "" : "text-oxblood"}`}>{s.fair ? "Fair" : "Shortfall"}</span>
                  </div>
                  <p className="mt-1 text-xs text-sage">
                    {s.farmers} farmers · {s.totalPaid} · sealed {new Date(s.sealedAt).toLocaleString()}
                  </p>
                  {s.shortfalls.map((x) => (
                    <p key={x} className="mt-1 text-xs text-oxblood">
                      {x}
                    </p>
                  ))}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btn}
                      onClick={async () => {
                        const v = await verifyChain(s.records);
                        setVerdict((m) => ({ ...m, [key]: v.ok ? `Intact: ${s.records.length} records match the seal.` : v.reason }));
                      }}
                    >
                      <ShieldCheck className="size-4" /> Verify
                    </button>
                    <button type="button" className={btn} onClick={() => downloadTextFile(`${s.lotId}-payments.json`, JSON.stringify(s, null, 2), "application/json")}>
                      <Download className="size-4" /> Evidence
                    </button>
                  </div>
                  {verdict[key] && <p className="mt-2 text-xs">{verdict[key]}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function F(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; decimal?: boolean }) {
  return (
    <label className="block text-xs">
      {props.label}
      <input
        className={input}
        value={props.value}
        placeholder={props.placeholder}
        inputMode={props.decimal ? "decimal" : undefined}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}
