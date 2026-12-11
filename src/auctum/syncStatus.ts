/**
 * Offline-first sync heartbeat, network latency tracker, and Firestore packet flush queue.
 *
 * Probes GET /api/health to measure real round-trip latency and records the
 * timestamp of the most recent successful contact in localStorage so the header
 * indicator remains informative while working offline. Also coordinates
 * background packet synchronization to Firestore with active flushing state
 * for pulsing header feedback.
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

const LAST_SYNC_KEY = "auctum-last-sync-v1";
const OUTBOX_KEY = "auctum-sync-outbox-v1";
const SYNCED_KEY = "auctum-synced-plots-v1";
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

function readIdList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveIdList(key: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify([...new Set(ids)]));
  } catch {
    // ignore storage quota errors
  }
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
  authReady: boolean;
  authUser: AuthUserSummary | null;
  checkSync: () => Promise<void>;
  setOnline: (online: boolean) => void;
  signIn: () => Promise<AuthUserSummary | null>;
  signOut: () => Promise<void>;
  enqueuePlotId: (plotId: string, isDemo?: boolean) => void;
  flushPlotsToFirestore: (plots: SealedPlot[], opts?: { onlyQueued?: boolean }) => Promise<{ uploaded: number; alreadySynced: number; skippedDemo: number }>;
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
  queuedPlotIds: readIdList(OUTBOX_KEY),
  syncedPlotIds: readIdList(SYNCED_KEY),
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
    saveIdList(OUTBOX_KEY, next);
    set({ queuedPlotIds: next });
  },

  refreshSyncedFromFirestore: async () => {
    const { authUser, online } = get();
    if (!authUser || !authUser.emailVerified || !online) return;
    try {
      const remote = await listCollectorPlotsFromFirestore(authUser.uid);
      const merged = [...new Set([...get().syncedPlotIds, ...remote.map((r) => r.plotId)])];
      const nextQueue = get().queuedPlotIds.filter((id) => !merged.includes(id));
      saveIdList(SYNCED_KEY, merged);
      saveIdList(OUTBOX_KEY, nextQueue);
      set({ syncedPlotIds: merged, queuedPlotIds: nextQueue });
    } catch {
      // keep local state intact if offline or blocked
    }
  },

  flushPlotsToFirestore: async (plots, opts) => {
    if (inflightFlush) return inflightFlush;
    const { authUser, online, queuedPlotIds, syncedPlotIds } = get();
    const productionPlots = plots.filter((p) => !p.demo);
    const targets = opts?.onlyQueued
      ? productionPlots.filter((p) => queuedPlotIds.includes(p.plotId) && !syncedPlotIds.includes(p.plotId))
      : productionPlots.filter((p) => !syncedPlotIds.includes(p.plotId));

    if (targets.length === 0) {
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    if (!online) {
      const mergedQueue = [...new Set([...queuedPlotIds, ...targets.map((p) => p.plotId)])];
      saveIdList(OUTBOX_KEY, mergedQueue);
      set({ queuedPlotIds: mergedQueue, flushError: "Offline: sealed plots queued locally and will flush when online." });
      return { uploaded: 0, alreadySynced: 0, skippedDemo: plots.length - productionPlots.length };
    }

    if (!authUser) {
      const mergedQueue = [...new Set([...queuedPlotIds, ...targets.map((p) => p.plotId)])];
      saveIdList(OUTBOX_KEY, mergedQueue);
      set({ queuedPlotIds: mergedQueue, flushError: "Sign in with Google to flush sealed packets to Firestore." });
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
        saveIdList(SYNCED_KEY, nextSynced);
        saveIdList(OUTBOX_KEY, nextQueue);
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
    if (user?.emailVerified && useSyncStatus.getState().online) {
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

  void store.checkSync();
  const interval = window.setInterval(() => {
    if (document.visibilityState === "visible") {
      void useSyncStatus.getState().checkSync();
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
