import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyPlotsBulk } from "./bulkVerify";
import { buildEudrSummaryReport } from "./eudrSummaryReport";
import { newDraft, practiceFixes, addFix, sealPlotWalk, type PlotDraft, type SealedPlot } from "./plotWalk";

async function makeSealedPlot(plotId: string, farmerRef: string, center: { lat: number; lon: number }, demo = false): Promise<SealedPlot> {
  const base: PlotDraft = {
    ...newDraft(plotId),
    consent: {
      farmerRef,
      collectorRef: "COL-07",
      method: "spoken",
      language: "en",
      scriptVersion: "2026-12-a",
      consentedAt: "2026-12-11T06:00:00.000Z",
    },
    mode: "polygon",
    declaredAreaHa: 1.0,
    demo,
  };
  const fixes = practiceFixes(center, 100, new Date("2026-12-11T06:05:00.000Z"));
  const walked = fixes.reduce<PlotDraft>((acc, f) => addFix(acc, f).draft, base);
  const out = await sealPlotWalk(walked, [], "2026-12-11T06:15:00.000Z");
  assert.equal(out.ok, true);
  if (!out.ok) throw new Error("Expected plot to seal");
  return out.sealed;
}

test("bulk verification passes multiple intact non-overlapping plots simultaneously", async () => {
  const p1 = await makeSealedPlot("PLOT-261211-AA01", "DL-0101", { lat: 12.666731, lon: 108.037219 });
  const p2 = await makeSealedPlot("PLOT-261211-AA02", "DL-0102", { lat: 12.676731, lon: 108.047219 });
  const summary = await verifyPlotsBulk([p1, p2], "2026-12-11T08:00:00.000Z");

  assert.equal(summary.total, 2);
  assert.equal(summary.passed, 2);
  assert.equal(summary.failed, 0);
  assert.equal(summary.overlapPairs.length, 0);
  assert.equal(summary.allIntact, true);
  assert.match(summary.batchMerkleRoot, /^[a-f0-9]{64}$/);
});

test("bulk verification catches tampered plot records and tampered geometry", async () => {
  const p1 = await makeSealedPlot("PLOT-261211-BB01", "DL-0201", { lat: 12.666731, lon: 108.037219 });
  const p2 = await makeSealedPlot("PLOT-261211-BB02", "DL-0202", { lat: 12.676731, lon: 108.047219 });

  const tamperedP2: SealedPlot = {
    ...p2,
    geojson: p2.geojson.replace("PLOT-261211-BB02", "PLOT-261211-FAKE"),
  };

  const summary = await verifyPlotsBulk([p1, tamperedP2], "2026-12-11T08:05:00.000Z");
  assert.equal(summary.total, 2);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.allIntact, false);
  const bad = summary.items.find((i) => i.plotId === "PLOT-261211-BB02")!;
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /does not match/i);
});

test("bulk verification flags overlapping production plots", async () => {
  const p1 = await makeSealedPlot("PLOT-261211-CC01", "DL-0301", { lat: 12.666731, lon: 108.037219 });
  const p2 = await makeSealedPlot("PLOT-261211-CC02", "DL-0302", { lat: 12.666741, lon: 108.037229 });

  const summary = await verifyPlotsBulk([p1, p2], "2026-12-11T08:10:00.000Z");
  assert.equal(summary.passed, 2);
  assert.equal(summary.overlapPairs.length, 1);
  assert.equal(summary.allIntact, false);
});

test("EUDR compliance summary PDF renders valid PDF bytes from vault plots", async () => {
  const p1 = await makeSealedPlot("PLOT-261211-DD01", "DL-0401", { lat: 12.666731, lon: 108.037219 });
  const p2 = await makeSealedPlot("PLOT-261211-DD02", "DL-0402", { lat: 12.676731, lon: 108.047219 }, true);
  const verification = await verifyPlotsBulk([p1, p2], "2026-12-11T08:15:00.000Z");
  const fonts = {
    regular: new Uint8Array(readFileSync("src/auctum/fonts/DejaVuSans.subset.ttf")),
    bold: new Uint8Array(readFileSync("src/auctum/fonts/DejaVuSans-Bold.subset.ttf")),
  };
  const pdf = buildEudrSummaryReport(
    {
      plots: [p1, p2],
      verification,
      generatedAt: "2026-12-11T08:15:00.000Z",
    },
    fonts,
  );
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  assert.ok(pdf.length > 20_000);
});
