/**
 * Device-specific key and blob stores for the vault. Kept apart from vault.ts
 * so the crypto can be tested in node without Capacitor or a browser.
 */
import { Capacitor } from "@capacitor/core";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { importRawKey, Vault, type BlobStore, type KeyProvider } from "./vault";

const KEY_NAME = "vault-key-v1";

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Android: raw key bytes held by the Android Keystore. */
class AndroidKeystoreKeys implements KeyProvider {
  readonly kind = "android-keystore" as const;
  private key: Promise<CryptoKey> | null = null;

  getKey() {
    this.key ??= (async () => {
      await SecureStorage.setKeyPrefix("auctum_");
      const stored = await SecureStorage.get(KEY_NAME, false);
      if (typeof stored === "string" && stored.length > 0) return importRawKey(unb64(stored));
      const raw = crypto.getRandomValues(new Uint8Array(32));
      await SecureStorage.set(KEY_NAME, b64(raw), false);
      const key = await importRawKey(raw);
      raw.fill(0);
      return key;
    })();
    return this.key;
  }
}

/** Browser: a non-extractable key kept in IndexedDB. */
class BrowserIndexedDbKeys implements KeyProvider {
  readonly kind = "browser-indexeddb" as const;
  private key: Promise<CryptoKey> | null = null;

  private db(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("auctum-keys", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("keys");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  getKey() {
    this.key ??= (async () => {
      const db = await this.db();
      const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
        const r = db.transaction("keys").objectStore("keys").get(KEY_NAME);
        r.onsuccess = () => resolve(r.result as CryptoKey | undefined);
        r.onerror = () => reject(r.error);
      });
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("keys", "readwrite");
        tx.objectStore("keys").put(key, KEY_NAME);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return key;
    })();
    return this.key;
  }
}

class LocalStorageBlobs implements BlobStore {
  async get(name: string) {
    return window.localStorage.getItem(name);
  }
  async set(name: string, value: string) {
    window.localStorage.setItem(name, value);
  }
  async remove(name: string) {
    window.localStorage.removeItem(name);
  }
}

/** Photos are too large for localStorage; they go to IndexedDB, still encrypted by the vault. */
class IndexedDbBlobs implements BlobStore {
  private dbp: Promise<IDBDatabase> | null = null;
  private db() {
    this.dbp ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("auctum-blobs", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("blobs");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbp;
  }
  private async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("blobs", mode);
      const r = f(tx.objectStore("blobs"));
      tx.oncomplete = () => resolve(r.result);
      tx.onerror = () => reject(tx.error ?? new Error("Storage write failed"));
    });
  }
  async get(name: string) {
    return ((await this.run("readonly", (s) => s.get(name))) as string | undefined) ?? null;
  }
  async set(name: string, value: string) {
    await this.run("readwrite", (s) => s.put(value, name));
  }
  async remove(name: string) {
    await this.run("readwrite", (s) => s.delete(name));
  }
}

let keys: KeyProvider | null = null;
const deviceKeys = () => (keys ??= Capacitor.isNativePlatform() ? new AndroidKeystoreKeys() : new BrowserIndexedDbKeys());

let vault: Vault | null = null;
let photos: Vault | null = null;

export function deviceVault(): Vault {
  vault ??= new Vault(deviceKeys(), new LocalStorageBlobs());
  return vault;
}

/** Same device key, separate store for large binaries. */
export function photoVault(): Vault {
  photos ??= new Vault(deviceKeys(), new IndexedDbBlobs(), "auctum-photo:");
  return photos;
}
