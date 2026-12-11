import { useEffect, useState } from "react";
import { CloudUpload, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { AtlasScreen } from "@/components/auctum/AtlasScreen";
import { AudioMemoScreen } from "@/components/auctum/AudioMemoScreen";
import { ContainerScreen } from "@/components/auctum/ContainerScreen";
import { DemoWalkthroughBanner } from "@/components/auctum/DemoWalkthroughBanner";
import { FieldGuideScreen } from "@/components/auctum/FieldGuideScreen";
import { IntakeQcScreen } from "@/components/auctum/IntakeQcScreen";
import { OriginAuditScreen } from "@/components/auctum/OriginAuditScreen";
import { PaymentAttestScreen } from "@/components/auctum/PaymentAttestScreen";
import { PlotWalkScreen } from "@/components/auctum/PlotWalkScreen";
import { VaultScreen } from "@/components/auctum/VaultScreen";
import { useDemoTour } from "@/auctum/demoTour";
import { usePlotWalk } from "@/auctum/plotStore";
import { initSyncMonitor, useSyncStatus } from "@/auctum/syncStatus";

const MODES = [
  { id: "plot", label: "Plots" },
  { id: "intake", label: "Intake" },
  { id: "audit", label: "Audit" },
  { id: "pay", label: "Payments" },
  { id: "container", label: "Container" },
  { id: "vault", label: "Vault" },
  { id: "memos", label: "Memos" },
  { id: "atlas", label: "Atlas" },
  { id: "manual", label: "Manual" },
] as const;
export type Mode = (typeof MODES)[number]["id"];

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

function SyncIndicator({ onOpenAtlas }: { onOpenAtlas: () => void }) {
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
    ? `Flushing ${flushingCount} sealed packet${flushingCount === 1 ? "" : "s"} to Firestore, last sync ${syncedText}, latency ${latencyText}.`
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
          ? `Flushing ${flushingCount} packet${flushingCount === 1 ? "" : "s"} to Firestore…`
          : lastSyncedAt
            ? `Last sync: ${new Date(lastSyncedAt).toLocaleString()} · Latency: ${latencyText}${queuedCount > 0 ? ` · ${queuedCount} queued for Firestore` : ""}`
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
          {flushing ? `Flushing ${flushingCount}` : isHealthy ? "Sync" : "Offline"}
        </span>
        <span className="text-sage" aria-hidden>·</span>
        <span className="text-ink">{syncedText}</span>
        <span className="text-sage" aria-hidden>·</span>
        <span className={latencyMs !== null && latencyMs > 500 ? "text-review" : "text-sage"}>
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
  const [mode, setMode] = useState<Mode>(() => MODES.find((m) => `#${m.id}` === window.location.hash)?.id ?? "plot");
  const plots = usePlotWalk();
  const { online, authUser, queuedPlotIds, flushPlotsToFirestore } = useSyncStatus();
  const { seeded, markMemosReviewed } = useDemoTour();

  useEffect(() => {
    void plots.hydrate();
    return initSyncMonitor();
  }, [plots.hydrate]);

  // Background flush whenever connectivity returns or collector authenticates with queued sealed plots.
  useEffect(() => {
    if (!online || !authUser?.emailVerified || queuedPlotIds.length === 0 || plots.status !== "ready") return;
    void flushPlotsToFirestore(plots.sealed, { onlyQueued: true }).catch(() => {});
  }, [online, authUser, queuedPlotIds.length, plots.status, plots.sealed, flushPlotsToFirestore]);

  useEffect(() => {
    if (seeded && (mode === "memos" || mode === "manual")) {
      markMemosReviewed();
    }
  }, [seeded, mode, markMemosReviewed]);

  const choose = (m: Mode) => {
    setMode(m);
    window.history.replaceState(null, "", `#${m}`);
  };

  const openAtlasSection = (sectionId?: string) => {
    choose("atlas");
    if (sectionId) {
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav className="sticky top-0 z-20 border-b border-line bg-paper">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-2">
          <span className="wordmark whitespace-nowrap text-xl">AUCTUM Field</span>
          <SyncIndicator onOpenAtlas={() => choose("atlas")} />
        </div>
        <div className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 py-2" role="tablist" aria-label="Field modes">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => choose(m.id)}
              className={`min-h-11 shrink-0 whitespace-nowrap border px-3 text-sm ${mode === m.id ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </nav>
      <DemoWalkthroughBanner currentMode={mode} onNavigate={(target) => choose(target)} />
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
      {mode === "vault" && <VaultScreen onNavigate={(target) => choose(target)} />}
      {mode === "memos" && <AudioMemoScreen />}
      {mode === "atlas" && <AtlasScreen onNavigate={(target) => choose(target)} />}
      {mode === "manual" && <FieldGuideScreen onNavigate={(target) => choose(target)} />}
    </div>
  );
}
