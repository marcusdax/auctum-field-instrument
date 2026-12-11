/**
 * Pure geospatial deforestation alert cluster builder for the Atlas Desk heatmap.
 *
 * Converts sealed plot polygons/points, overlap detections, audit clearing
 * findings, and audio memo compliance flags into weighted thermal hotspots
 * for Leaflet heatmap rendering.
 */
import type { AudioMemoRecord } from "./audioMemo";
import { plotCentroid, scorePlotEudrRisk, type PlotRiskPoint } from "./atlasRisk";
import { findOverlaps, openRing } from "./eudrPlot";
import type { SealedAudit } from "./originAudit";
import type { SealedPlot } from "./plotWalk";

export type HeatmapHotspot = {
  lat: number;
  lon: number;
  intensity: number; // 0..1
  radiusM: number;
  plotId: string;
  region: string;
  kind: "clearing_alert" | "polygon_required" | "overlap_cluster" | "memo_flag" | "baseline";
  reason: string;
};

export type AtlasClusterSummary = {
  hotspots: HeatmapHotspot[];
  alertCount: number;
  hotspotRegions: string[];
  peakIntensity: number;
  riskPoints: PlotRiskPoint[];
};

export function buildDeforestationHeatmap(
  plots: SealedPlot[],
  audits: SealedAudit[] = [],
  memos: AudioMemoRecord[] = [],
): AtlasClusterSummary {
  const hotspots: HeatmapHotspot[] = [];
  const riskPoints: PlotRiskPoint[] = [];
  const realPlots = plots.filter((p) => !p.demo).map((p) => p.plot);
  const allPlotsForOverlap = plots.map((p) => p.plot);

  for (const plot of plots) {
    const risk = scorePlotEudrRisk(plot, audits, memos);
    riskPoints.push(risk);
    const centroid = plotCentroid(plot);
    if (!centroid) continue;

    const linkedAudits = audits.filter((a) => a.plotIds.includes(plot.plotId));
    const hasClearing = linkedAudits.some((a) =>
      a.findings.some((f) => f.ref.includes("no_clearing_after_2020")),
    );
    const linkedMemos = memos.filter((m) => m.plotId === plot.plotId);
    const memoFlags = linkedMemos.flatMap((m) => m.complianceFlags);

    // Check overlaps against production plots (or all plots when inspecting demo sets)
    const overlapPool = plot.demo ? allPlotsForOverlap : realPlots;
    const overlaps = findOverlaps(plot.plot, overlapPool);

    if (hasClearing) {
      hotspots.push({
        lat: centroid.lat,
        lon: centroid.lon,
        intensity: 1.0,
        radiusM: 4500,
        plotId: plot.plotId,
        region: risk.region,
        kind: "clearing_alert",
        reason: "Post-31 Dec 2020 forest clearing finding flagged in Origin Audit.",
      });
      // Distribute subtle perimeter heat nodes on polygon vertices for clearing clusters
      if (plot.plot.geometry.kind === "polygon") {
        const ring = openRing(plot.plot.geometry.ring);
        for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 4))) {
          hotspots.push({
            lat: ring[i].lat,
            lon: ring[i].lon,
            intensity: 0.85,
            radiusM: 2800,
            plotId: plot.plotId,
            region: risk.region,
            kind: "clearing_alert",
            reason: "Clearing alert boundary vertex.",
          });
        }
      }
    }

    if (overlaps.length > 0 || plot.warnings.includes("OVERLAPS_PLOT")) {
      hotspots.push({
        lat: centroid.lat,
        lon: centroid.lon,
        intensity: 0.78,
        radiusM: 3600,
        plotId: plot.plotId,
        region: risk.region,
        kind: "overlap_cluster",
        reason: `Boundary overlap detected with ${overlaps.length || 1} neighboring plot(s).`,
      });
    }

    if (plot.warnings.includes("LARGE_PLOT_POINT") || plot.warnings.includes("POLYGON_REQUIRED")) {
      hotspots.push({
        lat: centroid.lat,
        lon: centroid.lon,
        intensity: 0.72,
        radiusM: 3400,
        plotId: plot.plotId,
        region: risk.region,
        kind: "polygon_required",
        reason: "Plot ≥ 4 ha recorded without closed boundary polygon.",
      });
    }

    if (memoFlags.length > 0) {
      hotspots.push({
        lat: centroid.lat,
        lon: centroid.lon,
        intensity: Math.min(0.95, 0.52 + memoFlags.length * 0.18),
        radiusM: 3200,
        plotId: plot.plotId,
        region: risk.region,
        kind: "memo_flag",
        reason: memoFlags[0],
      });
    }

    // Subtle baseline origin intensity so mapped corridors register even when clean
    hotspots.push({
      lat: centroid.lat,
      lon: centroid.lon,
      intensity: Math.max(0.14, Math.min(0.45, risk.riskScore / 100)),
      radiusM: 2400,
      plotId: plot.plotId,
      region: risk.region,
      kind: "baseline",
      reason: `Origin baseline (${risk.band} · ${risk.riskScore}/100).`,
    });
  }

  const alertHotspots = hotspots.filter((h) => h.kind !== "baseline");
  const hotspotRegions = [...new Set(alertHotspots.map((h) => h.region))];
  const peakIntensity = hotspots.length > 0 ? Math.max(...hotspots.map((h) => h.intensity)) : 0;

  return {
    hotspots,
    alertCount: alertHotspots.length,
    hotspotRegions,
    peakIntensity: Number(peakIntensity.toFixed(2)),
    riskPoints,
  };
}
