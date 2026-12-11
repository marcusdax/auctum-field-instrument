import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { verifyChain } from "../field/chain";
import { buildAuditReport } from "./auditReport";
import { keyFor, newAudit, PACKS, reviewAudit, sealAudit, type AuditDraft, type Answer } from "./originAudit";

function answerAll(d: AuditDraft, answer: Answer = "yes"): AuditDraft {
  const responses = { ...d.responses };
  for (const p of PACKS) for (const i of p.items) responses[keyFor(p.id, i.id)] = { answer, note: answer === "yes" ? "" : "seen", photoShas: [] };
  return { ...d, responses };
}

const ready = (): AuditDraft =>
  answerAll({
    ...newAudit("AUD-261211-0001"),
    auditorRef: "AUD-03",
    farmerRef: "DL-0142",
    plotIds: ["PLOT-261211-AB12"],
    consent: { method: "spoken", at: "2026-12-11T06:00:00.000Z" },
    payments: [
      { farmerRef: "DL-0142", lotId: "LOT-0007", grams: "453592", cupScore: 84, verified: true, paidToFarmer: "3000.00", shareToFarmer: "300.00", shareToCollector: "60.00" },
    ],
  });

test("a clean audit passes and seals", async () => {
  const r = reviewAudit(ready());
  assert.equal(r.outcome, "Pass");
  assert.equal(r.sealable, true, JSON.stringify(r.blockers));
  const out = await sealAudit(ready(), "2026-12-11T07:00:00.000Z");
  assert.equal(out.ok, true);
  if (out.ok) {
    assert.deepEqual(out.sealed.records.map((x) => x.kind), ["CONSENT", "ATTEST", "SEAL"]);
    assert.equal((await verifyChain(out.sealed.records)).ok, true);
  }
});

test("unanswered items and missing consent block the seal with remedies", () => {
  const d = { ...newAudit("A1"), auditorRef: "AUD-03", farmerRef: "DL-0142" };
  const r = reviewAudit(d);
  const codes = r.blockers.map((b) => b.code);
  assert.ok(codes.includes("NO_CONSENT"));
  assert.ok(codes.includes("UNANSWERED"));
  assert.ok(codes.includes("NO_PAYMENT_SAMPLE"));
  assert.ok(r.blockers.every((b) => b.remedy.length > 0));
});

test("a major 'no' gives Pass with actions and a 30-day deadline", () => {
  const d = ready();
  d.responses[keyFor("post-harvest", "ripe_picking")] = { answer: "no", note: "Half green cherry in basket", photoShas: [] };
  d.responses[keyFor("eudr-farm", "land_right")] = { answer: "no", note: "Only a verbal claim", photoShas: [] };
  const r = reviewAudit(d);
  assert.equal(r.outcome, "Pass with actions");
  assert.equal(r.findings.find((f) => f.ref.endsWith("land_right"))!.dueDays, 30);
});

test("clearing after 2020 is critical, and needs a photo", () => {
  const d = ready();
  d.responses[keyFor("eudr-farm", "no_clearing_after_2020")] = { answer: "no", note: "Fresh stumps on east edge", photoShas: [] };
  let r = reviewAudit(d);
  assert.equal(r.outcome, "Fail: stop purchases");
  assert.ok(r.blockers.some((b) => b.code === "PHOTO_NEEDED"));
  d.responses[keyFor("eudr-farm", "no_clearing_after_2020")].photoShas = ["b".repeat(64)];
  r = reviewAudit(d);
  assert.equal(r.sealable, true);
});

test("N/A only where allowed, and always with a reason", () => {
  const d = ready();
  d.responses[keyFor("eudr-farm", "no_child_forced_labour")] = { answer: "na", note: "n/a", photoShas: [] };
  d.responses[keyFor("post-harvest", "fermentation_logged")] = { answer: "na", note: "", photoShas: [] };
  const codes = reviewAudit(d).blockers.map((b) => b.code);
  assert.ok(codes.includes("NA_NOT_ALLOWED"));
  assert.ok(codes.includes("NOTE_NEEDED"));
});

test("a short floor payment becomes a critical finding with its working", () => {
  const d = ready();
  d.payments = [{ ...d.payments[0], paidToFarmer: "2900.00" }];
  const r = reviewAudit(d);
  const f = r.findings.find((x) => x.source === "payment")!;
  assert.equal(f.severity, "critical");
  assert.match(f.remedy, /\$100\.00/);
  assert.ok(r.paymentWorking[0].lines.some((l) => l.includes("Floor:")));
  assert.equal(r.outcome, "Fail: stop purchases");
});

test("the PDF report renders Vietnamese notes and findings", async () => {
  const d = ready();
  d.responses[keyFor("eudr-farm", "land_right")] = { answer: "no", note: "Chỉ có xác nhận miệng, chưa có sổ đỏ", photoShas: [] };
  const out = await sealAudit(d, "2026-12-11T07:00:00.000Z");
  assert.equal(out.ok, true);
  if (!out.ok) return;
  const fonts = {
    regular: new Uint8Array(readFileSync("src/auctum/fonts/DejaVuSans.subset.ttf")),
    bold: new Uint8Array(readFileSync("src/auctum/fonts/DejaVuSans-Bold.subset.ttf")),
  };
  const pdf = buildAuditReport(out.sealed, fonts, new Map());
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  assert.ok(pdf.length > 20_000);
  if (process.env.WRITE_SAMPLE_PDF) writeFileSync(process.env.WRITE_SAMPLE_PDF, pdf);
});
