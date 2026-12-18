/**
 * Firestore rules, tested against the emulator:
 *   npm run test:rules
 * The valid plot comes from the app's own sealPlotWalk, so a change to the
 * packet shape that the rules would reject fails here first.
 */
import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { addFix, CONSENT_SCRIPT_VERSION, newDraft, practiceFixes, sealPlotWalk, type SealedPlot } from "../../src/auctum/plotWalk";

const T = "importer-a";
const OTHER = "importer-b";
let env: RulesTestEnvironment;
let sealed: SealedPlot;

const verified = { email_verified: true };
const as = (uid: string, token: Record<string, unknown> = verified) => env.authenticatedContext(uid, token).firestore();
const plotPath = (tenant = T, id = sealed.plotId) => `tenants/${tenant}/plots/${id}`;

function plotDoc(uid: string, over: Record<string, unknown> = {}) {
  return {
    plotId: sealed.plotId,
    farmerRef: sealed.farmerRef,
    collectorRef: "COL-07",
    mode: "polygon",
    sealedAt: sealed.sealedAt,
    geometrySha256: sealed.geometrySha256,
    merkleRoot: sealed.merkleRoot,
    measuredAreaHa: sealed.measuredAreaHa,
    declaredAreaHa: 1,
    warnings: sealed.warnings,
    records: sealed.records,
    demo: false,
    uploadedBy: uid,
    uploadedAt: serverTimestamp(),
    ...over,
  };
}

before(async () => {
  const d0 = { ...newDraft("PLOT-261211-AB12"), declaredAreaHa: 1 };
  const draft = practiceFixes({ lat: 12.666731, lon: 108.037219 }, 100, new Date("2026-12-11T01:00:00Z")).reduce(
    (d, f) => addFix(d, f).draft,
    {
      ...d0,
      consent: {
        farmerRef: "DL-0142",
        collectorRef: "COL-07",
        method: "spoken" as const,
        language: "vi" as const,
        scriptVersion: CONSENT_SCRIPT_VERSION,
        consentedAt: "2026-12-11T00:58:00Z",
      },
    },
  );
  const out = await sealPlotWalk(draft, [], "2026-12-11T02:00:00.000Z");
  if (!out.ok) throw new Error("fixture did not seal");
  sealed = out.sealed;

  env = await initializeTestEnvironment({
    projectId: "demo-auctum",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});

after(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `tenants/${T}`), { name: "Importer A" });
    await setDoc(doc(db, `tenants/${T}/members/collector1`), { role: "collector" });
    await setDoc(doc(db, `tenants/${T}/members/admin1`), { role: "importer_admin" });
    await setDoc(doc(db, `tenants/${T}/members/viewer1`), { role: "viewer" });
    await setDoc(doc(db, `tenants/${OTHER}/members/outsider`), { role: "collector" });
  });
});

async function seedPlot() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), plotPath()), { ...plotDoc("collector1"), uploadedAt: new Date() });
  });
}

describe("allowed", () => {
  test("a collector uploads a sealed plot", async () => {
    await assertSucceeds(setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1")));
  });
  test("tenant members read and list plots", async () => {
    await seedPlot();
    await assertSucceeds(getDoc(doc(as("viewer1"), plotPath())));
    await assertSucceeds(getDocs(collection(as("viewer1"), `tenants/${T}/plots`)));
  });
  test("a correction is added beside a sealed plot", async () => {
    await seedPlot();
    await assertSucceeds(
      setDoc(doc(as("collector1"), `${plotPath()}/corrections/c1`), {
        plotId: sealed.plotId,
        reason: "farmer_request",
        field: "declaredAreaHa",
        note: "Farmer recalls 1.2 ha.",
        createdBy: "collector1",
        createdAt: serverTimestamp(),
      }),
    );
  });
});

describe("denied: the attack cases", () => {
  test("1. not signed in", async () => {
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), plotPath()), plotDoc("collector1")));
  });
  test("2. email not verified", async () => {
    await assertFails(setDoc(doc(as("collector1", { email_verified: false }), plotPath()), plotDoc("collector1")));
  });
  test("3. signed in but not a member", async () => {
    await assertFails(setDoc(doc(as("stranger"), plotPath()), plotDoc("stranger")));
  });
  test("4. member of another importer reads or lists", async () => {
    await seedPlot();
    await assertFails(getDoc(doc(as("outsider"), plotPath())));
    await assertFails(getDocs(collection(as("outsider"), `tenants/${T}/plots`)));
  });
  test("5. uploader spoofs someone else", async () => {
    await assertFails(setDoc(doc(as("collector1"), plotPath()), plotDoc("admin1")));
  });
  test("6. extra field slipped in", async () => {
    await assertFails(setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { ghost: true })));
  });
  test("7. document id does not match the plot, or is malformed", async () => {
    await assertFails(setDoc(doc(as("collector1"), plotPath(T, "PLOT-261211-ZZZZ")), plotDoc("collector1")));
    await assertFails(
      setDoc(doc(as("collector1"), plotPath(T, "bad id")), plotDoc("collector1", { plotId: "bad id" })),
    );
  });
  test("8. seal fingerprint not a SHA-256, or disagreeing with the records", async () => {
    await assertFails(setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { merkleRoot: "tampered" })));
    await assertFails(
      setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { merkleRoot: "0".repeat(64) })),
    );
  });
  test("9. phone sets its own upload time", async () => {
    await assertFails(
      setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { uploadedAt: new Date("1999-01-01") })),
    );
  });
  test("10. sealed plot edited", async () => {
    await seedPlot();
    await assertFails(updateDoc(doc(as("admin1"), plotPath()), { declaredAreaHa: 2 }));
  });
  test("11. sealed plot deleted", async () => {
    await seedPlot();
    await assertFails(deleteDoc(doc(as("admin1"), plotPath())));
  });
  test("12. member grants themselves a role", async () => {
    await assertFails(setDoc(doc(as("collector1"), `tenants/${T}/members/collector1`), { role: "importer_admin" }));
    await assertFails(setDoc(doc(as("stranger"), `tenants/${T}/members/stranger`), { role: "collector" }));
  });
  test("13. practice walk uploaded", async () => {
    await assertFails(setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { demo: true })));
  });
  test("14. plot coordinates or a farmer name sent", async () => {
    await assertFails(
      setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { geojson: sealed.geojson })),
    );
    await assertFails(
      setDoc(doc(as("collector1"), plotPath()), plotDoc("collector1", { farmerRef: "Nguyen Van A" })),
    );
  });
  test("15. a viewer uploads", async () => {
    await assertFails(setDoc(doc(as("viewer1"), plotPath()), plotDoc("viewer1")));
  });
  test("16. a collector lists the member register", async () => {
    await assertFails(getDocs(collection(as("collector1"), `tenants/${T}/members`)));
  });
  test("17. a correction to a plot that does not exist", async () => {
    await assertFails(
      setDoc(doc(as("collector1"), `${plotPath()}/corrections/c1`), {
        plotId: sealed.plotId,
        reason: "data_error",
        field: "mode",
        createdBy: "collector1",
        createdAt: serverTimestamp(),
      }),
    );
  });
  test("18. anything outside the tenant tree", async () => {
    await assertFails(setDoc(doc(as("admin1"), "users/admin1"), { any: 1 }));
  });
});

describe("collector sync & audio memos", () => {
  const cPlotPath = (uid = "collector1", id = sealed.plotId) => `collectors/${uid}/plots/${id}`;
  const cMemoPath = (uid = "collector1", id = "MEMO-261211-AB12") => `collectors/${uid}/memos/${id}`;

  function collectorPlotDoc(uid: string, over: Record<string, unknown> = {}) {
    return {
      ...plotDoc(uid),
      ownerId: uid,
      ...over,
    };
  }

  function memoDoc(uid: string, over: Record<string, unknown> = {}) {
    return {
      memoId: "MEMO-261211-AB12",
      ownerId: uid,
      plotId: sealed.plotId,
      detectedLanguage: "vi",
      transcript: "Farmer confirmed no forest clearing since 2018; moisture measured at 11.8 percent.",
      summary: "Confirmed pre-2020 coffee cultivation and dry parchment moisture.",
      tags: [{ keyword: "pre-2020 baseline", category: "eudr" }],
      complianceFlags: [],
      suggestedAction: "Attach to plot packet.",
      createdAt: serverTimestamp(),
      ...over,
    };
  }

  test("verified collector writes and lists own sealed plot and audio memo", async () => {
    await assertSucceeds(setDoc(doc(as("collector1"), cPlotPath()), collectorPlotDoc("collector1")));
    await assertSucceeds(getDoc(doc(as("collector1"), cPlotPath())));
    await assertSucceeds(getDocs(collection(as("collector1"), "collectors/collector1/plots")));

    await assertSucceeds(setDoc(doc(as("collector1"), cMemoPath()), memoDoc("collector1")));
    await assertSucceeds(getDoc(doc(as("collector1"), cMemoPath())));
    await assertSucceeds(getDocs(collection(as("collector1"), "collectors/collector1/memos")));
  });

  test("cross-user read/write and ghost fields on collector plots and memos are denied", async () => {
    await assertFails(setDoc(doc(as("outsider"), cPlotPath("collector1")), collectorPlotDoc("collector1")));
    await assertFails(setDoc(doc(as("collector1"), cPlotPath("collector1")), collectorPlotDoc("collector1", { ghost: 1 })));
    await assertFails(setDoc(doc(as("collector1"), cPlotPath("collector1")), collectorPlotDoc("collector1", { demo: true })));
    await assertFails(setDoc(doc(as("collector1"), cPlotPath("collector1")), collectorPlotDoc("collector1", { geojson: sealed.geojson })));
    await assertFails(setDoc(doc(as("outsider"), cMemoPath("collector1")), memoDoc("collector1")));
    await assertFails(
      setDoc(
        doc(as("collector1"), cMemoPath("collector1")),
        memoDoc("collector1", {
          tags: Array.from({ length: 21 }, (_, idx) => ({ keyword: `k${idx}`, category: "eudr" })),
        }),
      ),
    );
  });
});

describe("collector modular field tools (toolEnablements & toolActions)", () => {
  const cEnablePath = (uid = "collector1", toolId = "field_scouting") => `collectors/${uid}/toolEnablements/${toolId}`;
  const cActionPath = (uid = "collector1", actionId = "ACT-261212-AB12C") => `collectors/${uid}/toolActions/${actionId}`;

  function enableDoc(uid: string, over: Record<string, unknown> = {}) {
    return {
      toolId: "field_scouting",
      ownerId: uid,
      enabled: true,
      sortOrder: 0,
      version: 1,
      updatedAt: serverTimestamp(),
      ...over,
    };
  }

  function actionDoc(uid: string, over: Record<string, unknown> = {}) {
    return {
      actionId: "ACT-261212-AB12C",
      ownerId: uid,
      toolId: "field_scouting",
      farmId: "FARM-DL-01",
      idempotencyKey: "a".repeat(64),
      recordHash: "b".repeat(64),
      capturedAt: "2026-12-12T10:15:00.000Z",
      createdAt: serverTimestamp(),
      ...over,
    };
  }

  test("verified collector creates, updates, and lists own toolEnablements and creates/lists append-only toolActions", async () => {
    await assertSucceeds(setDoc(doc(as("collector1"), cEnablePath()), enableDoc("collector1")));
    await assertSucceeds(
      updateDoc(doc(as("collector1"), cEnablePath()), {
        enabled: false,
        sortOrder: 3,
        version: 2,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDocs(collection(as("collector1"), "collectors/collector1/toolEnablements")));

    await assertSucceeds(setDoc(doc(as("collector1"), cActionPath()), actionDoc("collector1")));
    await assertSucceeds(getDoc(doc(as("collector1"), cActionPath())));
    await assertSucceeds(getDocs(collection(as("collector1"), "collectors/collector1/toolActions")));
  });

  test("cross-user access, ghost fields, invalid hashes, and updates/deletes on toolActions are denied", async () => {
    await assertFails(setDoc(doc(as("outsider"), cEnablePath("collector1")), enableDoc("collector1")));
    await assertFails(getDocs(collection(as("outsider"), "collectors/collector1/toolEnablements")));
    await assertFails(setDoc(doc(as("collector1"), cEnablePath("collector1")), enableDoc("collector1", { sortOrder: 999 })));
    await assertFails(setDoc(doc(as("collector1"), cActionPath("collector1")), actionDoc("collector1", { ghost: true })));
    await assertFails(setDoc(doc(as("collector1"), cActionPath("collector1")), actionDoc("collector1", { idempotencyKey: "bad" })));
    await assertFails(getDocs(collection(as("outsider"), "collectors/collector1/toolActions")));

    await setDoc(doc(as("collector1"), cActionPath()), actionDoc("collector1"));
    await assertFails(updateDoc(doc(as("collector1"), cActionPath()), { farmId: "OTHER" }));
    await assertFails(deleteDoc(doc(as("collector1"), cActionPath())));
  });
});

