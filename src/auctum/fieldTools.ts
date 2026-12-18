/**
 * Modular Farmer Business Tools Integration Engine for AUCTUM Field.
 *
 * Implements the API-first + Hybrid Architecture:
 * - 10 domain-bounded Auctum Platform tools with RBAC, plan-tier gating, feature flags,
 *   staleness TTLs, and executionMode ("offline_native_card" | "hybrid_webview").
 * - Encrypted local storage via deviceVault() for enablement preferences, cached KPI
 *   snapshots, offline action outbox (SHA-256 idempotency keys), and open conflicts.
 * - Optimistic UI with 8s undo for hiding tools, idempotent batch sync replay with
 *   backoff, and product funnel instrumentation hooks.
 */
import { create } from "zustand";
import { canon, digestHex } from "../field/chain";
import { deviceVault } from "./deviceVault";
import {
  syncToolActionToFirestore,
  syncToolEnablementToFirestore,
} from "./firebase";
import { useSyncStatus } from "./syncStatus";

export type ToolId =
  | "field_scouting"
  | "labor_tasks"
  | "compliance_traceability"
  | "weather_irrigation"
  | "input_inventory"
  | "equipment_maintenance"
  | "crop_planning"
  | "market_prices"
  | "finance_invoicing"
  | "contracts";

export type ToolCategory = "field_ops" | "stock_gear" | "compliance" | "business";
export type ToolExecutionMode = "offline_native_card" | "hybrid_webview";
export type UserRole = "worker" | "collector" | "agronomist" | "owner";
export type PlanTier = "starter" | "growth" | "enterprise";
export type ConflictPolicy = "server_authoritative" | "append_or_lww";
export type CardSyncStatus = "synced" | "queued" | "stale" | "offline_only" | "conflict";

export type ToolActionFieldKind = "stepper" | "select" | "text" | "toggle";

export interface ToolActionFieldSpec {
  key: string;
  label: string;
  kind: ToolActionFieldKind;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue: string | number | boolean;
  options?: { value: string; label: string }[];
  required?: boolean;
}

export interface ToolDefinition {
  toolId: ToolId;
  name: string;
  shortDesc: string;
  category: ToolCategory;
  executionMode: ToolExecutionMode;
  conflictPolicy: ConflictPolicy;
  requiredTier: PlanTier;
  allowedRoles: UserRole[];
  requiredScopes: string[];
  stalenessTtlSec: number;
  defaultEnabled: boolean;
  nativeShortcutMode?: "plot" | "intake" | "audit" | "pay" | "container" | "vault" | "atlas" | "memos";
  webviewPath?: string;
  primaryActionLabel: string;
  actionTitle: string;
  supportsGps: boolean;
  supportsPhoto: boolean;
  supportsVoice: boolean;
  actionFields: ToolActionFieldSpec[];
  featureFlagKey: string;
  killSwitchEnabled: boolean;
}

export interface ToolEnablement {
  toolId: ToolId;
  enabled: boolean;
  sortOrder: number;
  pinned: boolean;
  adminLocked: boolean;
  version: number;
  updatedAt: string;
}

export interface ToolSnapshot {
  toolId: ToolId;
  farmId: string;
  primaryKpi: string;
  secondaryDetail: string;
  alertCount: number;
  /** True while the figures are placeholders, not data from this farm. */
  isSample?: boolean;
  serverVersion: number;
  syncedAt: string;
  recentEntries: Array<{
    id: string;
    summary: string;
    at: string;
    source: "server" | "local_queued" | "resolved";
  }>;
}

export interface ToolAction {
  actionId: string;
  idempotencyKey: string;
  toolId: ToolId;
  farmId: string;
  fieldId: string | null;
  actorId: string;
  capturedAt: string;
  expectedServerVersion: number;
  simulateConflict?: boolean;
  payload: Record<string, string | number | boolean>;
  gpsFix: { lat: number; lon: number; accuracyM: number } | null;
  recordHash: string;
  status: "queued" | "synced" | "conflict";
  retryCount: number;
  lastError?: string | null;
}

export interface ConflictRecord {
  conflictId: string;
  actionId: string;
  toolId: ToolId;
  toolName: string;
  capturedAt: string;
  clientSummary: string;
  serverSummary: string;
  serverVersion: number;
  status: "open" | "accepted_server" | "submitted_adjustment";
}

export interface TelemetryEventRecord {
  id: string;
  event:
    | "field_tool_catalog_opened"
    | "field_tool_enabled"
    | "field_tool_disabled"
    | "field_tool_action_completed"
    | "field_sync_failed"
    | "field_tool_stale_data_viewed"
    | "field_tool_upgrade_tapped";
  at: string;
  properties: Record<string, string | number | boolean>;
}

const VAULT_ENABLEMENTS_SLOT = "auctum:tool-enablements:v1";
const VAULT_SNAPSHOTS_SLOT = "auctum:tool-snapshots:v1";
const VAULT_OUTBOX_SLOT = "auctum:tool-outbox:v1";
const VAULT_CONFLICTS_SLOT = "auctum:tool-conflicts:v1";
const PREFS_LOCAL_META_KEY = "auctum-field-tools-meta-v1";

const TIER_RANK: Record<PlanTier, number> = {
  starter: 1,
  growth: 2,
  enterprise: 3,
};

export const TOOL_CATALOG_DEFAULTS: ToolDefinition[] = [
  {
    toolId: "field_scouting",
    name: "Field Scouting",
    shortDesc: "Log coffee rust, berry borer checks, shade health, and GPS observations offline.",
    category: "field_ops",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["field:scouting.write"],
    stalenessTtlSec: 14_400,
    defaultEnabled: true,
    primaryActionLabel: "Log Scouting Note",
    actionTitle: "New Field Scouting Observation",
    supportsGps: true,
    supportsPhoto: true,
    supportsVoice: true,
    featureFlagKey: "tool.field_scouting",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "findingType",
        label: "Observation focus",
        kind: "select",
        defaultValue: "leaf_rust",
        options: [
          { value: "leaf_rust", label: "Coffee leaf rust (Hemileia)" },
          { value: "berry_borer", label: "Coffee berry borer (CBB)" },
          { value: "shade_stress", label: "Shade canopy / drought stress" },
          { value: "clean_canopy", label: "Clean stand — no issues" },
        ],
      },
      {
        key: "severity",
        label: "Severity level",
        kind: "select",
        defaultValue: "low",
        options: [
          { value: "low", label: "Low (Monitor)" },
          { value: "medium", label: "Medium (Spot treat)" },
          { value: "high", label: "High (Block alert)" },
        ],
      },
      { key: "affectedTrees", label: "Trees sampled", kind: "stepper", unit: "trees", min: 1, max: 200, step: 5, defaultValue: 15 },
      { key: "note", label: "Field note (optional)", kind: "text", defaultValue: "" },
    ],
  },
  {
    toolId: "labor_tasks",
    name: "Labor & Tasks",
    shortDesc: "Assign pruning, weeding, and picking block tasks with 1-tap crew completion.",
    category: "field_ops",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["field:tasks.write"],
    stalenessTtlSec: 7_200,
    defaultEnabled: true,
    primaryActionLabel: "Complete Field Task",
    actionTitle: "Record Crew Task Progress",
    supportsGps: true,
    supportsPhoto: false,
    supportsVoice: true,
    featureFlagKey: "tool.labor_tasks",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "taskKind",
        label: "Task completed",
        kind: "select",
        defaultValue: "selective_pick",
        options: [
          { value: "selective_pick", label: "Selective ripe cherry picking" },
          { value: "pruning", label: "Post-harvest sucker pruning" },
          { value: "mulch_ring", label: "Coffee husk ring mulching" },
          { value: "weeding", label: "Manual inter-row weeding" },
        ],
      },
      { key: "crewCount", label: "Workers on block", kind: "stepper", unit: "people", min: 1, max: 40, step: 1, defaultValue: 4 },
      { key: "hoursWorked", label: "Hours logged", kind: "stepper", unit: "hrs", min: 1, max: 14, step: 1, defaultValue: 6 },
      { key: "completed", label: "Mark block task done", kind: "toggle", defaultValue: true },
    ],
  },
  {
    toolId: "compliance_traceability",
    name: "EUDR & Compliance",
    shortDesc: "Track sealed origin plots, consent custody, and EU 2023/1115 risk holds.",
    category: "compliance",
    executionMode: "offline_native_card",
    conflictPolicy: "server_authoritative",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["compliance:seal"],
    stalenessTtlSec: 43_200,
    defaultEnabled: true,
    nativeShortcutMode: "plot",
    primaryActionLabel: "Verify / Attest Check",
    actionTitle: "Record Compliance Verification",
    supportsGps: true,
    supportsPhoto: true,
    supportsVoice: false,
    featureFlagKey: "tool.compliance_traceability",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "checkKind",
        label: "Compliance checkpoint",
        kind: "select",
        defaultValue: "buffer_marker",
        options: [
          { value: "buffer_marker", label: "Forest buffer stake verified intact" },
          { value: "consent_reconfirmed", label: "Farmer boundary consent reconfirmed" },
          { value: "chemical_lockup", label: "Zero banned agrochemicals on site" },
        ],
      },
      { key: "compliant", label: "Checkpoint passed", kind: "toggle", defaultValue: true },
      { key: "note", label: "Auditor remark", kind: "text", defaultValue: "" },
    ],
  },
  {
    toolId: "weather_irrigation",
    name: "Weather & Irrigation",
    shortDesc: "Microclimate rainfall logs, soil moisture window, and pump cycle tracking.",
    category: "field_ops",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["field:weather.write"],
    stalenessTtlSec: 3_600,
    defaultEnabled: false,
    primaryActionLabel: "Log Rain / Irrigation",
    actionTitle: "Log Rainfall or Irrigation Run",
    supportsGps: true,
    supportsPhoto: false,
    supportsVoice: false,
    featureFlagKey: "tool.weather_irrigation",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "eventType",
        label: "Water event",
        kind: "select",
        defaultValue: "drip_irrigation",
        options: [
          { value: "drip_irrigation", label: "Drip / micro-sprinkler run" },
          { value: "rain_gauge", label: "Manual rain gauge reading" },
          { value: "flowering_trigger", label: "Blossom irrigation trigger" },
        ],
      },
      { key: "millimeters", label: "Depth / rain gauge", kind: "stepper", unit: "mm", min: 0, max: 150, step: 5, defaultValue: 25 },
      { key: "pumpMinutes", label: "Pump runtime", kind: "stepper", unit: "min", min: 0, max: 360, step: 15, defaultValue: 60 },
    ],
  },
  {
    toolId: "input_inventory",
    name: "Input Inventory",
    shortDesc: "Record NPK, compost, and biological input drawdowns synced against store balance.",
    category: "stock_gear",
    executionMode: "offline_native_card",
    conflictPolicy: "server_authoritative",
    requiredTier: "growth",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["field:inventory.write"],
    stalenessTtlSec: 14_400,
    defaultEnabled: false,
    primaryActionLabel: "Log Input Drawdown",
    actionTitle: "Record Input Application / Drawdown",
    supportsGps: true,
    supportsPhoto: true,
    supportsVoice: false,
    featureFlagKey: "tool.input_inventory",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "sku",
        label: "Input item",
        kind: "select",
        defaultValue: "npk_16_8_16",
        options: [
          { value: "npk_16_8_16", label: "NPK 16-8-16 Coffee Blend" },
          { value: "organic_husk_compost", label: "Composted Coffee Husk" },
          { value: "trichoderma_bio", label: "Trichoderma Bio-Fungicide" },
        ],
      },
      { key: "bagsUsed", label: "Bags applied (25 kg)", kind: "stepper", unit: "bags", min: 1, max: 120, step: 1, defaultValue: 4 },
      { key: "targetBlock", label: "Block code", kind: "text", defaultValue: "BLK-EAST-01" },
    ],
  },
  {
    toolId: "equipment_maintenance",
    name: "Equipment Log",
    shortDesc: "Track sprayer calibration, wet-mill pulper hours, and tractor pre-start checks.",
    category: "stock_gear",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "owner"],
    requiredScopes: ["field:equipment.write"],
    stalenessTtlSec: 86_400,
    defaultEnabled: false,
    primaryActionLabel: "Log Pre-Start Check",
    actionTitle: "Equipment Hour Meter & Safety Check",
    supportsGps: false,
    supportsPhoto: true,
    supportsVoice: true,
    featureFlagKey: "tool.equipment_maintenance",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "machine",
        label: "Machine / asset",
        kind: "select",
        defaultValue: "pulper_01",
        options: [
          { value: "pulper_01", label: "Eco-Pulper Line #1" },
          { value: "dryer_drum", label: "Biomass Parchment Dryer" },
          { value: "tractor_4wd", label: "Kubota L4018 Tractor" },
        ],
      },
      { key: "meterHours", label: "Meter reading", kind: "stepper", unit: "hrs", min: 1, max: 5000, step: 10, defaultValue: 420 },
      { key: "nozzleCalibrated", label: "Safety & calibration OK", kind: "toggle", defaultValue: true },
    ],
  },
  {
    toolId: "crop_planning",
    name: "Crop Planning",
    shortDesc: "Monitor harvest yield estimates, intercrop density, and seasonal phenology gates.",
    category: "field_ops",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "growth",
    allowedRoles: ["collector", "agronomist", "owner"],
    requiredScopes: ["field:crop_plan.write"],
    stalenessTtlSec: 604_800,
    defaultEnabled: false,
    primaryActionLabel: "Update Yield Estimate",
    actionTitle: "Update Block Phenology & Yield Forecast",
    supportsGps: true,
    supportsPhoto: false,
    supportsVoice: false,
    featureFlagKey: "tool.crop_planning",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "stage",
        label: "Crop stage",
        kind: "select",
        defaultValue: "cherry_fill",
        options: [
          { value: "pinhead", label: "Pinhead fruit set" },
          { value: "cherry_fill", label: "Cherry expansion / fill" },
          { value: "ripening", label: "85%+ red cherry ripening" },
        ],
      },
      { key: "estKgPerHa", label: "Projected green yield", kind: "stepper", unit: "kg/ha", min: 400, max: 6000, step: 100, defaultValue: 2800 },
    ],
  },
  {
    toolId: "market_prices",
    name: "Market Prices",
    shortDesc: "Cached farm-gate Robusta/Arabica cherry benchmarks & co-op floor differentials.",
    category: "business",
    executionMode: "offline_native_card",
    conflictPolicy: "append_or_lww",
    requiredTier: "starter",
    allowedRoles: ["worker", "collector", "agronomist", "owner"],
    requiredScopes: ["market:read"],
    stalenessTtlSec: 14_400,
    defaultEnabled: false,
    nativeShortcutMode: "pay",
    primaryActionLabel: "Log Gate Quote",
    actionTitle: "Record Local Buying Station Price",
    supportsGps: true,
    supportsPhoto: false,
    supportsVoice: false,
    featureFlagKey: "tool.market_prices",
    killSwitchEnabled: true,
    actionFields: [
      {
        key: "grade",
        label: "Coffee grade",
        kind: "select",
        defaultValue: "robusta_faq",
        options: [
          { value: "robusta_faq", label: "Robusta R1 / FAQ Parchment" },
          { value: "robusta_fine", label: "Fine Robusta Washed (80+)" },
          { value: "arabica_catimor", label: "Lam Dong Washed Arabica" },
        ],
      },
      { key: "vndPerKg", label: "Quoted price", kind: "stepper", unit: "k VND/kg", min: 20, max: 250, step: 2, defaultValue: 118 },
    ],
  },
  {
    toolId: "finance_invoicing",
    name: "Finance & Invoices",
    shortDesc: "Approve farmer harvest settlement batches and inspect co-op tax invoices.",
    category: "business",
    executionMode: "hybrid_webview",
    conflictPolicy: "server_authoritative",
    requiredTier: "growth",
    allowedRoles: ["collector", "owner"],
    requiredScopes: ["finance:read", "finance:approve"],
    stalenessTtlSec: 14_400,
    defaultEnabled: false,
    nativeShortcutMode: "pay",
    webviewPath: "/platform/finance/settlements?theme=sunlight&shell=field_app",
    primaryActionLabel: "Open Settlement Console",
    actionTitle: "Quick Payment Voucher Check",
    supportsGps: false,
    supportsPhoto: true,
    supportsVoice: false,
    featureFlagKey: "tool.finance_invoicing",
    killSwitchEnabled: true,
    actionFields: [
      { key: "lotRef", label: "Lot reference", kind: "text", defaultValue: "LOT-261212-01" },
      { key: "approved", label: "Confirm grower receipt signed", kind: "toggle", defaultValue: true },
    ],
  },
  {
    toolId: "contracts",
    name: "Buyer Contracts",
    shortDesc: "Inspect export forward contracts, EUDR lot allocations, and delivery windows.",
    category: "business",
    executionMode: "hybrid_webview",
    conflictPolicy: "server_authoritative",
    requiredTier: "enterprise",
    allowedRoles: ["owner"],
    requiredScopes: ["contracts:read"],
    stalenessTtlSec: 86_400,
    defaultEnabled: false,
    nativeShortcutMode: "container",
    webviewPath: "/platform/contracts/active?theme=sunlight&shell=field_app",
    primaryActionLabel: "Open Contracts Portal",
    actionTitle: "Contract Lot Allocation",
    supportsGps: false,
    supportsPhoto: false,
    supportsVoice: false,
    featureFlagKey: "tool.contracts",
    killSwitchEnabled: true,
    actionFields: [],
  },
];

export function canRoleAccessTool(tool: ToolDefinition, role: UserRole): boolean {
  return tool.allowedRoles.includes(role);
}

export function isTierSufficient(planTier: PlanTier, requiredTier: PlanTier): boolean {
  return TIER_RANK[planTier] >= TIER_RANK[requiredTier];
}

export function isSnapshotStale(snapshot: ToolSnapshot | null | undefined, stalenessTtlSec: number, nowMs = Date.now()): boolean {
  if (!snapshot?.syncedAt) return false;
  const t = Date.parse(snapshot.syncedAt);
  if (!Number.isFinite(t)) return false;
  return (nowMs - t) / 1000 > stalenessTtlSec;
}

export function buildDefaultEnablements(catalog: ToolDefinition[] = TOOL_CATALOG_DEFAULTS): Record<ToolId, ToolEnablement> {
  const now = new Date().toISOString();
  const out = {} as Record<ToolId, ToolEnablement>;
  catalog.forEach((t, index) => {
    out[t.toolId] = {
      toolId: t.toolId,
      enabled: t.defaultEnabled,
      sortOrder: index,
      pinned: t.toolId === "compliance_traceability",
      adminLocked: t.toolId === "compliance_traceability",
      version: 1,
      updatedAt: now,
    };
  });
  return out;
}

export function buildBaselineSnapshot(toolId: ToolId, farmId: string, nowIso = new Date().toISOString()): ToolSnapshot {
  switch (toolId) {
    case "field_scouting":
      return {
        toolId,
        farmId,
        primaryKpi: "3 open alerts",
        secondaryDetail: "East ridge leaf rust check · Plot DL-0142",
        isSample: true,
        alertCount: 3,
        serverVersion: 4,
        syncedAt: nowIso,
        recentEntries: [
          { id: "sc-1", summary: "Hemileia spot check (Low · 15 trees)", at: nowIso, source: "server" },
        ],
      };
    case "labor_tasks":
      return {
        toolId,
        farmId,
        primaryKpi: "6 / 8 blocks done",
        secondaryDetail: "Selective cherry pick · 4 workers on ridge",
        isSample: true,
        alertCount: 2,
        serverVersion: 3,
        syncedAt: nowIso,
        recentEntries: [
          { id: "lb-1", summary: "Block B selective pick (6 hrs · 4 workers)", at: nowIso, source: "server" },
        ],
      };
    case "compliance_traceability":
      return {
        toolId,
        farmId,
        primaryKpi: "Not checked",
        secondaryDetail: "Sample data · run a plot walk to check EUDR status",
        isSample: true,
        alertCount: 0,
        serverVersion: 5,
        syncedAt: nowIso,
        recentEntries: [
          { id: "cp-1", summary: "Sample entry · forest buffer stake check", at: nowIso, source: "server" },
        ],
      };
    case "weather_irrigation":
      return {
        toolId,
        farmId,
        primaryKpi: "24°C · 18 mm rain",
        secondaryDetail: "Optimal morning drip window · Humidity 74%",
        isSample: true,
        alertCount: 0,
        serverVersion: 2,
        syncedAt: nowIso,
        recentEntries: [],
      };
    case "input_inventory":
      return {
        toolId,
        farmId,
        primaryKpi: "42 bags NPK left",
        secondaryDetail: "Storehouse B · Trichoderma stock nominal",
        isSample: true,
        alertCount: 1,
        serverVersion: 7,
        syncedAt: nowIso,
        recentEntries: [
          { id: "in-1", summary: "Issued 6 bags NPK 16-8-16 to BLK-WEST-02", at: nowIso, source: "server" },
        ],
      };
    case "equipment_maintenance":
      return {
        toolId,
        farmId,
        primaryKpi: "Pulper 420 hrs OK",
        secondaryDetail: "Next tractor oil check in 30 engine hrs",
        isSample: true,
        alertCount: 0,
        serverVersion: 2,
        syncedAt: nowIso,
        recentEntries: [],
      };
    case "crop_planning":
      return {
        toolId,
        farmId,
        primaryKpi: "2.8 t/ha projected",
        secondaryDetail: "Cherry ripening 82% · Peak harvest in 9 days",
        isSample: true,
        alertCount: 0,
        serverVersion: 2,
        syncedAt: nowIso,
        recentEntries: [],
      };
    case "market_prices":
      return {
        toolId,
        farmId,
        primaryKpi: "118k VND / kg",
        secondaryDetail: "Dak Lak R1 Robusta FAQ (+4k vs last week)",
        isSample: true,
        alertCount: 0,
        serverVersion: 6,
        syncedAt: nowIso,
        recentEntries: [],
      };
    case "finance_invoicing":
      return {
        toolId,
        farmId,
        primaryKpi: "2 batches pending",
        secondaryDetail: "412M VND settlement ready for review",
        isSample: true,
        alertCount: 2,
        serverVersion: 4,
        syncedAt: nowIso,
        recentEntries: [],
      };
    case "contracts":
      return {
        toolId,
        farmId,
        primaryKpi: "18.0 / 24.0 MT filled",
        secondaryDetail: "Sample data · EUDR status not checked",
        isSample: true,
        alertCount: 0,
        serverVersion: 3,
        syncedAt: nowIso,
        recentEntries: [],
      };
  }
}

function summarizePayload(tool: ToolDefinition, payload: Record<string, string | number | boolean>): string {
  const parts = Object.entries(payload)
    .filter(([, v]) => v !== "" && v !== undefined)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${String(v)}`);
  return parts.length > 0 ? `${tool.name}: ${parts.join(", ")}` : `${tool.name} logged`;
}

type FieldToolsState = {
  hydrated: boolean;
  loadingCatalog: boolean;
  farmId: string;
  tenantId: string;
  userRole: UserRole;
  planTier: PlanTier;
  enforceComplianceLock: boolean;
  sunlightMode: boolean;
  catalog: ToolDefinition[];
  enablements: Record<ToolId, ToolEnablement>;
  snapshots: Partial<Record<ToolId, ToolSnapshot>>;
  outbox: ToolAction[];
  conflicts: ConflictRecord[];
  telemetryLog: TelemetryEventRecord[];
  syncingOutbox: boolean;
  lastUndo: { toolId: ToolId; toolName: string; previousOrder: number; expiresAt: number } | null;
  error: string | null;

  hydrate: () => Promise<void>;
  setPersonaContext: (patch: Partial<{ userRole: UserRole; planTier: PlanTier; enforceComplianceLock: boolean; farmId: string }>) => Promise<void>;
  toggleSunlightMode: () => void;
  toggleTool: (toolId: ToolId, nextEnabled: boolean, source?: "catalog" | "card_menu" | "undo") => Promise<{ ok: boolean; reason?: string }>;
  undoLastDisable: () => Promise<void>;
  dismissUndo: () => void;
  moveToolOrder: (toolId: ToolId, direction: "up" | "down") => Promise<void>;
  refreshCatalogAndSnapshots: (force?: boolean) => Promise<void>;
  refreshSingleTool: (toolId: ToolId) => Promise<void>;
  submitToolAction: (input: {
    toolId: ToolId;
    fieldId: string | null;
    payload: Record<string, string | number | boolean>;
    gpsFix: { lat: number; lon: number; accuracyM: number } | null;
    simulateConflict?: boolean;
  }) => Promise<ToolAction>;
  flushOutbox: () => Promise<{ accepted: number; conflicts: number; duplicates: number }>;
  resolveConflict: (conflictId: string, resolution: "accept_server" | "submit_adjustment") => Promise<void>;
  recordEvent: (event: TelemetryEventRecord["event"], properties?: Record<string, string | number | boolean>) => void;
};

async function persistVault(slot: string, data: unknown): Promise<void> {
  try {
    await deviceVault().write(slot, data);
  } catch {
    // non-fatal if storage quota tight
  }
}

export const useFieldTools = create<FieldToolsState>((set, get) => ({
  hydrated: false,
  loadingCatalog: false,
  farmId: "FARM-DL-01",
  tenantId: "auctum-highlands-coop",
  userRole: "collector",
  planTier: "growth",
  enforceComplianceLock: true,
  sunlightMode:
    typeof window !== "undefined" ? document.documentElement.classList.contains("sunlight") : false,
  catalog: TOOL_CATALOG_DEFAULTS,
  enablements: buildDefaultEnablements(TOOL_CATALOG_DEFAULTS),
  snapshots: {},
  outbox: [],
  conflicts: [],
  telemetryLog: [],
  syncingOutbox: false,
  lastUndo: null,
  error: null,

  hydrate: async () => {
    if (get().hydrated) return;
    const v = deviceVault();
    const [enRes, snapRes, outRes, confRes] = await Promise.all([
      v.read<Record<ToolId, ToolEnablement>>(VAULT_ENABLEMENTS_SLOT),
      v.read<Partial<Record<ToolId, ToolSnapshot>>>(VAULT_SNAPSHOTS_SLOT),
      v.read<ToolAction[]>(VAULT_OUTBOX_SLOT),
      v.read<ConflictRecord[]>(VAULT_CONFLICTS_SLOT),
    ]);

    let meta: Partial<{ userRole: UserRole; planTier: PlanTier; enforceComplianceLock: boolean; sunlightMode: boolean; farmId: string }> = {};
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(PREFS_LOCAL_META_KEY);
        if (raw) meta = JSON.parse(raw);
      } catch {
        // ignore corrupt meta
      }
      if (meta.sunlightMode) {
        document.documentElement.classList.add("sunlight");
      }
    }

    const baseEnablements = buildDefaultEnablements(TOOL_CATALOG_DEFAULTS);
    const mergedEnablements =
      enRes.status === "ok" && enRes.value ? { ...baseEnablements, ...enRes.value } : baseEnablements;

    const farmId = meta.farmId || get().farmId;
    const initialSnapshots: Partial<Record<ToolId, ToolSnapshot>> =
      snapRes.status === "ok" && snapRes.value ? { ...snapRes.value } : {};

    // Ensure enabled tools immediately have offline-ready snapshots on cold boot
    for (const tool of TOOL_CATALOG_DEFAULTS) {
      if (mergedEnablements[tool.toolId]?.enabled && !initialSnapshots[tool.toolId]) {
        initialSnapshots[tool.toolId] = buildBaselineSnapshot(tool.toolId, farmId);
      }
    }

    set({
      hydrated: true,
      farmId,
      userRole: meta.userRole ?? "collector",
      planTier: meta.planTier ?? "growth",
      enforceComplianceLock: meta.enforceComplianceLock ?? true,
      sunlightMode: Boolean(meta.sunlightMode),
      enablements: mergedEnablements,
      snapshots: initialSnapshots,
      outbox: outRes.status === "ok" && Array.isArray(outRes.value) ? outRes.value : [],
      conflicts: confRes.status === "ok" && Array.isArray(confRes.value) ? confRes.value : [],
    });

    if (useSyncStatus.getState().online) {
      void get().refreshCatalogAndSnapshots(false);
    }
  },

  setPersonaContext: async (patch) => {
    const next = {
      userRole: patch.userRole ?? get().userRole,
      planTier: patch.planTier ?? get().planTier,
      enforceComplianceLock: patch.enforceComplianceLock ?? get().enforceComplianceLock,
      farmId: patch.farmId ?? get().farmId,
      sunlightMode: get().sunlightMode,
    };
    const nextEnablements = { ...get().enablements };
    if (nextEnablements.compliance_traceability) {
      nextEnablements.compliance_traceability = {
        ...nextEnablements.compliance_traceability,
        adminLocked: next.enforceComplianceLock,
        ...(next.enforceComplianceLock ? { enabled: true } : {}),
      };
    }
    set({ ...next, enablements: nextEnablements });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(PREFS_LOCAL_META_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    }
    await persistVault(VAULT_ENABLEMENTS_SLOT, nextEnablements);
  },

  toggleSunlightMode: () => {
    const next = !get().sunlightMode;
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("sunlight", next);
    }
    set({ sunlightMode: next });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          PREFS_LOCAL_META_KEY,
          JSON.stringify({
            userRole: get().userRole,
            planTier: get().planTier,
            enforceComplianceLock: get().enforceComplianceLock,
            farmId: get().farmId,
            sunlightMode: next,
          }),
        );
      } catch {
        // ignore quota errors
      }
    }
  },

  toggleTool: async (toolId, nextEnabled, source = "catalog") => {
    const state = get();
    const def = state.catalog.find((c) => c.toolId === toolId);
    const current = state.enablements[toolId];
    if (!def || !current) return { ok: false, reason: "Unknown tool." };

    if (!nextEnabled && current.adminLocked && state.enforceComplianceLock) {
      return { ok: false, reason: "Locked by farm compliance policy." };
    }
    if (nextEnabled && !isTierSufficient(state.planTier, def.requiredTier)) {
      get().recordEvent("field_tool_upgrade_tapped", {
        tool_id: toolId,
        current_tier: state.planTier,
        required_tier: def.requiredTier,
        role: state.userRole,
      });
      return { ok: false, reason: `Requires ${def.requiredTier} plan.` };
    }
    if (nextEnabled && !canRoleAccessTool(def, state.userRole)) {
      return { ok: false, reason: `Restricted for ${state.userRole} role.` };
    }

    const now = new Date().toISOString();
    const updatedItem: ToolEnablement = {
      ...current,
      enabled: nextEnabled,
      version: current.version + 1,
      updatedAt: now,
    };
    const nextEnablements = {
      ...state.enablements,
      [toolId]: updatedItem,
    };

    const nextSnapshots = { ...state.snapshots };
    if (nextEnabled && !nextSnapshots[toolId]) {
      nextSnapshots[toolId] = buildBaselineSnapshot(toolId, state.farmId, now);
    }

    set({
      enablements: nextEnablements,
      snapshots: nextSnapshots,
      lastUndo:
        !nextEnabled && source !== "undo"
          ? {
              toolId,
              toolName: def.name,
              previousOrder: current.sortOrder,
              expiresAt: Date.now() + 8500,
            }
          : null,
    });

    await persistVault(VAULT_ENABLEMENTS_SLOT, nextEnablements);
    await persistVault(VAULT_SNAPSHOTS_SLOT, nextSnapshots);

    const enabledCount = Object.values(nextEnablements).filter((x) => x.enabled).length;
    get().recordEvent(nextEnabled ? "field_tool_enabled" : "field_tool_disabled", {
      tool_id: toolId,
      role: state.userRole,
      plan_tier: state.planTier,
      execution_mode: def.executionMode,
      total_enabled: enabledCount,
    });

    // Background platform sync + optional Firestore sync if online
    const syncState = useSyncStatus.getState();
    if (syncState.online && typeof fetch === "function") {
      const idempotencyKey = await digestHex(canon({ farmId: state.farmId, updatedItem }));
      fetch("/api/v1/field/tools/enablements", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          farmId: state.farmId,
          updates: [
            {
              toolId,
              enabled: updatedItem.enabled,
              sortOrder: updatedItem.sortOrder,
              clientVersion: current.version,
            },
          ],
        }),
      }).catch(() => {});

      if (syncState.authUser?.emailVerified) {
        void syncToolEnablementToFirestore(syncState.authUser.uid, {
          toolId,
          enabled: updatedItem.enabled,
          sortOrder: updatedItem.sortOrder,
          version: updatedItem.version,
        }).catch(() => {});
      }
    }

    if (nextEnabled && syncState.online) {
      void get().refreshSingleTool(toolId);
    }

    return { ok: true };
  },

  undoLastDisable: async () => {
    const undo = get().lastUndo;
    if (!undo) return;
    set({ lastUndo: null });
    await get().toggleTool(undo.toolId, true, "undo");
  },

  dismissUndo: () => set({ lastUndo: null }),

  moveToolOrder: async (toolId, direction) => {
    const state = get();
    const enabledList = state.catalog
      .filter((t) => state.enablements[t.toolId]?.enabled)
      .sort((a, b) => (state.enablements[a.toolId]?.sortOrder ?? 99) - (state.enablements[b.toolId]?.sortOrder ?? 99));

    const idx = enabledList.findIndex((t) => t.toolId === toolId);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= enabledList.length) return;

    const copy = [...enabledList];
    const [moved] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, moved);

    const now = new Date().toISOString();
    const nextEnablements = { ...state.enablements };
    copy.forEach((t, order) => {
      const prev = nextEnablements[t.toolId];
      if (prev) {
        nextEnablements[t.toolId] = { ...prev, sortOrder: order, version: prev.version + 1, updatedAt: now };
      }
    });

    set({ enablements: nextEnablements });
    await persistVault(VAULT_ENABLEMENTS_SLOT, nextEnablements);
  },

  refreshCatalogAndSnapshots: async (force = false) => {
    const syncState = useSyncStatus.getState();
    if (!syncState.online && !force) return;
    set({ loadingCatalog: true, error: null });
    try {
      const params = new URLSearchParams({
        farmId: get().farmId,
        role: get().userRole,
        planTier: get().planTier,
      });
      const res = await fetch(`/api/v1/field/tools/catalog?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as { catalog?: ToolDefinition[] };
        if (Array.isArray(data.catalog) && data.catalog.length > 0) {
          set({ catalog: data.catalog });
        }
      }
      // Lazy-load snapshots ONLY for enabled tools
      const enabledIds = get().catalog
        .filter((t) => get().enablements[t.toolId]?.enabled)
        .map((t) => t.toolId);
      await Promise.all(enabledIds.map((id) => get().refreshSingleTool(id)));
    } catch {
      // keep offline cache intact without alarming banner
    } finally {
      set({ loadingCatalog: false });
    }
  },

  refreshSingleTool: async (toolId) => {
    const state = get();
    const syncState = useSyncStatus.getState();
    if (!syncState.online) return;
    try {
      const res = await fetch(
        `/api/v1/field/tools/${encodeURIComponent(toolId)}/snapshot?farmId=${encodeURIComponent(state.farmId)}`,
      );
      if (!res.ok) return;
      const snap = (await res.json()) as ToolSnapshot;
      const next = { ...get().snapshots, [toolId]: snap };
      set({ snapshots: next });
      await persistVault(VAULT_SNAPSHOTS_SLOT, next);
    } catch {
      // retain cached offline snapshot
    }
  },

  submitToolAction: async (input) => {
    const state = get();
    const tool = state.catalog.find((t) => t.toolId === input.toolId)!;
    const now = new Date().toISOString();
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    const actionId = `ACT-${now.slice(2, 10).replaceAll("-", "")}-${rand}`;
    const snap = state.snapshots[input.toolId] ?? buildBaselineSnapshot(input.toolId, state.farmId, now);

    const recordBody = {
      actionId,
      toolId: input.toolId,
      farmId: state.farmId,
      fieldId: input.fieldId,
      actorId: useSyncStatus.getState().authUser?.uid ?? state.userRole,
      capturedAt: now,
      payload: input.payload,
      gpsFix: input.gpsFix,
    };
    const recordHash = await digestHex(canon(recordBody));

    const action: ToolAction = {
      ...recordBody,
      idempotencyKey: recordHash,
      expectedServerVersion: input.simulateConflict ? Math.max(0, snap.serverVersion - 2) : snap.serverVersion,
      simulateConflict: input.simulateConflict,
      recordHash,
      status: "queued",
      retryCount: 0,
      lastError: null,
    };

    const nextOutbox = [action, ...state.outbox];
    const summaryText = summarizePayload(tool, input.payload);
    const updatedSnap: ToolSnapshot = {
      ...snap,
      secondaryDetail: `Queued: ${summaryText}`,
      recentEntries: [
        { id: actionId, summary: summaryText, at: now, source: "local_queued" as const },
        ...snap.recentEntries,
      ].slice(0, 6),
    };
    const nextSnapshots = { ...state.snapshots, [input.toolId]: updatedSnap };

    set({ outbox: nextOutbox, snapshots: nextSnapshots });
    await persistVault(VAULT_OUTBOX_SLOT, nextOutbox);
    await persistVault(VAULT_SNAPSHOTS_SLOT, nextSnapshots);

    get().recordEvent("field_tool_action_completed", {
      tool_id: input.toolId,
      offline: !useSyncStatus.getState().online,
      has_gps: Boolean(input.gpsFix),
      simulate_conflict: Boolean(input.simulateConflict),
    });

    if (useSyncStatus.getState().online) {
      void get().flushOutbox();
    }

    return action;
  },

  flushOutbox: async () => {
    const state = get();
    const queued = state.outbox.filter((a) => a.status === "queued");
    if (queued.length === 0) return { accepted: 0, conflicts: 0, duplicates: 0 };
    if (!useSyncStatus.getState().online) {
      return { accepted: 0, conflicts: 0, duplicates: 0 };
    }

    set({ syncingOutbox: true, error: null });
    try {
      const batch = queued.slice(0, 50);
      const batchKey = await digestHex(canon(batch.map((a) => a.idempotencyKey)));
      const res = await fetch("/api/v1/field/actions/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": batchKey,
        },
        body: JSON.stringify({ actions: batch }),
      });

      if (!res.ok) {
        throw new Error(`Batch endpoint returned ${res.status}`);
      }

      const data = (await res.json()) as {
        results: Array<{
          actionId: string;
          status: "accepted" | "duplicate" | "conflict" | "validation_error";
          serverVersion?: number;
          conflict?: {
            conflictId: string;
            serverSummary: string;
          };
          reason?: string;
        }>;
      };

      const verdictMap = new Map(data.results.map((r) => [r.actionId, r]));
      const newConflicts: ConflictRecord[] = [...get().conflicts];
      const nextSnapshots = { ...get().snapshots };
      let accepted = 0;
      let conflicts = 0;
      let duplicates = 0;

      const nextOutbox = get().outbox.map((item) => {
        const verdict = verdictMap.get(item.actionId);
        if (!verdict) return item;
        if (verdict.status === "accepted" || verdict.status === "duplicate") {
          if (verdict.status === "accepted") accepted++;
          else duplicates++;

          const snap = nextSnapshots[item.toolId];
          if (snap) {
            nextSnapshots[item.toolId] = {
              ...snap,
              serverVersion: verdict.serverVersion ?? snap.serverVersion + 1,
              syncedAt: new Date().toISOString(),
              recentEntries: snap.recentEntries.map((e) =>
                e.id === item.actionId ? { ...e, source: "server" } : e,
              ),
            };
          }
          // Optional Firestore mirror when signed in with Google
          const syncState = useSyncStatus.getState();
          if (syncState.authUser?.emailVerified) {
            void syncToolActionToFirestore(syncState.authUser.uid, item).catch(() => {});
          }
          return { ...item, status: "synced" as const, lastError: null };
        }
        if (verdict.status === "conflict") {
          conflicts++;
          const tool = get().catalog.find((t) => t.toolId === item.toolId);
          newConflicts.unshift({
            conflictId: verdict.conflict?.conflictId ?? `CONF-${item.actionId}`,
            actionId: item.actionId,
            toolId: item.toolId,
            toolName: tool?.name ?? item.toolId,
            capturedAt: item.capturedAt,
            clientSummary: tool ? summarizePayload(tool, item.payload) : item.actionId,
            serverSummary:
              verdict.conflict?.serverSummary ??
              "Server record was modified by office administrator while device was offline.",
            serverVersion: verdict.serverVersion ?? item.expectedServerVersion + 2,
            status: "open",
          });
          return {
            ...item,
            status: "conflict" as const,
            lastError: verdict.reason ?? "Server version conflict detected.",
          };
        }
        return {
          ...item,
          retryCount: item.retryCount + 1,
          lastError: verdict.reason ?? "Rejected by server validation.",
        };
      });

      set({
        outbox: nextOutbox,
        conflicts: newConflicts,
        snapshots: nextSnapshots,
        syncingOutbox: false,
      });

      await persistVault(VAULT_OUTBOX_SLOT, nextOutbox);
      await persistVault(VAULT_CONFLICTS_SLOT, newConflicts);
      await persistVault(VAULT_SNAPSHOTS_SLOT, nextSnapshots);

      return { accepted, conflicts, duplicates };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nextOutbox = get().outbox.map((item) =>
        item.status === "queued" ? { ...item, retryCount: item.retryCount + 1, lastError: msg } : item,
      );
      set({ outbox: nextOutbox, syncingOutbox: false, error: `Sync deferred: ${msg}` });
      await persistVault(VAULT_OUTBOX_SLOT, nextOutbox);
      get().recordEvent("field_sync_failed", { error_code: msg.slice(0, 64), queue_count: queued.length });
      return { accepted: 0, conflicts: 0, duplicates: 0 };
    }
  },

  resolveConflict: async (conflictId, resolution) => {
    const state = get();
    const target = state.conflicts.find((c) => c.conflictId === conflictId);
    if (!target) return;

    const nextConflicts = state.conflicts.map((c) =>
      c.conflictId === conflictId
        ? {
            ...c,
            status: (resolution === "accept_server" ? "accepted_server" : "submitted_adjustment") as ConflictRecord["status"],
          }
        : c,
    );

    const nextOutbox = state.outbox.map((a) =>
      a.actionId === target.actionId ? { ...a, status: "synced" as const, lastError: null } : a,
    );

    const nextSnapshots = { ...state.snapshots };
    const snap = nextSnapshots[target.toolId];
    if (snap) {
      nextSnapshots[target.toolId] = {
        ...snap,
        serverVersion: Math.max(snap.serverVersion, target.serverVersion),
        syncedAt: new Date().toISOString(),
        secondaryDetail:
          resolution === "accept_server"
            ? `Accepted office baseline (${target.serverSummary})`
            : `Submitted field adjustment note (${target.clientSummary})`,
      };
    }

    set({ conflicts: nextConflicts, outbox: nextOutbox, snapshots: nextSnapshots });
    await persistVault(VAULT_CONFLICTS_SLOT, nextConflicts);
    await persistVault(VAULT_OUTBOX_SLOT, nextOutbox);
    await persistVault(VAULT_SNAPSHOTS_SLOT, nextSnapshots);

    if (useSyncStatus.getState().online && typeof fetch === "function") {
      fetch(`/api/v1/field/conflicts/${encodeURIComponent(conflictId)}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolution, actionId: target.actionId }),
      }).catch(() => {});
    }
  },

  recordEvent: (event, properties = {}) => {
    const rec: TelemetryEventRecord = {
      id: `EV-${Date.now().toString(36)}`,
      event,
      at: new Date().toISOString(),
      properties,
    };
    const next = [rec, ...get().telemetryLog].slice(0, 40);
    set({ telemetryLog: next });
    if (useSyncStatus.getState().online && typeof fetch === "function") {
      fetch("/api/v1/field/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: [rec] }),
      }).catch(() => {});
    }
  },
}));
