import { useState } from "react";
import { BookOpen, Cpu, Download, Layers, Printer, Radar, RotateCcw, Smartphone } from "lucide-react";
import { ResearchRadarPanel } from "@/components/field/ResearchRadarPanel";
import { K_DENSE_ADAPTERS, type DelegateId } from "@/field/model";

export interface SourceRef {
  title: string;
  href: string;
  use: string;
}

type ManualTab = "manual" | "posters" | "tech" | "radar";

const FIELD_SOPS: Array<{
  code: string;
  title: string;
  view: string;
  summary: string;
  steps: string[];
}> = [
  {
    code: "SOP 01",
    title: "Ground Dispatch, Weather Radar & Site Lock",
    view: "Ground",
    summary:
      "Establish parcel context, check live NEXRAD cells and active NWS warnings, and acquire GNSS lock before stepping onto a roof.",
    steps: [
      "Select the parcel in Ground or tap Pin Intake on the map to drop a custom job at live rooftop coordinates.",
      "Toggle Weather Radar on Google Maps Live to verify NOAA NEXRAD precipitation cells, wind gusts, and active storm warning polygons.",
      "If cellular signal drops, switch to Offline Vector Cache (PlatMap) — all parcel geometry and cached packets stay local.",
      "Tap Lock Site / Refresh GNSS to bind horizontal accuracy (m) or record a manual parcel lock in dead zones.",
    ],
  },
  {
    code: "SOP 02",
    title: "Consent, Perimeter Walk & Spatial Gate Closure",
    view: "Survey",
    summary:
      "Clear every spatial consistency gate in sequence so geometry and measurements survive adjuster and engineering audit.",
    steps: [
      "Tap Record Consent first; no frames, photos, or seal records are permitted until CONSENT is logged in the ledger.",
      "Orbit the structure (Walk the Parcel or Record Keyframe) until SAViT-NeRF cross-view normal consistency exceeds 0.85.",
      "For complex hip roofs, run ST-CoMerge once >= 4 keyframes are present to prune false-valley splits.",
      "Confirm the PaddleOCR material/address label, verify the story eave scale reference (ft), and sight roof pitch via the phone clinometer (7:12+ triggers fall-arrest rigging).",
    ],
  },
  {
    code: "SOP 03",
    title: "Photo Evidence Drawer & Voice Memo JSON Findings",
    view: "Survey + Field AI",
    summary:
      "Attach cryptographic timestamped site photos and convert spoken inspection observations directly into pinned JSON defect records.",
    steps: [
      "Open the Photo Drawer in Survey (or snap directly in Phone Camera Rig) to compute SHA-256 image digests stamped with GNSS coordinates, camera bearing, and pitch.",
      "Open Field AI -> Voice tab to launch a live voice session or record an offline-ready voice memo.",
      "With Auto-Extract JSON enabled, spoken observations are transcribed verbatim and parsed into structured JSON findings (planeId, severity, category, detail) pinned to RoofStage.",
      "Attached findings appear in the Condition card immediately and are written as VOICE_FINDING records when the packet seals.",
    ],
  },
  {
    code: "SOP 04",
    title: "SHA-256 Sealing, Bulk ZIP Export & Firestore Sync",
    view: "Vault",
    summary:
      "Seal all consent, spatial, photo, and voice records under a single Merkle commitment and package deliverables for offline handoff.",
    steps: [
      "Tap Seal Packet once all open gates turn Pass. Fieldwright hashes every record sequentially into an immutable chain and computes the Merkle root.",
      "Inspect any sealed packet in Vault to run Verify Chain or Simulate Tamper Drill against stored hashes.",
      "Click Bulk Export All (.zip) to bundle every Evidence JSON, STAC GeoJSON FeatureCollection, Takeoff CSV, and geotagged photo manifest into one portable archive.",
      "When signed in with verified email and online, push sealed packet metadata to Firestore or flush queued Atlas filings from the Offline Outbox.",
    ],
  },
  {
    code: "SOP 05",
    title: "Calibrated Decisions Triage & Atlas Takeoff Filing",
    view: "Atlas + Field AI",
    summary:
      "Evaluate calibrated severity/rigging gates, verify local material suppliers, and issue final takeoff quantities.",
    steps: [
      "Click Evaluate Triage Rubric in Atlas (or open Field AI -> Triage) to run calibrated binary, routing, and 0–3 severity scoring over parcel metrics and photos.",
      "Use Field AI -> Maps Grounding to locate nearby roofing supply distributors, disposal yards, and haul routes.",
      "Tune waste allowance (6%–15%) and installed allowance ($/square), export Takeoff CSV, and click File Atlas Draft.",
    ],
  },
];

const GATE_MATRIX: Array<{ gate: string; threshold: string; blocks: string }> = [
  { gate: "CONSENT", threshold: "Explicit homeowner permission", blocks: "Keyframe walk, photo chain, packet seal" },
  { gate: "SAViT-NeRF Normals", threshold: "Mean confidence >= 0.85", blocks: "Low-angle or blurry perimeter frames" },
  { gate: "ST-CoMerge", threshold: "Prune false valley >= 4 frames", blocks: "Over-segmented hip plane double-counting" },
  { gate: "PaddleOCR Truth", threshold: "Operator label verification", blocks: "Address / pitch misread propagation" },
  { gate: "OBMv2 Eave Scale", threshold: "Story datum ft confirmed", blocks: "Unscaled square footage and linear ridge/eave" },
  { gate: "Site GNSS / Lock", threshold: "GPS fix or manual site confirmation", blocks: "STAC coordinate binding" },
  { gate: "Steep Slope Rig", threshold: "Pitch >= 7:12 (30.3°)", blocks: "Flags mandatory fall-arrest harness gate" },
];

const TECH_LAYERS: Array<{
  layer: string;
  title: string;
  stack: string;
  detail: string;
}> = [
  {
    layer: "L1 · Edge & PWA",
    title: "Offline-First Mobile Field Shell",
    stack: "React 18 · Vite · TypeScript · Zustand · Tailwind v4 · Capacitor Android",
    detail:
      "Responsive 44px-target field layout with Sunlight Paper/High-Contrast toggle, Workbox service-worker asset precaching, persistent local store, and zero-dependency CRC-32 ZIP bundler for cellular dead zones.",
  },
  {
    layer: "L2 · Spatial & Weather GIS",
    title: "Dual-Mode WebGIS, Thermal IR & Radar",
    stack: "@vis.gl/react-google-maps · NOAA NWS API · IEM NEXRAD · Ironbow Thermal Tiles · PlatMap",
    detail:
      "Both Google Maps Live and Offline PlatMap toggle cleanly between Vector, Hybrid Satellite, and Ironbow Thermal Infrared overlays (plus live NEXRAD precipitation radar and NWS alert polygons online).",
  },
  {
    layer: "L3 · On-Device Edge AI Stack",
    title: "Offline Vision Rig, Edge Gallery & WebAI",
    stack: "Hugging Face Transformers.js (CLIP + Whisper) · Google Edge Gallery (Gemma 3n / FunctionGemma) · Masternex.os",
    detail:
      "Pairs RoofStructNet/SAM2/OBMv2 geometry with browser-cached Hugging Face models (Whisper Tiny EN, CLIP ViT-B/32, LaMini-Flan-T5), Android LiteRT Edge Gallery handoffs, and Masternex.os local truck-node OpenAI gateways.",
  },
  {
    layer: "L4 · Multimodal Gemini Proxy",
    title: "Calibrated Triage, Voice-to-JSON & Live Streaming",
    stack: "@google/genai · gemini-decision-1 · gemini-3.5-transcribe · gemini-4-hydrogen · gemini-2.5-flash",
    detail:
      "Server-side Express proxy guards API credentials and exposes calibrated rubric scoring (Decisions API), Google Maps grounded depot lookup, bidirectional WebSocket audio walkthroughs, and schema-enforced voice memo JSON extraction.",
  },
  {
    layer: "L5 · Evidentiary Custody",
    title: "SHA-256 Chain, Merkle Tree & Firestore Sync",
    stack: "WebCrypto SHA-256 · RFC Merkle Root · STAC GeoJSON · Firebase Auth & Firestore",
    detail:
      "Every action—CONSENT, CAPTURE, PHOTO, VOICE_FINDING, ATTEST, CORRECTION, CUSTODY, SEAL—chains chronologically via SHA-256. Verified operators sync parcel & packet metadata to Firestore under strict user-owned security rules.",
  },
];

export function FieldManualSection({
  inferEvery,
  inferMs,
  delegate,
  sources,
  online = true,
  onResetBook,
}: {
  inferEvery: number;
  inferMs: number;
  delegate: DelegateId;
  sources: SourceRef[];
  online?: boolean;
  onResetBook: () => void;
}) {
  const [tab, setTab] = useState<ManualTab>("manual");

  return (
    <section className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="eyebrow">Field manual · illustrated SOPs · system architecture</p>
          <h2 className="wordmark mt-1 text-3xl">Instrument Manual &amp; Technical Brief</h2>
          <p className="mt-2 max-w-2xl text-sm text-sage">
            Fieldwright records defensible roof and structure evidence—consent, perimeter normals, geotagged photos, and
            voice-to-JSON findings sealed in a SHA-256 chain. Current capture budget: every {inferEvery} frame at{" "}
            {inferMs} ms on {delegate.toUpperCase()}.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-11 items-center gap-2 border border-line-strong bg-elevated px-3 text-xs font-medium text-ink"
        >
          <Printer className="size-4" aria-hidden />
          <span>Print Reference Sheet</span>
        </button>
      </div>

      {/* Sub-navigation tabs */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setTab("manual")}
          className={`inline-flex min-h-11 items-center justify-center gap-2 border px-3 text-xs font-medium sm:text-sm ${
            tab === "manual" ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"
          }`}
        >
          <BookOpen className="size-4 shrink-0" aria-hidden />
          <span>User Manual (SOPs)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("posters")}
          className={`inline-flex min-h-11 items-center justify-center gap-2 border px-3 text-xs font-medium sm:text-sm ${
            tab === "posters" ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"
          }`}
        >
          <Layers className="size-4 shrink-0" aria-hidden />
          <span>Procedure Posters (4)</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("tech")}
          className={`inline-flex min-h-11 items-center justify-center gap-2 border px-3 text-xs font-medium sm:text-sm ${
            tab === "tech" ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"
          }`}
        >
          <Cpu className="size-4 shrink-0" aria-hidden />
          <span>Tech Overview</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("radar")}
          className={`inline-flex min-h-11 items-center justify-center gap-2 border px-3 text-xs font-medium sm:text-sm ${
            tab === "radar" ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"
          }`}
        >
          <Radar className="size-4 shrink-0" aria-hidden />
          <span>R&amp;D Upgrade Radar</span>
        </button>
      </div>

      {/* TAB 1: USER MANUAL */}
      {tab === "manual" && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            {FIELD_SOPS.map((sop) => (
              <article key={sop.code} className="border border-line bg-elevated p-4">
                <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
                  <span className="stat text-xs font-semibold text-oxblood">{sop.code}</span>
                  <span className="stamp text-sage">View: {sop.view}</span>
                </div>
                <h3 className="wordmark mt-2 text-xl text-ink">{sop.title}</h3>
                <p className="mt-1.5 text-xs text-sage">{sop.summary}</p>
                <ol className="mt-3 space-y-2 border-t border-line pt-3 text-xs text-ink">
                  {sop.steps.map((step, idx) => (
                    <li key={idx} className="flex gap-2">
                      <span className="stat shrink-0 text-teal">{String(idx + 1).padStart(2, "0")}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>

          <section className="border border-line bg-paper">
            <div className="border-b border-line bg-paper-warm px-4 py-3">
              <p className="eyebrow">Seal gate reference</p>
              <h3 className="wordmark text-xl">Required Gates &amp; Safety Flags</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-line bg-elevated">
                    <th className="px-3 py-2 font-medium text-sage">Gate</th>
                    <th className="px-3 py-2 font-medium text-sage">Pass Condition</th>
                    <th className="px-3 py-2 font-medium text-sage">Prevents / Mitigates</th>
                  </tr>
                </thead>
                <tbody>
                  {GATE_MATRIX.map((row) => (
                    <tr key={row.gate} className="border-b border-line last:border-b-0">
                      <td className="stat px-3 py-2 font-medium text-ink">{row.gate}</td>
                      <td className="px-3 py-2 text-ink">{row.threshold}</td>
                      <td className="px-3 py-2 text-sage">{row.blocks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ILLUSTRATED PROCEDURE POSTERS */}
      {tab === "posters" && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* POSTER I */}
          <article className="border-2 border-ink bg-paper-warm p-4">
            <div className="flex items-baseline justify-between border-b border-ink pb-2">
              <span className="stat text-xs font-semibold text-oxblood">PLATE I · SOP-WALK-01</span>
              <span className="stat text-[11px] text-sage">REV 2026.12 · HORIZONTAL ORBIT</span>
            </div>
            <h3 className="wordmark mt-2 text-xl">Perimeter Walk, OBMv2 Offset &amp; ST-CoMerge</h3>
            <p className="mt-1 text-xs text-sage">
              Capture 6–8 evenly spaced stations around the eave drip line. Hold the handset steady so SAViT-NeRF cross-view normals pass 0.85, then run ST-CoMerge to prune false hip valleys before locking eave scale.
            </p>
            <div className="mt-3 border border-line bg-paper p-2">
              <svg viewBox="0 0 420 230" className="h-auto w-full" role="img" aria-label="Perimeter orbit and roof plane merge schematic">
                <rect x="0" y="0" width="420" height="230" fill="#f7f7f0" />
                {/* Grid hairlines */}
                <path d="M0 46 H420 M0 92 H420 M0 138 H420 M0 184 H420 M84 0 V230 M168 0 V230 M252 0 V230 M336 0 V230" stroke="#e2e3d7" strokeWidth="0.7" />
                {/* Camera orbit ellipse */}
                <ellipse cx="210" cy="115" rx="168" ry="86" fill="none" stroke="#1a6666" strokeWidth="1.4" strokeDasharray="5 4" />
                {/* Roof outer eave polygon */}
                <polygon points="105,65 315,65 315,165 105,165" fill="#ececd9" stroke="#17231d" strokeWidth="2" />
                {/* OBMv2 inner wall dashed ring */}
                <rect x="121" y="79" width="178" height="72" fill="none" stroke="#4f5c52" strokeWidth="1.2" strokeDasharray="3 3" />
                {/* Hip ridge + hip lines */}
                <line x1="155" y1="115" x2="265" y2="115" stroke="#17231d" strokeWidth="2.4" />
                <line x1="105" y1="65" x2="155" y2="115" stroke="#17231d" strokeWidth="1.8" />
                <line x1="105" y1="165" x2="155" y2="115" stroke="#17231d" strokeWidth="1.8" />
                <line x1="315" y1="65" x2="265" y2="115" stroke="#17231d" strokeWidth="1.8" />
                <line x1="315" y1="165" x2="265" y2="115" stroke="#17231d" strokeWidth="1.8" />
                {/* Pruned false valley line */}
                <line x1="210" y1="65" x2="210" y2="115" stroke="#8c2f22" strokeWidth="1.8" strokeDasharray="4 2" />
                <circle cx="210" cy="90" r="9" fill="#f7f7f0" stroke="#8c2f22" strokeWidth="1.5" />
                <line x1="205" y1="85" x2="215" y2="95" stroke="#8c2f22" strokeWidth="1.6" />
                <line x1="215" y1="85" x2="205" y2="95" stroke="#8c2f22" strokeWidth="1.6" />
                {/* Keyframe camera stations */}
                {[
                  [62, 72, "K1"],
                  [210, 29, "K2"],
                  [358, 72, "K3"],
                  [358, 158, "K4"],
                  [210, 201, "K5"],
                  [62, 158, "K6"],
                ].map(([cx, cy, lbl]) => (
                  <g key={String(lbl)}>
                    <circle cx={Number(cx)} cy={Number(cy)} r="10" fill="#17231d" />
                    <text x={Number(cx)} y={Number(cy) + 3.5} textAnchor="middle" fill="#f1f2ea" fontSize="9" fontFamily="IBM Plex Mono, monospace">
                      {lbl}
                    </text>
                  </g>
                ))}
                {/* Normal sight cone from K2 */}
                <polygon points="210,39 185,78 235,78" fill="#1a6666" fillOpacity="0.18" stroke="#1a6666" strokeWidth="1" />
                {/* Annotations */}
                <text x="12" y="18" fill="#17231d" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">SAViT-NeRF NORMAL GATE &gt;= 0.85</text>
                <text x="226" y="93" fill="#8c2f22" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">FALSE VALLEY PRUNED</text>
                <text x="125" y="147" fill="#4f5c52" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">OBMv2 WALL OFFSET (-1.5 ft)</text>
              </svg>
            </div>
          </article>

          {/* POSTER II */}
          <article className="border-2 border-ink bg-paper-warm p-4">
            <div className="flex items-baseline justify-between border-b border-ink pb-2">
              <span className="stat text-xs font-semibold text-oxblood">PLATE II · SOP-CLINO-02</span>
              <span className="stat text-[11px] text-sage">REV 2026.12 · ELEVATION DATUM</span>
            </div>
            <h3 className="wordmark mt-2 text-xl">Clinometer Pitch Sighting &amp; 7:12 Harness Gate</h3>
            <p className="mt-1 text-xs text-sage">
              Align the camera top edge along the gable rake from the ground, tap Lock Pitch from Phone Attitude, and enter measured eave height (ft). Pitches at or above 7:12 (30.3°) trigger the steep-slope harness gate.
            </p>
            <div className="mt-3 border border-line bg-paper p-2">
              <svg viewBox="0 0 420 230" className="h-auto w-full" role="img" aria-label="Clinometer pitch and eave datum schematic">
                <rect x="0" y="0" width="420" height="230" fill="#f7f7f0" />
                {/* Ground line */}
                <line x1="20" y1="198" x2="400" y2="198" stroke="#17231d" strokeWidth="2" />
                {/* House section */}
                <rect x="175" y="122" width="170" height="76" fill="#ececd9" stroke="#17231d" strokeWidth="1.8" />
                {/* Roof slope 7:12 */}
                <polygon points="155,122 260,52 365,122" fill="#e2dfd1" stroke="#17231d" strokeWidth="2.2" />
                {/* Eave overhang datum rod */}
                <line x1="150" y1="122" x2="150" y2="198" stroke="#1a6666" strokeWidth="1.8" />
                <line x1="144" y1="122" x2="156" y2="122" stroke="#1a6666" strokeWidth="1.8" />
                <line x1="144" y1="198" x2="156" y2="198" stroke="#1a6666" strokeWidth="1.8" />
                <text x="140" y="164" textAnchor="end" fill="#1a6666" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">storyFt</text>
                {/* Operator + Sightline */}
                <circle cx="62" cy="144" r="6" fill="#17231d" />
                <line x1="62" y1="150" x2="62" y2="198" stroke="#17231d" strokeWidth="2.2" />
                <rect x="74" y="138" width="12" height="20" rx="1.5" transform="rotate(-31 80 148)" fill="#1a6666" />
                {/* Sight ray */}
                <line x1="80" y1="148" x2="260" y2="52" stroke="#8c2f22" strokeWidth="1.5" strokeDasharray="5 3" />
                {/* Horizontal reference */}
                <line x1="80" y1="148" x2="145" y2="148" stroke="#4f5c52" strokeWidth="1" strokeDasharray="2 2" />
                {/* Pitch arc & triangle */}
                <polygon points="260,82 308,82 260,54" fill="none" stroke="#8c2f22" strokeWidth="1.4" />
                <text x="275" y="96" fill="#8c2f22" fontSize="9" fontFamily="IBM Plex Mono, monospace">12 RUN</text>
                <text x="255" y="72" textAnchor="end" fill="#8c2f22" fontSize="9" fontFamily="IBM Plex Mono, monospace">7+ RISE</text>
                {/* Harness badge */}
                <rect x="268" y="16" width="136" height="24" fill="#8c2f22" />
                <text x="336" y="31" textAnchor="middle" fill="#f1f2ea" fontSize="9" fontFamily="IBM Plex Mono, monospace">PITCH &gt;= 7:12 HARNESS</text>
                <text x="20" y="216" fill="#4f5c52" fontSize="9" fontFamily="IBM Plex Mono, monospace">PHONE ROLL CALIBRATION: gamma_adj = sight - device_roll</text>
              </svg>
            </div>
          </article>

          {/* POSTER III */}
          <article className="border-2 border-ink bg-paper-warm p-4">
            <div className="flex items-baseline justify-between border-b border-ink pb-2">
              <span className="stat text-xs font-semibold text-oxblood">PLATE III · SOP-CHAIN-03</span>
              <span className="stat text-[11px] text-sage">REV 2026.12 · MERKLE CUSTODY</span>
            </div>
            <h3 className="wordmark mt-2 text-xl">SHA-256 Evidentiary Chain &amp; Offline Zip Bundle</h3>
            <p className="mt-1 text-xs text-sage">
              Each field action chains cryptographically from H₀ to SEAL. Modifying a single byte in any record invalidates every downstream digest and breaks the Vault Merkle root during verification.
            </p>
            <div className="mt-3 border border-line bg-paper p-2">
              <svg viewBox="0 0 420 230" className="h-auto w-full" role="img" aria-label="Cryptographic SHA-256 chain and Merkle root schematic">
                <rect x="0" y="0" width="420" height="230" fill="#f7f7f0" />
                {/* Record Chain Blocks */}
                {[
                  { x: 16, y: 24, label: "1 CONSENT", hash: "sha256:a91c..", col: "#17231d" },
                  { x: 114, y: 24, label: "2 CAPTURE", hash: "sha256:4b0e..", col: "#17231d" },
                  { x: 212, y: 24, label: "3 PHOTO", hash: "sha256:7f29..", col: "#1a6666" },
                  { x: 310, y: 24, label: "4 VOICE", hash: "sha256:c10d..", col: "#8c2f22" },
                ].map((blk, i) => (
                  <g key={blk.label}>
                    <rect x={blk.x} y={blk.y} width="84" height="44" fill="#ececd9" stroke={blk.col} strokeWidth="1.6" />
                    <text x={blk.x + 42} y={blk.y + 17} textAnchor="middle" fill={blk.col} fontSize="8.5" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                      {blk.label}
                    </text>
                    <text x={blk.x + 42} y={blk.y + 33} textAnchor="middle" fill="#4f5c52" fontSize="8" fontFamily="IBM Plex Mono, monospace">
                      {blk.hash}
                    </text>
                    {i < 3 && <line x1={blk.x + 84} y1={blk.y + 22} x2={blk.x + 98} y2={blk.y + 22} stroke="#17231d" strokeWidth="1.5" />}
                  </g>
                ))}
                {/* Pairwise Merkle branches */}
                <line x1="58" y1="68" x2="107" y2="104" stroke="#4f5c52" strokeWidth="1.3" />
                <line x1="156" y1="68" x2="107" y2="104" stroke="#4f5c52" strokeWidth="1.3" />
                <line x1="254" y1="68" x2="303" y2="104" stroke="#4f5c52" strokeWidth="1.3" />
                <line x1="352" y1="68" x2="303" y2="104" stroke="#4f5c52" strokeWidth="1.3" />

                <rect x="65" y="104" width="84" height="26" fill="#e2dfd1" stroke="#17231d" strokeWidth="1.3" />
                <text x="107" y="120" textAnchor="middle" fill="#17231d" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">PAIR H(1||2)</text>
                <rect x="261" y="104" width="84" height="26" fill="#e2dfd1" stroke="#17231d" strokeWidth="1.3" />
                <text x="303" y="120" textAnchor="middle" fill="#17231d" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">PAIR H(3||4)</text>

                <line x1="107" y1="130" x2="210" y2="160" stroke="#17231d" strokeWidth="1.5" />
                <line x1="303" y1="130" x2="210" y2="160" stroke="#17231d" strokeWidth="1.5" />

                {/* Merkle Root Box */}
                <rect x="115" y="160" width="190" height="32" fill="#27693b" />
                <text x="210" y="180" textAnchor="middle" fill="#f1f2ea" fontSize="9.5" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                  MERKLE ROOT · TIER VERIFIED
                </text>
                <text x="210" y="214" textAnchor="middle" fill="#4f5c52" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">
                  OUTPUTS: BULK .ZIP (EVIDENCE + STAC + PHOTOS) &amp; FIRESTORE METADATA
                </text>
              </svg>
            </div>
          </article>

          {/* POSTER IV */}
          <article className="border-2 border-ink bg-paper-warm p-4">
            <div className="flex items-baseline justify-between border-b border-ink pb-2">
              <span className="stat text-xs font-semibold text-oxblood">PLATE IV · SOP-RADAR-04</span>
              <span className="stat text-[11px] text-sage">REV 2026.12 · STORM &amp; VOICE JSON</span>
            </div>
            <h3 className="wordmark mt-2 text-xl">Radar Swath Triage &amp; Voice-to-JSON Pinning</h3>
            <p className="mt-1 text-xs text-sage">
              Cross-check NEXRAD reflectivity cells and NWS polygons on Ground before walking slopes. Inside Survey, dictate roof damage naturally—structured JSON defects pin onto RoofStage planes and hash into Vault.
            </p>
            <div className="mt-3 border border-line bg-paper p-2">
              <svg viewBox="0 0 420 230" className="h-auto w-full" role="img" aria-label="Weather radar polygon and voice to JSON finding pipeline schematic">
                <rect x="0" y="0" width="420" height="230" fill="#f7f7f0" />
                {/* Left side: Storm Polygon & Parcel */}
                <rect x="14" y="16" width="178" height="196" fill="#ececd9" stroke="#17231d" strokeWidth="1.4" />
                <text x="24" y="34" fill="#17231d" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">NWS POLYGON &amp; NEXRAD</text>
                {/* Storm Polygon */}
                <polygon points="34,76 146,52 174,116 112,172 28,144" fill="#8c2f22" fillOpacity="0.16" stroke="#8c2f22" strokeWidth="1.6" />
                {/* Radar cell rings */}
                <ellipse cx="104" cy="110" rx="46" ry="28" fill="#e6c322" fillOpacity="0.32" />
                <ellipse cx="110" cy="108" rx="26" ry="15" fill="#d94126" fillOpacity="0.48" />
                <ellipse cx="113" cy="106" rx="10" ry="6" fill="#a634b8" fillOpacity="0.7" />
                {/* Parcel pin */}
                <circle cx="96" cy="122" r="5" fill="#17231d" stroke="#f1f2ea" strokeWidth="1.5" />
                <text x="96" y="138" textAnchor="middle" fill="#17231d" fontSize="8" fontFamily="IBM Plex Mono, monospace">PARCEL FW-104</text>
                <text x="24" y="198" fill="#4f5c52" fontSize="8" fontFamily="IBM Plex Mono, monospace">HAIL CORE &gt;= 55 dBZ</text>

                {/* Arrow to right pipeline */}
                <line x1="196" y1="114" x2="220" y2="114" stroke="#1a6666" strokeWidth="2" />
                <polygon points="220,109 229,114 220,119" fill="#1a6666" />

                {/* Right side: Voice -> JSON -> RoofStage */}
                <rect x="232" y="16" width="174" height="54" fill="#ececd9" stroke="#1a6666" strokeWidth="1.5" />
                <text x="242" y="34" fill="#1a6666" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">VOICE MEMO TRANSCRIBE</text>
                <text x="242" y="51" fill="#17231d" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">&quot;Cracked boot on north..&quot;</text>

                <line x1="319" y1="70" x2="319" y2="86" stroke="#1a6666" strokeWidth="1.5" />

                <rect x="232" y="86" width="174" height="68" fill="#17231d" />
                <text x="242" y="103" fill="#f1f2ea" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">&#123; planeId: &quot;n&quot;,</text>
                <text x="242" y="118" fill="#f1f2ea" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">  severity: &quot;severe&quot;,</text>
                <text x="242" y="133" fill="#f1f2ea" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">  label: &quot;Cracked Boot&quot;,</text>
                <text x="242" y="147" fill="#9bd6c5" fontSize="8.5" fontFamily="IBM Plex Mono, monospace">  u: 0.42, v: 0.51 &#125;</text>

                <line x1="319" y1="154" x2="319" y2="170" stroke="#8c2f22" strokeWidth="1.5" />

                <rect x="232" y="170" width="174" height="42" fill="#e2dfd1" stroke="#8c2f22" strokeWidth="1.5" />
                <text x="319" y="189" textAnchor="middle" fill="#8c2f22" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">ROOFSTAGE PIN + CHAIN</text>
                <text x="319" y="203" textAnchor="middle" fill="#4f5c52" fontSize="8" fontFamily="IBM Plex Mono, monospace">RECORD KIND: VOICE_FINDING</text>
              </svg>
            </div>
          </article>
        </div>
      )}

      {/* TAB 3: HIGH-LEVEL TECHNOLOGY OVERVIEW */}
      {tab === "tech" && (
        <div className="space-y-8">
          {/* End-to-End Architecture Flow Diagram */}
          <section className="border border-line bg-paper-warm p-4">
            <p className="eyebrow">System dataflow</p>
            <h3 className="wordmark mt-1 text-xl">Five-Layer Field-to-Atlas Architecture</h3>
            <div className="mt-3 overflow-x-auto border border-line bg-paper p-2">
              <svg viewBox="0 0 760 132" className="h-auto min-w-[600px] w-full" role="img" aria-label="Fieldwright five-layer architecture diagram">
                <rect x="0" y="0" width="760" height="132" fill="#f7f7f0" />
                {[
                  { x: 12, t: "DEVICE SENSORS", s1: "Camera · Mic", s2: "GNSS · Roll", col: "#1a6666" },
                  { x: 162, t: "SPATIAL RIG", s1: "SAM2 · OBB · OBMv2", s2: "ST-CoMerge · NeRF", col: "#17231d" },
                  { x: 312, t: "CRYPTO VAULT", s1: "SHA-256 Chain", s2: "Merkle · Bulk ZIP", col: "#27693b" },
                  { x: 462, t: "SERVER PROXY", s1: "Gemini Decisions/Live", s2: "NOAA Radar + NWS", col: "#8c2f22" },
                  { x: 612, t: "ATLAS + CLOUD", s1: "Firestore Sync", s2: "STAC GeoJSON · CSV", col: "#17231d" },
                ].map((box, idx) => (
                  <g key={box.t}>
                    <rect x={box.x} y="22" width="132" height="84" fill="#ececd9" stroke={box.col} strokeWidth="1.8" />
                    <rect x={box.x} y="22" width="132" height="22" fill={box.col} />
                    <text x={box.x + 66} y="36.5" textAnchor="middle" fill="#f1f2ea" fontSize="9" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
                      {box.t}
                    </text>
                    <text x={box.x + 66} y="66" textAnchor="middle" fill="#17231d" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
                      {box.s1}
                    </text>
                    <text x={box.x + 66} y="86" textAnchor="middle" fill="#4f5c52" fontSize="9" fontFamily="IBM Plex Mono, monospace">
                      {box.s2}
                    </text>
                    {idx < 4 && (
                      <>
                        <line x1={box.x + 132} y1="64" x2={box.x + 148} y2="64" stroke="#17231d" strokeWidth="1.8" />
                        <polygon points={`${box.x + 148},60 ${box.x + 154},64 ${box.x + 148},68`} fill="#17231d" />
                      </>
                    )}
                  </g>
                ))}
              </svg>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {TECH_LAYERS.map((item) => (
                <div key={item.layer} className="border border-line bg-paper p-3">
                  <p className="stat text-xs text-oxblood">{item.layer}</p>
                  <h4 className="wordmark mt-1 text-lg text-ink">{item.title}</h4>
                  <p className="stat mt-1 text-[11px] text-teal">{item.stack}</p>
                  <p className="mt-2 text-xs text-sage">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

          {/* K-Dense & APERTURE adapter matrix */}
          <section>
            <h3 className="wordmark text-xl">K-Dense &amp; APERTURE adapter matrix</h3>
            <div className="mt-3 overflow-x-auto border border-line">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-line bg-elevated">
                    <th className="px-3 py-2 font-medium text-sage">Head</th>
                    <th className="px-3 py-2 font-medium text-sage">Model / Method</th>
                    <th className="px-3 py-2 font-medium text-sage">Field Role</th>
                    <th className="px-3 py-2 font-medium text-sage">Budget</th>
                    <th className="px-3 py-2 font-medium text-sage">Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {K_DENSE_ADAPTERS.map((row) => (
                    <tr key={row.head} className="border-b border-line last:border-b-0">
                      <td className="stat px-3 py-2 font-medium text-ink">{row.head}</td>
                      <td className="px-3 py-2 text-ink">{row.model}</td>
                      <td className="px-3 py-2 text-sage">{row.role}</td>
                      <td className="stat px-3 py-2 text-ink">{row.budgetTarget}</td>
                      <td className="stat px-3 py-2 text-teal">{row.gateLink}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Provenance & bibliography */}
          <section>
            <h3 className="wordmark text-xl">Where the functions came from</h3>
            <ul className="mt-3 space-y-3 text-sm">
              {sources.map((source) => (
                <li key={source.href} className="border-t border-line pt-3">
                  <a className="underline decoration-line-strong underline-offset-2" href={source.href} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                  <p className="mt-1 text-sage">{source.use}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === "radar" && <ResearchRadarPanel online={online} />}

      {/* Persistent Actions */}
      <div className="no-print flex flex-wrap gap-3 border-t border-line pt-4">
        <a
          href="/api/download/apk"
          download="fieldwright-spatial-instrument-v1.0.0.apk"
          className="inline-flex min-h-11 items-center gap-2 bg-ink px-4 text-sm font-medium text-paper"
        >
          <Smartphone className="size-4" aria-hidden />
          <span>Download Android APK (v1.0.0)</span>
        </a>
        <a
          href="/fieldwright-spatial-instrument.zip"
          download="fieldwright-spatial-instrument.zip"
          className="inline-flex min-h-11 items-center gap-2 border border-line-strong bg-elevated px-4 text-sm text-ink"
        >
          <Download className="size-4" aria-hidden />
          <span>Download source packet (ZIP)</span>
        </a>
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-2 border border-oxblood px-4 text-sm text-oxblood"
          onClick={onResetBook}
        >
          <RotateCcw className="size-4" aria-hidden />
          <span>Reset sample book</span>
        </button>
      </div>
    </section>
  );
}
