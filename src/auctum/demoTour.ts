/**
 * Guided end-to-end demo scenario generator & interactive walkthrough state.
 *
 * Seeds 6 cryptographically sealed coffee plots across 3 Central Highlands corridors
 * (Dak Lak, Lam Dong, Gia Lai) with overlapping polygons, a critical post-2020
 * deforestation audit finding, a linked intake lot, and a flagged field audio memo
 * so users can work through the entire Atlas heatmap, offline vector tile cache,
 * Vault bulk verification, and standardized GeoJSON export workflow in seconds.
 */
import { create } from "zustand";
import { digestHex } from "../field/chain";
import { useAudioMemos, type AudioMemoRecord } from "./audioMemo";
import { useAudit } from "./auditStore";
import { sealIntake, type SealedIntake } from "./intakeQc";
import { useIntake } from "./intakeStore";
import { newAudit, sealAudit, type AuditDraft, type SealedAudit } from "./originAudit";
import { usePlotWalk } from "./plotStore";
import { addFix, CONSENT_SCRIPT_VERSION, newDraft, practiceFixes, sealPlotWalk, type PlotDraft, type SealedPlot } from "./plotWalk";

export const DEMO_PLOT_IDS = [
  "PLOT-261211-DM01",
  "PLOT-261211-DM02",
  "PLOT-261211-DM03",
  "PLOT-261211-DM04",
  "PLOT-261211-DM05",
  "PLOT-261211-DM06",
] as const;

export const DEMO_AUDIT_IDS = ["AUD-261211-DM01", "AUD-261211-DM02"] as const;
export const DEMO_LOT_IDS = ["LOT-261211-DM01"] as const;
export const DEMO_MEMO_IDS = ["MEMO-261211-DM01", "MEMO-261211-DM02"] as const;

export type DemoTourStep = {
  id: string;
  number: number;
  title: string;
  mode: "plot" | "atlas" | "vault" | "memos" | "manual";
  actionLabel: string;
  instruction: string;
};

export const DEMO_TOUR_STEPS: DemoTourStep[] = [
  {
    id: "seed",
    number: 1,
    title: "Load Multi-Region Origin Scenario",
    mode: "atlas",
    actionLabel: "Load Demo Dataset",
    instruction:
      "Seed 6 sealed coffee plots across Dak Lak, Lam Dong, and Gia Lai—including a Lam Dong boundary overlap pair, a post-2020 clearing audit, and an AI-flagged audio memo.",
  },
  {
    id: "map_tiles_heatmap",
    number: 2,
    title: "Cache Offline Vector Tiles & Inspect Deforestation Heatmap",
    mode: "atlas",
    actionLabel: "Open Atlas Desk",
    instruction:
      "In Atlas, click 'Cache Origin Tiles Offline' to store zero-signal corridor tiles in IndexedDB, toggle the Heatmap Overlay, and tap Lam Dong plot PLOT-261211-DM04 to inspect its alert cluster.",
  },
  {
    id: "vault_verify",
    number: 3,
    title: "Run Bulk Cryptographic Verification",
    mode: "vault",
    actionLabel: "Open Evidence Vault",
    instruction:
      "In Vault, click 'Verify all' to run parallel SHA-256 chain checks across every plot and automatically catch the overlapping Lam Dong polygons (DM03 ↔ DM04).",
  },
  {
    id: "vault_geojson",
    number: 4,
    title: "Export Standardized GeoJSON Package & EUDR PDF",
    mode: "vault",
    actionLabel: "Export GeoJSON in Vault",
    instruction:
      "Click 'Export GeoJSON Package' (or 'Download ZIP Package') in Vault to download all mapped geometries with EUDR compliance metadata, plus the A4 EUDR Compliance Summary PDF.",
  },
  {
    id: "memos_manual",
    number: 5,
    title: "Audit Flagged Voice Memos & Step-by-Step Field Manual",
    mode: "memos",
    actionLabel: "Open Memos",
    instruction:
      "Review the Lam Dong deforestation voice memo transcript and EUDR keyword tags in Memos, then browse the 5 illustrated SOP cards in Manual.",
  },
];

async function buildDemoPlot(opts: {
  plotId: string;
  farmerRef: string;
  collectorRef: string;
  lat: number;
  lon: number;
  sideM: number;
  mode: "polygon" | "point";
  declaredAreaHa: number;
  seed: number;
  sealedAt: string;
}): Promise<SealedPlot> {
  let d: PlotDraft = {
    ...newDraft(opts.plotId),
    mode: opts.mode,
    declaredAreaHa: opts.declaredAreaHa,
    demo: true,
    consent: {
      farmerRef: opts.farmerRef,
      collectorRef: opts.collectorRef,
      method: "spoken",
      language: "vi",
      scriptVersion: CONSENT_SCRIPT_VERSION,
      consentedAt: "2026-12-11T05:30:00.000Z",
    },
  };

  if (opts.mode === "polygon") {
    const fixes = practiceFixes({ lat: opts.lat, lon: opts.lon }, opts.sideM, new Date("2026-12-11T06:00:00.000Z"), opts.seed);
    for (const f of fixes) d = addFix(d, f).draft;
  } else {
    for (let i = 0; i < 5; i++) {
      d = addFix(d, {
        lat: Number((opts.lat + i * 0.00001).toFixed(6)),
        lon: Number((opts.lon - i * 0.00001).toFixed(6)),
        accuracyM: 4.5,
        at: `2026-12-11T06:05:0${i}.000Z`,
      }).draft;
    }
  }

  const out = await sealPlotWalk(d, [], opts.sealedAt);
  if (!out.ok) {
    throw new Error(`Demo plot ${opts.plotId} failed to seal: ${out.findings.map((f) => f.message).join(", ")}`);
  }
  return out.sealed;
}

function buildCleanAuditDraft(auditId: string, farmerRef: string, plotIds: string[]): AuditDraft {
  const base = newAudit(auditId);
  base.auditorRef = "AUD-03";
  base.farmerRef = farmerRef;
  base.plotIds = plotIds;
  base.packIds = ["eudr-farm"];
  base.consent = { method: "spoken", at: "2026-12-11T07:00:00.000Z" };
  for (const q of [
    "plot_matches",
    "no_clearing_after_2020",
    "land_right",
    "no_child_forced_labour",
    "workers_paid_safe",
    "chemicals_stored",
    "no_land_dispute",
    "sales_recorded",
  ]) {
    base.responses[`eudr-farm/${q}`] = { answer: "yes", note: "", photoShas: [] };
  }
  return base;
}

export async function generateDemoScenarioData(): Promise<{
  plots: SealedPlot[];
  audits: SealedAudit[];
  intakes: SealedIntake[];
  memos: AudioMemoRecord[];
}> {
  const plots = await Promise.all([
    // Dak Lak clean production-grade demo pair
    buildDemoPlot({
      plotId: "PLOT-261211-DM01",
      farmerRef: "DL-0142",
      collectorRef: "COL-07",
      lat: 12.666731,
      lon: 108.037219,
      sideM: 110,
      mode: "polygon",
      declaredAreaHa: 1.2,
      seed: 7,
      sealedAt: "2026-12-11T06:20:00.000Z",
    }),
    buildDemoPlot({
      plotId: "PLOT-261211-DM02",
      farmerRef: "DL-0198",
      collectorRef: "COL-07",
      lat: 12.692415,
      lon: 108.068412,
      sideM: 135,
      mode: "polygon",
      declaredAreaHa: 1.8,
      seed: 11,
      sealedAt: "2026-12-11T06:35:00.000Z",
    }),
    // Lam Dong overlapping cluster + post-2020 forest clearing alert on DM04
    buildDemoPlot({
      plotId: "PLOT-261211-DM03",
      farmerRef: "LD-0304",
      collectorRef: "COL-12",
      lat: 11.552105,
      lon: 108.148205,
      sideM: 150,
      mode: "polygon",
      declaredAreaHa: 2.2,
      seed: 13,
      sealedAt: "2026-12-11T07:05:00.000Z",
    }),
    buildDemoPlot({
      plotId: "PLOT-261211-DM04",
      farmerRef: "LD-0311",
      collectorRef: "COL-12",
      lat: 11.552555,
      lon: 108.148655,
      sideM: 140,
      mode: "polygon",
      declaredAreaHa: 1.9,
      seed: 17,
      sealedAt: "2026-12-11T07:20:00.000Z",
    }),
    // Gia Lai clean polygon + point geometry plot
    buildDemoPlot({
      plotId: "PLOT-261211-DM05",
      farmerRef: "GL-0512",
      collectorRef: "COL-19",
      lat: 13.983412,
      lon: 108.004128,
      sideM: 120,
      mode: "polygon",
      declaredAreaHa: 1.45,
      seed: 23,
      sealedAt: "2026-12-11T07:45:00.000Z",
    }),
    buildDemoPlot({
      plotId: "PLOT-261211-DM06",
      farmerRef: "GL-0520",
      collectorRef: "COL-19",
      lat: 14.001245,
      lon: 108.021834,
      sideM: 100,
      mode: "point",
      declaredAreaHa: 2.9,
      seed: 29,
      sealedAt: "2026-12-11T08:00:00.000Z",
    }),
  ]);

  const photoSha = await digestHex("demo-audit-photo-placeholder");

  const passAuditDraft = buildCleanAuditDraft("AUD-261211-DM01", "DL-0142", ["PLOT-261211-DM01"]);
  const passAuditRes = await sealAudit(passAuditDraft, "2026-12-11T08:15:00.000Z");

  const failAuditDraft = buildCleanAuditDraft("AUD-261211-DM02", "LD-0311", ["PLOT-261211-DM04"]);
  failAuditDraft.photos = [{ sha256: photoSha, width: 1280, height: 720, bytes: 84210 }];
  failAuditDraft.responses["eudr-farm/no_clearing_after_2020"] = {
    answer: "no",
    note: "Young Robusta saplings planted alongside fresh charcoal stumps on the east forest buffer.",
    photoShas: [photoSha],
  };
  failAuditDraft.responses["eudr-farm/no_land_dispute"] = {
    answer: "no",
    note: "Adjacent smallholders report overlapping eastern fence line.",
    photoShas: [],
  };
  const failAuditRes = await sealAudit(failAuditDraft, "2026-12-11T08:30:00.000Z");

  const audits: SealedAudit[] = [];
  if (passAuditRes.ok) audits.push(passAuditRes.sealed);
  if (failAuditRes.ok) audits.push(failAuditRes.sealed);

  const intakeRes = await sealIntake(
    {
      lotId: "LOT-261211-DM01",
      collectorRef: "COL-07",
      qcRef: "QC-02",
      plotIds: ["PLOT-261211-DM01", "PLOT-261211-DM02"],
      bags: 28,
      grossG: 1_694_000,
      tarePerBagG: 500,
      statedNetG: 1_680_000,
      moisturePct: 11.6,
      sampleG: 350,
      counts: { broken: 4, immature: 3 },
      retainedSampleRef: "RET-261211-DM01",
      photo: { sha256: photoSha, width: 1280, height: 720, bytes: 79400 },
    },
    "2026-12-11T08:45:00.000Z",
  );
  const intakes: SealedIntake[] = intakeRes.ok ? [intakeRes.sealed] : [];

  const memos: AudioMemoRecord[] = [
    {
      memoId: "MEMO-261211-DM01",
      createdAt: "2026-12-11T08:25:00.000Z",
      plotId: "PLOT-261211-DM04",
      durationSec: 26,
      detectedLanguage: "vi",
      transcript:
        "Tại ranh phía đông lô LD-0311 sát bìa rừng có vết đốt thực bì mới và cà phê tơ trồng năm 2022, đồng thời ranh giới chồng lấn khoảng 15 mét với lô bên cạnh.",
      summary:
        "Eastern forest buffer of plot LD-0311 shows burn scars and young coffee planted in 2022 with an active boundary overlap.",
      tags: [
        { keyword: "post-2020 clearing risk", category: "eudr" },
        { keyword: "forest buffer encroachment", category: "location" },
        { keyword: "2022 replanting", category: "crop" },
        { keyword: "boundary overlap", category: "eudr" },
      ],
      complianceFlags: [
        "Potential deforestation after 31 Dec 2020 reported on east ridge.",
        "Shared boundary dispute with adjacent smallholder parcel.",
      ],
      suggestedAction: "Place stop-buy hold on PLOT-261211-DM04 until satellite clearing verification completes.",
      syncedToFirestore: false,
    },
    {
      memoId: "MEMO-261211-DM02",
      createdAt: "2026-12-11T08:40:00.000Z",
      plotId: "PLOT-261211-DM01",
      durationSec: 19,
      detectedLanguage: "vi",
      transcript:
        "Vườn cà phê của hộ DL-0142 trồng ổn định từ năm 2014 dưới tán muồng đen, phơi giàn nâng sạch và đạt độ ẩm 11.6 phần trăm.",
      summary:
        "Plot DL-0142 established continuously since 2014 under leguminous shade trees; raised-bed drying measured at 11.6% moisture.",
      tags: [
        { keyword: "pre-2020 baseline (2014)", category: "eudr" },
        { keyword: "shade-grown robusta", category: "crop" },
        { keyword: "11.6% moisture", category: "quality" },
        { keyword: "raised bed drying", category: "quality" },
      ],
      complianceFlags: [],
      suggestedAction: "Include lot in EU Due Diligence Statement export batch.",
      syncedToFirestore: false,
    },
  ];

  return { plots, audits, intakes, memos };
}

type DemoTourState = {
  active: boolean;
  stepIndex: number;
  seeded: boolean;
  busy: boolean;
  tilesCached: boolean;
  bulkVerified: boolean;
  geojsonExported: boolean;
  memosReviewed: boolean;
  error: string | null;
  startDemo: () => Promise<void>;
  clearDemo: () => Promise<void>;
  setStep: (index: number) => void;
  closeTour: () => void;
  markTilesCached: () => void;
  markBulkVerified: () => void;
  markGeojsonExported: () => void;
  markMemosReviewed: () => void;
};

export const useDemoTour = create<DemoTourState>((set, get) => ({
  active: false,
  stepIndex: 0,
  seeded: false,
  busy: false,
  tilesCached: false,
  bulkVerified: false,
  geojsonExported: false,
  memosReviewed: false,
  error: null,

  startDemo: async () => {
    set({ busy: true, error: null });
    try {
      await Promise.all([
        usePlotWalk.getState().hydrate(),
        useAudit.getState().hydrate(),
        useIntake.getState().hydrate(),
        useAudioMemos.getState().hydrate(),
      ]);
      const data = await generateDemoScenarioData();
      await usePlotWalk.getState().mergePlots(data.plots);
      await useAudit.getState().mergeAudits(data.audits);
      await useIntake.getState().mergeIntakes(data.intakes);
      await useAudioMemos.getState().mergeMemos(data.memos);
      set({
        active: true,
        seeded: true,
        stepIndex: 1,
        busy: false,
      });
    } catch (err) {
      set({
        busy: false,
        error: `Could not load demo scenario: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },

  clearDemo: async () => {
    set({ busy: true, error: null });
    try {
      await usePlotWalk.getState().removePlotsById([...DEMO_PLOT_IDS]);
      await useAudit.getState().removeAuditsById([...DEMO_AUDIT_IDS]);
      await useIntake.getState().removeIntakesById([...DEMO_LOT_IDS]);
      await useAudioMemos.getState().removeMemosById([...DEMO_MEMO_IDS]);
      set({
        active: false,
        seeded: false,
        stepIndex: 0,
        busy: false,
        tilesCached: false,
        bulkVerified: false,
        geojsonExported: false,
        memosReviewed: false,
      });
    } catch (err) {
      set({ busy: false, error: err instanceof Error ? err.message : String(err) });
    }
  },

  setStep: (index) => set({ active: true, stepIndex: Math.max(0, Math.min(DEMO_TOUR_STEPS.length - 1, index)) }),
  closeTour: () => set({ active: false }),
  markTilesCached: () => set({ tilesCached: true, ...(get().active && get().stepIndex === 1 ? { stepIndex: 2 } : {}) }),
  markBulkVerified: () => set({ bulkVerified: true, ...(get().active && get().stepIndex === 2 ? { stepIndex: 3 } : {}) }),
  markGeojsonExported: () => set({ geojsonExported: true, ...(get().active && get().stepIndex === 3 ? { stepIndex: 4 } : {}) }),
  markMemosReviewed: () => set({ memosReviewed: true }),
}));
