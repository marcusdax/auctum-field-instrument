import { useState } from "react";
import {
  DELEGATES,
  HEADS,
  thermalCurve,
  type DelegateId,
  type HeadId,
  type Job,
  type LivePlane,
  type OutboxItem,
  type RadarAxis,
  type Takeoff,
  money,
} from "@/field/model";

export function GateCalibrationRadar({
  axes,
  syncing = false,
  queuedCount = 0,
}: {
  axes: RadarAxis[];
  syncing?: boolean;
  queuedCount?: number;
}) {
  const [focusId, setFocusId] = useState<string>(axes[0]?.id ?? "normals");
  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 78;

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

  const startRad = (-90 - 44) * (Math.PI / 180);
  const endRad = -90 * (Math.PI / 180);
  const sweepPath = `M${cx},${cy} L${(cx + Math.cos(startRad) * maxR).toFixed(1)},${(cy + Math.sin(startRad) * maxR).toFixed(1)} A${maxR},${maxR} 0 0,1 ${(cx + Math.cos(endRad) * maxR).toFixed(1)},${(cy + Math.sin(endRad) * maxR).toFixed(1)} Z`;

  const focused = axes.find((a) => a.id === focusId) ?? axes[0]!;
  const passingCount = axes.filter((a) => a.value >= a.threshold).length;
  const pulseActive = syncing || queuedCount > 0;

  return (
    <div className="border border-line p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">Calibration radar</p>
        <p className="stat text-xs text-sage">
          {passingCount}/{axes.length} at gate{syncing ? " · Syncing" : queuedCount > 0 ? ` · ${queuedCount} queued` : ""}
        </p>
      </div>
      <div className="mt-2 grid grid-cols-1 items-center gap-3">
        <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto w-full max-w-[205px]" role="img" aria-label="8-axis survey gate calibration radar chart">
          <defs>
            <linearGradient id="legacyRadarSweepGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgb(26 102 102 / 0.01)" />
              <stop offset="100%" stopColor="rgb(26 102 102 / 0.32)" />
            </linearGradient>
          </defs>
          {pulseActive && (
            <g aria-hidden="true">
              <circle cx={cx} cy={cy} r={maxR} fill="none" stroke="var(--color-teal)" strokeWidth="1.6" className="radar-pulse-ring" />
              <circle cx={cx} cy={cy} r={maxR} fill="none" stroke="var(--color-verified)" strokeWidth="1.1" className="radar-pulse-ring-delay" />
            </g>
          )}
          {[0.25, 0.5, 0.75, 1].map((lvl) => (
            <path key={lvl} d={ringPath(lvl)} fill="none" stroke="var(--color-line)" strokeWidth="1" />
          ))}
          {axes.map((axis, i) => {
            const [lx, ly] = pt(i, 1.18);
            const [ex, ey] = pt(i, 1);
            return (
              <g key={axis.id}>
                <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--color-line)" strokeWidth="1" />
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  className="stat cursor-pointer fill-sage text-[9px]"
                  onClick={() => setFocusId(axis.id)}
                >
                  {axis.label}
                </text>
              </g>
            );
          })}
          <g aria-hidden="true" className={syncing ? "radar-sweep-arm-fast" : "radar-sweep-arm"}>
            <path d={sweepPath} fill="url(#legacyRadarSweepGrad)" />
            <line x1={cx} y1={cy} x2={cx} y2={cy - maxR} stroke="var(--color-teal)" strokeWidth="1.3" />
          </g>
          <path d={thresholdPath} fill="none" stroke="var(--color-oxblood)" strokeDasharray="3 3" strokeWidth="1.2" />
          <path d={valuePath} fill="rgb(26 102 102 / 0.18)" stroke="var(--color-teal)" strokeWidth="1.8" />
          {axes.map((axis, i) => {
            const [vx, vy] = pt(i, axis.value);
            const pass = axis.value >= axis.threshold;
            const active = axis.id === focused.id;
            return (
              <circle
                key={axis.id}
                cx={vx}
                cy={vy}
                r={active ? 4.5 : 3}
                fill={pass ? "var(--color-verified)" : "var(--color-review)"}
                stroke="var(--color-paper)"
                strokeWidth="1.2"
                className={`cursor-pointer ${pulseActive && axis.id === "gnss" ? "radar-sync-node-pulse" : ""}`}
                onClick={() => setFocusId(axis.id)}
              />
            );
          })}
        </svg>
        <div className="space-y-2 border-t border-line pt-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
            <div>
              <p className="eyebrow">Selected axis</p>
              <p className="stat mt-0.5 text-sm text-ink">
                {focused.label} · {(focused.value * 100).toFixed(0)}%
              </p>
            </div>
            <p className="stat text-xs text-sage">
              Gate {(focused.threshold * 100).toFixed(0)}% · {focused.value >= focused.threshold ? "PASS" : "BELOW GATE"}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {axes.map((axis) => (
              <button
                key={axis.id}
                type="button"
                onClick={() => setFocusId(axis.id)}
                className={`flex min-h-7 items-center justify-between gap-2 text-left text-xs ${axis.id === focused.id ? "font-semibold text-ink" : "text-sage"}`}
              >
                <span className="truncate">{axis.label}</span>
                <span className="stat shrink-0">{axis.value.toFixed(2)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CaptureThermalCurve({
  head,
  delegate,
  activeStride,
}: {
  head: HeadId;
  delegate: DelegateId;
  activeStride: 1 | 2 | 4;
}) {
  const points = thermalCurve(head, delegate);
  const headLabel = HEADS.find((h) => h.id === head)?.short ?? head;
  const delLabel = DELEGATES.find((d) => d.id === delegate)?.label ?? delegate;

  const w = 320;
  const h = 144;
  const padL = 34;
  const padR = 34;
  const padT = 16;
  const padB = 26;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxMs = Math.max(110, ...points.map((p) => p.inferMs));
  const xOf = (idx: number) => padL + (idx / (points.length - 1)) * innerW;
  const yTherm = (t: number) => padT + (1 - Math.min(1, t)) * innerH;
  const yMs = (ms: number) => padT + (1 - Math.min(1, ms / maxMs)) * innerH;
  const throttleY = yTherm(0.66);

  const thermLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i)},${yTherm(p.thermal).toFixed(1)}`).join(" ");
  const msLine = points.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i)},${yMs(p.inferMs).toFixed(1)}`).join(" ");

  return (
    <div className="border border-line p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">Thermal &amp; latency vs stride</p>
        <p className="stat text-xs text-sage">
          {headLabel} · {delLabel}
        </p>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-2 w-full" role="img" aria-label="Dual axis chart of thermal load and inference latency across frame strides">
        <line x1={padL} y1={throttleY} x2={w - padR} y2={throttleY} stroke="var(--color-oxblood)" strokeDasharray="3 3" strokeWidth="1" />
        <text x={padL + 3} y={throttleY - 4} className="stat fill-oxblood text-[9px]">
          0.66 throttle (18 fps)
        </text>
        <line x1={padL} y1={padT + innerH} x2={w - padR} y2={padT + innerH} stroke="var(--color-line-strong)" strokeWidth="1" />

        <path d={thermLine} fill="none" stroke="var(--color-review)" strokeWidth="2" />
        <path d={msLine} fill="none" stroke="var(--color-teal)" strokeDasharray="4 2" strokeWidth="1.6" />

        {points.map((p, i) => {
          const x = xOf(i);
          const yt = yTherm(p.thermal);
          const ym = yMs(p.inferMs);
          const isCur = p.stride === activeStride;
          return (
            <g key={p.stride}>
              {isCur && <line x1={x} y1={padT} x2={x} y2={padT + innerH} stroke="var(--color-ink)" strokeOpacity="0.25" strokeWidth="1" />}
              <circle cx={x} cy={yt} r={isCur ? 4.5 : 3} fill="var(--color-review)" />
              <circle cx={x} cy={ym} r={isCur ? 4 : 2.5} fill="var(--color-teal)" />
              <text x={x} y={h - 8} textAnchor="middle" className={`stat text-[10px] ${isCur ? "fill-ink font-semibold" : "fill-sage"}`}>
                {p.label}
              </text>
            </g>
          );
        })}

        <text x={4} y={padT + 8} className="stat fill-review text-[9px]">
          1.0
        </text>
        <text x={4} y={padT + innerH} className="stat fill-review text-[9px]">
          0.0
        </text>
        <text x={w - 4} y={padT + 8} textAnchor="end" className="stat fill-teal text-[9px]">
          {maxMs}ms
        </text>
        <text x={w - 4} y={padT + innerH} textAnchor="end" className="stat fill-teal text-[9px]">
          0ms
        </text>
      </svg>
      <div className="mt-1 flex flex-wrap gap-4 text-xs text-sage">
        <span className="stat text-review">― Thermal index</span>
        <span className="stat text-teal">-- Latency (ms)</span>
      </div>
    </div>
  );
}

export function TakeoffBreakdownChart({
  planes,
  sheet,
}: {
  planes: LivePlane[];
  sheet: Takeoff;
}) {
  const locked = planes.filter((p) => p.locked && !p.ambiguous && p.areaSqFt > 0);
  const totalNominal = Math.max(1, locked.reduce((s, p) => s + p.areaSqFt, 0));
  const netSq = sheet.squares;
  const wasteSq = Math.max(0, sheet.orderSquares - sheet.squares);
  const denom = Math.max(0.01, sheet.orderSquares);

  return (
    <div className="border border-line p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">Area &amp; order composition</p>
        <p className="stat text-xs text-ink">{sheet.orderSquares.toFixed(2)} order sq</p>
      </div>
      <div className="mt-3 flex h-4 w-full overflow-hidden border border-line-strong bg-paper">
        <div
          style={{ width: `${(netSq / denom) * 100}%` }}
          className="bg-ink transition-[width] duration-200"
          title={`Net ${netSq.toFixed(2)} squares`}
        />
        <div
          style={{ width: `${(wasteSq / denom) * 100}%` }}
          className="bg-paper-deep transition-[width] duration-200"
          title={`Waste ${wasteSq.toFixed(2)} squares`}
        />
      </div>
      <div className="mt-2 flex justify-between text-xs text-sage">
        <span className="stat">Net {netSq.toFixed(2)} sq</span>
        <span className="stat">Waste +{wasteSq.toFixed(2)} sq ({Math.round(sheet.waste * 100)}%)</span>
      </div>

      {locked.length > 0 ? (
        <ul className="mt-3 space-y-1.5 border-t border-line pt-2">
          {locked.map((plane) => {
            const pct = Math.round((plane.areaSqFt / totalNominal) * 100);
            const scaledSqFt = Math.round(plane.areaSqFt * sheet.ratio * sheet.ratio);
            return (
              <li key={plane.id} className="text-xs">
                <div className="flex justify-between">
                  <span className="text-ink">{plane.name}</span>
                  <span className="stat text-sage">
                    {scaledSqFt} sq ft · {pct}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full bg-paper-deep">
                  <div className="h-full bg-teal" style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-sage">Record keyframes in Survey to lock roof planes.</p>
      )}
    </div>
  );
}

export function DispatchLedgerChart({
  jobs,
  sealedIds,
  outbox,
}: {
  jobs: Job[];
  sealedIds: string[];
  outbox: OutboxItem[];
}) {
  const totalPay = jobs.reduce((s, j) => s + j.pay, 0);
  const sealedPay = jobs.filter((j) => sealedIds.includes(j.id)).reduce((s, j) => s + j.pay, 0);
  const queuedCount = outbox.filter((o) => o.status === "queued").length;
  const syncedCount = outbox.filter((o) => o.status === "synced").length;
  const pct = totalPay > 0 ? Math.round((sealedPay / totalPay) * 100) : 0;

  return (
    <div className="border border-line p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="eyebrow">Vanguard parcel ledger</p>
        <p className="stat text-xs text-ink">
          {money(sealedPay)} / {money(totalPay)}
        </p>
      </div>
      <div className="mt-2 h-2.5 w-full border border-line-strong bg-paper">
        <div className="h-full bg-verified transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 border-t border-line pt-2 text-xs">
        <div>
          <p className="eyebrow">Sealed</p>
          <p className="stat mt-0.5 text-sm text-ink">
            {sealedIds.length}/{jobs.length}
          </p>
        </div>
        <div>
          <p className="eyebrow">Queued</p>
          <p className={`stat mt-0.5 text-sm ${queuedCount > 0 ? "text-review" : "text-sage"}`}>{queuedCount}</p>
        </div>
        <div>
          <p className="eyebrow">Synced</p>
          <p className="stat mt-0.5 text-sm text-verified">{syncedCount}</p>
        </div>
      </div>
    </div>
  );
}
