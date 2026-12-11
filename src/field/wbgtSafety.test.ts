import test from "node:test";
import assert from "node:assert/strict";
import { calculateRoofDeckWbgt } from "./wbgtSafety";

test("applies +15F deck microclimate load for dark asphalt vs +7F for reflective TPO", () => {
  const dark = calculateRoofDeckWbgt({
    ambientF: 82,
    humidityPct: 55,
    roofClass: "30yr Architectural Shingle",
    pitchRise: 5,
  });
  const tpo = calculateRoofDeckWbgt({
    ambientF: 82,
    humidityPct: 55,
    roofClass: "TPO White Low Slope",
    pitchRise: 5,
  });

  assert.equal(dark.deckTempF, 97);
  assert.equal(tpo.deckTempF, 89);
  assert.ok(dark.wbgtEstF > tpo.wbgtEstF);
});

test("adds steep-slope PPE harness strain penalty above 7:12 pitch", () => {
  const shallow = calculateRoofDeckWbgt({
    ambientF: 80,
    humidityPct: 60,
    roofClass: "Asphalt Shingle",
    pitchRise: 4,
  });
  const steep = calculateRoofDeckWbgt({
    ambientF: 80,
    humidityPct: 60,
    roofClass: "Asphalt Shingle",
    pitchRise: 9,
  });

  assert.equal(Number((steep.wbgtEstF - shallow.wbgtEstF).toFixed(1)), 1.7);
});

test("classifies WBGT tiers cleanly across normal, caution, high, and extreme bands", () => {
  const normal = calculateRoofDeckWbgt({
    ambientF: 68,
    humidityPct: 45,
    roofClass: "TPO",
    pitchRise: 2,
  });
  const caution = calculateRoofDeckWbgt({
    ambientF: 79,
    humidityPct: 60,
    roofClass: "Shingle",
    pitchRise: 5,
  });
  const high = calculateRoofDeckWbgt({
    ambientF: 84,
    humidityPct: 65,
    roofClass: "Shingle",
    pitchRise: 8,
  });
  const extreme = calculateRoofDeckWbgt({
    ambientF: 94,
    humidityPct: 75,
    roofClass: "Shingle",
    pitchRise: 9,
  });

  assert.equal(normal.tier, "normal");
  assert.equal(caution.tier, "caution");
  assert.equal(high.tier, "high");
  assert.equal(extreme.tier, "extreme");
  assert.match(extreme.workRestCycle, /15 min roof/);
});
