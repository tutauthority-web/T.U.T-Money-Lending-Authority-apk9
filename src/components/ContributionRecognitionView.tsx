import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  HeartHandshake,
  History,
  Info,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  Users
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { format } from 'date-fns';
import type { UserProfile } from '../App';
import {
  fetchAnonymousLeaderboard,
  fetchMemberContributionOverview,
  toggleLeaderboardOptOut,
  type LeaderboardResponse,
  type MemberContributionOverviewResponse
} from '../utils/contributionApi';
import type { AchievementThresholdConfig, LeaderboardCategory } from '../utils/contributionTypes';

interface ContributionRecognitionViewProps {
  profile: UserProfile;
  onBack: () => void;
  onOpenSubscription: () => void;
  addToast?: (title: string, msg: string, type?: 'success' | 'warning' | 'danger' | 'info') => void;
}

const LEADERBOARD_CATEGORIES: Array<{
  id: LeaderboardCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'since_joining',
    label: 'Since Joining',
    shortLabel: 'Lifetime',
    description: 'Primary cumulative verified subscription contributions since joining.'
  },
  {
    id: 'this_year',
    label: 'This Year',
    shortLabel: 'Yearly',
    description: 'Verified subscription contributions recorded in the current calendar year.'
  },
  {
    id: 'this_month',
    label: 'This Month',
    shortLabel: 'Monthly',
    description: 'Verified subscription contributions recorded during the active month.'
  },
  {
    id: 'support_impact',
    label: 'Support Impact',
    shortLabel: 'Bronze Support',
    description: 'Cumulative verified funds allocated directly to the Bronze Support Reserve.'
  },
  {
    id: 'recent_growth',
    label: 'Recent Growth',
    shortLabel: '30-Day Growth',
    description: 'Recent verified contribution momentum over the rolling 30-day window.'
  }
];

function getAchievementProgress(
  badge: AchievementThresholdConfig,
  member: MemberContributionOverviewResponse['member']
): { current: number; pct: number; unit: string } {
  let current = 0;
  let unit = '৳';
  if (badge.metric === 'verifiedTxCount') {
    current = member.verifiedTxCount || 0;
    unit = 'tx';
  } else if (badge.metric === 'consecutiveMonths') {
    current = member.consecutiveMonths || 0;
    unit = 'mo';
  } else {
    current = member.lifetimeVerifiedAmount || 0;
    unit = '৳';
  }
  const threshold = Math.max(1, badge.threshold || 1);
  const pct = Math.min(100, Math.round((current / threshold) * 100));
  return { current, pct, unit };
}

function getRowCategoryAmount(
  row: LeaderboardResponse['entries'][number],
  category: LeaderboardCategory
): number {
  switch (category) {
    case 'this_year':
      return row.yearlyVerifiedAmount;
    case 'this_month':
      return row.monthlyVerifiedAmount;
    case 'support_impact':
      return row.bronzeSupportAllocatedTotal;
    case 'recent_growth':
      return row.recentGrowthAmount;
    case 'since_joining':
    default:
      return row.lifetimeVerifiedAmount;
  }
}

export const ContributionRecognitionView: React.FC<ContributionRecognitionViewProps> = ({
  profile,
  onBack,
  onOpenSubscription,
  addToast
}) => {
  const [overview, setOverview] = useState<MemberContributionOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [activeCategory, setActiveCategory] = useState<LeaderboardCategory>('since_joining');
  const [searchAlias, setSearchAlias] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState<boolean>(true);
  const [boardError, setBoardError] = useState<string | null>(null);

  const [togglingOptOut, setTogglingOptOut] = useState<boolean>(false);

  // Debounce alias filter cleanly
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchAlias.trim());
      setPage(1);
    }, 240);
    return () => clearTimeout(timer);
  }, [searchAlias]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchMemberContributionOverview();
      setOverview(data);
    } catch (err: any) {
      setOverviewError(err?.message || 'Failed to load contribution overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setBoardLoading(true);
    setBoardError(null);
    try {
      const data = await fetchAnonymousLeaderboard({
        category: activeCategory,
        page,
        limit: 12,
        search: debouncedSearch
      });
      setLeaderboard(data);
    } catch (err: any) {
      setBoardError(err?.message || 'Failed to load smart leaderboard.');
    } finally {
      setBoardLoading(false);
    }
  }, [activeCategory, page, debouncedSearch]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const handleToggleOptOut = async () => {
    if (!overview || togglingOptOut) return;
    const nextState = !overview.member.optedOut;
    setTogglingOptOut(true);
    try {
      await toggleLeaderboardOptOut(nextState);
      await Promise.all([loadOverview(), loadLeaderboard()]);
      addToast?.(
        nextState ? 'Leaderboard Visibility Hidden' : 'Leaderboard Visibility Restored',
        nextState
          ? 'Your anonymous entry has been removed from public leaderboards with zero rank gaps.'
          : `Your anonymous alias (${overview.member.publicAlias}) is now visible on public leaderboards.`,
        'info'
      );
    } catch (err: any) {
      addToast?.('Update Failed', err?.message || 'Could not update leaderboard visibility.', 'danger');
    } finally {
      setTogglingOptOut(false);
    }
  };

  // Monthly Contribution & Reserve Impact Chart Series (derived strictly from verified records)
  const monthlyChartData = useMemo(() => {
    if (!overview?.history?.length) return [];
    const grouped = new Map<string, { month: string; netContribution: number; bronzeReserve: number }>();
    for (const rec of overview.history) {
      if (rec.status === 'refunded' || rec.status === 'reversed') continue;
      const month = rec.monthKey || String(rec.verifiedAt || '').slice(0, 7);
      if (!month) continue;
      const prev = grouped.get(month) || { month, netContribution: 0, bronzeReserve: 0 };
      prev.netContribution = Math.round((prev.netContribution + (Number(rec.netVerifiedAmount) || 0)) * 100) / 100;
      prev.bronzeReserve = Math.round((prev.bronzeReserve + (Number(rec.bronzeSupportAmount) || 0)) * 100) / 100;
      grouped.set(month, prev);
    }
    return Array.from(grouped.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [overview?.history]);

  const activeCategoryMeta =
    LEADERBOARD_CATEGORIES.find((c) => c.id === activeCategory) || LEADERBOARD_CATEGORIES[0];

  const podiumRows = useMemo(() => {
    if (!leaderboard || page !== 1 || debouncedSearch) return [];
    return leaderboard.entries.slice(0, 3);
  }, [leaderboard, page, debouncedSearch]);

  return (
    <div className="w-full max-w-[1440px] mx-auto space-y-6 pb-24 md:pb-16 text-left animate-fade-in">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-black text-white tracking-tight">
              Contribution &amp; Recognition
            </h1>
            <p className="text-xs text-slate-400">
              Verified ecosystem support, anonymous smart rankings &amp; Bronze Support Reserve impact
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => {
              loadOverview();
              loadLeaderboard();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading || boardLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenSubscription}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAD39C] text-[#141106] text-xs font-bold hover:brightness-105 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Award className="w-3.5 h-3.5" />
            <span>Manage Charter Tiers</span>
          </button>
        </div>
      </div>

      {/* Non-Financial Charter Safeguard Banner */}
      <div className="rounded-2xl bg-[#0B132B]/90 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-white">
              Zero-Bias Non-Financial Recognition &amp; Privacy Charter
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Recognition badges and anonymous leaderboard rankings celebrate community support only. They never alter credit scores, loan approvals, borrowing caps, or fee terms. Only verified paid subscriptions are counted.
            </p>
          </div>
        </div>
        {overview?.policy && (
          <div className="shrink-0 px-3 py-2 rounded-xl bg-slate-950/80 border border-white/[0.08] text-right font-mono">
            <div className="text-[10px] text-slate-400 uppercase">Current Allocation Split</div>
            <div className="text-xs font-bold text-[#EAD39C] tabular-nums mt-0.5">
              {overview.policy.bronzeSupportAllocationPercent}% Bronze Reserve · {overview.policy.lendingPoolAllocationPercent}% Lending Pool
            </div>
          </div>
        )}
      </div>

      {/* Error State for Overview */}
      {overviewError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-200">
          <span>{overviewError}</span>
          <button
            type="button"
            onClick={loadOverview}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION A: MY CONTRIBUTION                                            */}
      {/* ===================================================================== */}
      <section aria-labelledby="my-contribution-title" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 id="my-contribution-title" className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <HeartHandshake className="w-5 h-5 text-[#EAD39C]" />
              <span>My Contribution</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Your private verified tally — visible only to you as <strong className="text-slate-200">{profile.name}</strong>
            </p>
          </div>

          {overview && (
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-white/10 text-xs flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-slate-400">Your Public Alias:</span>
                <span className="font-mono font-bold text-[#EAD39C]">{overview.member.publicAlias}</span>
              </div>

              <button
                type="button"
                disabled={togglingOptOut}
                onClick={handleToggleOptOut}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                  overview.member.optedOut
                    ? 'bg-amber-500/10 border-amber-500/35 text-amber-300 hover:bg-amber-500/20'
                    : 'bg-slate-900 border-white/10 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {overview.member.optedOut ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{overview.member.optedOut ? 'Opted Out (Private)' : 'Public Alias Active'}</span>
              </button>
            </div>
          )}
        </div>

        {/* 4 Core KPI Cards + Separate Bronze Support Reserve Indicator */}
        {overviewLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-slate-900/70 border border-white/[0.06] animate-pulse" />
            ))}
          </div>
        ) : overview ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#0B1222] border border-white/[0.08]">
                <div className="text-[11px] font-medium text-slate-400">Lifetime Verified Contribution</div>
                <div className="text-2xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{overview.member.lifetimeVerifiedAmount.toLocaleString()}
                </div>
                <div className="text-[11px] text-emerald-400 font-mono mt-1 tabular-nums">
                  {overview.member.optedOut
                    ? 'Hidden from public rank'
                    : overview.member.ranks.since_joining
                    ? `Rank #${overview.member.ranks.since_joining} Since Joining`
                    : `${overview.member.verifiedTxCount} verified payments`}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0B1222] border border-white/[0.08]">
                <div className="text-[11px] font-medium text-slate-400">Monthly Contribution</div>
                <div className="text-2xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{overview.member.monthlyVerifiedAmount.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-1 tabular-nums">
                  {overview.member.optedOut
                    ? 'Private mode'
                    : overview.member.ranks.this_month
                    ? `Rank #${overview.member.ranks.this_month} This Month`
                    : `Cycle ${overview.member.currentMonthKey}`}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0B1222] border border-white/[0.08]">
                <div className="text-[11px] font-medium text-slate-400">Yearly Contribution</div>
                <div className="text-2xl font-black font-mono text-white tabular-nums mt-1">
                  ৳{overview.member.yearlyVerifiedAmount.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-1 tabular-nums">
                  {overview.member.optedOut
                    ? 'Private mode'
                    : overview.member.ranks.this_year
                    ? `Rank #${overview.member.ranks.this_year} in ${overview.member.currentYearKey}`
                    : `Year ${overview.member.currentYearKey}`}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0B1222] border border-amber-500/25">
                <div className="text-[11px] font-medium text-amber-300/90">Your Bronze Support Impact</div>
                <div className="text-2xl font-black font-mono text-[#EAD39C] tabular-nums mt-1">
                  ৳{overview.member.bronzeSupportAllocatedTotal.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-1 tabular-nums">
                  Ecosystem Reserve Bal: ৳{overview.bronzeSupportReserveSummary.availableBalance.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Category Rankings Matrix + Monthly Trend Chart */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Positions Across All 5 Categories */}
              <div className="lg:col-span-5 rounded-2xl bg-[#0B1222] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#EAD39C]" />
                    <span>Category Positions</span>
                  </h3>
                  <span className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                    {overview.member.totalPublicContributors} ranked aliases
                  </span>
                </div>

                <div className="space-y-2">
                  {LEADERBOARD_CATEGORIES.map((cat) => {
                    const pos = overview.member.optedOut ? null : overview.member.ranks[cat.id];
                    const isFocused = activeCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setActiveCategory(cat.id);
                          setPage(1);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                          isFocused
                            ? 'bg-amber-500/10 border-amber-500/40 text-white'
                            : 'bg-slate-950/60 border-white/[0.06] text-slate-300 hover:border-white/15'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold">{cat.label}</div>
                          <div className="text-[10.5px] text-slate-400 truncate">{cat.shortLabel} ranking</div>
                        </div>
                        <div className="font-mono text-sm font-black tabular-nums text-[#EAD39C]">
                          {overview.member.optedOut ? 'Hidden' : pos ? `#${pos}` : '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {overview.member.rankHistory && overview.member.rankHistory.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                    <div className="text-[10.5px] font-mono uppercase text-slate-400">Recorded Position Snapshots</div>
                    <div className="flex flex-wrap gap-1.5">
                      {overview.member.rankHistory.slice(-4).map((snap) => (
                        <div
                          key={snap.dateKey}
                          className="px-2 py-1 rounded-lg bg-slate-950 border border-white/[0.06] text-[10px] font-mono text-slate-300 tabular-nums"
                        >
                          {snap.dateKey}: {snap.sinceJoiningRank ? `#${snap.sinceJoiningRank}` : '—'}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Monthly Contribution & Bronze Allocation Trend */}
              <div className="lg:col-span-7 rounded-2xl bg-[#0B1222] border border-white/[0.08] p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Verified Contribution Timeline</h3>
                    <p className="text-[11px] text-slate-400">Net verified contribution vs Bronze Support Reserve allocation</p>
                  </div>
                  <span className="text-[10.5px] font-mono text-slate-400">BDT (৳)</span>
                </div>

                {monthlyChartData.length === 0 ? (
                  <div className="h-52 rounded-xl bg-slate-950/60 border border-white/[0.05] flex flex-col items-center justify-center text-center p-4">
                    <Sparkles className="w-5 h-5 text-slate-500 mb-2" />
                    <div className="text-xs font-semibold text-slate-300">No verified paid contributions yet</div>
                    <p className="text-[11px] text-slate-500 mt-1 max-w-xs">
                      Once a paid Silver or Gold subscription is verified, your timeline and Bronze Reserve allocation will chart here.
                    </p>
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={monthlyChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="netContribGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#60A5FA" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#60A5FA" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="bronzeReserveGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#EAD39C" stopOpacity={0.45} />
                            <stop offset="95%" stopColor="#EAD39C" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="month" stroke="#94A3B8" fontSize={11} tickLine={false} />
                        <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#091022',
                            borderColor: 'rgba(255,255,255,0.12)',
                            borderRadius: '12px',
                            fontSize: '12px'
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="netContribution"
                          name="Verified Contribution (৳)"
                          stroke="#60A5FA"
                          fillOpacity={1}
                          fill="url(#netContribGrad)"
                        />
                        <Area
                          type="monotone"
                          dataKey="bronzeReserve"
                          name="Bronze Support Reserve (৳)"
                          stroke="#EAD39C"
                          fillOpacity={1}
                          fill="url(#bronzeReserveGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Achievements Showcase */}
            <div className="rounded-2xl bg-[#0B1222] border border-white/[0.08] p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-[#EAD39C]" />
                  <h3 className="text-sm font-bold text-white">Contribution Milestones</h3>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {overview.member.unlockedAchievements.length} of {overview.achievementCatalog.length} unlocked
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {overview.achievementCatalog.map((badge) => {
                  const unlocked = overview.member.unlockedAchievements.includes(badge.id);
                  const prog = getAchievementProgress(badge, overview.member);
                  return (
                    <div
                      key={badge.id}
                      className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 ${
                        unlocked
                          ? 'bg-emerald-500/[0.07] border-emerald-500/35'
                          : 'bg-slate-950/70 border-white/[0.07]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-extrabold"
                            style={{ color: unlocked ? badge.badgeColor : '#CBD5E1' }}
                          >
                            {badge.title}
                          </span>
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              unlocked ? 'text-emerald-400' : 'text-slate-600'
                            }`}
                          />
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">{badge.description}</p>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                          <span>
                            {prog.unit === '৳'
                              ? `৳${prog.current.toLocaleString()} / ৳${badge.threshold.toLocaleString()}`
                              : `${prog.current} / ${badge.threshold} ${prog.unit}`}
                          </span>
                          <span>{prog.pct}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-900 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${prog.pct}%`,
                              backgroundColor: unlocked ? '#34D399' : badge.badgeColor
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* ===================================================================== */}
      {/* SECTION B: SMART ANONYMOUS LEADERBOARD                                */}
      {/* ===================================================================== */}
      <section aria-labelledby="smart-leaderboard-title" className="rounded-3xl bg-[#0B1222] border border-white/[0.08] p-4 sm:p-6 space-y-5 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <div>
            <h2 id="smart-leaderboard-title" className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#EAD39C]" />
              <span>Smart Anonymous Leaderboard</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {activeCategoryMeta.description} Other members appear strictly under randomized aliases (e.g. <span className="font-mono text-slate-300">TUT-****82</span>). Opted-out members leave zero rank gaps.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchAlias}
                onChange={(e) => setSearchAlias(e.target.value)}
                placeholder="Find alias (e.g. 82)"
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-950 border border-white/10 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/60"
              />
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-white/[0.08] text-[11px] font-mono text-slate-300 flex items-center gap-1.5 tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#EAD39C]" />
              <span>{leaderboard?.totalContributors || 0} Public</span>
            </div>
          </div>
        </div>

        {/* Category Switcher */}
        <div className="flex flex-wrap gap-2">
          {LEADERBOARD_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.id);
                  setPage(1);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  active
                    ? 'bg-[#EAD39C] text-[#141106] border-[#EAD39C]'
                    : 'bg-slate-950/75 text-slate-300 border-white/10 hover:border-white/25 hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Top 3 Showcase Cards (Page 1 Unfiltered) */}
        {podiumRows.length > 0 && !boardLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {podiumRows.map((entry, idx) => {
              const amount = getRowCategoryAmount(entry, activeCategory);
              const podiumColor =
                idx === 0
                  ? 'border-[#EAD39C]/50 bg-[#EAD39C]/[0.07]'
                  : idx === 1
                  ? 'border-slate-300/35 bg-slate-300/[0.05]'
                  : 'border-amber-700/45 bg-amber-700/[0.06]';
              return (
                <div
                  key={`${entry.publicAlias}-${entry.rank}`}
                  className={`p-4 rounded-2xl border ${podiumColor} flex items-center justify-between gap-3`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black font-mono text-[#EAD39C] tabular-nums">
                        #{entry.rank}
                      </span>
                      <span className="text-sm font-bold font-mono text-white truncate">
                        {entry.publicAlias}
                      </span>
                      {entry.isCurrentUser && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          You
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-1 tabular-nums">
                      Since {entry.activeSinceMonth} · {entry.unlockedAchievements.length} badges
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black font-mono text-white tabular-nums">
                      ৳{amount.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                      {entry.verifiedTxCount} verified
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Leaderboard Error / Empty / Table */}
        {boardError ? (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between">
            <span>{boardError}</span>
            <button
              type="button"
              onClick={loadLeaderboard}
              className="px-3 py-1 rounded-lg bg-rose-500/20 font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : boardLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-slate-900/70 animate-pulse" />
            ))}
          </div>
        ) : !leaderboard || leaderboard.entries.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-950/60 border border-white/[0.06] text-center space-y-2">
            <Trophy className="w-7 h-7 text-slate-500 mx-auto" />
            <div className="text-sm font-bold text-slate-200">No Matching Public Contributors</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Verified paid contributions appear here under randomized anonymous aliases. Free Bronze tier or opted-out accounts do not appear publicly.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/90 border-b border-white/[0.07] text-[10.5px] font-mono uppercase text-slate-400">
                  <th className="py-3 px-4">Rank</th>
                  <th className="py-3 px-4">Anonymous Alias</th>
                  <th className="py-3 px-4">{activeCategoryMeta.label}</th>
                  <th className="py-3 px-4 hidden sm:table-cell">Bronze Impact</th>
                  <th className="py-3 px-4 hidden md:table-cell">Since</th>
                  <th className="py-3 px-4 text-right">Milestones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {leaderboard.entries.map((row) => {
                  const categoryVal = getRowCategoryAmount(row, activeCategory);
                  return (
                    <tr
                      key={`${row.rank}-${row.publicAlias}`}
                      className={`transition ${
                        row.isCurrentUser
                          ? 'bg-emerald-500/[0.09]'
                          : 'hover:bg-white/[0.02]'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono font-black text-[#EAD39C] tabular-nums">
                        #{row.rank}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-white">
                        <div className="flex items-center gap-2">
                          <span>{row.publicAlias}</span>
                          {row.isCurrentUser && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              You ({profile.name.split(' ')[0]})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-white tabular-nums">
                        ৳{categoryVal.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 hidden sm:table-cell font-mono text-amber-300 tabular-nums">
                        ৳{row.bronzeSupportAllocatedTotal.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell font-mono text-slate-400 tabular-nums">
                        {row.activeSinceMonth}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                        {row.unlockedAchievements.length} / 5
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {leaderboard && leaderboard.totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-400 font-mono">
            <span>
              Page {leaderboard.page} of {leaderboard.totalPages} · {leaderboard.totalItems} results
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-2 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= leaderboard.totalPages}
                onClick={() => setPage((p) => Math.min(leaderboard.totalPages, p + 1))}
                className="p-2 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* SECTION C: VERIFIED CONTRIBUTION & REFUND HISTORY                     */}
      {/* ===================================================================== */}
      <section aria-labelledby="contribution-history-title" className="rounded-3xl bg-[#0B1222] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div>
            <h2 id="contribution-history-title" className="text-base font-extrabold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-[#EAD39C]" />
              <span>Your Verified Contribution &amp; Reversal History</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Immutable ledger of verified subscriptions, Bronze Support Reserve allocations, and any partial or full refunds.
            </p>
          </div>
        </div>

        {overviewLoading ? (
          <div className="h-28 rounded-2xl bg-slate-900/70 animate-pulse" />
        ) : !overview || overview.history.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-950/60 border border-white/[0.06] text-center space-y-2">
            <Clock className="w-6 h-6 text-slate-500 mx-auto" />
            <div className="text-xs font-bold text-slate-300">No Verified Contribution Records Found</div>
            <p className="text-[11px] text-slate-400">
              Pending, failed, rejected, or free Bronze activations do not create monetary contribution entries.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/90 border-b border-white/[0.07] text-[10.5px] font-mono uppercase text-slate-400">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Plan &amp; Method</th>
                  <th className="py-3 px-4">Gross</th>
                  <th className="py-3 px-4">Refunded</th>
                  <th className="py-3 px-4">Net Verified</th>
                  <th className="py-3 px-4">Bronze Reserve</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {overview.history.map((rec) => {
                  const dateLabel = (() => {
                    try {
                      return format(new Date(rec.verifiedAt), 'dd MMM yyyy');
                    } catch {
                      return rec.monthKey || '—';
                    }
                  })();
                  const statusTone =
                    rec.status === 'verified'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : rec.status === 'partially_refunded'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30';

                  return (
                    <tr key={rec.recordId} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {dateLabel}
                        {rec.isHistorical && (
                          <span className="ml-1.5 text-[9.5px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/25">
                            HIST
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-white capitalize">
                          {rec.plan} ({rec.durationMonths}mo)
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-400">
                          {rec.paymentMethod} · {rec.paymentRef}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 tabular-nums">
                        ৳{rec.grossAmount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-rose-300 tabular-nums">
                        {rec.refundedAmount > 0 ? `-৳${rec.refundedAmount.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-white tabular-nums">
                        ৳{rec.netVerifiedAmount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#EAD39C] tabular-nums">
                        ৳{rec.bronzeSupportAmount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${statusTone}`}>
                          {rec.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-start gap-2 text-[11px] text-slate-400 pt-1">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
          <span>
            Historical records marked <span className="font-mono text-blue-300">HIST</span> reflect verified past subscriptions; Bronze Support Reserve credits on historical items apply only to funds reconciled as available by T.U.T Authority.
          </span>
        </div>
      </section>
    </div>
  );
};
