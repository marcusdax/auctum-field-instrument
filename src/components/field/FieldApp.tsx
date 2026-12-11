import { useEffect, useState } from "react";
import {
  Archive,
  BookOpen,
  ClipboardList,
  Download,
  FolderArchive,
  Images,
  Landmark,
  Mail,
  Map,
  Mic,
  Plus,
  Radio,
  ScanLine,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  UploadCloud,
  Vibrate,
} from "lucide-react";
import {
  buildBulkVaultArchive,
  buildEvidenceBundle,
  buildStacGeoJson,
  buildTakeoffCsv,
  digestHex,
  downloadBlobFile,
  downloadTextFile,
  simulateTamperCheck,
  verifyChain,
} from "@/field/chain";
import { auth, syncPacketToFirestore, syncParcelToFirestore } from "@/field/firebase";
import { triggerHaptic } from "@/field/haptics";
import {
  acquireScreenWakeLock,
  calculateRoofDeckWbgt,
  readBatteryGuard,
  type BatteryGuardState,
} from "@/field/wbgtSafety";
import {
  allJobs,
  calibrationProfile,
  DELEGATES,
  feet,
  gates,
  HEADS,
  jobById,
  liveFindings,
  livePlanes,
  money,
  nextBlockers,
  rig,
  takeoff,
  tierName,
  type Fix,
  type Job,
  type StageViewMode,
  type ViewId,
} from "@/field/model";
import { useField } from "@/field/store";
import { AtlasFormStudio } from "@/components/field/AtlasFormStudio";
import { AtlasPdfReportPanel } from "@/components/field/AtlasPdfReport";
import { AuthSyncCard } from "@/components/field/AuthBar";
import { FieldAIPanel, type DeskTab } from "@/components/field/FieldAIPanel";
import {
  CaptureThermalCurve,
  DispatchLedgerChart,
  GateCalibrationRadar,
  TakeoffBreakdownChart,
} from "@/components/field/FieldCharts";
import { FieldFormsDrawer } from "@/components/field/FieldFormsDrawer";
import { FieldManualSection } from "@/components/field/FieldManualSection";
import { GoogleFieldMap } from "@/components/field/GoogleFieldMap";
import { PhoneCameraRig } from "@/components/field/PhoneCameraRig";
import { PhotoDrawer } from "@/components/field/PhotoDrawer";
import { PlatMap } from "@/components/field/PlatMap";
import { PWAInstallButton } from "@/components/field/PWAInstallButton";
import { RoofStage } from "@/components/field/RoofStage";
import { SettingsAccountDrawer } from "@/components/field/SettingsAccountDrawer";

const NAV: { id: ViewId; label: string; icon: typeof Map }[] = [
  { id: "ground", label: "Ground", icon: Map },
  { id: "survey", label: "Survey", icon: ScanLine },
  { id: "vault", label: "Vault", icon: Archive },
  { id: "atlas", label: "Atlas", icon: Landmark },
  { id: "brief", label: "Manual", icon: BookOpen },
];

export function FieldApp() {
  const field = useField();
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<DeskTab>("edge");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"profile" | "integrations" | "email">("profile");
  const [formsOpen, setFormsOpen] = useState(false);

  useEffect(() => {
    field.hydrate();
  }, [field]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => useField.getState().setOnline(true);
    const onOffline = () => useField.getState().setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (!field.hydrated || !field.online) return;
    const state = useField.getState();
    if (state.integrationSettings.autoSyncOnOnline && state.outbox.some((o) => o.status === "queued")) {
      state.flushOutbox();
    }
    if (state.integrationSettings.autoDispatchEmails && state.emailOutbox.some((e) => e.status === "queued")) {
      void state.flushEmailOutbox();
    }
  }, [field.hydrated, field.online]);

  const jobs = allJobs(field.customJobs);
  const job = jobById(field.activeJobId, field.customJobs);
  const walk = field.walks[job.id] ?? {
    frames: 0,
    merged: false,
    ocrConfirmed: false,
    scaleFt: null,
    sam: [],
    plumb: 0.35,
    pitchMeasuredDeg: null,
    compassBearingDeg: null,
    fieldNotes: "",
    captures: [],
    photos: [],
  };
  const fix = field.fixes[job.id] ?? { mode: "none" as const };
  const consented = field.consented.includes(job.id);
  const packet = field.packets.find((item) => item.jobId === job.id);
  const earned = field.packets.reduce((sum, item) => sum + (jobById(item.jobId, field.customJobs).pay || 0), 0);
  const queuedCount = field.outbox.filter((o) => o.status === "queued").length;
  const queuedEmailCount = field.emailOutbox.filter((e) => e.status === "queued" || e.status === "error").length;

  const openAiDesk = (tab: DeskTab) => {
    setAiTab(tab);
    setAiOpen(true);
  };

  const openSettings = (tab: "profile" | "integrations" | "email" = "profile") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto flex min-h-dvh w-full max-w-[1600px] lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden border-r border-line lg:flex lg:flex-col">
          <Brand />
          <nav className="flex flex-col gap-1 px-3 py-4" aria-label="Primary sections">
            {NAV.map((item) => (
              <NavButton key={item.id} item={item} active={field.view === item.id} onClick={() => field.setView(item.id)} />
            ))}
          </nav>
          <div className="mt-auto space-y-3 border-t border-line px-4 py-4">
            <div>
              <p className="eyebrow">Today</p>
              <p className="stat mt-1 text-lg">{money(earned)}</p>
              <p className="mt-1 text-xs text-sage">Demonstration ledger · on-device vault</p>
            </div>
            {queuedCount > 0 && (
              <div className="border border-line-strong bg-elevated p-2.5">
                <p className="stat text-xs text-review">{queuedCount} queued offline</p>
                {field.online && (
                  <button
                    type="button"
                    onClick={field.flushOutbox}
                    className="mt-1.5 min-h-9 w-full bg-ink px-2 text-xs text-paper"
                  >
                    Sync queued items
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => openSettings(queuedEmailCount > 0 ? "email" : "profile")}
              className="inline-flex min-h-10 w-full items-center justify-between gap-2 border border-line-strong bg-paper px-3 text-xs text-ink"
            >
              <span className="inline-flex items-center gap-1.5">
                <Settings className="size-3.5" aria-hidden />
                <span>Account &amp; Email Queue</span>
              </span>
              {queuedEmailCount > 0 && <span className="stat text-review">{queuedEmailCount}</span>}
            </button>
            <a
              href="/api/download/apk"
              download="fieldwright-spatial-instrument-v1.0.0.apk"
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 border border-ink bg-elevated px-3 text-xs font-medium text-ink"
            >
              <Smartphone className="size-3.5 text-teal" aria-hidden />
              <span>Download Android APK</span>
            </a>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-10 flex min-h-[52px] items-center justify-between gap-2 border-b border-line bg-paper px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="lg:hidden">
                <Seal className="size-8 text-ink" />
              </span>
              <h1 className="wordmark truncate text-xl">Fieldwright</h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
              <button
                type="button"
                onClick={() => openAiDesk(field.online ? "triage" : "edge")}
                className="inline-flex min-h-11 items-center gap-1.5 border border-ink bg-elevated px-2.5 text-xs font-medium text-ink whitespace-nowrap shrink-0"
              >
                <Radio className="size-3.5 text-teal" strokeWidth={1.7} aria-hidden />
                <span>{field.online ? "Field AI" : "Edge AI"}</span>
              </button>
              <button
                type="button"
                onClick={() => openSettings(queuedEmailCount > 0 ? "email" : "profile")}
                aria-label="Open login, company settings, and offline email queue"
                className="inline-flex min-h-11 items-center gap-1.5 border border-line-strong bg-paper px-2.5 text-xs text-ink whitespace-nowrap shrink-0"
              >
                {queuedEmailCount > 0 ? <Mail className="size-3.5 text-review" aria-hidden /> : <Settings className="size-3.5" aria-hidden />}
                <span className="hidden sm:inline">Settings</span>
                {queuedEmailCount > 0 && <span className="stat text-review">({queuedEmailCount})</span>}
              </button>
              <PWAInstallButton />
              <button
                type="button"
                aria-label={field.sunlight ? "Switch to archival paper contrast" : "Switch to high-contrast sunlight mode"}
                onClick={() => field.setSunlight(!field.sunlight)}
                className={`inline-flex min-h-11 items-center gap-1.5 border px-2.5 text-xs whitespace-nowrap shrink-0 ${field.sunlight ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
              >
                <Sun className="size-3.5" strokeWidth={1.6} aria-hidden />
                <span className="hidden sm:inline">{field.sunlight ? "Sunlit" : "Paper"}</span>
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1.5 border border-line-strong px-2.5 text-xs whitespace-nowrap shrink-0"
                onClick={() => field.setOnline(!field.online)}
              >
                <span className={`stat ${field.online ? "text-verified" : "text-review"}`}>
                  {field.online ? "● ONLINE" : "◐ OFFLINE"}
                </span>
                {queuedCount > 0 && <span className="stat text-review">({queuedCount})</span>}
              </button>
            </div>
          </header>

          <main className="flex-1 px-3 py-4 pb-24 sm:px-4 lg:px-6 lg:pb-8">
            {field.view === "ground" && (
              <Ground
                jobs={jobs}
                online={field.online}
                activeId={job.id}
                sealedIds={field.packets.map((item) => item.jobId)}
                fix={fix}
                earned={earned}
                outbox={field.outbox}
                onPick={(id) => field.setJob(id)}
                onCreateParcel={(input) => {
                  const id = field.createParcel(input);
                  const created = useField.getState().customJobs.find((j) => j.id === id);
                  if (created && field.online && auth.currentUser?.emailVerified) {
                    void syncParcelToFirestore(auth.currentUser, created).catch(() => {});
                  }
                  return id;
                }}
                onFlushOutbox={field.flushOutbox}
                onLockGnss={() => lockSite(field.setFix)}
                onOpenGrounding={() => openAiDesk("maps")}
                onOpenEdgeAi={() => openAiDesk("edge")}
              />
            )}
            {field.view === "survey" && (
              <Survey
                consented={consented}
                sealed={Boolean(packet)}
                sealing={field.sealing}
                sealError={field.sealError}
                onOpenAiDesk={openAiDesk}
                onOpenForms={() => setFormsOpen(true)}
              />
            )}
            {field.view === "vault" && <Vault onOpenSettings={openSettings} />}
            {field.view === "atlas" && (
              <AtlasDesk
                onOpenTriage={() => openAiDesk("triage")}
                onJumpToSurveyForms={() => {
                  field.setView("survey");
                  setFormsOpen(true);
                }}
              />
            )}
            {field.view === "brief" && <Brief />}
          </main>
        </div>
      </div>

      <FieldAIPanel
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        job={job}
        walk={walk}
        fix={fix}
        online={field.online}
        initialTab={aiTab}
      />

      <SettingsAccountDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
      />

      <FieldFormsDrawer
        open={formsOpen}
        onClose={() => setFormsOpen(false)}
        job={job}
        walk={walk}
        packet={packet}
        onOpenSettingsEmail={() => {
          setFormsOpen(false);
          openSettings("email");
        }}
      />

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper lg:hidden" aria-label="Mobile sections">
        <div className="grid h-14 grid-cols-5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = field.view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap ${active ? "font-semibold text-ink" : "text-sage"}`}
                onClick={() => field.setView(item.id)}
              >
                <Icon className="size-5" strokeWidth={active ? 2 : 1.5} aria-hidden />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-3 border-b border-line px-4 py-4">
      <Seal className="size-10 text-ink" />
      <div>
        <p className="eyebrow">Odasi</p>
        <p className="wordmark text-2xl">Fieldwright</p>
      </div>
    </div>
  );
}

function NavButton({
  item,
  active,
  onClick,
}: {
  item: (typeof NAV)[number];
  active: boolean;
  onClick: () => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-11 items-center gap-3 px-3 text-left text-sm whitespace-nowrap ${active ? "bg-paper-deep font-medium text-ink" : "text-sage hover:text-ink"}`}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
      <span>{item.label}</span>
    </button>
  );
}

function Seal({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <circle cx="24" cy="24" r="18" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2.4" />
      <path d="M24 9.5 26.2 21.2 24 19.4 21.8 21.2Z M24 38.5 21.8 26.8 24 28.6 26.2 26.8Z M9.5 24 21.2 21.8 19.4 24 21.2 26.2Z M38.5 24 26.8 26.2 28.6 24 26.8 21.8Z" fill="currentColor" />
      <circle cx="24" cy="24" r="1.7" fill="currentColor" />
    </svg>
  );
}

function Ground({
  jobs,
  online,
  activeId,
  sealedIds,
  fix,
  earned,
  outbox,
  onPick,
  onCreateParcel,
  onFlushOutbox,
  onLockGnss,
  onOpenGrounding,
  onOpenEdgeAi,
}: {
  jobs: Job[];
  online: boolean;
  activeId: string;
  sealedIds: string[];
  fix: Fix;
  earned: number;
  outbox: ReturnType<typeof useField.getState>["outbox"];
  onPick: (id: string) => void;
  onCreateParcel: ReturnType<typeof useField.getState>["createParcel"];
  onFlushOutbox: () => void;
  onLockGnss: () => void;
  onOpenGrounding: () => void;
  onOpenEdgeAi: () => void;
}) {
  const [mapSource, setMapSource] = useState<"google" | "offline">(online ? "google" : "offline");
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [pinCoords, setPinCoords] = useState<{ mapX: number; mapY: number; lat: number; lon: number }>({
    mapX: 0.48,
    mapY: 0.36,
    lat: 32.839,
    lon: -97.095,
  });
  const [address, setAddress] = useState("");
  const [roofArchetype, setRoofArchetype] = useState<"hip" | "gable" | "deck">("hip");
  const [pitchRise, setPitchRise] = useState(6);
  const [storyFt, setStoryFt] = useState(10);

  const activeJob = jobs.find((j) => j.id === activeId) ?? jobs[0]!;
  const queuedCount = outbox.filter((o) => o.status === "queued").length;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(19rem,0.7fr)]">
      <div className="flex flex-col gap-4">
        <section className="border border-line bg-paper">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
            <p className="eyebrow">
              {mapSource === "google" ? "Ground · Google Maps Platform" : "Ground · WebGIS offline cache"}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMapSource("google")}
                className={`min-h-8 border px-2 text-[11px] whitespace-nowrap ${mapSource === "google" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
              >
                Google Maps Live
              </button>
              <button
                type="button"
                onClick={() => setMapSource("offline")}
                className={`min-h-8 border px-2 text-[11px] whitespace-nowrap ${mapSource === "offline" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
              >
                Offline Vector WebGIS
              </button>
            </div>
          </div>
          {mapSource === "google" ? (
            <GoogleFieldMap
              online={online}
              jobs={jobs}
              activeId={activeId}
              sealedIds={sealedIds}
              fix={fix}
              onPick={onPick}
              onCreatePin={(coords) => {
                setPinCoords(coords);
                setIntakeOpen(true);
              }}
              onFallbackOffline={() => setMapSource("offline")}
            />
          ) : (
            <PlatMap
              jobs={jobs}
              activeId={activeId}
              sealedIds={sealedIds}
              fix={fix}
              onPick={onPick}
              onRequestGnss={onLockGnss}
              onCreatePin={(coords) => {
                setPinCoords(coords);
                setIntakeOpen(true);
              }}
            />
          )}
        </section>

        {intakeOpen && (
          <section className="border border-ink bg-elevated p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">Offline field parcel intake</p>
              <button type="button" onClick={() => setIntakeOpen(false)} className="text-xs text-sage underline">
                Cancel
              </button>
            </div>
            <p className="stat mt-1 text-xs text-sage">
              Pin {pinCoords.lat.toFixed(4)}, {pinCoords.lon.toFixed(4)}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-sage sm:col-span-2">
                Street address or parcel tag
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. 412 Oak Ridge Ct"
                  className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-base text-ink"
                />
              </label>
              <div>
                <p className="text-xs text-sage">Roof archetype</p>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {(["hip", "gable", "deck"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setRoofArchetype(kind);
                        if (kind === "deck") setPitchRise(0.25);
                        else if (pitchRise < 1) setPitchRise(6);
                      }}
                      className={`min-h-11 border text-xs uppercase ${roofArchetype === kind ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-sage">
                  Pitch (:12)
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="14"
                    value={pitchRise}
                    onChange={(e) => setPitchRise(Number(e.target.value) || 6)}
                    className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-2.5 text-base text-ink"
                  />
                </label>
                <label className="block text-xs text-sage">
                  Eave (ft)
                  <input
                    type="number"
                    step="0.5"
                    min="6"
                    max="35"
                    value={storyFt}
                    onChange={(e) => setStoryFt(Number(e.target.value) || 10)}
                    className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-2.5 text-base text-ink"
                  />
                </label>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onCreateParcel({
                  address,
                  roofArchetype,
                  pitchRise,
                  storyFt,
                  ...pinCoords,
                });
                setAddress("");
                setIntakeOpen(false);
              }}
              className="mt-3 min-h-11 w-full bg-ink px-4 text-sm font-medium text-paper"
            >
              Create offline parcel &amp; start survey
            </button>
          </section>
        )}

        <section className="border border-line p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow">Fieldwatch · active parcel advisories</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="stat text-xs text-sage">{activeJob.code}</span>
              <button
                type="button"
                onClick={onOpenEdgeAi}
                className="min-h-8 border border-ink bg-elevated px-2.5 text-[11px] font-medium text-ink"
              >
                Offline Edge AI
              </button>
              <button
                type="button"
                onClick={onOpenGrounding}
                className="min-h-8 border border-line-strong bg-elevated px-2.5 text-[11px] font-medium text-ink"
              >
                Ground supplies &amp; routes
              </button>
            </div>
          </div>
          <p className="mt-1.5 text-sm text-ink">{activeJob.storm}</p>
          {activeJob.hazards && activeJob.hazards.length > 0 && (
            <ul className="mt-2 space-y-1 border-t border-line pt-2 text-xs text-oxblood">
              {activeJob.hazards.map((hz) => (
                <li key={hz} className="flex items-center gap-1.5">
                  <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                  <span>{hz}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex flex-col gap-4">
        <DispatchLedgerChart jobs={jobs} sealedIds={sealedIds} outbox={outbox} />

        {queuedCount > 0 && online && (
          <button
            type="button"
            onClick={onFlushOutbox}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 border border-ink bg-elevated px-3 text-sm font-medium text-ink"
          >
            <UploadCloud className="size-4" aria-hidden />
            <span>Sync {queuedCount} queued offline record{queuedCount > 1 ? "s" : ""}</span>
          </button>
        )}

        <section className="border border-line">
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
            <p className="eyebrow">Parcels ({jobs.length})</p>
            <div className="flex items-center gap-2">
              <span className="stat text-xs">{money(earned)} sealed</span>
              <button
                type="button"
                onClick={() => setIntakeOpen((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1 border border-line-strong bg-elevated px-2 text-xs whitespace-nowrap"
              >
                <Plus className="size-3.5" aria-hidden />
                <span>Add</span>
              </button>
            </div>
          </div>
          <ul>
            {jobs.map((job) => {
              const sealed = sealedIds.includes(job.id);
              const selected = job.id === activeId;
              return (
                <li key={job.id} className={`border-b border-line last:border-b-0 ${selected ? "bg-elevated" : ""}`}>
                  <button
                    type="button"
                    onClick={() => onPick(job.id)}
                    className="flex w-full min-h-11 flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <span className="flex w-full items-baseline justify-between gap-3">
                      <span className="stat text-xs">{job.code}{job.isCustom ? " · FIELD" : ""}</span>
                      <span className="stat text-sm">{money(job.pay)}</span>
                    </span>
                    <span className="wordmark text-lg">{job.family}</span>
                    <span className="text-sm text-sage">
                      {job.address} · {job.distanceMi.toFixed(1)} mi · {job.roofClass}
                    </span>
                    <span className={`stamp ${sealed ? "text-verified" : "text-sage"}`}>{sealed ? "Sealed" : job.pitchLabel}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!online && (
            <p className="border-t border-line px-3 py-2.5 text-xs text-sage">
              Offline mode active: cached and custom parcels open normally and queue for relay.
            </p>
          )}
        </section>

        <section className="border border-line bg-elevated p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="eyebrow">Android device build</p>
              <p className="mt-0.5 text-xs text-sage">Capacitor APK · v1.0.0 · GNSS &amp; Camera ready</p>
            </div>
            <span className="stat text-xs text-teal">3.7 MB</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <a
              href="/api/download/apk"
              download="fieldwright-spatial-instrument-v1.0.0.apk"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 bg-ink px-3 text-xs font-medium text-paper"
            >
              <Smartphone className="size-4" aria-hidden />
              <span>Download APK (.apk)</span>
            </a>
            <a
              href="https://github.com/marcusdax/fieldwright-spatial-instrument/releases/download/v1.0.0-android/fieldwright-spatial-instrument-v1.0.0.apk"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center justify-center border border-line-strong bg-paper px-3 text-xs text-ink"
            >
              GitHub Mirror
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}

function Survey({
  consented,
  sealed,
  sealing,
  sealError,
  onOpenAiDesk,
  onOpenForms,
}: {
  consented: boolean;
  sealed: boolean;
  sealing: boolean;
  sealError: string;
  onOpenAiDesk: (tab: DeskTab) => void;
  onOpenForms: () => void;
}) {
  const field = useField();
  const pairedFormsCount = field.formTemplates.filter((t) => t.transferredToField).length;
  const job = jobById(field.activeJobId, field.customJobs);
  const walk = field.walks[job.id] ?? {
    frames: 0,
    merged: false,
    ocrConfirmed: false,
    scaleFt: null,
    sam: [],
    plumb: 0.35,
    pitchMeasuredDeg: null,
    compassBearingDeg: null,
    fieldNotes: "",
    captures: [],
    photos: [],
  };
  const photos = walk.photos ?? [];
  const fix = field.fixes[job.id] ?? { mode: "none" as const };
  const planes = livePlanes(job, walk);
  const findings = liveFindings(job, walk);
  const gateList = gates(job, walk, consented, fix);
  const sheet = takeoff(job, walk, field.wasteOverride);
  const live = rig(field.head, field.delegate, field.stride, walk.frames);
  const radarAxes = calibrationProfile(job, walk, consented, fix, field.head, field.delegate, field.stride);
  const head = HEADS.find((item) => item.id === field.head) ?? HEADS[0]!;
  const [walking, setWalking] = useState(false);
  const [eave, setEave] = useState("");
  const [photoDrawerOpen, setPhotoDrawerOpen] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [battery, setBattery] = useState<BatteryGuardState | null>(null);
  const [ambientTempF, setAmbientTempF] = useState(84);
  const [humidityPct, setHumidityPct] = useState(52);
  const attitude = useAttitude();

  useEffect(() => {
    void readBatteryGuard().then(setBattery);
  }, [job.id]);

  useEffect(() => {
    if (!wakeActive) return;
    let releaseFn: (() => Promise<void>) | null = null;
    let cancelled = false;
    void acquireScreenWakeLock().then((res) => {
      if (cancelled) {
        void res.release();
        return;
      }
      if (!res.active) setWakeActive(false);
      releaseFn = res.release;
    });
    return () => {
      cancelled = true;
      if (releaseFn) void releaseFn();
    };
  }, [wakeActive]);

  const wbgt = calculateRoofDeckWbgt({
    ambientF: ambientTempF,
    humidityPct,
    roofClass: job.roofClass,
    pitchRise: walk.pitchMeasuredDeg != null ? Math.tan((walk.pitchMeasuredDeg * Math.PI) / 180) * 12 : job.pitchRise,
  });

  useEffect(() => {
    setWalking(false);
    setEave("");
  }, [job.id]);

  useEffect(() => {
    if (!walking) return;
    const timer = window.setInterval(() => {
      const state = useField.getState();
      const current = jobById(state.activeJobId, state.customJobs);
      const steps = state.walks[current.id]?.frames ?? 0;
      if (!state.consented.includes(current.id) || steps >= current.frameTarget) {
        setWalking(false);
        return;
      }
      state.addFrame();
    }, 700);
    return () => window.clearInterval(timer);
  }, [walking]);

  const open = gateList.filter((gate) => !gate.ok);
  const primary = primaryAction({
    consented,
    sealed,
    sealing,
    walking,
    frames: walk.frames,
    target: job.frameTarget,
    openIds: open.map((gate) => gate.id),
    storyFt: job.storyFt,
    grant: field.grantConsent,
    frame: field.addFrame,
    merge: field.mergeTopology,
    label: field.confirmLabel,
    scale: () => field.acceptScale(Number(eave) || job.storyFt),
    site: () => lockSite(field.setFix),
    seal: () => {
      void field.seal().then(() => {
        const state = useField.getState();
        const sealedPkt = state.packets.find((p) => p.jobId === job.id);
        const curWalk = state.walks[job.id] ?? walk;
        const curFix = state.fixes[job.id] ?? fix;
        if (sealedPkt && state.online && auth.currentUser?.emailVerified) {
          void syncPacketToFirestore(auth.currentUser, sealedPkt, curWalk.photos ?? [], job, curFix).catch(() => {});
        }
      });
    },
    vault: () => field.setView("vault"),
  });

  const roll = attitude.source === "device" ? attitude.roll : null;
  const plumbDelta = roll == null ? walk.plumb : walk.plumb - roll * 0.05;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(19rem,0.75fr)]">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow">{job.code} · {job.family}</p>
            <h2 className="wordmark text-2xl">{job.address}</h2>
            <p className="text-sm text-sage">{job.roofClass} · {job.storm}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["iso", "plan", "profile"] as StageViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`stamp min-h-11 px-3 ${field.stageMode === mode ? "bg-ink text-paper" : "bg-paper text-ink"}`}
                onClick={() => field.setStageMode(mode)}
              >
                {mode === "iso" ? "Iso" : mode === "plan" ? "Plan" : "Profile"}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPhotoDrawerOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 border border-ink bg-elevated px-3 text-xs font-medium text-ink whitespace-nowrap"
            >
              <Images className="size-3.5" aria-hidden />
              <span>Photos ({photos.length})</span>
            </button>
            <button
              type="button"
              onClick={onOpenForms}
              className="inline-flex min-h-11 items-center gap-1.5 border border-teal bg-elevated px-3 text-xs font-medium text-teal whitespace-nowrap"
            >
              <ClipboardList className="size-3.5" aria-hidden />
              <span>Forms ({pairedFormsCount})</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAiDesk("edge")}
              className="inline-flex min-h-11 items-center border border-ink bg-paper px-3 text-xs font-medium text-ink whitespace-nowrap"
            >
              Edge AI
            </button>
            <button
              type="button"
              onClick={() => onOpenAiDesk("triage")}
              className="inline-flex min-h-11 items-center border border-line-strong bg-paper px-3 text-xs text-ink whitespace-nowrap"
            >
              Triage
            </button>
            <button
              type="button"
              onClick={() => onOpenAiDesk("voice")}
              className="inline-flex min-h-11 items-center border border-line-strong bg-paper px-3 text-xs text-ink whitespace-nowrap"
            >
              Voice
            </button>
          </div>
        </div>

        <div className="border border-line">
          <RoofStage
            job={job}
            planes={planes}
            findings={findings}
            walk={walk}
            head={field.head}
            stageMode={field.stageMode}
            selected={field.selectedPlane}
            onSelect={field.setSelected}
            onSam={field.addSam}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {HEADS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => field.setHead(item.id)}
              className={`min-h-11 border px-3 text-sm whitespace-nowrap ${field.head === item.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-elevated text-ink"}`}
            >
              {item.short}
            </button>
          ))}
        </div>
        <p className="text-sm text-sage">
          {head.name}. {head.cite}.{" "}
          {field.head === "sam2"
            ? "Tap a plane to drop a prompt."
            : field.head === "obb"
              ? "Edges, not corners, carry the polygon."
              : field.head === "obm"
                ? "Dashed ring is the wall footprint inside the eave."
                : field.head === "gsplat"
                  ? "Splats sit on the deterioration mask."
                  : "Plane graph is the working surface."}
        </p>

        <div className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
          <Stat label="Pitch" value={`${sheet.pitchLabel} · ${sheet.pitchDeg.toFixed(1)}°`} />
          <Stat label={sheet.calibrated ? "Squares" : "Squares, provisional"} value={sheet.squares.toFixed(2)} />
          <Stat label="Infer" value={`${live.inferMs} ms`} />
          <Stat label="Capture" value={`${live.captureFps} fps`} />
        </div>

        <PhoneCameraRig
          job={job}
          walk={walk}
          fix={fix}
          consented={consented}
          onCapture={(thumb) => {
            field.addCapture(thumb);
            void digestHex(thumb.dataUrl).then((sha256) => {
              const curWalk = useField.getState().walks[job.id] ?? walk;
              const nextSeq = (curWalk.photos?.length ?? 0) + 1;
              const photo = {
                id: `ph-cam-${Date.now()}-${thumb.seq}`,
                seq: nextSeq,
                at: thumb.at,
                source: (thumb.mode === "camera" ? "camera" : "plate") as "camera" | "plate",
                filename: `${job.code.toLowerCase()}-rig-${thumb.seq}.jpg`,
                caption: `${job.code} ${thumb.mode === "camera" ? "rear-lens frame" : "reticle stamp"} #${thumb.seq}`,
                dataUrl: thumb.dataUrl,
                sha256,
                pitchDeg: thumb.pitchDeg,
                bearingDeg: thumb.bearingDeg,
                lat: fix.mode === "gnss" ? (fix.lat ?? job.lat) : job.lat,
                lon: fix.mode === "gnss" ? (fix.lon ?? job.lon) : job.lon,
                planeId: field.selectedPlane,
              };
              if (sealed) {
                void field.appendPhotoToSealedPacket(photo);
              } else {
                field.addPhoto(photo);
              }
            });
          }}
          onLockPitch={field.lockClinometerPitch}
        />

        <div className="grid gap-3 xl:grid-cols-2">
          <GateCalibrationRadar axes={radarAxes} />
          <CaptureThermalCurve head={field.head} delegate={field.delegate} activeStride={field.stride} />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <section className="border border-line p-3">
          <p className="eyebrow">Next gate</p>
          <button
            type="button"
            disabled={primary.disabled}
            onClick={primary.run}
            className="mt-3 min-h-12 w-full bg-ink px-4 text-sm font-medium text-paper disabled:opacity-40"
          >
            {primary.label}
          </button>
          {walk.frames < job.frameTarget && consented && (
            <button
              type="button"
              onClick={() => setWalking((value) => !value)}
              className="mt-2 min-h-11 w-full border border-line-strong bg-elevated px-4 text-sm"
            >
              {walking ? "Stop walk" : "Walk the parcel"}
            </button>
          )}
          {sealError && <p className="mt-2 text-sm text-oxblood">{sealError}</p>}
          {!sealed && open.length > 0 && walk.frames >= job.frameTarget && (
            <p className="mt-2 text-sm text-sage">Still open: {nextBlockers(gateList).join(", ")}.</p>
          )}
          <p className="mt-3 text-xs text-sage">Tier {tierName(sealed, consented, walk.frames)}.</p>
        </section>

        <section className="border border-line px-3">
          {gateList.map((gate) => (
            <div key={gate.id} className="flex items-start justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <div>
                <p className="text-sm">{gate.label}</p>
                <p className="text-xs text-sage">{gate.detail}</p>
              </div>
              <span className={`stamp ${gate.flag ? "text-oxblood" : gate.ok ? "text-verified" : "text-review"}`}>
                {gate.flag ? "Flagged" : gate.ok ? "Pass" : "Open"}
              </span>
            </div>
          ))}
        </section>

        <section className="border border-line p-3">
          <p className="eyebrow">Corrections &amp; field notes</p>
          <p className="mt-2 text-sm">
            Reader: <span className="stat">{walk.ocrConfirmed ? job.truthLabel : job.misread}</span>
          </p>
          {!walk.ocrConfirmed && (
            <button type="button" className="mt-2 min-h-11 w-full border border-line-strong px-3 text-sm" onClick={field.confirmLabel}>
              Correct to {job.truthLabel}
            </button>
          )}
          <label className="mt-3 block text-sm" htmlFor="eave">
            Eave reference, feet
            <input
              id="eave"
              inputMode="decimal"
              value={eave}
              placeholder={job.storyFt.toFixed(1)}
              onChange={(event) => setEave(event.target.value)}
              className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-base"
            />
          </label>
          <button
            type="button"
            className="mt-2 min-h-11 w-full border border-line-strong px-3 text-sm"
            onClick={() => field.acceptScale(Number(eave) || job.storyFt)}
          >
            {walk.scaleFt == null ? "Lock scale" : `Scale locked at ${walk.scaleFt.toFixed(1)} ft`}
          </button>
          <button type="button" className="mt-2 min-h-11 w-full border border-line-strong px-3 text-sm" onClick={() => lockSite(field.setFix)}>
            {fix.mode === "none" ? "Lock site" : fix.mode === "gnss" ? "Refresh GNSS" : "Site locked manually"}
          </button>
          {job.needsMerge && !walk.merged && (
            <button
              type="button"
              disabled={walk.frames < 4}
              className="mt-2 min-h-11 w-full border border-oxblood px-3 text-sm text-oxblood disabled:opacity-40"
              onClick={field.mergeTopology}
            >
              Run ST-CoMerge
            </button>
          )}
          <label className="mt-3 block text-sm" htmlFor="field-notes">
            Offline field memo (hashed into ATTEST)
            <textarea
              id="field-notes"
              rows={2}
              value={walk.fieldNotes ?? ""}
              onChange={(e) => field.setFieldNotes(e.target.value)}
              placeholder="e.g. Soft decking near north ridge vent, homeowner signed gate scope."
              className="mt-1 w-full border border-line-strong bg-paper p-2.5 text-sm"
            />
          </label>
        </section>

        <section className="border border-line">
          <div className="border-b border-line px-3 py-2">
            <p className="eyebrow">Planes</p>
          </div>
          <ul>
            {planes
              .filter((plane) => !plane.ambiguous || walk.frames >= 4)
              .map((plane) => (
                <li key={plane.id}>
                  <button
                    type="button"
                    onClick={() => field.setSelected(plane.id)}
                    className={`flex w-full min-h-11 items-center justify-between gap-3 px-3 py-2 text-left ${field.selectedPlane === plane.id ? "bg-paper-deep" : ""}`}
                  >
                    <span>
                      <span className="block text-sm">{plane.name}</span>
                      <span className="text-xs text-sage">{plane.locked ? `${plane.areaSqFt} sq ft nominal` : "Not locked"}</span>
                    </span>
                    <span className="stat text-xs">{plane.confidence.toFixed(2)}</span>
                  </button>
                </li>
              ))}
          </ul>
        </section>

        <section className="border border-line p-3">
          <p className="eyebrow">Structure sight</p>
          <p className="mt-2 text-sm text-sage">{job.structure}</p>
          <label className="mt-3 block text-sm" htmlFor="plumb">
            Sighted lean, degrees
            <input
              id="plumb"
              type="range"
              min={-2}
              max={2}
              step={0.05}
              value={walk.plumb}
              onChange={(event) => field.setPlumb(Number(event.target.value))}
              className="mt-2 w-full"
            />
          </label>
          <p className="stat mt-2 text-sm">
            {plumbDelta.toFixed(2)}° {roll == null ? "from the sight alone" : `after phone roll ${roll.toFixed(1)}°`}
          </p>
          {attitude.needsGesture && (
            <button type="button" className="mt-2 min-h-11 w-full border border-line-strong text-sm" onClick={() => void attitude.arm()}>
              Arm phone attitude
            </button>
          )}
        </section>

        <section className="border border-line p-3">
          <p className="eyebrow">Capture budget</p>
          <p className="mt-2 text-sm text-sage">
            Stride {live.inferEvery} keeps every {live.inferEvery === 1 ? "frame" : `${live.inferEvery}th frame`}. Thermal {live.thermal.toFixed(2)}. Dropped {live.dropped}. Queue {live.queue}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {DELEGATES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => field.setDelegate(item.id)}
                className={`min-h-11 border px-3 text-sm ${field.delegate === item.id ? "border-ink bg-ink text-paper" : "border-line-strong"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-sage">{DELEGATES.find((item) => item.id === field.delegate)?.note}</p>
          <div className="mt-3 flex gap-2">
            {([1, 2, 4] as const).map((stride) => (
              <button
                key={stride}
                type="button"
                onClick={() => field.setStride(stride)}
                className={`min-h-11 flex-1 border text-sm ${field.stride === stride ? "border-ink bg-ink text-paper" : "border-line-strong"}`}
              >
                1/{stride}
              </button>
            ))}
          </div>
          {live.thermal > 0.6 && (
            <p className="mt-2 text-sm text-review">Widen the stride. The capture thread drops frames before the queue overheats the handset.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 text-xs">
            <button
              type="button"
              onClick={() => setWakeActive((v) => !v)}
              className={`min-h-9 border px-2.5 text-xs font-medium ${
                wakeActive ? "border-teal bg-teal text-paper" : "border-line-strong bg-elevated text-ink"
              }`}
            >
              {wakeActive ? "Screen WakeLock: ON" : "Keep Screen Awake"}
            </button>
            {battery?.supported && battery.levelPct != null && (
              <span className={`stat ${battery.throttleSuggested ? "text-oxblood" : "text-sage"}`}>
                Battery {battery.levelPct}%{battery.charging ? " ⚡" : ""}
              </span>
            )}
          </div>
          {battery?.throttleSuggested && field.stride !== 4 && (
            <button
              type="button"
              onClick={() => field.setStride(4)}
              className="mt-2 min-h-9 w-full border border-oxblood bg-paper-warm px-2.5 text-xs text-oxblood"
            >
              Low Battery ({battery.levelPct}%) — Apply 1/4 Power-Save Stride
            </button>
          )}
        </section>

        <section className="border border-line bg-paper-warm p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow">PubMed / NIOSH Roof Deck WBGT</p>
            <span
              className={`stamp ${
                wbgt.tier === "extreme"
                  ? "text-oxblood"
                  : wbgt.tier === "high"
                    ? "text-review"
                    : wbgt.tier === "caution"
                      ? "text-teal"
                      : "text-verified"
              }`}
            >
              {wbgt.tier.toUpperCase()} · {wbgt.wbgtEstF}°F
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <label className="block text-sage">
              Ambient °F
              <input
                type="number"
                min={30}
                max={120}
                value={ambientTempF}
                onChange={(e) => setAmbientTempF(Number(e.target.value) || 80)}
                className="mt-1 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
              />
            </label>
            <label className="block text-sage">
              Rel. Humidity %
              <input
                type="number"
                min={10}
                max={100}
                value={humidityPct}
                onChange={(e) => setHumidityPct(Number(e.target.value) || 50)}
                className="mt-1 min-h-9 w-full border border-line-strong bg-paper px-2 text-xs text-ink"
              />
            </label>
          </div>
          <p className="stat mt-2 text-xs text-ink">
            Deck ~{wbgt.deckTempF}°F · {wbgt.workRestCycle} · {wbgt.hydrationRate}
          </p>
          <p className="mt-1 text-[11px] text-sage">{wbgt.advisory}</p>
        </section>

        <section className="border border-line px-3">
          <div className="flex items-center justify-between gap-2 py-2">
            <p className="eyebrow">Condition &amp; voice findings</p>
            <button
              type="button"
              onClick={() => onOpenAiDesk("voice")}
              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-elevated px-2 text-[11px] text-ink"
            >
              <Mic className="size-3" aria-hidden />
              <span>Voice Memo</span>
            </button>
          </div>
          {findings.filter((finding) => finding.visible).length === 0 ? (
            <p className="border-t border-line py-2.5 text-xs text-sage">
              Walk perimeter frames or record a Voice Memo to attach calibrated defect findings.
            </p>
          ) : (
            findings
              .filter((finding) => finding.visible)
              .map((finding) => {
                const isVoice = finding.id.startsWith("vf-");
                return (
                  <div key={finding.id} className="border-t border-line py-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm">
                        {finding.label}
                        {isVoice && (
                          <span className="ml-1.5 border border-teal px-1 py-0.5 font-mono text-[10px] text-teal">
                            VOICE JSON
                          </span>
                        )}
                      </p>
                      {isVoice && !sealed && (
                        <button
                          type="button"
                          aria-label={`Remove ${finding.label}`}
                          onClick={() => field.removeVoiceFinding(finding.id)}
                          className="p-1 text-sage hover:text-oxblood"
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-sage">{finding.detail}</p>
                    <p className="stat mt-1 text-xs">{finding.confidence.toFixed(2)} calibrated</p>
                  </div>
                );
              })
          )}
        </section>
      </div>

      <PhotoDrawer
        open={photoDrawerOpen}
        onClose={() => setPhotoDrawerOpen(false)}
        job={job}
        walk={walk}
        fix={fix}
        sealed={sealed}
        selectedPlane={field.selectedPlane}
        onAddPhoto={field.addPhoto}
        onAppendSealedPhoto={async (photo) => {
          await field.appendPhotoToSealedPacket(photo);
          const state = useField.getState();
          const updatedPkt = state.packets.find((p) => p.jobId === job.id);
          const curWalk = state.walks[job.id] ?? walk;
          const curFix = state.fixes[job.id] ?? fix;
          if (updatedPkt && state.online && auth.currentUser?.emailVerified) {
            void syncPacketToFirestore(auth.currentUser, updatedPkt, curWalk.photos ?? [], job, curFix).catch(() => {});
          }
        }}
        onUpdateCaption={field.updatePhotoCaption}
        onRemovePhoto={field.removePhoto}
      />
    </div>
  );
}

function primaryAction(input: {
  consented: boolean;
  sealed: boolean;
  sealing: boolean;
  walking: boolean;
  frames: number;
  target: number;
  openIds: string[];
  storyFt: number;
  grant: () => void;
  frame: () => void;
  merge: () => void;
  label: () => void;
  scale: () => void;
  site: () => void;
  seal: () => void;
  vault: () => void;
}): { label: string; disabled: boolean; run: () => void } {
  if (input.sealed) return { label: "Open vault", disabled: false, run: input.vault };
  if (!input.consented) return { label: "Record consent", disabled: false, run: input.grant };
  if (input.frames < input.target) {
    return { label: input.walking ? "Recording walk" : "Record keyframe", disabled: false, run: input.frame };
  }
  if (input.openIds.includes("topo")) return { label: "Run ST-CoMerge", disabled: false, run: input.merge };
  if (input.openIds.includes("label")) return { label: "Confirm label", disabled: false, run: input.label };
  if (input.openIds.includes("scale")) return { label: `Accept ${input.storyFt.toFixed(1)} ft eave`, disabled: false, run: input.scale };
  if (input.openIds.includes("site")) return { label: "Lock site", disabled: false, run: input.site };
  if (input.openIds.length > 0) return { label: "Keep walking", disabled: true, run: input.frame };
  return { label: input.sealing ? "Sealing" : "Seal packet", disabled: input.sealing, run: input.seal };
}

function lockSite(setFix: (fix: Fix) => void) {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    setFix({ mode: "manual" });
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) =>
      setFix({
        mode: "gnss",
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracyM: pos.coords.accuracy,
      }),
    () => setFix({ mode: "manual" }),
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
  );
}

function useAttitude() {
  const [roll, setRoll] = useState(0);
  const [source, setSource] = useState<"device" | "none">("none");
  const [needsGesture, setNeedsGesture] = useState(false);

  useEffect(() => {
    const ctor = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<PermissionState | string>;
    };
    if (typeof ctor?.requestPermission === "function") setNeedsGesture(true);
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.gamma == null) return;
      setRoll(event.gamma);
      setSource("device");
    };
    window.addEventListener("deviceorientation", onOrientation);
    return () => window.removeEventListener("deviceorientation", onOrientation);
  }, []);

  return {
    roll,
    source,
    needsGesture,
    arm: async () => {
      const ctor = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<string>;
      };
      if (ctor.requestPermission) {
        const result = await ctor.requestPermission();
        if (result !== "granted") return;
      }
      setNeedsGesture(false);
    },
  };
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-paper px-3 py-2">
      <p className="eyebrow">{label}</p>
      <p className="stat mt-1 text-sm">{value}</p>
    </div>
  );
}

function Vault({
  onOpenSettings,
}: {
  onOpenSettings: (tab?: "profile" | "integrations" | "email") => void;
}) {
  const field = useField();
  const [openId, setOpenId] = useState<string | null>(field.packets[0]?.id ?? null);
  const [note, setNote] = useState("");
  const [tamperNote, setTamperNote] = useState("");
  const [exportingBulk, setExportingBulk] = useState(false);
  const [bulkNote, setBulkNote] = useState("");

  // Smooth verification animations + haptic simulation state
  const [verifyPacketId, setVerifyPacketId] = useState<string | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<"idle" | "scanning" | "verified" | "tampered">("idle");
  const [verifyingSeq, setVerifyingSeq] = useState<number | null>(null);
  const [failedSeq, setFailedSeq] = useState<number | null>(null);
  const [hapticBadge, setHapticBadge] = useState<string>("");

  const queuedItems = field.outbox.filter((o) => o.status === "queued");
  const jobs = allJobs(field.customJobs);
  const soundEnabled = field.integrationSettings.hapticSoundEnabled;

  const runAnimatedVerify = async (packetId: string, packetCode: string, records: typeof field.packets[number]["records"]) => {
    setVerifyPacketId(packetId);
    setVerifyStatus("scanning");
    setFailedSeq(null);
    setTamperNote("");
    setNote("");
    setHapticBadge(triggerHaptic("tap", soundEnabled));

    for (const rec of records) {
      setVerifyingSeq(rec.seq);
      setHapticBadge(triggerHaptic("step", soundEnabled));
      await new Promise((r) => window.setTimeout(r, 95));
    }

    const result = await verifyChain(records);
    setVerifyingSeq(null);
    if (result.ok) {
      setVerifyStatus("verified");
      setHapticBadge(triggerHaptic("success", soundEnabled));
      setNote(`${packetCode}: ${result.reason}`);
    } else {
      setVerifyStatus("tampered");
      setFailedSeq(result.failedSeq ?? null);
      setHapticBadge(triggerHaptic("tamper", soundEnabled));
      setTamperNote(`${packetCode}: ${result.reason}`);
    }
  };

  const runAnimatedTamperDrill = async (packetId: string, packetCode: string, records: typeof field.packets[number]["records"]) => {
    setVerifyPacketId(packetId);
    setVerifyStatus("scanning");
    setFailedSeq(null);
    setNote("");
    setTamperNote("");

    for (const rec of records.slice(0, 3)) {
      setVerifyingSeq(rec.seq);
      setHapticBadge(triggerHaptic("step", soundEnabled));
      await new Promise((r) => window.setTimeout(r, 85));
    }

    const result = await simulateTamperCheck(records);
    setVerifyingSeq(null);
    setVerifyStatus("tampered");
    setFailedSeq(result.failedSeq ?? records[Math.min(1, records.length - 1)]?.seq ?? null);
    setHapticBadge(triggerHaptic("tamper", soundEnabled));
    setTamperNote(`Tamper drill (${packetCode}): ${result.reason}`);
  };

  const handleBulkExport = async () => {
    if (field.packets.length === 0 || exportingBulk) return;
    setExportingBulk(true);
    setBulkNote("");
    try {
      const archive = await buildBulkVaultArchive({
        packets: field.packets,
        jobs,
        walks: field.walks,
        fixes: field.fixes,
        unitCostPerSquare: field.unitCostPerSquare,
        wasteOverride: field.wasteOverride,
      });
      downloadBlobFile(archive.filename, archive.blob);
      setHapticBadge(triggerHaptic("success", soundEnabled));
      setBulkNote(`Bundled ${field.packets.length} packet(s) and ${archive.fileCount} offline files into ${archive.filename}.`);
    } catch (err) {
      setBulkNote(err instanceof Error ? err.message : "Failed to bundle vault archive.");
    } finally {
      setExportingBulk(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.7fr)]">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Vault · AUCTUM custody</p>
            <h2 className="wordmark mt-1 text-3xl">Sealed packets</h2>
          </div>
          {field.packets.length > 0 && (
            <button
              type="button"
              disabled={exportingBulk}
              onClick={() => void handleBulkExport()}
              className="inline-flex min-h-11 items-center gap-2 bg-ink px-4 text-xs font-medium text-paper disabled:opacity-40"
            >
              <FolderArchive className="size-4" aria-hidden />
              <span>{exportingBulk ? "Bundling archive..." : `Bulk Export All (${field.packets.length}) .zip`}</span>
            </button>
          )}
        </div>
        <p className="mt-2 max-w-xl text-sm text-sage">
          SHA-256 chain, RFC-style Merkle over the record hashes. Bundle every sealed Evidence JSON, STAC GeoJSON feature collection, Takeoff CSV, and geotagged photo manifest into one offline ZIP archive.
        </p>
        {hapticBadge && (
          <div className="mt-2 inline-flex items-center gap-1.5 border border-line-strong bg-elevated px-2.5 py-1 text-[11px] text-ink">
            <Vibrate className="size-3.5 text-teal" aria-hidden />
            <span className="stat">Haptic simulation: {hapticBadge}</span>
          </div>
        )}
        {bulkNote && <p className="stat mt-2 text-xs text-verified">{bulkNote}</p>}
        {field.packets.length === 0 ? (
          <p className="mt-6 border border-line px-3 py-6 text-sm">Nothing sealed. A survey has to clear every gate first.</p>
        ) : (
          <ul className="mt-4 border border-line">
            {field.packets.map((packet) => {
              const open = openId === packet.id;
              const job = jobById(packet.jobId, field.customJobs);
              const walk = field.walks[job.id] ?? {
                frames: 0,
                merged: false,
                ocrConfirmed: false,
                scaleFt: null,
                sam: [],
                plumb: 0.35,
                photos: [],
              };
              const fix = field.fixes[job.id] ?? { mode: "none" as const };
              const photoCount = (walk.photos ?? []).length;
              const isPacketTarget = verifyPacketId === packet.id;
              const isPacketVerified = isPacketTarget && verifyStatus === "verified";
              const isPacketTampered = isPacketTarget && verifyStatus === "tampered";
              const isPacketScanning = isPacketTarget && verifyStatus === "scanning";

              return (
                <li
                  key={packet.id}
                  className={`border-b border-line last:border-b-0 ${isPacketTampered ? "vault-tamper-shake" : ""}`}
                >
                  <button
                    type="button"
                    className="flex w-full min-h-11 flex-col items-start gap-1 px-3 py-3 text-left"
                    onClick={() => setOpenId(open ? null : packet.id)}
                  >
                    <span className="flex w-full items-baseline justify-between gap-3">
                      <span className="stat text-xs">
                        {packet.code} · {packet.records.length} records{photoCount > 0 ? ` · ${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""}
                      </span>
                      <span className="stamp text-verified">{packet.tier}</span>
                    </span>
                    <span className="wordmark text-xl">{packet.address}</span>
                    <span className="stat break-all text-xs text-sage">{packet.merkle}</span>
                  </button>
                  {open && (
                    <div className="border-t border-line px-3 py-3">
                      <p className="text-sm">
                        {packet.squares.toFixed(2)} squares · {packet.pitch} · {packet.material}
                      </p>

                      {isPacketVerified && (
                        <div className="vault-verify-success mt-3 flex items-center gap-3 border border-verified bg-elevated px-3 py-2.5">
                          <svg viewBox="0 0 28 28" className="size-7 shrink-0 text-verified" aria-hidden>
                            <circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="1.8" />
                            <path
                              d="M8.5 14.5 L12.2 18.2 L19.8 10.2"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="vault-check-stroke"
                            />
                          </svg>
                          <div>
                            <p className="stat text-xs font-semibold text-verified">
                              CRYPTOGRAPHIC CHAIN &amp; MERKLE ROOT VERIFIED
                            </p>
                            <p className="text-[11px] text-sage">
                              {packet.records.length} sequential SHA-256 digests matched · Root {packet.merkle.slice(0, 20)}...
                            </p>
                          </div>
                        </div>
                      )}

                      {isPacketScanning && (
                        <div className="mt-3 flex items-center gap-2 border border-teal bg-elevated px-3 py-2 text-xs text-teal">
                          <ShieldCheck className="size-4 animate-pulse shrink-0" aria-hidden />
                          <span className="stat">
                            Verifying SHA-256 chain record #{verifyingSeq ?? 0} of {packet.records.length}...
                          </span>
                        </div>
                      )}

                      <ol className="mt-3">
                        {packet.records.map((record) => {
                          const stepActive = isPacketScanning && verifyingSeq === record.seq;
                          const stepPassed =
                            (isPacketScanning && verifyingSeq != null && record.seq < verifyingSeq) ||
                            isPacketVerified;
                          const stepFailed = isPacketTampered && failedSeq === record.seq;

                          return (
                            <li
                              key={record.seq}
                              className={`border-t border-line py-2 px-1.5 transition-colors duration-200 ${
                                stepActive
                                  ? "vault-step-active border-l-2 border-l-teal bg-elevated"
                                  : stepFailed
                                    ? "border-l-2 border-l-oxblood bg-oxblood/10"
                                    : stepPassed
                                      ? "border-l-2 border-l-verified/70"
                                      : ""
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="stat text-xs">
                                  {record.seq} {record.kind}
                                  {record.kind === "PHOTO" && record.body.filename
                                    ? ` · ${String(record.body.filename)} (${Number(record.body.lat ?? 0).toFixed(4)}, ${Number(record.body.lon ?? 0).toFixed(4)})`
                                    : ""}
                                  {record.kind === "VOICE_FINDING" && record.body.label
                                    ? ` · [${String(record.body.planeId ?? "roof")}] ${String(record.body.label)} (${String(record.body.severity ?? "minor").toUpperCase()})`
                                    : ""}
                                </p>
                                {stepPassed && <span className="stat text-[10px] text-verified">✓ MATCH</span>}
                                {stepFailed && <span className="stat text-[10px] text-oxblood">✕ MISMATCH</span>}
                              </div>
                              {record.kind === "PHOTO" && Boolean(record.body.caption) && (
                                <p className="text-xs text-ink">{String(record.body.caption)}</p>
                              )}
                              {record.kind === "VOICE_FINDING" && Boolean(record.body.detail) && (
                                <p className="text-xs text-ink">{String(record.body.detail)}</p>
                              )}
                              <p className="stat break-all text-xs text-sage">{record.hash}</p>
                            </li>
                          );
                        })}
                      </ol>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={isPacketScanning}
                          className="min-h-11 border border-ink bg-paper px-3 text-sm font-medium transition-transform active:scale-[0.99] disabled:opacity-50"
                          onClick={() => void runAnimatedVerify(packet.id, packet.code, packet.records)}
                        >
                          {isPacketScanning ? "Verifying chain..." : "Verify chain"}
                        </button>
                        <button
                          type="button"
                          disabled={isPacketScanning}
                          className="min-h-11 border border-oxblood px-3 text-sm text-oxblood transition-transform active:scale-[0.99] disabled:opacity-50"
                          onClick={() => void runAnimatedTamperDrill(packet.id, packet.code, packet.records)}
                        >
                          Simulate tamper drill
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm"
                          onClick={() =>
                            downloadTextFile(
                              `${packet.code.toLowerCase()}-evidence.json`,
                              buildEvidenceBundle(packet, job, walk, fix),
                              "application/json",
                            )
                          }
                        >
                          <Download className="size-3.5" aria-hidden />
                          <span>Export Evidence JSON</span>
                        </button>
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm"
                          onClick={() =>
                            downloadTextFile(
                              `${packet.code.toLowerCase()}-stac.geojson`,
                              buildStacGeoJson(packet, job, fix),
                              "application/geo+json",
                            )
                          }
                        >
                          <Download className="size-3.5" aria-hidden />
                          <span>Export STAC GeoJSON</span>
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {note && <p className="mt-3 stat text-sm text-verified">{note}</p>}
        {tamperNote && <p className="mt-2 stat text-sm text-oxblood">{tamperNote}</p>}
        {field.verifyNote && <p className="mt-2 text-sm text-sage">{field.verifyNote}</p>}
      </section>

      <aside className="flex flex-col gap-4">
        <AuthSyncCard onOpenSettings={onOpenSettings} />

        <section className="border border-line p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="eyebrow">Offline sync outbox</p>
            <span className="stat text-xs text-sage">{queuedItems.length} queued</span>
          </div>
          <p className="mt-2 text-xs text-sage">
            Packets sealed in cellular dead zones wait in device storage until connectivity returns.
          </p>
          {queuedItems.length > 0 && (
            <button
              type="button"
              disabled={!field.online}
              onClick={field.flushOutbox}
              className="mt-3 min-h-11 w-full bg-ink px-3 text-sm text-paper disabled:opacity-40"
            >
              {field.online ? `Flush ${queuedItems.length} to Atlas relay` : "Offline · waiting for signal"}
            </button>
          )}
          {field.outbox.length === 0 ? (
            <p className="mt-4 border-t border-line pt-3 text-xs text-sage">Outbox empty.</p>
          ) : (
            <ul className="mt-3 border-t border-line">
              {field.outbox.map((item) => (
                <li key={item.id} className="border-b border-line py-2.5 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="stat text-xs">
                      {item.jobCode} · {item.kind.toUpperCase()}
                    </span>
                    <span className={`stamp ${item.status === "synced" ? "text-verified" : "text-review"}`}>
                      {item.status === "synced" ? "Synced" : "Queued"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-sage">{item.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function AtlasDesk({
  onOpenTriage,
  onJumpToSurveyForms,
}: {
  onOpenTriage: () => void;
  onJumpToSurveyForms: () => void;
}) {
  const field = useField();
  const [atlasView, setAtlasView] = useState<"takeoff" | "templates">("takeoff");
  const job = jobById(field.activeJobId, field.customJobs);
  const walk = field.walks[job.id] ?? {
    frames: 0,
    merged: false,
    ocrConfirmed: false,
    scaleFt: null,
    sam: [],
    plumb: 0.35,
    photos: [],
  };
  const planes = livePlanes(job, walk);
  const sheet = takeoff(job, walk, field.wasteOverride);
  const packet = field.packets.find((item) => item.jobId === job.id);
  const estMaterialCost = sheet.orderSquares * field.unitCostPerSquare;

  const rows = [
    ["Roof class", job.roofClass],
    ["Pitch", `${sheet.pitchLabel} · ${sheet.pitchDeg.toFixed(1)}°`],
    ["Area", sheet.calibrated ? `${Math.round(sheet.areaSqFt)} sq ft` : `${Math.round(sheet.areaSqFt)} sq ft provisional`],
    ["Squares", sheet.squares.toFixed(2)],
    ["Waste", `${Math.round(sheet.waste * 100)}%`],
    ["Order", `${sheet.orderSquares.toFixed(2)} squares`],
    ["Bundles", sheet.bundles == null ? "Membrane, not bundled" : String(sheet.bundles)],
    ["Material est.", `${money(estMaterialCost)} @ ${money(field.unitCostPerSquare)}/sq`],
    ["Ridge", feet(sheet.ridgeLf)],
    ["Hip", feet(sheet.hipLf)],
    ["Eave", feet(sheet.eaveLf)],
    ["Label", walk.ocrConfirmed ? job.truthLabel : "Unconfirmed"],
    ["Storm note", job.storm],
  ];

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAtlasView("takeoff")}
            className={`min-h-10 border px-3 text-xs font-medium ${
              atlasView === "takeoff" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
            }`}
          >
            Takeoff &amp; Client PDF
          </button>
          <button
            type="button"
            onClick={() => setAtlasView("templates")}
            className={`min-h-10 border px-3 text-xs font-medium ${
              atlasView === "templates" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
            }`}
          >
            Auctum.atlas Form Templates ({field.formTemplates.length})
          </button>
        </div>
        <span className="stat text-xs text-sage">
          Paired handset: {field.integrationSettings.pairedDeviceTag}
        </span>
      </div>

      {atlasView === "templates" ? (
        <AtlasFormStudio onJumpToSurveyForms={onJumpToSurveyForms} />
      ) : (
        <>
          <div className="no-print grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
            <section>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="eyebrow">Atlas desk</p>
                  <h2 className="wordmark mt-1 text-3xl">Takeoff</h2>
                </div>
                <button
                  type="button"
                  onClick={onOpenTriage}
                  className="min-h-11 border border-ink bg-elevated px-3 text-xs font-medium text-ink"
                >
                  Evaluate Triage Rubric
                </button>
              </div>
              <p className="mt-2 max-w-xl text-sm text-sage">
                Same hairline dossier the Atlas estimate desk expects. Adjust waste or unit cost on site, export CSV, generate client PDF reports, or queue the draft offline.
              </p>
              <div className="mt-4 border border-line">
                <div className="border-b border-line bg-paper-warm px-3 py-3">
                  <p className="stat text-xs">{job.code}</p>
                  <p className="wordmark text-2xl">{job.address}</p>
                  <p className="text-sm text-sage">{job.place}</p>
                </div>
                <table className="w-full text-left text-sm">
                  <tbody>
                    {rows.map(([label, value]) => (
                      <tr key={label} className="border-b border-line last:border-b-0">
                        <th className="w-32 px-3 py-2 text-xs font-medium text-sage">{label}</th>
                        <td className="stat px-3 py-2">{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="border-t border-oxblood bg-paper px-3 py-3">
                  {packet ? (
                    <div className="space-y-2">
                      <p className="stat break-all text-xs">Seal {packet.merkle.slice(0, 24)}</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={packet.atlasFiled}
                          onClick={() => {
                            field.fileAtlas(packet.id);
                            const updated = useField.getState().packets.find((p) => p.id === packet.id);
                            const curFix = field.fixes[job.id] ?? { mode: "none" as const };
                            if (updated && field.online && auth.currentUser?.emailVerified) {
                              void syncPacketToFirestore(auth.currentUser, updated, walk.photos ?? [], job, curFix).catch(() => {});
                            }
                          }}
                          className="min-h-11 bg-ink px-3 text-sm text-paper disabled:opacity-50"
                        >
                          {packet.atlasFiled
                            ? field.online
                              ? "Filed on Atlas desk"
                              : "Queued in offline outbox"
                            : field.online
                              ? "File Atlas draft"
                              : "Queue Atlas draft offline"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              `${job.code.toLowerCase()}-takeoff.csv`,
                              buildTakeoffCsv(job, walk, field.unitCostPerSquare, field.wasteOverride),
                              "text/csv;charset=utf-8",
                            )
                          }
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 border border-line-strong bg-elevated px-3 text-sm"
                        >
                          <Download className="size-3.5" aria-hidden />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm text-sage">Seal the packet before filing to Atlas.</p>
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${job.code.toLowerCase()}-provisional-takeoff.csv`,
                            buildTakeoffCsv(job, walk, field.unitCostPerSquare, field.wasteOverride),
                            "text/csv;charset=utf-8",
                          )
                        }
                        className="inline-flex min-h-10 items-center gap-1.5 border border-line-strong px-3 text-xs"
                      >
                        <Download className="size-3.5" aria-hidden />
                        <span>Export provisional CSV</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            <div className="flex flex-col gap-4">
              <TakeoffBreakdownChart planes={planes} sheet={sheet} />

              <section className="border border-line p-3">
                <p className="eyebrow">Field estimate parameters</p>
                <p className="mt-2 text-xs text-sage">Waste allowance</p>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {[0.06, 0.08, 0.12, 0.15].map((w) => {
                    const active = Math.abs(sheet.waste - w) < 0.005;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => field.setWasteOverride(w)}
                        className={`min-h-11 border text-xs ${active ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
                      >
                        {Math.round(w * 100)}%
                      </button>
                    );
                  })}
                </div>
                <label className="mt-3 block text-xs text-sage" htmlFor="unit-cost">
                  Installed material allowance ($ / square)
                  <input
                    id="unit-cost"
                    type="number"
                    min={20}
                    max={2000}
                    value={field.unitCostPerSquare}
                    onChange={(e) => field.setUnitCost(Number(e.target.value) || 145)}
                    className="mt-1 min-h-11 w-full border border-line-strong bg-paper px-3 text-base text-ink"
                  />
                </label>
              </section>
            </div>
          </div>

          <AtlasPdfReportPanel
            key={job.id}
            job={job}
            walk={walk}
            fix={field.fixes[job.id] ?? { mode: "none" }}
            packet={packet}
            unitCostPerSquare={field.unitCostPerSquare}
            wasteOverride={field.wasteOverride}
            defaultInspector={auth.currentUser?.displayName || auth.currentUser?.email || "Fieldwright Survey Unit"}
          />
        </>
      )}
    </div>
  );
}

function Brief() {
  const field = useField();
  const live = rig(field.head, field.delegate, field.stride, field.walks[field.activeJobId]?.frames ?? 0);
  return (
    <FieldManualSection
      inferEvery={live.inferEvery}
      inferMs={live.inferMs}
      delegate={field.delegate}
      sources={SOURCES}
      online={field.online}
      onResetBook={field.resetBook}
    />
  );
}

const SOURCES: { title: string; href: string; use: string }[] = [
  {
    title: "Fieldwright, AUCTUM.atlas, APERTURE",
    href: "https://github.com/marcusdax/fieldwright",
    use: "Consent ledger, SHA-256 chain, seal gates, and the Atlas parchment desk. APERTURE supplies the adapter list: SAM 2, PaddleOCR, RF-DETR, footprints, STAC.",
  },
  {
    title: "RoofStructNet",
    href: "https://www.sciencedirect.com/science/article/abs/pii/S0957417426023006",
    use: "Plane graph and ST-CoMerge. The false valley on the hip job is the ambiguity that merge is there to kill.",
  },
  {
    title: "YOLOv8-OBB roof edges",
    href: "https://www.scitepress.org/PublicationsDetail.aspx?ID=NYOXlrY/EKU=&t=1",
    use: "Polygonize from edges, not corners. The Edges head strokes eaves before it trusts a vertex.",
  },
  {
    title: "OBMv2 footprints",
    href: "https://huggingface.co/papers/2408.08645",
    use: "Off-nadir roof mask versus wall footprint. The dashed ring is the overhang offset.",
  },
  {
    title: "In-browser footprint nets",
    href: "https://huggingface.co/geobase/building-footprint-segmentation",
    use: "Quantized U-Net class of model for an on-device or in-browser footprint, with HRNet-W32 as the high-resolution alternative.",
  },
  {
    title: "SAViT-NeRF",
    href: "https://www.nature.com/articles/s41598-026-72619-3",
    use: "Cross-view normal consistency is a seal gate. Geometry has to agree with itself before the packet closes.",
  },
  {
    title: "LiDAR-assisted 3D Gaussian splatting",
    href: "https://www.nature.com/articles/s40494-026-03090-6",
    use: "Project a 2D deterioration mask into a splat field. Moisture and cracks transfer; the mask stays the evidence.",
  },
  {
    title: "Multimodal AR roof types",
    href: "https://www.mdpi.com/2076-3417/15/3/1330",
    use: "Class the roof while the pose is live: hip, gable, or low slope, not a label typed after the fact.",
  },
  {
    title: "K-Dense",
    href: "https://www.k-dense.ai/",
    use: "Used as the research desk, not a runtime. The heads above are the methods that survived a pass across Nature, Hugging Face, and the vision proceedings.",
  },
];
