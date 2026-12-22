import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  TestTube2,
  Wrench,
  XCircle
} from 'lucide-react';
import {
  fetchTokenAuditReportClient,
  reissueCampaignTokensClient,
  runTokenAuditRepairClient,
  testCampaignLinksClient,
  type ClientCampaignLinksTestReport,
  type ClientTokenAuditResponse
} from '../../../services/sponsorTokenClient';

interface AdminLinkHealthPanelProps {
  addToast: (title: string, message: string, type?: 'success' | 'info' | 'warning') => void;
  logAuditEvent?: (action: string, details: string, severity?: 'info' | 'warning') => Promise<void>;
}

export const AdminLinkHealthPanel: React.FC<AdminLinkHealthPanelProps> = ({
  addToast,
  logAuditEvent
}) => {
  const [loading, setLoading] = useState(true);
  const [repairing, setRepairing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [audit, setAudit] = useState<ClientTokenAuditResponse | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ClientCampaignLinksTestReport>>({});
  const [confirmReissueTarget, setConfirmReissueTarget] = useState<{
    campaignId: string;
    businessName: string;
  } | null>(null);
  const [reissuingId, setReissuingId] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchTokenAuditReportClient();
      setAudit(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'অডিট রিপোর্ট লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleRepairAll = async () => {
    if (repairing) return;
    setRepairing(true);
    try {
      const data = await runTokenAuditRepairClient();
      setAudit((prev) => ({ ...data, failures: prev?.failures }));
      addToast(
        'অডিট ও মেরামত সম্পন্ন',
        `মোট ${data.report.totalCampaigns}টি: সুস্থ ${data.report.alreadyHealthy}, মেরামত ${data.report.repaired}, পুনরায় ইস্যু প্রয়োজন ${data.report.reissueRequired}`,
        data.report.reissueRequired > 0 ? 'warning' : 'success'
      );
      await logAuditEvent?.(
        'SPONSOR_TOKENS_AUDIT_REPAIR',
        `Repaired ${data.report.repaired} campaign(s), ${data.report.reissueRequired} need reissue.`,
        data.report.reissueRequired > 0 ? 'warning' : 'info'
      );
      void loadAudit();
    } catch (err: any) {
      addToast('মেরামত ব্যর্থ', err?.message || 'সব লিংক মেরামত করা যায়নি।', 'warning');
    } finally {
      setRepairing(false);
    }
  };

  const handleTestLinks = async (campaignId: string, businessName: string) => {
    setTestingId(campaignId);
    try {
      const result = await testCampaignLinksClient(campaignId);
      setTestResults((prev) => ({ ...prev, [campaignId]: result }));
      addToast(
        result.ok ? 'সব লিংক সক্রিয়' : 'লিংকে সমস্যা পাওয়া গেছে',
        result.ok
          ? `${businessName}: Record, Merchant ও Verify লিংক পরীক্ষা পাস করেছে।`
          : `${businessName}: একটি বা একাধিক লিংক কাজ করছে না।`,
        result.ok ? 'success' : 'warning'
      );
    } catch (err: any) {
      addToast('পরীক্ষা ব্যর্থ', err?.message || 'লিংক পরীক্ষা করা যায়নি।', 'warning');
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmReissue = async () => {
    if (!confirmReissueTarget) return;
    const { campaignId, businessName } = confirmReissueTarget;
    setReissuingId(campaignId);
    try {
      const res = await reissueCampaignTokensClient(campaignId, 'both');
      setTestResults((prev) => ({ ...prev, [campaignId]: res.testReport }));
      setConfirmReissueTarget(null);
      addToast(
        'নতুন লিংক ইস্যু হয়েছে',
        `${businessName}: নতুন Record ও Merchant লিংক তৈরি হয়েছে (${res.revokedCount}টি পুরাতন লিংক বাতিল)।`,
        'success'
      );
      await logAuditEvent?.(
        'SPONSOR_LINKS_REISSUED',
        `Reissued links for ${businessName} (${campaignId}).`,
        'warning'
      );
      void loadAudit();
    } catch (err: any) {
      addToast('ইস্যু ব্যর্থ', err?.message || 'নতুন লিংক ইস্যু করা যায়নি।', 'warning');
    } finally {
      setReissuingId(null);
    }
  };

  const report = audit?.report;
  const failures = audit?.failures;

  return (
    <section className="rounded-2xl bg-[#0B1326] border border-amber-500/25 p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            <span>স্পনসর ও মার্চেন্ট লিংক হেলথ অডিট</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            একক সার্ভার-সাইড টোকেন সার্ভিস (rec_ / mer_ · SHA-256 হ্যাশ · AES-256-GCM এনক্রিপ্টেড)।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAudit()}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>রিফ্রেশ</span>
          </button>
          <button
            type="button"
            disabled={repairing || loading}
            onClick={() => void handleRepairAll()}
            className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {repairing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
            <span>সব লিংক অডিট ও মেরামত করুন</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {report && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-xl bg-slate-950/60 border border-white/10 p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">মোট ক্যাম্পেইন</div>
            <div className="text-xl font-black font-mono text-white mt-0.5">{report.totalCampaigns}</div>
          </div>
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3">
            <div className="text-[10px] font-bold text-emerald-300 uppercase">ইতিমধ্যে সুস্থ</div>
            <div className="text-xl font-black font-mono text-emerald-300 mt-0.5">{report.alreadyHealthy}</div>
          </div>
          <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 p-3">
            <div className="text-[10px] font-bold text-sky-300 uppercase">মেরামত যোগ্য / হয়েছে</div>
            <div className="text-xl font-black font-mono text-sky-300 mt-0.5">{report.repaired}</div>
          </div>
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3">
            <div className="text-[10px] font-bold text-amber-300 uppercase">পুনরায় ইস্যু প্রয়োজন</div>
            <div className="text-xl font-black font-mono text-amber-300 mt-0.5">{report.reissueRequired}</div>
          </div>
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3">
            <div className="text-[10px] font-bold text-rose-300 uppercase">ব্যর্থ লুকআপ (২৪ ঘণ্টা)</div>
            <div className="text-xl font-black font-mono text-rose-300 mt-0.5">
              {failures?.last24h ?? 0}
              <span className="text-[10px] text-rose-200/70 font-normal ml-1">
                (মোট {failures?.total ?? 0})
              </span>
            </div>
          </div>
        </div>
      )}

      {failures && failures.total > 0 && (
        <div className="rounded-xl bg-slate-950/60 border border-rose-500/20 p-3 space-y-1.5">
          <div className="text-[11px] font-bold text-rose-300">
            সাম্প্রতিক ব্যর্থ টোকেন লুকআপের কারণ (কোনো পূর্ণ টোকেন লগ হয় না):
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(failures.byReason).map(([code, cnt]) => (
              <span
                key={code}
                className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] font-mono text-rose-200"
              >
                {code}: {cnt}
              </span>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-amber-400 mx-auto mb-2" />
          ক্যাম্পেইন লিংক যাচাই হচ্ছে...
        </div>
      ) : report && report.items.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">কোনো ক্যাম্পেইন নেই।</div>
      ) : report ? (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400 text-[10px] uppercase">
              <tr>
                <th className="px-3.5 py-2.5">ব্যবসা / ক্যাম্পেইন</th>
                <th className="px-3.5 py-2.5">অবস্থা</th>
                <th className="px-3.5 py-2.5">লিংক যাচাই</th>
                <th className="px-3.5 py-2.5 text-right">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {report.items.map((item) => {
                const tr = testResults[item.campaignId];
                return (
                  <tr key={item.campaignId} className="hover:bg-white/[0.02]">
                    <td className="px-3.5 py-3">
                      <div className="font-bold text-white">{item.businessName}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {item.campaignId} · {item.status}
                      </div>
                      {item.repairedActions.length > 0 && (
                        <div className="text-[10px] text-sky-300 mt-0.5">
                          {item.repairedActions.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      {item.linksStatus === 'reissue_required' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3" />
                          লিংক পুনরায় ইস্যু প্রয়োজন
                        </span>
                      ) : item.linksStatus === 'repaired' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-200 text-[10px] font-bold">
                          <Wrench className="w-3 h-3" />
                          মেরামত যোগ্য / সম্পন্ন
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          সুস্থ (v{item.recordVersion || 1}/v{item.merchantVersion || 1})
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-3">
                      {tr ? (
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                          {(['record', 'merchant', 'verify'] as const).map((k) => {
                            const entry = tr.links[k];
                            return (
                              <span
                                key={k}
                                title={entry.message}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                                  entry.ok
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                }`}
                              >
                                {entry.ok ? <CheckCircle2 className="w-2.5 h-2.5" /> : <XCircle className="w-2.5 h-2.5" />}
                                {k.toUpperCase()}
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-500">এখনো পরীক্ষা হয়নি</span>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={testingId === item.campaignId}
                          onClick={() => void handleTestLinks(item.campaignId, item.businessName)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {testingId === item.campaignId ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <TestTube2 className="w-3 h-3" />
                          )}
                          <span>লিংক পরীক্ষা</span>
                        </button>
                        <button
                          type="button"
                          disabled={reissuingId === item.campaignId}
                          onClick={() =>
                            setConfirmReissueTarget({
                              campaignId: item.campaignId,
                              businessName: item.businessName
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {item.linksStatus === 'reissue_required' ? 'পুনরায় ইস্যু' : 'Reissue'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Warning confirmation before revoking old link and reissuing */}
      {confirmReissueTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-2xl bg-[#0B1430] border border-amber-500/40 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-black text-white">লিংক পুনরায় ইস্যু করবেন?</h4>
                <p className="text-xs text-slate-300 mt-1">
                  <strong>{confirmReissueTarget.businessName}</strong>-এর পুরাতন Record ও Merchant লিংক
                  সাথে সাথে বন্ধ হয়ে যাবে। নতুন লিংক মার্চেন্টকে আবার পাঠাতে হবে।
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReissueTarget(null)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={reissuingId === confirmReissueTarget.campaignId}
                onClick={() => void handleConfirmReissue()}
                className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {reissuingId === confirmReissueTarget.campaignId ? 'ইস্যু হচ্ছে...' : 'হ্যাঁ, নতুন লিংক ইস্যু করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
