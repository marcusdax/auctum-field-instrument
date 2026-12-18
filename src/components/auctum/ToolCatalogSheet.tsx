import { useEffect, useState } from "react";
import { Check, Plus, Search, ShieldCheck, X } from "lucide-react";
import type {
  PlanTier,
  ToolCategory,
  ToolDefinition,
  ToolEnablement,
  ToolId,
  UserRole,
} from "@/auctum/fieldTools";
import { PermissionGate } from "@/components/auctum/PermissionGate";

export interface ToolCatalogSheetProps {
  open: boolean;
  catalog: ToolDefinition[];
  enablements: Record<ToolId, ToolEnablement>;
  userRole: UserRole;
  planTier: PlanTier;
  enforceComplianceLock: boolean;
  onClose: () => void;
  onToggleTool: (toolId: ToolId, nextEnabled: boolean) => Promise<{ ok: boolean; reason?: string }>;
  onPersonaChange: (patch: Partial<{ userRole: UserRole; planTier: PlanTier; enforceComplianceLock: boolean }>) => Promise<void>;
  onUpgradeTap: (tool: ToolDefinition) => void;
}

const CATEGORY_LABELS: Record<ToolCategory, string> = {
  field_ops: "Field Operations",
  stock_gear: "Stock & Equipment",
  compliance: "Compliance & Traceability",
  business: "Market & Back-Office Portals",
};

const CATEGORIES: ToolCategory[] = ["field_ops", "stock_gear", "compliance", "business"];

export function ToolCatalogSheet({
  open,
  catalog,
  enablements,
  userRole,
  planTier,
  enforceComplianceLock,
  onClose,
  onToggleTool,
  onPersonaChange,
  onUpgradeTap,
}: ToolCatalogSheetProps) {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<ToolCategory | "all">("all");
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const q = search.trim().toLowerCase();
  const filtered = catalog.filter((t) => {
    if (activeCategory !== "all" && t.category !== activeCategory) return false;
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.shortDesc.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  const enabledCount = catalog.filter((t) => enablements[t.toolId]?.enabled).length;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tool-catalog-heading"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col border border-ink bg-paper text-ink shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6">
          <div>
            <p className="eyebrow">Auctum Platform Catalog · {enabledCount} Active</p>
            <h2 id="tool-catalog-heading" className="wordmark mt-0.5 text-2xl">
              Add or Manage Field Tools
            </h2>
            <p className="mt-1 text-sm text-sage">
              Enable only the modules needed for today&apos;s harvest walk. Preferences sync encrypted offline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tool catalog"
            className="inline-flex size-12 shrink-0 items-center justify-center border border-line-strong bg-paper text-ink hover:border-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        {/* Governance / persona verification controls */}
        <section className="border-b border-line bg-elevated/70 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs">
                <span className="eyebrow">Role</span>
                <select
                  value={userRole}
                  onChange={(e) => void onPersonaChange({ userRole: e.target.value as UserRole })}
                  className="min-h-10 border border-line-strong bg-paper px-2 text-xs font-medium text-ink"
                >
                  <option value="worker">Field Worker</option>
                  <option value="collector">Collector</option>
                  <option value="agronomist">Agronomist</option>
                  <option value="owner">Farm / Co-op Owner</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 text-xs">
                <span className="eyebrow">Plan</span>
                <select
                  value={planTier}
                  onChange={(e) => void onPersonaChange({ planTier: e.target.value as PlanTier })}
                  className="min-h-10 border border-line-strong bg-paper px-2 text-xs font-medium text-ink"
                >
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </label>
            </div>

            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-ink">
              <input
                type="checkbox"
                checked={enforceComplianceLock}
                onChange={(e) => void onPersonaChange({ enforceComplianceLock: e.target.checked })}
                className="size-4 accent-ink"
              />
              <ShieldCheck className="size-4 text-verified" aria-hidden />
              <span>Admin Compliance Lock</span>
            </label>
          </div>
        </section>

        {/* Search and category filter */}
        <div className="space-y-2.5 border-b border-line px-4 py-3 sm:px-6">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-sage" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tools (scouting, irrigation, NPK, invoices...)"
              className="min-h-11 w-full border border-line-strong bg-paper pl-9 pr-3 text-sm text-ink placeholder:text-sage"
            />
          </label>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setActiveCategory("all")}
              className={`min-h-10 shrink-0 whitespace-nowrap border px-3 text-xs font-medium ${
                activeCategory === "all" ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
              }`}
            >
              All Tools ({catalog.length})
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`min-h-10 shrink-0 whitespace-nowrap border px-3 text-xs font-medium ${
                  activeCategory === cat ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div className="border-b border-review bg-paper-warm px-4 py-2 text-xs font-medium text-review sm:px-6">
            {feedback}
          </div>
        )}

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {filtered.length === 0 ? (
            <div className="border border-line bg-elevated/40 p-6 text-center">
              <p className="text-sm font-medium text-ink">No matching platform tools</p>
              <p className="mt-1 text-xs text-sage">Clear the search text or switch categories to view all modules.</p>
            </div>
          ) : (
            filtered.map((tool) => {
              const en = enablements[tool.toolId];
              const isEnabled = Boolean(en?.enabled);
              const locked = Boolean(en?.adminLocked && enforceComplianceLock);
              return (
                <div key={tool.toolId} className="border border-line-strong bg-paper p-3.5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="text-base font-semibold text-ink">{tool.name}</h3>
                        <span className="stat text-xs uppercase text-sage">
                          · {tool.executionMode === "offline_native_card" ? "Offline Card" : "Online Portal"}
                        </span>
                        <span className="stat text-xs uppercase text-sage">· {tool.requiredTier}</span>
                      </div>
                      <p className="mt-1 text-sm text-ink-soft">{tool.shortDesc}</p>
                    </div>

                    <div className="shrink-0 sm:w-44">
                      <PermissionGate
                        tool={tool}
                        enablement={en}
                        userRole={userRole}
                        planTier={planTier}
                        enforceComplianceLock={enforceComplianceLock}
                        onUpgradeTap={(t) => {
                          onUpgradeTap(t);
                          setFeedback(`Upgrade inquiry logged for ${t.name} (${t.requiredTier} plan).`);
                        }}
                      >
                        <button
                          type="button"
                          disabled={locked && isEnabled}
                          onClick={async () => {
                            const res = await onToggleTool(tool.toolId, !isEnabled);
                            if (!res.ok && res.reason) {
                              setFeedback(res.reason);
                            } else {
                              setFeedback(null);
                            }
                          }}
                          className={`inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap border px-4 text-sm font-semibold ${
                            isEnabled
                              ? locked
                                ? "border-verified bg-elevated text-verified"
                                : "border-ink bg-paper text-ink hover:bg-elevated"
                              : "border-ink bg-ink text-paper hover:bg-ink-soft"
                          }`}
                        >
                          {isEnabled ? (
                            <>
                              <Check className="size-4" aria-hidden />
                              <span>{locked ? "Required" : "Added (Hide)"}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="size-4" aria-hidden />
                              <span>Add to Home</span>
                            </>
                          )}
                        </button>
                      </PermissionGate>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 sm:px-6">
          <span className="stat text-xs text-sage">
            {enabledCount} tool{enabledCount === 1 ? "" : "s"} active on Field Home
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 whitespace-nowrap border border-ink bg-ink px-5 text-sm font-semibold text-paper"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
