import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Code2,
  Cpu,
  ExternalLink,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Scale,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { OfflineEdgeDesk } from "@/components/field/OfflineEdgeDesk";
import {
  parseTranscriptToVoiceFindingsOffline,
  runOfflineOrLocalAdvisor,
  transcribeAudioOffline,
} from "@/field/edgeAi";
import type { Fix, Job, VoiceFinding, Walk } from "@/field/model";
import { useField } from "@/field/store";

export type DeskTab = "triage" | "maps" | "voice" | "chat" | "edge";

type NoulAnswer = { type: "noul"; noul: number; confidence: number };
type ChoiceAnswer = {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
};
type ScoreAnswer = {
  type: "score";
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
};

type TriageResult = {
  model: string;
  answers: {
    acute_storm_damage?: NoulAnswer;
    harness_required?: NoulAnswer;
    seal_readiness?: NoulAnswer;
    dispatch_routing?: ChoiceAnswer;
    severity_rubric?: ScoreAnswer;
  };
};

type GroundedPlace = {
  title: string;
  uri: string;
  placeId: string | null;
  reviewSnippets: Array<{ title: string; uri: string; text: string }>;
};

type ChatMessage = {
  id: string;
  role: "user" | "model";
  text: string;
  model?: string;
};

type ChatModelId =
  | "gemini-4-hydrogen"
  | "gemini-3.1-flash-lite"
  | "gemini-4-neon"
  | "gemini-4-carbon"
  | "edge-local";

const CHAT_MODELS: Array<{ id: ChatModelId; label: string; hint: string }> = [
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", hint: "Balanced field engineering" },
  { id: "gemini-3.1-flash-lite", label: "Flash Lite", hint: "Fast on-roof lookup" },
  { id: "gemini-4-neon", label: "Gemini 4 Neon", hint: "Complex structural & takeoff" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon", hint: "Deep storm & audit reasoning" },
  { id: "edge-local", label: "Edge AI / Masternex.os", hint: "Offline local node + HF cache" },
];

function pcmFloat32ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32[i] ?? 0));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(b64: string): Float32Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i += 1) {
    float32[i] = (int16[i] ?? 0) / 0x8000;
  }
  return float32;
}

export function FieldAIPanel({
  open,
  onClose,
  job,
  walk,
  fix,
  online,
  initialTab = "triage",
}: {
  open: boolean;
  onClose: () => void;
  job: Job;
  walk: Walk;
  fix: Fix;
  online: boolean;
  initialTab?: DeskTab;
}) {
  const [tab, setTab] = useState<DeskTab>(initialTab);

  // Triage (Decisions API)
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState("");
  const [triageData, setTriageData] = useState<TriageResult | null>(null);
  const [includePhoto, setIncludePhoto] = useState(true);

  // Maps Grounding
  const [mapsQuery, setMapsQuery] = useState("roofing supply warehouse and tarp hardware near site");
  const [mapsLoading, setMapsLoading] = useState(false);
  const [mapsError, setMapsError] = useState("");
  const [mapsText, setMapsText] = useState("");
  const [mapsPlaces, setMapsPlaces] = useState<GroundedPlace[]>([]);

  // Live Voice & Voice Memo Extraction
  const field = useField();
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceConnecting, setVoiceConnecting] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [voiceLogs, setVoiceLogs] = useState<Array<{ id: string; speaker: "You" | "Assistant"; text: string }>>([]);
  const [voicePrompt, setVoicePrompt] = useState("");
  const [autoExtract, setAutoExtract] = useState(true);
  const [memoRecording, setMemoRecording] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractStatus, setExtractStatus] = useState("");
  const [showJsonPreview, setShowJsonPreview] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const pendingUtteranceRef = useRef<string>("");
  const autoExtractRef = useRef<boolean>(true);
  const memoRecorderRef = useRef<MediaRecorder | null>(null);
  const memoChunksRef = useRef<Blob[]>([]);
  const memoStreamRef = useRef<MediaStream | null>(null);

  // Multi-turn Chat
  const [chatModel, setChatModel] = useState<ChatModelId>("gemini-4-hydrogen");
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    autoExtractRef.current = autoExtract;
  }, [autoExtract]);

  useEffect(() => {
    setTriageData(null);
    setTriageError("");
    setExtractStatus("");
    pendingUtteranceRef.current = "";
  }, [job.id]);

  const stopVoiceSession = () => {
    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    nextPlayTimeRef.current = 0;
    setVoiceActive(false);
    setVoiceConnecting(false);
  };

  const stopMemoRecorder = () => {
    try {
      if (memoRecorderRef.current && memoRecorderRef.current.state !== "inactive") {
        memoRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    if (memoStreamRef.current) {
      memoStreamRef.current.getTracks().forEach((t) => t.stop());
      memoStreamRef.current = null;
    }
    setMemoRecording(false);
  };

  useEffect(() => {
    return () => {
      stopVoiceSession();
      stopMemoRecorder();
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, chatLoading]);

  if (!open) return null;

  const latestPhoto = (walk.photos ?? []).slice(-1)[0] ?? null;

  const runTriage = async () => {
    setTriageLoading(true);
    setTriageError("");
    try {
      const res = await fetch("/api/decisions/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parcel: {
            code: job.code,
            address: job.address,
            roofClass: job.roofClass,
            pitchLabel: job.pitchLabel,
            storyFt: job.storyFt,
            storm: job.storm,
            hazards: job.hazards ?? [],
            framesCaptured: walk.frames,
            frameTarget: job.frameTarget,
            merged: walk.merged,
            ocrConfirmed: walk.ocrConfirmed,
            scaleFt: walk.scaleFt,
            siteFixMode: fix.mode,
          },
          notes: walk.fieldNotes ?? "",
          findings: job.findings,
          ...(includePhoto && latestPhoto ? { imageBase64: latestPhoto.dataUrl, imageMimeType: "image/jpeg" } : {}),
        }),
      });
      const json = (await res.json()) as TriageResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Triage request failed (${res.status})`);
      }
      setTriageData(json);
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Decisions triage failed.");
    } finally {
      setTriageLoading(false);
    }
  };

  const runMapsGrounding = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? mapsQuery).trim();
    if (!q) return;
    if (overrideQuery) setMapsQuery(overrideQuery);
    setMapsLoading(true);
    setMapsError("");
    try {
      const lat = fix.mode === "gnss" && fix.lat != null ? fix.lat : job.lat;
      const lng = fix.mode === "gnss" && fix.lon != null ? fix.lon : job.lon;
      const res = await fetch("/api/maps-grounding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          lat,
          lng,
          parcelAddress: `${job.address}, ${job.place}`,
        }),
      });
      const json = (await res.json()) as { text?: string; places?: GroundedPlace[]; error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Maps grounding failed (${res.status})`);
      }
      setMapsText(json.text ?? "");
      setMapsPlaces(Array.isArray(json.places) ? json.places : []);
    } catch (err) {
      setMapsError(err instanceof Error ? err.message : "Maps grounding request failed.");
    } finally {
      setMapsLoading(false);
    }
  };

  const extractVoiceFindings = async (input: { transcript?: string; audioBase64?: string; audioMimeType?: string }) => {
    setExtractBusy(true);
    setVoiceError("");
    try {
      const currentState = useField.getState();
      const activeJob = job;

      if (!online && input.transcript) {
        const offlineItems = parseTranscriptToVoiceFindingsOffline(input.transcript, activeJob);
        if (offlineItems.length > 0) {
          currentState.attachVoiceFindings(offlineItems);
          setExtractStatus(
            `Parsed ${offlineItems.length} structured finding(s) offline via Edge JSON schema for ${activeJob.code}.`,
          );
        } else {
          setExtractStatus("Transcript recorded offline — no defect phrases matched.");
        }
        return;
      }

      const res = await fetch("/api/voice/extract-findings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...input,
          jobCode: activeJob.code,
          roofClass: activeJob.roofClass,
          planes: activeJob.planes.map((p) => ({ id: p.id, name: p.name, kind: p.kind })),
        }),
      });
      const json = (await res.json()) as {
        transcript?: string;
        summaryNote?: string;
        findings?: VoiceFinding[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || `Voice extraction failed (${res.status})`);
      }

      if (input.audioBase64 && json.transcript) {
        setVoiceLogs((prev) => [
          ...prev.slice(-24),
          { id: `memo-${Date.now()}`, speaker: "You", text: json.transcript! },
        ]);
      }

      const items = Array.isArray(json.findings) ? json.findings : [];
      if (items.length > 0) {
        currentState.attachVoiceFindings(items);
        setExtractStatus(`Attached ${items.length} structured finding(s) to ${activeJob.code}.`);
      } else {
        setExtractStatus(json.summaryNote || "Transcribed memo — no property defects specified.");
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Could not extract findings from voice memo.");
    } finally {
      setExtractBusy(false);
    }
  };

  const toggleVoiceMemoRecording = async () => {
    if (memoRecording) {
      try {
        memoRecorderRef.current?.stop();
      } catch {
        stopMemoRecorder();
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Audio memo recording is unavailable in this browser.");
      return;
    }
    if (voiceActive) stopVoiceSession();
    setVoiceError("");
    setExtractStatus("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      memoStreamRef.current = stream;
      memoChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      memoRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) memoChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const chunks = memoChunksRef.current;
        const resolvedMime = recorder.mimeType || "audio/webm";
        if (memoStreamRef.current) {
          memoStreamRef.current.getTracks().forEach((t) => t.stop());
          memoStreamRef.current = null;
        }
        setMemoRecording(false);
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: resolvedMime });

        if (!online) {
          setExtractBusy(true);
          setExtractStatus("Running Hugging Face Whisper-Tiny.en offline ASR...");
          void transcribeAudioOffline(blob, false)
            .then(({ transcript, engine }) => {
              if (transcript) {
                setVoiceLogs((prev) => [
                  ...prev.slice(-24),
                  { id: `memo-edge-${Date.now()}`, speaker: "You", text: transcript },
                ]);
                const items = parseTranscriptToVoiceFindingsOffline(transcript, job);
                if (items.length > 0) {
                  useField.getState().attachVoiceFindings(items);
                  setExtractStatus(`${engine}: Attached ${items.length} offline JSON finding(s).`);
                } else {
                  setExtractStatus(`${engine}: Transcribed "${transcript}".`);
                }
              } else {
                setExtractStatus("Offline Whisper detected silence or short utterance.");
              }
            })
            .catch((err) => {
              setVoiceError(err instanceof Error ? err.message : "Offline Whisper transcription failed.");
            })
            .finally(() => setExtractBusy(false));
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          if (dataUrl) {
            void extractVoiceFindings({ audioBase64: dataUrl, audioMimeType: resolvedMime });
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setMemoRecording(true);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Microphone access refused.");
      stopMemoRecorder();
    }
  };

  const startVoiceSession = async () => {
    if (voiceActive || voiceConnecting) return;
    if (memoRecording) stopMemoRecorder();
    setVoiceConnecting(true);
    setVoiceError("");
    pendingUtteranceRef.current = "";
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone capture is unavailable in this browser context.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;
      nextPlayTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({
        jobCode: job.code,
        address: job.address,
        roofClass: job.roofClass,
        pitch: job.pitchLabel,
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/api/live?${params.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as {
          ready?: boolean;
          audio?: string;
          inputTranscript?: string;
          outputTranscript?: string;
          interrupted?: boolean;
          turnComplete?: boolean;
          error?: string;
        };
        if (msg.error) {
          setVoiceError(msg.error);
          return;
        }
        if (msg.ready) {
          setVoiceConnecting(false);
          setVoiceActive(true);
        }
        if (msg.inputTranscript) {
          pendingUtteranceRef.current = `${pendingUtteranceRef.current} ${msg.inputTranscript}`.trim();
          setVoiceLogs((prev) => [
            ...prev.slice(-24),
            { id: `in-${Date.now()}-${Math.random()}`, speaker: "You", text: msg.inputTranscript! },
          ]);
        }
        if (msg.outputTranscript) {
          setVoiceLogs((prev) => [
            ...prev.slice(-24),
            { id: `out-${Date.now()}-${Math.random()}`, speaker: "Assistant", text: msg.outputTranscript! },
          ]);
        }
        if (msg.turnComplete && autoExtractRef.current) {
          const spoken = pendingUtteranceRef.current.trim();
          if (spoken.length >= 10) {
            pendingUtteranceRef.current = "";
            void extractVoiceFindings({ transcript: spoken });
          }
        }
        if (msg.interrupted) {
          for (const src of activeSourcesRef.current) {
            try {
              src.stop();
            } catch {
              // ignore
            }
          }
          activeSourcesRef.current = [];
          if (outputAudioCtxRef.current) {
            nextPlayTimeRef.current = outputAudioCtxRef.current.currentTime;
          }
        }
        if (msg.audio && outputAudioCtxRef.current) {
          const ctx = outputAudioCtxRef.current;
          if (ctx.state === "suspended") void ctx.resume();
          const pcm = base64ToFloat32Pcm(msg.audio);
          const audioCopy = new Float32Array(pcm.length);
          audioCopy.set(pcm);
          const buffer = ctx.createBuffer(1, audioCopy.length, 24000);
          buffer.copyToChannel(audioCopy, 0);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
          source.start(startAt);
          nextPlayTimeRef.current = startAt + buffer.duration;
          activeSourcesRef.current.push(source);
          source.onended = () => {
            activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
          };
        }
      };

      ws.onerror = () => {
        setVoiceError("Live voice WebSocket connection failed.");
        stopVoiceSession();
      };

      ws.onclose = () => {
        stopVoiceSession();
      };

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);
        processor.onaudioprocess = (ev) => {
          const currentWs = wsRef.current;
          if (!currentWs || currentWs.readyState !== WebSocket.OPEN) return;
          const b64 = pcmFloat32ToBase64(ev.inputBuffer.getChannelData(0));
          currentWs.send(JSON.stringify({ audio: b64 }));
        };
      };
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Could not initialize voice microphone.");
      stopVoiceSession();
    }
  };

  const sendVoiceTextPrompt = () => {
    const text = voicePrompt.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text }));
    setVoiceLogs((prev) => [...prev.slice(-24), { id: `txt-${Date.now()}`, speaker: "You", text }]);
    setVoicePrompt("");
  };

  const sendChatMessage = async () => {
    const text = chatInput.trim();
    if (!text || chatLoading) return;
    const nextHistory: ChatMessage[] = [
      ...messages,
      { id: `u-${Date.now()}`, role: "user", text },
    ];
    setMessages(nextHistory);
    setChatInput("");
    setChatLoading(true);
    setChatError("");

    try {
      if (!online || chatModel === "edge-local") {
        const edgeRes = await runOfflineOrLocalAdvisor({
          prompt: text,
          job,
          walk,
          fix,
          masternexEndpointUrl: field.integrationSettings.masternexEndpointUrl,
          masternexModelId: field.integrationSettings.masternexModelId,
          preferMasternex: true,
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: "model",
            text: edgeRes.text,
            model: edgeRes.engine,
          },
        ]);
        return;
      }

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: chatModel,
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          parcelContext: {
            code: job.code,
            address: job.address,
            place: job.place,
            roofClass: job.roofClass,
            pitchLabel: job.pitchLabel,
            material: job.truthLabel,
            storm: job.storm,
            frames: `${walk.frames}/${job.frameTarget}`,
            scaleFt: walk.scaleFt,
            photosAttached: (walk.photos ?? []).length,
            fieldNotes: walk.fieldNotes ?? "",
          },
        }),
      });
      const json = (await res.json()) as { text?: string; model?: string; error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Chat request failed (${res.status})`);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: "model",
          text: json.text || "",
          model: json.model || chatModel,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Chat request failed.");
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-label="Fieldwright AI Intelligence Desk"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-line-strong bg-paper text-ink">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="eyebrow">{job.code} · {job.address}</p>
            <h2 className="wordmark text-xl">Field AI &amp; Grounding Desk</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (voiceActive) stopVoiceSession();
              onClose();
            }}
            aria-label="Close Field AI Desk"
            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-line-strong bg-elevated text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="grid grid-cols-5 border-b border-line bg-elevated">
          {(
            [
              { id: "edge", label: "Edge AI", icon: Cpu },
              { id: "triage", label: "Triage", icon: Scale },
              { id: "maps", label: "Maps Info", icon: MapPin },
              { id: "voice", label: "Voice", icon: Mic },
              { id: "chat", label: "Advisor", icon: MessageSquare },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-11 items-center justify-center gap-1 border-r border-line last:border-r-0 px-1.5 text-[11px] font-medium ${active ? "bg-ink text-paper" : "text-ink"}`}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {!online && (
          <div className="border-b border-review bg-paper-warm px-4 py-2 text-xs text-review">
            OFFLINE MODE ACTIVE: Edge AI, offline Whisper Voice Memos, and Local/Masternex Advisor run without signal. Toggle ONLINE for cloud Gemini triage &amp; Maps grounding.
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {tab === "triage" && (
            <div className="space-y-4">
              <div className="border border-line bg-elevated p-3">
                <p className="eyebrow">Calibrated Decisions API · gemini-decision-1</p>
                <p className="mt-1 text-sm text-sage">
                  Scores acute storm claim probability, fall-arrest harness mandate, seal readiness, dispatch class, and waterproofing severity rubric over {job.code}.
                </p>
                {latestPhoto && (
                  <label className="mt-2.5 flex items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={includePhoto}
                      onChange={(e) => setIncludePhoto(e.target.checked)}
                    />
                    <span>Include latest attached site photo (#{latestPhoto.seq}: {latestPhoto.filename})</span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={!online || triageLoading}
                  onClick={() => void runTriage()}
                  className="mt-3 min-h-11 w-full bg-ink px-4 text-sm font-medium text-paper disabled:opacity-40"
                >
                  {triageLoading ? "Running calibrated triage..." : "Evaluate active parcel"}
                </button>
                {triageError && <p className="mt-2 text-xs text-oxblood">{triageError}</p>}
              </div>

              {triageData && (
                <div className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-3">
                    {([
                      ["Acute Storm Damage", triageData.answers.acute_storm_damage],
                      ["Harness Required", triageData.answers.harness_required],
                      ["Seal Readiness", triageData.answers.seal_readiness],
                    ] as const).map(([label, ans]) => (
                      <div key={label} className="border border-line p-3">
                        <p className="eyebrow">{label}</p>
                        {ans ? (
                          <>
                            <p className="stat mt-1 text-xl text-ink">
                              {ans.noul >= 0.5 ? "YES" : "NO"} · {Math.round(ans.noul * 100)}%
                            </p>
                            <p className="stat text-xs text-sage">
                              Confidence {Math.round(ans.confidence * 100)}%
                            </p>
                          </>
                        ) : (
                          <p className="text-xs text-sage">No answer</p>
                        )}
                      </div>
                    ))}
                  </div>

                  {triageData.answers.dispatch_routing && (
                    <div className="border border-line p-3">
                      <p className="eyebrow">Dispatch routing (choice)</p>
                      <p className="wordmark mt-1 text-lg text-ink">
                        {triageData.answers.dispatch_routing.choice.replace(/_/g, " ")}
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {Object.entries(triageData.answers.dispatch_routing.probabilities)
                          .sort(([, a], [, b]) => b - a)
                          .map(([key, prob]) => (
                            <div key={key} className="flex items-center gap-2 text-xs">
                              <span className="w-32 truncate font-mono text-sage">{key}</span>
                              <div className="h-2 flex-1 bg-paper-deep">
                                <div className="h-full bg-ink" style={{ width: `${Math.round(prob * 100)}%` }} />
                              </div>
                              <span className="stat w-10 text-right">{Math.round(prob * 100)}%</span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {triageData.answers.severity_rubric && (
                    <div className="border border-line p-3">
                      <div className="flex items-baseline justify-between">
                        <p className="eyebrow">Damage severity rubric (0–3)</p>
                        <span className="stat text-base font-semibold text-oxblood">
                          {triageData.answers.severity_rubric.score.toFixed(2)} / 3.00
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {Object.entries(triageData.answers.severity_rubric.legend).map(([idx, desc]) => {
                          const prob = triageData.answers.severity_rubric?.probabilities[idx] ?? 0;
                          return (
                            <li key={idx} className="flex items-baseline justify-between gap-2 border-t border-line pt-1.5">
                              <span className="text-ink">{desc}</span>
                              <span className="stat shrink-0 text-sage">{Math.round(prob * 100)}%</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === "maps" && (
            <div className="space-y-4">
              <div className="border border-line bg-elevated p-3 space-y-2.5">
                <p className="eyebrow">Google Maps Grounding · gemini-4-hydrogen</p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    "roofing supply warehouse and shingle yards near site",
                    "hardware store for emergency tarping and fasteners",
                    "municipal building permit office near site",
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!online || mapsLoading}
                      onClick={() => void runMapsGrounding(preset)}
                      className="min-h-9 border border-line-strong bg-paper px-2.5 text-xs text-ink"
                    >
                      {preset.split(" near")[0]}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={mapsQuery}
                    onChange={(e) => setMapsQuery(e.target.value)}
                    placeholder="Ask about nearby suppliers, disposal yards, or site access..."
                    className="min-h-11 flex-1 border border-line-strong bg-paper px-3 text-sm text-ink"
                  />
                  <button
                    type="button"
                    disabled={!online || mapsLoading || !mapsQuery.trim()}
                    onClick={() => void runMapsGrounding()}
                    className="min-h-11 bg-ink px-4 text-xs font-medium text-paper disabled:opacity-40"
                  >
                    {mapsLoading ? "Searching..." : "Ground"}
                  </button>
                </div>
                {mapsError && <p className="text-xs text-oxblood">{mapsError}</p>}
              </div>

              {mapsText && (
                <div className="border border-line p-3 text-sm whitespace-pre-wrap text-ink">
                  {mapsText}
                </div>
              )}

              {mapsPlaces.length > 0 && (
                <div className="border border-line">
                  <div className="border-b border-line bg-elevated px-3 py-2">
                    <p className="eyebrow">Google Maps Grounded Sources ({mapsPlaces.length})</p>
                  </div>
                  <ul>
                    {mapsPlaces.map((place, i) => (
                      <li key={`${place.uri}-${i}`} className="border-b border-line p-3 last:border-b-0">
                        <a
                          href={place.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal underline underline-offset-2"
                        >
                          <span>{place.title}</span>
                          <ExternalLink className="size-3.5" aria-hidden />
                        </a>
                        {place.reviewSnippets.length > 0 && (
                          <ul className="mt-1.5 space-y-1 text-xs text-sage">
                            {place.reviewSnippets.slice(0, 2).map((rev, j) => (
                              <li key={j}>
                                “{rev.text || rev.title}”{" "}
                                <a
                                  href={rev.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="underline"
                                >
                                  Source
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tab === "voice" && (
            <div className="space-y-4">
              <div className="border border-line bg-elevated p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow">Voice Walkthrough &amp; Memo Extractor</p>
                  <label className="flex items-center gap-1.5 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={autoExtract}
                      onChange={(e) => setAutoExtract(e.target.checked)}
                    />
                    <span>Auto-attach JSON findings</span>
                  </label>
                </div>
                <p className="text-sm text-sage">
                  Speak field defects hands-free on {job.code} ({job.pitchLabel}) via live audio or record a voice memo to automatically transcribe and attach structured JSON findings to roof planes.
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                  {!voiceActive ? (
                    <button
                      type="button"
                      disabled={!online || voiceConnecting || memoRecording}
                      onClick={() => void startVoiceSession()}
                      className="inline-flex min-h-11 items-center justify-center gap-2 bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
                    >
                      <Radio className="size-4" aria-hidden />
                      <span>{voiceConnecting ? "Connecting live..." : "Start Live Voice"}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceSession}
                      className="inline-flex min-h-11 items-center justify-center gap-2 bg-oxblood px-3 text-xs font-medium text-paper"
                    >
                      <MicOff className="size-4" aria-hidden />
                      <span>End Live Voice</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={voiceActive || extractBusy}
                    onClick={() => void toggleVoiceMemoRecording()}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 border px-3 text-xs font-medium disabled:opacity-40 ${memoRecording ? "border-oxblood bg-oxblood text-paper" : "border-ink bg-paper text-ink"}`}
                  >
                    {memoRecording ? <Square className="size-3.5" aria-hidden /> : <Mic className="size-4" aria-hidden />}
                    <span>
                      {memoRecording
                        ? "Stop & Extract JSON"
                        : extractBusy
                          ? "Transcribing memo..."
                          : online
                            ? "Record Voice Memo"
                            : "Offline Whisper Memo"}
                    </span>
                  </button>
                </div>

                {!online && (
                  <div className="flex gap-2 border-t border-line pt-2">
                    <input
                      type="text"
                      value={voicePrompt}
                      onChange={(e) => setVoicePrompt(e.target.value)}
                      placeholder="Offline speech/text -> JSON (e.g. Missing ridge cap on north slope)"
                      className="min-h-10 flex-1 border border-line-strong bg-paper px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={!voicePrompt.trim() || extractBusy}
                      onClick={() => {
                        const txt = voicePrompt.trim();
                        if (!txt) return;
                        setVoiceLogs((prev) => [...prev.slice(-24), { id: `off-${Date.now()}`, speaker: "You", text: txt }]);
                        setVoicePrompt("");
                        void extractVoiceFindings({ transcript: txt });
                      }}
                      className="min-h-10 border border-ink bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
                    >
                      Parse JSON
                    </button>
                  </div>
                )}

                {voiceActive && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={voicePrompt}
                      onChange={(e) => setVoicePrompt(e.target.value)}
                      placeholder="Whisper note or command (e.g. Granule loss on north slope near ridge)"
                      className="min-h-11 flex-1 border border-line-strong bg-paper px-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={sendVoiceTextPrompt}
                      className="min-h-11 border border-ink px-3 text-xs font-medium"
                    >
                      Send
                    </button>
                  </div>
                )}

                {extractStatus && <p className="stat text-xs text-verified">{extractStatus}</p>}
                {voiceError && <p className="text-xs text-oxblood">{voiceError}</p>}
              </div>

              <div className="border border-line p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="eyebrow">Attached JSON Findings ({(walk.voiceFindings ?? []).length})</p>
                  <button
                    type="button"
                    onClick={() => setShowJsonPreview((v) => !v)}
                    className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-elevated px-2 text-[11px] text-ink"
                  >
                    <Code2 className="size-3" aria-hidden />
                    <span>{showJsonPreview ? "Hide JSON" : "JSON"}</span>
                  </button>
                </div>

                {(walk.voiceFindings ?? []).length === 0 ? (
                  <p className="text-xs text-sage">
                    No voice-extracted findings attached to {job.code} yet. Speak an observation like “Lifted flashing on west hip” in live voice or record a voice memo above.
                  </p>
                ) : showJsonPreview ? (
                  <pre className="max-h-56 overflow-auto border border-line bg-elevated p-2.5 text-[11px] font-mono text-ink">
                    {JSON.stringify(walk.voiceFindings, null, 2)}
                  </pre>
                ) : (
                  <ul className="space-y-2">
                    {(walk.voiceFindings ?? []).map((vf) => (
                      <li key={vf.id} className="border border-line bg-elevated p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium text-ink">
                              {vf.label}{" "}
                              <span className={`stamp ml-1 ${vf.severity === "severe" ? "text-oxblood" : vf.severity === "moderate" ? "text-review" : "text-teal"}`}>
                                {vf.severity}
                              </span>
                            </p>
                            <p className="stat text-[11px] text-sage">
                              Plane {vf.planeId.toUpperCase()} · {vf.category} · {Math.round(vf.confidence * 100)}%
                            </p>
                          </div>
                          {!field.packets.some((p) => p.jobId === job.id) && (
                            <button
                              type="button"
                              aria-label={`Remove finding ${vf.label}`}
                              onClick={() => field.removeVoiceFinding(vf.id)}
                              className="inline-flex min-h-8 min-w-8 items-center justify-center border border-oxblood text-oxblood"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-ink">{vf.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border border-line p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="eyebrow">Voice transcript stream</p>
                  {voiceLogs.some((l) => l.speaker === "You") && (
                    <button
                      type="button"
                      disabled={!online || extractBusy}
                      onClick={() => {
                        const combined = voiceLogs
                          .filter((l) => l.speaker === "You")
                          .map((l) => l.text)
                          .join(" ");
                        if (combined.trim()) void extractVoiceFindings({ transcript: combined });
                      }}
                      className="min-h-8 border border-line-strong bg-elevated px-2 text-[11px] font-medium text-ink disabled:opacity-40"
                    >
                      {extractBusy ? "Extracting..." : "Extract from transcript"}
                    </button>
                  )}
                </div>
                {voiceLogs.length === 0 ? (
                  <p className="text-xs text-sage">
                    {voiceActive ? "Listening on microphone (16kHz PCM)..." : "Start a live session or record a voice memo."}
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {voiceLogs.map((entry) => (
                      <li key={entry.id} className="border-t border-line pt-2 first:border-t-0 first:pt-0">
                        <span className="stat text-xs font-semibold text-teal">{entry.speaker}: </span>
                        <span className="text-ink">{entry.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {tab === "chat" && (
            <div className="flex h-full flex-col gap-3">
              <div className="border border-line bg-elevated p-3">
                <label className="block text-xs text-sage">
                  Model route
                  <select
                    value={chatModel}
                    onChange={(e) => setChatModel(e.target.value as ChatModelId)}
                    className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-sm text-ink"
                  >
                    {CHAT_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — {m.hint}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div ref={chatScrollRef} className="min-h-64 flex-1 space-y-3 overflow-y-auto border border-line p-3">
                {messages.length === 0 ? (
                  <div className="space-y-2 text-sm text-sage">
                    <p>Ask the Fieldwright Advisor about {job.code} ({job.roofClass}, {job.pitchLabel}), ST-CoMerge false valleys, waste factors, or AUCTUM sealing rules.</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {[
                        "Verify our waste allowance & ridge/hip linear takeoff.",
                        "Explain why ST-CoMerge pruned the false valley here.",
                        "What safety precautions apply before climbing this pitch?",
                      ].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setChatInput(q)}
                          className="min-h-9 border border-line-strong bg-elevated px-2.5 text-left text-xs text-ink"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`border p-3 text-sm ${msg.role === "user" ? "border-ink bg-elevated" : "border-line bg-paper"}`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[11px] font-mono text-sage">
                        <span>{msg.role === "user" ? "INSPECTOR" : "FIELDWRIGHT DESK"}</span>
                        {msg.model && <span>{msg.model}</span>}
                      </div>
                      <p className="whitespace-pre-wrap text-ink">{msg.text}</p>
                    </div>
                  ))
                )}
                {chatLoading && (
                  <p className="stat flex items-center gap-1.5 text-xs text-sage">
                    <CheckCircle2 className="size-3.5" />
                    <span>Thinking with {chatModel}...</span>
                  </p>
                )}
              </div>

              {chatError && <p className="text-xs text-oxblood">{chatError}</p>}

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendChatMessage();
                }}
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Message ${chatModel}...`}
                  className="min-h-11 flex-1 border border-line-strong bg-paper px-3 text-sm text-ink"
                />
                <button
                  type="submit"
                  disabled={chatLoading || !chatInput.trim()}
                  className="inline-flex min-h-11 items-center gap-1.5 bg-ink px-4 text-xs font-medium text-paper disabled:opacity-40"
                >
                  <Send className="size-3.5" aria-hidden />
                  <span>{online && chatModel !== "edge-local" ? "Send" : "Run Edge"}</span>
                </button>
              </form>
            </div>
          )}

          {tab === "edge" && (
            <OfflineEdgeDesk job={job} walk={walk} fix={fix} online={online} />
          )}
        </div>
      </div>
    </div>
  );
}
