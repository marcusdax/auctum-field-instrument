import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Download, Plus, ScanLine, ShieldCheck, Trash2 } from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import {
  containerNumberProblem,
  qrText,
  reviewStuffing,
  sealContainer,
  verifyContainer,
  type SealedContainer,
  type StuffInput,
} from "@/auctum/containerStuff";
import { useIntake } from "@/auctum/intakeStore";
import { latestAttest } from "@/auctum/paymentAttest";
import { CONTAINER_TOLERANCE_PCT, emptyContainer, useContainers, usePayments, type ContainerForm } from "@/auctum/shippingStores";

const btn = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-1.5 border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm";

export function toStuffInput(f: ContainerForm): StuffInput {
  return {
    containerNo: f.containerNo.replace(/\s/g, "").toUpperCase(),
    sealNo: f.sealNo.trim(),
    stuffedBy: f.stuffedBy.trim(),
    euShipment: f.euShipment,
    lots: f.lots.map((l) => ({ lotId: l.lotId.trim(), bags: Math.floor(Number(l.bags) || 0), netKgPerBag: Number(l.netKgPerBag) || 0 })),
    bagTareKg: Number(f.bagTareKg) || 0,
    scaleKg: Number(f.scaleKg) || 0,
    tolerancePct: CONTAINER_TOLERANCE_PCT,
  };
}

/** A printable label: QR, container and seal numbers, fingerprint. */
export async function labelSvg(c: SealedContainer): Promise<string> {
  const qr = await QRCode.toString(qrText(c.qr), { type: "svg", errorCorrectionLevel: "M", margin: 1 });
  const inner = qr.replace(/^<svg[^>]*viewBox="([^"]+)"[^>]*>/, (_m, vb) => `<svg x="10" y="10" width="80" height="80" viewBox="${vb}">`);
  const esc = (s: string) => s.replace(/[<>&]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="132mm" viewBox="0 0 100 132">
<rect width="100" height="132" fill="#fff"/>${inner}
<g font-family="Helvetica, Arial, sans-serif" fill="#17231D">
<text x="50" y="100" font-size="6.5" font-weight="700" text-anchor="middle">${esc(c.containerNo)}</text>
<text x="50" y="108" font-size="4.2" text-anchor="middle">Bolt seal ${esc(c.sealNo)} · ${c.lots.length} ${c.lots.length === 1 ? "lot" : "lots"}${c.euShipment ? " · EU" : ""}</text>
<text x="50" y="115" font-size="3.2" text-anchor="middle">Sealed ${esc(c.sealedAt.slice(0, 16).replace("T", " "))} UTC</text>
<text x="50" y="122" font-size="2.6" text-anchor="middle" font-family="Courier, monospace">${c.merkleRoot.slice(0, 32)}</text>
<text x="50" y="126" font-size="2.6" text-anchor="middle" font-family="Courier, monospace">${c.merkleRoot.slice(32)}</text>
</g></svg>`;
}

export function ContainerScreen() {
  const { draft, sealed, setDraft, addSealed, status, notice, saveError, hydrate, dismissNotice } = useContainers();
  const intakes = useIntake();
  const payments = usePayments();
  useEffect(() => {
    void hydrate();
    void intakes.hydrate();
    void payments.hydrate();
  }, [hydrate, intakes.hydrate, payments.hydrate]);
  const [msg, setMsg] = useState<string | null>(null);
  const [label, setLabel] = useState<Record<string, string>>({});

  const data = useMemo(() => toStuffInput(draft), [draft]);
  const review = useMemo(() => reviewStuffing(data, intakes.sealed, payments.sealed), [data, intakes.sealed, payments.sealed]);

  if (status === "loading") return <p className="mx-auto max-w-3xl p-4 text-sm text-sage">Unlocking container records on this phone…</p>;

  const set = (p: Partial<ContainerForm>) => setDraft({ ...draft, ...p });
  const cnProblem = draft.containerNo ? containerNumberProblem(draft.containerNo) : null;
  const available = intakes.sealed.filter((i) => !draft.lots.some((l) => l.lotId === i.lotId));
  const touched = draft.containerNo !== "" || draft.lots.length > 0;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header>
        <p className="eyebrow">Container Stuffing</p>
        <h1 className="wordmark mt-1 text-3xl">Load, weigh, seal</h1>
        <p className="mt-2 text-sm text-sage">
          Only graded lots whose farmers were paid fairly can go in. The container seals only when the scale matches the lots, and
          the seal prints as a QR anyone can check against the evidence file.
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
        <p className="eyebrow">Container</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="block text-sm">
            Container number
            <input className={`${input} uppercase`} value={draft.containerNo} onChange={(e) => set({ containerNo: e.target.value })} placeholder="CSQU3054383" autoComplete="off" />
          </label>
          <label className="block text-sm">
            Bolt-seal number
            <input className={input} value={draft.sealNo} onChange={(e) => set({ sealNo: e.target.value })} placeholder="BS-778812" autoComplete="off" />
          </label>
          <label className="block text-sm">
            Your code
            <input className={input} value={draft.stuffedBy} onChange={(e) => set({ stuffedBy: e.target.value })} placeholder="LOG-04" autoComplete="off" />
          </label>
          <label className="flex min-h-11 items-end gap-2 pb-2 text-sm">
            <input type="checkbox" className="size-5" checked={draft.euShipment} onChange={(e) => set({ euShipment: e.target.checked })} />
            Shipping to the EU
          </label>
        </div>
        {cnProblem ? <p className="mt-1 text-xs text-oxblood">{cnProblem}</p> : draft.containerNo && <p className="mt-1 text-xs text-verified">Check digit correct.</p>}
      </section>

      <section className="border border-line p-4">
        <p className="eyebrow">Lots loaded</p>
        {draft.lots.length === 0 && <p className="mt-2 text-sm text-sage">Add lots sealed at intake on this phone.</p>}
        <ul className="mt-2 flex flex-col gap-2">
          {draft.lots.map((l, i) => {
            const intake = intakes.sealed.find((x) => x.lotId === l.lotId);
            const att = latestAttest(payments.sealed, l.lotId);
            return (
              <li key={l.lotId} className="border border-line p-3">
                <div className="flex items-center justify-between">
                  <p className="stat text-sm">{l.lotId}</p>
                  <button type="button" aria-label={`Remove ${l.lotId}`} className="size-11" onClick={() => set({ lots: draft.lots.filter((_, j) => j !== i) })}>
                    <Trash2 className="mx-auto size-4" />
                  </button>
                </div>
                <p className="text-xs">
                  <Tag ok={!!intake} yes="Graded" no="Not graded" /> <Tag ok={!!intake?.euTraceable} yes="Plots linked" no="No plot link" warnOnly={!draft.euShipment} />{" "}
                  <Tag ok={!!att?.fair} yes="Farmers paid fairly" no={att ? "Shortfall unpaid" : "Payments not attested"} />
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="block text-xs">
                    Bags loaded
                    <input className={input} inputMode="numeric" value={l.bags} onChange={(e) => set({ lots: draft.lots.map((x, j) => (j === i ? { ...x, bags: e.target.value } : x)) })} />
                  </label>
                  <label className="block text-xs">
                    Net per bag (kg)
                    <input className={input} inputMode="decimal" value={l.netKgPerBag} onChange={(e) => set({ lots: draft.lots.map((x, j) => (j === i ? { ...x, netKgPerBag: e.target.value } : x)) })} />
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
        {available.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {available.map((x) => (
              <button
                key={x.lotId + x.sealedAt}
                type="button"
                className={btn}
                onClick={() => {
                  const bags = Number(x.records[1]?.body.bags) || 0;
                  const perBag = bags ? Math.round(x.netG / bags) / 1000 : 60;
                  set({ lots: [...draft.lots, { lotId: x.lotId, bags: String(bags), netKgPerBag: String(perBag) }] });
                }}
              >
                <Plus className="size-4" /> {x.lotId}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="border border-line p-4">
        <p className="eyebrow">Weigh and seal</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="block text-sm">
            Empty bag (kg)
            <input className={input} inputMode="decimal" value={draft.bagTareKg} onChange={(e) => set({ bagTareKg: e.target.value })} />
          </label>
          <label className="block text-sm">
            Cargo on the scale (kg)
            <input className={input} inputMode="decimal" value={draft.scaleKg} onChange={(e) => set({ scaleKg: e.target.value })} />
          </label>
        </div>
        {draft.lots.length > 0 && Number(draft.scaleKg) > 0 && (
          <ul className={`mt-3 border-l-2 p-2 stat text-xs ${review.mass.status === "sealable" ? "border-verified" : "border-oxblood"}`}>
            {review.mass.working.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs text-sage">Tolerance {CONTAINER_TOLERANCE_PCT}% (proposed, for the importer to confirm).</p>
        {touched && review.findings.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2">
            {review.findings.map((f, i) => (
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
          className={`${btnPrimary} mt-3 w-full`}
          disabled={!review.sealable}
          onClick={async () => {
            const out = await sealContainer(data, intakes.sealed, payments.sealed, new Date().toISOString());
            if (!out.ok) return setMsg(out.findings.map((f) => f.remedy).join(" "));
            const ok = await addSealed(out.sealed, emptyContainer(draft.stuffedBy), `Sealed container ${out.sealed.containerNo}. Print its label below.`);
            setMsg(ok ? null : "Sealed, but not saved on this phone.");
            if (ok) setLabel((m) => ({ ...m }));
          }}
        >
          <ShieldCheck className="size-4" /> Seal container
        </button>
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </section>

      {sealed.length > 0 && (
        <section className="border border-line p-4">
          <p className="eyebrow">Sealed on this phone · {sealed.length}</p>
          <ul className="mt-2 flex flex-col gap-3">
            {sealed.map((c) => (
              <SealedCard key={c.containerNo + c.sealedAt} c={c} label={label[c.merkleRoot]} setLabel={(svg) => setLabel((m) => ({ ...m, [c.merkleRoot]: svg }))} />
            ))}
          </ul>
        </section>
      )}

      <VerifyPanel />
    </div>
  );
}

function Tag(props: { ok: boolean; yes: string; no: string; warnOnly?: boolean }) {
  return (
    <span className={`mr-1 inline-block border px-1.5 py-0.5 ${props.ok ? "border-verified text-verified" : props.warnOnly ? "border-review text-review" : "border-oxblood text-oxblood"}`}>
      {props.ok ? props.yes : props.no}
    </span>
  );
}

function SealedCard({ c, label, setLabel }: { c: SealedContainer; label?: string; setLabel: (svg: string) => void }) {
  useEffect(() => {
    if (!label) void labelSvg(c).then(setLabel);
  }, [c, label, setLabel]);
  return (
    <li className="border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="stat text-sm">{c.containerNo}</p>
        <span className="stamp text-xs">{c.lots.length} {c.lots.length === 1 ? "lot" : "lots"}</span>
      </div>
      <p className="mt-1 text-xs text-sage">
        Bolt seal {c.sealNo} · {(c.mass.scaleGrams / 1000).toLocaleString("en-US")} kg ({c.mass.differencePct}% off) · sealed {new Date(c.sealedAt).toLocaleString()}
      </p>
      {label && <div className="mx-auto mt-2 w-56 border border-line bg-white" dangerouslySetInnerHTML={{ __html: label }} />}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={!label} onClick={() => label && downloadTextFile(`${c.containerNo}-label.svg`, label, "image/svg+xml")}>
          <Download className="size-4" /> Label
        </button>
        <button type="button" className={btn} onClick={() => downloadTextFile(`${c.containerNo}-evidence.json`, JSON.stringify(c, null, 2), "application/json")}>
          <Download className="size-4" /> Evidence
        </button>
      </div>
      <p className="mt-2 break-all stat text-xs text-sage">{qrText(c.qr)}</p>
    </li>
  );
}

type Detector = { detect: (src: ImageBitmap) => Promise<{ rawValue: string }[]> };

/** Desk-side check: a container's code against its evidence file. */
function VerifyPanel() {
  const [code, setCode] = useState("");
  const [file, setFile] = useState<SealedContainer | null>(null);
  const [result, setResult] = useState<{ ok: boolean; reason: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const hasDetector = typeof window !== "undefined" && "BarcodeDetector" in window;
  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Check a container</p>
      <p className="mt-1 text-xs text-sage">Scan or paste the code from the container label, choose its evidence file, and check they belong together.</p>
      <label className="mt-2 block text-sm">
        Code on the label
        <textarea className={`${input} min-h-16 py-2 stat text-xs`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="AUCTUM1|CSQU3054383|…" />
      </label>
      {hasDetector && (
        <label className={`${btn} mt-2 cursor-pointer`}>
          <ScanLine className="size-4" /> Scan the label
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
              const found = await new Ctor({ formats: ["qr_code"] }).detect(await createImageBitmap(f));
              if (found[0]) setCode(found[0].rawValue);
              else setNote("No code found in that photo. Hold the phone square to the label and try again.");
            }}
          />
        </label>
      )}
      <label className="mt-2 block text-sm">
        Evidence file
        <input
          type="file"
          accept="application/json,.json"
          className="mt-1 block w-full text-sm"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              setFile(JSON.parse(await f.text()) as SealedContainer);
              setNote(null);
            } catch {
              setNote("That file is not an AUCTUM container evidence file.");
            }
          }}
        />
      </label>
      <button type="button" className={`${btnPrimary} mt-3`} disabled={!code.trim() || !file} onClick={async () => file && setResult(await verifyContainer(code, file))}>
        <ShieldCheck className="size-4" /> Check
      </button>
      {note && <p className="mt-2 text-xs text-review">{note}</p>}
      {result && <p className={`mt-2 text-sm ${result.ok ? "text-verified" : "text-oxblood"}`}>{result.reason}</p>}
    </section>
  );
}
