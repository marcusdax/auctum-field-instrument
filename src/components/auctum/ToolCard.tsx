import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  Globe,
  MoreVertical,
  RefreshCw,
} from "lucide-react";
import type {
  CardSyncStatus,
  ToolDefinition,
  ToolEnablement,
  ToolSnapshot,
} from "@/auctum/fieldTools";
import { isSnapshotStale } from "@/auctum/fieldTools";

class ToolCardBoundary extends Component<{ toolName: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Field tool fault (${this.props.toolName}):`, error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <article className="border border-oxblood bg-paper p-4">
        <p className="eyebrow text-oxblood">Module Isolated</p>
        <h3 className="mt-1 text-base font-semibold text-ink">{this.props.toolName}</h3>
        <p className="mt-1 text-xs text-sage">
          This card hit a local rendering error. Other tools and queued actions remain unaffected.
        </p>
      </article>
    );
  }
}

export interface ToolCardProps {
  tool: ToolDefinition;
  enablement: ToolEnablement;
  snapshot?: ToolSnapshot;
  queuedCount: number;
  openConflictCount: number;
  online: boolean;
  enforceComplianceLock: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onPrimaryAction: (tool: ToolDefinition) => void;
  onOpenNativeShortcut?: (mode: NonNullable<ToolDefinition["nativeShortcutMode"]>) => void;
  onMoveOrder: (toolId: ToolDefinition["toolId"], dir: "up" | "down") => void;
  onRefresh: (toolId: ToolDefinition["toolId"]) => void;
  onHideTool: (toolId: ToolDefinition["toolId"]) => void;
  onResolveConflict: () => void;
  onStaleViewed?: (tool: ToolDefinition) => void;
}

function formatRelativeAge(iso?: string): string {
  if (!iso) return "cached";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function resolveCardStatus(
  tool: ToolDefinition,
  snapshot: ToolSnapshot | undefined,
  queuedCount: number,
  openConflictCount: number,
): CardSyncStatus {
  if (openConflictCount > 0) return "conflict";
  if (tool.executionMode === "hybrid_webview") return "offline_only";
  if (queuedCount > 0) return "queued";
  if (isSnapshotStale(snapshot, tool.stalenessTtlSec)) return "stale";
  return "synced";
}

function ToolCardInner({
  tool,
  enablement,
  snapshot,
  queuedCount,
  openConflictCount,
  online,
  enforceComplianceLock,
  canMoveUp,
  canMoveDown,
  onPrimaryAction,
  onOpenNativeShortcut,
  onMoveOrder,
  onRefresh,
  onHideTool,
  onResolveConflict,
  onStaleViewed,
}: ToolCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const status = resolveCardStatus(tool, snapshot, queuedCount, openConflictCount);
  const stale = isSnapshotStale(snapshot, tool.stalenessTtlSec);
  const locked = enablement.adminLocked && enforceComplianceLock;

  useEffect(() => {
    if (stale && onStaleViewed) {
      onStaleViewed(tool);
    }
  }, [stale, tool, onStaleViewed]);

  const statusMeta: Record<CardSyncStatus, { label: string; tone: string }> = {
    synced: { label: `Synced ${formatRelativeAge(snapshot?.syncedAt)}`, tone: "text-verified" },
    queued: { label: `${queuedCount} queued offline`, tone: "text-teal" },
    stale: { label: `Stale (${formatRelativeAge(snapshot?.syncedAt)})`, tone: "text-review" },
    offline_only: {
      label: online ? "Live platform portal" : "Requires cellular / Wi-Fi",
      tone: online ? "text-teal" : "text-oxblood",
    },
    conflict: { label: `${openConflictCount} sync conflict`, tone: "text-oxblood" },
  };

  return (
    <article
      className={`relative flex flex-col justify-between border bg-paper p-4 transition-colors ${
        status === "conflict"
          ? "border-oxblood"
          : status === "queued"
            ? "border-teal"
            : "border-line-strong"
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="eyebrow">{tool.category.replace("_", " ")}</span>
              {locked && (
                <span className="stat text-xs uppercase text-verified">· Policy Locked</span>
              )}
            </div>
            <h3 className="mt-0.5 text-lg font-semibold leading-tight text-ink">{tool.name}</h3>
          </div>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={`Manage ${tool.name} tool card`}
              aria-expanded={menuOpen}
              className="inline-flex size-12 items-center justify-center border border-line bg-elevated/60 text-ink hover:border-line-strong"
            >
              <MoreVertical className="size-5" aria-hidden />
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={`${tool.name} options`}
                className="absolute right-0 top-13 z-20 w-52 border border-ink bg-paper shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canMoveUp}
                  onClick={() => {
                    onMoveOrder(tool.toolId, "up");
                    setMenuOpen(false);
                  }}
                  className="flex min-h-12 w-full items-center gap-2 border-b border-line px-3 text-left text-sm text-ink hover:bg-elevated disabled:opacity-40"
                >
                  <ArrowUp className="size-4" aria-hidden />
                  Move Card Up
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canMoveDown}
                  onClick={() => {
                    onMoveOrder(tool.toolId, "down");
                    setMenuOpen(false);
                  }}
                  className="flex min-h-12 w-full items-center gap-2 border-b border-line px-3 text-left text-sm text-ink hover:bg-elevated disabled:opacity-40"
                >
                  <ArrowDown className="size-4" aria-hidden />
                  Move Card Down
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!online}
                  onClick={() => {
                    onRefresh(tool.toolId);
                    setMenuOpen(false);
                  }}
                  className="flex min-h-12 w-full items-center gap-2 border-b border-line px-3 text-left text-sm text-ink hover:bg-elevated disabled:opacity-40"
                >
                  <RefreshCw className="size-4" aria-hidden />
                  Refresh Snapshot
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={locked}
                  onClick={() => {
                    onHideTool(tool.toolId);
                    setMenuOpen(false);
                  }}
                  className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-sm text-oxblood hover:bg-elevated disabled:text-sage disabled:opacity-50"
                >
                  <EyeOff className="size-4" aria-hidden />
                  {locked ? "Policy Locked" : "Hide from Field Home"}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 border-y border-line py-2.5">
          <p className="stat text-2xl font-semibold tracking-tight text-ink">
            {snapshot?.primaryKpi ?? "Offline Ready"}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            {snapshot?.secondaryDetail ?? tool.shortDesc}
          </p>
          {snapshot?.isSample && (
            <p className="mt-1 text-xs font-medium text-review">Sample figures, not from this farm yet</p>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {status === "conflict" ? (
            <AlertTriangle className="size-3.5 shrink-0 text-oxblood" aria-hidden />
          ) : status === "offline_only" ? (
            <Globe className="size-3.5 shrink-0 text-teal" aria-hidden />
          ) : status === "stale" ? (
            <Clock className="size-3.5 shrink-0 text-review" aria-hidden />
          ) : (
            <CheckCircle2 className="size-3.5 shrink-0 text-verified" aria-hidden />
          )}
          <span className={`stat ${statusMeta[status].tone}`}>{statusMeta[status].label}</span>
          {snapshot?.serverVersion !== undefined && (
            <span className="stat text-sage">· v{snapshot.serverVersion}</span>
          )}
        </div>

        {snapshot && snapshot.recentEntries.length > 0 && (
          <div className="mt-2.5 bg-elevated/60 px-2.5 py-2 text-xs text-ink-soft">
            <span className="eyebrow">Latest: </span>
            <span>{snapshot.recentEntries[0].summary}</span>
            {snapshot.recentEntries[0].source === "local_queued" && (
              <span className="stat ml-1.5 text-teal">· Local</span>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {openConflictCount > 0 ? (
          <button
            type="button"
            onClick={onResolveConflict}
            className="min-h-12 flex-1 whitespace-nowrap border border-oxblood bg-oxblood px-4 text-sm font-semibold text-paper"
          >
            Resolve Conflict ({openConflictCount})
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onPrimaryAction(tool)}
            className={`min-h-12 flex-1 whitespace-nowrap border px-4 text-sm font-semibold ${
              tool.executionMode === "hybrid_webview" && !online
                ? "border-line-strong bg-elevated text-sage"
                : "border-ink bg-ink text-paper hover:bg-ink-soft"
            }`}
          >
            {tool.primaryActionLabel}
          </button>
        )}

        {tool.nativeShortcutMode && onOpenNativeShortcut && (
          <button
            type="button"
            onClick={() => onOpenNativeShortcut(tool.nativeShortcutMode!)}
            aria-label={`Open full ${tool.name} workflow`}
            className="inline-flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap border border-line-strong bg-paper px-3 text-sm font-medium text-ink hover:border-ink"
          >
            <span>Open Full</span>
            <ExternalLink className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </article>
  );
}

export function ToolCard(props: ToolCardProps) {
  return (
    <ToolCardBoundary toolName={props.tool.name}>
      <ToolCardInner {...props} />
    </ToolCardBoundary>
  );
}
