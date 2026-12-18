import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CloudUpload,
  Compass,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  WifiOff,
  X,
} from "lucide-react";
import {
  type ConflictRecord,
  type ToolDefinition,
  useFieldTools,
} from "@/auctum/fieldTools";
import { t, type SupportedLang } from "@/auctum/i18n";
import { useSyncStatus } from "@/auctum/syncStatus";
import { ToolActionSheet } from "@/components/auctum/ToolActionSheet";
import { ToolCard } from "@/components/auctum/ToolCard";
import { ToolCatalogSheet } from "@/components/auctum/ToolCatalogSheet";

export interface FieldHomeCanvasProps {
  onNavigateMode: (mode: "plot" | "intake" | "audit" | "pay" | "container" | "vault" | "memos" | "atlas" | "manual") => void;
  onOpenWizard?: () => void;
  currentLang?: SupportedLang;
}

function ConflictResolutionModal({
  conflict,
  onClose,
  onResolve,
}: {
  conflict: ConflictRecord | null;
  onClose: () => void;
  onResolve: (conflictId: string, resolution: "accept_server" | "submit_adjustment") => Promise<void>;
}) {
  if (!conflict) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-modal-heading"
    >
      <div className="w-full max-w-lg border border-oxblood bg-paper p-5 text-ink shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-oxblood">Server-Authoritative Sync Conflict</p>
            <h2 id="conflict-modal-heading" className="wordmark mt-0.5 text-xl">
              {conflict.toolName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close conflict dialog"
            className="inline-flex size-11 items-center justify-center border border-line-strong"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm">
          <div className="border border-line bg-elevated/60 p-3">
            <p className="eyebrow">Your Offline Field Entry</p>
            <p className="mt-1 font-medium text-ink">{conflict.clientSummary}</p>
          </div>
          <div className="border border-line-strong bg-paper-warm p-3">
            <p className="eyebrow text-review">Office Server Baseline (v{conflict.serverVersion})</p>
            <p className="mt-1 font-medium text-ink">{conflict.serverSummary}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void onResolve(conflict.conflictId, "accept_server")}
            className="min-h-12 whitespace-nowrap border border-line-strong bg-paper px-4 text-sm font-semibold text-ink hover:border-ink"
          >
            Accept Office Baseline
          </button>
          <button
            type="button"
            onClick={() => void onResolve(conflict.conflictId, "submit_adjustment")}
            className="min-h-12 whitespace-nowrap border border-ink bg-ink px-4 text-sm font-semibold text-paper hover:bg-ink-soft"
          >
            Submit Adjustment Note
          </button>
        </div>
      </div>
    </div>
  );
}

function HybridWebviewModal({
  tool,
  online,
  farmId,
  userRole,
  onClose,
  onFallbackAction,
}: {
  tool: ToolDefinition | null;
  online: boolean;
  farmId: string;
  userRole: string;
  onClose: () => void;
  onFallbackAction: (t: ToolDefinition) => void;
}) {
  if (!tool) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="webview-modal-heading"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col border border-ink bg-paper text-ink shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6">
          <div>
            <p className="eyebrow">Scoped Hybrid Platform View · {farmId}</p>
            <h2 id="webview-modal-heading" className="wordmark mt-0.5 text-2xl">
              {tool.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close portal preview"
            className="inline-flex size-12 shrink-0 items-center justify-center border border-line-strong"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {!online ? (
            <div className="border border-oxblood bg-paper-warm p-5">
              <div className="flex items-center gap-2 text-oxblood">
                <WifiOff className="size-5 shrink-0" aria-hidden />
                <h3 className="text-base font-semibold">Requires Cellular / Wi-Fi Connection</h3>
              </div>
              <p className="mt-2 text-sm text-ink-soft">
                {tool.name} operates directly against live Auctum Platform ledgers to prevent double-settlements
                or stale contract commitments. Reconnect or use an offline-native voucher check below.
              </p>
              {tool.actionFields.length > 0 && (
                <button
                  type="button"
                  onClick={() => onFallbackAction(tool)}
                  className="mt-4 min-h-12 whitespace-nowrap border border-ink bg-ink px-4 text-sm font-semibold text-paper"
                >
                  Log Offline Receipt Voucher Instead
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border border-line bg-elevated/60 p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Globe className="size-4 text-teal" aria-hidden />
                  <span className="stat text-ink">{tool.webviewPath}</span>
                  <span className="stat text-sage">· Role: {userRole}</span>
                  <span className="stat text-sage">· Scopes: {tool.requiredScopes.join(", ")}</span>
                </div>
              </div>

              <div className="border border-line-strong bg-paper p-4">
                <p className="eyebrow">Live Auctum Platform Ledger</p>
                {tool.toolId === "finance_invoicing" ? (
                  <div className="mt-2 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <span>Batch SET-2612-DAK04 (12 grower payouts)</span>
                      <span className="stat font-semibold text-ink">248.4M VND</span>
                    </div>
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <span>Batch SET-2612-DAK05 (8 grower payouts)</span>
                      <span className="stat font-semibold text-ink">163.6M VND</span>
                    </div>
                    <p className="text-xs text-sage">
                      Signed grower receipts captured in the Payments screen automatically attach to these batches.
                    </p>
                  </div>
                ) : (
                  <div className="mt-2 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <span>Forward Contract DE-HAM-2612 (Hamburg Roasters)</span>
                      <span className="stat font-semibold text-verified">18.0 / 24.0 MT EUDR Ready</span>
                    </div>
                    <div className="flex items-center justify-between border-b border-line pb-2">
                      <span>Delivery Window</span>
                      <span className="stat text-ink">2026-12-20</span>
                    </div>
                    <p className="text-xs text-sage">
                      Container seals from the Container screen allocate directly into active export contracts.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-line px-4 py-3 sm:px-6">
          {online && tool.actionFields.length > 0 && (
            <button
              type="button"
              onClick={() => onFallbackAction(tool)}
              className="min-h-12 whitespace-nowrap border border-line-strong bg-paper px-4 text-sm font-medium text-ink"
            >
              Quick Voucher Check
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper"
          >
            Close Portal
          </button>
        </footer>
      </div>
    </div>
  );
}

export function FieldHomeCanvas({ onNavigateMode, onOpenWizard, currentLang = "en" }: FieldHomeCanvasProps) {
  const {
    hydrated,
    loadingCatalog,
    farmId,
    userRole,
    planTier,
    enforceComplianceLock,
    catalog,
    enablements,
    snapshots,
    outbox,
    conflicts,
    syncingOutbox,
    lastUndo,
    hydrate,
    setPersonaContext,
    toggleTool,
    undoLastDisable,
    dismissUndo,
    moveToolOrder,
    refreshCatalogAndSnapshots,
    refreshSingleTool,
    submitToolAction,
    flushOutbox,
    resolveConflict,
    recordEvent,
  } = useFieldTools();

  const { online } = useSyncStatus();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [activeActionTool, setActiveActionTool] = useState<ToolDefinition | null>(null);
  const [activeWebviewTool, setActiveWebviewTool] = useState<ToolDefinition | null>(null);
  const [activeConflict, setActiveConflict] = useState<ConflictRecord | null>(null);
  const [loggedStaleIds, setLoggedStaleIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Flush queued tool actions automatically when connectivity returns
  useEffect(() => {
    if (!hydrated || !online) return;
    const queued = outbox.some((a) => a.status === "queued");
    if (queued && !syncingOutbox) {
      void flushOutbox();
    }
  }, [hydrated, online, outbox, syncingOutbox, flushOutbox]);

  // Auto-expire 8.5s undo notice
  useEffect(() => {
    if (!lastUndo) return;
    const remain = Math.max(500, lastUndo.expiresAt - Date.now());
    const id = window.setTimeout(() => dismissUndo(), remain);
    return () => window.clearTimeout(id);
  }, [lastUndo, dismissUndo]);

  const handleStaleViewed = useCallback(
    (tool: ToolDefinition) => {
      if (loggedStaleIds[tool.toolId]) return;
      setLoggedStaleIds((prev) => ({ ...prev, [tool.toolId]: true }));
      recordEvent("field_tool_stale_data_viewed", {
        tool_id: tool.toolId,
        ttl_sec: tool.stalenessTtlSec,
      });
    },
    [loggedStaleIds, recordEvent],
  );

  const enabledTools = catalog
    .filter((t) => enablements[t.toolId]?.enabled)
    .sort(
      (a, b) =>
        (enablements[a.toolId]?.sortOrder ?? 99) - (enablements[b.toolId]?.sortOrder ?? 99),
    );

  const queuedCount = outbox.filter((a) => a.status === "queued").length;
  const openConflicts = conflicts.filter((c) => c.status === "open");

  const handlePrimaryAction = (tool: ToolDefinition) => {
    if (tool.executionMode === "hybrid_webview") {
      setActiveWebviewTool(tool);
      return;
    }
    setActiveActionTool(tool);
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-5 pb-20">
      {/* Header strip */}
      <section className="burlap-sack border border-line-strong p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow">
              {farmId} · <span className="uppercase">{userRole}</span> ·{" "}
              <span className="uppercase">{planTier}</span> Plan
            </p>
            <h1 className="wordmark mt-1 text-2xl sm:text-3xl">Field Tools Home</h1>
            <p className="mt-1 text-sm text-ink-soft">
              Offline-first farmer operations &amp; EUDR custody modules tailored to your current walk.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenWizard && (
              <button
                type="button"
                onClick={onOpenWizard}
                className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-verified bg-paper px-3.5 text-sm font-semibold text-verified hover:bg-elevated"
              >
                <Compass className="size-4" aria-hidden />
                <span>{t(currentLang, "openWizardBtn")}</span>
              </button>
            )}
            {online && (
              <button
                type="button"
                disabled={loadingCatalog}
                onClick={() => void refreshCatalogAndSnapshots(true)}
                className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-line-strong bg-paper px-3.5 text-sm font-medium text-ink hover:border-ink disabled:opacity-50"
              >
                <RefreshCw className={`size-4 ${loadingCatalog ? "animate-spin" : ""}`} aria-hidden />
                <span>Sync Catalog</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                recordEvent("field_tool_catalog_opened", {
                  role: userRole,
                  plan_tier: planTier,
                  enabled_count: enabledTools.length,
                });
                setCatalogOpen(true);
              }}
              className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-ink bg-ink px-4 text-sm font-semibold text-paper hover:bg-ink-soft"
            >
              <Plus className="size-4" aria-hidden />
              <span>Add / Manage Tools</span>
            </button>
          </div>
        </div>

        {/* Outbox / conflict status strip */}
        {(queuedCount > 0 || openConflicts.length > 0 || !online) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {!online && (
                <span className="inline-flex items-center gap-1.5 font-medium text-oxblood">
                  <WifiOff className="size-3.5" aria-hidden />
                  Offline capture active (AES-256-GCM vault)
                </span>
              )}
              {queuedCount > 0 && (
                <span className="stat text-teal">
                  {queuedCount} action{queuedCount === 1 ? "" : "s"} queued in encrypted outbox
                </span>
              )}
              {openConflicts.length > 0 && (
                <span className="inline-flex items-center gap-1.5 font-medium text-oxblood">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  {openConflicts.length} version conflict{openConflicts.length === 1 ? "" : "s"} need review
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {queuedCount > 0 && online && (
                <button
                  type="button"
                  disabled={syncingOutbox}
                  onClick={() => void flushOutbox()}
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap border border-teal bg-elevated px-3 text-xs font-semibold text-teal"
                >
                  <CloudUpload className="size-4" aria-hidden />
                  <span>{syncingOutbox ? "Flushing..." : "Flush Queue Now"}</span>
                </button>
              )}
              {openConflicts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveConflict(openConflicts[0])}
                  className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap border border-oxblood bg-oxblood px-3 text-xs font-semibold text-paper"
                >
                  Review Conflict
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Undo banner for hiding a tool */}
      {lastUndo && (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-ink bg-elevated px-4 py-2.5 text-sm"
        >
          <span>
            Hidden <strong>{lastUndo.toolName}</strong> from Field Home.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void undoLastDisable()}
              className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-xs font-semibold text-paper"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={dismissUndo}
              aria-label="Dismiss notice"
              className="inline-flex size-10 items-center justify-center border border-line-strong text-sage"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {/* Modular Enabled Tools Grid */}
      {!hydrated ? (
        <section className="mt-5 grid gap-4 md:grid-cols-2">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-52 border border-line bg-elevated/50 p-4">
              <div className="h-3 w-28 bg-paper-deep" />
              <div className="mt-3 h-7 w-44 bg-paper-deep" />
              <div className="mt-6 h-12 w-full bg-paper-deep" />
            </div>
          ))}
        </section>
      ) : enabledTools.length === 0 ? (
        <section className="mt-5 border border-line-strong bg-paper p-8 text-center">
          <Layers className="mx-auto size-8 text-sage" aria-hidden />
          <h2 className="wordmark mt-3 text-2xl">No Field Tools Enabled</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
            Add tools from the Auctum Platform catalog—such as Field Scouting, Input Inventory, or Labor Tasks—to
            customize your offline field workspace.
          </p>
          <button
            type="button"
            onClick={() => {
              recordEvent("field_tool_catalog_opened", {
                role: userRole,
                plan_tier: planTier,
                enabled_count: 0,
              });
              setCatalogOpen(true);
            }}
            className="mt-5 inline-flex min-h-12 items-center gap-2 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper"
          >
            <Plus className="size-4" aria-hidden />
            <span>Browse Field Tools</span>
          </button>
        </section>
      ) : (
        <section className="mt-5 grid gap-4 md:grid-cols-2" aria-label="Enabled farmer business tools">
          {enabledTools.map((tool, index) => {
            const toolQueued = outbox.filter(
              (a) => a.toolId === tool.toolId && a.status === "queued",
            ).length;
            const toolConflicts = openConflicts.filter((c) => c.toolId === tool.toolId);
            return (
              <ToolCard
                key={tool.toolId}
                tool={tool}
                enablement={enablements[tool.toolId]}
                snapshot={snapshots[tool.toolId]}
                queuedCount={toolQueued}
                openConflictCount={toolConflicts.length}
                online={online}
                enforceComplianceLock={enforceComplianceLock}
                canMoveUp={index > 0}
                canMoveDown={index < enabledTools.length - 1}
                onPrimaryAction={handlePrimaryAction}
                onOpenNativeShortcut={(m) => onNavigateMode(m)}
                onMoveOrder={(id, dir) => void moveToolOrder(id, dir)}
                onRefresh={(id) => void refreshSingleTool(id)}
                onHideTool={(id) => void toggleTool(id, false, "card_menu")}
                onResolveConflict={() => {
                  if (toolConflicts[0]) setActiveConflict(toolConflicts[0]);
                }}
                onStaleViewed={handleStaleViewed}
              />
            );
          })}
        </section>
      )}

      {/* Catalog Modal */}
      <ToolCatalogSheet
        open={catalogOpen}
        catalog={catalog}
        enablements={enablements}
        userRole={userRole}
        planTier={planTier}
        enforceComplianceLock={enforceComplianceLock}
        onClose={() => setCatalogOpen(false)}
        onToggleTool={(id, next) => toggleTool(id, next, "catalog")}
        onPersonaChange={(patch) => setPersonaContext(patch)}
        onUpgradeTap={(tool) =>
          recordEvent("field_tool_upgrade_tapped", {
            tool_id: tool.toolId,
            required_tier: tool.requiredTier,
            current_tier: planTier,
          })
        }
      />

      {/* Offline Action Entry Sheet */}
      <ToolActionSheet
        tool={activeActionTool}
        snapshot={activeActionTool ? snapshots[activeActionTool.toolId] : undefined}
        farmId={farmId}
        online={online}
        onClose={() => setActiveActionTool(null)}
        onSubmit={async (input) => {
          await submitToolAction(input);
        }}
      />

      {/* Hybrid Portal Preview Sheet */}
      <HybridWebviewModal
        tool={activeWebviewTool}
        online={online}
        farmId={farmId}
        userRole={userRole}
        onClose={() => setActiveWebviewTool(null)}
        onFallbackAction={(t) => {
          setActiveWebviewTool(null);
          setActiveActionTool(t);
        }}
      />

      {/* Conflict Resolution Modal */}
      <ConflictResolutionModal
        conflict={activeConflict}
        onClose={() => setActiveConflict(null)}
        onResolve={async (id, res) => {
          await resolveConflict(id, res);
          setActiveConflict(null);
        }}
      />
    </main>
  );
}
