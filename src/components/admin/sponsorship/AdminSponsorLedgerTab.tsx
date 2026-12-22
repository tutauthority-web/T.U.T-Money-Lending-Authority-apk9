import React, { useMemo, useState } from 'react';
import { Firestore } from 'firebase/firestore';
import {
  Banknote,
  Receipt,
  Search,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Ticket,
  X,
  Loader2,
  ShieldCheck,
  ExternalLink,
  QrCode,
  ShieldOff,
  ShieldAlert
} from 'lucide-react';
import { auth } from '../../../firebase';
import type {
  LiveSponsoredCampaign,
  SponsorCouponDoc,
  SponsorLedgerEntryDoc,
  SponsorPinDoc
} from '../../../types/sponsorship';
import {
  adminLookupCouponByCode,
  adminRedeemCoupon,
  ensureSponsorPinDoc,
  regenerateSponsorPin,
  regenerateSponsorRecordToken
} from '../../../services/sponsorshipService';
import {
  buildCampaignVerifyUrl,
  buildMerchantUrl,
  buildSponsorOwnerShareMessage,
  buildSponsorRecordShareMessage,
  buildSponsorRecordUrl
} from '../../../utils/sponsorshipShare';
import { testCampaignLinksClient } from '../../../services/sponsorTokenClient';
import { ShareActionsBar } from '../../sponsorship/ShareActionsBar';

interface AdminSponsorLedgerTabProps {
  db: Firestore;
  ledgerEntries: SponsorLedgerEntryDoc[];
  campaigns: LiveSponsoredCampaign[];
  adminEmail: string;
  logAuditEvent: (action: string, details: string, severity?: 'info' | 'warning' | 'critical') => Promise<void>;
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
}

export const AdminSponsorLedgerTab: React.FC<AdminSponsorLedgerTabProps> = ({
  db,
  ledgerEntries,
  campaigns,
  adminEmail,
  logAuditEvent,
  addToast
}) => {
  const [receiptModal, setReceiptModal] = useState<SponsorLedgerEntryDoc | null>(null);
  const [receiptRecordToken, setReceiptRecordToken] = useState<string>('');
  const [pinModal, setPinModal] = useState<SponsorPinDoc | null>(null);
  const [pinMerchantToken, setPinMerchantToken] = useState<string>('');
  const [loadingPinId, setLoadingPinId] = useState<string | null>(null);
  const [regenTokenBusy, setRegenTokenBusy] = useState(false);
  const [revokeSessionsBusy, setRevokeSessionsBusy] = useState(false);
  const [confirmRegenToken, setConfirmRegenToken] = useState(false);

  // Manual coupon lookup & redeem
  const [couponQuery, setCouponQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [foundCoupon, setFoundCoupon] = useState<SponsorCouponDoc | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const summary = useMemo(() => {
    const totalIncome = ledgerEntries.reduce((s, e) => s + (Number(e.paidAmount) || 0), 0);
    const totalDue = ledgerEntries.reduce((s, e) => s + (Number(e.dueAmount) || 0), 0);
    const activeSponsors = campaigns.filter((c) => c.status === 'active').length;
    const totalClaims = campaigns.reduce((s, c) => s + (Number(c.claimsCount) || 0), 0);
    const totalRedeemed = campaigns.reduce((s, c) => s + (Number(c.redeemedCount) || 0), 0);
    return { totalIncome, totalDue, activeSponsors, totalClaims, totalRedeemed };
  }, [ledgerEntries, campaigns]);

  const sortedLedger = useMemo(
    () =>
      [...ledgerEntries].sort((a, b) =>
        String(b.recordedAt || '').localeCompare(String(a.recordedAt || ''))
      ),
    [ledgerEntries]
  );

  const handleOpenReceipt = async (entry: SponsorLedgerEntryDoc) => {
    setReceiptModal(entry);
    setReceiptRecordToken('');
    try {
      const pinDoc = await ensureSponsorPinDoc(db, entry.campaignId, entry.businessName, adminEmail);
      setReceiptRecordToken(pinDoc.recordToken || '');
    } catch {
      // Optional enrichment; receipt still opens cleanly
    }
  };

  const handleOpenPin = async (campaignId: string, businessName: string) => {
    setLoadingPinId(campaignId);
    setConfirmRegenToken(false);
    try {
      const docData = await ensureSponsorPinDoc(db, campaignId, businessName, adminEmail);
      setPinModal(docData);
      setPinMerchantToken(docData.merchantToken || '');
    } catch (err: any) {
      addToast('PIN Error', err?.message || 'Could not load sponsor PIN.', 'warning');
    } finally {
      setLoadingPinId(null);
    }
  };

  const handleRegeneratePin = async () => {
    if (!pinModal) return;
    setLoadingPinId(pinModal.campaignId);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        const resp = await fetch('/api/sponsorship/admin/reset-owner-pin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({
            campaignId: pinModal.campaignId,
            businessName: pinModal.businessName
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.success && data?.pin) {
          setPinModal((prev) => (prev ? { ...prev, pin: String(data.pin) } : null));
          await logAuditEvent(
            'SPONSOR_OWNER_PIN_RESET',
            `Reset Owner PIN (scrypt) for ${pinModal.businessName} (${pinModal.campaignId}) and revoked ${Number(data.revokedSessions || 0)} session(s)`,
            'warning'
          );
          addToast(
            'PIN Reset',
            `New Owner PIN issued & ${Number(data.revokedSessions || 0)} device session(s) revoked.`,
            'success'
          );
          return;
        }
        if (resp.status >= 400 && resp.status < 500) {
          throw new Error(data?.message || 'Could not reset PIN.');
        }
      }

      const fresh = await regenerateSponsorPin(db, pinModal.campaignId, pinModal.businessName);
      setPinModal(fresh);
      if (fresh.merchantToken) setPinMerchantToken(fresh.merchantToken);
      await logAuditEvent(
        'SPONSOR_PIN_REGENERATED',
        `Regenerated coupon PIN for ${pinModal.businessName} (${pinModal.campaignId})`,
        'warning'
      );
      addToast('PIN Updated', `New 4-digit PIN issued for ${pinModal.businessName}. Old PIN stopped working.`, 'success');
    } catch (err: any) {
      addToast('Failed', err?.message || 'Could not regenerate PIN.', 'warning');
    } finally {
      setLoadingPinId(null);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!pinModal || revokeSessionsBusy) return;
    setRevokeSessionsBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Admin sign-in session missing.');
      const resp = await fetch('/api/sponsorship/admin/revoke-sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          campaignId: pinModal.campaignId,
          businessName: pinModal.businessName
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.message || 'Could not revoke sessions.');
      }
      await logAuditEvent(
        'SPONSOR_MERCHANT_SESSIONS_REVOKED',
        `Revoked ${Number(data.revokedSessions || 0)} merchant session(s) for ${pinModal.businessName} (${pinModal.campaignId})`,
        'warning'
      );
      addToast(
        'Sessions Revoked',
        `${Number(data.revokedSessions || 0)} active device session(s) logged out.`,
        'success'
      );
    } catch (err: any) {
      addToast('Revoke Failed', err?.message || 'Could not revoke sessions.', 'warning');
    } finally {
      setRevokeSessionsBusy(false);
    }
  };

  const handleRegenerateRecordToken = async () => {
    if (!pinModal || regenTokenBusy) return;
    setRegenTokenBusy(true);
    try {
      const fresh = await regenerateSponsorRecordToken(
        db,
        pinModal.campaignId,
        pinModal.businessName,
        adminEmail
      );
      setPinModal(fresh);
      if (fresh.merchantToken) setPinMerchantToken(fresh.merchantToken);
      setConfirmRegenToken(false);
      await logAuditEvent(
        'SPONSOR_RECORD_TOKEN_REGENERATED',
        `Regenerated permanent record link token for ${pinModal.businessName} (${pinModal.campaignId})`,
        'warning'
      );
      addToast('Record Link Rotated', 'Old record link stopped working immediately.', 'success');
    } catch (err: any) {
      addToast('Rotation Failed', err?.message || 'Could not regenerate record link.', 'warning');
    } finally {
      setRegenTokenBusy(false);
    }
  };

  const handleLookupCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setFoundCoupon(null);
    setLookingUp(true);
    try {
      const res = await adminLookupCouponByCode(db, couponQuery);
      if (!res) {
        setLookupError('No coupon found matching that code.');
      } else {
        setFoundCoupon(res);
      }
    } catch (err: any) {
      setLookupError(err?.message || 'Lookup failed.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleManualRedeem = async () => {
    if (!foundCoupon || redeeming) return;
    setRedeeming(true);
    try {
      const updated = await adminRedeemCoupon(db, foundCoupon, adminEmail);
      setFoundCoupon(updated);
      await logAuditEvent(
        'SPONSOR_COUPON_REDEEMED',
        `Admin manually redeemed coupon ${foundCoupon.code} for ${foundCoupon.businessName}`,
        'info'
      );
      addToast('Coupon Redeemed', `${foundCoupon.code} marked as Used.`, 'success');
    } catch (err: any) {
      addToast('Redeem Failed', err?.message || 'Could not redeem coupon.', 'warning');
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 text-amber-400" />
        <span>
          Separate Sponsorship Income Ledger — completely isolated from member Reserve Pool and deposits.
        </span>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Income', value: `৳${summary.totalIncome.toLocaleString()}`, tone: 'text-emerald-300' },
          { label: 'Active Sponsors', value: String(summary.activeSponsors), tone: 'text-amber-300' },
          { label: 'Claims', value: String(summary.totalClaims), tone: 'text-blue-300' },
          { label: 'Redeemed', value: String(summary.totalRedeemed), tone: 'text-purple-300' },
          { label: 'Due Amount', value: `৳${summary.totalDue.toLocaleString()}`, tone: 'text-rose-300' }
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl bg-[#0B1326] border border-white/10 p-3.5">
            <div className="text-[11px] font-semibold text-slate-400">{kpi.label}</div>
            <div className={`text-xl font-black font-mono mt-1 ${kpi.tone}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Manual Coupon Lookup & Redeem */}
      <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-4 space-y-3">
        <div className="text-xs font-black text-white flex items-center gap-2">
          <Ticket className="w-4 h-4 text-amber-400" />
          Manual Coupon Lookup & Redeem
        </div>
        <form onSubmit={handleLookupCoupon} className="flex flex-wrap gap-2">
          <input
            value={couponQuery}
            onChange={(e) => setCouponQuery(e.target.value.toUpperCase())}
            placeholder="Enter coupon code (e.g. TUT-XXXX-XXXXXX)"
            className="flex-1 min-w-[200px] rounded-xl bg-[#070D19] border border-white/15 px-3 py-2 text-xs font-mono uppercase text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            disabled={lookingUp}
            className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs cursor-pointer inline-flex items-center gap-1.5"
          >
            {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Lookup
          </button>
        </form>
        {lookupError && <div className="text-xs text-rose-300">{lookupError}</div>}
        {foundCoupon && (
          <div className="rounded-xl bg-[#070D19] border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-mono font-black text-amber-300">{foundCoupon.code}</div>
              <div className="text-white font-bold">
                {foundCoupon.businessName} — {foundCoupon.offerHeadline}
              </div>
              <div className="text-slate-400">
                Member: {foundCoupon.memberName || foundCoupon.userId} · Exp: {foundCoupon.expiryDate} · Status:{' '}
                <strong className="uppercase">{foundCoupon.status}</strong>
              </div>
            </div>
            {foundCoupon.status === 'active' ? (
              <button
                type="button"
                disabled={redeeming}
                onClick={handleManualRedeem}
                className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {redeeming ? 'Redeeming...' : 'Mark Redeemed'}
              </button>
            ) : (
              <span className="px-2.5 py-1 rounded bg-white/5 text-slate-400 font-bold uppercase text-[10px]">
                {foundCoupon.status}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Ledger Table */}
      <div className="rounded-2xl bg-[#0B1326] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2 text-xs font-black text-white">
          <Banknote className="w-4 h-4 text-emerald-400" />
          Sponsorship Payment Ledger ({sortedLedger.length})
        </div>
        {sortedLedger.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No sponsorship payments recorded yet. Approve a sponsor application to populate this ledger.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#070D19] text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Receipt</th>
                  <th className="px-4 py-2.5">Business</th>
                  <th className="px-4 py-2.5">Package</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Paid / Due</th>
                  <th className="px-4 py-2.5">Method / TrxID</th>
                  <th className="px-4 py-2.5">Dates</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {sortedLedger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-mono text-amber-300">{entry.receiptNo}</td>
                    <td className="px-4 py-3 font-bold text-white">{entry.businessName}</td>
                    <td className="px-4 py-3 text-slate-300">{entry.packageName}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                          entry.paymentStatus === 'paid'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                            : entry.paymentStatus === 'partial'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                        }`}
                      >
                        {entry.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <span className="text-emerald-300">৳{entry.paidAmount}</span>
                      {entry.dueAmount > 0 && (
                        <span className="text-rose-300"> / ৳{entry.dueAmount} due</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-300">
                      {entry.paymentMethod}
                      {entry.trxId ? ` · ${entry.trxId}` : ''}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                      {entry.startDate} → {entry.endDate}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenPin(entry.campaignId, entry.businessName)}
                        disabled={loadingPinId === entry.campaignId}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" /> PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenReceipt(entry)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Receipt className="w-3 h-3" /> Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white text-slate-950 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                  T.U.T. Sponsorship Income Receipt
                </div>
                <div className="text-base font-black text-slate-950">{receiptModal.businessName}</div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Receipt No</span>
                <span className="font-mono font-bold">{receiptModal.receiptNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Package</span>
                <span className="font-bold">{receiptModal.packageName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Campaign Dates</span>
                <span className="font-mono">
                  {receiptModal.startDate} to {receiptModal.endDate}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method</span>
                <span className="font-bold">{receiptModal.paymentMethod}</span>
              </div>
              {receiptModal.trxId && (
                <div className="flex justify-between">
                  <span className="text-slate-500">TrxID</span>
                  <span className="font-mono font-bold">{receiptModal.trxId}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="font-bold">Paid Amount</span>
                <span className="font-mono font-black text-emerald-700 text-sm">
                  ৳{receiptModal.paidAmount}
                </span>
              </div>
              {receiptModal.dueAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Due Amount</span>
                  <span className="font-mono font-bold text-rose-600">৳{receiptModal.dueAmount}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Recorded At</span>
                <span className="font-mono text-[11px]">
                  {new Date(receiptModal.recordedAt).toLocaleString('en-GB')}
                </span>
              </div>
            </div>
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              {(() => {
                const recUrl = receiptRecordToken
                  ? buildSponsorRecordUrl(receiptRecordToken)
                  : buildCampaignVerifyUrl(receiptModal.campaignId);
                const recMsg = buildSponsorRecordShareMessage({
                  businessName: receiptModal.businessName,
                  packageName: receiptModal.packageName,
                  startDate: receiptModal.startDate,
                  endDate: receiptModal.endDate,
                  recordUrl: recUrl
                });
                return (
                  <ShareActionsBar
                    title={`${receiptModal.businessName} — Receipt ${receiptModal.receiptNo}`}
                    url={recUrl}
                    message={recMsg}
                    compact
                    onFeedback={(msg) => addToast('Share', msg, 'success')}
                    validateBeforeAction={async () => {
                      const report = await testCampaignLinksClient(receiptModal.campaignId);
                      if (report.links.record.ok) return { ok: true };
                      return {
                        ok: false,
                        errorMessage: `রেকর্ড লিংক যাচাই ব্যর্থ: ${report.links.record.message}`
                      };
                    }}
                  />
                );
              })()}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptModal(null)}
                  className="px-4 py-2 rounded-lg bg-slate-200 text-slate-900 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sponsor PIN + Record Link + Verify Link + Universal Share Modal */}
      {pinModal && (() => {
        const linkedLedger = sortedLedger.find((l) => l.campaignId === pinModal.campaignId);
        const recordUrl = pinModal.recordToken ? buildSponsorRecordUrl(pinModal.recordToken) : '';
        const verifyUrl = buildCampaignVerifyUrl(pinModal.campaignId);
        const merchantUrl = buildMerchantUrl(
          pinMerchantToken || pinModal.recordToken || pinModal.campaignId
        );
        const ownerMsg = buildSponsorOwnerShareMessage({
          businessName: pinModal.businessName,
          packageName: linkedLedger?.packageName || 'Sponsorship',
          startDate: linkedLedger?.startDate || '-',
          endDate: linkedLedger?.endDate || '-',
          receiptNo: linkedLedger?.receiptNo,
          merchantUrl,
          recordUrl: recordUrl || verifyUrl,
          verifyUrl,
          pin: pinModal.pin
        });

        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#0B1326] border border-amber-500/35 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-black text-white">
                  {pinModal.businessName} — Sponsor PIN & Links
                </h3>
                <button
                  type="button"
                  onClick={() => setPinModal(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-center text-3xl font-mono font-black tracking-[0.3em] text-amber-300 bg-slate-950 rounded-xl py-4 border border-white/10">
                {pinModal.pin}
              </div>
              <p className="text-[11px] text-slate-400 text-center">
                গোপন PIN, কারো সঙ্গে শেয়ার করবেন না। PIN কখনো URL বা রেকর্ড পেজে থাকে না।
              </p>

              {/* Merchant Mode Link */}
              <div className="rounded-xl bg-[#070D19] border border-amber-500/30 p-3 space-y-1 text-left">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-amber-300 inline-flex items-center gap-1">
                    <QrCode className="w-3 h-3" /> Merchant Mode Link
                  </span>
                  <a
                    href={merchantUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="font-mono text-[10.5px] text-slate-300 break-all bg-black/30 rounded-lg px-2 py-1.5 border border-white/5">
                  {merchantUrl}
                </div>
              </div>

              {/* Permanent Record Link */}
              <div className="rounded-xl bg-[#070D19] border border-white/10 p-3 space-y-2 text-left">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-white">Permanent Record Link</span>
                  {recordUrl && (
                    <a
                      href={recordUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                    >
                      Open <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <div className="font-mono text-[10.5px] text-slate-300 break-all bg-black/30 rounded-lg px-2 py-1.5 border border-white/5">
                  {recordUrl || 'Token unavailable'}
                </div>
                {!confirmRegenToken ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRegenToken(true)}
                    className="text-[11px] text-rose-300 hover:text-rose-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Regenerate Record Link</span>
                  </button>
                ) : (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-2 space-y-1.5">
                    <p className="text-[11px] text-rose-200">
                      পুরনো রেকর্ড লিংক সাথে সাথে বন্ধ হয়ে যাবে। নিশ্চিত?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={regenTokenBusy}
                        onClick={handleRegenerateRecordToken}
                        className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {regenTokenBusy ? 'Updating...' : 'Yes, Regenerate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRegenToken(false)}
                        className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Verify Link */}
              <div className="rounded-xl bg-[#070D19] border border-white/10 p-3 space-y-1 text-left">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-white">Dedicated Verify Link</span>
                  <a
                    href={verifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="font-mono text-[10.5px] text-slate-300 break-all bg-black/30 rounded-lg px-2 py-1.5 border border-white/5">
                  {verifyUrl}
                </div>
              </div>

              <ShareActionsBar
                title={`${pinModal.businessName} — T.U.T. Sponsorship`}
                url={recordUrl || verifyUrl}
                message={ownerMsg}
                compact
                onFeedback={(msg) => addToast('Share', msg, 'success')}
                validateBeforeAction={async () => {
                  const report = await testCampaignLinksClient(pinModal.campaignId);
                  if (report.ok) return { ok: true };
                  const broken: string[] = [];
                  if (!report.links.record.ok) broken.push(`Record: ${report.links.record.message}`);
                  if (!report.links.merchant.ok) broken.push(`Merchant: ${report.links.merchant.message}`);
                  if (!report.links.verify.ok) broken.push(`Verify: ${report.links.verify.message}`);
                  return {
                    ok: false,
                    errorMessage: `লিংক যাচাই ব্যর্থ — কপি/শেয়ার বন্ধ রাখা হয়েছে (${broken.join(' | ')})`
                  };
                }}
              />

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRegeneratePin}
                  disabled={loadingPinId === pinModal.campaignId}
                  className="flex-1 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Reset PIN
                </button>
                <button
                  type="button"
                  onClick={handleRevokeAllSessions}
                  disabled={revokeSessionsBusy}
                  className="flex-1 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <ShieldOff className="w-3.5 h-3.5" /> Revoke Sessions
                </button>
                <button
                  type="button"
                  onClick={() => setPinModal(null)}
                  className="w-full py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
