export type WithdrawalMode = 'goal_lock' | 'date_unlock' | 'flexible_goal';

export type SavingsPlanStatus =
  | 'pending_first_deposit'
  | 'active'
  | 'paused'
  | 'completed'
  | 'cancelled';

export type SavingsInstallmentStatus =
  | 'paid'
  | 'pending_verification'
  | 'due_today'
  | 'grace'
  | 'upcoming'
  | 'shifted';

export type RewardTier = 'silver' | 'gold';
export type RewardOptionType = 'none' | 'single' | 'or_choice' | 'both';
export type RewardChoiceSelection = 'limit_increase' | 'subscription_discount' | 'both' | 'none';

export type SavingsRewardStatus =
  | 'pending_verification'
  | 'approved'
  | 'denied'
  | 'locked'
  | 'active'
  | 'awaiting_choice'
  | 'suspended'
  | 'revoked'
  | 'deferred_overdue'
  | 'claimed'
  | 'expired';

export type EmergencyReasonCode =
  | 'medical'
  | 'family_emergency'
  | 'income_stopped'
  | 'education'
  | 'other';

export type EmergencyRequestStatus =
  | 'verification'
  | 'approved_code_issued'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'expired'
  | 'locked_attempts';

export interface SavingsRewardBracket {
  bracketWeeks: number;
  label: string;
  tier: RewardTier;
  tierDays: number;
  profileBadge?: string;
  limitIncreaseAmount: number;
  limitIncreaseDays: number;
  discountPercent: number;
  discountExpiryDays: number;
  optionType: RewardOptionType;
  completionCertificate: boolean;
  minWeeklySecondPlan: number;
  summaryText: string;
  choiceTitle?: string;
}

export interface SavingsPlan {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  memberId?: string;
  goalType: string;
  title: string;
  iconKey: string;
  weeklyAmount: number;
  durationWeeks: number;
  targetAmount: number;
  installmentWeekday: number; // 0 (Sunday) .. 6 (Saturday)
  withdrawalMode: WithdrawalMode;
  status: SavingsPlanStatus;
  isFirstPlan: boolean;
  savedAmount: number;
  releasedAmount: number;
  confirmedInstallmentsCount: number;
  extraDepositsTotal: number;
  pauseWeeksUsed: number;
  maxPauseWeeks: number; // 4
  pausedUntil?: string | null;
  pausedAt?: string | null;
  missedShiftCount: number;
  consecutiveMissedCount: number;
  currentStreak: number;
  longestStreak: number;
  startDateIso: string;
  originalEndDateIso: string;
  currentEndDateIso: string;
  completedAtIso?: string | null;
  autoMoveAtIso?: string | null;
  fundsMovedToFlexible?: boolean;
  fundsMovedAtIso?: string | null;
  cancelledAtIso?: string | null;
  emergencyUnlockUsed: boolean;
  rewardStatus: SavingsRewardStatus;
  rewardBracketWeeks: number;
  rewardTier: RewardTier;
  rewardTierDays: number;
  rewardChoiceType: RewardOptionType;
  rewardChoiceSelected?: RewardChoiceSelection;
  rewardLimitAmount: number;
  rewardDiscountPercent: number;
  rewardProfileBadge?: string;
  rewardCompletionCertificate?: boolean;
  rewardActivatedAtIso?: string | null;
  rewardSuspendedReason?: string | null;
  rewardDecidedBy?: string | null;
  rewardDecidedByName?: string | null;
  rewardDecidedAt?: string | null;
  lastInstallmentPaidAtIso?: string | null;
  idempotencyKey?: string;
  createdAt: any;
  updatedAt?: any;
}

export type SavingsInstallmentMethod =
  | 'Account Balance'
  | 'Bkash'
  | 'Nagad'
  | 'Cash';

export interface SavingsInstallment {
  id: string;
  planId: string;
  userId: string;
  userName?: string;
  planTitle?: string;
  weekIndex: number; // 1..N for scheduled installments, or 0 for extra deposit
  kind: 'installment' | 'extra_deposit' | 'withdrawal_release' | 'refund_release';
  amount: number;
  method: SavingsInstallmentMethod;
  accountNumber?: string;
  transactionId?: string;
  memoId?: string;
  linkedTxId?: string;
  idempotencyKey: string;
  status: 'pending' | 'confirmed' | 'rejected';
  adminNotes?: string;
  decidedBy?: string;
  decidedAt?: string;
  createdAt: any;
  updatedAt?: any;
}

export interface SavingsEmergencyRequest {
  id: string;
  requestNumber: string; // EMG-XXXX
  planId: string;
  planTitle: string;
  userId: string;
  userName: string;
  userEmail?: string;
  memberId?: string;
  reasonCode: EmergencyReasonCode;
  reasonLabel: string;
  requestedAmount: number;
  planSavedAtRequest: number;
  note?: string;
  proofUrl?: string;
  status: EmergencyRequestStatus;
  waiveWait24h?: boolean;
  slaDeadlineIso: string;
  codeExpiresAtMs?: number;
  attemptsUsed: number;
  maxAttempts: number; // 3
  used: boolean;
  adminNotes?: string;
  decidedBy?: string;
  decidedAt?: string;
  redeemedAtIso?: string;
  idempotencyKey: string;
  createdAt: any;
  updatedAt?: any;
}

export interface SavingsRewardGrant {
  id: string;
  userId: string;
  userName?: string;
  memberId?: string;
  planId: string;
  planTitle: string;
  isFirstPlan: boolean;
  bracketWeeks: number;
  planWeeklyAmount?: number;
  planDurationWeeks?: number;
  planTargetAmount?: number;
  firstInstallmentMethod?: SavingsInstallmentMethod;
  firstInstallmentAmount?: number;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
  accountNumber?: string;
  transactionId?: string;
  memoId?: string;
  linkedTxId?: string;
  linkedInstallmentId?: string;
  paymentVerified?: boolean;
  rewardTier: RewardTier;
  rewardTierDays: number;
  selectedOption: RewardChoiceSelection;
  limitIncreaseAmount: number;
  limitIncreaseStatus: 'none' | 'active' | 'deferred_overdue' | 'expired' | 'revoked';
  limitActivatedAtIso?: string | null;
  limitExpiresAtIso?: string | null;
  discountPercent: number;
  discountStatus: 'none' | 'available' | 'used' | 'expired' | 'revoked';
  discountExpiresAtIso?: string | null;
  profileBadge?: string | null;
  completionCertificate?: boolean;
  subscriptionGrantedUntilIso?: string | null;
  denialReason?: string | null;
  decidedBy?: string | null;
  decidedByName?: string | null;
  decidedAt?: string | null;
  status: SavingsRewardStatus;
  grantedAtIso: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ComputedTimelineWeek {
  weekIndex: number;
  dueDateIso: string;
  graceEndIso: string;
  amount: number;
  status: SavingsInstallmentStatus;
  paidAtIso?: string;
  method?: string;
}

export interface ComputedPlanEvaluation {
  planId: string;
  savedAmount: number;
  pendingAmount: number;
  targetAmount: number;
  remainingAmount: number;
  progressPercent: number;
  effectiveStatus: SavingsPlanStatus;
  isTargetReached: boolean;
  isDurationElapsed: boolean;
  canReleaseFunds: boolean;
  canUnlockReward: boolean;
  weeksCovered: number;
  nextDueWeekIndex: number | null;
  nextDueDateIso: string | null;
  nextInstallmentStatus: SavingsInstallmentStatus | 'completed' | 'paused';
  missedShiftCount: number;
  consecutiveMissedCount: number;
  currentEndDateIso: string;
  currentStreak: number;
  longestStreak: number;
  milestonePercent: 0 | 25 | 50 | 75 | 100;
  timeline: ComputedTimelineWeek[];
}

export interface SuggestedGoalTemplate {
  id: string;
  goalType: string;
  title: string;
  subtitle: string;
  iconKey: string;
  weeklyAmount: number;
  durationWeeks: number;
  targetAmount: number;
  weekday: number;
  seasonalTag?: string;
}
