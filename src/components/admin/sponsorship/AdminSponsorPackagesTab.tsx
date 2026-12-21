import React, { useEffect, useState } from 'react';
import { Firestore } from 'firebase/firestore';
import { Save, Loader2, ExternalLink } from 'lucide-react';
import type { SponsorshipConfigDoc, SponsorPackageId } from '../../../types/sponsorship';
import {
  DEFAULT_SPONSORSHIP_CONFIG,
  SPONSOR_PACKAGE_ORDER,
  mergeSponsorshipConfig
} from '../../../utils/sponsorshipEngine';
import { saveSponsorshipConfig } from '../../../services/sponsorshipService';
import { buildAdvertiseShareMessage, buildAdvertiseUrl } from '../../../utils/sponsorshipShare';
import { ShareActionsBar } from '../../sponsorship/ShareActionsBar';

interface AdminSponsorPackagesTabProps {
  db: Firestore;
  config: SponsorshipConfigDoc;
  adminEmail: string;
  onSaved: (next: SponsorshipConfigDoc) => void;
  logAuditEvent: (action: string, details: string, severity?: 'info' | 'warning' | 'critical') => Promise<void>;
  addToast: (title: string, body: string, type?: 'info' | 'success' | 'warning') => void;
}

export const AdminSponsorPackagesTab: React.FC<AdminSponsorPackagesTabProps> = ({
  db,
  config,
  adminEmail,
  onSaved,
  logAuditEvent,
  addToast
}) => {
  const [draft, setDraft] = useState<SponsorshipConfigDoc>(() =>
    mergeSponsorshipConfig(config || DEFAULT_SPONSORSHIP_CONFIG)
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setDraft(mergeSponsorshipConfig(config || DEFAULT_SPONSORSHIP_CONFIG));
    }
  }, [config, dirty]);

  const updatePkgField = (
    pkgId: SponsorPackageId,
    field: 'foundingPrice' | 'regularPrice' | 'durationDays',
    val: number
  ) => {
    setDirty(true);
    setDraft((prev) => ({
      ...prev,
      packages: {
        ...prev.packages,
        [pkgId]: {
          ...prev.packages[pkgId],
          [field]: val
        }
      }
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await saveSponsorshipConfig(db, draft, adminEmail);
      setDirty(false);
      onSaved(saved);
      await logAuditEvent(
        'SPONSOR_PACKAGES_UPDATED',
        `Updated sponsorship pricing (Listing ৳${saved.packages.listing.foundingPrice}/৳${saved.packages.listing.regularPrice}, Banner ৳${saved.packages.banner.foundingPrice}/৳${saved.packages.banner.regularPrice}, Popup ৳${saved.packages.banner_popup.foundingPrice}/৳${saved.packages.banner_popup.regularPrice})`,
        'info'
      );
      addToast('Packages Saved', 'Public /advertise page and member banner updated immediately.', 'success');
    } catch (err: any) {
      addToast('Save Failed', err?.message || 'Could not save package settings.', 'warning');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          Single source of truth — changes update the public <span className="font-mono text-amber-300">/advertise</span> page and Deals CTA banner immediately.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/advertise"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 inline-flex items-center gap-1.5"
          >
            Open /advertise <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <ShareActionsBar
            title="T.U.T. স্পনসরশিপ আবেদন"
            url={buildAdvertiseUrl()}
            message={buildAdvertiseShareMessage()}
            compact
            onFeedback={(msg) => addToast('Share', msg, 'success')}
          />
        </div>
      </div>

      {/* 3 Editable Package Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {SPONSOR_PACKAGE_ORDER.map((pkgId) => {
          const pkg = draft.packages[pkgId];
          return (
            <div key={pkgId} className="rounded-2xl bg-[#0B1326] border border-white/10 p-4 space-y-3">
              <div>
                <div className="text-sm font-black text-amber-300">{pkg.nameEn}</div>
                <div className="text-[11px] text-slate-400">{pkg.nameBn}</div>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300 font-semibold">Founding Price (BDT)</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={pkg.foundingPrice}
                  onChange={(e) => updatePkgField(pkgId, 'foundingPrice', Number(e.target.value))}
                  className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300 font-semibold">Regular Price (BDT)</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={pkg.regularPrice}
                  onChange={(e) => updatePkgField(pkgId, 'regularPrice', Number(e.target.value))}
                  className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300 font-semibold">Duration (Days)</span>
                <input
                  type="number"
                  min="1"
                  max="365"
                  required
                  value={pkg.durationDays}
                  onChange={(e) => updatePkgField(pkgId, 'durationDays', Number(e.target.value))}
                  className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
                />
              </label>
            </div>
          );
        })}
      </div>

      {/* Founding Offer Limit & Payment Receiving Numbers */}
      <div className="rounded-2xl bg-[#0B1326] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">Founding Sponsor Limit</span>
          <input
            type="number"
            min="0"
            value={draft.foundingLimit}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, foundingLimit: Number(e.target.value) }));
            }}
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">Founding Slots Used</span>
          <input
            type="number"
            min="0"
            value={draft.foundingUsedCount}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, foundingUsedCount: Number(e.target.value) }));
            }}
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">Support WhatsApp Number</span>
          <input
            value={draft.whatsappNumber}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, whatsappNumber: e.target.value }));
            }}
            placeholder="8801XXXXXXXXX"
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">bKash Receiving Number (empty = show WhatsApp)</span>
          <input
            value={draft.bkashNumber}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, bkashNumber: e.target.value }));
            }}
            placeholder="Leave empty to hide"
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">Nagad Receiving Number (empty = show WhatsApp)</span>
          <input
            value={draft.nagadNumber}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, nagadNumber: e.target.value }));
            }}
            placeholder="Leave empty to hide"
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-sm font-mono text-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-bold text-slate-300">Student Reach Headline (Bangla)</span>
          <input
            value={draft.studentReachLabel}
            onChange={(e) => {
              setDirty(true);
              setDraft((p) => ({ ...p, studentReachLabel: e.target.value }));
            }}
            className="w-full rounded-lg bg-[#070D19] border border-white/15 px-3 py-2 text-xs text-white"
          />
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Package Settings
        </button>
      </div>
    </form>
  );
};
