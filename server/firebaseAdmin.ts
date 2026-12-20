import { cert, getApp, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

const ADMIN_APP_NAME = "tut-promo-admin";

/**
 * Parses FIREBASE_SERVICE_ACCOUNT_JSON strictly on the server.
 * Never logs, prints, or returns raw credential values or private keys.
 */
function parseServiceAccountFromEnv(): (ServiceAccount & { project_id?: string }) | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;

    const projectId =
      typeof parsed.project_id === "string"
        ? parsed.project_id.trim()
        : typeof parsed.projectId === "string"
        ? parsed.projectId.trim()
        : "";
    const clientEmail =
      typeof parsed.client_email === "string"
        ? parsed.client_email.trim()
        : typeof parsed.clientEmail === "string"
        ? parsed.clientEmail.trim()
        : "";
    const rawPrivateKey =
      typeof parsed.private_key === "string"
        ? parsed.private_key
        : typeof parsed.privateKey === "string"
        ? parsed.privateKey
        : "";

    if (!projectId || !clientEmail || !rawPrivateKey) {
      return null;
    }

    const privateKey = rawPrivateKey.replace(/\\n/g, "\n");
    return {
      projectId,
      clientEmail,
      privateKey,
      project_id: projectId
    };
  } catch {
    return null;
  }
}

export function isFirebaseServiceAccountConfigured(): boolean {
  return parseServiceAccountFromEnv() !== null;
}

function getOrInitAdminApp(fallbackProjectId?: string): App | null {
  const existing = getApps().find((a) => a.name === ADMIN_APP_NAME);
  if (existing) return existing;

  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) return null;

  const resolvedProjectId = serviceAccount.projectId || fallbackProjectId;
  if (!resolvedProjectId) return null;

  return initializeApp(
    {
      credential: cert(serviceAccount),
      projectId: resolvedProjectId
    },
    ADMIN_APP_NAME
  );
}

/**
 * Returns a Firestore Admin SDK instance scoped to the configured database ID
 * (defaults to "(default)" when omitted). Returns null if
 * FIREBASE_SERVICE_ACCOUNT_JSON is missing or invalid.
 */
export function getPromoAdminFirestore(
  projectId?: string,
  firestoreDatabaseId?: string
): Firestore | null {
  try {
    const app = getOrInitAdminApp(projectId);
    if (!app) return null;
    const dbId = (firestoreDatabaseId || "").trim();
    if (dbId && dbId !== "(default)") {
      return getFirestore(app, dbId);
    }
    return getFirestore(app);
  } catch {
    return null;
  }
}
