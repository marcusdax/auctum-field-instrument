import test from "node:test";
import assert from "node:assert/strict";
import { MemoryBlobStore, MemoryKeyProvider, Vault } from "./vault";
import { LEGACY_OUTBOX_KEY, LEGACY_SYNCED_KEY, loadSyncQueue, QUEUE_SLOT, saveSyncQueue } from "./syncQueue";

function plain(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { data, get: (k: string) => data.get(k) ?? null, remove: (k: string) => void data.delete(k) };
}

test("empty phone starts with an empty queue", async () => {
  const out = await loadSyncQueue(new Vault(new MemoryKeyProvider(), new MemoryBlobStore()), plain());
  assert.deepEqual(out.state, { queued: [], synced: [] });
  assert.equal(out.notice, null);
});

test("plaintext outbox moves into the vault once and the plaintext copy is deleted", async () => {
  const blobs = new MemoryBlobStore();
  const vault = new Vault(new MemoryKeyProvider(), blobs);
  const p = plain({ [LEGACY_OUTBOX_KEY]: '["PLOT-1","PLOT-2","PLOT-2"]', [LEGACY_SYNCED_KEY]: '["PLOT-0"]' });
  const out = await loadSyncQueue(vault, p);
  assert.deepEqual(out.state, { queued: ["PLOT-1", "PLOT-2"], synced: ["PLOT-0"] });
  assert.equal(p.data.size, 0, "plaintext lists removed");
  for (const v of blobs.data.values()) assert.doesNotMatch(v, /PLOT-1/, "vault copy is encrypted");
  const again = await loadSyncQueue(vault, plain());
  assert.deepEqual(again.state, out.state);
});

test("a leftover plaintext list never outlives a good vault read", async () => {
  const vault = new Vault(new MemoryKeyProvider(), new MemoryBlobStore());
  await saveSyncQueue(vault, { queued: ["PLOT-9"], synced: [] });
  const p = plain({ [LEGACY_OUTBOX_KEY]: '["STALE"]' });
  const out = await loadSyncQueue(vault, p);
  assert.deepEqual(out.state.queued, ["PLOT-9"]);
  assert.equal(p.data.size, 0);
});

test("garbage in the old lists is ignored, not trusted", async () => {
  const vault = new Vault(new MemoryKeyProvider(), new MemoryBlobStore());
  const out = await loadSyncQueue(vault, plain({ [LEGACY_OUTBOX_KEY]: '{"not":"a list"}', [LEGACY_SYNCED_KEY]: "not json" }));
  assert.deepEqual(out.state, { queued: [], synced: [] });
});

test("unreadable vault keeps the ciphertext aside and tells the collector", async () => {
  const blobs = new MemoryBlobStore();
  await saveSyncQueue(new Vault(new MemoryKeyProvider(), blobs), { queued: ["PLOT-1"], synced: [] });
  const out = await loadSyncQueue(new Vault(new MemoryKeyProvider(), blobs), plain());
  assert.deepEqual(out.state, { queued: [], synced: [] });
  assert.match(out.notice ?? "", /kept aside/);
  assert.ok([...blobs.data.keys()].some((k) => k.includes(`${QUEUE_SLOT}:unreadable`)));
});
