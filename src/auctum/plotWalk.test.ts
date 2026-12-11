import test from "node:test";
import assert from "node:assert/strict";
import {
  addFix,
  CONSENT_SCRIPT_VERSION,
  farmerRefProblem,
  newDraft,
  practiceFixes,
  reviewDraft,
  sealPlotWalk,
  undoFix,
  verifySealedPlot,
  type GpsFix,
  type PlotDraft,
} from "./plotWalk";

const center = { lat: 12.666731, lon: 108.037219 };
const start = new Date("2026-12-11T01:00:00Z");

const consent = {
  farmerRef: "DL-0142",
  collectorRef: "COL-07",
  method: "spoken" as const,
  language: "vi" as const,
  scriptVersion: CONSENT_SCRIPT_VERSION,
  consentedAt: "2026-12-11T00:58:00Z",
};

function walk(fixes: GpsFix[], base: PlotDraft = { ...newDraft("PLOT-1"), consent, declaredAreaHa: 1 }): PlotDraft {
  return fixes.reduce((d, f) => addFix(d, f).draft, base);
}

test("farmer codes refuse names and phone numbers", () => {
  assert.equal(farmerRefProblem("DL-0142"), null);
  assert.match(farmerRefProblem("Nguyen Van A") ?? "", /name/);
  assert.match(farmerRefProblem("0905 123 456") ?? "", /phone/);
});

test("poor and too-close fixes are not used as corners", () => {
  let d: PlotDraft = { ...newDraft("P"), consent };
  const f = (lat: number, accuracyM = 4): GpsFix => ({ lat, lon: 108.037219, accuracyM, at: "2026-12-11T01:00:00Z" });
  let r = addFix(d, f(12.666731));
  assert.equal(r.accepted, true);
  d = r.draft;
  r = addFix(d, f(12.666741)); // ~1 m away
  assert.equal(r.accepted, false);
  assert.match(r.reason, /Too close/);
  r = addFix(r.draft, f(12.6668, 25));
  assert.equal(r.accepted, false);
  assert.match(r.reason, /accuracy 25 m/);
  assert.equal(r.draft.rejectedFixes, 1);
  assert.equal(undoFix(r.draft).fixes.length, 0);
});

test("a practice walk of a 100 m square reviews clean at about 1 ha", () => {
  const d = walk(practiceFixes(center, 100, start));
  assert.equal(d.rejectedFixes, 1); // the one 24 m reading
  const r = reviewDraft(d);
  assert.equal(r.sealable, true, JSON.stringify(r.findings));
  assert.ok(r.measuredAreaHa! > 0.9 && r.measuredAreaHa! < 1.1, `area ${r.measuredAreaHa}`);
  assert.ok(r.closingGapM < 1);
});

test("a walk that stops short of the start corner is blocked", () => {
  const fixes = practiceFixes(center, 100, start).slice(0, 18);
  const r = reviewDraft(walk(fixes));
  const f = r.findings.find((x) => x.code === "NOT_CLOSED");
  assert.ok(f);
  assert.match(f.remedy, /first corner/);
  assert.equal(r.sealable, false);
});

test("no consent blocks the seal and says what to do", async () => {
  const d = walk(practiceFixes(center, 100, start), { ...newDraft("P2"), declaredAreaHa: 1 });
  const out = await sealPlotWalk(d, [], "2026-12-11T02:00:00Z");
  assert.equal(out.ok, false);
  if (!out.ok) assert.equal(out.findings[0].code, "NO_CONSENT");
});

test("a point plot over 4 ha is blocked: a boundary is needed", () => {
  const base: PlotDraft = { ...newDraft("P3"), consent, mode: "point", declaredAreaHa: 5 };
  const fixes = [0, 1, 2, 3, 4].map((i) => ({ ...center, accuracyM: 4, at: `2026-12-11T01:0${i}:00Z` }));
  const r = reviewDraft(walk(fixes, base));
  assert.ok(r.findings.some((f) => f.code === "POLYGON_REQUIRED"));
  assert.equal(r.sealable, false);
});

test("sealed plot verifies, and any change is caught", async () => {
  const out = await sealPlotWalk(walk(practiceFixes(center, 100, start)), [], "2026-12-11T02:00:00Z");
  assert.equal(out.ok, true);
  if (!out.ok) return;
  const s = out.sealed;
  assert.deepEqual(s.records.map((r) => r.kind), ["CONSENT", "PLOT_WALK", "SEAL"]);
  assert.equal("lat" in s.records[1].body, false); // no raw coordinates in the chain
  assert.equal((await verifySealedPlot(s)).ok, true);

  const movedMap = { ...s, geojson: s.geojson.replace("108.03", "108.04") };
  assert.match((await verifySealedPlot(movedMap)).reason, /does not match/);

  const edited = structuredClone(s);
  edited.records[0].body.farmerRef = "DL-9999";
  assert.match((await verifySealedPlot(edited)).reason, /changed after sealing/);
});

test("a second walk over the same ground is blocked as an overlap", async () => {
  const first = await sealPlotWalk(walk(practiceFixes(center, 100, start)), [], "2026-12-11T02:00:00Z");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const again = walk(practiceFixes({ lat: center.lat + 0.0003, lon: center.lon }, 100, start), {
    ...newDraft("PLOT-2"),
    consent,
    declaredAreaHa: 1,
  });
  const r = reviewDraft(again, [first.sealed.plot]);
  assert.ok(r.findings.some((f) => f.code === "OVERLAPS_PLOT"));
});
