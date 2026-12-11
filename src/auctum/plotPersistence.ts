/**
 * Loading and saving Plot Walk state through the encrypted vault, including
 * the one-time move of v0.2 plaintext data into the vault.
 */
import type { Vault } from "./vault";
import { newDraft, type PlotDraft, type SealedPlot } from "./plotWalk";

export const SLOT = "plot-walk";
export const LEGACY_PLAINTEXT_KEY = "auctum-plot-walk-v1";

export type PlotState = { draft: PlotDraft; sealed: SealedPlot[] };

export type LoadOutcome = {
  state: PlotState;
  /** Shown to the collector when something needs their attention. */
  notice: string | null;
};

export type PlaintextAccess = {
  get(key: string): string | null;
  remove(key: string): void;
};

export async function loadPlotState(vault: Vault, plaintext: PlaintextAccess, freshId: () => string): Promise<LoadOutcome> {
  const fresh: PlotState = { draft: newDraft(freshId()), sealed: [] };
  const r = await vault.read<PlotState>(SLOT);

  if (r.status === "ok") {
    // A leftover plaintext copy must not outlive a successful vault read.
    plaintext.remove(LEGACY_PLAINTEXT_KEY);
    return { state: r.value, notice: null };
  }

  if (r.status === "unreadable") {
    return {
      state: fresh,
      notice:
        "Saved plots on this phone could not be unlocked (the phone's security key changed, for example after a reset or reinstall). " +
        "They were kept aside, not deleted. Contact your AUCTUM coordinator before mapping more plots.",
    };
  }

  const legacy = plaintext.get(LEGACY_PLAINTEXT_KEY);
  if (legacy) {
    try {
      const state = JSON.parse(legacy) as PlotState;
      await vault.write(SLOT, state);
      const check = await vault.read<PlotState>(SLOT);
      if (check.status !== "ok") throw new Error("verification read failed");
      plaintext.remove(LEGACY_PLAINTEXT_KEY);
      const n = state.sealed.length;
      return { state, notice: n > 0 ? `Moved ${n} saved ${n === 1 ? "plot" : "plots"} into encrypted storage.` : null };
    } catch {
      return {
        state: fresh,
        notice: "Older saved plots could not be moved into encrypted storage. They are still on the phone; contact your AUCTUM coordinator.",
      };
    }
  }

  return { state: fresh, notice: null };
}
