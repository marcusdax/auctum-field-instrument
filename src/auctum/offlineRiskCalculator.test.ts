import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateDemoScenarioData } from "./demoTour";
import {
  assessmentInputFromSealedPlot,
  buildCalibrationRadarAxes,
  evaluateOfflineEudrRisk,
  OFFLINE_RISK_PRESETS,
} from "./offlineRiskCalculator";
import { newDraft } from "./plotWalk";

describe("Offline EUDR soil erosion & deforestation threat calculator + Calibration Radar", () => {
  it("evaluates low soil erosion and compliant EUDR status for Dak Lak shade baseline", () => {
    const res = evaluateOfflineEudrRisk(OFFLINE_RISK_PRESETS[0]!.input, "2026-12-11T12:00:00.000Z");
    assert.equal(res.soilErosionBand, "Low");
    assert.equal(res.deforestationBand, "Low");
    assert.equal(res.eudrCutOffStatus, "Compliant");
    assert.ok(res.estimatedSoilLossTPerHaYr < 8);
    assert.ok(res.compositeThreatIndex < 25);
  });

  it("flags high soil erosion and Stop-Buy Hold when steep slopes combine with post-2020 clearing", () => {
    const res = evaluateOfflineEudrRisk(OFFLINE_RISK_PRESETS[1]!.input, "2026-12-11T12:00:00.000Z");
    assert.equal(res.soilErosionBand, "High");
    assert.equal(res.deforestationBand, "High");
    assert.equal(res.eudrCutOffStatus, "Stop-Buy Hold");
    assert.ok(res.soilErosionIndex >= 55);
    assert.ok(res.deforestationThreatIndex >= 70);
    assert.ok(res.mitigations.some((m) => m.includes("2020")));
  });

  it("enforces polygon mandate on >=4 ha single-point plots", () => {
    const res = evaluateOfflineEudrRisk(OFFLINE_RISK_PRESETS[2]!.input, "2026-12-11T12:00:00.000Z");
    assert.equal(res.eudrCutOffStatus, "Stop-Buy Hold");
    assert.ok(res.deforestationDrivers.some((d) => d.includes("4 ha")));
    assert.ok(res.mitigations.some((m) => m.includes("polygon")));
  });

  it("maps sealed demo plots and computes all 8 Calibration Radar telemetry axes", async () => {
    const scenario = await generateDemoScenarioData();
    const dm04 = scenario.plots.find((p) => p.plotId === "PLOT-261211-DM04")!;
    const mappedInput = assessmentInputFromSealedPlot(dm04, scenario.audits, scenario.memos);
    assert.equal(mappedInput.region, "Lam Dong");
    assert.equal(mappedInput.burnScarOrClearingFlag, true);
    assert.ok(mappedInput.post2020TreeLossPct > 0);

    const assessment = evaluateOfflineEudrRisk(mappedInput, "2026-12-11T12:00:00.000Z");
    assert.equal(assessment.eudrCutOffStatus, "Stop-Buy Hold");

    const axes = buildCalibrationRadarAxes({
      draft: newDraft("PLOT-TEST-01"),
      sealed: scenario.plots,
      assessment,
      tileStats: { tileCount: 45, totalBytes: 240_000, lastCachedAt: null, regions: ["Lam Dong"] },
      sync: {
        online: false,
        flushing: false,
        probing: false,
        latencyMs: null,
        queuedPlotIds: ["PLOT-261211-DM01"],
        syncedPlotIds: [],
      },
    });

    assert.equal(axes.length, 8);
    const eudrAxis = axes.find((a) => a.id === "eudr")!;
    const tilesAxis = axes.find((a) => a.id === "tiles")!;
    const syncAxis = axes.find((a) => a.id === "sync")!;
    assert.ok(eudrAxis.value < eudrAxis.threshold);
    assert.ok(tilesAxis.value >= tilesAxis.threshold);
    assert.ok(syncAxis.detail.includes("queued"));
  });
});
