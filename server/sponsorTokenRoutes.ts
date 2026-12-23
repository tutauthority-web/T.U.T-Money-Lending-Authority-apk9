import type express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import {
  auditAndRepairWithStore,
  createFirestoreTokenStore,
  ensureTokensForCampaignWithStore,
  getInMemoryRecentTokenFailures,
  reissueTokensForCampaignWithStore,
  testCampaignLinksWithStore,
  validateAndResolveTokenEncryptionKey,
  type SponsorTokenErrorCode
} from './sponsorTokenService';

export interface SponsorTokenRoutesDeps {
  app: express.Express;
  safeAsync: (fn: express.RequestHandler) => express.RequestHandler;
  getAdminDb: () => Firestore | null;
  verifyAdminRequest: (req: express.Request) => Promise<{ uid: string; email: string; name: string }>;
  encryptionSecret: string;
}

export function mountSponsorTokenAdminRoutes({
  app,
  safeAsync,
  getAdminDb,
  verifyAdminRequest,
  encryptionSecret
}: SponsorTokenRoutesDeps): void {
  function ensureKeyOrRespond(res: express.Response): boolean {
    try {
      validateAndResolveTokenEncryptionKey(encryptionSecret);
      return true;
    } catch (err: any) {
      res.status(503).json({
        success: false,
        errorCode: 'ENCRYPTION_KEY_MISSING',
        message:
          err?.message ||
          'TUT_TOKEN_ENCRYPTION_KEY is missing or must be at least 32 characters.'
      });
      return false;
    }
  }

  async function writeAudit(
    adminDb: Firestore,
    action: string,
    details: string,
    actor: string,
    severity: 'info' | 'warning' = 'info'
  ) {
    await adminDb
      .collection('audit_logs')
      .add({
        action,
        details,
        actor,
        severity,
        createdAt: new Date().toISOString()
      })
      .catch(() => {});
  }

  // ── 1. ADMIN: Token Audit Report + Failure Counts (read-only dry run) ──
  app.get(
    '/api/sponsorship/admin/token-audit',
    safeAsync(async (req, res) => {
      try {
        await verifyAdminRequest(req);
        if (!ensureKeyOrRespond(res)) return;
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const store = createFirestoreTokenStore(adminDb);
        const [report, persistedFailures] = await Promise.all([
          auditAndRepairWithStore({
            store,
            encryptionSecret,
            actor: 'admin_audit_view',
            applyRepairs: false
          }),
          store.listRecentFailures(100)
        ]);
        const memFailures = getInMemoryRecentTokenFailures(100);
        const failures = [...memFailures, ...persistedFailures]
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .slice(0, 100);

        const nowMs = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        const byReason: Partial<Record<SponsorTokenErrorCode, number>> = {};
        let last24hCount = 0;

        for (const f of failures) {
          byReason[f.reasonCode] = (byReason[f.reasonCode] || 0) + 1;
          const t = new Date(f.createdAt).getTime();
          if (Number.isFinite(t) && nowMs - t <= dayMs) {
            last24hCount++;
          }
        }

        return res.json({
          success: true,
          report,
          failures: {
            total: failures.length,
            last24h: last24hCount,
            byReason,
            recent: failures.slice(0, 15)
          }
        });
      } catch (err: any) {
        const status = err?.status || 500;
        return res.status(status).json({
          success: false,
          errorCode: status === 403 ? 'ADMIN_ONLY' : 'SERVER_ERROR',
          message: err?.message || 'অডিট রিপোর্ট লোড করা যায়নি।'
        });
      }
    })
  );

  // ── 2. ADMIN: Audit & Repair ALL Existing Campaigns (preserves issued links) ──
  app.post(
    '/api/sponsorship/admin/token-audit/repair',
    safeAsync(async (req, res) => {
      try {
        const admin = await verifyAdminRequest(req);
        if (!ensureKeyOrRespond(res)) return;
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const store = createFirestoreTokenStore(adminDb);
        const report = await auditAndRepairWithStore({
          store,
          encryptionSecret,
          actor: admin.email,
          applyRepairs: true
        });

        await writeAudit(
          adminDb,
          'SPONSOR_TOKENS_AUDIT_REPAIR',
          `Audited ${report.totalCampaigns} campaign(s): ${report.alreadyHealthy} healthy, ${report.repaired} repaired, ${report.reissueRequired} need reissue.`,
          admin.email,
          report.reissueRequired > 0 ? 'warning' : 'info'
        );

        return res.json({
          success: true,
          report
        });
      } catch (err: any) {
        const status = err?.status || 500;
        return res.status(status).json({
          success: false,
          errorCode: status === 403 ? 'ADMIN_ONLY' : 'SERVER_ERROR',
          message: err?.message || 'মেরামত সম্পন্ন করা যায়নি।'
        });
      }
    })
  );

  // ── 3. ADMIN: Ensure valid rec_ & mer_ tokens exist for a campaign (never overwrites active tokens) ──
  app.post(
    '/api/sponsorship/admin/ensure-tokens',
    safeAsync(async (req, res) => {
      try {
        const admin = await verifyAdminRequest(req);
        if (!ensureKeyOrRespond(res)) return;
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const campaignId = String(req.body?.campaignId || '').trim();
        if (!campaignId || campaignId.length > 120 || !/^[A-Za-z0-9_-]+$/.test(campaignId)) {
          return res.status(400).json({ success: false, message: 'সঠিক campaignId দিন।' });
        }

        const store = createFirestoreTokenStore(adminDb);
        const camp = await store.getCampaign(campaignId);
        if (!camp) {
          return res.status(404).json({ success: false, message: 'ক্যাম্পেইনটি পাওয়া যায়নি।' });
        }

        const ensured = await ensureTokensForCampaignWithStore({
          store,
          campaignId,
          encryptionSecret,
          createdBy: admin.email
        });

        const testReport = await testCampaignLinksWithStore({
          store,
          campaignId,
          encryptionSecret
        });

        if (!testReport.ok) {
          await store.updateCampaign(campaignId, {
            status: 'draft',
            linksStatus: 'reissue_required',
            linksUpdatedAt: new Date().toISOString()
          });
          return res.status(500).json({
            success: false,
            message: 'টোকেন যাচাই ব্যর্থ হয়েছে — ক্যাম্পেইনটি খসড়া (draft) হিসেবে রাখা হয়েছে।',
            testReport
          });
        }

        if (req.body?.activate === true) {
          await store.updateCampaign(campaignId, {
            status: 'active',
            linksStatus: 'healthy',
            linksUpdatedAt: new Date().toISOString()
          });
        }

        return res.json({
          success: true,
          recordToken: ensured.recordToken,
          merchantToken: ensured.merchantToken,
          recordCreated: ensured.recordCreated,
          merchantCreated: ensured.merchantCreated,
          urls: {
            record: `/sponsor-record/${encodeURIComponent(ensured.recordToken)}`,
            merchant: `/merchant/${encodeURIComponent(ensured.merchantToken)}`,
            verify: `/verify-coupon?campaign=${encodeURIComponent(campaignId)}`
          },
          testReport
        });
      } catch (err: any) {
        const status = err?.status || 500;
        return res.status(status).json({
          success: false,
          message: err?.message || 'টোকেন তৈরি করা যায়নি।'
        });
      }
    })
  );

  // ── 4. ADMIN: Explicit One-Click Reissue (revokes old link(s) + creates fresh rec_/mer_) ──
  app.post(
    '/api/sponsorship/admin/reissue-tokens',
    safeAsync(async (req, res) => {
      try {
        const admin = await verifyAdminRequest(req);
        if (!ensureKeyOrRespond(res)) return;
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const campaignId = String(req.body?.campaignId || '').trim();
        const rawWhich = String(req.body?.which || 'both').trim();
        const which: 'record' | 'merchant' | 'both' =
          rawWhich === 'record' || rawWhich === 'merchant' ? rawWhich : 'both';

        if (!campaignId || campaignId.length > 120 || !/^[A-Za-z0-9_-]+$/.test(campaignId)) {
          return res.status(400).json({ success: false, message: 'সঠিক campaignId দিন।' });
        }

        const store = createFirestoreTokenStore(adminDb);
        const camp = await store.getCampaign(campaignId);
        if (!camp) {
          return res.status(404).json({ success: false, message: 'ক্যাম্পেইনটি পাওয়া যায়নি।' });
        }

        const result = await reissueTokensForCampaignWithStore({
          store,
          campaignId,
          encryptionSecret,
          actor: admin.email,
          which
        });

        await writeAudit(
          adminDb,
          'SPONSOR_LINKS_REISSUED',
          `Admin (${admin.email}) reissued ${which} token(s) for ${camp.companyName || campaignId} (${result.revokedCount} old token(s) revoked).`,
          admin.email,
          'warning'
        );

        const testReport = await testCampaignLinksWithStore({
          store,
          campaignId,
          encryptionSecret
        });

        return res.json({
          success: true,
          recordToken: result.recordToken,
          merchantToken: result.merchantToken,
          revokedCount: result.revokedCount,
          urls: {
            record: `/sponsor-record/${encodeURIComponent(result.recordToken)}`,
            merchant: `/merchant/${encodeURIComponent(result.merchantToken)}`,
            verify: `/verify-coupon?campaign=${encodeURIComponent(campaignId)}`
          },
          testReport
        });
      } catch (err: any) {
        const status = err?.status || 500;
        return res.status(status).json({
          success: false,
          message: err?.message || 'লিংক পুনরায় ইস্যু করা যায়নি।'
        });
      }
    })
  );

  // ── 5. ADMIN: Server-side Link Test ("লিংক পরীক্ষা") for all 3 links ──
  app.post(
    '/api/sponsorship/admin/test-links',
    safeAsync(async (req, res) => {
      try {
        await verifyAdminRequest(req);
        if (!ensureKeyOrRespond(res)) return;
        const adminDb = getAdminDb();
        if (!adminDb) {
          return res.status(503).json({
            success: false,
            errorCode: 'SERVER_ERROR',
            message: 'সার্ভারে সাময়িক সমস্যা হয়েছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
          });
        }

        const campaignId = String(req.body?.campaignId || '').trim();
        if (!campaignId || campaignId.length > 120 || !/^[A-Za-z0-9_-]+$/.test(campaignId)) {
          return res.status(400).json({ success: false, message: 'সঠিক campaignId দিন।' });
        }

        const store = createFirestoreTokenStore(adminDb);
        const testReport = await testCampaignLinksWithStore({
          store,
          campaignId,
          encryptionSecret
        });

        return res.json({
          success: true,
          testReport
        });
      } catch (err: any) {
        const status = err?.status || 500;
        return res.status(status).json({
          success: false,
          message: err?.message || 'লিংক পরীক্ষা করা যায়নি।'
        });
      }
    })
  );
}
