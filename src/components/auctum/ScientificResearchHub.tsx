import { useState } from "react";
import {
  FileText,
  Globe,
  MapPin,
  Search,
  Sparkles,
  UploadCloud,
  Volume2,
} from "lucide-react";
import { aiBlocked, isAiBlocked, type AiBlocked } from "../../auctum/aiGuard";

/** Turns a failed AI call into a readable block: what happened and what to do. */
async function readBlocked(res: Response | null): Promise<AiBlocked> {
  if (!res) return aiBlocked(navigator.onLine ? "AI_UPSTREAM_FAILED" : "AI_OFFLINE");
  try {
    const data = (await res.json()) as { blocked?: unknown };
    if (isAiBlocked(data.blocked)) return data.blocked;
  } catch {
    // fall through
  }
  return aiBlocked("AI_UPSTREAM_FAILED");
}

function BlockedNotice({ blocked }: { blocked: AiBlocked }) {
  return (
    <div role="status" className="mt-4 border border-review bg-elevated p-3 text-sm">
      <p className="font-semibold text-ink">{blocked.reason}</p>
      <p className="mt-1 text-ink-soft">{blocked.remedy}</p>
      <p className="stat mt-1 text-xs text-sage">{blocked.code}</p>
    </div>
  );
}

export function ScientificResearchHub() {
  const [activeTab, setActiveTab] = useState<"search" | "docs" | "translate" | "maps">("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResult, setSearchResult] = useState<string | null>(null);
  const [searchBlocked, setSearchBlocked] = useState<AiBlocked | null>(null);
  const [docBlocked, setDocBlocked] = useState<AiBlocked | null>(null);
  const [translateBlocked, setTranslateBlocked] = useState<AiBlocked | null>(null);
  const [searching, setSearching] = useState(false);

  // Document analysis state
  const [docText, setDocText] = useState("");
  const [docAnalysis, setDocAnalysis] = useState<string | null>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);

  // Live translation state
  const [sourceText, setSourceText] = useState("");
  const [targetLang, setTargetLang] = useState("vi");
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);

  // Maps / spatial grounding state

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchResult(null);
    setSearchBlocked(null);
    let res: Response | null = null;
    try {
      res = await fetch("/api/v1/research/embed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery }),
      });
      if (res.ok) {
        const data = (await res.json()) as { summary?: string };
        if (data.summary) setSearchResult(data.summary);
        else setSearchBlocked(aiBlocked("AI_EMPTY_RESPONSE"));
      } else {
        setSearchBlocked(await readBlocked(res));
      }
    } catch {
      setSearchBlocked(await readBlocked(null));
    } finally {
      setSearching(false);
    }
  };

  const handleAnalyzeDoc = async () => {
    if (!docText.trim()) return;
    setAnalyzingDoc(true);
    setDocAnalysis(null);
    setDocBlocked(null);
    try {
      const res = await fetch("/api/v1/research/analyze-doc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: docText }),
      });
      if (res.ok) {
        const data = (await res.json()) as { analysis?: string };
        if (data.analysis) setDocAnalysis(data.analysis);
        else setDocBlocked(aiBlocked("AI_EMPTY_RESPONSE"));
      } else {
        setDocBlocked(await readBlocked(res));
      }
    } catch {
      setDocBlocked(await readBlocked(null));
    } finally {
      setAnalyzingDoc(false);
    }
  };

  const handleTranslate = async () => {
    if (!sourceText.trim()) return;
    setTranslating(true);
    setTranslatedText(null);
    setTranslateBlocked(null);
    try {
      const res = await fetch("/api/v1/research/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sourceText, targetLang }),
      });
      if (res.ok) {
        const data = (await res.json()) as { translated?: string };
        if (data.translated) setTranslatedText(data.translated);
        else setTranslateBlocked(aiBlocked("AI_EMPTY_RESPONSE"));
      } else {
        setTranslateBlocked(await readBlocked(res));
      }
    } catch {
      setTranslateBlocked(await readBlocked(null));
    } finally {
      setTranslating(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4">
      <header className="flex flex-col gap-3 border-b border-line pb-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow">Research helper · AI answers are advice only</p>
          <h1 className="wordmark text-3xl">Advanced Research, Search &amp; Document Workbench</h1>
          <p className="mt-1 max-w-3xl text-sm text-sage">
            Ask research questions, review a document and translate field notes. Phone numbers, emails and ID numbers are
            removed before anything is sent to the AI service. A person decides compliance.
          </p>
        </div>
      </header>

      {/* Navigation tabs */}
      <div className="flex gap-2 overflow-x-auto border-b border-line pb-2" role="tablist" aria-label="Research Hub tools">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "search"}
          onClick={() => setActiveTab("search")}
          className={`inline-flex min-h-12 items-center gap-2 border px-4 text-sm font-semibold ${
            activeTab === "search" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
          }`}
        >
          <Search className="size-4" aria-hidden />
          <span>Semantic Search &amp; Corpus</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "docs"}
          onClick={() => setActiveTab("docs")}
          className={`inline-flex min-h-12 items-center gap-2 border px-4 text-sm font-semibold ${
            activeTab === "docs" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
          }`}
        >
          <FileText className="size-4" aria-hidden />
          <span>Document &amp; File Analyzer</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "translate"}
          onClick={() => setActiveTab("translate")}
          className={`inline-flex min-h-12 items-center gap-2 border px-4 text-sm font-semibold ${
            activeTab === "translate" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
          }`}
        >
          <Globe className="size-4" aria-hidden />
          <span>Live Field Translation</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "maps"}
          onClick={() => setActiveTab("maps")}
          className={`inline-flex min-h-12 items-center gap-2 border px-4 text-sm font-semibold ${
            activeTab === "maps" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
          }`}
        >
          <MapPin className="size-4" aria-hidden />
          <span>Map lookups</span>
        </button>
      </div>

      {/* TAB 1: Semantic Search & Corpus */}
      {activeTab === "search" && (
        <div className="space-y-5">
          <form onSubmit={handleSemanticSearch} className="border border-line-strong bg-paper p-4">
            <p className="eyebrow">AI research summary</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Ask a research question</h2>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Enter research query (e.g., 'basaltic soil Pichia yeast fermentation' or 'EUDR geospatial verification')..."
                className="min-h-12 flex-1 border border-line-strong bg-paper px-3 text-sm text-ink placeholder:text-sage"
              />
              <button
                type="submit"
                disabled={searching}
                className="inline-flex min-h-12 shrink-0 items-center gap-2 border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-50"
              >
                <Sparkles className="size-4" aria-hidden />
                <span>{searching ? "Searching..." : "Ask"}</span>
              </button>
            </div>

            {searchResult && (
              <div className="mt-4 border border-line-strong bg-elevated p-3 text-xs">
                <p className="font-medium text-ink-soft">AI summary · advice only, check the sources yourself</p>
                <p className="mt-1 text-ink">{searchResult}</p>
              </div>
            )}
            {searchBlocked && <BlockedNotice blocked={searchBlocked} />}
          </form>

          <section className="border border-line bg-paper p-4 text-sm text-ink-soft">
            <p className="eyebrow">Research library</p>
            <p className="mt-1">
              No research library is connected yet, so there are no matched papers or similarity scores to show.
            </p>
          </section>
        </div>
      )}

      {/* TAB 2: Document & File Analyzer */}
      {activeTab === "docs" && (
        <div className="space-y-5">
          <section className="border border-line-strong bg-paper p-4">
            <p className="eyebrow">AI document review</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Upload / Paste PDF, Word, Excel or Compliance Data</h2>
            <p className="mt-1 text-xs text-sage">
              Extract structured data, EUDR compliance flags, and summary points from complex agricultural audit documents.
            </p>

            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDocText(
                      "EUDR COMPLIANCE AUDIT CERTIFICATE\nPlot Ref: PLOT-261211-AB12\nFarmer: DL-0142 (Pseudonymized)\nCoordinates: Polygon geometry verified against Hansen Global Forest Change 2020 baseline.\nDeforestation Detected: FALSE\nFertilizer Drawdown: NPK 16-8-16 (4 bags applied).\nAuditor Remarks: Boundary stakes verified intact. No protected forest incursion.",
                    )
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 border border-line-strong bg-elevated px-3 text-xs font-medium text-ink hover:border-ink"
                >
                  <UploadCloud className="size-3.5 text-teal" aria-hidden />
                  <span>Load Sample EUDR PDF Text</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDocText(
                      "COFFEE SETTLEMENT INVOICE #261212\nLot: LOT-261212-01 (Dak Lak Robusta FAQ)\nGrams: 453,592g (1,000 lbs)\nCup Score: 84 (Fine Robusta Washed)\nFloor Price Rule: $3,000.00 verified floor applied.\nFarmer Payout: 3,000.00 USD (85% share allocated).",
                    )
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 border border-line-strong bg-elevated px-3 text-xs font-medium text-ink hover:border-ink"
                >
                  <FileText className="size-3.5 text-verified" aria-hidden />
                  <span>Load Sample Invoice / Settlement Excel</span>
                </button>
              </div>

              <textarea
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                rows={6}
                placeholder="Paste document text or drop file payload here..."
                className="w-full border border-line-strong bg-paper p-3 text-xs text-ink placeholder:text-sage font-mono"
              />

              <button
                type="button"
                disabled={analyzingDoc || !docText.trim()}
                onClick={() => void handleAnalyzeDoc()}
                className="inline-flex min-h-12 items-center gap-2 border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-50"
              >
                <Sparkles className="size-4" aria-hidden />
                <span>{analyzingDoc ? "Analyzing Document..." : "Review document"}</span>
              </button>
            </div>

            {docAnalysis && (
              <div className="mt-4 border border-line-strong bg-elevated p-4 text-sm">
                <p className="eyebrow">AI review · advice only, a person decides compliance</p>
                <p className="mt-1 whitespace-pre-wrap font-medium text-ink">{docAnalysis}</p>
              </div>
            )}
            {docBlocked && <BlockedNotice blocked={docBlocked} />}
          </section>
        </div>
      )}

      {/* TAB 3: Live Field Translation */}
      {activeTab === "translate" && (
        <div className="space-y-5">
          <section className="border border-line-strong bg-paper p-4">
            <p className="eyebrow">Gemini-4-Live Translate Bridge</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Real-Time Multilingual Field Communication</h2>
            <p className="mt-1 text-xs text-sage">
              Translate field observations and cooperative audit conversations between collectors and local farmers instantly.
            </p>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-ink">
                  <span className="eyebrow">Source Text (English / Field Note)</span>
                </label>
                <textarea
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  rows={4}
                  className="w-full border border-line-strong bg-paper p-3 text-sm text-ink"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="eyebrow">Target Language</span>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="min-h-10 border border-line-strong bg-paper px-3 text-xs font-medium text-ink"
                  >
                    <option value="vi">Vietnamese (Tiếng Việt)</option>
                    <option value="es">Spanish (Español)</option>
                    <option value="fr">French (Français)</option>
                  </select>
                </div>
                <div className="min-h-28 border border-line bg-elevated/60 p-3 text-sm text-ink">
                  <p className="eyebrow">Machine translation · check before sharing</p>
                  <p className="mt-1 font-medium">{translating ? "Translating..." : translatedText ?? "Click translate..."}</p>
                </div>
              </div>
            </div>

            {translateBlocked && <BlockedNotice blocked={translateBlocked} />}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={translating || !sourceText.trim()}
                onClick={() => void handleTranslate()}
                className="inline-flex min-h-12 items-center gap-2 border border-ink bg-ink px-5 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-50"
              >
                <Volume2 className="size-4" aria-hidden />
                <span>{translating ? "Translating..." : "Translate text"}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Map lookups (not connected) */}
      {activeTab === "maps" && (
        <div className="space-y-5">
          <section className="border border-line-strong bg-paper p-4">
            <p className="eyebrow">Map lookups</p>
            <h2 className="mt-1 text-lg font-semibold text-ink">Deforestation and land-cover checks</h2>
            <BlockedNotice blocked={aiBlocked("AI_FEATURE_NOT_CONNECTED")} />
          </section>
        </div>
      )}
    </div>
  );
}
