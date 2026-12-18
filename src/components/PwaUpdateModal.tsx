import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowUpRight, ShieldAlert, CheckCircle2, RefreshCw } from 'lucide-react';
import tutLogo from '../assets/images/tut-logo-main.png';
import { UpdateProgressStage } from '../utils/pwaUpdateManager';
import { BumpType, UpdateLevel, formatVersionDisplay } from '../config/appVersion';

interface PwaUpdateModalProps {
  isOpen: boolean;
  level: UpdateLevel;
  bumpType?: BumpType;
  runningVersion: string;
  runningBuild: number;
  targetVersion: string;
  targetBuild: number;
  whatsNew?: string;
  changelog: string[];
  maintenanceMessage?: string;
  progressStage: UpdateProgressStage;
  progressPercent: number;
  onUpdateNow: () => void;
  onDismissLater: () => void;
}

const DEFAULT_BENGALI_CHANGELOG = [
  'অ্যাপের নিরাপত্তা ও স্থায়িত্ব আরও উন্নত করা হয়েছে।',
  'লেনদেন ও নোটিফিকেশন ডেলিভারি আরও দ্রুত করা হয়েছে।',
];

export const PwaUpdateModal: React.FC<PwaUpdateModalProps> = ({
  isOpen,
  level,
  bumpType,
  runningVersion,
  runningBuild,
  targetVersion,
  targetBuild,
  whatsNew,
  changelog,
  maintenanceMessage,
  progressStage,
  progressPercent,
  onUpdateNow,
  onDismissLater,
}) => {
  const isMandatory = level === 'mandatory';
  const isUpdating = progressStage !== 'idle';
  const displayNotes =
    changelog.length > 0
      ? changelog
      : whatsNew
      ? [whatsNew]
      : DEFAULT_BENGALI_CHANGELOG;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="pwa-update-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-update-title"
        >
          <motion.div
            key="pwa-update-card"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md rounded-2xl bg-[#0A132C] border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.75)] overflow-hidden"
          >
            {/* Gold accent bar */}
            <div className="h-1 w-full bg-gradient-to-r from-[#D4AF37] via-amber-300 to-[#D4AF37]" />

            <div className="p-6 space-y-5">
              {/* Brand Logo + Version Header */}
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-white p-1.5 shadow-lg border border-white/20 flex items-center justify-center">
                  <img
                    src={tutLogo}
                    alt="T.U.T. Private Lending Authority"
                    className="w-full h-full object-contain rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="inline-flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-400/30 text-[11px] font-mono font-semibold text-amber-300">
                    <span>v{runningVersion} (Build {runningBuild})</span>
                    <ArrowUpRight className="w-3 h-3" />
                    <span>v{targetVersion} (Build {targetBuild})</span>
                    {bumpType && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-400/15 text-[9px] uppercase tracking-wider">
                        {bumpType}
                      </span>
                    )}
                  </div>

                  <h2
                    id="pwa-update-title"
                    className="text-xl font-bold text-white tracking-tight"
                  >
                    নতুন আপডেট এসেছে
                  </h2>

                  <p className="text-xs text-slate-400">
                    T.U.T. Private Lending Authority · {formatVersionDisplay(targetVersion, targetBuild)}
                  </p>
                </div>
              </div>

              {isUpdating ? (
                /* Download & Install Progress View */
                <div className="rounded-xl bg-[#070E22] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="flex items-center gap-2 text-amber-300">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>
                        {progressStage === 'downloading'
                          ? 'ডাউনলোড হচ্ছে...'
                          : 'ইনস্টল হচ্ছে...'}
                      </span>
                    </span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {progressPercent}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-white/5">
                    <motion.div
                      initial={{ width: '10%' }}
                      animate={{ width: `${Math.max(12, Math.min(100, progressPercent))}%` }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                      className="h-full rounded-full bg-gradient-to-r from-[#D4AF37] to-amber-300"
                    />
                  </div>

                  <p className="text-[11px] text-slate-400 text-center">
                    আপনার লগইন সেশন সম্পূর্ণ সুরক্ষিত থাকবে। অনুগ্রহ করে অপেক্ষা করুন।
                  </p>
                </div>
              ) : (
                <>
                  {/* Mandatory Warning / Maintenance Message */}
                  {isMandatory && (
                    <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2.5 text-left">
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-rose-200 leading-relaxed">
                        {maintenanceMessage ||
                          'নিরাপত্তা ও সঠিক কার্যকারিতার জন্য এই আপডেটটি এখনই ইনস্টল করা বাধ্যতামূলক।'}
                      </p>
                    </div>
                  )}

                  {!isMandatory && maintenanceMessage && (
                    <div className="rounded-xl bg-blue-500/10 border border-blue-500/25 p-3 text-xs text-blue-200 leading-relaxed">
                      {maintenanceMessage}
                    </div>
                  )}

                  {/* Changelog / What's New List */}
                  <div className="rounded-xl bg-[#070E22] border border-white/10 p-4 space-y-2.5 text-left">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      নতুন যা যুক্ত হয়েছে
                    </div>
                    <ul className="space-y-2">
                      {displayNotes.map((line, index) => (
                        <li
                          key={`${index}-${line.slice(0, 16)}`}
                          className="flex items-start gap-2 text-xs text-slate-200 leading-relaxed"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-col sm:flex-row-reverse gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onUpdateNow}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] to-amber-400 hover:from-[#e0bc45] hover:to-amber-300 text-[#050914] font-bold text-sm shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
                    >
                      এখন আপডেট করুন
                    </button>

                    {!isMandatory && (
                      <button
                        type="button"
                        onClick={onDismissLater}
                        className="w-full sm:w-auto sm:min-w-[110px] py-3 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 font-semibold text-sm transition-colors cursor-pointer"
                      >
                        পরে
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
