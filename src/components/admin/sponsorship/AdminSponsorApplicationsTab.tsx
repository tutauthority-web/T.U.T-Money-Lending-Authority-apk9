import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  Clock,
  Search,
  ExternalLink,
  RefreshCw,
  Share2,
  FileText,
  ShieldAlert,
  QrCode,
  Smartphone,
  Users,
  ShieldOff,
  Link2,
  UserMinus,
  X
} from 'lucide-react';
import { auth } from '../../../firebase';
import type {
  AdminMerchantCampaignSummary,
  LiveSponsoredCampaign,
  MerchantMemberDoc,
  SponsorshipApplicationDoc
} from '../../../types/sponsorship';
import {
  HALAL_CHECKLIST_ITEMS,
  HALAL_REJECT_REASONS,
  isCampaignExpiredByDate,
  normalizeBangladeshWhatsapp
} from '../../../utils/sponsorshipEngine';
import { formatBanglaTimeAgo } from '../../../utils/merchantAnalytics';
import {
  buildAdvertiseShareMessage,
  buildAdvertiseUrl,
  buildCampaignVerifyUrl,
  buildMerchantUrl,
  buildSponsorOwnerShareMessage,
  buildSponsorRecordUrl,
  copyTextSafely
} from '../../../utils/sponsorshipShare';
import {
  approveSponsorApplication,
  ensureSponsorPinDoc,
  regenerateSponsorPin,
  regenerateSponsorRecordToken,
  rejectSponsorApplication
} from '../../../services/sponsorshipService';
import { testCampaignLinksClient } from '../../../services/sponsorTokenClient';
import { ShareActionsBar } from '../../sponsorship/ShareActionsBar';

interface AdminSponsorApplicationsTabProps {
  db: Firestore;
  applications: SponsorshipApplicationDoc[];
  campaigns?: LiveSponsoredCampaign[];
  adminEmail: string;
  logAuditEvent: (action: string, details: string, severity?: 'info' | 'warning' | 'critical') => Promise<void>;
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
}

type RequestFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'expired';

interface SponsorShareModalState {
  campaignId: string;
  businessName: string;
  packageName: string;
  whatsappNumber: string;
  receiptNo: string;
  startDate: string;
  endDate: string;
  pin: string;
  recordToken: string;
  merchantToken?: string;
  isPostApproval?: boolean;
}

export const AdminSponsorApplicationsTab: React.FC<AdminSponsorApplicationsTabProps> = ({
  db,
  applications,
  campaigns = [],
  adminEmail,
  logAuditEvent,
  addToast
}) => {
  const [filter, setFilter] = useState<RequestFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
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

  const [loadingShareAppId, setLoadingShareAppId] = useState<string | null>(null);
  const [shareModal, setShareModal] = useState<SponsorShareModalState | null>(null);
  const [regenPinBusy, setRegenPinBusy] = useState(false);
  const [revokeSessionsBusy, setRevokeSessionsBusy] = useState(false);
  const [regenTokenBusy, setRegenTokenBusy] = useState(false);
  const [confirmRegenToken, setConfirmRegenToken] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);
  const [merchantSummaries, setMerchantSummaries] = useState<
    Record<string, AdminMerchantCampaignSummary>
  >({});
  const [linkedByCampaign, setLinkedByCampaign] = useState<
    Record<string, MerchantMemberDoc[]>
  >({});
  const [relinkCampaignId, setRelinkCampaignId] = useState('');
  const [relinkInput, setRelinkInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);

  const loadMerchantSummaries = useCallback(async () => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const [sumResp, linkResp] = await Promise.all([
        fetch('/api/sponsorship/admin/merchant-summary', {
          headers: { Authorization: `Bearer ${idToken}` }
        }),
        fetch('/api/sponsorship/admin/linked-members', {
          headers: { Authorization: `Bearer ${idToken}` }
        })
      ]);
      const sumData = await sumResp.json().catch(() => ({}));
      if (sumResp.ok && sumData?.success && sumData?.summaries) {
        setMerchantSummaries(sumData.summaries as Record<string, AdminMerchantCampaignSummary>);
      }
      const linkData = await linkResp.json().catch(() => ({}));
      if (linkResp.ok && linkData?.success && linkData?.byCampaign) {
        setLinkedByCampaign(linkData.byCampaign as Record<string, MerchantMemberDoc[]>);
      }
    } catch {
      // Non-blocking enrichment
    }
  }, []);

  const handleUnlinkMember = async (member: MerchantMemberDoc, businessName: string) => {
    if (linkBusy) return;
    setLinkBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Admin sign-in missing.');
      const resp = await fetch('/api/sponsorship/admin/unlink-member', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ memberId: member.id })
      });
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out?.success) throw new Error(out?.message || 'Unlink failed.');
      await logAuditEvent(
        'ADMIN_MERCHANT_UNLINKED',
        `Unlinked ${member.role} (${member.memberEmail || member.uid}) from ${businessName} (${member.campaignId}).`,
        'warning'
      );
      addToast('Account Unlinked', `${member.memberEmail || member.uid} unlinked & sessions revoked.`, 'success');
      await loadMerchantSummaries();
    } catch (err: any) {
      addToast('Unlink Failed', err?.message || 'Could not unlink account.', 'warning');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleRelinkOwner = async (campaignId: string, businessName: string) => {
    const emailOrUid = relinkInput.trim();
    if (!emailOrUid || linkBusy) return;
    setLinkBusy(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Admin sign-in missing.');
      const resp = await fetch('/api/sponsorship/admin/relink-owner', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ campaignId, emailOrUid })
      });
      const out = await resp.json().catch(() => ({}));
      if (!resp.ok || !out?.success) throw new Error(out?.message || 'Relink failed.');
      await logAuditEvent(
        'ADMIN_MERCHANT_RELINKED',
        `Relinked owner of ${businessName} (${campaignId}) to ${emailOrUid}.`,
        'warning'
      );
      addToast('Owner Relinked', `Owner updated for ${businessName}.`, 'success');
      setRelinkCampaignId('');
      setRelinkInput('');
      await loadMerchantSummaries();
    } catch (err: any) {
      addToast('Relink Failed', err?.message || 'Could not relink owner.', 'warning');
    } finally {
      setLinkBusy(false);
    }
  };

  useEffect(() => {
    loadMerchantSummaries();
  }, [loadMerchantSummaries, applications.length]);

  const campaignById = useMemo(() => {
    const map = new Map<string, LiveSponsoredCampaign>();
    for (const c of campaigns) {
      if (c && c.id) map.set(c.id, c);
    }
    return map;
  }, [campaigns]);

  const enriched = useMemo(() => {
    return [...applications]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((app) => {
        const linkedCamp = app.approvedCampaignId ? campaignById.get(app.approvedCampaignId) || null : null;
        const isExpired = app.status === 'approved' && isCampaignExpiredByDate(linkedCamp);
        return { app, linkedCamp, isExpired };
      });
  }, [applications, campaignById]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let expired = 0;
    for (const item of enriched) {
      if (item.app.status === 'pending') pending++;
      else if (item.app.status === 'rejected') rejected++;
      else if (item.app.status === 'approved') {
        approved++;
        if (item.isExpired) expired++;
      }
    }
    return { all: enriched.length, pending, approved, rejected, expired };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enriched.filter(({ app, isExpired }) => {
      if (filter === 'pending' && app.status !== 'pending') return false;
      if (filter === 'approved' && app.status !== 'approved') return false;
      if (filter === 'rejected' && app.status !== 'rejected') return false;
      if (filter === 'expired' && !isExpired) return false;
      if (!q) return true;
      return (
        (app.businessName || '').toLowerCase().includes(q) ||
        (app.ownerName || '').toLowerCase().includes(q) ||
        (app.whatsappNumber || '').toLowerCase().includes(q) ||
        (app.senderNumber || '').toLowerCase().includes(q) ||
        (app.trxId || '').toLowerCase().includes(q)
      );
    });
  }, [enriched, filter, searchQuery]);

  const allChecked =
    checklist.businessHalal &&
    checklist.offerReal &&
    checklist.noHaramProducts &&
    checklist.termsClear;

  const advertiseUrl = buildAdvertiseUrl();
  const advertiseMsg = buildAdvertiseShareMessage(advertiseUrl);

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
      setConfirmRegenToken(false);
      setShareModal({
        campaignId: res.campaignId,
        businessName: selectedApp.businessName,
        packageName: selectedApp.packageName,
        whatsappNumber: selectedApp.whatsappNumber,
        pin: res.pin,
        recordToken: res.recordToken,
        merchantToken: res.merchantToken,
        receiptNo: res.receiptNo,
        startDate: res.startDate,
        endDate: res.endDate,
        isPostApproval: true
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
      addToast('Application Rejected', `${selectedApp.businessName} rejected and kept in history.`, 'info');
      setSelectedApp(null);
    } catch (err: any) {
      addToast('Rejection Failed', err?.message || 'Could not reject application.', 'warning');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenShareModal = async (
    app: SponsorshipApplicationDoc,
    linkedCamp: LiveSponsoredCampaign | null
  ) => {
    const campaignId = app.approvedCampaignId || linkedCamp?.id;
    if (!campaignId) {
      addToast('Campaign Missing', 'No linked campaign record found for this request.', 'warning');
      return;
    }
    setLoadingShareAppId(app.id);
    try {
      const pinDoc = await ensureSponsorPinDoc(db, campaignId, app.businessName, adminEmail);
      setConfirmRegenToken(false);
      setShareModal({
        campaignId,
        businessName: app.businessName,
        packageName: app.packageName,
        whatsappNumber: app.whatsappNumber,
        receiptNo: linkedCamp?.receiptNo || '',
        startDate: linkedCamp?.startDate || String(app.reviewedAt || app.createdAt || '').slice(0, 10),
        endDate: linkedCamp?.endDate || '',
        pin: pinDoc.pin,
        recordToken: pinDoc.recordToken || '',
        merchantToken: pinDoc.merchantToken || ''
      });
    } catch (err: any) {
      addToast('Load Failed', err?.message || 'Could not load sponsor record & PIN.', 'warning');
    } finally {
      setLoadingShareAppId(null);
    }
  };

  const handleRegeneratePin = async () => {
    if (!shareModal || regenPinBusy) return;
    setRegenPinBusy(true);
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
            campaignId: shareModal.campaignId,
            businessName: shareModal.businessName
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.success && data?.pin) {
          setShareModal((prev) => (prev ? { ...prev, pin: String(data.pin) } : null));
          await logAuditEvent(
            'SPONSOR_OWNER_PIN_RESET',
            `Reset Owner PIN (scrypt) for ${shareModal.businessName} (${shareModal.campaignId}) and revoked ${Number(data.revokedSessions || 0)} active merchant session(s)`,
            'warning'
          );
          addToast(
            'Owner PIN Reset',
            `New PIN issued & ${Number(data.revokedSessions || 0)} active device session(s) revoked.`,
            'success'
          );
          void loadMerchantSummaries();
          return;
        }
        if (resp.status >= 400 && resp.status < 500) {
          throw new Error(data?.message || 'Could not reset Owner PIN.');
        }
      }

      const fresh = await regenerateSponsorPin(db, shareModal.campaignId, shareModal.businessName);
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              pin: fresh.pin,
              recordToken: fresh.recordToken || prev.recordToken,
              merchantToken: fresh.merchantToken || prev.merchantToken
            }
          : null
      );
      await logAuditEvent(
        'SPONSOR_PIN_REGENERATED',
        `Regenerated coupon PIN for ${shareModal.businessName} (${shareModal.campaignId})`,
        'warning'
      );
      addToast('PIN Regenerated', 'Old PIN stopped working immediately. Share the new PIN with owner.', 'success');
    } catch (err: any) {
      addToast('PIN Failed', err?.message || 'Could not regenerate PIN.', 'warning');
    } finally {
      setRegenPinBusy(false);
    }
  };

  const handleRevokeAllSessions = async (campaignId: string, businessName: string) => {
    if (revokeSessionsBusy) return;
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
        body: JSON.stringify({ campaignId, businessName })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.message || 'Could not revoke merchant sessions.');
      }
      await logAuditEvent(
        'SPONSOR_MERCHANT_SESSIONS_REVOKED',
        `Revoked ${Number(data.revokedSessions || 0)} merchant session(s) for ${businessName} (${campaignId})`,
        'warning'
      );
      addToast(
        'Sessions Revoked',
        `${Number(data.revokedSessions || 0)} active device session(s) logged out immediately.`,
        'success'
      );
      void loadMerchantSummaries();
    } catch (err: any) {
      addToast('Revoke Failed', err?.message || 'Could not revoke sessions.', 'warning');
    } finally {
      setRevokeSessionsBusy(false);
    }
  };

  const handleRegenerateRecordToken = async () => {
    if (!shareModal || regenTokenBusy) return;
    setRegenTokenBusy(true);
    try {
      const fresh = await regenerateSponsorRecordToken(
        db,
        shareModal.campaignId,
        shareModal.businessName,
        adminEmail
      );
      setShareModal((prev) =>
        prev
          ? {
              ...prev,
              recordToken: fresh.recordToken || '',
              merchantToken: fresh.merchantToken || prev.merchantToken
            }
          : null
      );
      setConfirmRegenToken(false);
      await logAuditEvent(
        'SPONSOR_RECORD_TOKEN_REGENERATED',
        `Regenerated permanent record link token for ${shareModal.businessName} (${shareModal.campaignId})`,
        'warning'
      );
      addToast('Record Link Rotated', 'Old record link stopped working immediately.', 'success');
    } catch (err: any) {
      addToast('Rotation Failed', err?.message || 'Could not regenerate record link.', 'warning');
    } finally {
      setRegenTokenBusy(false);
    }
  };

  const copyPin = async (pin: string) => {
    const ok = await copyTextSafely(pin);
    if (ok) {
      setCopiedPin(true);
      setTimeout(() => setCopiedPin(false), 1800);
    }
  };

  const filterTabs: Array<{ id: RequestFilter; label: string; count: number; badgeTone: string }> = [
    { id: 'all', label: 'All', count: counts.all, badgeTone: 'bg-white/10 text-slate-200' },
    { id: 'pending', label: 'Pending', count: counts.pending, badgeTone: 'bg-amber-500/20 text-amber-300' },
    { id: 'approved', label: 'Approved', count: counts.approved, badgeTone: 'bg-emerald-500/20 text-emerald-300' },
    { id: 'rejected', label: 'Rejected', count: counts.rejected, badgeTone: 'bg-rose-500/20 text-rose-300' },
    { id: 'expired', label: 'Expired', count: counts.expired, badgeTone: 'bg-slate-600/30 text-slate-300' }
  ];

  const shareRecordUrl = shareModal?.recordToken ? buildSponsorRecordUrl(shareModal.recordToken) : '';
  const shareVerifyUrl = shareModal ? buildCampaignVerifyUrl(shareModal.campaignId) : '';
  const shareMerchantUrl = shareModal
    ? buildMerchantUrl(shareModal.merchantToken || shareModal.recordToken || shareModal.campaignId)
    : '';
  const ownerShareMessage = shareModal
    ? buildSponsorOwnerShareMessage({
        businessName: shareModal.businessName,
        packageName: shareModal.packageName,
        startDate: shareModal.startDate || '-',
        endDate: shareModal.endDate || '-',
        receiptNo: shareModal.receiptNo || undefined,
        merchantUrl: shareMerchantUrl,
        recordUrl: shareRecordUrl || shareVerifyUrl,
        verifyUrl: shareVerifyUrl,
        pin: shareModal.pin
      })
    : '';

  return (
    <div className="space-y-4">
      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                filter === tab.id
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-[#080F20] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-black ${tab.badgeTone}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search business, owner, phone, TrxID..."
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#080F20] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/60"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400 mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-black text-white">
              {applications.length === 0
                ? 'এখনো কোনো ক্যাম্পেইন আবেদন আসেনি'
                : 'এই ফিল্টারে কোনো আবেদন পাওয়া যায়নি'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {applications.length === 0
                ? 'স্পনসরদের সাথে নিচের বিজ্ঞাপন আবেদন লিংক শেয়ার করুন। যেকোনো আবেদন জমা হলে সেটি স্থায়ীভাবে এখানে সংরক্ষিত থাকবে।'
                : 'অন্য ফিল্টার নির্বাচন করুন অথবা সার্চ শব্দ পরিবর্তন করে আবার দেখুন।'}
            </p>
          </div>
          <div className="flex flex-col items-center gap-2.5">
            <a
              href={advertiseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-[#070D19] border border-amber-500/30 text-amber-300 text-xs font-mono inline-flex items-center gap-1.5 hover:border-amber-400"
            >
              <span>/advertise</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <ShareActionsBar
              title="T.U.T. স্পনসরশিপ আবেদন"
              url={advertiseUrl}
              message={advertiseMsg}
              compact
              onFeedback={(msg) => addToast('Share', msg, 'success')}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map(({ app, linkedCamp, isExpired }) => {
            const badgeLabel = isExpired ? 'expired' : app.status;
            const views = Number(linkedCamp?.impressions) || 0;
            const clicks = Number(linkedCamp?.clicks) || 0;
            const claims = Number(linkedCamp?.claimsCount) || 0;
            const redeemed = Number(linkedCamp?.redeemedCount) || 0;

            return (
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
                      badgeLabel === 'pending'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : badgeLabel === 'approved'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : badgeLabel === 'expired'
                        ? 'bg-slate-600/25 text-slate-300 border-slate-500/40'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                    }`}
                  >
                    {badgeLabel}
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

                {app.status === 'approved' && (
                  <>
                    <div className="grid grid-cols-4 gap-2 rounded-xl bg-[#070D19] border border-emerald-500/20 p-2.5 text-center">
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Views</div>
                        <div className="text-xs font-mono font-black text-white">{views}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Clicks</div>
                        <div className="text-xs font-mono font-black text-sky-300">{clicks}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Claims</div>
                        <div className="text-xs font-mono font-black text-amber-300">{claims}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 uppercase">Redeemed</div>
                        <div className="text-xs font-mono font-black text-emerald-300">{redeemed}</div>
                      </div>
                    </div>

                    {app.approvedCampaignId && (() => {
                      const ms = merchantSummaries[app.approvedCampaignId];
                      const linkedList = linkedByCampaign[app.approvedCampaignId] || [];
                      const isRelinking = relinkCampaignId === app.approvedCampaignId;
                      return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070D19] border border-amber-500/20 px-3 py-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-3 text-slate-300">
                              <span className="inline-flex items-center gap-1">
                                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                                <strong className="font-mono text-white">
                                  {ms?.activeSessionCount ?? 0}
                                </strong>{' '}
                                device
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3.5 h-3.5 text-amber-400" />
                                <strong className="font-mono text-white">
                                  {ms?.staffCount ?? 0}
                                </strong>{' '}
                                staff
                              </span>
                              <span className="text-slate-400">
                                Last scan:{' '}
                                <span className="text-slate-200 font-semibold">
                                  {ms?.lastScanAt ? formatBanglaTimeAgo(ms.lastScanAt) : '—'}
                                </span>
                              </span>
                            </div>
                            {ms && ms.activeSessionCount > 0 && (
                              <button
                                type="button"
                                disabled={revokeSessionsBusy}
                                onClick={() =>
                                  handleRevokeAllSessions(app.approvedCampaignId!, app.businessName)
                                }
                                className="px-2 py-1 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <ShieldOff className="w-3 h-3" />
                                <span>Revoke</span>
                              </button>
                            )}
                          </div>

                          {/* Linked Google Accounts (Unlink / Relink Owner) */}
                          <div className="rounded-xl bg-[#070D19] border border-white/10 p-2.5 space-y-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-300 inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5 text-amber-400" />
                                Linked Accounts ({linkedList.length})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setRelinkCampaignId(isRelinking ? '' : app.approvedCampaignId!);
                                  setRelinkInput('');
                                }}
                                className="text-[10px] font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
                              >
                                {isRelinking ? 'Cancel' : 'Relink Owner'}
                              </button>
                            </div>

                            {linkedList.length > 0 ? (
                              <div className="space-y-1">
                                {linkedList.map((lm) => (
                                  <div
                                    key={lm.id}
                                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-950/70 border border-white/5"
                                  >
                                    <div className="min-w-0 flex items-center gap-1.5">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                          lm.role === 'owner'
                                            ? 'bg-amber-400/20 text-amber-300'
                                            : 'bg-sky-500/20 text-sky-300'
                                        }`}
                                      >
                                        {lm.role}
                                      </span>
                                      <span className="font-mono text-slate-200 truncate">
                                        {lm.memberEmail || lm.uid}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={linkBusy}
                                      onClick={() => void handleUnlinkMember(lm, app.businessName)}
                                      className="text-rose-300 hover:text-rose-200 font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer disabled:opacity-50"
                                      title="Unlink account"
                                    >
                                      <UserMinus className="w-3 h-3" />
                                      <span>Unlink</span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="text-[10.5px] text-slate-500">
                                No Google account linked yet.
                              </div>
                            )}

                            {isRelinking && (
                              <div className="flex gap-1.5 pt-1">
                                <input
                                  value={relinkInput}
                                  onChange={(e) => setRelinkInput(e.target.value)}
                                  placeholder="Owner email or Firebase UID"
                                  className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-white/15 px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-amber-400"
                                />
                                <button
                                  type="button"
                                  disabled={linkBusy || !relinkInput.trim()}
                                  onClick={() => void handleRelinkOwner(app.approvedCampaignId!, app.businessName)}
                                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-black text-[10.5px] cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  Save
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}

                {app.renewFromCampaignId && (
                  <div className="text-[10.5px] font-mono text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1">
                    Renewal of campaign: {app.renewFromCampaignId}
                  </div>
                )}

                {app.status === 'approved' && !linkedCamp && (
                  <div className="rounded-lg bg-slate-800/60 border border-white/10 p-2 text-[11px] text-slate-300">
                    Active campaign removed by admin — request & payment history preserved permanently.
                  </div>
                )}

                {app.status === 'rejected' && app.rejectionReason && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2 text-[11px] text-rose-200">
                    Rejected: {app.rejectionReason}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a
                    href={`https://wa.me/${normalizeBangladeshWhatsapp(app.whatsappNumber)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>

                  <div className="flex flex-wrap items-center gap-2">
                    {app.status === 'approved' && app.approvedCampaignId && (
                      <button
                        type="button"
                        disabled={loadingShareAppId === app.id}
                        onClick={() => handleOpenShareModal(app, linkedCamp)}
                        className="px-3 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {loadingShareAppId === app.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span>Share / Record / PIN</span>
                      </button>
                    )}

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
              </div>
            );
          })}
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
              <span>Approve, Go Live & Generate Record + PIN</span>
            </button>

            {/* Reject Section */}
            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="text-xs font-bold text-rose-300">Or Reject (kept permanently in history)</div>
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

      {/* Sponsor Record Link + Verify Link + PIN + Universal Share Modal */}
      {shareModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0B1326] border border-emerald-500/40 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-white">
                    {shareModal.isPostApproval
                      ? `${shareModal.businessName} Approved!`
                      : `${shareModal.businessName} — Record & Sharing`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {shareModal.packageName}
                    {shareModal.startDate ? ` · ${shareModal.startDate}` : ''}
                    {shareModal.endDate ? ` → ${shareModal.endDate}` : ''}
                    {shareModal.receiptNo ? ` · Receipt: ${shareModal.receiptNo}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareModal(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Secret 4-digit PIN */}
            <div className="rounded-2xl bg-slate-950 border border-amber-500/40 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-amber-300">গোপন ৪-ডিজিট PIN (Owner only)</span>
                <button
                  type="button"
                  disabled={regenPinBusy}
                  onClick={handleRegeneratePin}
                  className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${regenPinBusy ? 'animate-spin' : ''}`} />
                  <span>Regenerate PIN</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-3xl font-mono font-black tracking-[0.3em] text-amber-300">
                  {shareModal.pin}
                </span>
                <button
                  type="button"
                  onClick={() => copyPin(shareModal.pin)}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedPin ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPin ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>PIN কখনো URL বা রেকর্ড পেজে থাকে না। রিসেট করলে সব সেশন বন্ধ হবে।</span>
                <button
                  type="button"
                  disabled={revokeSessionsBusy}
                  onClick={() =>
                    handleRevokeAllSessions(shareModal.campaignId, shareModal.businessName)
                  }
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <ShieldOff className="w-3 h-3" />
                  <span>Revoke All Sessions</span>
                </button>
              </div>
            </div>

            {/* Merchant Mode Link (12h shift PIN + QR scanner + Owner dashboard) */}
            <div className="rounded-xl bg-[#070D19] border border-amber-500/30 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5" /> Merchant Mode Link (No PIN in URL)
                </span>
                <a
                  href={shareMerchantUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="font-mono text-[11px] text-slate-300 break-all bg-black/30 rounded-lg px-2.5 py-2 border border-white/5">
                {shareMerchantUrl}
              </div>
            </div>

            {/* Permanent Record Link */}
            <div className="rounded-xl bg-[#070D19] border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white">Permanent Sponsor Record Link</span>
                {shareRecordUrl && (
                  <a
                    href={shareRecordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                  >
                    Open <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-300 break-all bg-black/30 rounded-lg px-2.5 py-2 border border-white/5">
                {shareRecordUrl || 'Token unavailable'}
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
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-2.5 space-y-2">
                  <p className="text-[11px] text-rose-200">
                    পুরনো রেকর্ড লিংক সাথে সাথে কাজ করা বন্ধ করবে। নিশ্চিতভাবে নতুন লিংক তৈরি করবেন?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={regenTokenBusy}
                      onClick={handleRegenerateRecordToken}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {regenTokenBusy ? 'Updating...' : 'Yes, Regenerate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRegenToken(false)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Dedicated Campaign Verify Link */}
            <div className="rounded-xl bg-[#070D19] border border-white/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white">Dedicated Verify Link (No PIN in URL)</span>
                <a
                  href={shareVerifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-amber-300 hover:text-amber-200 font-bold inline-flex items-center gap-1"
                >
                  Open <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="font-mono text-[11px] text-slate-300 break-all bg-black/30 rounded-lg px-2.5 py-2 border border-white/5">
                {shareVerifyUrl}
              </div>
            </div>

            {/* Full Universal Share Actions */}
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="text-[11px] font-bold text-slate-300">
                Share full Bangla onboarding message (with record link, verify link & secret PIN)
              </div>
              <ShareActionsBar
                title={`${shareModal.businessName} — T.U.T. Sponsorship`}
                url={shareRecordUrl || shareVerifyUrl}
                message={ownerShareMessage}
                whatsappPhone={shareModal.whatsappNumber}
                onFeedback={(msg) => addToast('Share', msg, 'success')}
                validateBeforeAction={async () => {
                  const report = await testCampaignLinksClient(shareModal.campaignId);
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
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShareModal(null)}
                className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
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
