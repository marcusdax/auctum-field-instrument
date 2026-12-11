import { useEffect, useMemo, useState } from "react";
import { CloudUpload, LogIn, LogOut, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { summarizeAtlasPlots, type PlotRiskPoint, type RegionalRiskSummary, type RiskBand } from "@/auctum/atlasRisk";
import { useAudioMemos } from "@/auctum/audioMemo";
import { useAudit } from "@/auctum/auditStore";
import { useDemoTour } from "@/auctum/demoTour";
import { buildDeforestationHeatmap } from "@/auctum/heatmapData";
import { evaluateOfflineEudrRisk, OFFLINE_RISK_PRESETS, type OfflineRiskAssessment } from "@/auctum/offlineRiskCalculator";
import { usePlotWalk } from "@/auctum/plotStore";
import { useSyncStatus } from "@/auctum/syncStatus";
import { CalibrationRadar } from "@/components/auctum/CalibrationRadar";
import { OfflineOriginMap } from "@/components/auctum/OfflineOriginMap";
import { OfflineRiskCalculator } from "@/components/auctum/OfflineRiskCalculator";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";

const BAND_HEX: Record<RiskBand, string> = {
  Low: "#27693b",
  Elevated: "#7e5415",
  High: "#8c2f22",
};

const BAND_TEXT: Record<RiskBand, string> = {
  Low: "text-verified",
  Elevated: "text-review",
  High: "text-oxblood",
};

function RegionTooltip({ active, payload }: { active?: boolean; payload?: { payload: RegionalRiskSummary }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="border border-ink bg-paper p-2.5 text-xs shadow-sm">
      <p className="font-medium text-ink">{r.region}</p>
      <p className="stat mt-1 text-ink">
        Avg {r.avgRisk}/100 · Peak {r.peakRisk}/100
      </p>
      <p className="mt-0.5 text-sage">
        {r.plotCount} plot{r.plotCount === 1 ? "" : "s"} ({r.productionCount} prod) · {r.totalHa.toFixed(2)} ha
      </p>
      <p className="mt-0.5 text-sage">
        Low {r.lowCount} · Elevated {r.elevatedCount} · High {r.highCount}
      </p>
    </div>
  );
}

function PlotTooltip({ active, payload }: { active?: boolean; payload?: { payload: PlotRiskPoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="max-w-xs border border-ink bg-paper p-2.5 text-xs shadow-sm">
      <p className="stat font-medium text-ink">{p.plotId}</p>
      <p className="mt-0.5 text-sage">
        {p.region} · Farmer {p.farmerRef} · {p.areaHa.toFixed(2)} ha
      </p>
      <p className={`stat mt-1 font-medium ${BAND_TEXT[p.band]}`}>
        Risk {p.riskScore}/100 ({p.band})
      </p>
      <p className="mt-1 text-sage">{p.drivers.slice(0, 3).join("; ")}</p>
    </div>
  );
}

export function AtlasScreen({ onNavigate }: { onNavigate?: (mode: "plot" | "vault" | "audit" | "memos") => void }) {
  const plots = usePlotWalk();
  const audits = useAudit();
  const memos = useAudioMemos();
  const sync = useSyncStatus();
  const tour = useDemoTour();

  const [chartMode, setChartMode] = useState<"region" | "plot">("region");
  const [includePractice, setIncludePractice] = useState(true);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [liveAssessment, setLiveAssessment] = useState<OfflineRiskAssessment>(() =>
    evaluateOfflineEudrRisk(OFFLINE_RISK_PRESETS[0]!.input),
  );

  useEffect(() => {
    void plots.hydrate();
    void audits.hydrate();
    void memos.hydrate();
  }, [plots.hydrate, audits.hydrate, memos.hydrate]);

  const targetPlots = useMemo(
    () => (includePractice ? plots.sealed : plots.sealed.filter((p) => !p.demo)),
    [plots.sealed, includePractice],
  );

  const report = useMemo(
    () => summarizeAtlasPlots(targetPlots, audits.sealed, memos.memos),
    [targetPlots, audits.sealed, memos.memos],
  );

  const heatmapCluster = useMemo(
    () => buildDeforestationHeatmap(targetPlots, audits.sealed, memos.memos),
    [targetPlots, audits.sealed, memos.memos],
  );

  const unsyncedProdCount = useMemo(
    () => plots.sealed.filter((p) => !p.demo && !sync.syncedPlotIds.includes(p.plotId)).length,
    [plots.sealed, sync.syncedPlotIds],
  );

  const handleFlush = async () => {
    setSyncErr(null);
    setSyncMessage(null);
    try {
      const res = await sync.flushPlotsToFirestore(plots.sealed);
      if (res.uploaded > 0 || res.alreadySynced > 0) {
        setSyncMessage(
          `Firestore flush complete: ${res.uploaded} uploaded, ${res.alreadySynced} already archived${res.skippedDemo > 0 ? `, ${res.skippedDemo} practice plots kept local` : ""}.`,
        );
      } else if (sync.flushError) {
        setSyncErr(sync.flushError);
      } else {
        setSyncMessage("All eligible production plots are already synchronized to Firestore.");
      }
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSignIn = async () => {
    setSyncErr(null);
    try {
      await sync.signIn();
    } catch (err) {
      setSyncErr(`Google sign-in failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <header className="flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Atlas Desk · Regional EUDR Risk, Heatmap &amp; Firestore Flush</p>
          <h1 className="wordmark text-3xl">Origin risk &amp; deforestation cluster map</h1>
          <p className="mt-1 max-w-3xl text-sm text-sage">
            Visualize deforestation alert clusters over offline vector map tiles, review regional EUDR risk scores, and
            flush queued production plot packets to Firestore without uploading raw GPS coordinates or farmer names.
          </p>
        </div>
        <button
          type="button"
          className={tour.active ? btn : btnPrimary}
          disabled={tour.busy}
          onClick={() => {
            if (!tour.seeded) void tour.startDemo();
            else tour.setStep(tour.stepIndex);
          }}
        >
          <Play className="size-4" aria-hidden />
          <span>{tour.busy ? "Loading Demo…" : tour.seeded ? "Show Guided Demo" : "Launch 6-Plot Demo"}</span>
        </button>
      </header>

      {/* Firestore Sync & Collector Auth Panel */}
      <section className="border border-line bg-paper p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">Firestore collector packet sync</p>
            <p className="mt-1 text-sm text-ink">
              {sync.authUser ? (
                <>
                  Signed in as <span className="font-medium">{sync.authUser.displayName || sync.authUser.email}</span>
                  {sync.authUser.emailVerified ? " · Email verified" : " · Email unverified"}
                </>
              ) : (
                "Sign in with Google to flush sealed production plots and audio memo summaries to Firestore."
              )}
            </p>
            <p className="stat mt-1 text-xs text-sage">
              {sync.syncedPlotIds.length} synced to Firestore · {unsyncedProdCount} pending production plots ·{" "}
              {sync.queuedPlotIds.length} queued in outbox
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {!sync.authUser ? (
              <button type="button" className={btnPrimary} onClick={() => void handleSignIn()}>
                <LogIn className="size-4" aria-hidden />
                <span>Sign in with Google</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={sync.flushing || !sync.online || unsyncedProdCount === 0}
                  onClick={() => void handleFlush()}
                >
                  <CloudUpload className="size-4" aria-hidden />
                  <span>{sync.flushing ? `Flushing ${sync.flushingCount}…` : `Flush to Firestore (${unsyncedProdCount})`}</span>
                </button>
                <button type="button" className={btn} onClick={() => void sync.signOut()}>
                  <LogOut className="size-4" aria-hidden />
                  <span>Sign out</span>
                </button>
              </>
            )}
          </div>
        </div>

        {(syncErr || sync.flushError) && (
          <p role="alert" className="mt-3 border border-oxblood bg-paper-warm p-2.5 text-xs text-oxblood">
            {syncErr || sync.flushError}
          </p>
        )}
        {syncMessage && (
          <p role="status" className="mt-3 border border-verified bg-elevated p-2.5 text-xs text-verified">
            {syncMessage}
          </p>
        )}
      </section>

      {/* Risk KPI Strip */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Atlas risk metrics">
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Plots scored</p>
          <p className="stat mt-1 text-2xl">{report.totals.plots}</p>
          <p className="mt-0.5 text-xs text-sage">{report.totals.productionPlots} production · {report.totals.totalHa.toFixed(2)} ha</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Mean EUDR risk</p>
          <p className="stat mt-1 text-2xl">{report.totals.overallAvgRisk}/100</p>
          <p className="mt-0.5 text-xs text-sage">Across {report.regions.length} region{report.regions.length === 1 ? "" : "s"}</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">Elevated (25–54)</p>
          <p className="stat mt-1 text-2xl text-review">{report.totals.elevatedRiskPlots}</p>
          <p className="mt-0.5 text-xs text-sage">Needs polygon or review</p>
        </div>
        <div className="border border-line bg-paper p-3">
          <p className="eyebrow">High risk (≥55)</p>
          <p className="stat mt-1 text-2xl text-oxblood">{report.totals.highRiskPlots}</p>
          <p className="mt-0.5 text-xs text-sage">Stop-buy / boundary block</p>
        </div>
      </section>

      {/* Geospatial Heatmap & Offline Vector Tile Map */}
      <OfflineOriginMap
        plots={targetPlots}
        riskPoints={heatmapCluster.riskPoints}
        hotspots={heatmapCluster.hotspots}
        online={sync.online}
      />

      {/* Offline EUDR Risk Calculator & Calibration Radar Split */}
      <section
        id="risk-radar-workbench"
        className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12"
        aria-label="Offline risk calculator and calibration radar"
      >
        <div className="lg:col-span-7">
          <OfflineRiskCalculator
            plots={targetPlots}
            audits={audits.sealed}
            memos={memos.memos}
            onAssessmentChange={setLiveAssessment}
          />
        </div>
        <div className="lg:col-span-5">
          <CalibrationRadar assessment={liveAssessment} />
        </div>
      </section>

      {/* Recharts Regional EUDR Risk Chart */}
      <section className="border border-line bg-paper p-4">
        <div className="flex flex-col gap-3 border-b border-line pb-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">EUDR deforestation risk index (0–100)</p>
            <p className="mt-0.5 text-xs text-sage">
              Thresholds: &lt;25 Low · 25–54 Elevated · ≥55 High risk (EUDR polygon / overlap / clearing triggers).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setChartMode("region")}
              className={`min-h-11 border px-3 text-xs ${chartMode === "region" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
            >
              By Region ({report.regions.length})
            </button>
            <button
              type="button"
              onClick={() => setChartMode("plot")}
              className={`min-h-11 border px-3 text-xs ${chartMode === "plot" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
            >
              By Plot ({report.plotScores.length})
            </button>
            <button
              type="button"
              onClick={() => setIncludePractice((v) => !v)}
              className={btn}
            >
              {includePractice ? "Showing all walks" : "Production only"}
            </button>
          </div>
        </div>

        {report.plotScores.length === 0 ? (
          <div className="py-10 text-center">
            <p className="wordmark text-xl">No sealed plots to score yet</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-sage">
              Walk or run the built-in practice walk in Plots to generate regional EUDR deforestation risk metrics.
            </p>
            {onNavigate && (
              <button type="button" className={`${btnPrimary} mt-4`} onClick={() => onNavigate("plot")}>
                Open Plots
              </button>
            )}
          </div>
        ) : (
          <div className="mt-4 h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === "region" ? (
                <BarChart data={report.regions} margin={{ top: 16, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(23,35,29,0.14)" />
                  <XAxis dataKey="region" tick={{ fontSize: 12, fill: "#17231d" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#526055" }} />
                  <Tooltip content={<RegionTooltip />} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <ReferenceLine y={25} stroke="#7e5415" strokeDasharray="4 4" label={{ value: "25 Elevated", position: "insideTopRight", fontSize: 11, fill: "#7e5415" }} />
                  <ReferenceLine y={55} stroke="#8c2f22" strokeDasharray="4 4" label={{ value: "55 High", position: "insideTopRight", fontSize: 11, fill: "#8c2f22" }} />
                  <Bar dataKey="avgRisk" name="Average Risk" radius={[2, 2, 0, 0]}>
                    {report.regions.map((entry) => (
                      <Cell key={`avg-${entry.region}`} fill={BAND_HEX[entry.band]} />
                    ))}
                  </Bar>
                  <Bar dataKey="peakRisk" name="Peak Plot Risk" fill="#1f2e33" radius={[2, 2, 0, 0]} />
                </BarChart>
              ) : (
                <BarChart data={report.plotScores} margin={{ top: 16, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(23,35,29,0.14)" />
                  <XAxis dataKey="plotId" tick={{ fontSize: 11, fill: "#17231d" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#526055" }} />
                  <Tooltip content={<PlotTooltip />} />
                  <ReferenceLine y={25} stroke="#7e5415" strokeDasharray="4 4" />
                  <ReferenceLine y={55} stroke="#8c2f22" strokeDasharray="4 4" />
                  <Bar dataKey="riskScore" name="Plot Risk Score" radius={[2, 2, 0, 0]}>
                    {report.plotScores.map((entry) => (
                      <Cell key={`plot-${entry.plotId}`} fill={BAND_HEX[entry.band]} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Regional & Plot Breakdown Table */}
      {report.regions.length > 0 && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="border border-line bg-paper p-4">
            <p className="eyebrow">Regional rollup</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-sage">
                    <th className="py-2 pr-2 font-medium">Region</th>
                    <th className="py-2 pr-2 font-medium">Plots</th>
                    <th className="py-2 pr-2 font-medium">Area</th>
                    <th className="py-2 pr-2 font-medium">Avg</th>
                    <th className="py-2 font-medium">Peak</th>
                  </tr>
                </thead>
                <tbody>
                  {report.regions.map((r) => (
                    <tr key={r.region} className="border-b border-line/60">
                      <td className="py-2 pr-2 font-medium text-ink">{r.region}</td>
                      <td className="stat py-2 pr-2">{r.plotCount}</td>
                      <td className="stat py-2 pr-2">{r.totalHa.toFixed(2)} ha</td>
                      <td className={`stat py-2 pr-2 font-medium ${BAND_TEXT[r.band]}`}>{r.avgRisk}</td>
                      <td className="stat py-2">{r.peakRisk}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border border-line bg-paper p-4">
            <p className="eyebrow">Risk drivers by sealed plot</p>
            <ul className="mt-3 flex flex-col gap-2">
              {report.plotScores.map((p) => (
                <li key={p.plotId} className="border border-line p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="stat font-medium text-ink">{p.plotId}</span>
                    <span className={`inline-flex items-center gap-1 stat font-medium ${BAND_TEXT[p.band]}`}>
                      {p.band === "Low" ? <ShieldCheck className="size-3.5" aria-hidden /> : <ShieldAlert className="size-3.5" aria-hidden />}
                      {p.riskScore}/100 ({p.band})
                    </span>
                  </div>
                  <p className="mt-1 text-sage">
                    {p.region} · Farmer {p.farmerRef} · {p.areaHa.toFixed(2)} ha · {p.drivers.join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
