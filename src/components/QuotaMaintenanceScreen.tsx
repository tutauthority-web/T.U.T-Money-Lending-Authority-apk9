import React from 'react';
import { ShieldCheck } from 'lucide-react';

export const QuotaMaintenanceScreen: React.FC = () => {
  return (
    <div className="min-h-screen w-full bg-[#070D19] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-3xl bg-[#0D1836] border border-amber-500/30 shadow-2xl p-8 text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
          <ShieldCheck className="w-8 h-8 text-amber-400" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-white leading-snug">
            সাময়িকভাবে সেবা বন্ধ আছে, আপনার হিসাব নিরাপদ আছে
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            আজকের সার্ভার রিড সীমা শেষ হয়ে যাওয়ায় সাময়িকভাবে নতুন তথ্য লোড করা বন্ধ রাখা হয়েছে।
            আপনার সকল আমানত, ঋণ ও তথ্য সম্পূর্ণ নিরাপদ আছে।
          </p>
        </div>
        <div className="rounded-xl bg-[#070D19]/70 border border-white/10 p-3.5 text-xs text-amber-200/90">
          দৈনিক সীমা প্রতিদিন মধ্যরাত (Pacific Time) পর স্বয়ংক্রিয়ভাবে রিসেট হয়। অনুগ্রহ করে পরে আবার চেষ্টা করুন।
        </div>
      </div>
    </div>
  );
};
