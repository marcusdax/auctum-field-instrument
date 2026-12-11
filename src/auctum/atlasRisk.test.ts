import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classifyCoffeeRegion, riskBand, scorePlotEudrRisk, summarizeAtlasPlots } from "./atlasRisk";
import { TAG_CATEGORY_LABELS } from "./audioMemo";
import { addFix, CONSENT_SCRIPT_VERSION, newDraft, practiceFixes, sealPlotWalk, type SealedPlot } from "./plotWalk";
import type { SealedAudit } from "./originAudit";
import type { AudioMemoRecord } from "./audioMemo";

async function makeSealedPlot(opts: {
  id: string;
  lat: number;
  lon: number;
  mode: "polygon" | "point";
  declaredAreaHa: number;
  demo?: boolean;
}): Promise<SealedPlot> {
  let d = { ...newDraft(opts.id), mode: opts.mode, declaredAreaHa: opts.declaredAreaHa, demo: Boolean(opts.demo) };
  d.consent = {
    farmerRef: "DL-0142",
    collectorRef: "COL-07",
    method: "spoken",
    language: "vi",
    scriptVersion: CONSENT_SCRIPT_VERSION,
    consentedAt: "2026-12-11T00:58:00Z",
  };
  if (opts.mode === "polygon") {
    const fixes = practiceFixes({ lat: opts.lat, lon: opts.lon }, 100, new Date("2026-12-11T01:00:00Z"));
    for (const f of fixes) d = addFix(d, f).draft;
  } else {
    for (let i = 0; i < 5; i++) {
      d = addFix(d, {
        lat: opts.lat,
        lon: opts.lon,
        accuracyM: 4,
        at: `2026-12-11T01:00:0${i}Z`,
      }).draft;
    }
  }
  const res = await sealPlotWalk(d, [], "2026-12-11T02:00:00.000Z");
  assert.equal(res.ok, true);
  return res.sealed;
}

describe("atlasRisk & audioMemo helpers", () => {
  test("classifies Vietnam Central Highlands coordinates cleanly", () => {
    assert.equal(classifyCoffeeRegion({ lat: 12.6667, lon: 108.0372 }), "Dak Lak");
    assert.equal(classifyCoffeeRegion({ lat: 11.55, lon: 108.15 }), "Lam Dong");
    assert.equal(classifyCoffeeRegion({ lat: 13.98, lon: 108.0 }), "Gia Lai");
    assert.equal(riskBand(12), "Low");
    assert.equal(riskBand(30), "Elevated");
    assert.equal(riskBand(70), "High");
  });

  test("scores low risk for clean closed polygon and high risk for point + clearing audit + memo flags", async () => {
    const cleanPoly = await makeSealedPlot({
      id: "PLOT-261211-AA01",
      lat: 12.6667,
      lon: 108.0372,
      mode: "polygon",
      declaredAreaHa: 1.0,
    });
    const flaggedPoint = await makeSealedPlot({
      id: "PLOT-261211-BB02",
      lat: 11.55,
      lon: 108.15,
      mode: "point",
      declaredAreaHa: 1.5,
    });

    const cleanScore = scorePlotEudrRisk(cleanPoly, [], []);
    assert.equal(cleanScore.region, "Dak Lak");
    assert.equal(cleanScore.band, "Low");
    assert.ok(cleanScore.riskScore < 25);

    const mockAudit: SealedAudit = {
      auditId: "AUD-1",
      auditorRef: "AUD-01",
      farmerRef: "DL-0142",
      plotIds: ["PLOT-261211-BB02"],
      packs: [],
      sealedAt: "2026-12-11T03:00:00Z",
      outcome: "Fail: stop purchases",
      findings: [
        {
          ref: "eudr-farm/no_clearing_after_2020",
          source: "checklist",
          severity: "critical",
          title: "Clearing sign",
          note: "Stumps found",
          remedy: "Stop buying",
          dueDays: 0,
          photoShas: [],
        },
      ],
      responses: {},
      paymentWorking: [],
      answersSha256: "a".repeat(64),
      records: [],
      merkleRoot: "b".repeat(64),
    };

    const mockMemo: AudioMemoRecord = {
      memoId: "MEMO-261211-XY99",
      createdAt: "2026-12-11T03:15:00Z",
      plotId: "PLOT-261211-BB02",
      durationSec: 18,
      detectedLanguage: "vi",
      transcript: "Observed fresh clearing along eastern ridge.",
      summary: "Fresh clearing reported near east ridge.",
      tags: [{ keyword: "post-2020 clearing", category: "eudr" }],
      complianceFlags: ["Potential post-2020 deforestation reported in voice note"],
      suggestedAction: "Hold export clearance",
      syncedToFirestore: false,
    };

    const report = summarizeAtlasPlots([cleanPoly, flaggedPoint], [mockAudit], [mockMemo]);
    assert.equal(report.totals.plots, 2);
    assert.equal(report.totals.highRiskPlots, 1);
    assert.equal(report.regions[0].region, "Lam Dong");
    assert.equal(report.regions[0].peakRisk, 92);
    assert.equal(TAG_CATEGORY_LABELS.eudr, "EUDR / Forest");
  });
});
