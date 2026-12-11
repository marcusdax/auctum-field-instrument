import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeAccountNumber, latestAttest, reviewAttest, sealAttest, type AttestInput } from "./paymentAttest";
import { containerNumberProblem, iso6346CheckDigit, parseQr, qrText, reviewStuffing, sealContainer, verifyContainer, type StuffInput } from "./containerStuff";
import { sealIntake, type IntakeInput } from "./intakeQc";

const intakeBase: IntakeInput = {
  lotId: "LOT-0007",
  collectorRef: "COL-07",
  qcRef: "QC-02",
  plotIds: ["PLOT-261211-AB12"],
  bags: 320,
  grossG: 19_360_000,
  tarePerBagG: 500,
  statedNetG: 19_200_000,
  moisturePct: 11.8,
  sampleG: 350,
  counts: { broken: 5 },
  retainedSampleRef: "RS-0007",
  photo: { sha256: "a".repeat(64), width: 1600, height: 1200, bytes: 200_000 },
};

const attest = (paid: string): AttestInput => ({
  lotId: "LOT-0007",
  attestedBy: "FIN-01",
  cupScore: 84,
  verified: true,
  lotNetG: 19_200_000,
  lines: [
    { farmerRef: "DL-0142", grams: 9_600_000, paidToFarmer: paid, shareToFarmer: "800.00", shareToCollector: "200.00", receiptRef: "TT-2612-0042" },
    { farmerRef: "DL-0155", grams: 9_600_000, paidToFarmer: "63500.00", shareToFarmer: "800.00", shareToCollector: "200.00", receiptRef: "TT-2612-0043" },
  ],
});

const stuff: StuffInput = {
  containerNo: "CSQU3054383",
  sealNo: "BS-778812",
  stuffedBy: "LOG-04",
  euShipment: true,
  lots: [{ lotId: "LOT-0007", bags: 320, netKgPerBag: 60 }],
  bagTareKg: 0.5,
  scaleKg: 19_410,
  tolerancePct: 0.5,
};

test("ISO 6346 check digit", () => {
  assert.equal(iso6346CheckDigit("CSQU305438"), 3);
  assert.equal(containerNumberProblem("CSQU3054383"), null);
  assert.match(containerNumberProblem("CSQU3054384") ?? "", /should be 3/);
  assert.match(containerNumberProblem("CSQ3054383") ?? "", /4 letters/);
});

test("payment references refuse bank account numbers", () => {
  assert.equal(looksLikeAccountNumber("TT-2612-0042"), false);
  assert.equal(looksLikeAccountNumber("0071 0004 5678 9"), true);
});

test("a fair attestation: floor met, 80% share, weights add up", () => {
  // 9,600 kg × 2.20462 lb/kg × $3.00 = $63,493.131… → $63,493.14 floor per farmer (rounded up)
  const r = reviewAttest(attest("63500.00"));
  assert.equal(r.fair, true, JSON.stringify(r.findings));
  assert.equal(r.sealable, true);
  assert.ok(r.perLine[0].working.some((w) => w.includes("$63,493.14")));
});

test("a short payment is sealable but not fair, with the amount to pay", async () => {
  const r = reviewAttest(attest("60000.00"));
  assert.equal(r.fair, false);
  assert.equal(r.sealable, true);
  assert.match(r.findings.find((f) => f.severity === "shortfall")!.remedy, /\$3,493\.14/);
  const out = await sealAttest(attest("60000.00"), "2026-12-11T08:00:00.000Z");
  assert.ok(out.ok && !out.sealed.fair);
});

test("the newest attestation for a lot is the one that counts", async () => {
  const a1 = await sealAttest(attest("60000.00"), "2026-12-11T08:00:00.000Z");
  const a2 = await sealAttest(attest("63500.00"), "2026-12-12T08:00:00.000Z");
  assert.ok(a1.ok && a2.ok);
  if (!a1.ok || !a2.ok) return;
  assert.equal(latestAttest([a1.sealed, a2.sealed], "LOT-0007")!.fair, true);
});

test("container blocked while a farmer is short-paid; sealed once corrected; QR verifies", async () => {
  const intake = await sealIntake(intakeBase, "2026-12-11T07:00:00.000Z");
  const short = await sealAttest(attest("60000.00"), "2026-12-11T08:00:00.000Z");
  assert.ok(intake.ok && short.ok);
  if (!intake.ok || !short.ok) return;

  const blocked = reviewStuffing(stuff, [intake.sealed], [short.sealed]);
  assert.ok(blocked.findings.some((f) => f.code === "UNPAID_SHORTFALL"));
  assert.equal(blocked.sealable, false);

  const fixed = await sealAttest(attest("63500.00"), "2026-12-12T08:00:00.000Z");
  assert.ok(fixed.ok);
  if (!fixed.ok) return;
  const out = await sealContainer(stuff, [intake.sealed], [short.sealed, fixed.sealed], "2026-12-12T10:00:00.000Z");
  assert.ok(out.ok, out.ok ? "" : JSON.stringify(out.findings));
  if (!out.ok) return;
  assert.equal(out.sealed.lots[0].attestRoot, fixed.sealed.merkleRoot);

  const code = qrText(out.sealed.qr);
  assert.deepEqual(parseQr(code), out.sealed.qr);
  assert.equal((await verifyContainer(code, out.sealed)).ok, true);

  const tampered = structuredClone(out.sealed);
  tampered.records[0].body.lots = "LOT-0007:300";
  assert.match((await verifyContainer(code, tampered)).reason, /changed after sealing/);

  const otherCode = code.replace(/.{4}$/, "0000");
  assert.match((await verifyContainer(otherCode, out.sealed)).reason, /different seal/);
});

test("EU shipments refuse lots without plot links; overloading and bad weights are caught", async () => {
  const intake = await sealIntake({ ...intakeBase, plotIds: [] }, "2026-12-11T07:00:00.000Z");
  const fair = await sealAttest(attest("63500.00"), "2026-12-11T08:00:00.000Z");
  assert.ok(intake.ok && fair.ok);
  if (!intake.ok || !fair.ok) return;
  const r = reviewStuffing({ ...stuff, lots: [{ lotId: "LOT-0007", bags: 330, netKgPerBag: 60 }], scaleKg: 18_000 }, [intake.sealed], [fair.sealed]);
  const codes = r.findings.map((f) => f.code);
  assert.ok(codes.includes("NOT_EU_TRACEABLE"));
  assert.ok(codes.includes("MORE_THAN_RECEIVED"));
  assert.ok(codes.includes("MASS_BALANCE"));
  assert.ok(!reviewStuffing({ ...stuff, euShipment: false }, [intake.sealed], [fair.sealed]).findings.some((f) => f.code === "NOT_EU_TRACEABLE"));
});
