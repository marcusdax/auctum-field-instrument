/** Device store for Intake QC: the tray being graded and sealed lots, encrypted. */
import { create } from "zustand";
import { deviceVault } from "./deviceVault";
import type { DefectId, SealedIntake } from "./intakeQc";

export type IntakeForm = {
  lotId: string;
  collectorRef: string;
  qcRef: string;
  plotIds: string[];
  bags: string;
  grossKg: string;
  tarePerBagKg: string;
  statedNetKg: string;
  moisturePct: string;
  sampleG: string;
  counts: Partial<Record<DefectId, number>>;
  retainedSampleRef: string;
  photo: { sha256: string; width: number; height: number; bytes: number } | null;
};

export const emptyForm = (qcRef = ""): IntakeForm => ({
  lotId: "",
  collectorRef: "",
  qcRef,
  plotIds: [],
  bags: "",
  grossKg: "",
  tarePerBagKg: "0.5",
  statedNetKg: "",
  moisturePct: "",
  sampleG: "350",
  counts: {},
  retainedSampleRef: "",
  photo: null,
});

const SLOT = "intake-qc";
type Saved = { form: IntakeForm; sealed: SealedIntake[] };

type State = Saved & {
  status: "loading" | "ready";
  notice: string | null;
  saveError: string | null;
  hydrate: () => Promise<void>;
  setForm: (f: IntakeForm) => void;
  addSealed: (s: SealedIntake) => Promise<boolean>;
  mergeIntakes: (items: SealedIntake[]) => Promise<boolean>;
  removeIntakesById: (ids: string[]) => Promise<boolean>;
  dismissNotice: () => void;
};

export const useIntake = create<State>((set, get) => {
  const persist = async (s: Saved) => {
    try {
      await deviceVault().write(SLOT, s);
      if (get().saveError) set({ saveError: null });
      return true;
    } catch (err) {
      set({ saveError: `Could not save on this phone: ${err instanceof Error ? err.message : String(err)}.` });
      return false;
    }
  };
  return {
    form: emptyForm(),
    sealed: [],
    status: "loading",
    notice: null,
    saveError: null,
    hydrate: async () => {
      if (get().status === "ready") return;
      const r = await deviceVault().read<Saved>(SLOT);
      if (r.status === "ok") set({ ...r.value, status: "ready" });
      else
        set({
          status: "ready",
          notice: r.status === "unreadable" ? "Saved intake records could not be unlocked; they were kept aside. Contact your AUCTUM coordinator." : null,
        });
    },
    setForm: (form) => {
      set({ form });
      void persist({ form, sealed: get().sealed });
    },
    addSealed: async (s) => {
      const sealed = [s, ...get().sealed];
      const form = emptyForm(get().form.qcRef);
      const ok = await persist({ form, sealed });
      if (ok) set({ sealed, form, notice: `Sealed and saved ${s.lotId}: ${s.grade}.` });
      return ok;
    },
    mergeIntakes: async (items) => {
      const ids = new Set(items.map((x) => x.lotId));
      const sealed = [...items, ...get().sealed.filter((i) => !ids.has(i.lotId))];
      const ok = await persist({ form: get().form, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    removeIntakesById: async (ids) => {
      const idSet = new Set(ids);
      const sealed = get().sealed.filter((i) => !idSet.has(i.lotId));
      const ok = await persist({ form: get().form, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    dismissNotice: () => set({ notice: null }),
  };
});
