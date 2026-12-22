import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Image as ImageIcon, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { auth } from '../../../firebase';
import type { CreativeChangeRequestDoc } from '../../../types/sponsorship';
import { focalPointToObjectPosition, resolveCampaignCreatives } from '../../../utils/creativeEngine';
import { formatReadableDateTime } from '../../../utils/sponsorshipEngine';

interface AdminCreativeApprovalsTabProps {
  logAuditEvent: (action: string, details: string, severity?: 'info' | 'warning' | 'critical') => Promise<void>;
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
  onPendingCountChange?: (count: number) => void;
}

export const AdminCreativeApprovalsTab: React.FC<AdminCreativeApprovalsTabProps> = ({
  logAuditEvent,
  addToast,
  onPendingCountChange
}) => {
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<CreativeChangeRequestDoc[]>([]);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [busyId, setBusyId] = useState('');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setRequests([]);
        return;
      }
      const resp = await fetch('/api/sponsorship/admin/creative-requests', {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.success && Array.isArray(out.requests)) {
        const list = out.requests as CreativeChangeRequestDoc[];
        setRequests(list);
        onPendingCountChange?.(list.filter((r) => r.status === 'pending').length);
      }
    } catch {
      addToast('Load Failed', 'Could not fetch creative change requests.', 'warning');
    } finally {
      setLoading(false);
    }
  }, [addToast, onPendingCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleReview = async (reqItem: CreativeChangeRequestDoc, decision: 'approve' | 'reject') => {
    if (busyId) return;
    setBusyId(reqItem.id);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Admin session missing.');
      const reason = String(rejectReasons[reqItem.id] || '').trim();
      const resp = await fetch(
        `/api/sponsorship/admin/creative-requests/${encodeURIComponent(reqItem.id)}/review`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({ decision, reason })
        }
      );
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out?.success) {
        throw new Error(out?.message || 'Review failed.');
      }
      await logAuditEvent(
        decision === 'approve' ? 'CREATIVE_APPROVED' : 'CREATIVE_REJECTED',
        `${decision === 'approve' ? 'Approved' : 'Rejected'} creative update for ${reqItem.businessName} (${reqItem.campaignId})${
          reason ? ` — Reason: ${reason}` : ''
        }`,
        decision === 'approve' ? 'info' : 'warning'
      );
      addToast(
        decision === 'approve' ? 'Creative Approved' : 'Creative Rejected',
        decision === 'approve'
          ? `${reqItem.businessName}'s new creatives are now live.`
          : `Previous creative remains live for ${reqItem.businessName}.`,
        decision === 'approve' ? 'success' : 'info'
      );
      await loadRequests();
    } catch (err: any) {
      addToast('Review Failed', err?.message || 'Could not process decision.', 'warning');
    } finally {
      setBusyId('');
    }
  };

  const shown = filter === 'pending' ? requests.filter((r) => r.status === 'pending') : requests;

  const renderPreviewSet = (label: string, bundle: CreativeChangeRequestDoc['beforeCreatives'], tone: string) => {
    const resolved = resolveCampaignCreatives(bundle);
    return (
      <div className={`rounded-2xl bg-[#070D19] border ${tone} p-3 space-y-2.5`}>
        <div className="text-[10px] font-black uppercase tracking-wider text-slate-300">{label}</div>
        <div className="grid grid-cols-3 gap-2 items-start">
          <div className="col-span-2 space-y-1">
            <div className="text-[10px] text-slate-400">Banner (16:9)</div>
            <div className="aspect-[16/9] rounded-lg overflow-hidden bg-slate-950 border border-white/10 flex items-center justify-center">
              {resolved.bannerImage ? (
                <img
                  src={resolved.bannerImage}
                  alt="Banner"
                  className="w-full h-full object-cover"
                  style={{ objectPosition: focalPointToObjectPosition(resolved.imageFocalPoints?.banner) }}
                />
              ) : (
                <span className="text-[10px] text-slate-600">No banner</span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] text-slate-400">Popup (4:5)</div>
            <div className="aspect-[4/5] rounded-lg overflow-hidden bg-slate-950 border border-white/10 flex items-center justify-center">
              {resolved.effectivePopupImage ? (
                <img
                  src={resolved.effectivePopupImage}
                  alt="Popup"
                  className="w-full h-full object-cover"
                  style={{
                    objectPosition: focalPointToObjectPosition(
                      resolved.popupUsesFallback
                        ? resolved.imageFocalPoints?.banner
                        : resolved.imageFocalPoints?.popup
                    )
                  }}
                />
              ) : (
                <span className="text-[10px] text-slate-600">No popup</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <div className="w-10 h-10 rounded-xl aspect-square overflow-hidden bg-slate-950 border border-white/10 flex items-center justify-center shrink-0">
            {resolved.logoImage ? (
              <img
                src={resolved.logoImage}
                alt="Logo"
                className="w-full h-full object-cover"
                style={{ objectPosition: focalPointToObjectPosition(resolved.imageFocalPoints?.logo) }}
              />
            ) : (
              <ImageIcon className="w-4 h-4 text-slate-600" />
            )}
          </div>
          <div className="text-[11px] text-slate-400">
            Logo (1:1) · Gallery: <strong className="text-white">{resolved.galleryImages.length}</strong>
            {resolved.popupUsesFallback ? ' · Popup uses banner fallback' : ''}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
              filter === 'pending'
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-[#080F20] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            Pending ({requests.filter((r) => r.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
              filter === 'all'
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-[#080F20] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            All ({requests.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests()}
          className="px-3 py-1.5 rounded-lg bg-[#080F20] border border-white/10 text-xs font-bold text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-10 text-center space-y-2">
          <Loader2 className="w-6 h-6 animate-spin text-amber-400 mx-auto" />
          <div className="text-xs text-slate-400">Loading creative requests...</div>
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-10 text-center space-y-2">
          <ImageIcon className="w-8 h-8 text-amber-400/70 mx-auto" />
          <div className="text-sm font-bold text-white">No creative change requests</div>
          <p className="text-xs text-slate-400">
            When a merchant updates images on a live campaign, their before/after comparison appears here for approval.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {shown.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl bg-[#0B1326] border border-white/10 p-4 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-black text-white">{item.businessName}</div>
                  <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1.5">
                    <Clock className="w-3 h-3" />
                    <span>{formatReadableDateTime(item.submittedAt)}</span>
                    <span>·</span>
                    <span>{item.campaignId}</span>
                  </div>
                </div>

                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                    item.status === 'pending'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                      : item.status === 'approved'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                  }`}
                >
                  {item.status}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {renderPreviewSet('BEFORE (Currently Live)', item.beforeCreatives, 'border-white/10')}
                {renderPreviewSet('AFTER (Requested Update)', item.afterCreatives, 'border-amber-400/35')}
              </div>

              {item.status === 'pending' ? (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                  <input
                    value={rejectReasons[item.id] || ''}
                    onChange={(e) =>
                      setRejectReasons((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder="Optional rejection reason (sent to merchant)..."
                    className="flex-1 rounded-xl bg-[#070D19] border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleReview(item, 'approve')}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve & Go Live</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void handleReview(item, 'reject')}
                    className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 pt-1 border-t border-white/10">
                  Reviewed by <strong className="text-slate-200">{item.reviewedBy || 'admin'}</strong> ·{' '}
                  {formatReadableDateTime(item.reviewedAt)}
                  {item.rejectionReason ? ` · Reason: ${item.rejectionReason}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
