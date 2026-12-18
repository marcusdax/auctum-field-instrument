import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBaselineSnapshot,
  buildDefaultEnablements,
  canRoleAccessTool,
  isSnapshotStale,
  isTierSufficient,
  TOOL_CATALOG_DEFAULTS,
  useFieldTools,
} from "./fieldTools";
import { useSyncStatus } from "./syncStatus";

function resetFieldToolsStore() {
  const enablements = buildDefaultEnablements(TOOL_CATALOG_DEFAULTS);
  useFieldTools.setState({
    hydrated: true,
    loadingCatalog: false,
    farmId: "FARM-DL-01",
    tenantId: "auctum-highlands-coop",
    userRole: "collector",
    planTier: "growth",
    enforceComplianceLock: true,
    sunlightMode: false,
    catalog: TOOL_CATALOG_DEFAULTS,
    enablements,
    snapshots: {
      field_scouting: buildBaselineSnapshot("field_scouting", "FARM-DL-01"),
      labor_tasks: buildBaselineSnapshot("labor_tasks", "FARM-DL-01"),
      compliance_traceability: buildBaselineSnapshot("compliance_traceability", "FARM-DL-01"),
    },
    outbox: [],
    conflicts: [],
    telemetryLog: [],
    syncingOutbox: false,
    lastUndo: null,
    error: null,
  });
}

test("default enablements ship 3 core tools enabled and lock EUDR compliance when enforced", async () => {
  resetFieldToolsStore();
  const state = useFieldTools.getState();
  const enabled = Object.values(state.enablements).filter((e) => e.enabled).map((e) => e.toolId);
  assert.deepEqual(enabled.sort(), ["compliance_traceability", "field_scouting", "labor_tasks"]);

  const lockedAttempt = await useFieldTools.getState().toggleTool("compliance_traceability", false, "card_menu");
  assert.equal(lockedAttempt.ok, false);
  assert.match(lockedAttempt.reason ?? "", /Locked by farm compliance policy/);

  // Non-locked tool disables cleanly and opens an 8s undo window
  const hideScouting = await useFieldTools.getState().toggleTool("field_scouting", false, "card_menu");
  assert.equal(hideScouting.ok, true);
  assert.equal(useFieldTools.getState().enablements.field_scouting.enabled, false);
  assert.equal(useFieldTools.getState().lastUndo?.toolId, "field_scouting");

  await useFieldTools.getState().undoLastDisable();
  assert.equal(useFieldTools.getState().enablements.field_scouting.enabled, true);
  assert.equal(useFieldTools.getState().lastUndo, null);
});

test("RBAC and plan-tier gates block unauthorized tools and log upgrade funnel events", async () => {
  resetFieldToolsStore();
  useFieldTools.setState({ userRole: "worker", planTier: "starter" });

  const invTool = TOOL_CATALOG_DEFAULTS.find((t) => t.toolId === "input_inventory")!;
  const contractTool = TOOL_CATALOG_DEFAULTS.find((t) => t.toolId === "contracts")!;

  assert.equal(isTierSufficient("starter", invTool.requiredTier), false);
  assert.equal(canRoleAccessTool(contractTool, "worker"), false);
  assert.equal(canRoleAccessTool(contractTool, "owner"), true);

  // Worker on Starter tries to enable Growth tool -> tier gate triggers upgrade event
  const tierBlock = await useFieldTools.getState().toggleTool("input_inventory", true, "catalog");
  assert.equal(tierBlock.ok, false);
  assert.match(tierBlock.reason ?? "", /Requires growth plan/);
  assert.equal(useFieldTools.getState().telemetryLog[0]?.event, "field_tool_upgrade_tapped");

  // Worker on Enterprise tries to enable Owner-only contracts tool -> RBAC gate blocks
  useFieldTools.setState({ planTier: "enterprise" });
  const roleBlock = await useFieldTools.getState().toggleTool("contracts", true, "catalog");
  assert.equal(roleBlock.ok, false);
  assert.match(roleBlock.reason ?? "", /Restricted for worker role/);
});

test("offline submitToolAction creates SHA-256 idempotencyKey and replays HTTP 207 conflicts cleanly", async () => {
  resetFieldToolsStore();
  useSyncStatus.setState({ online: false, authUser: null });

  const action = await useFieldTools.getState().submitToolAction({
    toolId: "compliance_traceability",
    fieldId: "PLOT-261211-AB12",
    payload: { checkKind: "buffer_marker", compliant: true, note: "Verified stake" },
    gpsFix: { lat: 12.666731, lon: 108.037219, accuracyM: 5 },
    simulateConflict: true,
  });

  assert.match(action.idempotencyKey, /^[a-f0-9]{64}$/);
  assert.equal(action.recordHash, action.idempotencyKey);
  assert.equal(action.status, "queued");
  assert.equal(useFieldTools.getState().outbox.length, 1);

  // Mock reconnect + HTTP 207 conflict verdict from /api/v1/field/actions/batch
  const origFetch = globalThis.fetch;
  useSyncStatus.setState({ online: true, authUser: null });
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        results: [
          {
            actionId: action.actionId,
            status: "conflict",
            serverVersion: 7,
            conflict: {
              conflictId: `CONF-${action.actionId}`,
              serverSummary: "Office auditor already sealed buffer check v7.",
            },
            reason: "Version mismatch",
          },
        ],
      }),
      { status: 207, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;

  try {
    const summary = await useFieldTools.getState().flushOutbox();
    assert.equal(summary.conflicts, 1);
    assert.equal(useFieldTools.getState().conflicts.length, 1);
    assert.equal(useFieldTools.getState().conflicts[0].status, "open");
    assert.equal(useFieldTools.getState().outbox[0].status, "conflict");

    const conflictId = useFieldTools.getState().conflicts[0].conflictId;
    await useFieldTools.getState().resolveConflict(conflictId, "submit_adjustment");
    assert.equal(useFieldTools.getState().conflicts[0].status, "submitted_adjustment");
    assert.equal(useFieldTools.getState().outbox[0].status, "synced");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("isSnapshotStale respects stalenessTtlSec and reorder updates sortOrder", async () => {
  resetFieldToolsStore();
  const now = Date.parse("2026-12-12T12:00:00.000Z");
  const freshSnap = buildBaselineSnapshot("weather_irrigation", "FARM-DL-01", "2026-12-12T11:30:00.000Z");
  const oldSnap = buildBaselineSnapshot("weather_irrigation", "FARM-DL-01", "2026-12-12T09:00:00.000Z");

  assert.equal(isSnapshotStale(freshSnap, 3600, now), false);
  assert.equal(isSnapshotStale(oldSnap, 3600, now), true);

  const beforeOrder = useFieldTools.getState().enablements.labor_tasks.sortOrder;
  await useFieldTools.getState().moveToolOrder("labor_tasks", "up");
  const afterOrder = useFieldTools.getState().enablements.labor_tasks.sortOrder;
  assert.equal(afterOrder, beforeOrder - 1);
});
