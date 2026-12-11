/**
 * A small encrypted store for one field mode: the form in progress plus the
 * records sealed on this phone. Used by Payment Attest and Container.
 */
import { create } from "zustand";
import { deviceVault } from "./deviceVault";

type Saved<D, S> = { draft: D; sealed: S[] };

export type SealedStoreState<D, S> = Saved<D, S> & {
  status: "loading" | "ready";
  notice: string | null;
  saveError: string | null;
  hydrate: () => Promise<void>;
  setDraft: (d: D) => void;
  addSealed: (s: S, nextDraft: D, notice: string) => Promise<boolean>;
  dismissNotice: () => void;
};

export function makeSealedStore<D, S>(slot: string, emptyDraft: () => D) {
  return create<SealedStoreState<D, S>>((set, get) => {
    const persist = async (s: Saved<D, S>) => {
      try {
        await deviceVault().write(slot, s);
        if (get().saveError) set({ saveError: null });
        return true;
      } catch (err) {
        set({ saveError: `Could not save on this phone: ${err instanceof Error ? err.message : String(err)}.` });
        return false;
      }
    };
    return {
      draft: emptyDraft(),
      sealed: [],
      status: "loading",
      notice: null,
      saveError: null,
      hydrate: async () => {
        if (get().status === "ready") return;
        const r = await deviceVault().read<Saved<D, S>>(slot);
        if (r.status === "ok") set({ ...r.value, status: "ready" });
        else
          set({
            status: "ready",
            notice: r.status === "unreadable" ? "Saved records could not be unlocked; they were kept aside. Contact your AUCTUM coordinator." : null,
          });
      },
      setDraft: (draft) => {
        set({ draft });
        void persist({ draft, sealed: get().sealed });
      },
      addSealed: async (s, nextDraft, notice) => {
        const sealed = [s, ...get().sealed];
        const ok = await persist({ draft: nextDraft, sealed });
        if (ok) set({ sealed, draft: nextDraft, notice });
        return ok;
      },
      dismissNotice: () => set({ notice: null }),
    };
  });
}
