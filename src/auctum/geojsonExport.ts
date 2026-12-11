/**
 * Standardized RFC 7946 GeoJSON batch exporter for Vault coffee origin plots.
 *
 * Packages all selected/mapped plot geometries (EUDR 6-decimal Point/Polygon)
 * together with EUDR compliance metadata, consent provenance, linked lots/audits,
 * and batch Merkle seal — with zero farmer personal data (PII).
 */
import JSZip from "jszip";
import { canon, digestHex, merkleRoot } from "../field/chain";
import { classifyCoffeeRegion, plotCentroid, scorePlotEudrRisk, type RiskBand } from "./atlasRisk";
import type { AudioMemoRecord } from "./audioMemo";
import { openRing, plotToGeoJson } from "./eudrPlot";
import { intakePlotIds } from "./eudrSummaryReport";
import type { SealedIntake } from "./intakeQc";
import type { SealedAudit } from "./originAudit";
import type { SealedPlot } from "./plotWalk";

export type GeoJsonComplianceProperties = {
  plotId: string;
  farmerRef: string;
  collectorRef: string;
  region: string;
  geometryKind: "polygon" | "point";
  measuredAreaHa: number | null;
  declaredAreaHa: number;
  sealedAt: string;
  demo: boolean;
  eudrCompliant: boolean;
  eudrRiskScore: number;
  eudrRiskBand: RiskBand;
  warnings: string[];
  merkleRoot: string;
  geometrySha256: string;
  consentMethod: string;
  consentLanguage: string;
  consentedAt: string;
  linkedLotCount: number;
  linkedLotIds: string[];
  linkedAuditCount: number;
  linkedAuditOutcome: string | null;
  syncedToFirestore: boolean;
};

export type EudrGeoJsonFeature = {
  type: "Feature";
  id: string;
  geometry: Record<string, unknown>;
  properties: GeoJsonComplianceProperties;
};

export type EudrGeoJsonPackage = {
  type: "FeatureCollection";
  bbox?: [number, number, number, number];
  metadata: {
    schema: "auctum.eudr.geojson.v1";
    regulation: "EU 2023/1115";
    exportedAt: string;
    plotCount: number;
    productionCount: number;
    compliantCount: number;
    totalAreaHa: number;
    batchMerkleRoot: string;
    packageSha256: string;
  };
  features: EudrGeoJsonFeature[];
};

export type GeoJsonPackageInput = {
  plots: SealedPlot[];
  intakes?: SealedIntake[];
  audits?: SealedAudit[];
  memos?: AudioMemoRecord[];
  syncedPlotIds?: string[];
  exportedAt?: string;
};

function computeBbox(plots: SealedPlot[]): [number, number, number, number] | undefined {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let count = 0;

  for (const p of plots) {
    const g = p.plot.geometry;
    const pts = g.kind === "point" ? [g.at] : openRing(g.ring);
    for (const pt of pts) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      count++;
      if (pt.lon < minLon) minLon = pt.lon;
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lon > maxLon) maxLon = pt.lon;
      if (pt.lat > maxLat) maxLat = pt.lat;
    }
  }
  if (count === 0) return undefined;
  return [
    Number(minLon.toFixed(6)),
    Number(minLat.toFixed(6)),
    Number(maxLon.toFixed(6)),
    Number(maxLat.toFixed(6)),
  ];
}

export async function buildGeoJsonPackage(input: GeoJsonPackageInput): Promise<EudrGeoJsonPackage> {
  const exportedAt = input.exportedAt ?? new Date().toISOString();
  const intakes = input.intakes ?? [];
  const audits = input.audits ?? [];
  const memos = input.memos ?? [];
  const syncedSet = new Set(input.syncedPlotIds ?? []);

  const features: EudrGeoJsonFeature[] = input.plots.map((p) => {
    const baseFeature = plotToGeoJson(p.plot);
    const risk = scorePlotEudrRisk(p, audits, memos);
    const consentBody = p.records.find((r) => r.kind === "CONSENT")?.body;
    const linkedLots = intakes.filter((i) => intakePlotIds(i).includes(p.plotId));
    const linkedAudits = audits.filter((a) => a.plotIds.includes(p.plotId));
    const latestAudit = linkedAudits[0] ?? null;
    const region = classifyCoffeeRegion(plotCentroid(p));

    const blockingWarnings = p.warnings.some((w) =>
      w === "LARGE_PLOT_POINT" || w === "POLYGON_REQUIRED" || w === "OVERLAPS_PLOT" || w === "SELF_INTERSECTING",
    );
    const eudrCompliant = !p.demo && !blockingWarnings && risk.riskScore < 55 && latestAudit?.outcome !== "Fail: stop purchases";

    return {
      type: "Feature",
      id: p.plotId,
      geometry: (baseFeature.geometry as Record<string, unknown>) ?? {},
      properties: {
        plotId: p.plotId,
        farmerRef: p.farmerRef,
        collectorRef: typeof consentBody?.collectorRef === "string" ? consentBody.collectorRef : "",
        region,
        geometryKind: p.plot.geometry.kind,
        measuredAreaHa: p.measuredAreaHa === null ? null : Number(p.measuredAreaHa.toFixed(4)),
        declaredAreaHa: Number((p.plot.declaredAreaHa ?? 0).toFixed(4)),
        sealedAt: p.sealedAt,
        demo: p.demo,
        eudrCompliant,
        eudrRiskScore: risk.riskScore,
        eudrRiskBand: risk.band,
        warnings: [...p.warnings],
        merkleRoot: p.merkleRoot,
        geometrySha256: p.geometrySha256,
        consentMethod: typeof consentBody?.method === "string" ? consentBody.method : "",
        consentLanguage: typeof consentBody?.language === "string" ? consentBody.language : "",
        consentedAt: typeof consentBody?.consentedAt === "string" ? consentBody.consentedAt : "",
        linkedLotCount: linkedLots.length,
        linkedLotIds: linkedLots.map((l) => l.lotId),
        linkedAuditCount: linkedAudits.length,
        linkedAuditOutcome: latestAudit ? latestAudit.outcome : null,
        syncedToFirestore: syncedSet.has(p.plotId),
      },
    };
  });

  const roots = input.plots.map((p) => p.merkleRoot);
  const batchMerkleRoot = roots.length > 0 ? await merkleRoot(roots) : "0".repeat(64);
  const bbox = computeBbox(input.plots);
  const totalAreaHa = Number(
    input.plots.reduce((sum, p) => sum + (p.measuredAreaHa ?? p.plot.declaredAreaHa ?? 0), 0).toFixed(4),
  );

  const partialMetadata = {
    schema: "auctum.eudr.geojson.v1" as const,
    regulation: "EU 2023/1115" as const,
    exportedAt,
    plotCount: features.length,
    productionCount: features.filter((f) => !f.properties.demo).length,
    compliantCount: features.filter((f) => f.properties.eudrCompliant).length,
    totalAreaHa,
    batchMerkleRoot,
  };

  const packageSha256 = await digestHex(canon({ bbox, metadata: partialMetadata, features }));

  return {
    type: "FeatureCollection",
    ...(bbox ? { bbox } : {}),
    metadata: {
      ...partialMetadata,
      packageSha256,
    },
    features,
  };
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildComplianceCsv(pkg: EudrGeoJsonPackage): string {
  const header = [
    "plotId",
    "farmerRef",
    "collectorRef",
    "region",
    "geometryKind",
    "measuredAreaHa",
    "declaredAreaHa",
    "eudrCompliant",
    "eudrRiskScore",
    "eudrRiskBand",
    "warnings",
    "linkedLotCount",
    "linkedAuditOutcome",
    "syncedToFirestore",
    "sealedAt",
    "merkleRoot",
    "geometrySha256",
  ].join(",");

  const rows = pkg.features.map((f) => {
    const p = f.properties;
    return [
      p.plotId,
      p.farmerRef,
      p.collectorRef,
      p.region,
      p.geometryKind,
      p.measuredAreaHa ?? "",
      p.declaredAreaHa,
      p.eudrCompliant,
      p.eudrRiskScore,
      p.eudrRiskBand,
      p.warnings.join("|"),
      p.linkedLotCount,
      p.linkedAuditOutcome ?? "",
      p.syncedToFirestore,
      p.sealedAt,
      p.merkleRoot,
      p.geometrySha256,
    ]
      .map(csvCell)
      .join(",");
  });

  return [header, ...rows].join("\n");
}

export async function buildGeoJsonZipArchive(pkg: EudrGeoJsonPackage): Promise<{
  geojsonFilename: string;
  zipFilename: string;
  geojsonText: string;
  zipBytes: Uint8Array;
}> {
  const dateStamp = pkg.metadata.exportedAt.slice(0, 10);
  const geojsonText = JSON.stringify(pkg, null, 2);
  const csvText = buildComplianceCsv(pkg);
  const manifestText = JSON.stringify(
    {
      ...pkg.metadata,
      bbox: pkg.bbox ?? null,
      files: ["plots-eudr.geojson", "compliance-metadata.csv"],
    },
    null,
    2,
  );

  const zip = new JSZip();
  zip.file("plots-eudr.geojson", geojsonText);
  zip.file("compliance-metadata.csv", csvText);
  zip.file("manifest.json", manifestText);
  const zipBytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });

  return {
    geojsonFilename: `auctum-eudr-plots-${dateStamp}.geojson`,
    zipFilename: `auctum-eudr-geojson-package-${dateStamp}.zip`,
    geojsonText,
    zipBytes,
  };
}
