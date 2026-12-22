import React, { useState } from 'react';
import { Check, Copy, Link2, MessageCircle, Share2 } from 'lucide-react';
import {
  buildWhatsappShareHref,
  copyTextSafely,
  triggerNativeShare
} from '../../utils/sponsorshipShare';

export interface ShareActionsBarProps {
  title: string;
  url: string;
  message: string;
  whatsappPhone?: string;
  compact?: boolean;
  onFeedback?: (msg: string) => void;
  showCopyMessage?: boolean;
  showCopyLink?: boolean;
  showWhatsapp?: boolean;
  nativeLabel?: string;
  validateBeforeAction?: () => Promise<{ ok: boolean; errorMessage?: string }>;
}

export const ShareActionsBar: React.FC<ShareActionsBarProps> = ({
  title,
  url,
  message,
  whatsappPhone,
  compact = false,
  onFeedback,
  showCopyMessage = true,
  showCopyLink = true,
  showWhatsapp = true,
  nativeLabel = 'Share',
  validateBeforeAction
}) => {
  const [feedback, setFeedback] = useState<'none' | 'link' | 'message' | 'shared'>('none');
  const [checking, setChecking] = useState(false);
  const [validationError, setValidationError] = useState('');

  const flash = (kind: 'link' | 'message' | 'shared', label: string) => {
    setFeedback(kind);
    onFeedback?.(label);
    setTimeout(() => setFeedback('none'), 2200);
  };

  const guardAction = async (): Promise<boolean> => {
    if (!validateBeforeAction) return true;
    setChecking(true);
    setValidationError('');
    try {
      const res = await validateBeforeAction();
      if (!res.ok) {
        const msg = res.errorMessage || 'লিংকটি যাচাই ব্যর্থ হয়েছে — কপি/শেয়ার বন্ধ রাখা হয়েছে।';
        setValidationError(msg);
        onFeedback?.(msg);
        return false;
      }
      return true;
    } catch {
      const msg = 'সার্ভারে যাচাই করা যায়নি — আবার চেষ্টা করুন।';
      setValidationError(msg);
      onFeedback?.(msg);
      return false;
    } finally {
      setChecking(false);
    }
  };

  const handleNativeShare = async () => {
    if (!(await guardAction())) return;
    const res = await triggerNativeShare({ title, text: message, url });
    if (res === 'shared') {
      flash('shared', 'শেয়ার হয়েছে');
      return;
    }
    if (res === 'unsupported') {
      const ok = await copyTextSafely(message || url);
      if (ok) flash('message', 'এই ডিভাইসে Share Sheet নেই — মেসেজ কপি করা হয়েছে');
    }
  };

  const handleCopyLink = async () => {
    if (!(await guardAction())) return;
    const ok = await copyTextSafely(url);
    if (ok) flash('link', 'লিংক কপি হয়েছে');
  };

  const handleCopyMessage = async () => {
    if (!(await guardAction())) return;
    const ok = await copyTextSafely(message);
    if (ok) flash('message', 'মেসেজ কপি হয়েছে');
  };

  const padClass = compact ? 'px-2.5 py-1.5 text-[11px] rounded-lg' : 'px-3.5 py-2 text-xs rounded-xl';
  const waHref = buildWhatsappShareHref(message, whatsappPhone);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={checking}
          onClick={handleNativeShare}
          className={`${padClass} bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors`}
        >
          {feedback === 'shared' ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
          <span>{checking ? 'যাচাই হচ্ছে...' : feedback === 'shared' ? 'শেয়ার হয়েছে' : nativeLabel}</span>
        </button>

        {showWhatsapp && (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={async (e) => {
              if (!validateBeforeAction) return;
              e.preventDefault();
              if (await guardAction()) {
                window.open(waHref, '_blank', 'noopener,noreferrer');
              }
            }}
            className={`${padClass} bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-bold inline-flex items-center gap-1.5 transition-colors`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </a>
        )}

        {showCopyLink && (
          <button
            type="button"
            disabled={checking}
            onClick={handleCopyLink}
            className={`${padClass} bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-white/10 text-slate-100 font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors`}
          >
            {feedback === 'link' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{feedback === 'link' ? 'কপি হয়েছে' : 'Copy Link'}</span>
          </button>
        )}

        {showCopyMessage && (
          <button
            type="button"
            disabled={checking}
            onClick={handleCopyMessage}
            className={`${padClass} bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-white/10 text-slate-100 font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors`}
          >
            {feedback === 'message' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{feedback === 'message' ? 'কপি হয়েছে' : 'Copy Message'}</span>
          </button>
        )}
      </div>
      {validationError && (
        <div className="text-[11px] font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
          {validationError}
        </div>
      )}
    </div>
  );
};
