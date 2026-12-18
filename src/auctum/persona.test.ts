import test from "node:test";
import assert from "node:assert/strict";
import { modeNames, roleName, topicName, visibleModes } from "./persona";

test("unpaired handset shows every tool", () => {
  assert.equal(visibleModes(null).size, 11);
});

test("collector sees plot walk, maps, notes, intake and the vault, not payment or containers", () => {
  const v = visibleModes(["PLOT_WALK", "HARVEST", "INTAKE_QC"]);
  for (const m of ["home", "plot", "atlas", "memos", "intake", "vault", "manual"] as const) assert.ok(v.has(m), m);
  for (const m of ["pay", "container", "audit"] as const) assert.ok(!v.has(m), m);
});

test("logistics handset gets containers only, plus the basics", () => {
  const v = visibleModes(["CONTAINER_STUFF"]);
  assert.ok(v.has("container") && v.has("vault"));
  assert.ok(!v.has("plot") && !v.has("intake") && !v.has("pay"));
});

test("unknown modes from a newer platform unlock nothing", () => {
  assert.deepEqual([...visibleModes(["TELEPORT"])].sort(), ["home", "manual", "memos", "research", "vault"]);
});

test("role names in Vietnamese and English", () => {
  assert.equal(roleName("collector", "vi"), "Người thu mua");
  assert.equal(roleName("collector", "en"), "Collector");
  assert.equal(roleName("mystery", "vi"), "mystery");
});

test("modes and desk messages read as plain words", () => {
  assert.equal(modeNames(["PLOT_WALK", "INTAKE_QC"], "vi"), "đo lô, kiểm định thu mua");
  assert.equal(topicName("register.updated.v1", "en"), "The plot register was updated");
  assert.equal(topicName("future.topic.v9", "vi"), "future.topic.v9");
});
