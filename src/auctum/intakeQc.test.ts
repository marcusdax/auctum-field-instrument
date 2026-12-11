import test from "node:test";
import assert from "node:assert/strict";
import { assessIntake, defectLines, gradeFor, sealIntake, type IntakeInput } from "./intakeQc";
import { verifyChain } from "../field/chain";

const base: IntakeInput = {
  lotId: "LOT-0007",
  collectorRef: "COL-07",
  qcRef: "QC-02",
  plotIds: ["PLOT-261211-AB12"],
  bags: 20,
  grossG: 1_210_000,
  tarePerBagG: 500,
  statedNetG: 1_200_000,
  moisturePct: 11.8,
  sampleG: 350,
  counts: {},
  retainedSampleRef: "RS-0007",
  photo: { sha256: "a".repeat(64), width: 1600, height: 1200, bytes: 240_000 },
};

test("full defects round down per type", () => {
  const l = defectLines({ broken: 4, partial_black: 3, severe_insect: 7 });
  assert.equal(l.find((x) => x.id === "broken")!.full, 0);
  assert.equal(l.find((x) => x.id === "partial_black")!.full, 1);
  assert.equal(l.find((x) => x.id === "severe_insect")!.full, 1);
});

test("grade bands follow SCA heritage grading", () => {
  assert.equal(gradeFor(0, 5), "Specialty");
  assert.equal(gradeFor(1, 1), "Premium");
  assert.equal(gradeFor(0, 6), "Premium");
  assert.equal(gradeFor(0, 9), "Below premium");
});

test("a clean lot grades Specialty and shows its working", () => {
  const r = assessIntake({ ...base, counts: { broken: 9, immature: 5 } });
  assert.equal(r.netG, 1_200_000);
  assert.equal(r.totalFull, 2);
  assert.equal(r.grade, "Specialty");
  assert.equal(r.sealable, true);
  assert.equal(r.euTraceable, true);
  assert.ok(r.working.some((w) => w.includes("Broken / chipped / cut: 9 ÷ 5 = 1 full")));
  assert.ok(r.working.some((w) => w.includes("Net: 1,210 − 10 = 1,200 kg")));
});

test("one full black bean drops a lot out of Specialty", () => {
  assert.equal(assessIntake({ ...base, counts: { full_black: 1 } }).grade, "Premium");
});

test("wet coffee is held with a remedy; the disputed band is flagged, not held", () => {
  const wet = assessIntake({ ...base, moisturePct: 13.1 });
  assert.equal(wet.sealable, false);
  assert.match(wet.findings.find((f) => f.code === "MOISTURE_HOLD")!.remedy, /dry it further/);
  const disputed = assessIntake({ ...base, moisturePct: 10.8 });
  assert.equal(disputed.sealable, true);
  assert.ok(disputed.findings.some((f) => f.code === "MOISTURE_DISPUTED"));
});

test("a sample far from 350 g cannot be graded", () => {
  const r = assessIntake({ ...base, sampleG: 300 });
  assert.equal(r.sealable, false);
  assert.ok(r.findings.some((f) => f.code === "SAMPLE_WEIGHT"));
});

test("weight mismatch warns; payment uses weighed net", () => {
  const r = assessIntake({ ...base, grossG: 1_190_000 });
  const f = r.findings.find((x) => x.code === "WEIGHT_MISMATCH");
  assert.ok(f);
  assert.match(f.remedy, /weighed net/);
  assert.equal(r.sealable, true);
});

test("no plot link: graded but not EU-traceable", () => {
  const r = assessIntake({ ...base, plotIds: [] });
  assert.equal(r.euTraceable, false);
  assert.equal(r.sealable, true);
  assert.equal(assessIntake({ ...base, plotIds: ["plot 12"] }).sealable, false);
});

test("names are refused as codes; photo and retained sample are required", () => {
  assert.equal(assessIntake({ ...base, collectorRef: "Tran Thi B" }).sealable, false);
  assert.ok(assessIntake({ ...base, photo: null }).findings.some((f) => f.code === "NO_PHOTO"));
  assert.ok(assessIntake({ ...base, retainedSampleRef: " " }).findings.some((f) => f.code === "NO_RETAINED_SAMPLE"));
});

test("sealed intake chains photo, grading and seal", async () => {
  const out = await sealIntake({ ...base, counts: { broken: 9 } }, "2026-12-11T05:00:00.000Z");
  assert.equal(out.ok, true);
  if (!out.ok) return;
  assert.deepEqual(out.sealed.records.map((r) => r.kind), ["PHOTO", "INTAKE_QC", "SEAL"]);
  assert.equal(out.sealed.records[1].body.counts, '{"broken":9}');
  assert.equal((await verifyChain(out.sealed.records)).ok, true);
});
