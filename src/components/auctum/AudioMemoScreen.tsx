import { useEffect, useMemo, useRef, useState } from "react";
import { CloudUpload, Download, Mic, RefreshCw, ShieldAlert, Square, Upload } from "lucide-react";
import {
  analyzeAudioMemo,
  blobToBase64,
  nextMemoId,
  TAG_CATEGORY_LABELS,
  useAudioMemos,
  type AudioMemoRecord,
  type AudioTagCategory,
} from "@/auctum/audioMemo";
import { usePlotWalk } from "@/auctum/plotStore";
import { useSyncStatus } from "@/auctum/syncStatus";
import { downloadTextFile } from "@/field/chain";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";

const CATEGORY_ACCENT: Record<AudioTagCategory, string> = {
  eudr: "border-oxblood/50 text-oxblood",
  crop: "border-verified/50 text-verified",
  quality: "border-teal/50 text-teal",
  labour: "border-review/50 text-review",
  finance: "border-gold/50 text-gold",
  location: "border-line-strong text-ink",
};

export function AudioMemoScreen() {
  const plots = usePlotWalk();
  const memos = useAudioMemos();
  const sync = useSyncStatus();

  useEffect(() => {
    void plots.hydrate();
    void memos.hydrate();
  }, [plots.hydrate, memos.hydrate]);

  const [selectedPlotId, setSelectedPlotId] = useState("");
  const [contextNote, setContextNote] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioName, setAudioName] = useState<string>("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<AudioTagCategory | "all">("all");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const durationRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        for (const t of streamRef.current.getTracks()) t.stop();
      }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const replaceAudioSelection = (blob: Blob, label: string, durationSec: number) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    durationRef.current = durationSec;
    setAudioBlob(blob);
    setAudioName(label);
    setAudioUrl(URL.createObjectURL(blob));
  };

  const startRecording = async () => {
    setError(null);
    setNotice(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Live microphone recording is not supported in this browser. Upload an audio file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
        .find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      setRecordSeconds(0);
      durationRef.current = 0;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        for (const t of stream.getTracks()) t.stop();
        streamRef.current = null;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        const secs = Math.max(1, durationRef.current);
        replaceAudioSelection(blob, `Field voice capture (${secs} s)`, secs);
        setRecording(false);
      };

      recorder.start(250);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        durationRef.current += 1;
        setRecordSeconds(durationRef.current);
      }, 1000);
    } catch (err) {
      setError(`Could not access microphone: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    replaceAudioSelection(file, file.name, 0);
  };

  const runAnalysis = async () => {
    if (!audioBlob) return;
    setError(null);
    setNotice(null);
    if (!sync.online) {
      setError("AI transcription requires connectivity. Record your note on-device or reconnect before analyzing.");
      return;
    }
    setAnalyzing(true);
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const mimeType = audioBlob.type || "audio/webm";
      const result = await analyzeAudioMemo({
        audioBase64,
        mimeType,
        plotId: selectedPlotId,
        contextNote,
      });

      const memoId = nextMemoId();
      const record: AudioMemoRecord = {
        memoId,
        createdAt: new Date().toISOString(),
        plotId: selectedPlotId,
        durationSec: durationRef.current,
        detectedLanguage: result.detectedLanguage,
        transcript: result.transcript,
        summary: result.summary,
        tags: result.tags,
        complianceFlags: result.complianceFlags,
        suggestedAction: result.suggestedAction,
        syncedToFirestore: false,
      };

      const saved = await memos.addMemo(record);
      if (!saved) {
        setError("Analyzed memo, but could not save to the encrypted device vault.");
        return;
      }

      if (sync.authUser?.emailVerified) {
        try {
          const cloudStatus = await sync.flushAudioMemoToFirestore({
            memoId: record.memoId,
            plotId: record.plotId,
            detectedLanguage: record.detectedLanguage,
            transcript: record.transcript,
            summary: record.summary,
            tags: record.tags,
            complianceFlags: record.complianceFlags,
            suggestedAction: record.suggestedAction,
          });
          if (cloudStatus === "uploaded" || cloudStatus === "already_synced") {
            await memos.markSynced(record.memoId);
            setNotice(`Transcribed, tagged (${record.tags.length} keywords), saved locally, and synced ${record.memoId} to Firestore.`);
          } else {
            setNotice(`Transcribed and saved ${record.memoId} to the device vault.`);
          }
        } catch (cloudErr) {
          setNotice(`Saved ${record.memoId} to the device vault (Firestore sync deferred: ${cloudErr instanceof Error ? cloudErr.message : String(cloudErr)}).`);
        }
      } else {
        setNotice(`Transcribed and tagged ${record.memoId} (${record.tags.length} keywords) and saved in the encrypted vault.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const syncSingleMemo = async (m: AudioMemoRecord) => {
    setError(null);
    setNotice(null);
    try {
      const status = await sync.flushAudioMemoToFirestore({
        memoId: m.memoId,
        plotId: m.plotId,
        detectedLanguage: m.detectedLanguage,
        transcript: m.transcript,
        summary: m.summary,
        tags: m.tags,
        complianceFlags: m.complianceFlags,
        suggestedAction: m.suggestedAction,
      });
      if (status === "uploaded" || status === "already_synced") {
        await memos.markSynced(m.memoId);
        setNotice(`Synced ${m.memoId} to Firestore.`);
      } else {
        setError("Sign in with a verified Google account while online to flush memos to Firestore.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const filteredMemos = useMemo(() => {
    if (filterCategory === "all") return memos.memos;
    return memos.memos.filter((m) => m.tags.some((t) => t.category === filterCategory));
  }, [memos.memos, filterCategory]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <header className="flex flex-col gap-2 border-b border-line pb-4">
        <p className="eyebrow">Field Audio Intelligence · Transcription &amp; EUDR Tagging</p>
        <h1 className="wordmark text-3xl">Audio memo analyzer</h1>
        <p className="max-w-3xl text-sm text-sage">
          Record field observations or upload voice notes. Audio is transcribed verbatim and automatically tagged with
          agricultural, quality, labour, and EUDR deforestation compliance keywords without saving farmer names or phones.
        </p>
      </header>

      {/* Capture / Upload Bench */}
      <section className="border border-line bg-paper p-4">
        <p className="eyebrow">1. Capture or attach audio note</p>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-sage">Link to sealed plot (optional)</span>
            <select
              value={selectedPlotId}
              onChange={(e) => setSelectedPlotId(e.target.value)}
              className="min-h-11 border border-line-strong bg-paper px-2.5 text-sm"
            >
              <option value="">General visit / unlinked memo</option>
              {plots.sealed.map((p) => (
                <option key={p.plotId} value={p.plotId}>
                  {p.plotId} · Farmer {p.farmerRef} ({p.demo ? "Practice" : "Production"})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-sage">Field context (no farmer names or phones)</span>
            <input
              type="text"
              value={contextNote}
              maxLength={200}
              placeholder="e.g. North boundary buffer check, washed parchment sample"
              onChange={(e) => setContextNote(e.target.value)}
              className="min-h-11 border border-line-strong bg-paper px-2.5 text-sm"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!recording ? (
            <button type="button" className={btnPrimary} onClick={() => void startRecording()}>
              <Mic className="size-4" aria-hidden />
              <span>Record voice memo</span>
            </button>
          ) : (
            <button type="button" className="inline-flex min-h-11 items-center gap-2 border border-oxblood bg-oxblood px-3 text-sm text-paper" onClick={stopRecording}>
              <Square className="size-3.5 fill-current" aria-hidden />
              <span className="stat">Stop recording · {recordSeconds} s</span>
            </button>
          )}

          <label className={`${btn} cursor-pointer`}>
            <Upload className="size-4" aria-hidden />
            <span>Upload audio file</span>
            <input
              type="file"
              accept="audio/*"
              className="sr-only"
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>

          <button
            type="button"
            className={btnPrimary}
            disabled={!audioBlob || recording || analyzing}
            onClick={() => void runAnalysis()}
          >
            <RefreshCw className={`size-4 ${analyzing ? "animate-spin" : ""}`} aria-hidden />
            <span>{analyzing ? "Transcribing & tagging…" : "Transcribe & Tag with AI"}</span>
          </button>
        </div>

        {audioUrl && (
          <div className="mt-3 flex flex-col gap-2 border border-line bg-elevated/60 p-3 md:flex-row md:items-center md:justify-between">
            <p className="stat text-xs text-ink">Ready: {audioName}</p>
            <audio controls src={audioUrl} className="h-9 max-w-full" />
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 border border-oxblood bg-paper-warm p-3 text-sm text-oxblood">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 border border-verified bg-elevated p-3 text-sm text-verified">
            {notice}
          </p>
        )}
      </section>

      {/* Memo Ledger & Category Filter */}
      <section className="border border-line bg-paper p-4">
        <div className="flex flex-col gap-3 border-b border-line pb-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="eyebrow">2. Analyzed field memos · {filteredMemos.length}</p>
            <p className="mt-0.5 text-xs text-sage">Filter by extracted agricultural or EUDR compliance category.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCategory("all")}
              className={`min-h-11 border px-2.5 text-xs ${filterCategory === "all" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
            >
              All ({memos.memos.length})
            </button>
            {(Object.keys(TAG_CATEGORY_LABELS) as AudioTagCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`min-h-11 border px-2.5 text-xs ${filterCategory === cat ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
              >
                {TAG_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        {filteredMemos.length === 0 ? (
          <p className="py-6 text-center text-sm text-sage">
            No analyzed audio memos match this view yet. Record or upload a field memo above.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {filteredMemos.map((m) => (
              <li key={m.memoId} className="border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="stat text-sm font-medium">{m.memoId}</span>
                    <span className="text-xs text-sage">
                      {m.plotId ? `Plot ${m.plotId}` : "Unlinked visit"} · Lang {m.detectedLanguage} ·{" "}
                      {new Date(m.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <span className={`stat text-xs ${m.syncedToFirestore ? "text-verified" : "text-review"}`}>
                    {m.syncedToFirestore ? "Synced to Firestore" : "Vault local only"}
                  </span>
                </div>

                <p className="mt-2 text-sm font-medium text-ink">{m.summary}</p>
                <blockquote className="mt-2 border-l-2 border-line-strong pl-3 text-xs leading-relaxed text-ink-soft">
                  “{m.transcript}”
                </blockquote>

                {m.tags.length > 0 && (
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3">
                    {m.tags.map((t, idx) => (
                      <div key={`${m.memoId}-tag-${idx}`} className={`border bg-elevated/50 px-2.5 py-1.5 ${CATEGORY_ACCENT[t.category]}`}>
                        <p className="eyebrow text-[10px]">{TAG_CATEGORY_LABELS[t.category]}</p>
                        <p className="text-xs font-medium text-ink">{t.keyword}</p>
                      </div>
                    ))}
                  </div>
                )}

                {m.complianceFlags.length > 0 && (
                  <div className="mt-3 border border-oxblood bg-paper-warm p-2.5 text-xs text-oxblood">
                    <p className="inline-flex items-center gap-1.5 font-medium">
                      <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                      <span>Compliance flags</span>
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {m.complianceFlags.map((flag, i) => (
                        <li key={i}>{flag}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="mt-2.5 text-xs text-sage">
                  <span className="font-medium text-ink">Next step:</span> {m.suggestedAction}
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {!m.syncedToFirestore && (
                    <button type="button" className={btn} onClick={() => void syncSingleMemo(m)}>
                      <CloudUpload className="size-4" aria-hidden />
                      <span>Flush to Firestore</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={btn}
                    onClick={() => downloadTextFile(`${m.memoId}.json`, JSON.stringify(m, null, 2), "application/json")}
                  >
                    <Download className="size-4" aria-hidden />
                    <span>Export memo JSON</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
