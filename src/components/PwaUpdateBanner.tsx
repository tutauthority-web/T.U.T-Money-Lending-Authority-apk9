import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';

interface PwaUpdateBannerProps {
  isVisible: boolean;
  targetVersion?: string;
  targetBuild?: number;
  onRefresh: () => void;
  onDismiss: () => void;
}

export const PwaUpdateBanner: React.FC<PwaUpdateBannerProps> = ({
  isVisible,
  targetVersion,
  targetBuild,
  onRefresh,
  onDismiss,
}) => {
  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="pwa-update-banner"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          className="fixed bottom-20 sm:bottom-5 left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-1.5rem)] max-w-md rounded-xl bg-[#0A132C]/95 backdrop-blur-md border border-[#D4AF37]/45 shadow-[0_12px_36px_rgba(0,0,0,0.65)] px-3.5 py-2.5 flex items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
              <RefreshCw className="w-3.5 h-3.5 text-amber-300" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-semibold text-white truncate">
                নতুন আপডেট এসেছে, রিফ্রেশ করুন
              </div>
              {targetVersion && targetBuild ? (
                <div className="text-[10px] font-mono text-amber-300/80 truncate mt-0.5">
                  v{targetVersion} (Build {targetBuild})
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#D4AF37] to-amber-400 hover:from-[#e0bc45] hover:to-amber-300 text-[#050914] text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
            >
              রিফ্রেশ
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close update banner"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
