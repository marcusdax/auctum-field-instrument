import test from "node:test";
import assert from "node:assert/strict";
import { MemoryBlobStore, MemoryKeyProvider, Vault } from "./vault";
import { LEGACY_PLAINTEXT_KEY, loadPlotState, SLOT } from "./plotPersistence";
import { newDraft } from "./plotWalk";

function plain(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { m, access: { get: (k: string) => m.get(k) ?? null, remove: (k: string) => void m.delete(k) } };
}
const id = () => "PLOT-261211-NEW1";

test("first run starts a fresh draft with no notice", async () => {
  const out = await loadPlotState(new Vault(new MemoryKeyProvider(), new MemoryBlobStore()), plain().access, id);
  assert.equal(out.state.draft.plotId, "PLOT-261211-NEW1");
  assert.equal(out.notice, null);
});

test("v0.2 plaintext plots move into the vault and the plaintext is removed", async () => {
  const legacy = { draft: newDraft("PLOT-261210-OLD1"), sealed: [{ plotId: "PLOT-261210-SEAL" }] };
  const p = plain({ [LEGACY_PLAINTEXT_KEY]: JSON.stringify(legacy) });
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  const out = await loadPlotState(v, p.access, id);
  assert.equal(out.state.sealed.length, 1);
  assert.match(out.notice ?? "", /Moved 1 saved plot into/);
  assert.equal(p.m.has(LEGACY_PLAINTEXT_KEY), false);
  assert.ok(!blobs.data.get(`auctum-vault:${SLOT}`)!.includes("PLOT-261210-SEAL"));
});

test("an unreadable vault keeps the data aside and tells the collector", async () => {
  const blobs = new MemoryBlobStore();
  await new Vault(new MemoryKeyProvider(), blobs).write(SLOT, { draft: newDraft("X"), sealed: [] });
  const out = await loadPlotState(new Vault(new MemoryKeyProvider(), blobs), plain().access, id);
  assert.match(out.notice ?? "", /kept aside, not deleted/);
  assert.ok([...blobs.data.keys()].some((k) => k.includes(":unreadable:")));
});
