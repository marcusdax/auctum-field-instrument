/**
 * Bulk cryptographic verification for multiple sealed coffee plots simultaneously.
 *
 * Pure, no browser APIs, so every check runs in node tests and on-device.
 */
import { merkleRoot } from "../field/chain";
import { findOverlaps } from "./eudrPlot";
import { verifySealedPlot, type SealedPlot } from "./plotWalk";

export type PlotVerifyItem = {
  plotId: string;
  farmerRef: string;
  demo: boolean;
  ok: boolean;
  reason: string;
  merkleRoot: string;
  geometrySha256: string;
  recordCount: number;
  overlapPlotIds: string[];
  duplicateId: boolean;
};

export type BulkVerifySummary = {
  checkedAt: string;
  durationMs: number;
  total: number;
  passed: number;
  failed: number;
  duplicateIds: string[];
  overlapPairs: Array<[string, string]>;
  batchMerkleRoot: string;
  allIntact: boolean;
  items: PlotVerifyItem[];
};

/**
 * Verify multiple sealed coffee plots simultaneously:
 * 1. Validates each plot's hash chain, record hashes, geometry SHA-256, and Merkle seal in parallel.
 * 2. Detects duplicate plot IDs across the selected batch.
 * 3. Checks non-practice plots in the batch for boundary overlaps against each other.
 * 4. Computes a combined Merkle root over all intact plot seals.
 */
export async function verifyPlotsBulk(plots: SealedPlot[], checkedAt = new Date().toISOString()): Promise<BulkVerifySummary> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

  const idCounts = new Map<string, number>();
  for (const p of plots) idCounts.set(p.plotId, (idCounts.get(p.plotId) ?? 0) + 1);
  const duplicateIds = [...idCounts.entries()].filter(([, n]) => n > 1).map(([id]) => id);

  const realPlots = plots.filter((p) => !p.demo).map((p) => p.plot);
  const demoPlots = plots.filter((p) => p.demo).map((p) => p.plot);
  const overlapMap = new Map<string, string[]>();
  const seenPairs = new Set<string>();
  const overlapPairs: Array<[string, string]> = [];

  for (const p of plots) {
    const pool = p.demo ? demoPlots : realPlots;
    const hits = findOverlaps(p.plot, pool);
    const hitIds: string[] = [];
    for (const h of hits) {
      const m = h.message.match(/overlaps registered plot ([A-Za-z0-9-]+)\./);
      const otherId = m?.[1];
      if (!otherId) continue;
      hitIds.push(otherId);
      const pairKey = [p.plotId, otherId].sort().join("|");
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        overlapPairs.push([p.plotId, otherId].sort() as [string, string]);
      }
    }
    if (hitIds.length > 0) overlapMap.set(p.plotId, hitIds);
  }

  // Run cryptographic verification concurrently across all selected plots.
  const rawVerdicts = await Promise.all(plots.map((p) => verifySealedPlot(p)));

  const items: PlotVerifyItem[] = plots.map((p, idx) => {
    const v = rawVerdicts[idx]!;
    const dup = (idCounts.get(p.plotId) ?? 0) > 1;
    const overlaps = overlapMap.get(p.plotId) ?? [];
    const reasons: string[] = [v.reason];
    if (dup) reasons.push("Duplicate plot ID in selection.");
    if (overlaps.length > 0) reasons.push(`Overlaps ${overlaps.join(", ")}.`);
    const ok = v.ok && !dup;
    return {
      plotId: p.plotId,
      farmerRef: p.farmerRef,
      demo: p.demo,
      ok,
      reason: reasons.join(" "),
      merkleRoot: p.merkleRoot,
      geometrySha256: p.geometrySha256,
      recordCount: p.records.length,
      overlapPlotIds: overlaps,
      duplicateId: dup,
    };
  });

  const intactRoots = items.filter((i) => i.ok).map((i) => i.merkleRoot);
  const batchMerkleRoot = await merkleRoot(intactRoots);
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();

  const passed = items.filter((i) => i.ok).length;
  const failed = items.length - passed;

  return {
    checkedAt,
    durationMs: Math.max(0, Math.round(t1 - t0)),
    total: items.length,
    passed,
    failed,
    duplicateIds,
    overlapPairs,
    batchMerkleRoot,
    allIntact: items.length > 0 && failed === 0 && overlapPairs.length === 0,
    items,
  };
}
