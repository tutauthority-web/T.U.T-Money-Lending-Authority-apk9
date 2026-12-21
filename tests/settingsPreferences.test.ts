import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EN_DICT, BN_DICT, formatTakaEn } from '../src/i18n/translations';
import { calculateProfileCompleteness } from '../src/utils/profileCompleteness';

// 1. Dictionary parity & non-empty checks
const enKeys = Object.keys(EN_DICT).sort();
const bnKeys = Object.keys(BN_DICT).sort();
assert.deepEqual(bnKeys, enKeys, 'BN_DICT keys must match EN_DICT keys exactly');

for (const key of enKeys) {
  const enVal = EN_DICT[key as keyof typeof EN_DICT];
  const bnVal = BN_DICT[key as keyof typeof BN_DICT];
  assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Empty EN_DICT value for ${key}`);
  assert.ok(typeof bnVal === 'string' && bnVal.trim().length > 0, `Empty BN_DICT value for ${key}`);
}

// 2. Taka formatting keeps English digits
assert.equal(formatTakaEn(500), '৳500');
assert.equal(formatTakaEn(1500), '৳1,500');
assert.equal(formatTakaEn(0), '৳0');

// 3. Profile completeness calculation is deterministic
assert.equal(calculateProfileCompleteness(null), 0);
assert.equal(
  calculateProfileCompleteness({
    name: 'Test',
    nid: '',
    address: 'Dhaka',
    occupation: 'Engineer',
    phone: '01700000000',
    email: 'a@b.com',
    photoUrl: '',
    fatherName: '',
    motherName: '',
    dob: '',
    bloodGroup: '',
    emergencyContact: '',
    nomineeName: '',
    nomineeRelation: '',
    permanentAddress: '',
    referenceContact: '',
  }),
  31
);

// 4. Forbidden legacy claims & excluded settings must not exist in ProfileSettingsView
const profileViewSrc = fs.readFileSync(
  path.join(process.cwd(), 'src/components/ProfileSettingsView.tsx'),
  'utf8'
);

const forbiddenSnippets = [
  'Interest Concession',
  '103.14.24.72',
  'VERIFIED KYC L3',
  'Account Tag Sync',
  'plan: ',
  '1234567890',
  'Light Theme',
  'App Lock',
  'Hide Balance',
];

for (const snippet of forbiddenSnippets) {
  assert.ok(
    !profileViewSrc.includes(snippet),
    `Forbidden text found in ProfileSettingsView.tsx: "${snippet}"`
  );
}

// 5. Ensure admin-only Update Management is strictly gated behind isAdmin
assert.ok(
  profileViewSrc.includes('{isAdmin && (') && profileViewSrc.includes("t('settings.updateManagement')"),
  'Update Management row must be gated behind isAdmin'
);

// 6. Ensure session-only memory for Profile / App Settings tab
assert.ok(
  profileViewSrc.includes("sessionStorage.setItem(SUBTAB_SESSION_KEY"),
  'Active subtab must be persisted in sessionStorage only'
);
assert.ok(
  !profileViewSrc.includes('localStorage.setItem(SUBTAB_SESSION_KEY'),
  'Active subtab must NOT be persisted in localStorage'
);

// 7. Ensure App.tsx no longer sets hardcoded fake admin NID
const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
assert.ok(
  !appSrc.includes('nid: "1234567890"'),
  'src/App.tsx must not contain hardcoded fake admin NID "1234567890"'
);

console.log('✅ All settings & preferences tests passed!');
