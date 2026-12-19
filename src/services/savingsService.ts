import {
  collection,
  doc,
  Firestore,
  runTransaction,
  serverTimestamp,
  updateDoc
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import type {
  EmergencyReasonCode,
  RewardChoiceSelection,
  SavingsEmergencyRequest,
  SavingsInstallmentMethod,
  SavingsPlan,
  SavingsRewardGrant,
  WithdrawalMode
} from '../types/savings';
import type { UserProfile } from '../App';
import {
  addDaysIso,
  alignToWeekdayIso,
  AUTO_MOVE_COMPLETED_DAYS,
  canStrengthenWithdrawalMode,
  computeExtendedSubscriptionExpiry,
  EMERGENCY_MAX_WRONG_ATTEMPTS,
  formatRewardClaimLabel,
  getDefaultRewardChoiceForBracket,
  getMinWeeklyAmountForPlan,
  MAX_ACTIVE_SAVINGS_PLANS,
  MAX_PAUSE_WEEKS_PER_PLAN,
  MIN_SAVINGS_DURATION_WEEKS,
  resolveRewardBracket
} from '../utils/savingsEngine';

function roundMoney(v: number): number {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function logSavingsFirestoreError(
  error: unknown,
  operation: string,
  path: string,
  attemptedWrites?: string[]
): never {
  const auth = getAuth();
  const detail = {
    error: error instanceof Error ? error.message : String(error),
    code: (error as any)?.code || null,
    operationType: operation,
    path,
    attemptedWrites: attemptedWrites || [path],
    userId: auth.currentUser?.uid || null
  };
  console.error('[Savings Firestore Error]:', JSON.stringify(detail));
  throw error instanceof Error ? error : new Error(String(error));
}

function makeShortCode(len = 4): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export interface CreateSavingsPlanInput {
  user: UserProfile;
  existingPlans: SavingsPlan[];
  hasOverdueLoan: boolean;
  goalType: string;
  title: string;
  iconKey: string;
  weeklyAmount: number;
  durationWeeks: number;
  installmentWeekday: number;
  withdrawalMode: WithdrawalMode;
  firstDepositMethod: SavingsInstallmentMethod;
  accountNumber?: string;
  transactionId?: string;
}

export interface CreateSavingsPlanResult {
  planId: string;
  installmentId: string;
  txId: string;
  memoId: string;
  isFirstPlan: boolean;
  activatedImmediately: boolean;
  rewardSummaryText: string;
  rewardStatus: SavingsPlan['rewardStatus'];
}

export async function createSavingsPlan(
  db: Firestore,
  input: CreateSavingsPlanInput
): Promise<CreateSavingsPlanResult> {
  const {
    user,
    existingPlans,
    hasOverdueLoan,
    goalType,
    title,
    iconKey,
    weeklyAmount,
    durationWeeks,
    installmentWeekday,
    withdrawalMode,
    firstDepositMethod,
    accountNumber = '',
    transactionId = ''
  } = input;

  const cleanWeekly = Math.round(Number(weeklyAmount));
  const cleanWeeks = Math.floor(Number(durationWeeks));
  if (!Number.isFinite(cleanWeeks) || cleanWeeks < MIN_SAVINGS_DURATION_WEEKS || cleanWeeks > 104) {
    throw new Error(`Duration must be between ${MIN_SAVINGS_DURATION_WEEKS} and 104 weeks.`);
  }

  const activeCount = existingPlans.filter(
    (p) => p.status === 'active' || p.status === 'paused' || p.status === 'pending_first_deposit'
  ).length;
  if (activeCount >= MAX_ACTIVE_SAVINGS_PLANS) {
    throw new Error(`You can have at most ${MAX_ACTIVE_SAVINGS_PLANS} active savings plans at a time.`);
  }

  const isFirstPlan = !user.hasUsedFirstSavingsPlanBenefit && existingPlans.length === 0;
  const minWeekly = getMinWeeklyAmountForPlan(cleanWeeks, isFirstPlan);
  if (!Number.isFinite(cleanWeekly) || cleanWeekly < minWeekly) {
    throw new Error(
      isFirstPlan
        ? 'Weekly savings amount must be at least ৳1.'
        : `Minimum weekly amount for a ${cleanWeeks}-week follow-up plan is ৳${minWeekly}.`
    );
  }

  const cleanAccountNumber = accountNumber.trim().slice(0, 60);
  const cleanTransactionId = transactionId.trim().slice(0, 100);
  if (firstDepositMethod === 'Bkash' || firstDepositMethod === 'Nagad') {
    if (!cleanAccountNumber || !cleanTransactionId) {
      throw new Error('Sender account number and Transaction ID are required for bKash/Nagad payment.');
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const startDateIso = alignToWeekdayIso(now, installmentWeekday);
  const originalEndDateIso = addDaysIso(startDateIso, (cleanWeeks - 1) * 7);
  const targetAmount = cleanWeekly * cleanWeeks;
  const bracket = resolveRewardBracket(cleanWeeks);

  const planId = `sav_${user.uid.slice(0, 6)}_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const instId = `inst_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const txId = `tx_sav_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

  const planRef = doc(db, 'savings_plans', planId);
  const instRef = doc(db, 'savings_installments', instId);
  const txRef = doc(db, 'transactions', txId);
  const userRef = doc(db, 'users', user.uid);
  const rewardRef = doc(db, 'savings_rewards', `rew_${planId}`);
  const auditRef = doc(collection(db, 'audit_logs'));

  const payFromBalance = firstDepositMethod === 'Account Balance';
  let finalRewardStatus: SavingsPlan['rewardStatus'] = 'locked';
  let lastAttemptedPath = `savings_plans/${planId}`;
  const attemptedWrites: string[] = [];

  const traceStage = (path: string) => {
    lastAttemptedPath = path;
    attemptedWrites.push(path);
    console.info('[Savings Trace] Write queued:', path);
  };

  try {
    await runTransaction(db, async (t) => {
      attemptedWrites.length = 0;
      lastAttemptedPath = `users/${user.uid}`;
      const userSnap = await t.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('Member profile not found.');
      }
      const liveUser = userSnap.data() as UserProfile;
      const liveDeposit = Number(liveUser.totalDeposit) || 0;

      if (payFromBalance && liveDeposit < cleanWeekly) {
        const shortfall = roundMoney(cleanWeekly - liveDeposit);
        throw new Error(
          `Insufficient Flexible Balance: available ৳${liveDeposit.toLocaleString()}, needed ৳${cleanWeekly.toLocaleString()} (short by ৳${shortfall.toLocaleString()}).`
        );
      }

      const balanceBefore = roundMoney(liveDeposit);
      const balanceAfter = payFromBalance ? roundMoney(liveDeposit - cleanWeekly) : balanceBefore;

      // Rewards ALWAYS start as pending_verification; only Admin may approve & grant tier/benefits.
      const rewardStatus: SavingsPlan['rewardStatus'] = 'pending_verification';
      const rewardActivatedAtIso: string | null = null;
      const defaultChoice = getDefaultRewardChoiceForBracket(bracket);

      if (payFromBalance) {
        traceStage(`users/${user.uid}`);
        t.update(userRef, {
          totalDeposit: balanceAfter,
          updatedAt: serverTimestamp()
        });
      }

      finalRewardStatus = rewardStatus;

      const cleanTitle = (title.trim() || 'Amanah Goal').slice(0, 100);
      const cleanUserName = String(liveUser.name || user.name || 'Member').trim().slice(0, 120) || 'Member';
      const cleanUserEmail = String(liveUser.email || user.email || '').trim().slice(0, 160);
      const cleanMemberId = String(liveUser.memberId || user.memberId || '').trim().slice(0, 80);

      const newPlan: SavingsPlan = {
        id: planId,
        userId: user.uid,
        userName: cleanUserName,
        userEmail: cleanUserEmail,
        memberId: cleanMemberId,
        goalType: String(goalType || 'custom').slice(0, 60),
        title: cleanTitle,
        iconKey: String(iconKey || 'target').slice(0, 40),
        weeklyAmount: cleanWeekly,
        durationWeeks: cleanWeeks,
        targetAmount,
        installmentWeekday,
        withdrawalMode,
        status: payFromBalance ? 'active' : 'pending_first_deposit',
        isFirstPlan,
        savedAmount: payFromBalance ? cleanWeekly : 0,
        releasedAmount: 0,
        confirmedInstallmentsCount: payFromBalance ? 1 : 0,
        extraDepositsTotal: 0,
        pauseWeeksUsed: 0,
        maxPauseWeeks: MAX_PAUSE_WEEKS_PER_PLAN,
        pausedUntil: null,
        pausedAt: null,
        missedShiftCount: 0,
        consecutiveMissedCount: 0,
        currentStreak: payFromBalance ? 1 : 0,
        longestStreak: payFromBalance ? 1 : 0,
        startDateIso,
        originalEndDateIso,
        currentEndDateIso: originalEndDateIso,
        completedAtIso: null,
        autoMoveAtIso: null,
        fundsMovedToFlexible: false,
        fundsMovedAtIso: null,
        cancelledAtIso: null,
        emergencyUnlockUsed: false,
        rewardStatus,
        rewardBracketWeeks: bracket.bracketWeeks,
        rewardTier: bracket.tier,
        rewardTierDays: bracket.tierDays,
        rewardChoiceType: bracket.optionType,
        rewardChoiceSelected: defaultChoice,
        rewardLimitAmount: bracket.limitIncreaseAmount,
        rewardDiscountPercent: bracket.discountPercent,
        ...(bracket.profileBadge ? { rewardProfileBadge: bracket.profileBadge } : {}),
        rewardCompletionCertificate: Boolean(bracket.completionCertificate),
        rewardActivatedAtIso,
        rewardSuspendedReason: null,
        lastInstallmentPaidAtIso: payFromBalance ? nowIso : null,
        idempotencyKey: `plan_${planId}`,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      traceStage(`savings_plans/${planId}`);
      t.set(planRef, newPlan);

      const instDoc: Record<string, any> = {
        id: instId,
        planId,
        userId: user.uid,
        userName: cleanUserName,
        planTitle: cleanTitle,
        weekIndex: 1,
        kind: 'installment',
        amount: cleanWeekly,
        method: firstDepositMethod,
        ...(cleanAccountNumber ? { accountNumber: cleanAccountNumber } : {}),
        ...(cleanTransactionId ? { transactionId: cleanTransactionId } : {}),
        memoId,
        linkedTxId: txId,
        idempotencyKey: `first_inst_${planId}`,
        status: payFromBalance ? 'confirmed' : 'pending',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      traceStage(`savings_installments/${instId}`);
      t.set(instRef, instDoc);

      const txDoc: Record<string, any> = {
        userId: user.uid,
        userName: cleanUserName.slice(0, 99),
        type: payFromBalance ? 'savings_transfer' : 'savings_deposit',
        savingsPlanId: planId,
        savingsInstallmentId: instId,
        savingsKind: 'installment',
        amount: cleanWeekly,
        exactAmount: cleanWeekly,
        method: firstDepositMethod,
        ...(cleanAccountNumber ? { accountNumber: cleanAccountNumber.slice(0, 49) } : {}),
        ...(cleanTransactionId ? { transactionId: cleanTransactionId.slice(0, 99) } : {}),
        status: payFromBalance ? 'confirmed' : 'pending',
        memoId,
        reference: `Amanah Goal "${cleanTitle}" — Week 1`.slice(0, 200),
        idempotencyKey: `tx_first_inst_${planId}`,
        timestamp: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      traceStage(`transactions/${txId}`);
      t.set(txRef, txDoc);

      const rewardClaimDoc: Record<string, any> = {
        id: `rew_${planId}`,
        userId: user.uid,
        userName: cleanUserName,
        ...(cleanMemberId ? { memberId: cleanMemberId } : {}),
        planId,
        planTitle: cleanTitle,
        isFirstPlan,
        bracketWeeks: bracket.bracketWeeks,
        planWeeklyAmount: cleanWeekly,
        planDurationWeeks: cleanWeeks,
        planTargetAmount: targetAmount,
        firstInstallmentMethod: firstDepositMethod,
        firstInstallmentAmount: cleanWeekly,
        ...(payFromBalance ? { balanceBefore, balanceAfter } : {}),
        ...(cleanAccountNumber ? { accountNumber: cleanAccountNumber } : {}),
        ...(cleanTransactionId ? { transactionId: cleanTransactionId } : {}),
        memoId,
        linkedTxId: txId,
        linkedInstallmentId: instId,
        paymentVerified: payFromBalance,
        rewardTier: bracket.tier,
        rewardTierDays: bracket.tierDays,
        selectedOption: defaultChoice,
        limitIncreaseAmount: bracket.limitIncreaseAmount,
        limitIncreaseStatus: 'none',
        discountPercent: bracket.discountPercent,
        discountStatus: 'none',
        profileBadge: bracket.profileBadge || null,
        completionCertificate: Boolean(bracket.completionCertificate),
        status: 'pending_verification',
        grantedAtIso: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      traceStage(`savings_rewards/rew_${planId}`);
      t.set(rewardRef, rewardClaimDoc);

      traceStage(`audit_logs/${auditRef.id}`);
      t.set(auditRef, {
        timestamp: serverTimestamp(),
        actorEmail: cleanUserEmail || 'member@tut.org',
        actorName: cleanUserName,
        action: 'SAVINGS_PLAN_CREATED',
        details: `Created Amanah Goal "${cleanTitle}" (${cleanWeeks}w x ৳${cleanWeekly} = ৳${targetAmount}) via ${firstDepositMethod}. Reward claim rew_${planId} pending verification.`,
        severity: 'info'
      });
    });

    return {
      planId,
      installmentId: instId,
      txId,
      memoId,
      isFirstPlan,
      activatedImmediately: payFromBalance,
      rewardSummaryText: bracket.summaryText,
      rewardStatus: finalRewardStatus
    };
  } catch (err) {
    return logSavingsFirestoreError(err, 'create', lastAttemptedPath, attemptedWrites);
  }
}

export async function paySavingsInstallmentWithBalance(
  db: Firestore,
  params: {
    plan: SavingsPlan;
    user: UserProfile;
    amount: number;
    weekIndex: number;
    kind: 'installment' | 'extra_deposit';
    hasOverdueLoan?: boolean;
  }
): Promise<{
  installmentId: string;
  txId: string;
  memoId: string;
  newSavedAmount: number;
  completedNow: boolean;
  rewardUnlockedNow: boolean;
}> {
  const cleanAmt = roundMoney(params.amount);
  if (cleanAmt <= 0) {
    throw new Error('Payment amount must be positive.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const planRef = doc(db, 'savings_plans', params.plan.id);
  const userRef = doc(db, 'users', params.user.uid);
  const instId = `inst_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const txId = `tx_sav_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const instRef = doc(db, 'savings_installments', instId);
  const txRef = doc(db, 'transactions', txId);
  const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

  let newSavedAmount = 0;
  let completedNow = false;
  let rewardUnlockedNow = false;

  try {
    await runTransaction(db, async (t) => {
      const [userSnap, planSnap] = await Promise.all([
        t.get(userRef),
        t.get(planRef)
      ]);
      if (!userSnap.exists() || !planSnap.exists()) {
        throw new Error('Plan or account record not found.');
      }

      const liveUser = userSnap.data() as UserProfile;
      const livePlan = planSnap.data() as SavingsPlan;
      const liveDeposit = Number(liveUser.totalDeposit) || 0;

      if (liveDeposit < cleanAmt) {
        const shortfall = roundMoney(cleanAmt - liveDeposit);
        throw new Error(
          `Insufficient Flexible Balance: available ৳${liveDeposit.toLocaleString()}, needed ৳${cleanAmt.toLocaleString()} (short by ৳${shortfall.toLocaleString()}).`
        );
      }

      newSavedAmount = roundMoney((Number(livePlan.savedAmount) || 0) + cleanAmt);
      completedNow = newSavedAmount >= Number(livePlan.targetAmount || 0) && !livePlan.fundsMovedToFlexible;

      const planUpdates: Record<string, any> = {
        savedAmount: newSavedAmount,
        status: completedNow
          ? 'completed'
          : livePlan.status === 'pending_first_deposit'
          ? 'active'
          : livePlan.status,
        confirmedInstallmentsCount:
          (Number(livePlan.confirmedInstallmentsCount) || 0) + (params.kind === 'installment' ? 1 : 0),
        extraDepositsTotal:
          (Number(livePlan.extraDepositsTotal) || 0) + (params.kind === 'extra_deposit' ? cleanAmt : 0),
        currentStreak: (Number(livePlan.currentStreak) || 0) + (params.kind === 'installment' ? 1 : 0),
        longestStreak: Math.max(
          Number(livePlan.longestStreak) || 0,
          (Number(livePlan.currentStreak) || 0) + (params.kind === 'installment' ? 1 : 0)
        ),
        lastInstallmentPaidAtIso: nowIso,
        updatedAt: nowIso
      };

      if (completedNow && !livePlan.completedAtIso) {
        planUpdates.completedAtIso = nowIso;
        planUpdates.autoMoveAtIso = addDaysIso(nowIso, AUTO_MOVE_COMPLETED_DAYS);
      }

      // Members NEVER self-grant tiers or approved reward statuses; keep existing rewardStatus unless transitioning legacy 'locked' to pending_verification
      if (livePlan.rewardStatus === 'locked' && !livePlan.emergencyUnlockUsed) {
        planUpdates.rewardStatus = 'pending_verification';
      }

      const userUpdates: Record<string, any> = {
        totalDeposit: roundMoney(liveDeposit - cleanAmt),
        updatedAt: serverTimestamp()
      };

      t.update(userRef, userUpdates);
      t.update(planRef, planUpdates);

      t.set(instRef, {
        id: instId,
        planId: livePlan.id,
        userId: params.user.uid,
        userName: liveUser.name || 'Member',
        planTitle: livePlan.title,
        weekIndex: params.weekIndex,
        kind: params.kind,
        amount: cleanAmt,
        method: 'Account Balance',
        memoId,
        linkedTxId: txId,
        idempotencyKey: `bal_inst_${livePlan.id}_${instId}`,
        status: 'confirmed',
        createdAt: nowIso,
        updatedAt: nowIso
      });

      t.set(txRef, {
        userId: params.user.uid,
        userName: liveUser.name || 'Member',
        type: 'savings_transfer',
        savingsPlanId: livePlan.id,
        savingsInstallmentId: instId,
        savingsKind: params.kind,
        amount: cleanAmt,
        exactAmount: cleanAmt,
        method: 'Account Balance',
        status: 'confirmed',
        memoId,
        reference:
          params.kind === 'extra_deposit'
            ? `Extra Savings Deposit -> "${livePlan.title}"`
            : `Goal "${livePlan.title}" — Week ${params.weekIndex}`,
        idempotencyKey: `tx_bal_inst_${livePlan.id}_${instId}`,
        timestamp: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });

    return {
      installmentId: instId,
      txId,
      memoId,
      newSavedAmount,
      completedNow,
      rewardUnlockedNow
    };
  } catch (err) {
    return logSavingsFirestoreError(err, 'write', `savings_plans/${params.plan.id}`);
  }
}

export async function submitExternalSavingsPayment(
  db: Firestore,
  params: {
    plan: SavingsPlan;
    user: UserProfile;
    amount: number;
    weekIndex: number;
    kind: 'installment' | 'extra_deposit';
    method: 'Bkash' | 'Nagad' | 'Cash';
    accountNumber: string;
    transactionId: string;
  }
): Promise<{ installmentId: string; txId: string; memoId: string }> {
  const cleanAmt = roundMoney(params.amount);
  if (cleanAmt <= 0) throw new Error('Payment amount must be positive.');
  if (!params.accountNumber.trim() || !params.transactionId.trim()) {
    throw new Error('Sender account number and Transaction ID / reference are required.');
  }

  const nowIso = new Date().toISOString();
  const instId = `inst_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const txId = `tx_sav_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

  try {
    await runTransaction(db, async (t) => {
      const planRef = doc(db, 'savings_plans', params.plan.id);
      const planSnap = await t.get(planRef);
      if (!planSnap.exists()) throw new Error('Savings plan not found.');

      t.set(doc(db, 'savings_installments', instId), {
        id: instId,
        planId: params.plan.id,
        userId: params.user.uid,
        userName: params.user.name || 'Member',
        planTitle: params.plan.title,
        weekIndex: params.weekIndex,
        kind: params.kind,
        amount: cleanAmt,
        method: params.method,
        accountNumber: params.accountNumber.trim(),
        transactionId: params.transactionId.trim(),
        memoId,
        linkedTxId: txId,
        idempotencyKey: `ext_inst_${params.plan.id}_${instId}`,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso
      });

      t.set(doc(db, 'transactions', txId), {
        userId: params.user.uid,
        userName: params.user.name || 'Member',
        type: 'savings_deposit',
        savingsPlanId: params.plan.id,
        savingsInstallmentId: instId,
        savingsKind: params.kind,
        amount: cleanAmt,
        exactAmount: cleanAmt,
        method: params.method,
        accountNumber: params.accountNumber.trim(),
        transactionId: params.transactionId.trim(),
        status: 'pending',
        memoId,
        reference:
          params.kind === 'extra_deposit'
            ? `Extra Savings Verification -> "${params.plan.title}"`
            : `Goal "${params.plan.title}" — Week ${params.weekIndex} Verification`,
        idempotencyKey: `tx_ext_inst_${params.plan.id}_${instId}`,
        timestamp: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });

    return { installmentId: instId, txId, memoId };
  } catch (err) {
    return logSavingsFirestoreError(err, 'create', `savings_installments/${instId}`);
  }
}

export async function pauseSavingsPlan(
  db: Firestore,
  plan: SavingsPlan,
  weeksToPause: number
): Promise<void> {
  const cleanWeeks = Math.floor(Number(weeksToPause));
  if (cleanWeeks < 1) throw new Error('Select at least 1 pause week.');
  const remainingAllowance = MAX_PAUSE_WEEKS_PER_PLAN - (Number(plan.pauseWeeksUsed) || 0);
  if (cleanWeeks > remainingAllowance) {
    throw new Error(`Only ${remainingAllowance} pause week(s) remaining on this plan (max 4 total).`);
  }
  const nowIso = new Date().toISOString();
  const nextUsed = (Number(plan.pauseWeeksUsed) || 0) + cleanWeeks;
  const pausedUntil = addDaysIso(nowIso, cleanWeeks * 7);
  const nextEndDate = addDaysIso(plan.currentEndDateIso, cleanWeeks * 7);

  try {
    await updateDoc(doc(db, 'savings_plans', plan.id), {
      status: 'paused',
      pauseWeeksUsed: nextUsed,
      pausedAt: nowIso,
      pausedUntil,
      currentEndDateIso: nextEndDate,
      updatedAt: nowIso
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_plans/${plan.id}`);
  }
}

export async function resumeSavingsPlan(db: Firestore, plan: SavingsPlan): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'savings_plans', plan.id), {
      status: 'active',
      pausedAt: null,
      pausedUntil: null,
      updatedAt: nowIso
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_plans/${plan.id}`);
  }
}

export async function strengthenSavingsWithdrawalMode(
  db: Firestore,
  plan: SavingsPlan,
  nextMode: WithdrawalMode
): Promise<void> {
  if (!canStrengthenWithdrawalMode(plan.withdrawalMode, nextMode)) {
    throw new Error('Mid-plan changes can only tighten your withdrawal mode, never loosen it.');
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'savings_plans', plan.id), {
      withdrawalMode: nextMode,
      updatedAt: nowIso
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_plans/${plan.id}`);
  }
}

export async function cancelSavingsPlan(
  db: Firestore,
  plan: SavingsPlan,
  user: UserProfile
): Promise<{ refundedAmount: number }> {
  const nowIso = new Date().toISOString();
  const planRef = doc(db, 'savings_plans', plan.id);
  const userRef = doc(db, 'users', user.uid);
  const instId = `inst_cxl_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const txId = `tx_cxl_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const auditRef = doc(collection(db, 'audit_logs'));
  const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

  let refundedAmount = 0;

  try {
    await runTransaction(db, async (t) => {
      const [planSnap, userSnap] = await Promise.all([t.get(planRef), t.get(userRef)]);
      if (!planSnap.exists() || !userSnap.exists()) throw new Error('Plan or user profile not found.');

      const livePlan = planSnap.data() as SavingsPlan;
      const liveUser = userSnap.data() as UserProfile;

      if (livePlan.status === 'cancelled') {
        throw new Error('Plan is already cancelled.');
      }

      const liveSaved = Number(livePlan.savedAmount) || 0;
      const liveReleased = Number(livePlan.releasedAmount) || 0;
      refundedAmount = Math.max(0, roundMoney(liveSaved - liveReleased));

      const nextFlexible = roundMoney((Number(liveUser.totalDeposit) || 0) + refundedAmount);

      const userUpdates: Record<string, any> = {
        totalDeposit: nextFlexible,
        updatedAt: serverTimestamp()
      };

      t.update(userRef, userUpdates);
      t.update(planRef, {
        status: 'cancelled',
        fundsMovedToFlexible: true,
        fundsMovedAtIso: refundedAmount > 0 ? nowIso : null,
        releasedAmount: liveSaved,
        cancelledAtIso: nowIso,
        rewardStatus: 'revoked',
        rewardSuspendedReason: 'Plan cancelled — loyalty rewards revoked.',
        updatedAt: nowIso
      });

      if (refundedAmount > 0) {
        t.set(doc(db, 'savings_installments', instId), {
          id: instId,
          planId: livePlan.id,
          userId: user.uid,
          userName: liveUser.name || 'Member',
          planTitle: livePlan.title,
          weekIndex: 0,
          kind: 'refund_release',
          amount: refundedAmount,
          method: 'Account Balance',
          memoId,
          linkedTxId: txId,
          idempotencyKey: `cxl_release_${livePlan.id}`,
          status: 'confirmed',
          createdAt: nowIso,
          updatedAt: nowIso
        });

        t.set(doc(db, 'transactions', txId), {
          userId: user.uid,
          userName: liveUser.name || 'Member',
          type: 'savings_cancel_refund',
          savingsPlanId: livePlan.id,
          savingsInstallmentId: instId,
          savingsKind: 'refund_release',
          amount: refundedAmount,
          exactAmount: refundedAmount,
          method: 'Account Balance',
          status: 'confirmed',
          memoId,
          reference: `Plan Cancelled -> Moved to Flexible Balance (${livePlan.title})`,
          idempotencyKey: `tx_cxl_release_${livePlan.id}`,
          timestamp: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }

      t.set(auditRef, {
        timestamp: serverTimestamp(),
        actorEmail: liveUser.email || 'member@tut.org',
        actorName: liveUser.name || 'Member',
        action: 'SAVINGS_PLAN_CANCELLED',
        details: `Cancelled "${livePlan.title}", returned ৳${refundedAmount} to Flexible Balance. Rewards revoked.`,
        severity: 'warning'
      });
    });

    return { refundedAmount };
  } catch (err) {
    return logSavingsFirestoreError(err, 'update', `savings_plans/${plan.id}`);
  }
}

export async function moveCompletedPlanToFlexible(
  db: Firestore,
  plan: SavingsPlan,
  user: UserProfile,
  autoMoved = false
): Promise<{ movedAmount: number }> {
  const nowIso = new Date().toISOString();
  const planRef = doc(db, 'savings_plans', plan.id);
  const userRef = doc(db, 'users', user.uid);
  const instId = `inst_rel_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const txId = `tx_rel_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const memoId = `TUT-SAV-${Math.floor(100000 + Math.random() * 900000)}`;

  let movedAmount = 0;

  try {
    await runTransaction(db, async (t) => {
      const [planSnap, userSnap] = await Promise.all([t.get(planRef), t.get(userRef)]);
      if (!planSnap.exists() || !userSnap.exists()) throw new Error('Plan or account record not found.');

      const livePlan = planSnap.data() as SavingsPlan;
      const liveUser = userSnap.data() as UserProfile;

      if (livePlan.fundsMovedToFlexible) {
        throw new Error('Plan funds have already been moved to Flexible Balance.');
      }

      const liveSaved = Number(livePlan.savedAmount) || 0;
      const liveReleased = Number(livePlan.releasedAmount) || 0;
      movedAmount = Math.max(0, roundMoney(liveSaved - liveReleased));
      if (movedAmount <= 0) {
        throw new Error('No unreleased goal balance remaining.');
      }

      const isEarlyFlex =
        livePlan.withdrawalMode === 'flexible_goal' && liveSaved < Number(livePlan.targetAmount || 0);

      const planUpdates: Record<string, any> = {
        status: livePlan.status === 'cancelled' ? 'cancelled' : 'completed',
        fundsMovedToFlexible: true,
        fundsMovedAtIso: nowIso,
        releasedAmount: liveSaved,
        updatedAt: nowIso
      };
      if (isEarlyFlex) {
        planUpdates.rewardStatus = 'revoked';
        planUpdates.rewardSuspendedReason = 'Withdrawn early under Flexible Goal — rewards cancelled.';
      }

      t.update(userRef, {
        totalDeposit: roundMoney((Number(liveUser.totalDeposit) || 0) + movedAmount),
        updatedAt: serverTimestamp()
      });
      t.update(planRef, planUpdates);

      t.set(doc(db, 'savings_installments', instId), {
        id: instId,
        planId: livePlan.id,
        userId: user.uid,
        userName: liveUser.name || 'Member',
        planTitle: livePlan.title,
        weekIndex: 0,
        kind: 'withdrawal_release',
        amount: movedAmount,
        method: 'Account Balance',
        memoId,
        linkedTxId: txId,
        idempotencyKey: `goal_rel_${livePlan.id}`,
        status: 'confirmed',
        createdAt: nowIso,
        updatedAt: nowIso
      });

      t.set(doc(db, 'transactions', txId), {
        userId: user.uid,
        userName: liveUser.name || 'Member',
        type: 'savings_goal_release',
        savingsPlanId: livePlan.id,
        savingsInstallmentId: instId,
        savingsKind: 'withdrawal_release',
        amount: movedAmount,
        exactAmount: movedAmount,
        method: 'Account Balance',
        status: 'confirmed',
        memoId,
        reference: autoMoved
          ? `7-Day Auto-Move from "${livePlan.title}" -> Flexible Balance`
          : `Moved from "${livePlan.title}" -> Flexible Balance`,
        idempotencyKey: `tx_goal_rel_${livePlan.id}`,
        timestamp: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });

    return { movedAmount };
  } catch (err) {
    return logSavingsFirestoreError(err, 'update', `savings_plans/${plan.id}`);
  }
}

export async function selectOrActivateSavingsReward(
  db: Firestore,
  params: {
    plan: SavingsPlan;
    user: UserProfile;
    choice: RewardChoiceSelection;
    hasOverdueLoan: boolean;
  }
): Promise<{ appliedStatus: SavingsPlan['rewardStatus']; note: string }> {
  const nowIso = new Date().toISOString();
  const bracket = resolveRewardBracket(params.plan.durationWeeks);
  const planRef = doc(db, 'savings_plans', params.plan.id);
  const userRef = doc(db, 'users', params.user.uid);
  const rewardRef = doc(db, 'savings_rewards', `rew_${params.plan.id}`);

  let appliedStatus: SavingsPlan['rewardStatus'] = 'claimed';
  let note = '';

  try {
    await runTransaction(db, async (t) => {
      const [planSnap, userSnap, rewSnap] = await Promise.all([
        t.get(planRef),
        t.get(userRef),
        t.get(rewardRef)
      ]);
      if (!planSnap.exists() || !userSnap.exists()) throw new Error('Plan or account record not found.');

      const livePlan = planSnap.data() as SavingsPlan;
      const liveUser = userSnap.data() as UserProfile;

      if (livePlan.emergencyUnlockUsed || livePlan.status === 'cancelled') {
        throw new Error('Rewards are no longer eligible on this plan.');
      }

      if (!livePlan.isFirstPlan) {
        const isCompleted = Number(livePlan.savedAmount || 0) >= Number(livePlan.targetAmount || 0);
        const isDurationElapsed = Date.now() >= new Date(livePlan.currentEndDateIso).getTime();
        if (!isCompleted || !isDurationElapsed) {
          throw new Error('Follow-up plan rewards unlock after 100% funded and full duration completed.');
        }
      }

      const { newTier, newExpiresAtIso } = computeExtendedSubscriptionExpiry({
        currentTier: liveUser.subscriptionTier,
        currentStatus: liveUser.subscriptionStatus,
        currentExpiresAt: liveUser.subscriptionExpiresAt,
        rewardTier: bracket.tier,
        rewardDays: bracket.tierDays
      });

      const userUpdates: Record<string, any> = {
        subscriptionTier: newTier,
        subscriptionStatus: 'active',
        subscriptionExpiresAt: newExpiresAtIso,
        borrowingLimit: Math.max(Number(liveUser.borrowingLimit || 0), newTier === 'gold' ? 2500 : 1500),
        updatedAt: serverTimestamp()
      };

      let limitStatus: 'none' | 'active' | 'deferred_overdue' = 'none';
      let discountStatus: 'none' | 'available' = 'none';

      if (params.choice === 'limit_increase' || params.choice === 'both') {
        if (params.hasOverdueLoan) {
          appliedStatus = 'deferred_overdue';
          limitStatus = 'deferred_overdue';
          userUpdates.savingsLimitBonusAmount = bracket.limitIncreaseAmount;
          userUpdates.savingsLimitBonusStatus = 'deferred_overdue';
          note = `৳${bracket.limitIncreaseAmount} limit boost is reserved and unlocks once your overdue loan is cleared.`;
        } else {
          appliedStatus = 'claimed';
          limitStatus = 'active';
          userUpdates.savingsLimitBonusAmount = bracket.limitIncreaseAmount;
          userUpdates.savingsLimitBonusExpiresAt = addDaysIso(nowIso, bracket.limitIncreaseDays || 30);
          userUpdates.savingsLimitBonusStatus = 'active';
          note = `৳${bracket.limitIncreaseAmount} borrow limit boost active for 30 days.`;
        }
      }

      if (params.choice === 'subscription_discount' || params.choice === 'both') {
        discountStatus = 'available';
        userUpdates.savingsDiscountPercent = bracket.discountPercent;
        userUpdates.savingsDiscountExpiresAt = addDaysIso(nowIso, bracket.discountExpiryDays || 60);
        userUpdates.savingsDiscountStatus = 'available';
        if (params.choice === 'subscription_discount') {
          appliedStatus = 'claimed';
          note = `${bracket.discountPercent}% subscription discount voucher unlocked (valid 60 days).`;
        } else {
          note += ` + ${bracket.discountPercent}% subscription discount unlocked!`;
        }
      }

      t.update(userRef, userUpdates);
      t.update(planRef, {
        rewardStatus: appliedStatus,
        rewardChoiceSelected: params.choice,
        rewardActivatedAtIso: livePlan.rewardActivatedAtIso || nowIso,
        updatedAt: nowIso
      });

      const rewPayload = {
        id: `rew_${livePlan.id}`,
        userId: params.user.uid,
        userName: liveUser.name || 'Member',
        planId: livePlan.id,
        planTitle: livePlan.title,
        isFirstPlan: livePlan.isFirstPlan,
        bracketWeeks: bracket.bracketWeeks,
        rewardTier: bracket.tier,
        rewardTierDays: bracket.tierDays,
        selectedOption: params.choice,
        limitIncreaseAmount: bracket.limitIncreaseAmount,
        limitIncreaseStatus: limitStatus,
        limitActivatedAtIso: limitStatus === 'active' ? nowIso : null,
        limitExpiresAtIso: limitStatus === 'active' ? addDaysIso(nowIso, bracket.limitIncreaseDays || 30) : null,
        discountPercent: bracket.discountPercent,
        discountStatus,
        discountExpiresAtIso: discountStatus === 'available' ? addDaysIso(nowIso, bracket.discountExpiryDays || 60) : null,
        profileBadge: bracket.profileBadge || null,
        completionCertificate: bracket.completionCertificate,
        status: appliedStatus,
        grantedAtIso: rewSnap.exists() ? (rewSnap.data()?.grantedAtIso || nowIso) : nowIso,
        updatedAt: nowIso
      };
      if (rewSnap.exists()) t.update(rewardRef, rewPayload);
      else t.set(rewardRef, rewPayload);
    });

    return { appliedStatus, note };
  } catch (err) {
    return logSavingsFirestoreError(err, 'update', `savings_plans/${params.plan.id}`);
  }
}

export async function submitEmergencyUnlockRequest(
  db: Firestore,
  params: {
    plan: SavingsPlan;
    user: UserProfile;
    hasOverdueLoan: boolean;
    reasonCode: EmergencyReasonCode;
    reasonLabel: string;
    requestedAmount: number;
    note?: string;
    proofUrl?: string;
  }
): Promise<SavingsEmergencyRequest> {
  if (params.hasOverdueLoan) {
    throw new Error('Emergency unlock is disabled while you have an overdue loan repayment.');
  }
  if (params.plan.emergencyUnlockUsed) {
    throw new Error('Emergency unlock can be used once per savings plan.');
  }
  const available = roundMoney((Number(params.plan.savedAmount) || 0) - (Number(params.plan.releasedAmount) || 0));
  const cleanAmt = roundMoney(params.requestedAmount);
  if (cleanAmt <= 0 || cleanAmt > available) {
    throw new Error(`Requested amount must be between ৳1 and ৳${available.toLocaleString()}.`);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const reqId = `emg_${Date.now().toString(36)}_${makeShortCode(4).toLowerCase()}`;
  const requestNumber = `EMG-${makeShortCode(4)}`;
  const slaDeadlineIso = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();

  const payload: SavingsEmergencyRequest = {
    id: reqId,
    requestNumber,
    planId: params.plan.id,
    planTitle: params.plan.title,
    userId: params.user.uid,
    userName: params.user.name || 'Member',
    userEmail: params.user.email || '',
    memberId: params.user.memberId || '',
    reasonCode: params.reasonCode,
    reasonLabel: params.reasonLabel,
    requestedAmount: cleanAmt,
    planSavedAtRequest: available,
    ...(params.note?.trim() ? { note: params.note.trim().slice(0, 500) } : {}),
    ...(params.proofUrl?.trim() ? { proofUrl: params.proofUrl.trim().slice(0, 500) } : {}),
    status: 'verification',
    waiveWait24h: false,
    slaDeadlineIso,
    attemptsUsed: 0,
    maxAttempts: EMERGENCY_MAX_WRONG_ATTEMPTS,
    used: false,
    idempotencyKey: `emg_req_${params.plan.id}_${reqId}`,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  try {
    await runTransaction(db, async (t) => {
      const planSnap = await t.get(doc(db, 'savings_plans', params.plan.id));
      if (!planSnap.exists()) throw new Error('Plan not found.');
      const livePlan = planSnap.data() as SavingsPlan;
      if (livePlan.emergencyUnlockUsed) {
        throw new Error('Emergency unlock was already redeemed on this plan.');
      }
      t.set(doc(db, 'savings_emergency_requests', reqId), payload);
      t.set(doc(collection(db, 'audit_logs')), {
        timestamp: serverTimestamp(),
        actorEmail: params.user.email || 'member@tut.org',
        actorName: params.user.name || 'Member',
        action: 'SAVINGS_EMERGENCY_REQUESTED',
        details: `Submitted Emergency Unlock ${requestNumber} for ৳${cleanAmt} from "${params.plan.title}" (${params.reasonLabel}).`,
        severity: 'warning'
      });
    });
    return payload;
  } catch (err) {
    return logSavingsFirestoreError(err, 'create', `savings_emergency_requests/${reqId}`);
  }
}

export async function cancelEmergencyUnlockRequest(
  db: Firestore,
  request: SavingsEmergencyRequest
): Promise<void> {
  if (request.used || request.status === 'completed') {
    throw new Error('Completed emergency unlock cannot be cancelled.');
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'savings_emergency_requests', request.id), {
      status: 'cancelled',
      updatedAt: nowIso
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_emergency_requests/${request.id}`);
  }
}

export async function adminRejectEmergencyRequest(
  db: Firestore,
  request: SavingsEmergencyRequest,
  adminEmail: string,
  adminNotes: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await runTransaction(db, async (t) => {
      t.update(doc(db, 'savings_emergency_requests', request.id), {
        status: 'rejected',
        adminNotes: adminNotes.trim() || 'Declined by Administrator.',
        decidedBy: adminEmail,
        decidedAt: nowIso,
        updatedAt: nowIso
      });
      t.set(doc(collection(db, 'audit_logs')), {
        timestamp: serverTimestamp(),
        actorEmail: adminEmail,
        actorName: 'Administrator',
        action: 'SAVINGS_EMERGENCY_REJECTED',
        details: `Rejected Emergency Unlock ${request.requestNumber} (${request.planTitle}, ৳${request.requestedAmount}). Note: ${adminNotes}`,
        severity: 'warning'
      });
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_emergency_requests/${request.id}`);
  }
}

export async function adminWaiveEmergencyWait(
  db: Firestore,
  request: SavingsEmergencyRequest,
  adminEmail: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await runTransaction(db, async (t) => {
      t.update(doc(db, 'savings_emergency_requests', request.id), {
        waiveWait24h: true,
        updatedAt: nowIso
      });
      t.set(doc(collection(db, 'audit_logs')), {
        timestamp: serverTimestamp(),
        actorEmail: adminEmail,
        actorName: 'Administrator',
        action: 'SAVINGS_EMERGENCY_WAIT_WAIVED',
        details: `Waived 24h verification wait on ${request.requestNumber} for ${request.userName}.`,
        severity: 'info'
      });
    });
  } catch (err) {
    logSavingsFirestoreError(err, 'update', `savings_emergency_requests/${request.id}`);
  }
}

async function getBearerToken(): Promise<string> {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication session required.');
  return await user.getIdToken();
}

export async function adminApproveEmergencyViaApi(params: {
  requestId: string;
  waiveWait24h?: boolean;
  adminNotes?: string;
}): Promise<{
  success: boolean;
  requestId: string;
  requestNumber: string;
  userId: string;
  userEmail: string;
  userName: string;
  planId: string;
  planTitle: string;
  requestedAmount: number;
  otp: string;
  codeExpiresAtMs: number;
}> {
  const token = await getBearerToken();
  const resp = await fetch('/api/savings/emergency-approve', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(params)
  });
  const data = await resp.json();
  if (!resp.ok || !data?.success) {
    throw new Error(data?.error || 'Failed to approve emergency unlock.');
  }
  return data;
}

export async function revealEmergencyOtpViaApi(requestId: string): Promise<{
  otp: string;
  codeExpiresAtMs: number;
  attemptsUsed: number;
  attemptsRemaining: number;
}> {
  const token = await getBearerToken();
  const resp = await fetch('/api/savings/emergency-reveal', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requestId })
  });
  const data = await resp.json();
  if (!resp.ok || !data?.success) {
    throw new Error(data?.error || 'Unlock code unavailable.');
  }
  return data;
}

export async function verifyEmergencyOtpViaApi(
  requestId: string,
  code: string
): Promise<{
  success: boolean;
  releasedAmount: number;
  newFlexibleBalance: number;
  planId: string;
  planTitle: string;
  requestNumber: string;
}> {
  const token = await getBearerToken();
  const resp = await fetch('/api/savings/emergency-verify', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requestId, code })
  });
  const data = await resp.json();
  if (!resp.ok || !data?.success) {
    throw new Error(data?.error || 'Invalid or expired unlock code.');
  }
  return data;
}

export async function adminApproveSavingsReward(
  db: Firestore,
  params: {
    claim: SavingsRewardGrant;
    adminEmail: string;
    adminName: string;
    hasOverdueLoan: boolean;
    selectedChoice?: 'limit_increase' | 'subscription_discount';
  }
): Promise<{
  rewardLabel: string;
  newTier: 'silver' | 'gold';
  newExpiresAtIso: string;
  planTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  memberId: string;
}> {
  const { claim, adminEmail, adminName, hasOverdueLoan, selectedChoice } = params;
  const now = new Date();
  const nowIso = now.toISOString();

  const rewardRef = doc(db, 'savings_rewards', claim.id);
  const planRef = doc(db, 'savings_plans', claim.planId);
  const userRef = doc(db, 'users', claim.userId);
  const auditRef = doc(collection(db, 'audit_logs'));

  let resultPayload: {
    rewardLabel: string;
    newTier: 'silver' | 'gold';
    newExpiresAtIso: string;
    planTitle: string;
    userId: string;
    userName: string;
    userEmail: string;
    memberId: string;
  } | null = null;

  try {
    await runTransaction(db, async (t) => {
      const [rewardSnap, planSnap, userSnap] = await Promise.all([
        t.get(rewardRef),
        t.get(planRef),
        t.get(userRef)
      ]);

      if (!rewardSnap.exists() || !planSnap.exists() || !userSnap.exists()) {
        throw new Error('Reward claim, plan, or member record not found.');
      }

      const liveReward = rewardSnap.data() as SavingsRewardGrant;
      const livePlan = planSnap.data() as SavingsPlan;
      const liveUser = userSnap.data() as UserProfile;

      if (liveReward.status !== 'pending_verification') {
        throw new Error(`Reward claim has already been processed (${liveReward.status}).`);
      }
      if (livePlan.status === 'pending_first_deposit') {
        throw new Error('Verify the Week 1 external payment before approving this reward.');
      }
      if (livePlan.status === 'cancelled' || livePlan.emergencyUnlockUsed) {
        throw new Error('This savings plan was cancelled or had an emergency unlock; reward cannot be approved.');
      }

      const bracket = resolveRewardBracket(livePlan.durationWeeks);
      const { newTier, newExpiresAtIso } = computeExtendedSubscriptionExpiry({
        currentTier: liveUser.subscriptionTier,
        currentStatus: liveUser.subscriptionStatus,
        currentExpiresAt: liveUser.subscriptionExpiresAt,
        rewardTier: bracket.tier,
        rewardDays: bracket.tierDays,
        now
      });

      const resolvedChoice: RewardChoiceSelection =
        bracket.optionType === 'both'
          ? 'both'
          : bracket.optionType === 'or_choice'
          ? selectedChoice === 'limit_increase' || selectedChoice === 'subscription_discount'
            ? selectedChoice
            : hasOverdueLoan
            ? 'subscription_discount'
            : 'subscription_discount'
          : bracket.discountPercent > 0
          ? 'subscription_discount'
          : 'none';

      const tierBaseLimit = newTier === 'gold' ? 2500 : 1500;
      const userUpdates: Record<string, any> = {
        subscriptionTier: newTier,
        subscriptionStatus: 'active',
        subscriptionExpiresAt: newExpiresAtIso,
        borrowingLimit: Math.max(Number(liveUser.borrowingLimit || 0), tierBaseLimit),
        hasUsedFirstSavingsPlanBenefit: true,
        updatedAt: serverTimestamp()
      };

      if (bracket.profileBadge) {
        userUpdates.savingsProfileBadge = bracket.profileBadge;
      }

      const applyDiscount =
        bracket.discountPercent > 0 &&
        (bracket.optionType !== 'or_choice' || resolvedChoice === 'subscription_discount');

      const applyLimit =
        bracket.limitIncreaseAmount > 0 &&
        (bracket.optionType === 'both' || resolvedChoice === 'limit_increase');

      let discountStatus: 'none' | 'available' = 'none';
      let discountExpiresAtIso: string | null = null;
      if (applyDiscount) {
        discountStatus = 'available';
        discountExpiresAtIso = addDaysIso(nowIso, bracket.discountExpiryDays || 60);
        userUpdates.savingsDiscountPercent = bracket.discountPercent;
        userUpdates.savingsDiscountExpiresAt = discountExpiresAtIso;
        userUpdates.savingsDiscountStatus = 'available';
      }

      let limitIncreaseStatus: 'none' | 'active' | 'deferred_overdue' = 'none';
      let limitActivatedAtIso: string | null = null;
      let limitExpiresAtIso: string | null = null;
      if (applyLimit) {
        if (hasOverdueLoan) {
          limitIncreaseStatus = 'deferred_overdue';
          userUpdates.savingsLimitBonusAmount = bracket.limitIncreaseAmount;
          userUpdates.savingsLimitBonusStatus = 'deferred_overdue';
        } else {
          limitIncreaseStatus = 'active';
          limitActivatedAtIso = nowIso;
          limitExpiresAtIso = addDaysIso(nowIso, bracket.limitIncreaseDays || 30);
          userUpdates.savingsLimitBonusAmount = bracket.limitIncreaseAmount;
          userUpdates.savingsLimitBonusExpiresAt = limitExpiresAtIso;
          userUpdates.savingsLimitBonusStatus = 'active';
        }
      }

      t.update(userRef, userUpdates);
      t.update(planRef, {
        rewardStatus: 'approved',
        rewardActivatedAtIso: nowIso,
        rewardChoiceSelected: resolvedChoice,
        rewardSuspendedReason: null,
        rewardDecidedBy: adminEmail,
        rewardDecidedByName: adminName,
        rewardDecidedAt: nowIso,
        updatedAt: nowIso
      });
      t.update(rewardRef, {
        status: 'approved',
        paymentVerified: true,
        selectedOption: resolvedChoice,
        limitIncreaseStatus,
        limitActivatedAtIso,
        limitExpiresAtIso,
        discountStatus,
        discountExpiresAtIso,
        subscriptionGrantedUntilIso: newExpiresAtIso,
        decidedBy: adminEmail,
        decidedByName: adminName,
        decidedAt: nowIso,
        grantedAtIso: nowIso,
        updatedAt: nowIso
      });

      const rewardLabel = formatRewardClaimLabel({
        rewardTier: bracket.tier,
        rewardTierDays: bracket.tierDays,
        discountPercent: applyDiscount ? bracket.discountPercent : 0,
        limitIncreaseAmount: applyLimit ? bracket.limitIncreaseAmount : 0,
        profileBadge: bracket.profileBadge || null
      });

      t.set(auditRef, {
        timestamp: serverTimestamp(),
        actorEmail: adminEmail,
        actorName: adminName || 'Administrator',
        action: 'SAVINGS_REWARD_APPROVED',
        details: `Approved reward "${rewardLabel}" for ${liveUser.name || 'Member'} on plan "${livePlan.title}" (${claim.id}). Tier valid until ${newExpiresAtIso}.`,
        severity: 'info'
      });

      resultPayload = {
        rewardLabel,
        newTier,
        newExpiresAtIso,
        planTitle: livePlan.title,
        userId: livePlan.userId,
        userName: liveUser.name || claim.userName || 'Member',
        userEmail: liveUser.email || '',
        memberId: liveUser.memberId || ''
      };
    });

    if (!resultPayload) {
      throw new Error('Reward approval did not complete.');
    }
    return resultPayload;
  } catch (err) {
    return logSavingsFirestoreError(err, 'update', `savings_rewards/${claim.id}`);
  }
}

export async function adminDenySavingsReward(
  db: Firestore,
  params: {
    claim: SavingsRewardGrant;
    adminEmail: string;
    adminName: string;
    reason: string;
  }
): Promise<{
  rewardLabel: string;
  planTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  memberId: string;
  cleanReason: string;
}> {
  const cleanReason = params.reason.trim().slice(0, 240);
  if (!cleanReason) {
    throw new Error('A denial reason is required.');
  }

  const nowIso = new Date().toISOString();
  const rewardRef = doc(db, 'savings_rewards', params.claim.id);
  const planRef = doc(db, 'savings_plans', params.claim.planId);
  const userRef = doc(db, 'users', params.claim.userId);
  const auditRef = doc(collection(db, 'audit_logs'));

  let resultPayload: {
    rewardLabel: string;
    planTitle: string;
    userId: string;
    userName: string;
    userEmail: string;
    memberId: string;
    cleanReason: string;
  } | null = null;

  try {
    await runTransaction(db, async (t) => {
      const [rewardSnap, planSnap, userSnap] = await Promise.all([
        t.get(rewardRef),
        t.get(planRef),
        t.get(userRef)
      ]);

      if (!rewardSnap.exists() || !planSnap.exists()) {
        throw new Error('Reward claim or savings plan not found.');
      }

      const liveReward = rewardSnap.data() as SavingsRewardGrant;
      const livePlan = planSnap.data() as SavingsPlan;
      const liveUser = userSnap.exists() ? (userSnap.data() as UserProfile) : null;

      if (liveReward.status !== 'pending_verification') {
        throw new Error(`Reward claim has already been processed (${liveReward.status}).`);
      }

      // Denying the reward NEVER cancels the savings plan or refunds deposits.
      t.update(planRef, {
        rewardStatus: 'denied',
        rewardSuspendedReason: cleanReason,
        rewardDecidedBy: params.adminEmail,
        rewardDecidedByName: params.adminName,
        rewardDecidedAt: nowIso,
        updatedAt: nowIso
      });

      t.update(rewardRef, {
        status: 'denied',
        denialReason: cleanReason,
        limitIncreaseStatus: 'none',
        discountStatus: 'none',
        decidedBy: params.adminEmail,
        decidedByName: params.adminName,
        decidedAt: nowIso,
        updatedAt: nowIso
      });

      const rewardLabel = formatRewardClaimLabel({
        rewardTier: liveReward.rewardTier,
        rewardTierDays: liveReward.rewardTierDays,
        discountPercent: liveReward.discountPercent,
        limitIncreaseAmount: liveReward.limitIncreaseAmount,
        choiceType: livePlan.rewardChoiceType,
        profileBadge: liveReward.profileBadge || null
      });

      t.set(auditRef, {
        timestamp: serverTimestamp(),
        actorEmail: params.adminEmail,
        actorName: params.adminName || 'Administrator',
        action: 'SAVINGS_REWARD_DENIED',
        details: `Denied reward "${rewardLabel}" for ${livePlan.userName || params.claim.userName || 'Member'} on plan "${livePlan.title}". Reason: ${cleanReason}. Savings plan remains active.`,
        severity: 'warning'
      });

      resultPayload = {
        rewardLabel,
        planTitle: livePlan.title,
        userId: livePlan.userId,
        userName: liveUser?.name || livePlan.userName || params.claim.userName || 'Member',
        userEmail: liveUser?.email || livePlan.userEmail || '',
        memberId: liveUser?.memberId || livePlan.memberId || '',
        cleanReason
      };
    });

    if (!resultPayload) {
      throw new Error('Reward denial did not complete.');
    }
    return resultPayload;
  } catch (err) {
    return logSavingsFirestoreError(err, 'update', `savings_rewards/${params.claim.id}`);
  }
}
