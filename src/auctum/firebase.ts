/**
 * AUCTUM Field Firebase integration: Auth (Google) + Firestore client.
 *
 * Uses the dedicated database ID from firebase-applet-config.json and
 * never transmits raw plot coordinates (geojson) or farmer PII.
 */
import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import type { SealedPlot } from "./plotWalk";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let connectionTested = false;

export function getFirebaseClients(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  if (typeof window === "undefined") return null;
  if (!appInstance) {
    appInstance = getApps()[0] ?? initializeApp(firebaseConfig);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance, firebaseConfig.firestoreDatabaseId);
    if (!connectionTested) {
      connectionTested = true;
      void testConnection(dbInstance);
    }
  }
  return { app: appInstance, auth: authInstance!, db: dbInstance! };
}

async function testConnection(db: Firestore): Promise<void> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const clients = getFirebaseClients();
  const user = clients?.auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export type AuthUserSummary = {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
};

export function toAuthSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
  };
}

export function subscribeFirebaseAuth(onChange: (user: AuthUserSummary | null) => void): () => void {
  const clients = getFirebaseClients();
  if (!clients) {
    onChange(null);
    return () => {};
  }
  return onAuthStateChanged(clients.auth, (user) => {
    onChange(toAuthSummary(user));
  });
}

export async function signInWithGoogle(): Promise<AuthUserSummary | null> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error("Firebase auth is only available in the browser.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(clients.auth, provider);
  return toAuthSummary(cred.user);
}

export async function signOutAccount(): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) return;
  await signOut(clients.auth);
}

export type CollectorPlotSummary = {
  plotId: string;
  ownerId: string;
  farmerRef: string;
  collectorRef: string;
  mode: "polygon" | "point";
  sealedAt: string;
  geometrySha256: string;
  merkleRoot: string;
  measuredAreaHa: number | null;
  declaredAreaHa: number;
  warnings: string[];
};

export async function uploadCollectorPlotToFirestore(
  uid: string,
  sealed: SealedPlot,
): Promise<{ status: "uploaded" | "already_synced" | "skipped_demo" }> {
  if (sealed.demo) {
    return { status: "skipped_demo" };
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error("Firestore is only available in the browser.");

  const path = `collectors/${uid}/plots/${sealed.plotId}`;
  const ref = doc(clients.db, "collectors", uid, "plots", sealed.plotId);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      return { status: "already_synced" };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const consentBody = sealed.records[0]?.body;
  const collectorRef =
    typeof consentBody?.collectorRef === "string" && consentBody.collectorRef.trim().length >= 3
      ? consentBody.collectorRef.trim()
      : "COL-01";

  const payload = {
    plotId: sealed.plotId,
    ownerId: uid,
    farmerRef: sealed.farmerRef,
    collectorRef,
    mode: sealed.plot.geometry.kind,
    sealedAt: sealed.sealedAt,
    geometrySha256: sealed.geometrySha256,
    merkleRoot: sealed.merkleRoot,
    measuredAreaHa: sealed.measuredAreaHa,
    declaredAreaHa: sealed.plot.declaredAreaHa,
    warnings: sealed.warnings.slice(0, 20),
    records: sealed.records,
    demo: false,
    uploadedBy: uid,
    uploadedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    return { status: "uploaded" };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCollectorPlotsFromFirestore(uid: string): Promise<CollectorPlotSummary[]> {
  const clients = getFirebaseClients();
  if (!clients) return [];
  const path = `collectors/${uid}/plots`;
  try {
    const q = query(collection(clients.db, "collectors", uid, "plots"), where("ownerId", "==", uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        plotId: String(data.plotId ?? d.id),
        ownerId: String(data.ownerId ?? uid),
        farmerRef: String(data.farmerRef ?? ""),
        collectorRef: String(data.collectorRef ?? ""),
        mode: data.mode === "point" ? "point" : "polygon",
        sealedAt: String(data.sealedAt ?? ""),
        geometrySha256: String(data.geometrySha256 ?? ""),
        merkleRoot: String(data.merkleRoot ?? ""),
        measuredAreaHa: typeof data.measuredAreaHa === "number" ? data.measuredAreaHa : null,
        declaredAreaHa: typeof data.declaredAreaHa === "number" ? data.declaredAreaHa : 0,
        warnings: Array.isArray(data.warnings) ? data.warnings.map(String) : [],
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type FirestoreAudioMemoInput = {
  memoId: string;
  plotId: string;
  detectedLanguage: string;
  transcript: string;
  summary: string;
  tags: { keyword: string; category: "crop" | "eudr" | "labour" | "finance" | "quality" | "location" }[];
  complianceFlags: string[];
  suggestedAction: string;
};

export async function uploadAudioMemoToFirestore(
  uid: string,
  memo: FirestoreAudioMemoInput,
): Promise<{ status: "uploaded" | "already_synced" }> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error("Firestore is only available in the browser.");
  const path = `collectors/${uid}/memos/${memo.memoId}`;
  const ref = doc(clients.db, "collectors", uid, "memos", memo.memoId);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      return { status: "already_synced" };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    await setDoc(ref, {
      memoId: memo.memoId.slice(0, 64),
      ownerId: uid,
      plotId: memo.plotId.slice(0, 32),
      detectedLanguage: (memo.detectedLanguage || "unknown").slice(0, 40),
      transcript: memo.transcript.slice(0, 12000),
      summary: memo.summary.slice(0, 1000),
      tags: memo.tags.slice(0, 20).map((t) => ({
        keyword: t.keyword.slice(0, 60),
        category: t.category,
      })),
      complianceFlags: memo.complianceFlags.slice(0, 10).map((f) => f.slice(0, 160)),
      suggestedAction: memo.suggestedAction.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    return { status: "uploaded" };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export type FirestoreToolEnablementInput = {
  toolId: string;
  enabled: boolean;
  sortOrder: number;
  version: number;
};

export async function syncToolEnablementToFirestore(
  uid: string,
  enablement: FirestoreToolEnablementInput,
): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) return;
  const safeId = enablement.toolId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  const path = `collectors/${uid}/toolEnablements/${safeId}`;
  const ref = doc(clients.db, "collectors", uid, "toolEnablements", safeId);
  try {
    await setDoc(ref, {
      toolId: safeId,
      ownerId: uid,
      enabled: Boolean(enablement.enabled),
      sortOrder: Math.max(0, Math.min(50, Math.round(enablement.sortOrder))),
      version: Math.max(1, Math.round(enablement.version)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type FirestoreToolActionInput = {
  actionId: string;
  idempotencyKey: string;
  toolId: string;
  farmId: string;
  capturedAt: string;
  recordHash: string;
};

export async function syncToolActionToFirestore(
  uid: string,
  action: FirestoreToolActionInput,
): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) return;
  const safeId = action.actionId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  const path = `collectors/${uid}/toolActions/${safeId}`;
  const ref = doc(clients.db, "collectors", uid, "toolActions", safeId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return;
    await setDoc(ref, {
      actionId: safeId,
      ownerId: uid,
      toolId: action.toolId.slice(0, 40),
      farmId: action.farmId.slice(0, 40),
      idempotencyKey: action.idempotencyKey.slice(0, 64),
      recordHash: action.recordHash.slice(0, 64),
      capturedAt: action.capturedAt.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

