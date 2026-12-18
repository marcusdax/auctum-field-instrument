import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, CloudUpload, Globe, RefreshCw, Sun, Wifi, WifiOff } from "lucide-react";
import { AtlasScreen } from "@/components/auctum/AtlasScreen";
import { AudioMemoScreen } from "@/components/auctum/AudioMemoScreen";
import { ContainerScreen } from "@/components/auctum/ContainerScreen";
import { DemoWalkthroughBanner } from "@/components/auctum/DemoWalkthroughBanner";
import { FieldAssistantWizard } from "@/components/auctum/FieldAssistantWizard";
import { FieldGuideScreen } from "@/components/auctum/FieldGuideScreen";
import { FieldHomeCanvas } from "@/components/auctum/FieldHomeCanvas";
import { IntakeQcScreen } from "@/components/auctum/IntakeQcScreen";
import { OnboardingWizardOverlay } from "@/components/auctum/OnboardingWizardOverlay";
import { OriginAuditScreen } from "@/components/auctum/OriginAuditScreen";
import { PaymentAttestScreen } from "@/components/auctum/PaymentAttestScreen";
import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";
import { ScientificResearchHub } from "@/components/auctum/ScientificResearchHub";
import { VaultScreen } from "@/components/auctum/VaultScreen";
import { useDemoTour } from "@/auctum/demoTour";
import { useFieldTools } from "@/auctum/fieldTools";
import {
  LANGUAGE_LABELS,
  loadPersistedLang,
  persistLang,
  t,
  type SupportedLang,
} from "@/auctum/i18n";
import { usePlotWalk } from "@/auctum/plotStore";
import { canSyncNow, initSyncMonitor, useSyncStatus } from "@/auctum/syncStatus";
import { roleName, visibleModes } from "@/auctum/persona";
import ConnectPanel from "./ConnectPanel";

export type Mode =
  | "home"
  | "plot"
  | "intake"
  | "audit"
  | "pay"
  | "container"
  | "vault"
  | "memos"
  | "atlas"
  | "research"
  | "manual";

interface StationDef {
  id: string;
  labelKey: string;
  icon: string;
  descKey: string;
  modes: { id: Mode; labelKey: string }[];
}

const STATIONS: StationDef[] = [
  {
    id: "home",
    labelKey: "homeTab",
    icon: "🏠",
    descKey: "tagline",
    modes: [{ id: "home", labelKey: "homeTab" }],
  },
  {
    id: "farm",
    labelKey: "stationFarm",
    icon: "🌱",
    descKey: "stationFarmDesc",
    modes: [
      { id: "plot", labelKey: "plotsTab" },
      { id: "atlas", labelKey: "atlasTab" },
      { id: "memos", labelKey: "memosTab" },
    ],
  },
  {
    id: "dock",
    labelKey: "stationDock",
    icon: "⚖️",
    descKey: "stationDockDesc",
    modes: [
      { id: "intake", labelKey: "intakeTab" },
      { id: "audit", labelKey: "auditTab" },
      { id: "pay", labelKey: "paymentsTab" },
      { id: "container", labelKey: "containerTab" },
    ],
  },
  {
    id: "vault",
    labelKey: "stationVault",
    icon: "🔒",
    descKey: "stationVaultDesc",
    modes: [
      { id: "vault", labelKey: "vaultTab" },
      { id: "research", labelKey: "researchTab" },
      { id: "manual", labelKey: "manualTab" },
    ],
  },
];

function formatSyncTime(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    : d.toLocaleDateString([], { month: "short", day: "numeric" }) +
        " " +
        d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function HeaderLanguageSelector({
  currentLang,
  onSelectLang,
}: {
  currentLang: SupportedLang;
  onSelectLang: (lang: SupportedLang) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const currentMeta = LANGUAGE_LABELS[currentLang];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t(currentLang, "languageLabel")}: ${currentMeta.native}`}
        title={`${t(currentLang, "languageLabel")} · ${currentMeta.native} (${currentMeta.originRegion})`}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border border-line-strong bg-paper px-2.5 text-xs font-medium text-ink transition-colors hover:border-ink"
      >
        <Globe className="size-3.5 shrink-0 text-sage hidden sm:inline" aria-hidden />
        <span aria-hidden>{currentMeta.flag}</span>
        <span className="stat font-semibold">{currentMeta.shortCode}</span>
        <span className="hidden md:inline text-ink-soft">· {currentMeta.native}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-sage transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t(currentLang, "languageLabel")}
          className="burlap-sack absolute right-0 top-12 z-40 w-64 border-2 border-ink bg-paper p-1.5 shadow-2xl"
        >
          <p className="eyebrow px-2.5 py-1.5 text-ink">{t(currentLang, "languageLabel")}</p>
          <div className="max-h-80 overflow-y-auto space-y-1">
            {(Object.keys(LANGUAGE_LABELS) as SupportedLang[]).map((code) => {
              const info = LANGUAGE_LABELS[code];
              const active = code === currentLang;
              return (
                <button
                  key={code}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onSelectLang(code);
                    setOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    active
                      ? "border-ink bg-ink text-paper font-semibold"
                      : "border-line bg-paper text-ink hover:border-ink hover:bg-elevated"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span aria-hidden className="text-base">{info.flag}</span>
                    <span className="truncate">
                      <span className="font-semibold">{info.native}</span>
                      <span className={`ml-1.5 text-[11px] ${active ? "text-paper/80" : "text-sage"}`}>
                        {info.originRegion}
                      </span>
                    </span>
                  </span>
                  {active && <Check className="size-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function SyncIndicator({
  currentLang,
  onOpenAtlas,
}: {
  currentLang: SupportedLang;
  onOpenAtlas: () => void;
}) {
  const {
    online,
    probing,
    flushing,
    flushingCount,
    lastSyncedAt,
    latencyMs,
    lastError,
    queuedPlotIds,
    checkSync,
  } = useSyncStatus();

  const syncedText = formatSyncTime(lastSyncedAt);
  const latencyText = latencyMs !== null ? `${latencyMs} ms` : "— ms";
  const isHealthy = online && !lastError;
  const queuedCount = queuedPlotIds.length;

  const ariaLabel = flushing
    ? `Flushing ${flushingCount} sealed packet${flushingCount === 1 ? "" : "s"}, last sync ${syncedText}, latency ${latencyText}.`
    : isHealthy
      ? `Online, last sync ${syncedText}, latency ${latencyText}${queuedCount > 0 ? `, ${queuedCount} queued` : ""}. Activate to check sync now.`
      : `Offline or unreachable (${lastError ?? "no connection"}), last sync ${syncedText}. Activate to retry.`;

  return (
    <button
      type="button"
      onClick={() => {
        if (queuedCount > 0 && isHealthy) {
          onOpenAtlas();
        } else {
          void checkSync();
        }
      }}
      aria-label={ariaLabel}
      aria-live="polite"
      title={
        flushing
          ? `Flushing ${flushingCount} packet${flushingCount === 1 ? "" : "s"}…`
          : lastSyncedAt
            ? `Last sync: ${new Date(lastSyncedAt).toLocaleString()} · Latency: ${latencyText}${queuedCount > 0 ? ` · ${queuedCount} waiting to send` : ""}`
            : "Click to verify connection and sync timestamp"
      }
      className={`inline-flex min-h-11 shrink-0 items-center gap-2 border px-2.5 text-left transition-colors ${
        flushing
          ? "sync-flushing-badge border-teal bg-elevated"
          : "border-line bg-elevated/70 hover:border-line-strong"
      }`}
    >
      {flushing ? (
        <span className="inline-flex items-center gap-1.5" aria-hidden>
          <span className="sync-flushing-dot inline-block size-2 rounded-full bg-teal" />
          <CloudUpload className="size-3.5 shrink-0 text-teal" />
        </span>
      ) : probing ? (
        <RefreshCw className="size-3.5 shrink-0 animate-spin text-sage" aria-hidden />
      ) : isHealthy ? (
        <Wifi className="size-3.5 shrink-0 text-verified" aria-hidden />
      ) : (
        <WifiOff className="size-3.5 shrink-0 text-oxblood" aria-hidden />
      )}
      <span className="stat flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums">
        <span className={flushing ? "font-medium text-teal" : isHealthy ? "text-ink" : "text-oxblood"}>
          {flushing
            ? `Flushing ${flushingCount}`
            : isHealthy
              ? t(currentLang, "syncOnline")
              : t(currentLang, "syncOffline")}
        </span>
        <span className="hidden sm:inline text-sage" aria-hidden>·</span>
        <span className="hidden sm:inline text-ink">{syncedText}</span>
        <span className="hidden md:inline text-sage" aria-hidden>·</span>
        <span className={`hidden md:inline ${latencyMs !== null && latencyMs > 500 ? "text-review" : "text-sage"}`}>
          {latencyText}
        </span>
        {!flushing && queuedCount > 0 && (
          <>
            <span className="text-sage" aria-hidden>·</span>
            <span className="text-teal">{queuedCount} queued</span>
          </>
        )}
      </span>
    </button>
  );
}

export function AuctumShell() {
  const [mode, setMode] = useState<Mode>(() => {
    const hashMode = window.location.hash.replace("#", "") as Mode;
    const validModes: Mode[] = ["home", "plot", "intake", "audit", "pay", "container", "vault", "memos", "atlas", "research", "manual"];
    return validModes.includes(hashMode) ? hashMode : "home";
  });

  const [currentLang, setCurrentLang] = useState<SupportedLang>(() => loadPersistedLang());
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStartStep, setWizardStartStep] = useState(0);

  const plots = usePlotWalk();
  const { online, authUser, link, revoked, queuedPlotIds, flushPlots } = useSyncStatus();
  const { seeded, markMemosReviewed } = useDemoTour();
  const sunlightMode = useFieldTools((s) => s.sunlightMode);
  const toggleSunlightMode = useFieldTools((s) => s.toggleSunlightMode);
  const hydrateFieldTools = useFieldTools((s) => s.hydrate);

  const handleSelectLang = (lang: SupportedLang) => {
    setCurrentLang(lang);
    persistLang(lang);
  };

  useEffect(() => {
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";
  }, [currentLang]);

  useEffect(() => {
    void plots.hydrate();
    void hydrateFieldTools();
    return initSyncMonitor();
  }, [plots.hydrate, hydrateFieldTools]);

  // Background flush whenever connectivity returns, the phone is paired, or the collector signs in with queued sealed plots.
  useEffect(() => {
    if (!canSyncNow({ online, authUser, link, revoked }) || queuedPlotIds.length === 0 || plots.status !== "ready") return;
    void flushPlots(plots.sealed, { onlyQueued: true }).catch(() => {});
  }, [online, authUser, link, revoked, queuedPlotIds.length, plots.status, plots.sealed, flushPlots]);

  useEffect(() => {
    if (seeded && (mode === "memos" || mode === "manual")) {
      markMemosReviewed();
    }
  }, [seeded, mode, markMemosReviewed]);

  const choose = (m: Mode) => {
    setMode(m);
    window.history.replaceState(null, "", `#${m}`);
  };

  // If pairing narrows the role, leave any screen this handset may no longer use.
  useEffect(() => {
    if (link && !visibleModes(link.allowedModes).has(mode)) {
      setMode("home");
      window.history.replaceState(null, "", "#home");
    }
  }, [link, mode]);

  const openWizardAt = (step = 0) => {
    setWizardStartStep(step);
    setWizardOpen(true);
  };

  const openAtlasSection = (sectionId?: string) => {
    choose("atlas");
    if (sectionId) {
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  // Find active station
  // A paired handset shows only the tools its role allows (collector: plots, intake, vault).
  const allowed = visibleModes(link ? link.allowedModes : null);
  const stations = STATIONS.map((st) => ({ ...st, modes: st.modes.filter((m) => allowed.has(m.id)) })).filter((st) => st.modes.length > 0);
  const activeStation = stations.find((s) => s.modes.some((m) => m.id === mode)) ?? stations[0]!;

  return (
    <div className="burlap-canvas min-h-screen text-ink">
      <nav className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 pt-2">
          <span className="wordmark whitespace-nowrap text-xl shrink-0">{t(currentLang, "appTitle")}</span>
          <div className="flex items-center gap-1.5">
            <HeaderLanguageSelector
              currentLang={currentLang}
              onSelectLang={handleSelectLang}
            />
            <button
              type="button"
              onClick={toggleSunlightMode}
              aria-pressed={sunlightMode}
              aria-label={sunlightMode ? "Disable high-contrast sunlight mode" : "Enable high-contrast sunlight mode"}
              title={sunlightMode ? "Sunlight Mode: ON (High Contrast)" : "Sunlight Mode: OFF"}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border px-2.5 text-xs font-medium transition-colors ${
                sunlightMode
                  ? "border-ink bg-ink text-paper"
                  : "border-line-strong bg-paper text-ink hover:border-ink"
              }`}
            >
              <Sun className="size-3.5 shrink-0" aria-hidden />
              <span className="hidden sm:inline">
                {sunlightMode ? t(currentLang, "sunlightOn") : t(currentLang, "sunlightOff")}
              </span>
            </button>
            {link && (
              <button
                type="button"
                onClick={() => choose("vault")}
                title={t(currentLang, "connectEyebrow")}
                className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border px-2.5 text-xs font-medium ${revoked ? "border-oxblood text-oxblood" : "border-verified text-verified"}`}
              >
                {revoked ? t(currentLang, "connectRevokedTitle") : roleName(link.actorRole, currentLang)}
              </button>
            )}
            <SyncIndicator currentLang={currentLang} onOpenAtlas={() => choose(link ? "vault" : "atlas")} />
          </div>
        </div>

        {/* Primary Station Tabs: FARM, DOCK, VAULT */}
        <div className="mx-auto flex max-w-5xl gap-1.5 overflow-x-auto px-4 py-2.5 border-t border-line" role="tablist" aria-label="Field stations">
          {stations.map((station) => {
            const isActive = activeStation.id === station.id;
            return (
              <button
                key={station.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  const defaultMode = station.modes[0]?.id ?? "home";
                  choose(defaultMode);
                }}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 border px-4 text-sm font-semibold transition-all ${
                  isActive
                    ? "border-2 border-ink bg-ink text-paper shadow-sm"
                    : "border-line-strong bg-paper text-ink hover:border-ink hover:bg-elevated"
                }`}
              >
                <span aria-hidden className="text-base">{station.icon}</span>
                <span>{t(currentLang, station.labelKey)}</span>
              </button>
            );
          })}
        </div>

        {/* Secondary Sub-Toolbar for Active Station */}
        {activeStation.modes.length > 1 && (
          <div className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2 pt-1 border-t border-line/55 bg-elevated/40" role="tablist" aria-label={`${stationLabel(currentLang, activeStation.id)} tools`}>
            {activeStation.modes.map((sub) => {
              const isSubActive = mode === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={isSubActive}
                  onClick={() => choose(sub.id)}
                  className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap border px-3 text-xs font-medium transition-colors ${
                    isSubActive
                      ? "border-verified bg-verified text-paper"
                      : "border-line bg-paper text-ink hover:border-line-strong hover:bg-elevated"
                  }`}
                >
                  {t(currentLang, sub.labelKey)}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      <DemoWalkthroughBanner currentMode={mode} onNavigate={(target) => choose(target)} />

      <FieldAssistantWizard
        currentLang={currentLang}
        currentMode={mode}
        onNavigate={(target) => choose(target)}
        onOpenWizard={openWizardAt}
      />

      <OnboardingWizardOverlay
        open={wizardOpen}
        initialStep={wizardStartStep}
        currentLang={currentLang}
        onSelectLang={handleSelectLang}
        onClose={() => setWizardOpen(false)}
        onNavigate={(target) => choose(target)}
      />

      {mode === "home" && (
        <FieldHomeCanvas
          onNavigateMode={(target) => choose(target)}
          onOpenWizard={() => openWizardAt(0)}
          currentLang={currentLang}
        />
      )}
      {mode === "plot" && (
        <PlotWalkScreen
          onOpenVault={() => choose("vault")}
          onOpenAtlas={() => openAtlasSection()}
          onOpenRiskCalc={() => openAtlasSection("risk-radar-workbench")}
        />
      )}
      {mode === "intake" && <IntakeQcScreen />}
      {mode === "audit" && <OriginAuditScreen />}
      {mode === "pay" && <PaymentAttestScreen />}
      {mode === "container" && <ContainerScreen />}
      {mode === "vault" && (
        <>
          <div className="mx-auto max-w-5xl px-4 pt-4">
            <ConnectPanel lang={currentLang} />
          </div>
          <VaultScreen onNavigate={(target) => choose(target)} />
        </>
      )}
      {mode === "memos" && <AudioMemoScreen />}
      {mode === "atlas" && <AtlasScreen onNavigate={(target) => choose(target)} />}
      {mode === "research" && <ScientificResearchHub />}
      {mode === "manual" && <FieldGuideScreen onNavigate={(target) => choose(target)} />}
    </div>
  );
}

function stationLabel(lang: SupportedLang, id: string): string {
  switch (id) {
    case "farm":
      return t(lang, "stationFarm");
    case "dock":
      return t(lang, "stationDock");
    case "vault":
      return t(lang, "stationVault");
    default:
      return "Home";
  }
}
