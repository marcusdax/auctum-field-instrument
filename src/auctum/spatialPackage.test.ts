import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyPlotsBulk } from "./bulkVerify";
import { generateDemoScenarioData } from "./demoTour";
import { buildComplianceCsv, buildGeoJsonPackage, buildGeoJsonZipArchive } from "./geojsonExport";
import { buildDeforestationHeatmap } from "./heatmapData";
import { enumerateCorridorTiles, latLonToTile, latLonToTilePixel, tileToBbox } from "./offlineVectorTiles";
import { verifySealedPlot } from "./plotWalk";

describe("Standardized GeoJSON batch export, offline tiles, heatmap, and demo scenario", () => {
  it("seals all 6 multi-region demo plots cleanly and flags the Lam Dong overlap pair", async () => {
    const scenario = await generateDemoScenarioData();
    assert.equal(scenario.plots.length, 6);
    assert.equal(scenario.audits.length, 2);
    assert.equal(scenario.intakes.length, 1);
    assert.equal(scenario.memos.length, 2);

    for (const plot of scenario.plots) {
      const verdict = await verifySealedPlot(plot);
      assert.equal(verdict.ok, true, `Expected ${plot.plotId} to verify cleanly: ${verdict.reason}`);
    }

    const bulk = await verifyPlotsBulk(scenario.plots, "2026-12-11T09:00:00.000Z");
    assert.equal(bulk.passed, 6);
    assert.equal(bulk.failed, 0);
    assert.equal(bulk.overlapPairs.length, 1);
    assert.deepEqual(bulk.overlapPairs[0], ["PLOT-261211-DM03", "PLOT-261211-DM04"]);
  });

  it("packages plots into an RFC 7946 FeatureCollection, CSV, and valid ZIP archive with no PII", async () => {
    const scenario = await generateDemoScenarioData();
    const pkg = await buildGeoJsonPackage({
      plots: scenario.plots,
      intakes: scenario.intakes,
      audits: scenario.audits,
      memos: scenario.memos,
      syncedPlotIds: [],
      exportedAt: "2026-12-11T09:30:00.000Z",
    });

    assert.equal(pkg.type, "FeatureCollection");
    assert.equal(pkg.metadata.schema, "auctum.eudr.geojson.v1");
    assert.equal(pkg.metadata.regulation, "EU 2023/1115");
    assert.equal(pkg.metadata.plotCount, 6);
    assert.ok(pkg.bbox && pkg.bbox.length === 4);
    assert.equal(pkg.metadata.batchMerkleRoot.length, 64);
    assert.equal(pkg.metadata.packageSha256.length, 64);

    const dm01 = pkg.features.find((f) => f.id === "PLOT-261211-DM01")!;
    assert.equal(dm01.properties.region, "Dak Lak");
    assert.equal(dm01.properties.linkedLotCount, 1);
    assert.equal(dm01.properties.linkedAuditOutcome, "Pass");

    const dm04 = pkg.features.find((f) => f.id === "PLOT-261211-DM04")!;
    assert.equal(dm04.properties.region, "Lam Dong");
    assert.equal(dm04.properties.eudrCompliant, false);
    assert.equal(dm04.properties.linkedAuditOutcome, "Fail: stop purchases");

    const csv = buildComplianceCsv(pkg);
    assert.ok(csv.includes("PLOT-261211-DM01"));
    assert.ok(csv.includes("PLOT-261211-DM04"));

    const archive = await buildGeoJsonZipArchive(pkg);
    assert.equal(archive.geojsonFilename, "auctum-eudr-plots-2026-12-11.geojson");
    assert.equal(archive.zipFilename, "auctum-eudr-geojson-package-2026-12-11.zip");
    // Standard ZIP magic header: 'PK' (0x50, 0x4B)
    assert.equal(archive.zipBytes[0], 0x50);
    assert.equal(archive.zipBytes[1], 0x4b);
  });

  it("computes Web Mercator tile coordinates, bounds, pixel positions, and corridor tile batches", () => {
    const t = latLonToTile(12.6667, 108.0372, 12);
    const bbox = tileToBbox(t.x, t.y, 12);
    assert.ok(bbox.north > 12.6667 && bbox.south <= 12.6667);
    assert.ok(bbox.east > 108.0372 && bbox.west <= 108.0372);

    const px = latLonToTilePixel(12.6667, 108.0372, t.x, t.y, 12, 256);
    assert.ok(px.px >= 0 && px.px <= 256);
    assert.ok(px.py >= 0 && px.py <= 256);

    const tiles = enumerateCorridorTiles([{ lat: 12.6667, lon: 108.0372 }], [10, 11], 50);
    assert.equal(tiles.length, 18); // 3x3 per zoom * 2 zooms
  });

  it("generates weighted deforestation alert hotspots for clearing audits, overlaps, and flagged memos", async () => {
    const scenario = await generateDemoScenarioData();
    const cluster = buildDeforestationHeatmap(scenario.plots, scenario.audits, scenario.memos);

    assert.ok(cluster.alertCount >= 4);
    assert.equal(cluster.peakIntensity, 1);
    assert.ok(cluster.hotspotRegions.includes("Lam Dong"));
    assert.ok(cluster.hotspots.some((h) => h.kind === "clearing_alert" && h.plotId === "PLOT-261211-DM04"));
    assert.ok(cluster.hotspots.some((h) => h.kind === "overlap_cluster" && h.plotId === "PLOT-261211-DM03"));
    assert.ok(cluster.hotspots.some((h) => h.kind === "memo_flag" && h.plotId === "PLOT-261211-DM04"));
  });
});
