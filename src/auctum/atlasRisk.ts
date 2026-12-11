/**
 * Deterministic regional EUDR deforestation risk scoring across sealed plots,
 * linked Origin Audits, and analyzed field audio memos.
 */
import type { AudioMemoRecord } from "./audioMemo";
import type { LatLon } from "./eudrPlot";
import type { SealedAudit } from "./originAudit";
import type { SealedPlot } from "./plotWalk";

export type RiskBand = "Low" | "Elevated" | "High";

export type PlotRiskPoint = {
  plotId: string;
  farmerRef: string;
  region: string;
  mode: "polygon" | "point";
  areaHa: number;
  demo: boolean;
  riskScore: number;
  band: RiskBand;
  drivers: string[];
};

export type RegionalRiskSummary = {
  region: string;
  plotCount: number;
  productionCount: number;
  totalHa: number;
  avgRisk: number;
  peakRisk: number;
  lowCount: number;
  elevatedCount: number;
  highCount: number;
  band: RiskBand;
};

export type AtlasRiskReport = {
  plotScores: PlotRiskPoint[];
  regions: RegionalRiskSummary[];
  totals: {
    plots: number;
    productionPlots: number;
    highRiskPlots: number;
    elevatedRiskPlots: number;
    overallAvgRisk: number;
    totalHa: number;
  };
};

export function plotCentroid(plot: SealedPlot): LatLon | null {
  const geom = plot.plot.geometry;
  if (geom.kind === "point") return geom.at;
  if (geom.ring.length === 0) return null;
  let lat = 0;
  let lon = 0;
  for (const pt of geom.ring) {
    lat += pt.lat;
    lon += pt.lon;
  }
  return { lat: lat / geom.ring.length, lon: lon / geom.ring.length };
}

export function classifyCoffeeRegion(pos: LatLon | null): string {
  if (!pos) return "Unlocated grid";
  const { lat, lon } = pos;
  if (lat >= 11.7 && lat <= 12.65 && lon >= 107.2 && lon <= 107.95) return "Dak Nong";
  if (lat >= 12.2 && lat <= 13.45 && lon >= 107.4 && lon <= 108.95) return "Dak Lak";
  if (lat >= 11.2 && lat < 12.2 && lon >= 107.3 && lon <= 108.9) return "Lam Dong";
  if (lat > 13.45 && lat <= 14.5 && lon >= 107.4 && lon <= 108.85) return "Gia Lai";
  if (lat > 14.5 && lat <= 15.45 && lon >= 107.3 && lon <= 108.6) return "Kon Tum";
  if (lat >= 20.6 && lat <= 22.0 && lon >= 103.2 && lon <= 104.95) return "Son La";
  return `Grid ${lat.toFixed(1)}°, ${lon.toFixed(1)}°`;
}

export function riskBand(score: number): RiskBand {
  if (score >= 55) return "High";
  if (score >= 25) return "Elevated";
  return "Low";
}

export function scorePlotEudrRisk(
  plot: SealedPlot,
  audits: SealedAudit[],
  memos: AudioMemoRecord[],
): PlotRiskPoint {
  const drivers: string[] = [];
  let score = plot.plot.geometry.kind === "point" ? 22 : 6;
  if (plot.plot.geometry.kind === "point") {
    drivers.push("Point-only geometry (+22)");
  } else {
    drivers.push("Closed polygon baseline (+6)");
  }

  for (const w of plot.warnings) {
    if (w === "LARGE_PLOT_POINT") {
      score += 42;
      drivers.push("≥4 ha requires polygon (+42)");
    } else if (w === "OVERLAP") {
      score += 32;
      drivers.push("Boundary overlap (+32)");
    } else if (w === "AREA_MISMATCH") {
      score += 14;
      drivers.push("Declared vs measured area gap (+14)");
    } else if (w === "FEW_POINT_FIXES") {
      score += 10;
      drivers.push("Low GPS point sample (+10)");
    } else {
      score += 8;
      drivers.push(`Warning ${w} (+8)`);
    }
  }

  const linkedAudits = audits.filter((a) => a.plotIds.includes(plot.plotId));
  for (const audit of linkedAudits) {
    const clearingFail = audit.findings.some((f) => f.ref.includes("no_clearing_after_2020"));
    const boundaryFail = audit.findings.some((f) => f.ref.includes("plot_matches"));
    const tenureFail = audit.findings.some((f) => f.ref.includes("land_right") || f.ref.includes("no_land_dispute"));
    if (clearingFail) {
      score += 48;
      drivers.push(`Audit ${audit.auditId}: post-2020 clearing sign (+48)`);
    }
    if (boundaryFail) {
      score += 20;
      drivers.push(`Audit ${audit.auditId}: boundary mismatch (+20)`);
    }
    if (tenureFail) {
      score += 12;
      drivers.push(`Audit ${audit.auditId}: tenure/dispute (+12)`);
    }
    if (audit.outcome === "Pass") {
      score = Math.max(4, score - 4);
      drivers.push(`Audit ${audit.auditId} passed (-4)`);
    }
  }

  const linkedMemos = memos.filter((m) => m.plotId === plot.plotId);
  const memoFlags = linkedMemos.flatMap((m) => m.complianceFlags);
  if (memoFlags.length > 0) {
    const penalty = Math.min(28, memoFlags.length * 14);
    score += penalty;
    drivers.push(`${memoFlags.length} audio memo compliance flag${memoFlags.length === 1 ? "" : "s"} (+${penalty})`);
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const centroid = plotCentroid(plot);
  const region = classifyCoffeeRegion(centroid);
  const areaHa = plot.measuredAreaHa ?? plot.plot.declaredAreaHa ?? 0;

  return {
    plotId: plot.plotId,
    farmerRef: plot.farmerRef,
    region,
    mode: plot.plot.geometry.kind,
    areaHa: Number(areaHa.toFixed(2)),
    demo: plot.demo,
    riskScore: clamped,
    band: riskBand(clamped),
    drivers,
  };
}

export function summarizeAtlasPlots(
  plots: SealedPlot[],
  audits: SealedAudit[] = [],
  memos: AudioMemoRecord[] = [],
): AtlasRiskReport {
  const plotScores = plots.map((p) => scorePlotEudrRisk(p, audits, memos));
  const byRegion = new Map<string, PlotRiskPoint[]>();

  for (const pt of plotScores) {
    const arr = byRegion.get(pt.region) ?? [];
    arr.push(pt);
    byRegion.set(pt.region, arr);
  }

  const regions: RegionalRiskSummary[] = [...byRegion.entries()]
    .map(([region, items]) => {
      const avgRisk = Math.round(items.reduce((sum, x) => sum + x.riskScore, 0) / items.length);
      const peakRisk = Math.max(...items.map((x) => x.riskScore));
      const totalHa = Number(items.reduce((sum, x) => sum + x.areaHa, 0).toFixed(2));
      return {
        region,
        plotCount: items.length,
        productionCount: items.filter((x) => !x.demo).length,
        totalHa,
        avgRisk,
        peakRisk,
        lowCount: items.filter((x) => x.band === "Low").length,
        elevatedCount: items.filter((x) => x.band === "Elevated").length,
        highCount: items.filter((x) => x.band === "High").length,
        band: riskBand(avgRisk),
      };
    })
    .sort((a, b) => b.peakRisk - a.peakRisk || a.region.localeCompare(b.region));

  const totalHa = Number(plotScores.reduce((sum, p) => sum + p.areaHa, 0).toFixed(2));
  const overallAvgRisk =
    plotScores.length > 0 ? Math.round(plotScores.reduce((sum, p) => sum + p.riskScore, 0) / plotScores.length) : 0;

  return {
    plotScores,
    regions,
    totals: {
      plots: plotScores.length,
      productionPlots: plotScores.filter((p) => !p.demo).length,
      highRiskPlots: plotScores.filter((p) => p.band === "High").length,
      elevatedRiskPlots: plotScores.filter((p) => p.band === "Elevated").length,
      overallAvgRisk,
      totalHa,
    },
  };
}
