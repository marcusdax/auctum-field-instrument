import { useEffect, useMemo, useRef, useState } from "react";
import { Calculator, CheckCircle2, Download, Footprints, MapPin, Play, RotateCcw, ShieldCheck, Square, Undo2 } from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import { acquireScreenWakeLock } from "@/auctum/device";
import { CONSENT_SCRIPT } from "@/auctum/consentScript";
import {
  addFix,
  CONSENT_SCRIPT_VERSION,
  farmerRefProblem,
  practiceFixes,
  reviewDraft,
  sealPlotWalk,
  verifySealedPlot,
  WALK_RULES,
  type ConsentMethod,
  type GpsFix,
  type PlotDraft,
  type SealedPlot,
  type WalkFinding,
} from "@/auctum/plotWalk";
import { useDemoTour } from "@/auctum/demoTour";
import { usePlotWalk } from "@/auctum/plotStore";

const btn = "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary = "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm";

export function PlotWalkScreen({
  onOpenVault,
  onOpenAtlas,
  onOpenRiskCalc,
}: {
  onOpenVault?: () => void;
  onOpenAtlas?: () => void;
  onOpenRiskCalc?: () => void;
} = {}) {
  const { draft, sealed, setDraft, addSealed, resetDraft, status, notice, saveError, storage, hydrate, dismissNotice } = usePlotWalk();
  const tour = useDemoTour();
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  // Practice plots never count as registered land, so they cannot block a real farm.
  const registered = useMemo(() => sealed.filter((s) => !s.demo).map((s) => s.plot), [sealed]);
  const review = useMemo(() => reviewDraft(draft, registered), [draft, registered]);
  const step = !draft.consent ? "consent" : "walk";

  if (status === "loading") {
    return <p className="mx-auto max-w-3xl p-4 text-sm text-sage">Unlocking saved plots on this phone…</p>;
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Plot Walk · {draft.plotId}</p>
          <h1 className="wordmark mt-1 text-3xl">Map a plot, with consent</h1>
          <p className="mt-2 text-sm text-sage">
            Read the consent script, walk the boundary with the farmer, fix anything the checks flag, then seal. Works with no
            signal; sealed plots wait on this phone until they sync.
          </p>
          <p className="mt-1 stat text-xs text-sage">Storage: {storage}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btn}
            onClick={() => (onOpenRiskCalc ?? onOpenAtlas)?.()}
          >
            <Calculator className="size-4" aria-hidden />
            <span>Risk Calc &amp; Radar</span>
          </button>
          <button
            type="button"
            className={btn}
            disabled={tour.busy}
            onClick={async () => {
              if (!tour.seeded) {
                await tour.startDemo();
              } else {
                tour.setStep(1);
              }
              onOpenAtlas?.();
            }}
          >
            <Play className="size-4" aria-hidden />
            <span>{tour.busy ? "Loading Demo…" : tour.seeded ? "Open Guided Demo" : "Launch 6-Plot Demo"}</span>
          </button>
        </div>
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

      {step === "consent" ? (
        <ConsentStep draft={draft} onConsent={(d) => setDraft(d)} />
      ) : (
        <WalkStep draft={draft} setDraft={setDraft} findings={review.findings} measuredAreaHa={review.measuredAreaHa} gapM={review.closingGapM} />
      )}

      {draft.consent && (
        <SealStep
          draft={draft}
          sealable={review.sealable}
          blockers={review.findings.filter((f) => f.severity === "block")}
          registered={registered}
          onSealed={addSealed}
          onDiscard={resetDraft}
        />
      )}

      <SealedList sealed={sealed} onOpenVault={onOpenVault} />
    </div>
  );
}

function ConsentStep({ draft, onConsent }: { draft: PlotDraft; onConsent: (d: PlotDraft) => void }) {
  const [lang, setLang] = useState<"vi" | "en">("vi");
  const [farmerRef, setFarmerRef] = useState("");
  const [collectorRef, setCollectorRef] = useState("");
  const [method, setMethod] = useState<ConsentMethod>("spoken");
  const [agreed, setAgreed] = useState(false);
  const refProblem = farmerRef ? farmerRefProblem(farmerRef) : null;
  const ready = agreed && !farmerRefProblem(farmerRef) && collectorRef.trim().length >= 2;

  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Step 1 · Consent</p>
      <div className="mt-2 flex gap-2">
        {(["vi", "en"] as const).map((l) => (
          <button key={l} type="button" onClick={() => setLang(l)} className={lang === l ? btnPrimary : btn}>
            {l === "vi" ? "Tiếng Việt" : "English"}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2 border-l-2 border-gold bg-paper-warm p-3 text-sm" lang={lang}>
        {CONSENT_SCRIPT[lang].map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
      <p className="mt-1 stat text-xs text-sage">Script {CONSENT_SCRIPT_VERSION}</p>

      <label className="mt-3 block text-sm">
        Farmer code (from the collector's register, not a name)
        <input className={input} value={farmerRef} onChange={(e) => setFarmerRef(e.target.value)} placeholder="DL-0142" autoComplete="off" />
      </label>
      {refProblem && <p className="mt-1 text-xs text-oxblood">{refProblem}</p>}
      <label className="mt-3 block text-sm">
        Collector code
        <input className={input} value={collectorRef} onChange={(e) => setCollectorRef(e.target.value)} placeholder="COL-07" autoComplete="off" />
      </label>
      <label className="mt-3 block text-sm">
        How the farmer agreed
        <select className={input} value={method} onChange={(e) => setMethod(e.target.value as ConsentMethod)}>
          <option value="spoken">Spoke their agreement</option>
          <option value="signed">Signed</option>
          <option value="thumbprint">Thumbprint</option>
        </select>
      </label>
      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="size-5" />
        I read the script in full and the farmer said yes.
      </label>
      <button
        type="button"
        disabled={!ready}
        className={`${btnPrimary} mt-3 w-full`}
        onClick={() =>
          onConsent({
            ...draft,
            consent: {
              farmerRef: farmerRef.trim(),
              collectorRef: collectorRef.trim(),
              method,
              language: lang,
              scriptVersion: CONSENT_SCRIPT_VERSION,
              consentedAt: new Date().toISOString(),
            },
          })
        }
      >
        <CheckCircle2 className="size-4" /> Record consent and continue
      </button>
      {!ready && (
        <p className="mt-2 text-xs text-sage">
          To continue: enter both codes{agreed ? "" : " and tick the box once the farmer has agreed"}. If the farmer says no,
          stop here; nothing is recorded.
        </p>
      )}
    </section>
  );
}

function useGps(active: boolean, onFix: (f: GpsFix) => void) {
  const [error, setError] = useState<string | null>(null);
  const cb = useRef(onFix);
  cb.current = onFix;
  useEffect(() => {
    if (!active) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("This device has no GPS access. Use a phone, or try the practice walk.");
      return;
    }
    setError(null);
    let release: (() => Promise<void>) | null = null;
    void acquireScreenWakeLock().then((w) => (release = w.release));
    const id = navigator.geolocation.watchPosition(
      (p) =>
        cb.current({
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          accuracyM: p.coords.accuracy,
          at: new Date(p.timestamp).toISOString(),
        }),
      (e) =>
        setError(
          e.code === e.PERMISSION_DENIED
            ? "Location permission is off. Allow location for AUCTUM Field in the phone's settings, then start again."
            : "No GPS signal yet. Move into the open and wait a moment.",
        ),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      void release?.();
    };
  }, [active]);
  return error;
}

function WalkStep(props: {
  draft: PlotDraft;
  setDraft: (d: PlotDraft) => void;
  findings: WalkFinding[];
  measuredAreaHa: number | null;
  gapM: number;
}) {
  const { draft, setDraft } = props;
  const [walking, setWalking] = useState(false);
  const [last, setLast] = useState<string>("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const gpsError = useGps(walking, (f) => {
    const r = addFix(draftRef.current, f);
    setLast(r.reason);
    setDraft(r.draft);
  });
  const lastFix = draft.fixes.at(-1);
  const started = draft.fixes.length > 0;

  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Step 2 · Walk</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="block text-sm">
          What we are recording
          <select
            className={input}
            disabled={started}
            value={draft.mode}
            onChange={(e) => setDraft({ ...draft, mode: e.target.value as PlotDraft["mode"] })}
          >
            <option value="polygon">Boundary</option>
            <option value="point">Single point</option>
          </select>
        </label>
        <label className="block text-sm">
          Area the farmer states (ha)
          <input
            className={input}
            type="number"
            inputMode="decimal"
            min={0}
            step={0.1}
            value={draft.declaredAreaHa || ""}
            onChange={(e) => setDraft({ ...draft, declaredAreaHa: Number(e.target.value) || 0 })}
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-sage">
        {draft.mode === "polygon"
          ? `Start at a corner and walk the edge. A corner is kept every ${WALK_RULES.minSpacingM} m when GPS is within ${WALK_RULES.maxAccuracyM} m. Finish back at the first corner.`
          : `Stand near the middle of the plot and stay still for ${WALK_RULES.pointFixes} readings. Plots over 4 ha need a boundary.`}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {draft.demo ? null : !walking ? (
          <button type="button" className={btnPrimary} onClick={() => setWalking(true)}>
            <Play className="size-4" /> {started ? "Resume walk" : "Start walk"}
          </button>
        ) : (
          <button type="button" className={btnPrimary} onClick={() => setWalking(false)}>
            <Square className="size-4" /> Pause
          </button>
        )}
        <button type="button" className={btn} disabled={!started} onClick={() => setDraft({ ...draft, fixes: draft.fixes.slice(0, -1) })}>
          <Undo2 className="size-4" /> Undo last
        </button>
        {!started && (
          <button
            type="button"
            className={btn}
            onClick={() => {
              const center = { lat: 12.666731, lon: 108.037219 };
              const base: PlotDraft = { ...draft, mode: "polygon", declaredAreaHa: draft.declaredAreaHa || 1, demo: true };
              const d = practiceFixes(center, 100, new Date()).reduce<PlotDraft>((acc, f) => addFix(acc, f).draft, base);
              setDraft(d);
              setLast("Practice walk loaded. It will be sealed as a practice record.");
            }}
          >
            <Footprints className="size-4" /> Practice walk
          </button>
        )}
      </div>

      {gpsError && <p className="mt-2 text-sm text-oxblood">{gpsError}</p>}
      {draft.demo && <p className="mt-2 stamp inline-block text-xs">Practice: not a real plot</p>}

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Stat label={draft.mode === "polygon" ? "Corners" : "Readings"} value={String(draft.fixes.length)} />
        <Stat label="Accuracy" value={lastFix ? `${Math.round(lastFix.accuracyM)} m` : "–"} />
        <Stat
          label={draft.mode === "polygon" ? "Gap to start" : "Skipped"}
          value={draft.mode === "polygon" ? (draft.fixes.length > 1 ? `${Math.round(props.gapM)} m` : "–") : String(draft.rejectedFixes)}
        />
      </div>
      {last && <p className="mt-2 text-xs text-sage">{last}</p>}

      <PlotSketch fixes={draft.fixes} mode={draft.mode} />

      {props.measuredAreaHa !== null && (
        <p className="mt-2 stat text-sm">
          Measured {props.measuredAreaHa.toFixed(2)} ha · stated {draft.declaredAreaHa || "–"} ha
        </p>
      )}
      <Findings findings={props.findings} />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-line p-2">
      <p className="text-xs text-sage">{label}</p>
      <p className="stat text-lg">{value}</p>
    </div>
  );
}

function Findings({ findings }: { findings: WalkFinding[] }) {
  if (findings.length === 0) return <p className="mt-3 text-sm text-verified">All checks pass.</p>;
  return (
    <ul className="mt-3 flex flex-col gap-2">
      {findings.map((f) => (
        <li key={f.code + f.message} className={`border-l-2 p-2 text-sm ${f.severity === "block" ? "border-oxblood bg-paper-warm" : "border-review"}`}>
          <p>
            <span className="stat text-xs">{f.severity === "block" ? "BLOCKS SEAL" : "CHECK"}</span> {f.message}
          </p>
          <p className="mt-1 text-xs text-sage">What to do: {f.remedy}</p>
        </li>
      ))}
    </ul>
  );
}

/** Offline sketch of the walk in local metres, with optional Offline Vector Tile underlay. */
function PlotSketch({ fixes, mode }: { fixes: GpsFix[]; mode: PlotDraft["mode"] }) {
  const [viewMode, setViewMode] = useState<"sketch" | "tiles">("sketch");
  const tileCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (viewMode !== "tiles" || fixes.length === 0 || !tileCanvasRef.current) return;
    const canvas = tileCanvasRef.current;
    const size = 256;
    const z = 14;
    const lat = fixes[0].lat;
    const lon = fixes[0].lon;
    const n = 2 ** z;
    const tileX = Math.floor(((lon + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const tileY = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);

    void import("@/auctum/offlineVectorTiles").then(({ drawOfflineVectorTile, latLonToTilePixel }) => {
      drawOfflineVectorTile(canvas, { x: tileX, y: tileY, z }, size);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.strokeStyle = "#17231d";
      ctx.fillStyle = "rgba(39, 105, 59, 0.22)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      fixes.forEach((f, idx) => {
        const { px, py } = latLonToTilePixel(f.lat, f.lon, tileX, tileY, z, size);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (mode === "polygon" && fixes.length > 2) {
        ctx.closePath();
        ctx.fill();
      }
      ctx.stroke();

      const startPt = latLonToTilePixel(fixes[0].lat, fixes[0].lon, tileX, tileY, z, size);
      ctx.fillStyle = "#8c2f22";
      ctx.beginPath();
      ctx.arc(startPt.px, startPt.py, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }, [viewMode, fixes, mode]);

  if (fixes.length === 0) return null;
  const lat0 = fixes[0].lat;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const pts = fixes.map((f) => ({ x: (f.lon - fixes[0].lon) * 111_320 * k, y: -(f.lat - lat0) * 111_320 }));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 20);
  const pad = span * 0.12;
  const vb = `${minX - pad} ${minY - pad} ${span + pad * 2} ${span + pad * 2}`;
  const sw = span / 150;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <figure className="mt-3 border border-line bg-paper">
      <div className="flex items-center justify-between border-b border-line px-2 py-1.5">
        <span className="eyebrow">Walk track preview</span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setViewMode("sketch")}
            className={`min-h-8 border px-2 text-xs ${viewMode === "sketch" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
          >
            Meter Sketch
          </button>
          <button
            type="button"
            onClick={() => setViewMode("tiles")}
            className={`min-h-8 border px-2 text-xs ${viewMode === "tiles" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
          >
            Offline Vector Tile
          </button>
        </div>
      </div>
      {viewMode === "sketch" ? (
        <svg viewBox={vb} className="aspect-square w-full" role="img" aria-label={`Sketch of ${fixes.length} recorded positions`}>
          {mode === "polygon" && fixes.length > 2 && <path d={`${path} Z`} fill="#315c26" fillOpacity={0.12} stroke="none" />}
          {mode === "polygon" && <path d={path} fill="none" stroke="#17231d" strokeWidth={sw * 2} strokeLinejoin="round" />}
          {mode === "polygon" && fixes.length > 2 && (
            <line x1={pts.at(-1)!.x} y1={pts.at(-1)!.y} x2={pts[0].x} y2={pts[0].y} stroke="#8c2f22" strokeWidth={sw * 1.5} strokeDasharray={`${sw * 4} ${sw * 3}`} />
          )}
          {pts.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={sw * (i === 0 ? 5 : 2.5)} fill={i === 0 ? "#8c2f22" : "#17231d"} />
          ))}
        </svg>
      ) : (
        <canvas ref={tileCanvasRef} width={256} height={256} className="aspect-square w-full" aria-label="Offline vector tile plot overlay" />
      )}
      <figcaption className="flex items-center justify-between border-t border-line px-2 py-1 text-xs text-sage">
        <span>
          <MapPin className="inline size-3 text-oxblood" /> start corner
        </span>
        <span className="stat">≈ {Math.round(span)} m across</span>
      </figcaption>
    </figure>
  );
}

function SealStep(props: {
  draft: PlotDraft;
  sealable: boolean;
  blockers: WalkFinding[];
  registered: SealedPlot["plot"][];
  onSealed: (s: SealedPlot) => Promise<boolean>;
  onDiscard: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="border border-line p-4">
      <p className="eyebrow">Step 3 · Seal</p>
      <p className="mt-1 text-sm text-sage">
        Sealing locks consent and the walk into chained records. The map stays on this phone and goes only to the origin
        store; the chain carries its fingerprint.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={!props.sealable || busy}
          onClick={async () => {
            setBusy(true);
            const out = await sealPlotWalk(props.draft, props.registered, new Date().toISOString());
            setBusy(false);
            if (out.ok) {
              const saved = await props.onSealed(out.sealed);
              setMsg(saved ? `Sealed and saved ${out.sealed.plotId}.` : "Sealed, but not saved on this phone. Fix the storage problem above, then seal again.");
            } else setMsg(out.findings.map((f) => f.remedy).join(" "));
          }}
        >
          <ShieldCheck className="size-4" /> {busy ? "Sealing" : "Seal plot"}
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            if (window.confirm("Discard this walk and its consent? Nothing has been sealed.")) props.onDiscard();
          }}
        >
          <RotateCcw className="size-4" /> Discard walk
        </button>
      </div>
      {!props.sealable && props.blockers.length > 0 && (
        <p className="mt-2 text-xs text-oxblood">
          Can't seal yet: {props.blockers.length} {props.blockers.length === 1 ? "check blocks" : "checks block"} it. Each one above says what to do.
        </p>
      )}
      {msg && <p className="mt-2 text-sm">{msg}</p>}
    </section>
  );
}

function SealedList({ sealed, onOpenVault }: { sealed: SealedPlot[]; onOpenVault?: () => void }) {
  const [verdict, setVerdict] = useState<Record<string, string>>({});
  if (sealed.length === 0) return null;
  return (
    <section className="border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">Sealed on this phone · {sealed.length}</p>
        {onOpenVault && (
          <button type="button" className={btn} onClick={onOpenVault}>
            <ShieldCheck className="size-4" /> Open Vault (bulk verify &amp; PDF)
          </button>
        )}
      </div>
      <ul className="mt-2 flex flex-col gap-3">
        {sealed.map((s) => (
          <li key={s.plotId} className="border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="stat text-sm">{s.plotId}</p>
              {s.demo && <span className="stamp text-xs">Practice</span>}
            </div>
            <p className="mt-1 text-xs text-sage">
              Farmer {s.farmerRef} · {s.measuredAreaHa === null ? "point" : `${s.measuredAreaHa.toFixed(2)} ha`} · sealed{" "}
              {new Date(s.sealedAt).toLocaleString()}
            </p>
            <p className="mt-1 stat break-all text-xs text-sage">seal {s.merkleRoot.slice(0, 24)}…</p>
            {s.warnings.length > 0 && <p className="mt-1 text-xs text-review">Sealed with notes: {s.warnings.join(", ")}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={btn}
                onClick={async () => {
                  const v = await verifySealedPlot(s);
                  setVerdict((m) => ({ ...m, [s.plotId]: v.reason }));
                }}
              >
                <ShieldCheck className="size-4" /> Verify
              </button>
              <button type="button" className={btn} onClick={() => downloadTextFile(`${s.plotId}.geojson`, s.geojson, "application/geo+json")}>
                <Download className="size-4" /> Map (GeoJSON)
              </button>
              <button
                type="button"
                className={btn}
                onClick={() =>
                  downloadTextFile(
                    `${s.plotId}-evidence.json`,
                    JSON.stringify({ plotId: s.plotId, merkleRoot: s.merkleRoot, geometrySha256: s.geometrySha256, records: s.records }, null, 2),
                    "application/json",
                  )
                }
              >
                <Download className="size-4" /> Evidence
              </button>
            </div>
            {verdict[s.plotId] && <p className="mt-2 text-xs">{verdict[s.plotId]}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
