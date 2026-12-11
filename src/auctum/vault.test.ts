import test from "node:test";
import assert from "node:assert/strict";
import { MemoryBlobStore, MemoryKeyProvider, Vault } from "./vault";

const plot = { plotId: "PLOT-261211-AB12", farmerRef: "DL-0142", records: [1, 2, 3] };

test("values round-trip and are not stored in the clear", async () => {
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  await v.write("plots", plot);
  const raw = blobs.data.get("auctum-vault:plots")!;
  assert.ok(!raw.includes("DL-0142"));
  assert.match(raw, /"alg":"A256GCM"/);
  const r = await v.read<typeof plot>("plots");
  assert.deepEqual(r, { status: "ok", value: plot });
});

test("each write uses a fresh IV", async () => {
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  await v.write("a", plot);
  const first = blobs.data.get("auctum-vault:a");
  await v.write("a", plot);
  assert.notEqual(blobs.data.get("auctum-vault:a"), first);
});

test("a ciphertext moved to another slot does not open", async () => {
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  await v.write("plots", plot);
  blobs.data.set("auctum-vault:draft", blobs.data.get("auctum-vault:plots")!);
  const r = await v.read("draft");
  assert.equal(r.status, "unreadable");
});

test("a different key cannot read, and the data is set aside, not lost", async () => {
  const blobs = new MemoryBlobStore();
  await new Vault(new MemoryKeyProvider(), blobs).write("plots", plot);
  const original = blobs.data.get("auctum-vault:plots");
  const r = await new Vault(new MemoryKeyProvider(), blobs).read("plots");
  assert.equal(r.status, "unreadable");
  if (r.status !== "unreadable") return;
  assert.equal(blobs.data.get(r.setAsideAs), original);
  assert.equal(blobs.data.has("auctum-vault:plots"), false);
});

test("tampered ciphertext is refused", async () => {
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  await v.write("plots", plot);
  const env = JSON.parse(blobs.data.get("auctum-vault:plots")!);
  env.ct = env.ct.slice(0, -4) + (env.ct.endsWith("AAAA") ? "BBBB" : "AAAA");
  blobs.data.set("auctum-vault:plots", JSON.stringify(env));
  assert.equal((await v.read("plots")).status, "unreadable");
});

test("writes land in order even when fired together", async () => {
  const blobs = new MemoryBlobStore();
  const v = new Vault(new MemoryKeyProvider(), blobs);
  await Promise.all([1, 2, 3, 4, 5].map((n) => v.write("n", n)));
  assert.deepEqual(await v.read("n"), { status: "ok", value: 5 });
});
