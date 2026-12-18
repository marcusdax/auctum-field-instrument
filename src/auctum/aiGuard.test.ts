import test from "node:test";
import assert from "node:assert/strict";
import { aiBlocked, redactPii, AI_BLOCK_CODES } from "./aiGuard";

test("every block code carries a code, a reason and a remedy", () => {
  for (const code of AI_BLOCK_CODES) {
    const b = aiBlocked(code);
    assert.equal(b.code, code);
    assert.ok(b.reason.length > 10, `${code} reason`);
    assert.ok(b.remedy.length > 10, `${code} remedy`);
  }
});

test("blocked results never claim a compliance outcome", () => {
  for (const code of AI_BLOCK_CODES) {
    const { reason, remedy } = aiBlocked(code);
    assert.doesNotMatch(`${reason} ${remedy}`, /verified|zero deforestation|compliant|passed/i);
  }
});

test("redacts phone numbers in Vietnamese and international forms", () => {
  const out = redactPii("Gọi anh Ba 0912 345 678 hoặc +84 912-345-678 nhé");
  assert.doesNotMatch(out.text, /345/);
  assert.equal(out.counts.phone, 2);
});

test("redacts emails, national ID (CCCD) numbers and long account numbers", () => {
  const out = redactPii("email ba.nguyen@example.vn, CCCD 079123456789, STK 0011004455667788");
  assert.doesNotMatch(out.text, /example\.vn|079123456789|0011004455667788/);
  assert.equal(out.counts.email, 1);
  assert.ok(out.counts.id >= 2);
});

test("keeps agronomic numbers: weights, moisture, prices, plot ids, years", () => {
  const text = "Plot DL-0142: 453.6 kg, ẩm 12.5%, giá 118000 VND/kg, after 2020, 15 trees";
  const out = redactPii(text);
  assert.equal(out.text, text);
  assert.equal(out.counts.phone + out.counts.email + out.counts.id, 0);
});
