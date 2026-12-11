/** Device store for Origin Audit: the audit in progress and sealed audits, encrypted. */
import { create } from "zustand";
import { deviceVault } from "./deviceVault";
import { newAudit, type AuditDraft, type SealedAudit } from "./originAudit";

export function nextAuditId(): string {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => alphabet[b % alphabet.length]).join("");
  return `AUD-${stamp}-${tail}`;
}

const SLOT = "origin-audit";
type Saved = { draft: AuditDraft; sealed: SealedAudit[] };

type State = Saved & {
  status: "loading" | "ready";
  notice: string | null;
  saveError: string | null;
  hydrate: () => Promise<void>;
  setDraft: (d: AuditDraft) => void;
  addSealed: (s: SealedAudit) => Promise<boolean>;
  mergeAudits: (items: SealedAudit[]) => Promise<boolean>;
  removeAuditsById: (ids: string[]) => Promise<boolean>;
  discard: () => void;
  dismissNotice: () => void;
};

export const useAudit = create<State>((set, get) => {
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
    draft: newAudit(nextAuditId()),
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
          notice: r.status === "unreadable" ? "Saved audits could not be unlocked; they were kept aside. Contact your AUCTUM coordinator." : null,
        });
    },
    setDraft: (draft) => {
      set({ draft });
      void persist({ draft, sealed: get().sealed });
    },
    addSealed: async (s) => {
      const sealed = [s, ...get().sealed];
      const draft = { ...newAudit(nextAuditId()), auditorRef: get().draft.auditorRef };
      const ok = await persist({ draft, sealed });
      if (ok) set({ sealed, draft, notice: `Sealed and saved ${s.auditId}: ${s.outcome}.` });
      return ok;
    },
    mergeAudits: async (items) => {
      const ids = new Set(items.map((x) => x.auditId));
      const sealed = [...items, ...get().sealed.filter((a) => !ids.has(a.auditId))];
      const ok = await persist({ draft: get().draft, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    removeAuditsById: async (ids) => {
      const idSet = new Set(ids);
      const sealed = get().sealed.filter((a) => !idSet.has(a.auditId));
      const ok = await persist({ draft: get().draft, sealed });
      if (ok) set({ sealed });
      return ok;
    },
    discard: () => {
      const draft = { ...newAudit(nextAuditId()), auditorRef: get().draft.auditorRef };
      set({ draft });
      void persist({ draft, sealed: get().sealed });
    },
    dismissNotice: () => set({ notice: null }),
  };
});
