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

// 4. Forbidden legacy claims & excluded settings must not exist in ProfileSettingsView or AppSettingsPage
const profileViewSrc = fs.readFileSync(
  path.join(process.cwd(), 'src/components/ProfileSettingsView.tsx'),
  'utf8'
);
const appSettingsSrc = fs.readFileSync(
  path.join(process.cwd(), 'src/components/AppSettingsPage.tsx'),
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
  assert.ok(
    !appSettingsSrc.includes(snippet),
    `Forbidden text found in AppSettingsPage.tsx: "${snippet}"`
  );
}

// 5. AppSettingsPage contains strictly app settings rows & admin-only Update Management (no Profile items, no Log Out)
assert.ok(
  appSettingsSrc.includes('{isAdmin && (') && appSettingsSrc.includes("t('settings.updateManagement')"),
  'Update Management row must be gated behind isAdmin in AppSettingsPage.tsx'
);
for (const disallowedInSettings of [
  'LogOut',
  'onSignOut',
  'profile.personalInfo',
  'profile.govId',
  'profile.membershipLimits',
  'profile.linkedWallets',
]) {
  assert.ok(
    !appSettingsSrc.includes(disallowedInSettings),
    `Profile/LogOut item "${disallowedInSettings}" must not appear in AppSettingsPage.tsx`
  );
}

// 6. ProfileSettingsView is simplified (no two-tab bar, no duplicate App Settings) and has Log Out confirmation dialog
assert.ok(
  !profileViewSrc.includes('SUBTAB_SESSION_KEY') && !profileViewSrc.includes("t('profile.tabAppSettings')"),
  'ProfileSettingsView.tsx must not contain the old two-tab segmented bar or duplicate App Settings'
);
assert.ok(
  profileViewSrc.includes('showLogoutConfirm') && profileViewSrc.includes("t('profile.logoutConfirmTitle')"),
  'ProfileSettingsView.tsx must include a confirmation dialog before logging out'
);

// 7. App.tsx header has Settings gear button and NO LogOut button inside <header>, and no hardcoded fake admin NID
const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
assert.ok(
  !appSrc.includes('nid: "1234567890"'),
  'src/App.tsx must not contain hardcoded fake admin NID "1234567890"'
);
const headerMatch = appSrc.match(/<header[\s\S]*?<\/header>/);
assert.ok(headerMatch, 'App.tsx must contain a <header> block');
assert.ok(
  !headerMatch[0].includes('LogOut') && !headerMatch[0].includes('signOutUnified'),
  'App.tsx <header> must not contain a LogOut button or signOutUnified call'
);
assert.ok(
  headerMatch[0].includes('<Settings ') && headerMatch[0].includes('setShowAppSettings'),
  'App.tsx <header> must contain the Settings gear button wired to setShowAppSettings'
);

console.log('✅ All settings & preferences tests passed!');
