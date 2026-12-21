import React, { useMemo, useState } from 'react';
import { Firestore } from 'firebase/firestore';
import {
  CheckCircle2,
  XCircle,
  MessageCircle,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  Loader2,
  Clock
} from 'lucide-react';
import type { SponsorshipApplicationDoc } from '../../../types/sponsorship';
import {
  HALAL_CHECKLIST_ITEMS,
  HALAL_REJECT_REASONS,
  normalizeBangladeshWhatsapp
} from '../../../utils/sponsorshipEngine';
import {
  approveSponsorApplication,
  rejectSponsorApplication
} from '../../../services/sponsorshipService';

interface AdminSponsorApplicationsTabProps {
  db: Firestore;
  applications: SponsorshipApplicationDoc[];
  adminEmail: string;
  logAuditEvent: (action: string, details: string, severity?: 'info' | 'warning' | 'critical') => Promise<void>;
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
}

export const AdminSponsorApplicationsTab: React.FC<AdminSponsorApplicationsTabProps> = ({
  db,
  applications,
  adminEmail,
  logAuditEvent,
  addToast
}) => {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [selectedApp, setSelectedApp] = useState<SponsorshipApplicationDoc | null>(null);
  const [checklist, setChecklist] = useState({
    businessHalal: false,
    offerReal: false,
    noHaramProducts: false,
    termsClear: false
  });
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [rejectReasonPreset, setRejectReasonPreset] = useState(HALAL_REJECT_REASONS[0]);
  const [rejectReasonCustom, setRejectReasonCustom] = useState('');
  const [busy, setBusy] = useState(false);

  const [approvedPinModal, setApprovedPinModal] = useState<{
    businessName: string;
    whatsappNumber: string;
    pin: string;
    receiptNo: string;
    startDate: string;
    endDate: string;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  const filtered = useMemo(() => {
    const sorted = [...applications].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    if (filter === 'all') return sorted;
    return sorted.filter((a) => a.status === filter);
  }, [applications, filter]);

  const pendingCount = applications.filter((a) => a.status === 'pending').length;
  const allChecked =
    checklist.businessHalal &&
    checklist.offerReal &&
    checklist.noHaramProducts &&
    checklist.termsClear;

  const openReview = (app: SponsorshipApplicationDoc) => {
    setSelectedApp(app);
    setPaidAmountInput(String(app.expectedAmount));
    setChecklist({
      businessHalal: false,
      offerReal: false,
      noHaramProducts: false,
      termsClear: false
    });
    setRejectReasonPreset(HALAL_REJECT_REASONS[0]);
    setRejectReasonCustom('');
  };

  const handleApprove = async () => {
    if (!selectedApp || busy) return;
    if (!allChecked) {
      addToast('Halal Check Required', 'Please confirm all 4 halal & safety checklist items.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const paidVal = Math.max(0, Number(paidAmountInput));
      const res = await approveSponsorApplication({
        db,
        application: selectedApp,
        adminEmail,
        paidAmount: Number.isFinite(paidVal) ? paidVal : selectedApp.expectedAmount,
        halalChecklist: checklist
      });
      await logAuditEvent(
        'SPONSOR_APP_APPROVED',
        `Approved sponsor ${selectedApp.businessName} (${selectedApp.packageName}), paid ৳${paidVal}, receipt ${res.receiptNo}`,
        'info'
      );
      addToast('Sponsor Approved', `${selectedApp.businessName} is now live!`, 'success');
      setApprovedPinModal({
        businessName: selectedApp.businessName,
        whatsappNumber: selectedApp.whatsappNumber,
        pin: res.pin,
        receiptNo: res.receiptNo,
        startDate: res.startDate,
        endDate: res.endDate
      });
      setSelectedApp(null);
    } catch (err: any) {
      addToast('Approval Failed', err?.message || 'Could not approve application.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!selectedApp || busy) return;
    const reason = rejectReasonCustom.trim() || rejectReasonPreset;
    setBusy(true);
    try {
      await rejectSponsorApplication({
        db,
        applicationId: selectedApp.id,
        reason,
        adminEmail
      });
      await logAuditEvent(
        'SPONSOR_APP_REJECTED',
        `Rejected sponsor ${selectedApp.businessName}. Reason: ${reason}`,
        'warning'
      );
      addToast('Application Rejected', `${selectedApp.businessName} rejected and not published.`, 'info');
      setSelectedApp(null);
    } catch (err: any) {
      addToast('Rejection Failed', err?.message || 'Could not reject application.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const copyPin = (pin: string) => {
    try {
      navigator.clipboard?.writeText(pin);
      setCopiedPin(true);
      setTimeout(() => setCopiedPin(false), 1800);
    } catch {}
  };

  return (
    <div className="space-y-4">
      {/* Status filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border capitalize cursor-pointer ${
              filter === st
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-[#080F20] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {st}
            {st === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-8 text-center text-xs text-slate-400">
          No {filter === 'all' ? '' : filter} sponsorship applications found.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((app) => (
            <div
              key={app.id}
              className="rounded-2xl bg-[#0B1326] border border-white/10 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {app.logoUrl ? (
                    <img
                      src={app.logoUrl}
                      alt={app.businessName}
                      className="w-11 h-11 rounded-xl object-cover bg-slate-950 border border-white/10 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center font-black text-amber-300 shrink-0">
                      {app.businessName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-black text-white truncate">{app.businessName}</div>
                    <div className="text-[11px] text-slate-400">
                      {app.category} · {app.ownerName}
                    </div>
                  </div>
                </div>

                <span
                  className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                    app.status === 'pending'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : app.status === 'approved'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                  }`}
                >
                  {app.status}
                </span>
              </div>

              <div className="rounded-xl bg-[#070D19] border border-white/5 p-3 text-xs space-y-1">
                <div className="font-bold text-white">{app.offerHeadline}</div>
                <div className="text-slate-400">{app.offerTerms}</div>
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-amber-400/15 text-amber-300">
                    {app.discountBadge}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300">
                    {app.packageName} ({app.durationDays}d)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                    ৳{app.expectedAmount} {app.isFoundingPrice ? 'Founding' : 'Regular'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-300">
                <div>
                  <span className="text-slate-500 block">Payment</span>
                  {app.paymentMethod} · {app.senderNumber}
                </div>
                <div>
                  <span className="text-slate-500 block">TrxID</span>
                  <span className="text-amber-300 font-bold">{app.trxId}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">WhatsApp</span>
                  {app.whatsappNumber}
                </div>
                <div>
                  <span className="text-slate-500 block">Submitted</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {String(app.createdAt || '').slice(0, 10)}
                  </span>
                </div>
              </div>

              {app.status === 'rejected' && app.rejectionReason && (
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2 text-[11px] text-rose-200">
                  Rejected: {app.rejectionReason}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <a
                  href={`https://wa.me/${normalizeBangladeshWhatsapp(app.whatsappNumber)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
                {app.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => openReview(app)}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    Review & Approve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Review & Halal Safety Checklist Modal */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B1326] border border-amber-500/35 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Review: {selectedApp.businessName}
                </h3>
                <p className="text-xs text-slate-400">
                  {selectedApp.packageName} · ৳{selectedApp.expectedAmount} · {selectedApp.paymentMethod} TrxID: {selectedApp.trxId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {/* Halal & Safety Checklist */}
            <div className="rounded-xl bg-[#070D19] border border-emerald-500/25 p-3.5 space-y-2.5">
              <div className="text-xs font-black text-emerald-300">
                Halal & Safety Checklist (Required to Approve)
              </div>
              {HALAL_CHECKLIST_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checklist[item.key]}
                    onChange={(e) =>
                      setChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 accent-emerald-400"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            {/* Paid Amount Input */}
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-300">
                Confirmed Paid Amount (BDT) — recorded in separate sponsorship ledger
              </span>
              <input
                type="number"
                min="0"
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
              />
            </label>

            <button
              type="button"
              disabled={busy || !allChecked}
              onClick={handleApprove}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs disabled:opacity-45 cursor-pointer flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Approve, Go Live & Generate 4-Digit PIN</span>
            </button>

            {/* Reject Section */}
            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="text-xs font-bold text-rose-300">Or Reject (nothing published)</div>
              <select
                value={rejectReasonPreset}
                onChange={(e) => setRejectReasonPreset(e.target.value)}
                className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-xs text-white"
              >
                {HALAL_REJECT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <input
                value={rejectReasonCustom}
                onChange={(e) => setRejectReasonCustom(e.target.value)}
                placeholder="Optional custom note..."
                className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleReject}
                className="w-full py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-xs cursor-pointer"
              >
                Reject Application
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Post-Approval Sponsor 4-Digit PIN Display */}
      {approvedPinModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B1326] border border-emerald-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 text-center shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <KeyRound className="w-6 h-6" />
            </div>
            <h3 className="text-base font-black text-white">
              {approvedPinModal.businessName} Approved!
            </h3>
            <p className="text-xs text-slate-300">
              Live from {approvedPinModal.startDate} to {approvedPinModal.endDate}. Receipt: {approvedPinModal.receiptNo}.
              Send this 4-digit coupon verification PIN to the sponsor via WhatsApp:
            </p>
            <div className="rounded-2xl bg-slate-950 border border-amber-500/40 p-4 flex items-center justify-center gap-3">
              <span className="text-3xl font-mono font-black tracking-[0.3em] text-amber-300">
                {approvedPinModal.pin}
              </span>
              <button
                type="button"
                onClick={() => copyPin(approvedPinModal.pin)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
                title="Copy PIN"
              >
                {copiedPin ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex gap-2">
              <a
                href={`https://wa.me/${normalizeBangladeshWhatsapp(approvedPinModal.whatsappNumber)}?text=${encodeURIComponent(
                  `আসসালামু আলাইকুম! আপনার ${approvedPinModal.businessName} অফারটি T.U.T. Deals পেজে লাইভ হয়েছে (${approvedPinModal.startDate} থেকে ${approvedPinModal.endDate})। রসিদ নম্বর: ${approvedPinModal.receiptNo}। কুপন যাচাইয়ের জন্য আপনার ৪-ডিজিট PIN: ${approvedPinModal.pin}। যাচাই লিংক: ${typeof window !== 'undefined' ? window.location.origin : ''}/verify-coupon`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" /> Send PIN on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => setApprovedPinModal(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
