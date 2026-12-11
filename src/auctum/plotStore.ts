/**
 * Device-side store for Plot Walk: the walk in progress and sealed plots
 * waiting to sync. Everything is saved through the encrypted vault
 * (src/auctum/vault.ts); nothing about a plot is kept in plain storage.
 */
import { create } from "zustand";
import { deviceVault } from "./deviceVault";
import { loadPlotState, SLOT, type PlotState } from "./plotPersistence";
import { useSyncStatus } from "./syncStatus";
import { newDraft, type PlotDraft, type SealedPlot } from "./plotWalk";

export function nextPlotId(): string {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => alphabet[b % alphabet.length]).join("");
  return `PLOT-${stamp}-${tail}`;
}

type Status = "loading" | "ready";

type PlotWalkState = PlotState & {
  status: Status;
  notice: string | null;
  saveError: string | null;
  storage: string;
  hydrate: () => Promise<void>;
  setDraft: (d: PlotDraft) => void;
  addSealed: (s: SealedPlot) => Promise<boolean>;
  mergePlots: (items: SealedPlot[]) => Promise<boolean>;
  removePlotsById: (ids: string[]) => Promise<boolean>;
  resetDraft: () => void;
  dismissNotice: () => void;
};

export const usePlotWalk = create<PlotWalkState>((set, get) => {
  const persist = async (state: PlotState): Promise<boolean> => {
    try {
      await deviceVault().write(SLOT, state);
      if (get().saveError) set({ saveError: null });
      return true;
    } catch (err) {
      set({ saveError: `Could not save on this phone: ${err instanceof Error ? err.message : String(err)}. Free some space and try again.` });
      return false;
    }
  };

  return {
    draft: newDraft(nextPlotId()),
    sealed: [],
    status: "loading",
    notice: null,
    saveError: null,
    storage: "",
    hydrate: async () => {
      if (get().status === "ready") return;
      const v = deviceVault();
      const out = await loadPlotState(
        v,
        { get: (k) => window.localStorage.getItem(k), remove: (k) => window.localStorage.removeItem(k) },
        nextPlotId,
      );
      set({
        ...out.state,
        notice: out.notice,
        status: "ready",
        storage: v.keyKind === "android-keystore" ? "Encrypted, key in Android Keystore" : "Encrypted in this browser",
      });
    },
    setDraft: (draft) => {
      set({ draft });
      void persist({ draft, sealed: get().sealed });
    },
    addSealed: async (s) => {
      const sealed = [s, ...get().sealed];
      const draft = newDraft(nextPlotId());
      const ok = await persist({ draft, sealed });
      if (ok) {
        set({ sealed, draft, notice: `Sealed and saved ${s.plotId}. Ready for the next plot.` });
        if (!s.demo) {
          const sync = useSyncStatus.getState();
          sync.enqueuePlotId(s.plotId, s.demo);
          if (sync.online && sync.authUser?.emailVerified) {
            void sync.flushPlotsToFirestore(sealed, { onlyQueued: true }).catch(() => {});
          }
        }
      }
      return ok;
    },
    mergePlots: async (items) => {
      const ids = new Set(items.map((x) => x.plotId));
      const kept = get().sealed.filter((s) => !ids.has(s.plotId));
      const sealed = [...items, ...kept];
      const ok = await persist({ draft: get().draft, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    removePlotsById: async (ids) => {
      const idSet = new Set(ids);
      const sealed = get().sealed.filter((s) => !idSet.has(s.plotId));
      const ok = await persist({ draft: get().draft, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    resetDraft: () => {
      const draft = newDraft(nextPlotId());
      set({ draft });
      void persist({ draft, sealed: get().sealed });
    },
    dismissNotice: () => set({ notice: null }),
  };
});
