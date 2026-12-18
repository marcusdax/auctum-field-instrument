/**
 * Offline-first sync heartbeat, network latency tracker, and sealed-plot flush queue.
 *
 * Probes GET /api/health to measure real round-trip latency and records the
 * timestamp of the most recent successful contact in localStorage (a timestamp only)
 * so the header indicator remains informative while working offline.
 *
 * Where sealed plots go:
 * - a handset paired with the AUCTUM platform (Connect to AUCTUM) sends them to the
 *   platform's field-sync function, signed with this handset's key (platformSync.ts);
 * - an unpaired handset keeps the earlier path: Google sign-in and Firestore.
 * The queue of plot ids waiting to sync, the pairing token and the signing key live in the
 * encrypted vault (syncQueue.ts, platformSync.ts), never in plain storage.
 */
import { create } from "zustand";
import {
  listCollectorPlotsFromFirestore,
  signInWithGoogle,
  signOutAccount,
  subscribeFirebaseAuth,
  uploadAudioMemoToFirestore,
  uploadCollectorPlotToFirestore,
  type AuthUserSummary,
  type FirestoreAudioMemoInput,
} from "./firebase";
import type { SealedPlot } from "./plotWalk";
import { deviceVault } from "./deviceVault";
import { loadSyncQueue, saveSyncQueue } from "./syncQueue";
import {
  forgetLink,
  heartbeat as platformHeartbeatCall,
  loadLink,
  pairWithPlatform,
  platformPlotPayload,
  saveLink,
  sendPackets,
  type Blocked,
  type InboxMessage,
  type PlatformLink,
} from "./platformSync";
import pkg from "../../package.json";

const LAST_SYNC_KEY = "auctum-last-sync-v1";
const FIELD_SYNC_URL: string | undefined = import.meta.env?.VITE_AUCTUM_FIELD_SYNC_URL || undefined;
const PROBE_TIMEOUT_MS = 4000;
const POLL_INTERVAL_MS = 30_000;
const MIN_FLUSH_PULSE_MS = 750;

function readSavedSyncAt(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_KEY);
    if (!raw) return null;
    const t = Date.parse(raw);
    return Number.isFinite(t) ? raw : null;
  } catch {
    return null;
  }
}

function saveSyncAt(iso: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    // ignore quota errors for non-critical timestamp cache
  }
}

/** Save the queue through the vault; a failed save is shown, never silently dropped. */
function persistQueue(queued: string[], synced: string[]): void {
  void saveSyncQueue(deviceVault(), { queued, synced }).catch((err) => {
    useSyncStatus.setState({ flushError: `Could not save the sync list on this phone: ${err instanceof Error ? err.message : String(err)}` });
  });
}

/** True when sealed plots can be sent right now: paired with AUCTUM, or signed in to Firestore. */
export function canSyncNow(s: Pick<SyncStatusState, "online" | "link" | "revoked" | "authUser">): boolean {
  if (!s.online) return false;
  if (s.link) return !s.revoked;
  return Boolean(s.authUser?.emailVerified);
}

export type SyncStatusState = {
  online: boolean;
  probing: boolean;
  flushing: boolean;
  flushingCount: number;
  lastSyncedAt: string | null;
  lastFlushedAt: string | null;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  flushError: string | null;
  queuedPlotIds: string[];
  syncedPlotIds: string[];
  /** The vault-backed queue and pairing have been loaded. */
  localReady: boolean;
  /** Pairing with the AUCTUM platform (token and key stay in the vault). */
  link: PlatformLink | null;
  revoked: boolean;
  inbox: InboxMessage[];
  pairing: boolean;
  pairError: Blocked | null;
  notice: string | null;
  authReady: boolean;
  authUser: AuthUserSummary | null;
  checkSync: () => Promise<void>;
  setOnline: (online: boolean) => void;
  signIn: () => Promise<AuthUserSummary | null>;
  signOut: () => Promise<void>;
  hydrateLocal: () => Promise<void>;
  pair: (input: string, label: string) => Promise<boolean>;
  unpair: () => Promise<void>;
  platformCheckIn: () => Promise<void>;
  enqueuePlotId: (plotId: string, isDemo?: boolean) => void;
  flushPlots: (plots: SealedPlot[], opts?: { onlyQueued?: boolean }) => Promise<{ uploaded: number; alreadySynced: number; skippedDemo: number }>;
  flushAudioMemoToFirestore: (memo: FirestoreAudioMemoInput) => Promise<"uploaded" | "already_synced" | "queued_local">;
  refreshSyncedFromFirestore: () => Promise<void>;
};

let inflightProbe: Promise<void> | null = null;
let inflightFlush: Promise<{ uploaded: number; alreadySynced: number; skippedDemo: number }> | null = null;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const useSyncStatus = create<SyncStatusState>((set, get) => ({
  online: typeof navigator !== "undefined" ? navigator.onLine : true,
  probing: false,
  flushing: false,
  flushingCount: 0,
  lastSyncedAt: readSavedSyncAt(),
  lastFlushedAt: null,
  latencyMs: null,
  lastCheckedAt: null,
  lastError: null,
  flushError: null,
  queuedPlotIds: [],
  syncedPlotIds: [],
  localReady: false,
  link: null,
  revoked: false,
  inbox: [],
  pairing: false,
  pairError: null,
  notice: null,
  authReady: false,
  authUser: null,

  setOnline: (online) => {
    set({
      online,
      ...(online ? {} : { probing: false, latencyMs: null, lastError: "Device is offline" }),
    });
  },

  checkSync: async () => {
    if (inflightProbe) return inflightProbe;
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      set({
        online: false,
        probing: false,
        latencyMs: null,
        lastCheckedAt: new Date().toISOString(),
        lastError: "Device is offline",
      });
      return;
    }

    inflightProbe = (async () => {
      set({ probing: true });
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
      const t0 = performance.now();
      try {
        const res = await fetch("/api/health", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        const rtt = Math.max(1, Math.round(performance.now() - t0));
        const now = new Date().toISOString();
        if (!res.ok) {
          set({
            online: navigator.onLine,
            probing: false,
            latencyMs: rtt,
            lastCheckedAt: now,
            lastError: `Server returned ${res.status}`,
          });
          return;
        }
        saveSyncAt(now);
        set({
          online: true,
          probing: false,
          lastSyncedAt: now,
          latencyMs: rtt,
          lastCheckedAt: now,
          lastError: null,
        });
      } catch {
        const now = new Date().toISOString();
        set({
          online: typeof navigator !== "undefined" ? navigator.onLine : false,
          probing: false,
          latencyMs: null,
          lastCheckedAt: now,
          lastError: typeof navigator !== "undefined" && !navigator.onLine ? "Device is offline" : "Sync endpoint unreachable",
        });
      } finally {
        window.clearTimeout(timer);
        inflightProbe = null;
      }
    })();

    return inflightProbe;
  },

  hydrateLocal: async () => {
    if (get().localReady) return;
    const vault = deviceVault();
    const q = await loadSyncQueue(vault, {
      get: (k) => window.localStorage.getItem(k),
      remove: (k) => window.localStorage.removeItem(k),
    });
    const link = await loadLink(vault).catch(() => null);
    set((cur) => ({
      // merge with anything queued while loading
      queuedPlotIds: [...new Set([...q.state.queued, ...cur.queuedPlotIds])],
      syncedPlotIds: [...new Set([...q.state.synced, ...cur.syncedPlotIds])],
      link,
      localReady: true,
      notice: q.notice ?? cur.notice,
    }));
  },

  pair: async (input, label) => {
    set({ pairing: true, pairError: null });
    try {
      const r = await pairWithPlatform({ input, label, appVersion: pkg.version, endpoint: FIELD_SYNC_URL });
      if (!r.ok) {
        set({ pairError: r.blocked });
        return false;
      }
      await saveLink(deviceVault(), r.link);
      // Plots already sent to Firestore were never sent to the platform: offer them again.
      const queued = [...new Set([...get().queuedPlotIds, ...get().syncedPlotIds])];
      persistQueue(queued, []);
      set({ link: r.link, revoked: false, inbox: [], queuedPlotIds: queued, syncedPlotIds: [], notice: `Connected to AUCTUM as ${r.link.actorRole}. ${queued.length} sealed plot${queued.length === 1 ? "" : "s"} ready to send.` });
      void get().platformCheckIn();
      return true;
    } catch (err) {
      set({ pairError: { code: "PAIR_SAVE_FAILED", reason: `The pairing could not be saved on this phone: ${err instanceof Error ? err.message : String(err)}`, remedy: "Free some space and pair again with a new code." } });
      return false;
    } finally {
      set({ pairing: false });
    }
  },

  unpair: async () => {
    await forgetLink(deviceVault());
    set({ link: null, revoked: false, inbox: [], notice: "This phone is no longer connected to AUCTUM. Sealed plots stay on the phone." });
  },

  platformCheckIn: async () => {
    const { link, online, revoked } = get();
    if (!link || !online || revoked) return;
    const r = await platformHeartbeatCall(link, { outboxPendingCount: get().queuedPlotIds.length, appVersion: pkg.version });
    if (!r.ok) {
      if (r.revoked) set({ revoked: true, flushError: `${r.blocked.reason} ${r.blocked.remedy}` });
      return;
    }
    const modesChanged = r.allowedModes.join() !== link.allowedModes.join();
    if (modesChanged) {
      const next = { ...link, allowedModes: r.allowedModes };
      await saveLink(deviceVault(), next).catch(() => {});
      set({ link: next });
    }
    if (r.inbox.length) set({ inbox: [...r.inbox, ...get().inbox].slice(0, 20) });
  },

  signIn: async () => {
    set({ flushError: null });
    const user = await signInWithGoogle();
    set({ authUser: user, authReady: true });
    if (user?.emailVerified) {
      void get().refreshSyncedFromFirestore();
    }
    return user;
  },

  signOut: async () => {
    await signOutAccount();
    set({ authUser: null });
  },

  enqueuePlotId: (plotId, isDemo = false) => {
    if (isDemo) return;
    const { queuedPlotIds, syncedPlotIds } = get();
    if (syncedPlotIds.includes(plotId) || queuedPlotIds.includes(plotId)) return;
    const next = [...queuedPlotIds, plotId];
    persistQueue(next, syncedPlotIds);
    set({ queuedPlotIds: next });
  },

  refreshSyncedFromFirestore: async () => {
    const { authUser, online, link } = get();
    if (link || !authUser || !authUser.emailVerified || !online) return;
    try {
      const remote = await listCollectorPlotsFromFirestore(authUser.uid);
      const merged = [...new Set([...get().syncedPlotIds, ...remote.map((r) => r.plotId)])];
      const nextQueue = get().queuedPlotIds.filter((id) => !merged.includes(id));
      persistQueue(nextQueue, merged);
      set({ syncedPlotIds: merged, queuedPlotIds: nextQueue });
    } catch {
      // keep local state intact if offline or blocked
    }
  },

  flushPlots: async (plots, opts) => {
    if (inflightFlush) return inflightFlush;
    const { authUser, online, queuedPlotIds, syncedPlotIds, link, revoked } = get();
    const productionPlots = plots.filter((p) => !p.demo);
    const targets = opts?.onlyQueued
      ? productionPlots.filter((p) => queuedPlotIds.includes(p.plotId) && !syncedPlotIds.includes(p.plotId))
      : productionPlots.filter((p) => !syncedPlotIds.includes(p.plotId));

    if (targets.length === 0) {
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    if (!online) {
      const mergedQueue = [...new Set([...queuedPlotIds, ...targets.map((p) => p.plotId)])];
      persistQueue(mergedQueue, syncedPlotIds);
      set({ queuedPlotIds: mergedQueue, flushError: "Offline: sealed plots are queued on the phone and will send when online." });
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    if (link) {
      if (revoked) {
        set({ flushError: "The desk revoked this phone, so nothing was sent. Plots stay on the phone; ask the desk for a new pairing code." });
        return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
      }
      inflightFlush = (async () => {
        const started = performance.now();
        set({ flushing: true, flushingCount: targets.length, flushError: null });
        try {
          const r = await sendPackets(
            link,
            targets.map((p) => ({ idempotencyKey: p.plotId, kind: "plot_walk" as const, capturedAt: p.sealedAt, payload: platformPlotPayload(p), merkleRoot: p.merkleRoot })),
          );
          const elapsed = performance.now() - started;
          if (elapsed < MIN_FLUSH_PULSE_MS) await delay(MIN_FLUSH_PULSE_MS - elapsed);
          if (!r.ok) {
            const mergedQueue = [...new Set([...get().queuedPlotIds, ...targets.map((p) => p.plotId)])];
            persistQueue(mergedQueue, get().syncedPlotIds);
            set({ queuedPlotIds: mergedQueue, revoked: r.revoked || get().revoked, flushing: false, flushingCount: 0, flushError: `${r.blocked.reason} ${r.blocked.remedy}` });
            return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
          }
          const accepted = r.results.filter((x) => x.status === "accepted").map((x) => x.idempotencyKey as string);
          const replayed = r.results.filter((x) => x.status === "replayed").map((x) => x.idempotencyKey as string);
          const rejected = r.results.filter((x) => x.status === "rejected");
          const nextSynced = [...new Set([...get().syncedPlotIds, ...accepted, ...replayed])];
          const nextQueue = [...new Set([...get().queuedPlotIds, ...targets.map((p) => p.plotId)])].filter((id) => !nextSynced.includes(id));
          const now = new Date().toISOString();
          persistQueue(nextQueue, nextSynced);
          saveSyncAt(now);
          const first = rejected[0] as (Blocked & { idempotencyKey: string | null }) | undefined;
          set({
            syncedPlotIds: nextSynced,
            queuedPlotIds: nextQueue,
            lastSyncedAt: now,
            lastFlushedAt: now,
            flushing: false,
            flushingCount: 0,
            flushError: first ? `${rejected.length} plot${rejected.length === 1 ? "" : "s"} not accepted (${first.idempotencyKey}): ${first.reason} ${first.remedy}` : null,
          });
          return { uploaded: accepted.length, alreadySynced: replayed.length, skippedDemo: plots.length - productionPlots.length };
        } finally {
          inflightFlush = null;
        }
      })();
      return inflightFlush;
    }

    if (!authUser) {
      const mergedQueue = [...new Set([...queuedPlotIds, ...targets.map((p) => p.plotId)])];
      persistQueue(mergedQueue, syncedPlotIds);
      set({ queuedPlotIds: mergedQueue, flushError: "Connect this phone to AUCTUM (or sign in with Google) to send sealed plots." });
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    if (!authUser.emailVerified) {
      set({ flushError: "Google account email must be verified before writing to Firestore." });
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    inflightFlush = (async () => {
      const started = performance.now();
      set({ flushing: true, flushingCount: targets.length, flushError: null });
      let uploaded = 0;
      let alreadySynced = 0;
      const syncedNow: string[] = [];

      try {
        for (const plot of targets) {
          const res = await uploadCollectorPlotToFirestore(authUser.uid, plot);
          if (res.status === "uploaded") {
            uploaded++;
            syncedNow.push(plot.plotId);
          } else if (res.status === "already_synced") {
            alreadySynced++;
            syncedNow.push(plot.plotId);
          }
        }

        const elapsed = performance.now() - started;
        if (elapsed < MIN_FLUSH_PULSE_MS) {
          await delay(MIN_FLUSH_PULSE_MS - elapsed);
        }

        const nextSynced = [...new Set([...get().syncedPlotIds, ...syncedNow])];
        const nextQueue = get().queuedPlotIds.filter((id) => !nextSynced.includes(id));
        const now = new Date().toISOString();
        persistQueue(nextQueue, nextSynced);
        saveSyncAt(now);

        set({
          syncedPlotIds: nextSynced,
          queuedPlotIds: nextQueue,
          lastSyncedAt: now,
          lastFlushedAt: now,
          flushing: false,
          flushingCount: 0,
          flushError: null,
        });
        return { uploaded, alreadySynced, skippedDemo: plots.length - productionPlots.length };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        set({
          flushing: false,
          flushingCount: 0,
          flushError: `Firestore flush failed: ${message}`,
        });
        throw err;
      } finally {
        inflightFlush = null;
      }
    })();

    return inflightFlush;
  },

  flushAudioMemoToFirestore: async (memo) => {
    const { authUser, online } = get();
    if (!online || !authUser || !authUser.emailVerified) {
      return "queued_local";
    }
    const started = performance.now();
    set({ flushing: true, flushingCount: Math.max(1, get().flushingCount), flushError: null });
    try {
      const res = await uploadAudioMemoToFirestore(authUser.uid, memo);
      const elapsed = performance.now() - started;
      if (elapsed < MIN_FLUSH_PULSE_MS) {
        await delay(MIN_FLUSH_PULSE_MS - elapsed);
      }
      const now = new Date().toISOString();
      saveSyncAt(now);
      set({ flushing: false, flushingCount: 0, lastSyncedAt: now, lastFlushedAt: now });
      return res.status;
    } catch (err) {
      set({
        flushing: false,
        flushingCount: 0,
        flushError: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },
}));

/** Subscribe to browser online/offline events, visibility-aware latency polling, and Firebase Auth. */
export function initSyncMonitor(): () => void {
  if (typeof window === "undefined") return () => {};
  const store = useSyncStatus.getState();

  const unsubAuth = subscribeFirebaseAuth((user) => {
    useSyncStatus.setState({ authUser: user, authReady: true });
    if (user?.emailVerified && useSyncStatus.getState().online && !useSyncStatus.getState().link) {
      void useSyncStatus.getState().refreshSyncedFromFirestore();
    }
  });

  const onOnline = () => {
    useSyncStatus.getState().setOnline(true);
    void useSyncStatus.getState().checkSync();
  };
  const onOffline = () => {
    useSyncStatus.getState().setOnline(false);
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") {
      void useSyncStatus.getState().checkSync();
    }
  };

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);

  void store.hydrateLocal().then(() => useSyncStatus.getState().platformCheckIn());
  void store.checkSync();
  const interval = window.setInterval(() => {
    if (document.visibilityState === "visible") {
      void useSyncStatus.getState().checkSync();
      void useSyncStatus.getState().platformCheckIn();
    }
  }, POLL_INTERVAL_MS);

  return () => {
    unsubAuth();
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    window.clearInterval(interval);
  };
}
