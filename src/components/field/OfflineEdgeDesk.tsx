import { useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  Download,
  HardDrive,
  Network,
  Play,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import {
  EDGE_MODELS,
  listCachedHfModels,
  preCacheHfModel,
  probeEdgeHardware,
  runOfflineDefectScreening,
  runOfflineOrLocalAdvisor,
  type EdgeEcosystem,
  type EdgeModelSpec,
  type HardwareProbe,
  type VisionScreenResult,
} from "@/field/edgeAi";
import type { Fix, Job, VoiceFinding, Walk } from "@/field/model";
import { useField } from "@/field/store";

export function OfflineEdgeDesk({
  job,
  walk,
  fix,
  online,
}: {
  job: Job;
  walk: Walk;
  fix: Fix;
  online: boolean;
}) {
  const field = useField();
  const [hw, setHw] = useState<HardwareProbe | null>(null);
  const [cachedMap, setCachedMap] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<"all" | EdgeEcosystem>("all");

  // Pre-cache state
  const [cachingId, setCachingId] = useState<string | null>(null);
  const [cachePct, setCachePct] = useState(0);
  const [cacheFile, setCacheFile] = useState("");
  const [cacheErr, setCacheErr] = useState("");

  // Offline Photo Screening
  const photos = walk.photos ?? [];
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>(photos[photos.length - 1]?.id ?? "");
  const [visionBusy, setVisionBusy] = useState(false);
  const [visionResult, setVisionResult] = useState<VisionScreenResult | null>(null);
  const [attachedNote, setAttachedNote] = useState("");

  // Local / Masternex.os Advisor
  const [edgePrompt, setEdgePrompt] = useState(
    "Verify waste factor, ST-CoMerge valley status, and steep-slope harness requirements.",
  );
  const [preferMasternex, setPreferMasternex] = useState(true);
  const [edgeReply, setEdgeReply] = useState<{ text: string; engine: string } | null>(null);
  const [edgeBusy, setEdgeBusy] = useState(false);
  const [copiedHandoff, setCopiedHandoff] = useState(false);

  const refreshProbeAndCache = async () => {
    const [probe, cached] = await Promise.all([probeEdgeHardware(), listCachedHfModels()]);
    setHw(probe);
    setCachedMap(cached);
  };

  useEffect(() => {
    void refreshProbeAndCache();
  }, []);

  useEffect(() => {
    if (photos.length > 0 && !photos.some((p) => p.id === selectedPhotoId)) {
      setSelectedPhotoId(photos[photos.length - 1]!.id);
    }
  }, [photos, selectedPhotoId]);

  const activePhoto = photos.find((p) => p.id === selectedPhotoId) ?? photos[photos.length - 1] ?? null;

  const handlePreCache = async (spec: EdgeModelSpec) => {
    setCachingId(spec.id);
    setCachePct(0);
    setCacheFile("");
    setCacheErr("");
    try {
      await preCacheHfModel(spec, (pct, file) => {
        setCachePct(pct);
        if (file) setCacheFile(file.split("/").pop() ?? file);
      });
      await refreshProbeAndCache();
    } catch (err) {
      setCacheErr(err instanceof Error ? err.message : `Failed to cache ${spec.repoId}`);
    } finally {
      setCachingId(null);
    }
  };

  const handleScreenPhoto = async () => {
    setVisionBusy(true);
    setAttachedNote("");
    try {
      const targetUrl = activePhoto?.dataUrl ?? "";
      const result = await runOfflineDefectScreening(targetUrl, job, online, (pct, file) => {
        setCachePct(pct);
        if (file) setCacheFile(file.split("/").pop() ?? file);
      });
      setVisionResult(result);
      await refreshProbeAndCache();
    } finally {
      setVisionBusy(false);
    }
  };

  const handleAttachScreenedDefect = () => {
    if (!visionResult) return;
    const top = visionResult.scores[0];
    if (!top) return;
    const isIntact = /intact/i.test(top.label);
    const finding: VoiceFinding = {
      id: `edge-vis-${Date.now()}`,
      planeId: job.planes[0]?.id ?? "n",
      label: top.label.slice(0, 46),
      detail: `Screened via ${visionResult.engine} (${Math.round(top.score * 100)}% match)${
        activePhoto ? ` on Photo #${activePhoto.seq}` : ""
      }.`,
      severity: isIntact ? "minor" : top.score >= 0.55 ? "severe" : "moderate",
      category: /pond|membrane/i.test(top.label)
        ? "membrane"
        : /flash|seam/i.test(top.label)
          ? "flashing"
          : /ridge|wind/i.test(top.label)
            ? "wind"
            : "hail",
      confidence: Math.max(0.65, Math.min(0.96, top.score)),
      transcript: `Offline Edge Defect Scan (${visionResult.engine})`,
      capturedAt: new Date().toISOString(),
      u: 0.44,
      v: 0.48,
    };
    field.attachVoiceFindings([finding]);
    setAttachedNote(`Pinned "${finding.label}" directly to ${job.code} active survey findings.`);
  };

  const handleRunEdgeAdvisor = async () => {
    if (!edgePrompt.trim() || edgeBusy) return;
    setEdgeBusy(true);
    try {
      const res = await runOfflineOrLocalAdvisor({
        prompt: edgePrompt,
        job,
        walk,
        fix,
        masternexEndpointUrl: field.integrationSettings.masternexEndpointUrl,
        masternexModelId: field.integrationSettings.masternexModelId,
        preferMasternex,
      });
      setEdgeReply(res);
    } finally {
      setEdgeBusy(false);
    }
  };

  const buildGemmaGalleryHandoff = () => {
    const prompt = [
      `FIELDWRIGHT -> GOOGLE AI EDGE GALLERY (Gemma 3n E2B / FunctionGemma 270M)`,
      `Parcel: ${job.code} · ${job.address}, ${job.place}`,
      `Roof Assembly: ${job.roofClass} · Pitch ${job.pitchLabel} · Material ${walk.ocrConfirmed ? job.truthLabel : job.misread}`,
      `Attached Survey Plates: ${photos.length} · Notes: ${walk.fieldNotes || "None"}`,
      `Task: Inspect the attached roof photo offline. Return JSON fields { planeId, defectLabel, category, severity: "minor"|"moderate"|"severe", repairAction } and check for hail bruising, lifted flashing, or standing water.`,
    ].join("\n");
    return prompt;
  };

  const filteredModels =
    filter === "all" ? EDGE_MODELS : EDGE_MODELS.filter((m) => m.ecosystem === filter);

  const cachedCount = Object.values(cachedMap).filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Device & Runtime Telemetry */}
      <section className="border border-ink bg-paper-warm p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow text-oxblood">Hybrid Edge AI Architecture · On &amp; Offline</p>
            <h3 className="wordmark text-lg text-ink">
              Google Edge Gallery · Hugging Face WebAI · Masternex.os
            </h3>
          </div>
          <span className={`stamp ${online ? "text-verified" : "text-teal"}`}>
            {online ? "Online · Pre-Cache Ready" : "Air-Gapped · Edge Only"}
          </span>
        </div>

        <div className="mt-2.5 grid gap-2 sm:grid-cols-4 text-xs">
          <div className="border border-line bg-paper p-2">
            <span className="eyebrow block text-[10px]">Browser Accelerator</span>
            <span className={`stat font-medium ${hw?.webNnNpu || hw?.webGpuAvailable ? "text-verified" : "text-ink"}`}>
              {hw
                ? hw.webNnNpu
                  ? "WebNN NPU Direct"
                  : hw.webGpuAvailable
                    ? "WebGPU Active"
                    : "WASM SIMD CPU"
                : "Probing..."}
            </span>
          </div>
          <div className="border border-line bg-paper p-2">
            <span className="eyebrow block text-[10px]">Hardware Budget</span>
            <span className="stat text-ink">
              {hw?.deviceMemoryGb ? `${hw.deviceMemoryGb} GB RAM` : "Mobile PWA"}
              {hw?.cores ? ` · ${hw.cores}c` : ""}
            </span>
          </div>
          <div className="border border-line bg-paper p-2">
            <span className="eyebrow block text-[10px]">Offline Cached Weights</span>
            <span className="stat text-teal">
              {cachedCount} / {EDGE_MODELS.filter((m) => m.offlineCapability === "browser-cache").length} HF Models
            </span>
          </div>
          <div className="border border-line bg-paper p-2">
            <span className="eyebrow block text-[10px]">Truck / LAN Gateway</span>
            <span className="stat truncate block text-ink">
              {field.integrationSettings.masternexEndpointUrl ? "Masternex.os Configured" : "Not Set"}
            </span>
          </div>
        </div>

        {/* 3-Tier Value Conceptualization */}
        <div className="mt-3 grid gap-2 border-t border-line pt-2.5 text-[11px] sm:grid-cols-3">
          <div className="border border-line bg-elevated p-2">
            <p className="stat font-semibold text-ink">1. On-Roof (Zero Cell)</p>
            <p className="mt-0.5 text-sage">
              HF Whisper-Tiny (41 MB) + CLIP ViT-B/32 (145 MB) cached in browser + Gemma 3n / FunctionGemma in Edge Gallery keep dictation &amp; defect tags live with zero signal.
            </p>
          </div>
          <div className="border border-line bg-elevated p-2">
            <p className="stat font-semibold text-ink">2. Truck Node (Local Wi-Fi)</p>
            <p className="mt-0.5 text-sage">
              Masternex.os local OpenAI gateway runs Qwen2.5-VL-7B on vehicle/Termux hardware for full IRC R905 code checks &amp; multi-photo narratives offline.
            </p>
          </div>
          <div className="border border-line bg-elevated p-2">
            <p className="stat font-semibold text-ink">3. Connected Dispatch</p>
            <p className="mt-0.5 text-sage">
              Gemini Decisions + Maps Grounding run calibrated carrier rubrics when signal returns, consuming compact pre-screened Edge outputs.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Workbench 1: Offline Photo Defect Screener */}
      <section className="border border-line bg-elevated p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Camera className="size-4 text-teal" aria-hidden />
            <p className="eyebrow">1. On-Device Photo Defect Screener (Offline Capable)</p>
          </div>
          <span className="stat text-[11px] text-sage">
            {cachedMap["Xenova/clip-vit-base-patch32"] ? "CLIP Cached Locally" : "Texture Engine Ready"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {photos.length > 0 ? (
            <select
              value={activePhoto?.id ?? ""}
              onChange={(e) => setSelectedPhotoId(e.target.value)}
              className="min-h-10 flex-1 border border-line-strong bg-paper px-2.5 text-xs text-ink"
            >
              {photos.map((p) => (
                <option key={p.id} value={p.id}>
                  Plate #{p.seq} — {p.filename} ({p.caption || "unlabeled"})
                </option>
              ))}
            </select>
          ) : (
            <p className="flex-1 text-xs text-sage">
              No survey photo attached yet — will evaluate {job.code} roof assembly heuristic ({job.roofClass}).
            </p>
          )}
          <button
            type="button"
            disabled={visionBusy}
            onClick={() => void handleScreenPhoto()}
            className="inline-flex min-h-10 items-center gap-1.5 bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
          >
            <Play className="size-3.5" aria-hidden />
            <span>{visionBusy ? "Analyzing..." : "Screen Defects Offline"}</span>
          </button>
        </div>

        {visionResult && (
          <div className="border border-line bg-paper p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="stat text-[11px] text-teal">{visionResult.engine}</span>
              <button
                type="button"
                onClick={handleAttachScreenedDefect}
                className="inline-flex min-h-8 items-center gap-1 border border-ink bg-elevated px-2.5 text-[11px] font-medium text-ink"
              >
                <Sparkles className="size-3" aria-hidden />
                <span>Attach Top Defect to Survey</span>
              </button>
            </div>
            <div className="space-y-1.5">
              {visionResult.scores.slice(0, 4).map((sc) => (
                <div key={sc.label} className="flex items-center gap-2 text-xs">
                  <span className="w-48 truncate text-ink">{sc.label}</span>
                  <div className="h-2 flex-1 bg-paper-deep">
                    <div className="h-full bg-teal" style={{ width: `${Math.round(sc.score * 100)}%` }} />
                  </div>
                  <span className="stat w-10 text-right text-ink">{Math.round(sc.score * 100)}%</span>
                </div>
              ))}
            </div>
            {attachedNote && <p className="stat text-xs text-verified">{attachedNote}</p>}
          </div>
        )}
      </section>

      {/* Interactive Workbench 2: Local Edge Advisor & Masternex.os Gateway */}
      <section className="border border-line p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Network className="size-4 text-oxblood" aria-hidden />
            <p className="eyebrow">2. Local Field Advisor &amp; Masternex.os Node Relay</p>
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-ink">
            <input
              type="checkbox"
              checked={preferMasternex}
              onChange={(e) => setPreferMasternex(e.target.checked)}
              className="accent-ink"
            />
            <span>Try Masternex LAN first</span>
          </label>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-[11px] text-sage">
            Masternex.os Local Endpoint URL
            <input
              type="url"
              value={field.integrationSettings.masternexEndpointUrl}
              onChange={(e) => field.updateIntegrationSettings({ masternexEndpointUrl: e.target.value })}
              placeholder="http://127.0.0.1:11434/v1"
              className="mt-1 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
            />
          </label>
          <label className="block text-[11px] text-sage">
            Node Model ID (GGUF / LiteRT)
            <input
              type="text"
              value={field.integrationSettings.masternexModelId}
              onChange={(e) => field.updateIntegrationSettings({ masternexModelId: e.target.value })}
              placeholder="qwen2.5-vl-7b-instruct"
              className="mt-1 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
            />
          </label>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={edgePrompt}
            onChange={(e) => setEdgePrompt(e.target.value)}
            className="min-h-10 flex-1 border border-line-strong bg-paper px-2.5 text-xs text-ink"
          />
          <button
            type="button"
            disabled={edgeBusy}
            onClick={() => void handleRunEdgeAdvisor()}
            className="inline-flex min-h-10 items-center gap-1.5 bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
          >
            <Cpu className="size-3.5" aria-hidden />
            <span>{edgeBusy ? "Running..." : "Run Offline"}</span>
          </button>
        </div>

        {edgeReply && (
          <div className="border border-line bg-elevated p-2.5">
            <p className="stat text-[11px] text-teal">{edgeReply.engine}</p>
            <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-ink">{edgeReply.text}</pre>
          </div>
        )}

        {/* Google AI Edge Gallery Handoff */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 text-xs">
          <span className="text-sage">Sideload to Android Google AI Edge Gallery (Gemma 3n E2B):</span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(buildGemmaGalleryHandoff()).then(() => {
                  setCopiedHandoff(true);
                  setTimeout(() => setCopiedHandoff(false), 2000);
                });
              }}
              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-elevated px-2.5 text-[11px] text-ink"
            >
              {copiedHandoff ? <ClipboardCheck className="size-3 text-verified" /> : <Copy className="size-3" />}
              <span>{copiedHandoff ? "Copied Gemma 3n Prompt" : "Copy Edge Gallery Prompt"}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `${job.code.toLowerCase()}-edge-kit-manifest.json`,
                  JSON.stringify(
                    {
                      generatedAt: new Date().toISOString(),
                      parcel: { code: job.code, address: job.address, roofClass: job.roofClass, pitch: job.pitchLabel },
                      masternexNode: {
                        endpoint: field.integrationSettings.masternexEndpointUrl,
                        model: field.integrationSettings.masternexModelId,
                      },
                      edgeGalleryPrompt: buildGemmaGalleryHandoff(),
                      recommendedModels: EDGE_MODELS,
                    },
                    null,
                    2,
                  ),
                  "application/json",
                )
              }
              className="inline-flex min-h-8 items-center gap-1 border border-ink bg-paper px-2.5 text-[11px] text-ink"
            >
              <Download className="size-3" aria-hidden />
              <span>Export Edge Kit JSON</span>
            </button>
          </div>
        </div>
      </section>

      {/* Researched Field Model Matrix */}
      <section className="border border-line p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">Researched Edge AI Stack &amp; Offline Pre-Cache</p>
            <p className="text-xs text-sage">
              Pre-cache browser Transformers.js weights while online to unlock zero-signal inference in the field.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: "all", label: `All (${EDGE_MODELS.length})` },
                { id: "huggingface", label: "Hugging Face" },
                { id: "google-edge", label: "Google Edge" },
                { id: "roboflow", label: "Roboflow" },
                { id: "xda-npu", label: "XDA NPU" },
                { id: "masternex", label: "Masternex.os" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-8 border px-2 text-[11px] ${filter === f.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {cachingId && (
          <div className="border border-teal bg-elevated p-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="stat text-teal">Downloading to Cache Storage{cacheFile ? ` (${cacheFile})` : ""}...</span>
              <span className="stat font-semibold text-ink">{cachePct}%</span>
            </div>
            <div className="mt-1 h-2 w-full bg-paper-deep">
              <div className="h-full bg-teal transition-all" style={{ width: `${cachePct}%` }} />
            </div>
          </div>
        )}
        {cacheErr && <p className="text-xs text-oxblood">{cacheErr}</p>}

        <div className="space-y-2.5">
          {filteredModels.map((m) => {
            const isCached = Boolean(cachedMap[m.repoId]);
            return (
              <article key={m.id} className="border border-line bg-paper-warm p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="stamp text-oxblood">
                        {m.ecosystem === "huggingface"
                          ? "Hugging Face"
                          : m.ecosystem === "google-edge"
                            ? "Google Edge Gallery"
                            : m.ecosystem === "roboflow"
                              ? "Roboflow Edge"
                              : m.ecosystem === "xda-npu"
                                ? "XDA / Hexagon NPU"
                                : "Masternex.os"}
                      </span>
                      <span className="stat text-[11px] text-sage">{m.sizeLabel} · {m.latencyLabel}</span>
                    </div>
                    <h4 className="wordmark mt-0.5 text-base text-ink">{m.title}</h4>
                    <p className="font-mono text-[11px] text-teal">{m.repoId}</p>
                  </div>

                  {m.offlineCapability === "browser-cache" ? (
                    isCached ? (
                      <span className="inline-flex items-center gap-1 border border-verified bg-elevated px-2 py-1 text-[11px] font-medium text-verified">
                        <CheckCircle2 className="size-3.5" aria-hidden />
                        <span>Cached Offline</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!online || cachingId !== null}
                        onClick={() => void handlePreCache(m)}
                        className="inline-flex min-h-9 items-center gap-1.5 border border-ink bg-ink px-2.5 text-[11px] font-medium text-paper disabled:opacity-40"
                      >
                        {online ? <HardDrive className="size-3.5" /> : <WifiOff className="size-3.5" />}
                        <span>{online ? "Pre-cache for Offline" : "Connect to Cache"}</span>
                      </button>
                    )
                  ) : (
                    <a
                      href={m.installUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-8 items-center border border-line-strong bg-elevated px-2.5 text-[11px] text-ink"
                    >
                      {m.offlineCapability === "android-litert" ? "LiteRT Bundle Guide" : "Node Setup"}
                    </a>
                  )}
                </div>

                <p className="text-ink">{m.fieldValue}</p>
                <div className="grid gap-1.5 border-t border-line pt-1.5 text-[11px] sm:grid-cols-2">
                  <p className="text-sage">
                    <strong className="text-ink">Offline win:</strong> {m.offlineValue}
                  </p>
                  <p className="text-sage">
                    <strong className="text-ink">Online role:</strong> {m.onlineValue}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
