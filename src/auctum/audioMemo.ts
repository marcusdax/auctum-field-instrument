/**
 * Encrypted on-device store and AI analysis client for field audio memos.
 *
 * Only transcripts, summaries, and categorized tags are persisted in the
 * encrypted vault and optionally flushed to Firestore (raw audio stays on
 * the current session or is uploaded once to /api/audio/analyze for transcription).
 */
import { create } from "zustand";
import { deviceVault } from "./deviceVault";

export type AudioTagCategory = "crop" | "eudr" | "labour" | "finance" | "quality" | "location";

export type AudioMemoTag = {
  keyword: string;
  category: AudioTagCategory;
};

export type AudioMemoRecord = {
  memoId: string;
  createdAt: string;
  plotId: string;
  durationSec: number;
  detectedLanguage: string;
  transcript: string;
  summary: string;
  tags: AudioMemoTag[];
  complianceFlags: string[];
  suggestedAction: string;
  syncedToFirestore: boolean;
};

export type AudioAnalysisResponse = {
  transcript: string;
  detectedLanguage: string;
  summary: string;
  tags: AudioMemoTag[];
  complianceFlags: string[];
  suggestedAction: string;
};

const SLOT = "audio-memos";

export function nextMemoId(): string {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => alphabet[b % alphabet.length]).join("");
  return `MEMO-${stamp}-${tail}`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function analyzeAudioMemo(input: {
  audioBase64: string;
  mimeType: string;
  plotId?: string;
  contextNote?: string;
}): Promise<AudioAnalysisResponse> {
  const res = await fetch("/api/audio/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AudioAnalysisResponse> & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Server returned ${res.status}`);
  }
  if (!data.transcript) {
    throw new Error("Audio analysis returned an empty transcript.");
  }
  return {
    transcript: data.transcript,
    detectedLanguage: data.detectedLanguage ?? "unknown",
    summary: data.summary ?? "",
    tags: Array.isArray(data.tags) ? data.tags : [],
    complianceFlags: Array.isArray(data.complianceFlags) ? data.complianceFlags : [],
    suggestedAction: data.suggestedAction ?? "",
  };
}

export const TAG_CATEGORY_LABELS: Record<AudioTagCategory, string> = {
  eudr: "EUDR / Forest",
  crop: "Agronomy",
  quality: "Cup & Moisture",
  labour: "Labour & Safety",
  finance: "Floor & Payment",
  location: "Plot & Region",
};

type AudioMemoStoreState = {
  memos: AudioMemoRecord[];
  status: "loading" | "ready";
  saveError: string | null;
  hydrate: () => Promise<void>;
  addMemo: (memo: AudioMemoRecord) => Promise<boolean>;
  mergeMemos: (items: AudioMemoRecord[]) => Promise<boolean>;
  removeMemosById: (ids: string[]) => Promise<boolean>;
  markSynced: (memoId: string) => Promise<void>;
};

export const useAudioMemos = create<AudioMemoStoreState>((set, get) => {
  const persist = async (memos: AudioMemoRecord[]): Promise<boolean> => {
    try {
      await deviceVault().write(SLOT, { memos });
      if (get().saveError) set({ saveError: null });
      return true;
    } catch (err) {
      set({ saveError: err instanceof Error ? err.message : String(err) });
      return false;
    }
  };

  return {
    memos: [],
    status: "loading",
    saveError: null,
    hydrate: async () => {
      if (get().status === "ready") return;
      try {
        const res = await deviceVault().read<{ memos: AudioMemoRecord[] }>(SLOT);
        const memos = res.status === "ok" && Array.isArray(res.value?.memos) ? res.value.memos : [];
        set({ memos, status: "ready" });
      } catch {
        set({ memos: [], status: "ready" });
      }
    },
    addMemo: async (memo) => {
      const memos = [memo, ...get().memos];
      const ok = await persist(memos);
      if (ok) set({ memos });
      return ok;
    },
    mergeMemos: async (items) => {
      const ids = new Set(items.map((x) => x.memoId));
      const memos = [...items, ...get().memos.filter((m) => !ids.has(m.memoId))];
      const ok = await persist(memos);
      if (ok) set({ memos });
      return ok;
    },
    removeMemosById: async (ids) => {
      const idSet = new Set(ids);
      const memos = get().memos.filter((m) => !idSet.has(m.memoId));
      const ok = await persist(memos);
      if (ok) set({ memos });
      return ok;
    },
    markSynced: async (memoId) => {
      const memos = get().memos.map((m) => (m.memoId === memoId ? { ...m, syncedToFirestore: true } : m));
      const ok = await persist(memos);
      if (ok) set({ memos });
    },
  };
});
