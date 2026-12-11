import { useEffect, useRef, useState } from "react";
import { Crosshair, Flame, Layers, LocateFixed, Map as MapIcon, Plus, Ruler, Satellite, ZoomIn, ZoomOut } from "lucide-react";
import { STORM_SWATHS, type Fix, type Job } from "@/field/model";
import { drawOfflineHybridBase, drawOfflineThermalOverlay, type MapLayerMode } from "@/field/thermalMap";

type MapTool = "pick" | "measure" | "pin";

export function PlatMap({
  jobs,
  activeId,
  sealedIds,
  fix,
  onPick,
  onCreatePin,
  onRequestGnss,
}: {
  jobs: Job[];
  activeId: string;
  sealedIds: string[];
  fix: Fix;
  onPick: (id: string) => void;
  onCreatePin: (coords: { mapX: number; mapY: number; lat: number; lon: number }) => void;
  onRequestGnss: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pins = useRef<{ id: string; x: number; y: number }[]>([]);
  const dragStart = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [tool, setTool] = useState<MapTool>("pick");
  const [layerMode, setLayerMode] = useState<MapLayerMode>("vector");
  const [showSwath, setShowSwath] = useState(true);
  const [measurePts, setMeasurePts] = useState<{ mx: number; my: number }[]>([]);

  const activeJob = jobs.find((j) => j.id === activeId) ?? jobs[0]!;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w < 2 || h < 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const cs = getComputedStyle(document.documentElement);
      const PAPER = cs.getPropertyValue("--color-paper").trim() || "#f1f2ea";
      const DEEP = cs.getPropertyValue("--color-paper-deep").trim() || "#d5dac6";
      const INK = cs.getPropertyValue("--color-ink").trim() || "#17231d";
      const SAGE = cs.getPropertyValue("--color-sage").trim() || "#526055";
      const OXBLOOD = cs.getPropertyValue("--color-oxblood").trim() || "#8c2f22";
      const VERIFIED = cs.getPropertyValue("--color-verified").trim() || "#27693b";
      const REVIEW = cs.getPropertyValue("--color-review").trim() || "#7e5415";
      const TEAL = cs.getPropertyValue("--color-teal").trim() || "#1a6666";

      const isDarkScene = layerMode === "hybrid" || layerMode === "thermal";

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = isDarkScene ? "#151a17" : PAPER;
      ctx.fillRect(0, 0, w, h);

      const toScreen = (nx: number, ny: number) => ({
        x: (nx * w - w / 2) * zoom + w / 2 + pan.x,
        y: (ny * h - h / 2) * zoom + h / 2 + pan.y,
      });

      const screenToWorld = (sx: number, sy: number) => ({
        nx: ((sx - w / 2 - pan.x) / zoom + w / 2) / w,
        ny: ((sy - h / 2 - pan.y) / zoom + h / 2) / h,
      });

      if (layerMode === "hybrid" || layerMode === "thermal") {
        drawOfflineHybridBase(ctx, w, h, toScreen, zoom, jobs);
      }

      if (layerMode === "thermal") {
        drawOfflineThermalOverlay(ctx, w, h, screenToWorld, jobs);
      }

      ctx.save();
      ctx.translate(w / 2 + pan.x, h / 2 + pan.y);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);

      // Cadastral vector grid
      ctx.strokeStyle = isDarkScene ? "rgb(241 242 234 / 0.1)" : "rgb(23 35 29 / 0.08)";
      ctx.lineWidth = 1 / zoom;
      for (let x = -w; x <= w * 2; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, -h);
        ctx.lineTo(x, h * 2);
        ctx.stroke();
      }
      for (let y = -h; y <= h * 2; y += 28) {
        ctx.beginPath();
        ctx.moveTo(-w, y);
        ctx.lineTo(w * 2, y);
        ctx.stroke();
      }

      // Fieldwatch offline storm swath polygons
      if (showSwath) {
        for (const swath of STORM_SWATHS) {
          ctx.save();
          ctx.translate(swath.cx * w, swath.cy * h);
          ctx.rotate(swath.rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, swath.rx * w, swath.ry * h, 0, 0, Math.PI * 2);
          ctx.fillStyle =
            swath.severity === "severe"
              ? isDarkScene
                ? "rgb(246 142 16 / 0.09)"
                : "rgb(140 47 34 / 0.1)"
              : isDarkScene
                ? "rgb(252 218 72 / 0.07)"
                : "rgb(126 84 21 / 0.08)";
          ctx.fill();
          ctx.setLineDash([4 / zoom, 3 / zoom]);
          ctx.strokeStyle = isDarkScene ? "#fcf8a2" : swath.severity === "severe" ? OXBLOOD : REVIEW;
          ctx.lineWidth = 1.2 / zoom;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = isDarkScene ? "#fcf8a2" : swath.severity === "severe" ? OXBLOOD : REVIEW;
          ctx.font = `500 ${10 / zoom}px 'IBM Plex Mono', ui-monospace, monospace`;
          ctx.fillText(swath.label, -swath.rx * w * 0.55, -swath.ry * h - 4 / zoom);
          ctx.restore();
        }
      }

      // Road corridors (drawn solid in vector mode; crisp vector overlays in hybrid/thermal)
      if (layerMode === "vector") {
        ctx.fillStyle = DEEP;
        ctx.fillRect(0, h * 0.46, w, 18);
        ctx.fillRect(w * 0.22, 0, 16, h);
        ctx.fillRect(w * 0.76, 0, 12, h);
      }

      ctx.fillStyle = isDarkScene ? "rgb(241 242 234 / 0.85)" : SAGE;
      ctx.font = `500 ${10 / zoom}px 'IBM Plex Mono', ui-monospace, monospace`;
      ctx.fillText("AIRPORT FWY", 12, h * 0.46 - 6);
      ctx.save();
      ctx.translate(w * 0.22 - 6, h - 14);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText("EULESS BLVD", 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(w * 0.76 - 6, h * 0.42);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText("INDUSTRIAL", 0, 0);
      ctx.restore();

      // Vector cadastral parcel polygons
      const parcels = [
        { x: 0.08, y: 0.12, pw: 0.28, ph: 0.26 },
        { x: 0.4, y: 0.14, pw: 0.22, ph: 0.22 },
        { x: 0.66, y: 0.1, pw: 0.26, ph: 0.28 },
        { x: 0.08, y: 0.62, pw: 0.3, ph: 0.26 },
        { x: 0.48, y: 0.58, pw: 0.42, ph: 0.3 },
      ];
      ctx.strokeStyle = isDarkScene ? "rgb(241 242 234 / 0.38)" : "rgb(23 35 29 / 0.28)";
      ctx.lineWidth = 1 / zoom;
      for (const parcel of parcels) {
        ctx.strokeRect(parcel.x * w, parcel.y * h, parcel.pw * w, parcel.ph * h);
      }

      // Operator GNSS halo if active
      if (fix.mode === "gnss") {
        const ox = w * 0.48;
        const oy = h * 0.52;
        ctx.beginPath();
        ctx.arc(ox, oy, 22 / zoom, 0, Math.PI * 2);
        ctx.fillStyle = "rgb(26 102 102 / 0.18)";
        ctx.fill();
        ctx.strokeStyle = isDarkScene ? "#8be3e3" : TEAL;
        ctx.lineWidth = 1.2 / zoom;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ox, oy, 3.5 / zoom, 0, Math.PI * 2);
        ctx.fillStyle = isDarkScene ? "#8be3e3" : TEAL;
        ctx.fill();
      }

      // Job pins (transformed screen coordinates saved for hit-testing)
      const nextPins: { id: string; x: number; y: number }[] = [];
      for (const job of jobs) {
        const mx = job.map.x * w;
        const my = job.map.y * h;
        const sx = (mx - w / 2) * zoom + w / 2 + pan.x;
        const sy = (my - h / 2) * zoom + h / 2 + pan.y;
        nextPins.push({ id: job.id, x: sx, y: sy });

        const active = job.id === activeId;
        const sealed = sealedIds.includes(job.id);
        ctx.beginPath();
        ctx.arc(mx, my, (active ? 8 : 5.5) / zoom, 0, Math.PI * 2);
        ctx.fillStyle = sealed ? VERIFIED : active ? (isDarkScene ? "#f1f2ea" : INK) : PAPER;
        ctx.fill();
        ctx.lineWidth = 1.6 / zoom;
        ctx.strokeStyle = sealed ? VERIFIED : active ? INK : job.isCustom ? TEAL : OXBLOOD;
        ctx.stroke();
        ctx.fillStyle = isDarkScene ? "#f1f2ea" : INK;
        ctx.font = `600 ${11 / zoom}px 'IBM Plex Mono', ui-monospace, monospace`;
        ctx.fillText(job.code, mx + 11 / zoom, my + 4 / zoom);
      }

      // Distance & bearing caliper line
      if (measurePts.length > 0) {
        for (const p of measurePts) {
          ctx.beginPath();
          ctx.arc(p.mx * w, p.my * h, 4 / zoom, 0, Math.PI * 2);
          ctx.fillStyle = isDarkScene ? "#8be3e3" : TEAL;
          ctx.fill();
        }
        if (measurePts.length === 2) {
          const p0 = measurePts[0]!;
          const p1 = measurePts[1]!;
          ctx.beginPath();
          ctx.moveTo(p0.mx * w, p0.my * h);
          ctx.lineTo(p1.mx * w, p1.my * h);
          ctx.strokeStyle = isDarkScene ? "#8be3e3" : TEAL;
          ctx.lineWidth = 1.8 / zoom;
          ctx.stroke();
        }
      }

      ctx.restore();

      // Fixed HUD scale bar & coordinate datum
      ctx.strokeStyle = isDarkScene ? "rgb(241 242 234 / 0.4)" : "rgb(23 35 29 / 0.32)";
      ctx.lineWidth = 1;
      ctx.strokeRect(8, 8, w - 16, h - 16);

      const scalePx = 56;
      const scaleFt = Math.round((scalePx / zoom) * 12);
      ctx.strokeStyle = isDarkScene ? "#f1f2ea" : INK;
      ctx.beginPath();
      ctx.moveTo(w - scalePx - 18, h - 18);
      ctx.lineTo(w - 18, h - 18);
      ctx.moveTo(w - scalePx - 18, h - 22);
      ctx.lineTo(w - scalePx - 18, h - 14);
      ctx.moveTo(w - 18, h - 22);
      ctx.lineTo(w - 18, h - 14);
      ctx.stroke();
      ctx.fillStyle = isDarkScene ? "#f1f2ea" : INK;
      ctx.font = "500 10px 'IBM Plex Mono', ui-monospace, monospace";
      ctx.fillText(`${scaleFt} ft`, w - scalePx - 18, h - 25);

      ctx.fillStyle = isDarkScene ? "#f1f2ea" : SAGE;
      ctx.font = "500 11px 'IBM Plex Mono', ui-monospace, monospace";
      const modeTag =
        layerMode === "vector" ? "VECTOR" : layerMode === "hybrid" ? "HYBRID ORTHO" : "THERMAL IR";
      const line =
        fix.mode === "gnss"
          ? `${modeTag} · GNSS ${fix.lat?.toFixed(5)}, ${fix.lon?.toFixed(5)} · ±${Math.round(fix.accuracyM ?? 0)}m`
          : fix.mode === "manual"
            ? `${modeTag} · MANUAL PARCEL LOCK`
            : `OFFLINE ${modeTag} CACHE · WGS84`;
      ctx.fillText(line, 14, h - 15);

      pins.current = nextPins;
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [jobs, activeId, sealedIds, fix, zoom, pan, showSwath, measurePts, layerMode]);

  const toMapNorm = (clientX: number, clientY: number) => {
    const canvas = ref.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const mx = ((sx - w / 2 - pan.x) / zoom + w / 2) / w;
    const my = ((sy - h / 2 - pan.y) / zoom + h / 2) / h;
    return { sx, sy, mx, my, w, h };
  };

  const measurementSummary = (() => {
    if (measurePts.length !== 2) return null;
    const [a, b] = measurePts;
    if (!a || !b) return null;
    const dx = (b.mx - a.mx) * 3200; // approx sector span in ft
    const dy = (b.my - a.my) * 2100;
    const distFt = Math.hypot(dx, dy);
    const bearing = Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360);
    return `${Math.round(distFt)} ft · ${bearing}°`;
  })();

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Vector / Hybrid Satellite / Thermal Infrared Switcher */}
          <div className="inline-flex border border-line-strong bg-paper" role="group" aria-label="Offline map view layer">
            <button
              type="button"
              onClick={() => setLayerMode("vector")}
              className={`inline-flex min-h-9 items-center gap-1 px-2 text-xs whitespace-nowrap ${
                layerMode === "vector" ? "bg-ink text-paper" : "text-ink"
              }`}
            >
              <MapIcon className="size-3.5" aria-hidden />
              <span>Vector</span>
            </button>
            <button
              type="button"
              onClick={() => setLayerMode("hybrid")}
              className={`inline-flex min-h-9 items-center gap-1 border-x border-line-strong px-2 text-xs whitespace-nowrap ${
                layerMode === "hybrid" ? "bg-ink text-paper" : "text-ink"
              }`}
            >
              <Satellite className="size-3.5" aria-hidden />
              <span>Hybrid Sat</span>
            </button>
            <button
              type="button"
              onClick={() => setLayerMode("thermal")}
              className={`inline-flex min-h-9 items-center gap-1 px-2 text-xs whitespace-nowrap ${
                layerMode === "thermal" ? "bg-oxblood text-paper" : "text-ink"
              }`}
            >
              <Flame className="size-3.5" aria-hidden />
              <span>Thermal IR</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setTool("pick");
              setMeasurePts([]);
            }}
            className={`inline-flex min-h-9 items-center gap-1 border px-2 text-xs whitespace-nowrap ${tool === "pick" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
          >
            <Crosshair className="size-3.5" aria-hidden />
            <span>Select</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool("measure");
              setMeasurePts([]);
            }}
            className={`inline-flex min-h-9 items-center gap-1 border px-2 text-xs whitespace-nowrap ${tool === "measure" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
          >
            <Ruler className="size-3.5" aria-hidden />
            <span>Measure</span>
          </button>
          <button
            type="button"
            onClick={() => setTool("pin")}
            className={`inline-flex min-h-9 items-center gap-1 border px-2 text-xs whitespace-nowrap ${tool === "pin" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
          >
            <Plus className="size-3.5" aria-hidden />
            <span>New Pin</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSwath((v) => !v)}
            className={`inline-flex min-h-9 items-center gap-1 border px-2 text-xs whitespace-nowrap ${showSwath ? "border-oxblood text-oxblood bg-paper" : "border-line-strong text-sage bg-paper"}`}
          >
            <Layers className="size-3.5" aria-hidden />
            <span>Swath</span>
          </button>
          <button
            type="button"
            aria-label="Lock GNSS position"
            onClick={onRequestGnss}
            className="inline-flex min-h-9 min-w-9 items-center justify-center border border-line-strong bg-paper text-ink"
          >
            <LocateFixed className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.35).toFixed(2))))}
            className="inline-flex min-h-9 min-w-9 items-center justify-center border border-line-strong bg-paper text-ink"
          >
            <ZoomIn className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => {
              const next = Math.max(1, Number((zoom - 0.35).toFixed(2)));
              setZoom(next);
              if (next === 1) setPan({ x: 0, y: 0 });
            }}
            className="inline-flex min-h-9 min-w-9 items-center justify-center border border-line-strong bg-paper text-ink"
          >
            <ZoomOut className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      <canvas
        ref={ref}
        className={`h-64 w-full touch-none bg-paper sm:h-80 ${tool === "pick" ? "cursor-grab" : "cursor-crosshair"}`}
        role="img"
        aria-label="Offline WebGIS parcel map with vector, hybrid ortho, and thermal infrared layers."
        onPointerDown={(event) => {
          dragStart.current = {
            x: event.clientX,
            y: event.clientY,
            panX: pan.x,
            panY: pan.y,
            moved: false,
          };
        }}
        onPointerMove={(event) => {
          if (!dragStart.current || tool !== "pick") return;
          const dx = event.clientX - dragStart.current.x;
          const dy = event.clientY - dragStart.current.y;
          if (Math.hypot(dx, dy) > 6) {
            dragStart.current.moved = true;
            setPan({
              x: Math.max(-160, Math.min(160, dragStart.current.panX + dx)),
              y: Math.max(-120, Math.min(120, dragStart.current.panY + dy)),
            });
          }
        }}
        onPointerUp={(event) => {
          const wasMoved = dragStart.current?.moved;
          dragStart.current = null;
          if (wasMoved) return;

          const norm = toMapNorm(event.clientX, event.clientY);
          if (!norm) return;

          if (tool === "pick") {
            const hit = pins.current.find((pin) => Math.hypot(pin.x - norm.sx, pin.y - norm.sy) < 30);
            if (hit) onPick(hit.id);
          } else if (tool === "measure") {
            setMeasurePts((prev) => (prev.length >= 2 ? [{ mx: norm.mx, my: norm.my }] : [...prev, { mx: norm.mx, my: norm.my }]));
          } else if (tool === "pin") {
            const lat = Number((32.837 - (norm.my - 0.5) * 0.03).toFixed(5));
            const lon = Number((-97.094 + (norm.mx - 0.5) * 0.04).toFixed(5));
            onCreatePin({ mapX: norm.mx, mapY: norm.my, lat, lon });
            setTool("pick");
          }
        }}
      />

      {layerMode === "thermal" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper-warm px-3 py-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="eyebrow text-oxblood">Offline Thermal IR · Ironbow ΔT</span>
            <span className="stat text-sage">62°F</span>
            <div
              className="h-2.5 w-28 border border-line-strong"
              style={{
                background:
                  "linear-gradient(90deg, #0a0624 0%, #360e6c 20%, #841a72 40%, #ca3e36 60%, #f68e10 80%, #fffdc6 100%)",
              }}
              aria-label="Ironbow thermal infrared ramp"
            />
            <span className="stat text-ink">148°F</span>
          </div>
          <span className="text-sage">
            {activeJob.pitchRise < 2
              ? `${activeJob.code}: Low-slope cooling pocket highlights entrained TPO moisture.`
              : `${activeJob.code}: Sunlit slope & lifted-seam heat signatures plotted offline.`}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-sage">
        <span>
          {tool === "measure"
            ? measurementSummary
              ? `Span: ${measurementSummary} · tap to restart`
              : "Tap two points on the parcel grid to measure span and bearing."
            : tool === "pin"
              ? "Tap any parcel on the grid to drop a new offline field intake pin."
              : layerMode === "hybrid"
                ? "Offline hybrid aerial ortho + road vector layer cached on device."
                : layerMode === "thermal"
                  ? "Thermal IR overlay rendered deterministically over cached parcel coordinates."
                  : "Tap a pin to inspect or drag to pan. Vector pack cached on device."}
        </span>
        <span className="stat">{zoom.toFixed(1)}×</span>
      </div>
    </div>
  );
}

export function parcelLabel(job: Job): string {
  return `${job.address}, ${job.place}`;
}
