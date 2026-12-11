import { useEffect, useState } from "react";
import { BookOpen, Database, ExternalLink, RefreshCw, Search, Sparkles } from "lucide-react";

type RadarItem = {
  id: string;
  source: "OpenAlex" | "Semantic Scholar" | "PubMed" | "Hugging Face";
  title: string;
  subtitle: string;
  year: string;
  metric: string;
  url: string;
  snippet: string;
};

type RadarResponse = {
  query: string;
  scannedAt: string;
  results: RadarItem[];
  warnings: string[];
  externalPortals: Array<{ name: string; url: string }>;
};

const RADAR_CACHE_KEY = "fieldwright-research-radar-cache-v1";

const PRESET_QUERIES: Array<{ label: string; q: string; topic: string }> = [
  {
    label: "UAV Photogrammetry & 3DGS Roofs",
    q: "roof photogrammetry thermal inspection",
    topic: "all",
  },
  {
    label: "Roboflow RF-DETR & Edge ONNX",
    q: "depth-anything-small onnx",
    topic: "huggingface",
  },
  {
    label: "Roofing Heat Stress & Fall Risk (PubMed)",
    q: "roofing heat stress ergonomics fall safety",
    topic: "pubmed",
  },
  {
    label: "Masonry & Shingle Crack Detection",
    q: "roof damage detection YOLO SAM",
    topic: "all",
  },
];

const CURATED_SYNTHESIS: Array<{
  ecosystem: string;
  upgrade: string;
  status: "Integrated" | "Edge Ready" | "Advisory";
  summary: string;
}> = [
  {
    ecosystem: "Roboflow + RF-DETR + SAM 2",
    upgrade: "RF-DETR Nano (DINOv2 Backbone) + Tile-Sliced Hail/Moisture Masks",
    status: "Edge Ready",
    summary:
      "Apache-2.0 real-time detection transformer built for weathered shingles & 4K aerial tiling without anchor-box drift; pairs directly with SAM 2 moisture area masks.",
  },
  {
    ecosystem: "Hugging Face Transformers.js v4",
    upgrade: "WebNN NPU Probe + Depth Anything V2 Small (49 MB ONNX)",
    status: "Integrated",
    summary:
      "Browser Cache Storage pre-warming now includes monocular depth estimation alongside Whisper-Tiny ASR, CLIP ViT-B/32 defect scoring, and LaMini-Flan-T5.",
  },
  {
    ecosystem: "XDA / Snapdragon Hexagon NPU",
    upgrade: "Screen WakeLock + Battery/Thermal Stride Guard + FastRPC/QNN Path",
    status: "Integrated",
    summary:
      "Prevents mid-climb screen locking via navigator.wakeLock, inspects battery discharge rate before GPU/NPU passes, and documents Termux Hexagon HTP offload.",
  },
  {
    ecosystem: "PubMed / NIOSH ISO-7243",
    upgrade: "Roof Deck WBGT Microclimate & Steep-Slope Balance Gate",
    status: "Integrated",
    summary:
      "Clinical studies link roof deck solar load (+15°F above ambient) and fall-arrest PPE to postural balance loss; Survey now computes live WBGT work/rest & hydration rates.",
  },
  {
    ecosystem: "Consensus · OpenAlex · Semantic Scholar · Wiley · SciSpace",
    upgrade: "ThermalGaussian (RGB-TIR Fusion) & 5-Tier UAV Inspection Stack",
    status: "Advisory",
    summary:
      "Cross-source 2025–2026 literature converges on fused RGB + radiometric TIR (pre-sunrise/post-sunset ΔT) and 3DGS real-time reconstruction achieving 87–92% mAP.",
  },
];

export function ResearchRadarPanel({ online }: { online: boolean }) {
  const [query, setQuery] = useState("roof photogrammetry thermal inspection");
  const [topic, setTopic] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<RadarResponse | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(RADAR_CACHE_KEY);
      if (raw) {
        setData(JSON.parse(raw) as RadarResponse);
      }
    } catch {
      // ignore invalid cache
    }
  }, []);

  const runScan = async (overrideQ?: string, overrideTopic?: string) => {
    const q = (overrideQ ?? query).trim();
    const t = overrideTopic ?? topic;
    if (!q || !online) return;
    if (overrideQ) setQuery(overrideQ);
    if (overrideTopic) setTopic(overrideTopic);
    setLoading(true);
    setError("");
    try {
      const resp = await fetch(`/api/research/scan?q=${encodeURIComponent(q)}&topic=${encodeURIComponent(t)}`);
      const json = (await resp.json()) as RadarResponse & { error?: string };
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      setData(json);
      try {
        window.localStorage.setItem(RADAR_CACHE_KEY, JSON.stringify(json));
      } catch {
        // ignore quota
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Live research scan failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-4 border border-line bg-paper p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
        <div>
          <p className="eyebrow text-oxblood">Live Multi-Source R&amp;D Radar</p>
          <h3 className="wordmark text-xl text-ink">
            OpenAlex · Semantic Scholar · PubMed · Hugging Face · Roboflow · XDA
          </h3>
          <p className="mt-1 text-xs text-sage">
            Cross-scan open scientific &amp; edge-AI registries while online and cache citations locally for offline field reference.
          </p>
        </div>
        <span className={`stamp ${online ? "text-verified" : "text-review"}`}>
          {online ? "Live API + Cache" : "Offline Cache Only"}
        </span>
      </div>

      {/* Curated Cross-Source Upgrade Synthesis */}
      <div className="grid gap-2.5 md:grid-cols-2">
        {CURATED_SYNTHESIS.map((item) => (
          <article key={item.ecosystem} className="border border-line bg-paper-warm p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="eyebrow text-teal">{item.ecosystem}</span>
              <span
                className={`stamp ${
                  item.status === "Integrated"
                    ? "text-verified"
                    : item.status === "Edge Ready"
                      ? "text-oxblood"
                      : "text-sage"
                }`}
              >
                {item.status}
              </span>
            </div>
            <p className="wordmark mt-1 text-base text-ink">{item.upgrade}</p>
            <p className="mt-1 text-sage">{item.summary}</p>
          </article>
        ))}
      </div>

      {/* Live Scan Controls */}
      <div className="border border-line bg-elevated p-3 space-y-2.5">
        <div className="flex flex-wrap gap-1.5">
          {PRESET_QUERIES.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={!online || loading}
              onClick={() => void runScan(p.q, p.topic)}
              className="min-h-8 border border-line-strong bg-paper px-2.5 text-[11px] text-ink disabled:opacity-40"
            >
              {p.label}
            </button>
          ))}
        </div>

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runScan();
          }}
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Scan OpenAlex, Semantic Scholar, PubMed & Hugging Face..."
            className="min-h-10 min-w-[14rem] flex-1 border border-line-strong bg-paper px-3 text-xs text-ink"
          />
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Filter research database"
            className="min-h-10 border border-line-strong bg-paper px-2.5 text-xs text-ink"
          >
            <option value="all">All Live APIs (4)</option>
            <option value="openalex">OpenAlex / Wiley</option>
            <option value="semanticscholar">Semantic Scholar</option>
            <option value="pubmed">PubMed / NIOSH</option>
            <option value="huggingface">Hugging Face Hub</option>
          </select>
          <button
            type="submit"
            disabled={!online || loading || !query.trim()}
            className="inline-flex min-h-10 items-center gap-1.5 bg-ink px-4 text-xs font-medium text-paper disabled:opacity-40"
          >
            {loading ? <RefreshCw className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
            <span>{loading ? "Scanning..." : "Scan Sources"}</span>
          </button>
        </form>
        {error && <p className="text-xs text-oxblood">{error}</p>}
      </div>

      {/* Federated Portal Jump Links (Consensus, SciSpace, Wiley, Roboflow, XDA) */}
      <div className="flex flex-wrap items-center gap-1.5 border border-line bg-paper-warm px-3 py-2 text-xs">
        <span className="eyebrow mr-1 text-sage">Open direct in:</span>
        {(
          data?.externalPortals ?? [
            { name: "Consensus", url: `https://consensus.app/results/?q=${encodeURIComponent(query)}` },
            { name: "SciSpace", url: `https://scispace.com/search?q=${encodeURIComponent(query)}` },
            { name: "Wiley Scholar Gateway", url: `https://onlinelibrary.wiley.com/action/doSearch?AllField=${encodeURIComponent(query)}` },
            { name: "Roboflow Universe", url: "https://universe.roboflow.com/search?q=roof+hail+thermal+damage" },
            { name: "XDA Android NPU", url: "https://www.xda-developers.com/?s=Snapdragon+NPU+local+AI" },
          ]
        ).map((portal) => (
          <a
            key={portal.name}
            href={portal.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-paper px-2 text-[11px] text-teal underline underline-offset-2"
          >
            <span>{portal.name}</span>
            <ExternalLink className="size-3" aria-hidden />
          </a>
        ))}
      </div>

      {/* Live / Cached Results */}
      {data && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sage">
            <span className="inline-flex items-center gap-1">
              <Database className="size-3.5" aria-hidden />
              <span>
                {data.results.length} indexed records for “{data.query}” (cached{" "}
                {new Date(data.scannedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})
              </span>
            </span>
            {data.warnings.length > 0 && <span className="text-review">{data.warnings.join(" · ")}</span>}
          </div>

          {data.results.length === 0 ? (
            <p className="border border-line p-3 text-xs text-sage">
              No live records matched that query — try one of the engineering preset queries above.
            </p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {data.results.map((item) => (
                <article key={item.id} className="border border-line bg-elevated p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="stamp text-oxblood">{item.source}</span>
                    <span className="stat text-[11px] text-sage">
                      {item.year} · {item.metric}
                    </span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="wordmark block text-sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:text-teal"
                  >
                    {item.title}
                  </a>
                  <p className="text-[11px] text-teal">{item.subtitle}</p>
                  <p className="text-sage">{item.snippet}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {!data && (
        <div className="flex items-center gap-2 border border-dashed border-line-strong p-3 text-xs text-sage">
          <BookOpen className="size-4 shrink-0 text-teal" aria-hidden />
          <span>
            Click any preset or <strong>Scan Sources</strong> while online to fetch real OpenAlex, Semantic Scholar, PubMed, and Hugging Face entries and save them offline.
          </span>
          <Sparkles className="ml-auto size-4 shrink-0 text-oxblood" aria-hidden />
        </div>
      )}
    </section>
  );
}
