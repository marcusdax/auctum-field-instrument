import { useEffect, useMemo, useState } from "react";
import { Pause, Play, Radio, RefreshCw, ShieldCheck } from "lucide-react";
import { verifyPlotsBulk } from "@/auctum/bulkVerify";
import {
  buildCalibrationRadarAxes,
  type CalibrationAxis,
  type OfflineRiskAssessment,
} from "@/auctum/offlineRiskCalculator";
import { getTileCacheStats, type TileCacheStats } from "@/auctum/offlineVectorTiles";
import { usePlotWalk } from "@/auctum/plotStore";
import { useSyncStatus } from "@/auctum/syncStatus";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-xs disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-xs text-paper disabled:opacity-40";

function sweepSectorPath(cx: number, cy: number, radius: number, spreadDeg = 46): string {
  const startRad = (-90 - spreadDeg) * (Math.PI / 180);
  const endRad = -90 * (Math.PI / 180);
  const x1 = cx + Math.cos(startRad) * radius;
  const y1 = cy + Math.sin(startRad) * radius;
  const x2 = cx + Math.cos(endRad) * radius;
  const y2 = cy + Math.sin(endRad) * radius;
  return `M${cx},${cy} L${x1.toFixed(1)},${y1.toFixed(1)} A${radius},${radius} 0 0,1 ${x2.toFixed(1)},${y2.toFixed(1)} Z`;
}

export function CalibrationRadar({
  assessment,
}: {
  assessment: OfflineRiskAssessment;
}) {
  const plots = usePlotWalk();
  const sync = useSyncStatus();

  const [tileStats, setTileStats] = useState<TileCacheStats>({
    tileCount: 0,
    totalBytes: 0,
    lastCachedAt: null,
    regions: [],
  });
  const [focusId, setFocusId] = useState<CalibrationAxis["id"]>("eudr");
  const [sweepEnabled, setSweepEnabled] = useState(true);
  const [manualPulse, setManualPulse] = useState(false);
  const [telemetryStatus, setTelemetryStatus] = useState<string | null>(null);

  useEffect(() => {
    void getTileCacheStats().then(setTileStats);
  }, [plots.sealed.length]);

  const axes = useMemo(
    () =>
      buildCalibrationRadarAxes({
        draft: plots.draft,
        sealed: plots.sealed,
        assessment,
        tileStats,
        sync: {
          online: sync.online,
          flushing: sync.flushing,
          probing: sync.probing,
          latencyMs: sync.latencyMs,
          queuedPlotIds: sync.queuedPlotIds,
          syncedPlotIds: sync.syncedPlotIds,
        },
      }),
    [plots.draft, plots.sealed, assessment, tileStats, sync.online, sync.flushing, sync.probing, sync.latencyMs, sync.queuedPlotIds, sync.syncedPlotIds],
  );

  const isTelemetrySyncing = sync.flushing || sync.probing || manualPulse;
  const hasOfflineQueue = sync.queuedPlotIds.length > 0;
  const pulseActive = isTelemetrySyncing || hasOfflineQueue;

  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 84;

  const pt = (index: number, value: number): [number, number] => {
    const angle = -Math.PI / 2 + (index / axes.length) * Math.PI * 2;
    const r = Math.max(0.08, Math.min(1, value)) * maxR;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  };

  const ringPath = (level: number) =>
    axes
      .map((_, i) => pt(i, level))
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ") + " Z";

  const valuePath =
    axes
      .map((a, i) => pt(i, a.value))
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ") + " Z";

  const thresholdPath =
    axes
      .map((a, i) => pt(i, a.threshold))
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ") + " Z";

  const focused = axes.find((a) => a.id === focusId) ?? axes[0]!;
  const passingCount = axes.filter((a) => a.value >= a.threshold).length;

  const handleTelemetrySweep = async () => {
    setManualPulse(true);
    setTelemetryStatus("Running local custody sweep & link probe…");
    try {
      const freshTiles = await getTileCacheStats();
      setTileStats(freshTiles);

      const verifyRes = plots.sealed.length > 0 ? await verifyPlotsBulk(plots.sealed) : null;
      await sync.checkSync();

      const currentSync = useSyncStatus.getState();
      if (currentSync.online && currentSync.authUser?.emailVerified && plots.sealed.some((p) => !p.demo && !currentSync.syncedPlotIds.includes(p.plotId))) {
        const res = await currentSync.flushPlotsToFirestore(plots.sealed);
        setTelemetryStatus(
          `Telemetry sweep complete · ${res.uploaded} plot packet(s) flushed to Firestore · ${verifyRes ? `${verifyRes.passed}/${verifyRes.total} SHA-256 intact` : "no plots yet"}.`,
        );
      } else if (!currentSync.online || currentSync.queuedPlotIds.length > 0) {
        setTelemetryStatus(
          `Offline telemetry pulse verified · ${currentSync.queuedPlotIds.length} packet(s) queued locally · ${verifyRes ? `${verifyRes.passed}/${verifyRes.total} SHA-256 intact` : "ready for plot capture"}.`,
        );
      } else {
        setTelemetryStatus(
          `Telemetry probe OK (${currentSync.latencyMs ?? "—"} ms) · ${verifyRes ? `${verifyRes.passed}/${verifyRes.total} sealed plots intact` : "device calibrated"}.`,
        );
      }
    } catch (err) {
      setTelemetryStatus(`Telemetry check warning: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      window.setTimeout(() => setManualPulse(false), 1800);
    }
  };

  const syncStateLabel = sync.flushing
    ? `Flushing ${sync.flushingCount} packet${sync.flushingCount === 1 ? "" : "s"}`
    : sync.probing || manualPulse
      ? "Scanning telemetry"
      : hasOfflineQueue
        ? `Offline outbox: ${sync.queuedPlotIds.length} queued`
        : sync.online
          ? `Link ready · ${sync.latencyMs ?? "—"} ms`
          : "Offline autonomous mode";

  return (
    <section className="flex h-full flex-col justify-between border border-line bg-paper p-4" aria-label="Calibration radar">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
          <div>
            <p className="eyebrow">Field Calibration Radar</p>
            <h2 className="wordmark mt-0.5 text-xl">Telemetry &amp; EUDR Gate Sweep</h2>
          </div>
          <p className="stat text-xs text-sage">
            {passingCount}/{axes.length} gates passed
          </p>
        </div>

        {/* Live Telemetry Sync Feedback Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-line bg-elevated/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Radio
              className={`size-3.5 shrink-0 ${isTelemetrySyncing ? "text-teal" : hasOfflineQueue ? "text-review" : sync.online ? "text-verified" : "text-oxblood"}`}
              aria-hidden
            />
            <span className="stat font-medium text-ink">{syncStateLabel}</span>
          </div>
          <span className="stat text-sage">
            {sync.syncedPlotIds.length} synced · {tileStats.tileCount} tiles
          </span>
        </div>

        {/* Interactive Scanning Sweep Radar SVG */}
        <div className="mt-3 flex flex-col items-center">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full max-w-[272px]"
            role="img"
            aria-label={`8-axis calibration radar showing ${passingCount} of ${axes.length} gates passing and telemetry status ${syncStateLabel}`}
          >
            <defs>
              <linearGradient id="radarSweepGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgb(26 102 102 / 0.01)" />
                <stop offset="70%" stopColor="rgb(26 102 102 / 0.14)" />
                <stop offset="100%" stopColor="rgb(26 102 102 / 0.34)" />
              </linearGradient>
            </defs>

            {/* Real-time Telemetry Sync Concentric Pulse Rings */}
            {pulseActive && (
              <g aria-hidden="true">
                <circle
                  cx={cx}
                  cy={cy}
                  r={maxR}
                  fill="none"
                  stroke={sync.flushing || manualPulse ? "#1a6666" : "#7e5415"}
                  strokeWidth="1.8"
                  className="radar-pulse-ring"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={maxR}
                  fill="none"
                  stroke={sync.flushing || manualPulse ? "#27693b" : "#7e5415"}
                  strokeWidth="1.2"
                  className="radar-pulse-ring-delay"
                />
              </g>
            )}

            {/* Concentric Calibration Rings */}
            {[0.25, 0.5, 0.75, 1].map((lvl) => (
              <path key={lvl} d={ringPath(lvl)} fill="none" stroke="var(--color-line)" strokeWidth="1" />
            ))}

            {/* Axis Spokes & Clickable Labels */}
            {axes.map((axis, i) => {
              const [lx, ly] = pt(i, 1.2);
              const [ex, ey] = pt(i, 1);
              const isSelected = axis.id === focused.id;
              return (
                <g key={axis.id}>
                  <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--color-line)" strokeWidth="1" />
                  <text
                    x={lx}
                    y={ly + 3}
                    textAnchor="middle"
                    className={`stat cursor-pointer text-[9px] ${isSelected ? "fill-ink font-semibold" : "fill-sage"}`}
                    onClick={() => setFocusId(axis.id)}
                  >
                    {axis.label}
                  </text>
                </g>
              );
            })}

            {/* Smooth Rotating Scanning Sweep Wedge & Leading Beam */}
            <g
              aria-hidden="true"
              className={`${isTelemetrySyncing ? "radar-sweep-arm-fast" : "radar-sweep-arm"} ${sweepEnabled ? "" : "radar-sweep-paused"}`}
            >
              <path d={sweepSectorPath(cx, cy, maxR, 48)} fill="url(#radarSweepGrad)" />
              <line
                x1={cx}
                y1={cy}
                x2={cx}
                y2={cy - maxR}
                stroke={isTelemetrySyncing ? "#1a6666" : "rgba(26, 102, 102, 0.65)"}
                strokeWidth={isTelemetrySyncing ? "1.8" : "1.2"}
              />
            </g>

            {/* Gate Threshold Polygon & Live Telemetry Value Polygon */}
            <path d={thresholdPath} fill="none" stroke="var(--color-oxblood)" strokeDasharray="3 3" strokeWidth="1.2" />
            <path d={valuePath} fill="rgb(26 102 102 / 0.18)" stroke="var(--color-teal)" strokeWidth="1.8" />

            {/* Axis Telemetry Nodes */}
            {axes.map((axis, i) => {
              const [vx, vy] = pt(i, axis.value);
              const pass = axis.value >= axis.threshold;
              const active = axis.id === focused.id;
              const syncHighlight = pulseActive && (axis.id === "sync" || axis.id === "gnss" || axis.id === "seal");
              return (
                <g key={axis.id} className="cursor-pointer" onClick={() => setFocusId(axis.id)}>
                  {syncHighlight && (
                    <circle
                      cx={vx}
                      cy={vy}
                      r={7}
                      fill="none"
                      stroke="#1a6666"
                      strokeWidth="1.2"
                      className="radar-sync-node-pulse"
                    />
                  )}
                  <circle
                    cx={vx}
                    cy={vy}
                    r={active ? 4.8 : 3.4}
                    fill={pass ? "var(--color-verified)" : "var(--color-review)"}
                    stroke="var(--color-paper)"
                    strokeWidth="1.3"
                  />
                </g>
              );
            })}

            {/* Center Telemetry Anchor */}
            <circle cx={cx} cy={cy} r={3} fill={isTelemetrySyncing ? "#1a6666" : "#17231d"} />
          </svg>
        </div>

        {/* Selected Axis Detail Readout */}
        <div className="mt-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="eyebrow">Selected axis · {focused.title}</p>
              <p className="stat mt-0.5 text-sm font-medium text-ink">
                {focused.label} · {(focused.value * 100).toFixed(0)}%
              </p>
            </div>
            <span className={`stat text-xs font-medium ${focused.value >= focused.threshold ? "text-verified" : "text-review"}`}>
              Gate {(focused.threshold * 100).toFixed(0)}% · {focused.value >= focused.threshold ? "PASS" : "BELOW GATE"}
            </span>
          </div>
          <p className="mt-1 text-xs text-sage">{focused.detail}</p>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line pt-2.5">
            {axes.map((axis) => (
              <button
                key={axis.id}
                type="button"
                onClick={() => setFocusId(axis.id)}
                className={`flex min-h-8 items-center justify-between gap-2 text-left text-xs ${axis.id === focused.id ? "font-semibold text-ink" : "text-sage hover:text-ink"}`}
              >
                <span className="truncate">{axis.label}</span>
                <span className={`stat shrink-0 ${axis.value >= axis.threshold ? "text-verified" : "text-review"}`}>
                  {(axis.value * 100).toFixed(0)}%
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="mt-4 flex flex-col gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnPrimary}
            onClick={() => void handleTelemetrySweep()}
            disabled={sync.flushing}
          >
            <RefreshCw className={`size-3.5 ${isTelemetrySyncing ? "animate-spin" : ""}`} aria-hidden />
            <span>{isTelemetrySyncing ? "Sweeping Telemetry…" : "Pulse Telemetry Sync"}</span>
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => setSweepEnabled((v) => !v)}
          >
            {sweepEnabled ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
            <span>{sweepEnabled ? "Pause Sweep" : "Resume Sweep"}</span>
          </button>
        </div>
        {telemetryStatus && (
          <p role="status" className="flex items-start gap-1.5 text-xs text-ink-soft">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-verified" aria-hidden />
            <span>{telemetryStatus}</span>
          </p>
        )}
      </div>
    </section>
  );
}
