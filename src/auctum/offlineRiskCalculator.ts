/**
 * Client-side Offline EUDR Risk Scoring Calculator & Calibration Radar Telemetry Model.
 *
 * Runs 100% locally with zero network dependency to evaluate:
 *  1. Soil Erosion Risk Index (0-100, RUSLE-derived t/ha/yr estimate)
 *  2. Deforestation Threat Index (0-100, EU 2023/1115 cutoff & encroachment checks)
 *  3. Composite EUDR Threat Score & actionable field mitigations
 *  4. 8-axis Calibration Radar telemetry vector combining GPS, boundary topology,
 *     consent, cryptographic seals, EUDR/soil indices, offline tiles, and sync state.
 */
import type { AudioMemoRecord } from "./audioMemo";
import { classifyCoffeeRegion, plotCentroid } from "./atlasRisk";
import type { SealedAudit } from "./originAudit";
import type { TileCacheStats } from "./offlineVectorTiles";
import type { PlotDraft, SealedPlot } from "./plotWalk";

export type ThreatBand = "Low" | "Elevated" | "High";

export type SoilType = "volcanic_basalt" | "red_ferralsol" | "sandy_loam" | "clay_slate";
export type ConservationPractice = "contour_terrace_mulch" | "cover_crop" | "bare_interrow";
export type GeometryComplianceKind = "closed_polygon" | "point_under_4ha" | "point_over_4ha";
export type TenureStatus = "red_book_verified" | "customary_attestation" | "disputed_or_missing";

export type OfflineRiskInput = {
  label: string;
  plotId?: string;
  region: string;
  // Soil & terrain parameters
  slopePct: number; // 0..45
  annualRainfallMm: number; // 600..4000
  canopyCoverPct: number; // 0..95
  soilType: SoilType;
  conservationPractice: ConservationPractice;
  // Deforestation & EUDR cutoff parameters
  forestEdgeDistanceM: number; // 0..5000
  post2020TreeLossPct: number; // 0..35
  geometryKind: GeometryComplianceKind;
  areaHa: number; // 0.1..50
  tenureStatus: TenureStatus;
  boundaryOverlap: boolean;
  burnScarOrClearingFlag: boolean;
};

export type OfflineRiskAssessment = {
  calculatedAt: string;
  label: string;
  plotId?: string;
  region: string;
  soilErosionIndex: number; // 0..100
  soilErosionBand: ThreatBand;
  estimatedSoilLossTPerHaYr: number;
  soilDrivers: string[];
  deforestationThreatIndex: number; // 0..100
  deforestationBand: ThreatBand;
  eudrCutOffStatus: "Compliant" | "Review Required" | "Stop-Buy Hold";
  deforestationDrivers: string[];
  compositeThreatIndex: number; // 0..100
  compositeBand: ThreatBand;
  mitigations: string[];
};

export type SavedRiskAssessmentRecord = OfflineRiskAssessment & {
  id: string;
};

export type CalibrationAxis = {
  id: "gnss" | "topo" | "consent" | "seal" | "eudr" | "soil" | "tiles" | "sync";
  label: string;
  title: string;
  value: number; // 0..1
  threshold: number; // 0..1
  detail: string;
};

export const OFFLINE_RISK_PRESETS: Array<{ id: string; name: string; input: OfflineRiskInput }> = [
  {
    id: "dak-lak-basalt",
    name: "Dak Lak · Shade-Grown Basalt Plateau",
    input: {
      label: "Dak Lak Shade Baseline",
      region: "Dak Lak",
      slopePct: 6,
      annualRainfallMm: 1850,
      canopyCoverPct: 68,
      soilType: "volcanic_basalt",
      conservationPractice: "contour_terrace_mulch",
      forestEdgeDistanceM: 1850,
      post2020TreeLossPct: 0,
      geometryKind: "closed_polygon",
      areaHa: 1.4,
      tenureStatus: "red_book_verified",
      boundaryOverlap: false,
      burnScarOrClearingFlag: false,
    },
  },
  {
    id: "lam-dong-frontier",
    name: "Lam Dong · Steep Forest Buffer",
    input: {
      label: "Lam Dong East Ridge",
      region: "Lam Dong",
      slopePct: 28,
      annualRainfallMm: 2450,
      canopyCoverPct: 24,
      soilType: "red_ferralsol",
      conservationPractice: "bare_interrow",
      forestEdgeDistanceM: 120,
      post2020TreeLossPct: 8.5,
      geometryKind: "closed_polygon",
      areaHa: 2.1,
      tenureStatus: "disputed_or_missing",
      boundaryOverlap: true,
      burnScarOrClearingFlag: true,
    },
  },
  {
    id: "gia-lai-slope",
    name: "Gia Lai · Exposed Mid-Slope Terrace",
    input: {
      label: "Gia Lai Mid-Slope",
      region: "Gia Lai",
      slopePct: 17,
      annualRainfallMm: 2150,
      canopyCoverPct: 38,
      soilType: "sandy_loam",
      conservationPractice: "cover_crop",
      forestEdgeDistanceM: 640,
      post2020TreeLossPct: 1.2,
      geometryKind: "point_over_4ha",
      areaHa: 4.6,
      tenureStatus: "customary_attestation",
      boundaryOverlap: false,
      burnScarOrClearingFlag: false,
    },
  },
];

const SOIL_K_FACTOR: Record<SoilType, { k: number; label: string }> = {
  volcanic_basalt: { k: 0.19, label: "Volcanic basalt (stable aggregates)" },
  red_ferralsol: { k: 0.27, label: "Red ferralsol (moderate erodibility)" },
  clay_slate: { k: 0.31, label: "Clay-slate slope (runoff prone)" },
  sandy_loam: { k: 0.39, label: "Sandy loam (high detachment risk)" },
};

const PRACTICE_P_FACTOR: Record<ConservationPractice, { p: number; label: string }> = {
  contour_terrace_mulch: { p: 0.42, label: "Contour terrace + coffee husk mulch" },
  cover_crop: { p: 0.68, label: "Leguminous cover crop" },
  bare_interrow: { p: 1.0, label: "Bare tilled inter-row" },
};

export function threatBand(score: number): ThreatBand {
  if (score >= 55) return "High";
  if (score >= 25) return "Elevated";
  return "Low";
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure client-side soil erosion & deforestation threat calculator.
 * Uses a RUSLE-calibrated slope/rainfall/canopy/practice formula for soil loss
 * alongside EU 2023/1115 cutoff & frontier proximity rules for deforestation risk.
 */
export function evaluateOfflineEudrRisk(
  raw: OfflineRiskInput,
  calculatedAt = new Date().toISOString(),
): OfflineRiskAssessment {
  const slopePct = clamp(raw.slopePct, 0, 60);
  const rainfallMm = clamp(raw.annualRainfallMm, 400, 4500);
  const canopyPct = clamp(raw.canopyCoverPct, 0, 98);
  const forestDistM = clamp(raw.forestEdgeDistanceM, 0, 10000);
  const treeLossPct = clamp(raw.post2020TreeLossPct, 0, 100);
  const areaHa = clamp(raw.areaHa, 0.05, 500);

  // 1. Soil Erosion Index (RUSLE-inspired physical estimator)
  const rFactor = Math.pow(rainfallMm / 1000, 1.35) * 145; // rainfall erosivity proxy
  const kInfo = SOIL_K_FACTOR[raw.soilType];
  const slopeRad = Math.atan(slopePct / 100);
  const lsFactor = 0.25 + 11.8 * Math.pow(Math.sin(slopeRad), 1.28);
  const cFactor = Math.max(0.05, 0.56 * (1 - canopyPct / 112));
  const pInfo = PRACTICE_P_FACTOR[raw.conservationPractice];

  const estimatedSoilLossTPerHaYr = Number((rFactor * kInfo.k * lsFactor * cFactor * pInfo.p * 0.14).toFixed(1));
  // Normalize soil loss (0..38 t/ha/yr) onto 0..100 index
  const soilErosionIndex = Math.round(clamp((estimatedSoilLossTPerHaYr / 32) * 100, 3, 100));

  const soilDrivers: string[] = [];
  if (slopePct >= 18) soilDrivers.push(`Steep slope ${slopePct.toFixed(0)}% accelerates sheet & rill runoff`);
  else if (slopePct >= 10) soilDrivers.push(`Moderate slope ${slopePct.toFixed(0)}% requires contour retention`);
  else soilDrivers.push(`Gentle terrain ${slopePct.toFixed(0)}% limits overland flow`);

  if (canopyPct < 35) soilDrivers.push(`Sparse shade canopy (${canopyPct.toFixed(0)}%) increases raindrop splash`);
  if (rainfallMm >= 2200) soilDrivers.push(`High seasonal rainfall (${Math.round(rainfallMm)} mm/yr)`);
  if (raw.conservationPractice === "bare_interrow") {
    soilDrivers.push("Exposed inter-row soil without mulch or cover crops");
  } else {
    soilDrivers.push(pInfo.label);
  }
  soilDrivers.push(kInfo.label);

  // 2. Deforestation Threat Index (EU 2023/1115 compliance model)
  let deforScore = 4;
  const deforDrivers: string[] = [];

  if (treeLossPct > 0) {
    const lossPts = Math.min(58, Math.round(24 + treeLossPct * 4.2));
    deforScore += lossPts;
    deforDrivers.push(`Post-Dec 2020 canopy loss ${treeLossPct.toFixed(1)}% (+${lossPts})`);
  } else {
    deforDrivers.push("Zero post-2020 tree cover loss recorded");
  }

  if (raw.burnScarOrClearingFlag) {
    deforScore += 28;
    deforDrivers.push("Field burn-scar / fresh clearing evidence flagged (+28)");
  }

  if (forestDistM < 200) {
    deforScore += 24;
    deforDrivers.push(`Adjacent to natural forest buffer (${Math.round(forestDistM)} m) (+24)`);
  } else if (forestDistM < 750) {
    deforScore += 12;
    deforDrivers.push(`Near forest frontier (${Math.round(forestDistM)} m) (+12)`);
  }

  if (raw.geometryKind === "point_over_4ha" || (raw.geometryKind === "point_under_4ha" && areaHa >= 4)) {
    deforScore += 32;
    deforDrivers.push(`Plot ${areaHa.toFixed(1)} ha ≥ 4 ha EUDR limit without polygon (+32)`);
  } else if (raw.geometryKind === "point_under_4ha") {
    deforScore += 10;
    deforDrivers.push("Single GPS point (<4 ha): polygon walk recommended (+10)");
  }

  if (raw.boundaryOverlap) {
    deforScore += 24;
    deforDrivers.push("Polygon boundary overlaps neighboring parcel (+24)");
  }

  if (raw.tenureStatus === "disputed_or_missing") {
    deforScore += 16;
    deforDrivers.push("Land-use rights disputed or undocumented (+16)");
  } else if (raw.tenureStatus === "customary_attestation") {
    deforScore += 6;
    deforDrivers.push("Customary land attestation (+6)");
  }

  const deforestationThreatIndex = Math.round(clamp(deforScore, 0, 100));
  const deforestationBand = threatBand(deforestationThreatIndex);
  const soilErosionBand = threatBand(soilErosionIndex);

  // Critical EUDR cutoff override: any post-2020 loss >= 2% or burn scar + high score triggers Stop-Buy Hold
  let eudrCutOffStatus: OfflineRiskAssessment["eudrCutOffStatus"] = "Compliant";
  if (
    deforestationThreatIndex >= 55 ||
    treeLossPct >= 2 ||
    (raw.burnScarOrClearingFlag && forestDistM < 500) ||
    (raw.geometryKind === "point_over_4ha")
  ) {
    eudrCutOffStatus = "Stop-Buy Hold";
  } else if (deforestationThreatIndex >= 25 || raw.boundaryOverlap || raw.tenureStatus === "disputed_or_missing") {
    eudrCutOffStatus = "Review Required";
  }

  const weightedComposite = Math.round(deforestationThreatIndex * 0.65 + soilErosionIndex * 0.35);
  const compositeThreatIndex =
    eudrCutOffStatus === "Stop-Buy Hold" ? Math.max(58, weightedComposite) : weightedComposite;
  const compositeBand = threatBand(compositeThreatIndex);

  const mitigations: string[] = [];
  if (raw.geometryKind === "point_over_4ha" || (raw.geometryKind === "point_under_4ha" && areaHa >= 4)) {
    mitigations.push("Walk full closed boundary polygon in Plots tab before sealing EUDR statement.");
  }
  if (treeLossPct > 0 || raw.burnScarOrClearingFlag) {
    mitigations.push("Place lot on hold and capture geo-tagged evidence audit verifying pre-31 Dec 2020 baseline.");
  }
  if (raw.boundaryOverlap) {
    mitigations.push("Re-walk shared boundary fence with neighboring farmer to resolve overlap.");
  }
  if (slopePct >= 15 && raw.conservationPractice === "bare_interrow") {
    mitigations.push("Install contour bunds and coffee-husk mulch strips to cut topsoil runoff by ~50%.");
  }
  if (canopyPct < 35) {
    mitigations.push("Interplant leguminous shade trees (e.g. Cassia siamea / Leucaena) to reach ≥40% cover.");
  }
  if (raw.tenureStatus === "disputed_or_missing") {
    mitigations.push("Attach verified commune land certificate or signed co-op tenure declaration.");
  }
  if (mitigations.length === 0) {
    mitigations.push("Plot meets offline EUDR & soil stability baselines. Ready to seal and include in GeoJSON batch.");
  }

  return {
    calculatedAt,
    label: raw.label.trim() || "Field Assessment",
    ...(raw.plotId ? { plotId: raw.plotId } : {}),
    region: raw.region,
    soilErosionIndex,
    soilErosionBand,
    estimatedSoilLossTPerHaYr,
    soilDrivers,
    deforestationThreatIndex,
    deforestationBand,
    eudrCutOffStatus,
    deforestationDrivers: deforDrivers,
    compositeThreatIndex,
    compositeBand,
    mitigations,
  };
}

/** Derive pre-filled offline calculator inputs from a sealed Vault plot, linked audits, and memos. */
export function assessmentInputFromSealedPlot(
  plot: SealedPlot,
  audits: SealedAudit[] = [],
  memos: AudioMemoRecord[] = [],
): OfflineRiskInput {
  const centroid = plotCentroid(plot);
  const region = classifyCoffeeRegion(centroid);
  const areaHa = Number((plot.measuredAreaHa ?? plot.plot.declaredAreaHa ?? 1.2).toFixed(2));
  const linkedAudits = audits.filter((a) => a.plotIds.includes(plot.plotId));
  const linkedMemos = memos.filter((m) => m.plotId === plot.plotId);

  const hasClearingAudit = linkedAudits.some((a) =>
    a.findings.some((f) => f.ref.includes("no_clearing_after_2020")),
  );
  const hasTenureIssue = linkedAudits.some((a) =>
    a.findings.some((f) => f.ref.includes("land_right") || f.ref.includes("no_land_dispute")),
  );
  const memoFlags = linkedMemos.flatMap((m) => m.complianceFlags);
  const hasOverlap =
    plot.warnings.includes("OVERLAPS_PLOT") ||
    plot.warnings.includes("OVERLAP") ||
    memoFlags.some((f) => f.toLowerCase().includes("overlap"));
  const burnOrClearing =
    hasClearingAudit || memoFlags.some((f) => /deforestation|clearing|burn|charcoal/i.test(f));

  // Deterministic highland terrain approximation by corridor when field elevation isn't explicitly overridden
  const slopeByRegion: Record<string, number> = {
    "Lam Dong": 24,
    "Dak Nong": 16,
    "Gia Lai": 14,
    "Kon Tum": 21,
    "Son La": 27,
    "Dak Lak": 7,
  };
  const rainByRegion: Record<string, number> = {
    "Lam Dong": 2400,
    "Dak Nong": 2300,
    "Gia Lai": 2100,
    "Kon Tum": 2250,
    "Son La": 1650,
    "Dak Lak": 1850,
  };

  let geometryKind: GeometryComplianceKind = "closed_polygon";
  if (plot.plot.geometry.kind === "point") {
    geometryKind = areaHa >= 4 || plot.warnings.includes("LARGE_PLOT_POINT") ? "point_over_4ha" : "point_under_4ha";
  }

  return {
    label: `${plot.plotId} · Farmer ${plot.farmerRef}`,
    plotId: plot.plotId,
    region,
    slopePct: slopeByRegion[region] ?? 12,
    annualRainfallMm: rainByRegion[region] ?? 1950,
    canopyCoverPct: burnOrClearing ? 22 : 55,
    soilType: region === "Dak Lak" ? "volcanic_basalt" : region === "Lam Dong" ? "red_ferralsol" : "sandy_loam",
    conservationPractice: burnOrClearing ? "bare_interrow" : "cover_crop",
    forestEdgeDistanceM: burnOrClearing ? 140 : region === "Lam Dong" ? 580 : 1650,
    post2020TreeLossPct: hasClearingAudit ? 7.5 : burnOrClearing ? 3.5 : 0,
    geometryKind,
    areaHa,
    tenureStatus: hasTenureIssue ? "disputed_or_missing" : "red_book_verified",
    boundaryOverlap: hasOverlap,
    burnScarOrClearingFlag: burnOrClearing,
  };
}

const SAVED_ASSESSMENTS_KEY = "auctum-offline-risk-assessments-v1";

export function readSavedRiskAssessments(): SavedRiskAssessmentRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_ASSESSMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedRiskAssessmentRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineRiskAssessment(assessment: OfflineRiskAssessment): SavedRiskAssessmentRecord[] {
  const rec: SavedRiskAssessmentRecord = {
    ...assessment,
    id: `RISK-${Date.now().toString(36).toUpperCase()}`,
  };
  const next = [rec, ...readSavedRiskAssessments()].slice(0, 20);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SAVED_ASSESSMENTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota failures
    }
  }
  return next;
}

export function deleteSavedRiskAssessment(id: string): SavedRiskAssessmentRecord[] {
  const next = readSavedRiskAssessments().filter((x) => x.id !== id);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SAVED_ASSESSMENTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota failures
    }
  }
  return next;
}

/**
 * Compute 8 real-time calibration radar axes from active plot walk telemetry,
 * Vault seals, offline risk calculation, tile cache coverage, and Firestore sync queue.
 */
export function buildCalibrationRadarAxes(params: {
  draft: PlotDraft;
  sealed: SealedPlot[];
  assessment: OfflineRiskAssessment;
  tileStats: TileCacheStats;
  sync: {
    online: boolean;
    flushing: boolean;
    probing: boolean;
    latencyMs: number | null;
    queuedPlotIds: string[];
    syncedPlotIds: string[];
  };
}): CalibrationAxis[] {
  const { draft, sealed, assessment, tileStats, sync } = params;
  const prodSealed = sealed.filter((p) => !p.demo);
  const activePool = prodSealed.length > 0 ? prodSealed : sealed;

  // 1. GNSS accuracy score from live draft fixes or sealed plot GPS quality
  const fixAccuracies = draft.fixes.map((f) => f.accuracyM).filter((a) => Number.isFinite(a) && a > 0);
  const avgAcc =
    fixAccuracies.length > 0
      ? fixAccuracies.reduce((s, a) => s + a, 0) / fixAccuracies.length
      : activePool.length > 0
        ? 5.5
        : 12;
  const gnssVal = clamp(1 - Math.max(0, avgAcc - 3) / 18, 0.2, 0.98);

  // 2. Topology integrity (closed polygons & zero overlaps)
  const overlapWarnings = activePool.filter(
    (p) => p.warnings.includes("OVERLAP") || p.warnings.includes("OVERLAPS_PLOT") || p.warnings.includes("LARGE_PLOT_POINT"),
  ).length;
  const topoVal =
    activePool.length === 0
      ? draft.fixes.length >= 3
        ? 0.78
        : 0.36
      : clamp(1 - overlapWarnings / Math.max(1, activePool.length) * 0.65, 0.25, 0.98);

  // 3. Consent script attestation rate
  const consentedSealed = activePool.filter((p) => p.records.some((r) => r.kind === "CONSENT")).length;
  const consentVal =
    activePool.length > 0 ? clamp(consentedSealed / activePool.length, 0.2, 1) : draft.consent ? 0.96 : 0.22;

  // 4. Merkle & SHA-256 chain seal readiness
  const sealVal =
    activePool.length > 0
      ? clamp(activePool.filter((p) => p.merkleRoot.length === 64 && p.geometrySha256.length === 64).length / activePool.length, 0.2, 1)
      : 0.25;

  // 5. EUDR deforestation readiness (inverse of active deforestation threat index)
  const eudrVal = clamp(1 - assessment.deforestationThreatIndex / 100, 0.1, 0.98);

  // 6. Soil erosion resilience (inverse of soil erosion index)
  const soilVal = clamp(1 - assessment.soilErosionIndex / 100, 0.12, 0.98);

  // 7. Offline vector tile cache coverage
  const tilesVal = clamp(tileStats.tileCount / 45, 0.18, 0.98);

  // 8. Sync / outbox telemetry readiness
  let syncVal = 0.45;
  if (sync.flushing) {
    syncVal = 0.88;
  } else if (prodSealed.length > 0) {
    const syncedRatio = prodSealed.filter((p) => sync.syncedPlotIds.includes(p.plotId)).length / prodSealed.length;
    syncVal = clamp(0.35 + syncedRatio * 0.6 + (sync.online ? 0.05 : -0.1), 0.18, 0.98);
  } else if (sync.online && sync.latencyMs !== null) {
    syncVal = clamp(0.92 - Math.min(0.35, sync.latencyMs / 2000), 0.5, 0.96);
  } else if (!sync.online) {
    syncVal = 0.34;
  }

  return [
    {
      id: "gnss",
      label: "GNSS",
      title: "GPS fix precision",
      value: Number(gnssVal.toFixed(2)),
      threshold: 0.78,
      detail: fixAccuracies.length > 0 ? `Mean ±${avgAcc.toFixed(1)} m over ${fixAccuracies.length} fixes` : `Nominal receiver baseline (±${avgAcc.toFixed(1)} m)`,
    },
    {
      id: "topo",
      label: "TOPO",
      title: "Polygon boundary integrity",
      value: Number(topoVal.toFixed(2)),
      threshold: 0.82,
      detail: activePool.length > 0 ? `${activePool.length - overlapWarnings}/${activePool.length} plots overlap-free` : "Awaiting closed polygon",
    },
    {
      id: "consent",
      label: "CONSENT",
      title: "Farmer consent coverage",
      value: Number(consentVal.toFixed(2)),
      threshold: 0.85,
      detail: activePool.length > 0 ? `${consentedSealed}/${activePool.length} sealed with consent` : draft.consent ? "Draft consent recorded" : "Consent pending",
    },
    {
      id: "seal",
      label: "SEAL",
      title: "Merkle cryptographic custody",
      value: Number(sealVal.toFixed(2)),
      threshold: 0.85,
      detail: activePool.length > 0 ? `${activePool.length} SHA-256 sealed records` : "No sealed plots on device",
    },
    {
      id: "eudr",
      label: "EUDR",
      title: "Deforestation cutoff readiness",
      value: Number(eudrVal.toFixed(2)),
      threshold: 0.75,
      detail: `Threat ${assessment.deforestationThreatIndex}/100 (${assessment.eudrCutOffStatus})`,
    },
    {
      id: "soil",
      label: "SOIL",
      title: "Soil erosion stability",
      value: Number(soilVal.toFixed(2)),
      threshold: 0.72,
      detail: `Erosion ${assessment.soilErosionIndex}/100 (~${assessment.estimatedSoilLossTPerHaYr} t/ha/yr)`,
    },
    {
      id: "tiles",
      label: "TILES",
      title: "Offline corridor vector cache",
      value: Number(tilesVal.toFixed(2)),
      threshold: 0.7,
      detail: `${tileStats.tileCount} offline vector tiles cached`,
    },
    {
      id: "sync",
      label: "SYNC",
      title: "Telemetry sync & queue health",
      value: Number(syncVal.toFixed(2)),
      threshold: 0.75,
      detail: sync.flushing
        ? `Flushing ${sync.queuedPlotIds.length || 1} packet(s)`
        : sync.queuedPlotIds.length > 0
          ? `${sync.queuedPlotIds.length} queued offline`
          : sync.online
            ? `Online (${sync.latencyMs ?? "—"} ms)`
            : "Offline hold mode",
    },
  ];
}
