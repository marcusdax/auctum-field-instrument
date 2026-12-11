/**
 * Device-side store for Plot Walk: the walk in progress and sealed plots
 * waiting to sync. Kept apart from the inherited Fieldwright store.
 *
 * localStorage is not encrypted. On Android this moves to an encrypted
 * SQLite plugin (docs/PLAN.md slice 3); until then the store holds no names
 * or phone numbers, only register codes.
 */
import { create } from "zustand";
import { newDraft, type PlotDraft, type SealedPlot } from "./plotWalk";

const KEY = "auctum-plot-walk-v1";

type Saved = { draft: PlotDraft; sealed: SealedPlot[] };

function load(): Saved {
  const fresh = { draft: newDraft(nextPlotId()), sealed: [] };
  if (typeof window === "undefined") return fresh;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : fresh;
  } catch {
    return fresh;
  }
}

function save(s: Saved) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full: the walk stays in memory; the screen warns when sealing fails to persist.
  }
}

export function nextPlotId(): string {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  const tail = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PLOT-${stamp}-${tail}`;
}

type PlotWalkState = Saved & {
  setDraft: (d: PlotDraft) => void;
  addSealed: (s: SealedPlot) => void;
  resetDraft: () => void;
};

export const usePlotWalk = create<PlotWalkState>((set, get) => ({
  ...load(),
  setDraft: (draft) => {
    set({ draft });
    save({ draft, sealed: get().sealed });
  },
  addSealed: (s) => {
    const sealed = [s, ...get().sealed];
    const draft = newDraft(nextPlotId());
    set({ sealed, draft });
    save({ draft, sealed });
  },
  resetDraft: () => {
    const draft = newDraft(nextPlotId());
    set({ draft });
    save({ draft, sealed: get().sealed });
  },
}));
