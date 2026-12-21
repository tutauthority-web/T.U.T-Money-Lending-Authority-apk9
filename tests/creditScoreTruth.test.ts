import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateComprehensiveCreditScore,
  CREDIT_SCORE_BANDS,
  getCreditScoreBand,
  NO_DATA_LABEL_BN
} from '../src/utils/creditScoreEngine';

// 1. Fixed bands and boundary consistency
const boundaryChecks: Array<[number, string, string]> = [
  [0, 'Low', '#F43F5E'],
  [39, 'Low', '#F43F5E'],
  [40, 'Average', '#F59E0B'],
  [54, 'Average', '#F59E0B'],
  [55, 'Good', '#38BDF8'],
  [69, 'Good', '#38BDF8'],
  [70, 'Very Good', '#34D399'],
  [84, 'Very Good', '#34D399'],
  [85, 'Excellent', '#D4AF37'],
  [100, 'Excellent', '#D4AF37']
];

for (const [score, expectedLabel, expectedHex] of boundaryChecks) {
  const b = getCreditScoreBand(score);
  assert.equal(b.label, expectedLabel, `Score ${score} must map to ${expectedLabel}`);
  assert.equal(b.hex, expectedHex, `Score ${score} must use color ${expectedHex}`);
}

assert.equal(getCreditScoreBand(76).label, 'Very Good', 'Score 76 must always be Very Good, never Low');
assert.equal(CREDIT_SCORE_BANDS.length, 5, 'Exactly 5 fixed bands must exist');

// 2. Zero deposit => 0% coverage (never 50%)
const zeroDepositMember = {
  uid: 'u-zero',
  name: 'Zero Saver',
  status: 'approved',
  subscriptionStatus: 'active',
  subscriptionTier: 'bronze',
  totalDeposit: 0,
  remainingDebt: 0,
  totalLoan: 0,
  totalRepaid: 0
};
const zeroRep = calculateComprehensiveCreditScore(zeroDepositMember, [], 0, []);
assert.equal(zeroRep.totalDeposit, 0);
assert.equal(zeroRep.collateralRatio, 0, '৳0 deposit MUST yield 0% coverage');
assert.equal(zeroRep.totalBorrowLimit, 500, 'Bronze default limit must be ৳500');
assert.equal(zeroRep.effectiveLimitCeiling, 500, 'No fake extra-limit multiplier allowed');
assert.equal(zeroRep.borrowMultiplier, 1, 'Multiplier must always be 1');

const savingsFactorZero = zeroRep.factors.find((f) => f.id === 'savings')!;
assert.equal(savingsFactorZero.hasData, false);
assert.ok(savingsFactorZero.summary.includes(NO_DATA_LABEL_BN));

const repaymentFactorZero = zeroRep.factors.find((f) => f.id === 'repayment')!;
assert.equal(repaymentFactorZero.hasData, false);
assert.equal(repaymentFactorZero.summary, NO_DATA_LABEL_BN);

// 3. Same member produces identical score, band, and color everywhere
const activeMember = {
  uid: 'u-same',
  name: 'Student Member',
  status: 'approved',
  subscriptionStatus: 'active',
  subscriptionTier: 'silver',
  continuousSubscriptionMonths: 3,
  totalDeposit: 1200,
  remainingDebt: 300,
  totalLoan: 800,
  totalRepaid: 500,
  nid: '1999123456789',
  nomineeName: 'Parent Name',
  emergencyContact: '01712345678',
  phone: '01812345678'
};
const mockPlans: any[] = [
  { id: 'p1', userId: 'u-same', status: 'active', savedAmount: 800, releasedAmount: 0, fundsMovedToFlexible: false }
];

const homeCall = calculateComprehensiveCreditScore(activeMember, [], 0, mockPlans);
const vaultCall = calculateComprehensiveCreditScore(activeMember, [], 0, mockPlans);
const detailCall = calculateComprehensiveCreditScore(activeMember, [], 0, mockPlans);
const adminCall = calculateComprehensiveCreditScore(activeMember, [], 0, mockPlans);

for (const other of [vaultCall, detailCall, adminCall]) {
  assert.equal(other.score, homeCall.score);
  assert.equal(other.label, homeCall.label);
  assert.equal(other.badgeStyle, homeCall.badgeStyle);
  assert.equal(other.colorHex, homeCall.colorHex);
}

// Flexible (1200) + Amanah (800) = 2000 totalDeposit
assert.equal(homeCall.flexibleBalance, 1200);
assert.equal(homeCall.amanahBalance, 800);
assert.equal(homeCall.totalDeposit, 2000);
assert.equal(homeCall.totalBorrowLimit, 1500, 'Silver default limit must be ৳1,500');
assert.equal(homeCall.effectiveLimitCeiling, 1500, 'No fake extra-limit ceiling allowed');
assert.equal(homeCall.collateralRatio, 100, '৳2,000 savings covers ৳300 debt 100%');

// 4. Improvement actions are concrete, max 4, and non-negative engine deltas
assert.ok(homeCall.improvementActions.length >= 1 && homeCall.improvementActions.length <= 4);
for (const act of homeCall.improvementActions) {
  assert.ok(act.pointsGain >= 0, 'pointsGain must never be negative');
  assert.ok(act.titleBn.length > 0);
}

// 5. Verify forbidden false claims do NOT exist in creditScoreEngine.ts or CreditScoreModal.tsx
const checkedFiles = [
  path.resolve('src/utils/creditScoreEngine.ts'),
  path.resolve('src/components/CreditScoreModal.tsx')
];
const forbiddenPatterns = [
  /\bREG-\d+/i,
  /Section\s+\d+\.\d+/i,
  /100,000/,
  /575/,
  /Extra Loan Limit/i,
  /Authorized Credit Line/i,
  /Authorized Ceiling/i,
  /Accreditation/i,
  /Fast-Track/i,
  /liquidity rationing/i,
  /immunity/i,
  /256-BIT SSL/i,
  /TUT-AUDIT-/i
];
for (const file of checkedFiles) {
  const content = fs.readFileSync(file, 'utf8');
  for (const pat of forbiddenPatterns) {
    assert.equal(pat.test(content), false, `Forbidden pattern ${pat} found in ${file}`);
  }
}

console.log('ALL CREDIT SCORE TRUTH TESTS PASSED', {
  zeroDepositCoverage: zeroRep.collateralRatio,
  zeroDepositScore: zeroRep.score,
  zeroDepositBand: zeroRep.label,
  activeMemberScore: homeCall.score,
  activeMemberBand: homeCall.label,
  activeMemberColor: homeCall.colorHex,
  activeMemberTotalSavings: homeCall.totalDeposit
});
