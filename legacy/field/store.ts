import { create } from "zustand";
import { appendRecord, merkleRoot, type EvidenceRecord } from "@/field/chain";
import {
  allJobs,
  buildCustomJob,
  DEFAULT_FORM_TEMPLATES,
  DEFAULT_INTEGRATION_SETTINGS,
  DEFAULT_USER_COMPANY_PROFILE,
  emptyWalk,
  jobById,
  JOBS,
  takeoff,
  type CaptureThumb,
  type DelegateId,
  type Fix,
  type FormSubmission,
  type FormTemplate,
  type HeadId,
  type IntegrationSettings,
  type Job,
  type OutboxItem,
  type QueuedEmail,
  type SitePhoto,
  type StageViewMode,
  type UserCompanyProfile,
  type ViewId,
  type VoiceFinding,
  type Walk,
} from "@/field/model";

export type Packet = {
  id: string;
  jobId: string;
  code: string;
  address: string;
  sealedAt: string;
  merkle: string;
  records: EvidenceRecord[];
  tier: string;
  squares: number;
  areaSqFt: number;
  pitch: string;
  material: string;
  bundles: number | null;
  atlasFiled: boolean;
  head: HeadId;
  delegate: DelegateId;
  stride: 1 | 2 | 4;
  label: string;
};

type Persisted = {
  online: boolean;
  sunlight: boolean;
  view: ViewId;
  activeJobId: string;
  customJobs: Job[];
  consented: string[];
  walks: Record<string, Walk>;
  fixes: Record<string, Fix>;
  packets: Packet[];
  outbox: OutboxItem[];
  head: HeadId;
  delegate: DelegateId;
  stride: 1 | 2 | 4;
  plan: boolean;
  stageMode: StageViewMode;
  selectedPlane: string | null;
  unitCostPerSquare: number;
  wasteOverride: number | null;
  userCompanyProfile: UserCompanyProfile;
  integrationSettings: IntegrationSettings;
  emailOutbox: QueuedEmail[];
  formTemplates: FormTemplate[];
  formSubmissions: FormSubmission[];
};

const KEY = "fieldwright-spatial-v2";

function seedWalks(): Record<string, Walk> {
  return Object.fromEntries(JOBS.map((job) => [job.id, emptyWalk()]));
}

function seedFixes(): Record<string, Fix> {
  return Object.fromEntries(JOBS.map((job) => [job.id, { mode: "none" as const }]));
}

const initial: Persisted = {
  online: typeof navigator !== "undefined" ? navigator.onLine : true,
  sunlight: false,
  view: "ground",
  activeJobId: JOBS[0]!.id,
  customJobs: [],
  consented: [],
  walks: seedWalks(),
  fixes: seedFixes(),
  packets: [],
  outbox: [],
  head: "structnet",
  delegate: "nnapi",
  stride: 2,
  plan: false,
  stageMode: "iso",
  selectedPlane: "n",
  unitCostPerSquare: 145,
  wasteOverride: null,
  userCompanyProfile: DEFAULT_USER_COMPANY_PROFILE,
  integrationSettings: DEFAULT_INTEGRATION_SETTINGS,
  emailOutbox: [],
  formTemplates: DEFAULT_FORM_TEMPLATES,
  formSubmissions: [],
};

type FieldState = Persisted & {
  hydrated: boolean;
  sealing: boolean;
  sealError: string;
  verifyNote: string;
  flushingEmails: boolean;
  hydrate: () => void;
  setView: (view: ViewId) => void;
  setJob: (id: string) => void;
  setOnline: (online: boolean) => void;
  setSunlight: (sunlight: boolean) => void;
  createParcel: (input: {
    address: string;
    roofArchetype: "hip" | "gable" | "deck";
    pitchRise: number;
    storyFt: number;
    mapX: number;
    mapY: number;
    lat?: number;
    lon?: number;
  }) => string;
  grantConsent: () => void;
  addFrame: () => void;
  addCapture: (thumb: CaptureThumb) => void;
  addPhoto: (photo: SitePhoto) => void;
  updatePhotoCaption: (photoId: string, caption: string) => void;
  removePhoto: (photoId: string) => void;
  appendPhotoToSealedPacket: (photo: SitePhoto) => Promise<void>;
  attachVoiceFindings: (findings: VoiceFinding[]) => void;
  removeVoiceFinding: (findingId: string) => void;
  mergeTopology: () => void;
  confirmLabel: () => void;
  acceptScale: (feet: number) => void;
  setPlumb: (deg: number) => void;
  lockClinometerPitch: (deg: number | null, bearingDeg?: number | null) => void;
  setFieldNotes: (notes: string) => void;
  addSam: (planeId: string, u: number, v: number) => void;
  setHead: (head: HeadId) => void;
  setDelegate: (delegate: DelegateId) => void;
  setStride: (stride: 1 | 2 | 4) => void;
  setPlan: (plan: boolean) => void;
  setStageMode: (mode: StageViewMode) => void;
  setSelected: (id: string) => void;
  setFix: (fix: Fix) => void;
  setUnitCost: (cost: number) => void;
  setWasteOverride: (waste: number | null) => void;
  seal: () => Promise<void>;
  fileAtlas: (packetId: string) => void;
  flushOutbox: () => void;
  setVerifyNote: (note: string) => void;
  updateUserCompanyProfile: (patch: Partial<UserCompanyProfile>) => void;
  updateIntegrationSettings: (patch: Partial<IntegrationSettings>) => void;
  queueEmail: (email: Omit<QueuedEmail, "id" | "createdAt" | "sentAt" | "status">) => Promise<QueuedEmail>;
  flushEmailOutbox: () => Promise<void>;
  removeEmail: (id: string) => void;
  upsertFormTemplate: (template: FormTemplate) => void;
  transferTemplateToField: (templateId: string) => void;
  importFormTemplates: (templates: FormTemplate[]) => void;
  deleteFormTemplate: (templateId: string) => void;
  saveFormSubmission: (submission: FormSubmission) => void;
  resetBook: () => void;
};

function applySunlightClass(sunlight: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("sunlight", sunlight);
}

function persist(state: FieldState) {
  if (typeof window === "undefined") return;
  const data: Persisted = {
    online: state.online,
    sunlight: state.sunlight,
    view: state.view,
    activeJobId: state.activeJobId,
    customJobs: state.customJobs,
    consented: state.consented,
    walks: state.walks,
    fixes: state.fixes,
    packets: state.packets,
    outbox: state.outbox,
    head: state.head,
    delegate: state.delegate,
    stride: state.stride,
    plan: state.plan,
    stageMode: state.stageMode,
    selectedPlane: state.selectedPlane,
    unitCostPerSquare: state.unitCostPerSquare,
    wasteOverride: state.wasteOverride,
    userCompanyProfile: state.userCompanyProfile,
    integrationSettings: state.integrationSettings,
    emailOutbox: state.emailOutbox,
    formTemplates: state.formTemplates,
    formSubmissions: state.formSubmissions,
  };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Trim capture thumbnails if localStorage quota is tight on mobile
    const trimmedWalks: Record<string, Walk> = {};
    for (const [k, w] of Object.entries(state.walks)) {
      trimmedWalks[k] = {
        ...w,
        captures: (w.captures ?? []).slice(-2),
        photos: (w.photos ?? []).slice(-4),
      };
    }
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...data, walks: trimmedWalks }));
    } catch {
      // Ignore quota errors cleanly
    }
  }
}

function walkOf(state: Persisted, id = state.activeJobId): Walk {
  return { ...emptyWalk(), ...(state.walks[id] ?? {}) };
}

export const useField = create<FieldState>((set, get) => ({
  ...initial,
  hydrated: false,
  sealing: false,
  sealError: "",
  verifyNote: "",
  flushingEmails: false,
  hydrate: () => {
    if (typeof window === "undefined" || get().hydrated) return;
    try {
      const raw = window.localStorage.getItem(KEY) ?? window.localStorage.getItem("fieldwright-spatial-v1");
      if (!raw) {
        set({ hydrated: true, online: navigator.onLine });
        return;
      }
      const saved = JSON.parse(raw) as Partial<Persisted>;
      const sunlight = Boolean(saved.sunlight);
      applySunlightClass(sunlight);
      const customJobs = Array.isArray(saved.customJobs) ? saved.customJobs : [];
      const seededWalks = Object.fromEntries(allJobs(customJobs).map((j) => [j.id, emptyWalk()]));
      const mergedWalks: Record<string, Walk> = { ...seededWalks };
      for (const [k, v] of Object.entries(saved.walks ?? {})) {
        mergedWalks[k] = { ...emptyWalk(), ...v };
      }
      const seededFixes = Object.fromEntries(allJobs(customJobs).map((j) => [j.id, { mode: "none" as const }]));
      set({
        ...initial,
        ...saved,
        customJobs,
        walks: mergedWalks,
        fixes: { ...seededFixes, ...saved.fixes },
        outbox: Array.isArray(saved.outbox) ? saved.outbox : [],
        userCompanyProfile: { ...DEFAULT_USER_COMPANY_PROFILE, ...(saved.userCompanyProfile ?? {}) },
        integrationSettings: { ...DEFAULT_INTEGRATION_SETTINGS, ...(saved.integrationSettings ?? {}) },
        emailOutbox: Array.isArray(saved.emailOutbox) ? saved.emailOutbox : [],
        formTemplates:
          Array.isArray(saved.formTemplates) && saved.formTemplates.length > 0
            ? saved.formTemplates
            : DEFAULT_FORM_TEMPLATES,
        formSubmissions: Array.isArray(saved.formSubmissions) ? saved.formSubmissions : [],
        stageMode: saved.stageMode ?? (saved.plan ? "plan" : "iso"),
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },
  setView: (view) => {
    set({ view });
    persist(get());
  },
  setJob: (id) => {
    const state = get();
    const job = jobById(id, state.customJobs);
    set({
      activeJobId: id,
      selectedPlane: job.planes[0]?.id ?? null,
      view: "survey",
      sealError: "",
      wasteOverride: null,
    });
    persist(get());
  },
  setOnline: (online) => {
    set({ online });
    persist(get());
  },
  setSunlight: (sunlight) => {
    applySunlightClass(sunlight);
    set({ sunlight });
    persist(get());
  },
  createParcel: (input) => {
    const state = get();
    const job = buildCustomJob({ ...input, count: state.customJobs.length });
    const fix: Fix =
      input.lat != null && input.lon != null
        ? { mode: "gnss", lat: input.lat, lon: input.lon, accuracyM: 6 }
        : { mode: "manual" };
    set({
      customJobs: [job, ...state.customJobs],
      walks: { ...state.walks, [job.id]: emptyWalk() },
      fixes: { ...state.fixes, [job.id]: fix },
      activeJobId: job.id,
      selectedPlane: job.planes[0]?.id ?? null,
      view: "survey",
      sealError: "",
      wasteOverride: null,
    });
    persist(get());
    return job.id;
  },
  grantConsent: () => {
    const id = get().activeJobId;
    if (get().consented.includes(id)) return;
    set({ consented: [...get().consented, id] });
    persist(get());
  },
  addFrame: () => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    if (!state.consented.includes(job.id)) return;
    const walk = walkOf(state);
    if (walk.frames >= job.frameTarget) return;
    set({
      walks: { ...state.walks, [job.id]: { ...walk, frames: walk.frames + 1 } },
    });
    persist(get());
  },
  addCapture: (thumb) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    if (!state.consented.includes(job.id)) return;
    const walk = walkOf(state);
    const nextCaptures = [...(walk.captures ?? []), thumb].slice(-8);
    const nextFrames = Math.min(job.frameTarget, walk.frames + 1);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          frames: nextFrames,
          captures: nextCaptures,
        },
      },
    });
    persist(get());
  },
  addPhoto: (photo) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    const nextPhotos = [...(walk.photos ?? []), photo].slice(-16);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          photos: nextPhotos,
        },
      },
    });
    persist(get());
  },
  updatePhotoCaption: (photoId, caption) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    const nextPhotos = (walk.photos ?? []).map((p) => (p.id === photoId ? { ...p, caption } : p));
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          photos: nextPhotos,
        },
      },
    });
    persist(get());
  },
  removePhoto: (photoId) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    if (state.packets.some((p) => p.jobId === job.id)) return;
    const walk = walkOf(state);
    const nextPhotos = (walk.photos ?? []).filter((p) => p.id !== photoId);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          photos: nextPhotos,
        },
      },
    });
    persist(get());
  },
  appendPhotoToSealedPacket: async (photo) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const existingPacket = state.packets.find((p) => p.jobId === job.id);
    const walk = walkOf(state);
    const nextPhotos = [...(walk.photos ?? []), photo].slice(-16);

    if (!existingPacket) {
      set({
        walks: {
          ...state.walks,
          [job.id]: {
            ...walk,
            photos: nextPhotos,
          },
        },
      });
      persist(get());
      return;
    }

    const lastRec = existingPacket.records[existingPacket.records.length - 1] ?? null;
    const photoRec = await appendRecord(
      lastRec,
      "PHOTO",
      {
        photoId: photo.id,
        seq: photo.seq,
        source: photo.source,
        filename: photo.filename,
        sha256: photo.sha256,
        lat: photo.lat ?? job.lat,
        lon: photo.lon ?? job.lon,
        pitchDeg: photo.pitchDeg ?? 0,
        bearingDeg: photo.bearingDeg ?? 0,
        caption: photo.caption || "",
      },
      photo.at,
    );
    const nextRecords = [...existingPacket.records, photoRec];
    const nextMerkle = await merkleRoot(nextRecords.map((r) => r.hash));
    const updatedPacket: Packet = {
      ...existingPacket,
      records: nextRecords,
      merkle: nextMerkle,
    };

    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          photos: nextPhotos,
        },
      },
      packets: state.packets.map((p) => (p.id === existingPacket.id ? updatedPacket : p)),
    });
    persist(get());
  },
  attachVoiceFindings: (findings) => {
    if (findings.length === 0) return;
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    const existing = walk.voiceFindings ?? [];
    const seenKeys = new Set(existing.map((f) => `${f.planeId}:${f.label.toLowerCase()}`));
    const fresh = findings.filter((f) => !seenKeys.has(`${f.planeId}:${f.label.toLowerCase()}`));
    if (fresh.length === 0) return;
    const next = [...existing, ...fresh].slice(-24);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          voiceFindings: next,
        },
      },
    });
    persist(get());
  },
  removeVoiceFinding: (findingId) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    if (state.packets.some((p) => p.jobId === job.id)) return;
    const walk = walkOf(state);
    const next = (walk.voiceFindings ?? []).filter((f) => f.id !== findingId);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          voiceFindings: next,
        },
      },
    });
    persist(get());
  },
  mergeTopology: () => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    if (!job.needsMerge || walk.frames < 4) return;
    set({ walks: { ...state.walks, [job.id]: { ...walk, merged: true } }, selectedPlane: "e" });
    persist(get());
  },
  confirmLabel: () => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    set({ walks: { ...state.walks, [job.id]: { ...walk, ocrConfirmed: true } } });
    persist(get());
  },
  acceptScale: (feetVal) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    const scaleFt = Number.isFinite(feetVal) && feetVal > 2 && feetVal < 80 ? feetVal : job.storyFt;
    set({ walks: { ...state.walks, [job.id]: { ...walk, scaleFt } } });
    persist(get());
  },
  setPlumb: (deg) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    set({ walks: { ...state.walks, [job.id]: { ...walk, plumb: deg } } });
    persist(get());
  },
  lockClinometerPitch: (deg, bearingDeg = null) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    set({
      walks: {
        ...state.walks,
        [job.id]: {
          ...walk,
          pitchMeasuredDeg: deg,
          compassBearingDeg: bearingDeg ?? walk.compassBearingDeg ?? null,
        },
      },
    });
    persist(get());
  },
  setFieldNotes: (notes) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    set({
      walks: { ...state.walks, [job.id]: { ...walk, fieldNotes: notes } },
    });
    persist(get());
  },
  addSam: (planeId, u, v) => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    const walk = walkOf(state);
    const sam = [...walk.sam, { planeId, u, v }].slice(-8);
    set({ walks: { ...state.walks, [job.id]: { ...walk, sam } }, selectedPlane: planeId });
    persist(get());
  },
  setHead: (head) => {
    set({ head });
    persist(get());
  },
  setDelegate: (delegate) => {
    set({ delegate });
    persist(get());
  },
  setStride: (stride) => {
    set({ stride });
    persist(get());
  },
  setPlan: (plan) => {
    set({ plan, stageMode: plan ? "plan" : "iso" });
    persist(get());
  },
  setStageMode: (stageMode) => {
    set({ stageMode, plan: stageMode === "plan" });
    persist(get());
  },
  setSelected: (id) => set({ selectedPlane: id }),
  setFix: (fix) => {
    const id = get().activeJobId;
    set({ fixes: { ...get().fixes, [id]: fix } });
    persist(get());
  },
  setUnitCost: (unitCostPerSquare) => {
    set({ unitCostPerSquare: Math.max(20, Math.min(2000, unitCostPerSquare)) });
    persist(get());
  },
  setWasteOverride: (wasteOverride) => {
    set({ wasteOverride });
    persist(get());
  },
  seal: async () => {
    const state = get();
    const job = jobById(state.activeJobId, state.customJobs);
    if (state.packets.some((p) => p.jobId === job.id)) return;
    set({ sealing: true, sealError: "" });
    try {
      const walk = walkOf(state);
      const fix = state.fixes[job.id] ?? { mode: "none" as const };
      const sheet = takeoff(job, walk, state.wasteOverride);
      const at = new Date().toISOString();
      const records: EvidenceRecord[] = [];
      let cursor: EvidenceRecord | null = null;
      cursor = await appendRecord(
        cursor,
        "CONSENT",
        {
          job: job.code,
          scope: "roof geometry, surface condition, material label",
          faces: false,
        },
        at,
      );
      records.push(cursor);
      cursor = await appendRecord(
        cursor,
        "CAPTURE",
        {
          frames: walk.frames,
          captures: (walk.captures ?? []).length,
          photos: (walk.photos ?? []).length,
          head: state.head,
          delegate: state.delegate,
          stride: state.stride,
          plan: state.plan,
        },
        at,
      );
      records.push(cursor);
      for (const photo of walk.photos ?? []) {
        cursor = await appendRecord(
          cursor,
          "PHOTO",
          {
            photoId: photo.id,
            seq: photo.seq,
            source: photo.source,
            filename: photo.filename,
            sha256: photo.sha256,
            lat: photo.lat ?? (fix.mode === "gnss" ? (fix.lat ?? job.lat) : job.lat),
            lon: photo.lon ?? (fix.mode === "gnss" ? (fix.lon ?? job.lon) : job.lon),
            pitchDeg: photo.pitchDeg ?? 0,
            bearingDeg: photo.bearingDeg ?? 0,
            caption: photo.caption || "",
          },
          photo.at,
        );
        records.push(cursor);
      }
      for (const vf of walk.voiceFindings ?? []) {
        cursor = await appendRecord(
          cursor,
          "VOICE_FINDING",
          {
            findingId: vf.id,
            planeId: vf.planeId,
            label: vf.label,
            category: vf.category,
            severity: vf.severity,
            confidence: Number(vf.confidence.toFixed(2)),
            detail: vf.detail,
          },
          vf.capturedAt,
        );
        records.push(cursor);
      }
      cursor = await appendRecord(
        cursor,
        "ATTEST",
        {
          pitch: sheet.pitchLabel,
          pitchDeg: Number(sheet.pitchDeg.toFixed(1)),
          squares: Number(sheet.squares.toFixed(2)),
          area: Math.round(sheet.areaSqFt),
          scaleFt: walk.scaleFt ?? 0,
          site: fix.mode,
          plumbDeg: Number(walk.plumb.toFixed(2)),
          notesLen: (walk.fieldNotes ?? "").trim().length,
        },
        at,
      );
      records.push(cursor);
      if (walk.ocrConfirmed) {
        cursor = await appendRecord(cursor, "CORRECTION", { from: job.misread, to: job.truthLabel }, at);
        records.push(cursor);
      }
      cursor = await appendRecord(
        cursor,
        "CUSTODY",
        {
          holder: "on-device sample book",
          transmitted: state.online,
          offlineSealed: !state.online,
        },
        at,
      );
      records.push(cursor);
      const root = await merkleRoot(records.map((r) => r.hash));
      cursor = await appendRecord(
        cursor,
        "SEAL",
        { tier: "Verified by AUCTUM", merkle: root.slice(0, 16), demo: true },
        at,
      );
      records.push(cursor);
      const merkle = await merkleRoot(records.map((r) => r.hash));
      const packet: Packet = {
        id: `pkt-${job.id}-${Date.now()}`,
        jobId: job.id,
        code: job.code,
        address: job.address,
        sealedAt: at,
        merkle,
        records,
        tier: "Verified by AUCTUM",
        squares: sheet.squares,
        areaSqFt: sheet.areaSqFt,
        pitch: sheet.pitchLabel,
        material: job.material,
        bundles: sheet.bundles,
        atlasFiled: false,
        head: state.head,
        delegate: state.delegate,
        stride: state.stride,
        label: job.truthLabel,
      };
      const outboxEntry: OutboxItem = {
        id: `obx-${packet.id}`,
        kind: "seal",
        jobCode: job.code,
        createdAt: at,
        bytes: JSON.stringify(packet).length,
        status: state.online ? "synced" : "queued",
        summary: `${packet.squares.toFixed(2)} sq · ${packet.merkle.slice(0, 12)}`,
      };
      set({
        packets: [packet, ...get().packets],
        outbox: [outboxEntry, ...get().outbox],
        sealing: false,
        view: "vault",
      });
      persist(get());
    } catch (error) {
      set({
        sealing: false,
        sealError: error instanceof Error ? error.message : "Seal failed.",
      });
    }
  },
  fileAtlas: (packetId) => {
    const state = get();
    const target = state.packets.find((p) => p.id === packetId);
    const at = new Date().toISOString();
    const outboxEntry: OutboxItem | null = target
      ? {
          id: `obx-atlas-${target.id}`,
          kind: "atlas",
          jobCode: target.code,
          createdAt: at,
          bytes: 1840,
          status: state.online ? "synced" : "queued",
          summary: `Atlas draft · ${target.squares.toFixed(2)} sq · ${target.material}`,
        }
      : null;
    set({
      packets: state.packets.map((p) => (p.id === packetId ? { ...p, atlasFiled: true } : p)),
      outbox: outboxEntry ? [outboxEntry, ...state.outbox] : state.outbox,
    });
    persist(get());
  },
  flushOutbox: () => {
    const state = get();
    if (!state.online) return;
    set({
      outbox: state.outbox.map((item) => ({ ...item, status: "synced" })),
    });
    persist(get());
  },
  setVerifyNote: (note) => set({ verifyNote: note }),
  updateUserCompanyProfile: (patch) => {
    set({
      userCompanyProfile: { ...get().userCompanyProfile, ...patch },
    });
    persist(get());
  },
  updateIntegrationSettings: (patch) => {
    set({
      integrationSettings: { ...get().integrationSettings, ...patch },
    });
    persist(get());
  },
  queueEmail: async (input) => {
    const now = new Date().toISOString();
    const item: QueuedEmail = {
      ...input,
      id: `eml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      sentAt: null,
      status: "queued",
      dispatchDetail: get().online
        ? "Dispatching..."
        : "Queued offline — waiting for signal to return.",
    };
    set({
      emailOutbox: [item, ...get().emailOutbox].slice(0, 40),
    });
    persist(get());
    if (get().online) {
      await get().flushEmailOutbox();
      return get().emailOutbox.find((e) => e.id === item.id) ?? item;
    }
    return item;
  },
  flushEmailOutbox: async () => {
    const state = get();
    if (!state.online || state.flushingEmails) return;
    const pending = state.emailOutbox.filter((e) => e.status === "queued" || e.status === "error");
    if (pending.length === 0) return;

    set({ flushingEmails: true });
    try {
      const updates: Record<string, Partial<QueuedEmail>> = {};
      for (const email of pending) {
        try {
          const resp = await fetch("/api/email/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: email.to,
              cc: email.cc,
              subject: email.subject,
              body: email.body,
              jobCode: email.jobCode,
              attachmentKind: email.attachmentKind,
              attachmentNames: email.attachmentNames,
              fromName: state.userCompanyProfile.inspectorName,
              fromEmail: state.userCompanyProfile.replyToEmail || state.userCompanyProfile.companyEmail,
              companyName: state.userCompanyProfile.companyName,
            }),
          });
          const data = (await resp.json()) as {
            status?: "dispatched" | "prepared_eml";
            detail?: string;
            emlContent?: string;
            error?: string;
          };
          if (!resp.ok) {
            updates[email.id] = {
              status: "error",
              dispatchDetail: data.error || `HTTP ${resp.status}`,
            };
          } else {
            updates[email.id] = {
              status: data.status === "dispatched" ? "dispatched" : "prepared_eml",
              sentAt: new Date().toISOString(),
              dispatchDetail: data.detail || "Processed via server email relay.",
              emlContent: data.emlContent,
            };
          }
        } catch (err) {
          updates[email.id] = {
            status: "queued",
            dispatchDetail: err instanceof Error ? err.message : "Network unavailable — kept in queue.",
          };
        }
      }
      set({
        emailOutbox: get().emailOutbox.map((e) => (updates[e.id] ? { ...e, ...updates[e.id] } : e)),
        flushingEmails: false,
      });
      persist(get());
    } finally {
      if (get().flushingEmails) {
        set({ flushingEmails: false });
      }
    }
  },
  removeEmail: (id) => {
    set({
      emailOutbox: get().emailOutbox.filter((e) => e.id !== id),
    });
    persist(get());
  },
  upsertFormTemplate: (template) => {
    const existing = get().formTemplates;
    const exists = existing.some((t) => t.id === template.id);
    const next = exists
      ? existing.map((t) => (t.id === template.id ? template : t))
      : [template, ...existing];
    set({ formTemplates: next });
    persist(get());
  },
  transferTemplateToField: (templateId) => {
    const now = new Date().toISOString();
    const deviceTag = get().integrationSettings.pairedDeviceTag || "FIELDWRIGHT-HANDSET-01";
    set({
      formTemplates: get().formTemplates.map((t) =>
        t.id === templateId
          ? {
              ...t,
              transferredToField: true,
              pairedDeviceTag: deviceTag,
              version: t.version + 1,
              updatedAt: now,
            }
          : t,
      ),
    });
    persist(get());
  },
  importFormTemplates: (incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const map = new Map(get().formTemplates.map((t) => [t.id, t]));
    for (const tpl of incoming) {
      if (tpl?.id && tpl?.title && Array.isArray(tpl.fields)) {
        map.set(tpl.id, { ...tpl, transferredToField: true });
      }
    }
    set({ formTemplates: Array.from(map.values()) });
    persist(get());
  },
  deleteFormTemplate: (templateId) => {
    set({
      formTemplates: get().formTemplates.filter((t) => t.id !== templateId),
    });
    persist(get());
  },
  saveFormSubmission: (submission) => {
    const existing = get().formSubmissions;
    const exists = existing.some((s) => s.id === submission.id);
    const next = exists
      ? existing.map((s) => (s.id === submission.id ? submission : s))
      : [submission, ...existing];
    set({ formSubmissions: next.slice(0, 60) });
    persist(get());
  },
  resetBook: () => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(KEY);
      window.localStorage.removeItem("fieldwright-spatial-v1");
    }
    applySunlightClass(false);
    set({ ...initial, hydrated: true, sealing: false, sealError: "", verifyNote: "", flushingEmails: false });
  },
}));
