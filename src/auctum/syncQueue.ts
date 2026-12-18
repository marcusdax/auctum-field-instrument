/**
 * The sync outbox: which sealed plots still need to reach the platform and which already did.
 * Kept in the encrypted vault like every other field record. Versions up to 0.8 kept these two
 * lists in plain localStorage; they are moved into the vault once and the plain copies deleted.
 */
import type { Vault } from "./vault";

export const QUEUE_SLOT = "sync-queue";
export const LEGACY_OUTBOX_KEY = "auctum-sync-outbox-v1";
export const LEGACY_SYNCED_KEY = "auctum-synced-plots-v1";

export type SyncQueueState = { queued: string[]; synced: string[] };

export type PlaintextAccess = {
  get(key: string): string | null;
  remove(key: string): void;
};

const empty = (): SyncQueueState => ({ queued: [], synced: [] });

function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length <= 96))] : [];
  } catch {
    return [];
  }
}

function clean(s: Partial<SyncQueueState> | null | undefined): SyncQueueState {
  const ids = (xs: unknown) => (Array.isArray(xs) ? [...new Set(xs.filter((x): x is string => typeof x === "string"))] : []);
  return { queued: ids(s?.queued), synced: ids(s?.synced) };
}

export async function loadSyncQueue(vault: Vault, plaintext: PlaintextAccess): Promise<{ state: SyncQueueState; notice: string | null }> {
  const r = await vault.read<SyncQueueState>(QUEUE_SLOT);
  if (r.status === "ok") {
    plaintext.remove(LEGACY_OUTBOX_KEY);
    plaintext.remove(LEGACY_SYNCED_KEY);
    return { state: clean(r.value), notice: null };
  }
  if (r.status === "unreadable") {
    return {
      state: empty(),
      notice: "The list of plots waiting to sync could not be unlocked, so it was kept aside, not deleted. Your plots are safe; they will be offered for sync again.",
    };
  }
  const migrated = { queued: parseIds(plaintext.get(LEGACY_OUTBOX_KEY)), synced: parseIds(plaintext.get(LEGACY_SYNCED_KEY)) };
  if (migrated.queued.length || migrated.synced.length) {
    await vault.write(QUEUE_SLOT, migrated);
    const check = await vault.read<SyncQueueState>(QUEUE_SLOT);
    if (check.status !== "ok") return { state: migrated, notice: null }; // keep the plain copy until a write sticks
  }
  plaintext.remove(LEGACY_OUTBOX_KEY);
  plaintext.remove(LEGACY_SYNCED_KEY);
  return { state: migrated, notice: null };
}

export function saveSyncQueue(vault: Vault, state: SyncQueueState): Promise<void> {
  return vault.write(QUEUE_SLOT, clean(state));
}
