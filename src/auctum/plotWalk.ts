/**
 * Plot Walk: consent, boundary walk, review, seal.
 *
 * Pure logic, no browser APIs, so every rule is tested in node. The screen in
 * src/components/auctum/PlotWalkScreen.tsx only feeds GPS fixes in and shows
 * what comes out.
 *
 * Privacy: the evidence chain holds a hash of the plot geometry and a
 * pseudonymous farmer code, never a name, phone number or raw coordinates.
 * Geometry travels in the sealed packet to the origin store only.
 */
import { appendRecord, canon, digestHex, merkleRoot, type EvidenceRecord } from "../field/chain";
import {
  checkPlot,
  findOverlaps,
  plotToGeoJson,
  type LatLon,
  type Plot,
  type PlotFinding,
} from "./eudrPlot";

export type GpsFix = LatLon & { accuracyM: number; at: string };

export const WALK_RULES = {
  /** Fixes less accurate than this are not used as corners. */
  maxAccuracyM: 10,
  /** A new corner needs to be at least this far from the last one. */
  minSpacingM: 3,
  /** Gap between the last and first corner above which the walk is not closed. */
  closeGapM: 15,
  /** Fixes averaged for a single-point plot. */
  pointFixes: 5,
} as const;

export const CONSENT_SCRIPT_VERSION = "2026-12-a";

export type ConsentMethod = "spoken" | "signed" | "thumbprint";

export type PlotConsent = {
  /** Pseudonymous code from the collector's register, never a name or phone. */
  farmerRef: string;
  collectorRef: string;
  method: ConsentMethod;
  language: "vi" | "en";
  scriptVersion: string;
  consentedAt: string;
};

export type PlotDraft = {
  plotId: string;
  consent: PlotConsent | null;
  mode: "polygon" | "point";
  declaredAreaHa: number;
  /** Accepted fixes: corners for a polygon, readings for a point. */
  fixes: GpsFix[];
  rejectedFixes: number;
  startedAt: string | null;
  endedAt: string | null;
  /** Practice walk with made-up fixes; sealed records say so. */
  demo: boolean;
};

export type WalkFinding = {
  code: PlotFinding["code"] | "NO_CONSENT" | "NOT_CLOSED" | "FEW_POINT_FIXES" | "NO_FIXES";
  severity: "block" | "warn";
  message: string;
  remedy: string;
};

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function newDraft(plotId: string): PlotDraft {
  return {
    plotId,
    consent: null,
    mode: "polygon",
    declaredAreaHa: 0,
    fixes: [],
    rejectedFixes: 0,
    startedAt: null,
    endedAt: null,
    demo: false,
  };
}

/** Rejects codes that look like a phone number or contain letters typical of a name with spaces. */
export function farmerRefProblem(ref: string): string | null {
  const t = ref.trim();
  if (t.length < 3) return "Enter the farmer's code from the collector's register (at least 3 characters).";
  if (/\d[\d\s.-]{7,}\d/.test(t)) return "This looks like a phone number. Use the farmer's register code, not contact details.";
  if (/\s/.test(t)) return "Codes have no spaces. Use the register code (for example DL-0142), not the farmer's name.";
  return null;
}

export type FixResult = { draft: PlotDraft; accepted: boolean; reason: string };

/** Offer one GPS fix to the walk. Returns why it was or was not used. */
export function addFix(draft: PlotDraft, fix: GpsFix, rules = WALK_RULES): FixResult {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) {
    return { draft: { ...draft, rejectedFixes: draft.rejectedFixes + 1 }, accepted: false, reason: "No position in this reading." };
  }
  if (fix.accuracyM > rules.maxAccuracyM) {
    return {
      draft: { ...draft, rejectedFixes: draft.rejectedFixes + 1 },
      accepted: false,
      reason: `GPS accuracy ${Math.round(fix.accuracyM)} m is worse than ${rules.maxAccuracyM} m. Stand clear of trees and wait.`,
    };
  }
  const startedAt = draft.startedAt ?? fix.at;
  if (draft.mode === "polygon") {
    const last = draft.fixes.at(-1);
    if (last && distanceM(last, fix) < rules.minSpacingM) {
      return { draft: { ...draft, startedAt }, accepted: false, reason: "Too close to the last corner; keep walking." };
    }
  }
  return {
    draft: { ...draft, startedAt, endedAt: fix.at, fixes: [...draft.fixes, fix] },
    accepted: true,
    reason: draft.mode === "polygon" ? `Corner ${draft.fixes.length + 1} recorded.` : `Reading ${draft.fixes.length + 1} recorded.`,
  };
}

/** Remove the last corner (a mis-step). */
export function undoFix(draft: PlotDraft): PlotDraft {
  return { ...draft, fixes: draft.fixes.slice(0, -1) };
}

export function closingGapM(fixes: GpsFix[]): number {
  if (fixes.length < 2) return 0;
  return distanceM(fixes.at(-1)!, fixes.at(0)!);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s.at(m)! : (s.at(m - 1)! + s.at(m)!) / 2;
};

/** Median of point readings; resists one stray reading. */
export function averagePoint(fixes: GpsFix[]): LatLon {
  return { lat: median(fixes.map((f) => f.lat)), lon: median(fixes.map((f) => f.lon)) };
}

export function draftToPlot(draft: PlotDraft): Plot | null {
  if (draft.fixes.length === 0) return null;
  const geometry =
    draft.mode === "point"
      ? { kind: "point" as const, at: averagePoint(draft.fixes) }
      : { kind: "polygon" as const, ring: draft.fixes.map(({ lat, lon }) => ({ lat, lon })) };
  return { id: draft.plotId, geometry, declaredAreaHa: draft.declaredAreaHa };
}

export type WalkReview = {
  plot: Plot | null;
  measuredAreaHa: number | null;
  closingGapM: number;
  findings: WalkFinding[];
  sealable: boolean;
};

/** Run every check on the walk as it stands. Safe to call after each fix. */
export function reviewDraft(draft: PlotDraft, registered: Plot[] = [], rules = WALK_RULES): WalkReview {
  const findings: WalkFinding[] = [];
  if (!draft.consent) {
    findings.push({
      code: "NO_CONSENT",
      severity: "block",
      message: "No consent recorded for this plot.",
      remedy: "Read the consent script to the farmer and record their answer before walking.",
    });
  }
  const plot = draftToPlot(draft);
  if (!plot) {
    findings.push({
      code: "NO_FIXES",
      severity: "block",
      message: "No GPS positions recorded yet.",
      remedy: draft.mode === "polygon" ? "Start the walk at a corner of the plot." : "Stand in the middle of the plot and take readings.",
    });
    return { plot: null, measuredAreaHa: null, closingGapM: 0, findings, sealable: false };
  }

  const gap = draft.mode === "polygon" ? closingGapM(draft.fixes) : 0;
  if (draft.mode === "polygon" && draft.fixes.length >= 3 && gap > rules.closeGapM) {
    findings.push({
      code: "NOT_CLOSED",
      severity: "block",
      message: `The walk ends ${Math.round(gap)} m from where it started.`,
      remedy: `Walk back to the first corner (within ${rules.closeGapM} m) before finishing.`,
    });
  }
  if (draft.mode === "point" && draft.fixes.length < rules.pointFixes) {
    findings.push({
      code: "FEW_POINT_FIXES",
      severity: "warn",
      message: `${draft.fixes.length} of ${rules.pointFixes} readings taken.`,
      remedy: "Stay still and take a few more readings so one bad reading can't move the point.",
    });
  }

  const check = checkPlot(plot);
  findings.push(...check.findings);
  findings.push(...findOverlaps(plot, registered));

  return {
    plot,
    measuredAreaHa: check.measuredAreaHa,
    closingGapM: gap,
    findings,
    sealable: findings.every((f) => f.severity !== "block"),
  };
}

export type SealedPlot = {
  plotId: string;
  farmerRef: string;
  sealedAt: string;
  plot: Plot;
  geojson: string;
  geometrySha256: string;
  measuredAreaHa: number | null;
  warnings: string[];
  records: EvidenceRecord[];
  merkleRoot: string;
  demo: boolean;
};

export type SealOutcome = { ok: true; sealed: SealedPlot } | { ok: false; findings: WalkFinding[] };

/** Seal a reviewed walk into three chained records: CONSENT, PLOT_WALK, SEAL. */
export async function sealPlotWalk(draft: PlotDraft, registered: Plot[], sealedAt: string): Promise<SealOutcome> {
  const review = reviewDraft(draft, registered);
  if (!review.sealable || !review.plot || !draft.consent) {
    return { ok: false, findings: review.findings.filter((f) => f.severity === "block") };
  }
  const c = draft.consent;
  const geojson = canon(plotToGeoJson(review.plot));
  const geometrySha256 = await digestHex(geojson);
  const warnings = review.findings.map((f) => f.code);
  const accuracies = draft.fixes.map((f) => f.accuracyM);

  const consent = await appendRecord(
    null,
    "CONSENT",
    {
      plotId: draft.plotId,
      farmerRef: c.farmerRef,
      collectorRef: c.collectorRef,
      method: c.method,
      language: c.language,
      scriptVersion: c.scriptVersion,
      consentedAt: c.consentedAt,
    },
    c.consentedAt,
  );
  const walk = await appendRecord(
    consent,
    "PLOT_WALK",
    {
      plotId: draft.plotId,
      mode: draft.mode,
      fixCount: draft.fixes.length,
      rejectedFixes: draft.rejectedFixes,
      worstAccuracyM: Math.round(Math.max(...accuracies) * 10) / 10,
      declaredAreaHa: draft.declaredAreaHa,
      measuredAreaHa: review.measuredAreaHa === null ? "point" : review.measuredAreaHa.toFixed(4),
      closingGapM: Math.round(review.closingGapM * 10) / 10,
      geometrySha256,
      startedAt: draft.startedAt ?? sealedAt,
      endedAt: draft.endedAt ?? sealedAt,
      warnings: warnings.join(","),
      demo: draft.demo,
    },
    draft.endedAt ?? sealedAt,
  );
  const root = await merkleRoot([consent.hash, walk.hash]);
  const seal = await appendRecord(walk, "SEAL", { plotId: draft.plotId, merkleRoot: root, recordCount: 2 }, sealedAt);

  return {
    ok: true,
    sealed: {
      plotId: draft.plotId,
      farmerRef: c.farmerRef,
      sealedAt,
      plot: review.plot,
      geojson,
      geometrySha256,
      measuredAreaHa: review.measuredAreaHa,
      warnings,
      records: [consent, walk, seal],
      merkleRoot: root,
      demo: draft.demo,
    },
  };
}

/** Re-check a sealed plot: chain links, record hashes, geometry hash and seal root. */
export async function verifySealedPlot(s: SealedPlot): Promise<{ ok: boolean; reason: string }> {
  let prev = "0".repeat(64);
  for (const r of s.records) {
    if (r.prev !== prev) return { ok: false, reason: `Record ${r.seq} (${r.kind}) is not linked to the one before it.` };
    const h = await digestHex(canon({ seq: r.seq, kind: r.kind, at: r.at, body: r.body, prev: r.prev }));
    if (h !== r.hash) return { ok: false, reason: `Record ${r.seq} (${r.kind}) was changed after sealing.` };
    prev = r.hash;
  }
  const walk = s.records.find((r) => r.kind === "PLOT_WALK");
  const seal = s.records.find((r) => r.kind === "SEAL");
  if (!walk || !seal) return { ok: false, reason: "The packet is missing its walk or seal record." };
  if ((await digestHex(s.geojson)) !== walk.body.geometrySha256) {
    return { ok: false, reason: "The plot map does not match the map that was sealed." };
  }
  const root = await merkleRoot(s.records.filter((r) => r.kind !== "SEAL").map((r) => r.hash));
  if (root !== seal.body.merkleRoot) return { ok: false, reason: "The seal does not cover these records." };
  return { ok: true, reason: `Intact: ${s.records.length} records, seal ${root.slice(0, 12)}.` };
}

/**
 * A practice walk around a square of the given side, with GPS-like noise and
 * one poor reading, so collectors can learn the flow (and so it can be demoed
 * at a desk). Deterministic for a given seed.
 */
export function practiceFixes(center: LatLon, sideM: number, start: Date, seed = 7): GpsFix[] {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  const mLat = 1 / 111_320;
  const mLon = 1 / (111_320 * Math.cos(rad(center.lat)));
  const h = sideM / 2;
  const corners = [
    [-h, -h], [h, -h], [h, h], [-h, h], [-h, -h],
  ];
  const fixes: GpsFix[] = [];
  let t = start.getTime();
  for (let c = 0; c < 4; c++) {
    const [x0, y0] = corners.at(c)!;
    const [x1, y1] = corners.at(c + 1)!;
    for (let i = 0; i < 6; i++) {
      const f = i / 6;
      const x = x0 + (x1 - x0) * f + rand() * 2;
      const y = y0 + (y1 - y0) * f + rand() * 2;
      t += 8000;
      const poor = c === 1 && i === 3;
      fixes.push({
        lat: Number((center.lat + y * mLat).toFixed(7)),
        lon: Number((center.lon + x * mLon).toFixed(7)),
        accuracyM: poor ? 24 : 3 + Math.abs(rand()) * 4,
        at: new Date(t).toISOString(),
      });
    }
  }
  const first = fixes.at(0)!;
  fixes.push({ ...first, accuracyM: 4, at: new Date(t + 8000).toISOString() });
  return fixes;
}
