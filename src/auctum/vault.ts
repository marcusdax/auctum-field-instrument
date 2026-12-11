/**
 * Encrypted storage on the device (envelope encryption).
 *
 * Every value is sealed with AES-256-GCM under one device key, with the slot
 * name as associated data so a ciphertext cannot be moved to another slot.
 * Where the key lives decides how strong this is:
 *  - Android app: raw key bytes in the Android Keystore through
 *    @aparajita/capacitor-secure-storage. Data copied off the phone, or out
 *    of a backup, cannot be read without that phone's Keystore.
 *  - Browser (PWA, desk testing): a non-extractable WebCrypto key in
 *    IndexedDB. Script cannot export it, but someone with full access to the
 *    browser profile can still use it. Good against casual reading of
 *    storage, not against a compromised device.
 * See docs/adr/0004-encrypted-device-storage.md.
 */

export interface KeyProvider {
  /** Returns the device key, creating it on first use. */
  getKey(): Promise<CryptoKey>;
  readonly kind: "android-keystore" | "browser-indexeddb" | "memory";
}

export interface BlobStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

type Envelope = { v: 1; alg: "A256GCM"; iv: string; ct: string };

const enc = new TextEncoder();
const dec = new TextDecoder();

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function importRawKey(raw: Uint8Array): Promise<CryptoKey> {
  const copy = new Uint8Array(raw);
  return crypto.subtle.importKey("raw", copy, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function sealValue(key: CryptoKey, slot: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(slot) }, key, enc.encode(JSON.stringify(value))),
  );
  const env: Envelope = { v: 1, alg: "A256GCM", iv: b64(iv), ct: b64(ct) };
  return JSON.stringify(env);
}

export async function openValue<T>(key: CryptoKey, slot: string, sealed: string): Promise<T> {
  const env = JSON.parse(sealed) as Envelope;
  if (env.v !== 1 || env.alg !== "A256GCM") throw new Error(`Unknown vault format ${env.v}/${env.alg}.`);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(env.iv), additionalData: enc.encode(slot) },
    key,
    unb64(env.ct),
  );
  return JSON.parse(dec.decode(plain)) as T;
}

export type ReadResult<T> =
  | { status: "empty" }
  | { status: "ok"; value: T }
  /** The stored value could not be decrypted; it was set aside, not deleted. */
  | { status: "unreadable"; setAsideAs: string; reason: string };

export class Vault {
  private writes: Promise<void> = Promise.resolve();

  constructor(
    private readonly keys: KeyProvider,
    private readonly blobs: BlobStore,
    private readonly prefix = "auctum-vault:",
  ) {}

  get keyKind() {
    return this.keys.kind;
  }

  async read<T>(slot: string): Promise<ReadResult<T>> {
    const name = this.prefix + slot;
    const sealed = await this.blobs.get(name);
    if (sealed === null) return { status: "empty" };
    try {
      return { status: "ok", value: await openValue<T>(await this.keys.getKey(), slot, sealed) };
    } catch (err) {
      // Keep the ciphertext: if the key comes back (restore, wrong profile), the data can still be recovered.
      const setAsideAs = `${name}:unreadable:${Date.now()}`;
      await this.blobs.set(setAsideAs, sealed);
      await this.blobs.remove(name);
      return { status: "unreadable", setAsideAs, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Writes are queued so a later save never lands before an earlier one. */
  write(slot: string, value: unknown): Promise<void> {
    const next = this.writes.then(async () => {
      const sealed = await sealValue(await this.keys.getKey(), slot, value);
      await this.blobs.set(this.prefix + slot, sealed);
    });
    this.writes = next.catch(() => {});
    return next;
  }

  async remove(slot: string): Promise<void> {
    await this.writes;
    await this.blobs.remove(this.prefix + slot);
  }
}

/* ---------- stores used by tests ---------- */

export class MemoryBlobStore implements BlobStore {
  readonly data = new Map<string, string>();
  async get(name: string) {
    return this.data.get(name) ?? null;
  }
  async set(name: string, value: string) {
    this.data.set(name, value);
  }
  async remove(name: string) {
    this.data.delete(name);
  }
}

export class MemoryKeyProvider implements KeyProvider {
  readonly kind = "memory" as const;
  private key: Promise<CryptoKey> | null = null;
  constructor(private readonly raw = crypto.getRandomValues(new Uint8Array(32))) {}
  getKey() {
    this.key ??= importRawKey(this.raw);
    return this.key;
  }
}
