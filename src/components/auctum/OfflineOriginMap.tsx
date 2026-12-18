import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Flame, HardDriveDownload, Layers, LocateFixed, ShieldAlert, ShieldCheck, Trash2, WifiOff } from "lucide-react";
import { plotCentroid, type PlotRiskPoint, type RiskBand } from "@/auctum/atlasRisk";
import { useDemoTour } from "@/auctum/demoTour";
import type { HeatmapHotspot } from "@/auctum/heatmapData";
import {
  clearOfflineTileCache,
  drawOfflineVectorTile,
  getTileCacheStats,
  precacheOriginVectorTiles,
  readCachedVectorTile,
  tileKey,
  writeCachedVectorTile,
  type TileCacheStats,
} from "@/auctum/offlineVectorTiles";
import type { SealedPlot } from "@/auctum/plotWalk";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-xs disabled:opacity-40";
const btnActive =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-xs text-paper disabled:opacity-40";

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

/** 256-entry thermal LUT (emerald -> gold/amber -> crimson oxblood) for deforestation hotspot gradients. */
function buildHeatmapPalette(): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, "rgba(39, 105, 59, 0)");
  grad.addColorStop(0.25, "rgba(39, 105, 59, 0.45)");
  grad.addColorStop(0.55, "rgba(181, 122, 24, 0.72)");
  grad.addColorStop(0.8, "rgba(180, 62, 34, 0.88)");
  grad.addColorStop(1.0, "rgba(140, 47, 34, 0.96)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

class OfflineVectorGridLayer extends L.GridLayer {
  mode: "vector" | "hybrid";
  online: boolean;

  constructor(mode: "vector" | "hybrid", online: boolean) {
    super({ tileSize: 256, maxZoom: 17, minZoom: 5, attribution: "AUCTUM Offline Vector Tiles" });
    this.mode = mode;
    this.online = online;
  }

  setMode(mode: "vector" | "hybrid", online: boolean) {
    this.mode = mode;
    this.online = online;
    this.redraw();
  }

  override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    const key = tileKey(coords.z, coords.x, coords.y);

    void (async () => {
      try {
        if (this.mode === "hybrid" && this.online) {
          try {
            const sub = ["a", "b", "c"][Math.abs(coords.x + coords.y) % 3];
            const url = `https://${sub}.tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
            const res = await fetch(url, { mode: "cors" });
            if (res.ok) {
              const blob = await res.blob();
              const bmp = await createImageBitmap(blob);
              ctx?.drawImage(bmp, 0, 0, 256, 256);
              bmp.close();
              done(undefined, canvas);
              return;
            }
          } catch {
            // Fall through smoothly to offline vector cache on any network failure
          }
        }

        const cached = await readCachedVectorTile(key);
        if (cached) {
          const bmp = await createImageBitmap(cached);
          ctx?.drawImage(bmp, 0, 0, 256, 256);
          bmp.close();
          done(undefined, canvas);
          return;
        }

        drawOfflineVectorTile(canvas, coords, 256);
        canvas.toBlob((blob) => {
          if (blob) void writeCachedVectorTile(key, blob);
        }, "image/png");
        done(undefined, canvas);
      } catch (err) {
        drawOfflineVectorTile(canvas, coords, 256);
        done(err instanceof Error ? err : undefined, canvas);
      }
    })();

    return canvas;
  }
}

class DeforestationHeatmapLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private hotspots: HeatmapHotspot[] = [];
  private palette: Uint8ClampedArray | null = null;
  private visible = true;

  constructor(hotspots: HeatmapHotspot[], visible = true) {
    super();
    this.hotspots = hotspots;
    this.visible = visible;
  }

  setData(hotspots: HeatmapHotspot[], visible: boolean) {
    this.hotspots = hotspots;
    this.visible = visible;
    this.redraw();
  }

  override onAdd(map: L.Map): this {
    if (!this.palette) this.palette = buildHeatmapPalette();
    this.canvas = L.DomUtil.create("canvas", "leaflet-heatmap-layer leaflet-zoom-hide") as HTMLCanvasElement;
    this.canvas.style.position = "absolute";
    this.canvas.style.pointerEvents = "none";
    this.canvas.style.zIndex = "350";
    map.getPanes().overlayPane.appendChild(this.canvas);
    map.on("moveend zoomend resize", this.redraw, this);
    this.redraw();
    return this;
  }

  override onRemove(map: L.Map): this {
    map.off("moveend zoomend resize", this.redraw, this);
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    this.canvas = null;
    return this;
  }

  private redraw = () => {
    const map = this._map;
    const canvas = this.canvas;
    if (!map || !canvas) return;

    const size = map.getSize();
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);
    canvas.width = size.x;
    canvas.height = size.y;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size.x, size.y);
    if (!this.visible || this.hotspots.length === 0 || size.x === 0 || size.y === 0) return;

    const zoom = map.getZoom();
    // Scale hotspot pixel radius smoothly with zoom (clamped so it reads cleanly at regional & plot scale)
    const zoomScale = Math.max(22, Math.min(76, 18 * Math.pow(1.22, zoom - 8)));

    const shadow = document.createElement("canvas");
    shadow.width = size.x;
    shadow.height = size.y;
    const sctx = shadow.getContext("2d");
    if (!sctx) return;

    for (const h of this.hotspots) {
      const pt = map.latLngToContainerPoint([h.lat, h.lon]);
      const r = h.kind === "baseline" ? zoomScale * 0.72 : zoomScale * (0.95 + h.intensity * 0.45);
      if (pt.x < -r || pt.x > size.x + r || pt.y < -r || pt.y > size.y + r) continue;

      const grad = sctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
      const alpha = Math.max(0.08, Math.min(0.95, h.intensity));
      grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      sctx.fillStyle = grad;
      sctx.beginPath();
      sctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      sctx.fill();
    }

    const img = sctx.getImageData(0, 0, size.x, size.y);
    const data = img.data;
    const pal = this.palette!;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha === 0) continue;
      const offset = alpha * 4;
      data[i] = pal[offset];
      data[i + 1] = pal[offset + 1];
      data[i + 2] = pal[offset + 2];
      data[i + 3] = pal[offset + 3];
    }
    ctx.putImageData(img, 0, 0);
  };
}

export function OfflineOriginMap({
  plots,
  riskPoints,
  hotspots,
  online,
}: {
  plots: SealedPlot[];
  riskPoints: PlotRiskPoint[];
  hotspots: HeatmapHotspot[];
  online: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<OfflineVectorGridLayer | null>(null);
  const heatmapRef = useRef<DeforestationHeatmapLayer | null>(null);
  const polygonGroupRef = useRef<L.LayerGroup | null>(null);

  const [tileMode, setTileMode] = useState<"vector" | "hybrid">("vector");
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showPolygons, setShowPolygons] = useState(true);
  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<TileCacheStats>({
    tileCount: 0,
    totalBytes: 0,
    lastCachedAt: null,
    regions: [],
  });
  const [cachingProgress, setCachingProgress] = useState<string | null>(null);

  const riskByPlotId = useMemo(
    () => new Map(riskPoints.map((r) => [r.plotId, r])),
    [riskPoints],
  );

  const selectedRisk = selectedPlotId ? riskByPlotId.get(selectedPlotId) ?? null : null;
  const selectedAlerts = useMemo(
    () => (selectedPlotId ? hotspots.filter((h) => h.plotId === selectedPlotId && h.kind !== "baseline") : []),
    [hotspots, selectedPlotId],
  );

  // Hydrate tile cache stats on mount
  useEffect(() => {
    void getTileCacheStats().then(setCacheStats);
  }, []);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [12.6667, 108.0372],
      zoom: 9,
      zoomControl: true,
      attributionControl: false,
    });

    const vectorLayer = new OfflineVectorGridLayer("vector", online);
    vectorLayer.addTo(map);

    const heatmap = new DeforestationHeatmapLayer([], true);
    heatmap.addTo(map);

    const polygonGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerRef.current = vectorLayer;
    heatmapRef.current = heatmap;
    polygonGroupRef.current = polygonGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      heatmapRef.current = null;
      polygonGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep tile mode synced
  useEffect(() => {
    tileLayerRef.current?.setMode(tileMode, online);
  }, [tileMode, online]);

  // Keep heatmap data synced
  useEffect(() => {
    heatmapRef.current?.setData(hotspots, showHeatmap);
  }, [hotspots, showHeatmap]);

  // Keep polygons & point markers synced and fit bounds on dataset updates
  useEffect(() => {
    const map = mapRef.current;
    const group = polygonGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!showPolygons) return;

    const bounds = L.latLngBounds([]);

    for (const p of plots) {
      const risk = riskByPlotId.get(p.plotId);
      const band: RiskBand = risk?.band ?? "Low";
      const color = BAND_HEX[band];

      if (p.plot.geometry.kind === "polygon") {
        const latlngs = p.plot.geometry.ring.map((pt) => [pt.lat, pt.lon] as [number, number]);
        for (const ll of latlngs) bounds.extend(ll);
        const poly = L.polygon(latlngs, {
          color,
          weight: p.plotId === selectedPlotId ? 3 : 2,
          fillColor: color,
          fillOpacity: p.plotId === selectedPlotId ? 0.38 : 0.22,
        });
        poly.on("click", () => setSelectedPlotId(p.plotId));
        poly.addTo(group);
      } else {
        const pt = p.plot.geometry.at;
        bounds.extend([pt.lat, pt.lon]);
        const isActive = p.plotId === selectedPlotId || !p.demo;
        const iconHtml = `<div class="${isActive ? "active-plot-pin-pulse" : ""}" style="width:14px;height:14px;border-radius:50%;background:${color};border:2px solid #ffffff;box-shadow:0 0 8px rgba(0,0,0,0.35);"></div>`;
        const icon = L.divIcon({
          className: "leaflet-plot-pin",
          html: iconHtml,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        const marker = L.marker([pt.lat, pt.lon], { icon });
        marker.on("click", () => setSelectedPlotId(p.plotId));
        marker.addTo(group);
      }

      const c = plotCentroid(p);
      if (c) {
        const isSelected = p.plotId === selectedPlotId;
        const centroidIconHtml = `<div class="${isSelected ? "active-plot-pin-pulse" : ""}" style="width:12px;height:12px;border-radius:50%;background:${color};border:2px solid #ffffff;box-shadow:0 0 6px rgba(0,0,0,0.3);"></div>`;
        const centroidIcon = L.divIcon({
          className: "leaflet-centroid-pin",
          html: centroidIconHtml,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        });
        const centroidMarker = L.marker([c.lat, c.lon], { icon: centroidIcon });
        centroidMarker.on("click", () => setSelectedPlotId(p.plotId));
        centroidMarker.addTo(group);
      }
    }

    if (bounds.isValid() && !selectedPlotId) {
      map.fitBounds(bounds.pad(0.22), { maxZoom: 14 });
    }
  }, [plots, riskByPlotId, showPolygons, selectedPlotId]);

  const handleFitPlots = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = L.latLngBounds([]);
    for (const p of plots) {
      if (p.plot.geometry.kind === "polygon") {
        for (const pt of p.plot.geometry.ring) bounds.extend([pt.lat, pt.lon]);
      } else {
        bounds.extend([p.plot.geometry.at.lat, p.plot.geometry.at.lon]);
      }
    }
    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.25), { maxZoom: 14 });
    } else {
      map.setView([12.6667, 108.0372], 9);
    }
  };

  const handlePrecacheTiles = async () => {
    setCachingProgress("Caching 0%…");
    try {
      const stats = await precacheOriginVectorTiles(plots, (done, total) => {
        setCachingProgress(`Caching ${Math.round((done / Math.max(1, total)) * 100)}% (${done}/${total})…`);
      });
      setCacheStats(stats);
      setCachingProgress(null);
      tileLayerRef.current?.redraw();
      useDemoTour.getState().markTilesCached();
    } catch {
      setCachingProgress(null);
    }
  };

  const handleClearCache = async () => {
    await clearOfflineTileCache();
    setCacheStats(await getTileCacheStats());
    tileLayerRef.current?.redraw();
  };

  const alertHotspotCount = hotspots.filter((h) => h.kind !== "baseline").length;

  return (
    <section className="border border-line bg-paper p-4" aria-label="Geospatial origin map and deforestation heatmap">
      <div className="flex flex-col gap-3 border-b border-line pb-3 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="eyebrow">Geospatial Deforestation Alert Heatmap · Offline Vector Tiles</p>
          <p className="mt-0.5 text-xs text-sage">
            {alertHotspotCount} alert cluster signal{alertHotspotCount === 1 ? "" : "s"} plotted across{" "}
            {plots.length} farmer origin polygon{plots.length === 1 ? "" : "s"} ·{" "}
            <span className="stat">
              {cacheStats.tileCount} cached vector tiles ({Math.round(cacheStats.totalBytes / 1024)} KB)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className={tileMode === "vector" ? btnActive : btn}
            onClick={() => setTileMode("vector")}
          >
            <WifiOff className="size-3.5" aria-hidden />
            <span>Offline Vector</span>
          </button>
          <button
            type="button"
            className={tileMode === "hybrid" ? btnActive : btn}
            onClick={() => setTileMode("hybrid")}
          >
            <Layers className="size-3.5" aria-hidden />
            <span>OSM + Vector Fallback</span>
          </button>
          <button
            type="button"
            className={showHeatmap ? btnActive : btn}
            onClick={() => setShowHeatmap((v) => !v)}
          >
            <Flame className="size-3.5" aria-hidden />
            <span>Heatmap {showHeatmap ? "On" : "Off"}</span>
          </button>
          <button
            type="button"
            className={showPolygons ? btnActive : btn}
            onClick={() => setShowPolygons((v) => !v)}
          >
            <span>Polygons {showPolygons ? "On" : "Off"}</span>
          </button>
        </div>
      </div>

      {/* Offline Tile Cache Controls */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btn}
            disabled={Boolean(cachingProgress)}
            onClick={() => void handlePrecacheTiles()}
          >
            <HardDriveDownload className="size-3.5" aria-hidden />
            <span>{cachingProgress ?? "Cache Origin Tiles Offline"}</span>
          </button>
          <button type="button" className={btn} onClick={handleFitPlots}>
            <LocateFixed className="size-3.5" aria-hidden />
            <span>Fit Origin Plots</span>
          </button>
          {cacheStats.tileCount > 0 && (
            <button type="button" className={btn} onClick={() => void handleClearCache()}>
              <Trash2 className="size-3.5" aria-hidden />
              <span>Clear Tile Cache</span>
            </button>
          )}
        </div>

        {/* Thermal Heatmap Legend */}
        <div className="flex items-center gap-3 text-xs text-sage">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 bg-[#27693b]" aria-hidden /> Low &lt;25
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 bg-[#b57a18]" aria-hidden /> Elevated 25–54
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2.5 bg-[#8c2f22]" aria-hidden /> Alert Cluster ≥55
          </span>
        </div>
      </div>

      {/* Leaflet Viewport */}
      <div className="relative mt-3 h-96 w-full overflow-hidden border border-line bg-paper">
        <div ref={containerRef} className="h-full w-full" aria-label="Interactive offline coffee origin map" />
      </div>

      {/* Selected Origin Polygon Inspector */}
      {selectedRisk ? (
        <div className="mt-3 border border-line bg-elevated/60 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="stat font-medium text-ink">
              {selectedRisk.plotId} · {selectedRisk.region} · Farmer {selectedRisk.farmerRef}
            </p>
            <span className={`inline-flex items-center gap-1 stat font-medium ${BAND_TEXT[selectedRisk.band]}`}>
              {selectedRisk.band === "Low" ? <ShieldCheck className="size-3.5" aria-hidden /> : <ShieldAlert className="size-3.5" aria-hidden />}
              Risk {selectedRisk.riskScore}/100 ({selectedRisk.band})
            </span>
          </div>
          <p className="mt-1 text-sage">
            {selectedRisk.mode === "polygon" ? "Closed polygon" : "Point"} · {selectedRisk.areaHa.toFixed(2)} ha ·{" "}
            {selectedRisk.drivers.join(" · ")}
          </p>
          {selectedAlerts.length > 0 && (
            <p className="mt-1 font-medium text-oxblood">
              Cluster alerts: {selectedAlerts.map((a) => a.reason).join(" ")}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-xs text-sage">
          Tap any origin polygon or marker on the map to inspect its EUDR risk drivers and deforestation alert triggers.
        </p>
      )}
    </section>
  );
}
