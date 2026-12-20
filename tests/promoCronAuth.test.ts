import assert from "node:assert/strict";
import express from "express";
import http from "node:http";
import { mountPromoRoutes } from "../server/promoRoutes";

interface Store {
  [collection: string]: Record<string, Record<string, any>>;
}

function createFakeAdminFirestore(initial: Store) {
  const store: Store = JSON.parse(JSON.stringify(initial));
  const writes: Array<{ collection: string; id: string; data: Record<string, any> }> = [];

  const db = {
    collection(name: string) {
      if (!store[name]) store[name] = {};
      return {
        doc(id: string) {
          return {
            async get() {
              const data = store[name]?.[id];
              return { exists: Boolean(data), id, data: () => (data ? { ...data } : undefined) };
            },
            async set(data: Record<string, any>, opts?: { merge?: boolean }) {
              if (!store[name]) store[name] = {};
              store[name][id] = opts?.merge ? { ...(store[name][id] || {}), ...data } : { ...data };
              writes.push({ collection: name, id, data: { ...store[name][id] } });
            }
          };
        },
        limit(_n: number) {
          return {
            async get() {
              const entries = Object.entries(store[name] || {});
              return {
                docs: entries.map(([id, data]) => ({ id, data: () => ({ ...data }) }))
              };
            }
          };
        }
      };
    }
  };

  return { db: db as any, store, writes };
}

async function requestJson(
  server: http.Server,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: unknown
): Promise<{ status: number; json: any; raw: string }> {
  const addr = server.address() as { port: number };
  const payload = body !== undefined ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: addr.port,
        path,
        method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) } : {}),
          ...headers
        }
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let json: any = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode || 0, json, raw });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function main() {
  const TEST_CRON_SECRET = "test-cron-secret-xyz-987654321";
  const TEST_SA_SECRET = "SYNTHETIC_KEY_DO_NOT_LEAK";
  const originalCronSecret = process.env.CRON_SECRET;

  const fake = createFakeAdminFirestore({
    promo_settings: {
      default: {
        enabled: true,
        staggerEnabled: false,
        quietStartHour: 24,
        quietEndHour: 0,
        maxPerDay: 1,
        maxPerWeek: 3,
        campaigns: {
          subscription_purchase: true,
          expiry_renewal: true,
          admin_offer: true,
          deposit_reminder: true,
          savings_installment: true
        }
      }
    },
    users: {
      eligible_bronze: {
        name: "Eligible Test Member",
        role: "member",
        tier: "bronze",
        promoNotificationsEnabled: true,
        createdAt: "2026-09-01T10:00:00.000Z",
        lastActiveAt: "2026-12-19T10:00:00.000Z"
      },
      opted_out_bronze: {
        name: "Opted Out Member",
        role: "member",
        tier: "bronze",
        promoNotificationsEnabled: false,
        createdAt: "2026-09-01T10:00:00.000Z"
      },
      active_silver: {
        name: "Silver Member",
        role: "member",
        tier: "silver",
        subscriptionExpiresAt: "2027-02-01T00:00:00.000Z",
        promoNotificationsEnabled: true
      },
      admin_user: {
        name: "Tahsin Ullah Tusher",
        role: "admin",
        email: "tahsinullahtusher999@gmail.com"
      }
    },
    pushSubscriptions: {
      eligible_bronze: {
        endpoint: "https://fcm.googleapis.com/fcm/send/fake-eligible",
        keys: { p256dh: "fake_p256dh_key_value_123456", auth: "fake_auth_1234" }
      }
    }
  });

  let saConfigured = false;
  let provideAdminDb = true;

  const app = express();
  app.use(express.json());
  mountPromoRoutes({
    app,
    safeAsync: (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next),
    verifyFirebaseIdToken: async (token) =>
      token === "admin-token"
        ? { localId: "qLF3AOrlPaX4Jv43zy2uOOKeq952", email: "tahsinullahtusher999@gmail.com", emailVerified: true }
        : token === "member-token"
        ? { localId: "eligible_bronze", email: "member@example.com", emailVerified: true }
        : null,
    verifyCallerIsAdmin: async (u) => u.localId === "qLF3AOrlPaX4Jv43zy2uOOKeq952",
    firebaseConfig: { projectId: "test-project", firestoreDatabaseId: "test-db" },
    getWebPushConfig: () => ({ configured: false, publicKey: "", privateKey: "", subject: "mailto:test@example.com" }),
    decryptPushRelay: () => null,
    normalizePushSub: (raw) => (raw?.endpoint?.startsWith("https://") ? raw : null),
    extractPushSubscriptions: (doc) => (doc?.endpoint ? [doc as any] : []),
    readFirestoreDocWithUserToken: async () => null,
    checkRateLimit: () => true,
    adminDbProvider: () => (provideAdminDb ? fake.db : null),
    isServiceAccountConfiguredProvider: () => saConfigured
  });

  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    // -----------------------------------------------------------------------
    // (a) Cron rejects missing / wrong / non-admin CRON_SECRET
    // -----------------------------------------------------------------------
    process.env.CRON_SECRET = TEST_CRON_SECRET;
    const noAuth = await requestJson(server, "POST", "/api/promotions/cron");
    assert.equal(noAuth.status, 401, "(a) missing Authorization must be 401");

    const wrongSecret = await requestJson(server, "GET", "/api/promotions/cron", {
      Authorization: "Bearer wrong-secret-value"
    });
    assert.equal(wrongSecret.status, 401, "(a) wrong CRON_SECRET must be 401");

    const memberTokenTry = await requestJson(server, "POST", "/api/promotions/cron", {
      Authorization: "Bearer member-token"
    });
    assert.equal(memberTokenTry.status, 401, "(a) member token must be rejected on cron");
    console.log("PASS (a): /api/promotions/cron rejects missing, wrong CRON_SECRET, and non-admin tokens (401)");

    // -----------------------------------------------------------------------
    // (c) Status endpoint reports true/false accurately with zero secret leak
    // -----------------------------------------------------------------------
    delete process.env.CRON_SECRET;
    saConfigured = false;
    const statusOff = await requestJson(server, "GET", "/api/promotions/status", {
      Authorization: "Bearer admin-token"
    });
    assert.equal(statusOff.status, 200);
    assert.equal(statusOff.json.cronSecretConfigured, false);
    assert.equal(statusOff.json.serviceAccountConfigured, false);
    assert.equal(statusOff.json.runnerConfigured, false);

    process.env.CRON_SECRET = TEST_CRON_SECRET;
    saConfigured = true;
    const statusOn = await requestJson(server, "GET", "/api/promotions/status", {
      Authorization: "Bearer admin-token"
    });
    assert.equal(statusOn.status, 200);
    assert.equal(statusOn.json.cronSecretConfigured, true);
    assert.equal(statusOn.json.serviceAccountConfigured, true);
    assert.equal(statusOn.json.runnerConfigured, true);
    assert.equal(statusOn.raw.includes(TEST_CRON_SECRET), false, "(c) must never leak CRON_SECRET");
    assert.equal(statusOn.raw.includes(TEST_SA_SECRET), false, "(c) must never leak service account");
    assert.equal(statusOn.raw.includes("private_key"), false, "(c) must never expose private_key field");

    const statusMemberForbidden = await requestJson(server, "GET", "/api/promotions/status", {
      Authorization: "Bearer member-token"
    });
    assert.equal(statusMemberForbidden.status, 403, "(c) non-admin cannot read status");
    console.log("PASS (c): /api/promotions/status reports configured booleans accurately with zero secret leakage");

    // -----------------------------------------------------------------------
    // (b) Missing service account returns configured:false cleanly;
    //     With Admin SDK DB configured, manual test run targets ONLY eligible member and writes sent-log
    // -----------------------------------------------------------------------
    provideAdminDb = false;
    const missingSaRes = await requestJson(server, "POST", "/api/promotions/cron", {
      Authorization: `Bearer ${TEST_CRON_SECRET}`
    });
    assert.equal(missingSaRes.status, 200);
    assert.equal(missingSaRes.json.configured, false);
    assert.equal(missingSaRes.json.reason, "missing_service_account");

    provideAdminDb = true;
    const runRes = await requestJson(server, "POST", "/api/promotions/cron", {
      Authorization: `Bearer ${TEST_CRON_SECRET}`
    });
    assert.equal(runRes.status, 200);
    assert.equal(runRes.json.success, true);
    assert.equal(runRes.json.configured, true);
    assert.equal(runRes.json.skippedOptOut, 1, "(b) opted-out member must be skipped");

    const sentLogEntries = fake.writes.filter((w) => w.collection === "promo_sent_log");
    assert.equal(sentLogEntries.length, 1, "(b) exactly one promo_sent_log entry must be written");
    assert.equal(sentLogEntries[0].data.userId, "eligible_bronze", "(b) only eligible member receives promo log");
    assert.equal(sentLogEntries[0].data.campaignId, "subscription_purchase");

    const inboxEntries = fake.writes.filter((w) => w.collection === "promo_inbox");
    assert.equal(inboxEntries.length, 1, "(b) exactly one promo_inbox card must be created");
    assert.equal(inboxEntries[0].data.userId, "eligible_bronze");
    assert.equal(Object.keys(fake.store.promo_sent_log).some((k) => k.includes("opted_out_bronze")), false);
    assert.equal(Object.keys(fake.store.promo_sent_log).some((k) => k.includes("active_silver")), false);
    assert.equal(Object.keys(fake.store.promo_sent_log).some((k) => k.includes("admin_user")), false);
    console.log("PASS (b): Admin SDK cron run evaluates all members, writes promo_sent_log + promo_inbox ONLY for eligible member");
  } finally {
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
    server.close();
  }
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
