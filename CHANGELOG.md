# Changelog

All notable releases for **T.U.T. Private Lending Authority** are recorded in this file.

## [1.9.7] (Build 23) — 2026-12-23 · PATCH
- Fixed build-time `check:esm` failure when run without runtime secrets (especially under `NODE_ENV=production` / `VERCEL=1`): `check:esm` now sets `TUT_BUILD_ESM_CHECK=1` inside `node -e` before importing `./api/index.js`, eliminating the build-time `[FATAL STARTUP ERROR]` / `stderr` failure while keeping strict zero-`require(esm)` verification.
- Real runtime startup (`dist/server.mjs`, `server.ts`, and live Vercel serverless invocations without `TUT_BUILD_ESM_CHECK=1`) continues to fail loudly if `TUT_TOKEN_ENCRYPTION_KEY` is missing or shorter than 32 characters.

## [1.9.6] (Build 22) — 2026-12-23 · PATCH
- Added single aggregate stats document (`system_stats/dashboard`) and `/src/utils/quotaCacheAndStats.ts` with atomic `increment()` updates on member approval and transaction confirmation, plus a manual-only Admin **Rebuild Stats** button.
- Replaced Admin eager 8-collection `onSnapshot` listeners with lazy cursor-paginated `getDocs(limit(25))` tabs (`members`, `transactions`, `audit`, `email`, `savings`) plus **Refresh** / **Load More (25)** controls, keeping only 2 bounded live pending queues (`limit(25)`).
- Eliminated duplicate/unbounded listeners across `AdminPortalV4`, `AdminAdsView` (tab-scoped `sponsorship_applications` & `sponsorship_ledger`, cached `sponsorship_config/default`), `AdminPaymentGatewayView` (`merchant_apps` `limit(25)`), `ReserveManagement` (`subscription_funds` one-time `limit(25)`), `MemberDealsView` (`sponsorship_coupons` `limit(20)`), `MemberDashboard` (`wallets` & `cards` `limit(20)`), `useActivePromoOffers` (30-min cached `limit(20)`), `usePromoInbox` (`limit(20)`), and `WorkforceManagement` / `WorkforceSupportWidget` (`limit(10)` / `limit(25)`).
- Added versioned `localStorage` caching for static configs (`ad_settings`, `sponsorships_list`, `sponsorship_config`, `email_automation`, `authority_funds`, `promo_offers`).
- Added calm Bangla `QuotaMaintenanceScreen` (`RESOURCE_EXHAUSTED` circuit breaker halting retry loops) and an Admin daily approx read counter strip with warning at 70% of Spark's 50K limit (35,000 reads).
- Added `match /system_stats/{docId} { allow read, write: if isAdmin(); }` to `firestore.rules`.

## [1.9.5] (Build 21) — 2026-12-23 · PATCH
- Fixed production `ERR_REQUIRE_ESM` crash affecting all Vercel API routes (`/api/merchant/context/[token]`, `/api/push/public-key`, etc.): removed static `firebase-admin/auth` import in `server/merchantExtensionsRoutes.ts` (whose `jwks-rsa@4.1.0` dependency calls `require('jose')`, crashing Node 20) and switched owner email relink lookup to Firestore `users`.
- Unified both server build targets on pure ESM (`--format=esm`, matching `"type": "module"`): `dist/server.mjs` (replacing CJS `dist/server.cjs`, which also triggered `require("web-push")` `ERR_REQUIRE_ESM`) and freshly rebuilt `api/index.js` without the `createRequire` banner.
- Added a one-line `[Startup Self-Check]` boot log in `server/createApiApp.ts` confirming ESM module loading succeeded in both standalone and Vercel serverless modes.
- Added `npm run check:esm` (`node --no-experimental-require-module`) into `npm run build` so any future CJS-requires-ESM regression fails the build immediately before deployment.

## [1.9.4] (Build 20) — 2026-12-23 · PATCH
- Eliminated Firestore `onSnapshot` write-triggers-listener-triggers-write loops: removed the background `updateDoc` loop inside the Admin `users` listener (`src/App.tsx`), guarded single-user profile auto-healing per session, guarded `employees` auto-seeding/cleanup per admin session (`src/components/WorkforceManagement.tsx`), and removed blind deletes of nonexistent legacy sponsorship IDs.
- Reduced read amplification: bounded unbounded `onSnapshot` listeners (`transactions` 500, `audit_logs` 200, `email_logs` 200, `sponsorships` 100, `subscription_funds` 300), removed the duplicate `system_controls/sponsorships_seeded` listener, narrowed `useEffect` dependencies from whole `profile`/`user` objects to primitive fields, and slowed Merchant Mode polling from 12s to 60s.
- Made sponsor/merchant token validation 100% read-only (zero Firestore writes): removed read-time lazy migration from `validateTokenAgainstStore` (migration runs solely in Admin Repair) and moved failure tracking into a bounded in-memory ring buffer merged into Admin Link Health.
- Throttled background push & promo writes: added 24-hour `localStorage` fingerprint caching for `fcmTokens`, `pushSubscriptions`, and `pushRelays/admin` sync; switched `promo_stats` updates to atomic `FieldValue.increment(1)` (no read-before-write); skipped `promo_settings/cron_status` writes on `global_disabled` and repeated idle runs.
- Updated `tests/sponsorTokenService.test.ts` to assert zero Firestore writes during token validation.

## [1.9.3] (Build 19) — 2026-12-22 · PATCH
- Enforced strict `TUT_TOKEN_ENCRYPTION_KEY` validation (`validateAndResolveTokenEncryptionKey`): accepts **any string format** (hex, base64, URL-safe random, or passphrase) of **32+ characters** and derives the 32-byte AES-256-GCM key via SHA-256.
- Removed all silent temporary `crypto.randomBytes(32)` and cross-secret fallbacks in `server/sponsorshipRoutes.ts` and `server/merchantRoutes.ts`.
- Production/Vercel startup now fails loudly with `[FATAL STARTUP ERROR]` if `TUT_TOKEN_ENCRYPTION_KEY` is missing or under 32 characters; dev preview logs a loud `[STARTUP ERROR]` and returns explicit HTTP `503` (`ENCRYPTION_KEY_MISSING`) on Admin token routes instead of generating throwaway keys.
- Added automated regression tests verifying hex, base64, and UTF-8 passphrase round-trips, missing/short key errors, and removal of silent random-key fallback.

## [1.9.2] (Build 18) — 2026-12-22 · PATCH
- Unified all sponsor-record, merchant, and verify-coupon link creation and validation into one shared server-side token service (`server/sponsorTokenService.ts`) issuing crypto-random 32-byte typed URL-safe tokens (`rec_` / `mer_`), stored solely in client-inaccessible `sponsor_tokens` (SHA-256 doc ID, AES-256-GCM encrypted at rest, `tokenVersion`, `createdAt`).
- Enforced draft-first activation across Admin manual campaign create/toggle, Sponsor Application approval, and Merchant owner claim so no campaign can go `active` without valid `rec_` and `mer_` tokens.
- Added Admin **Link Health** panel (`token-audit`, `token-audit/repair`, `ensure-tokens`, `reissue-tokens`, `test-links`) with failure count/reason breakdown (redacted previews only), one-click audit & non-destructive legacy migration (flags lost campaigns as `reissue_required` instead of silently regenerating), warning-guarded reissue, per-campaign `"লিংক পরীক্ষা"` button, and pre-copy/share blocking in `ShareActionsBar`.
- Added distinct error codes (`INVALID_FORMAT`, `NOT_FOUND`, `WRONG_TYPE`, `EXPIRED`, `REVOKED`, `SERVER_ERROR`) with Bangla Retry UX on server outages, locked down `sponsor_tokens` & `sponsor_token_failures` in `firestore.rules`, and wired build-blocking regression tests (`npm run test:tokens`) into `npm run build`.

## [1.9.1] (Build 17) — 2026-12-22 · PATCH
- Verified logged-out token access for `/api/sponsorship/record/:token`, `/api/merchant/context/:campaignToken`, `/api/sponsorship/verify-campaign-info`, and `/api/sponsorship/verify-coupon` (all validated server-side with safe fields only; all other merchant, member, and admin endpoints remain authenticated).
- Fixed a leak where looking up `/api/merchant/context/:campaignId` by a public campaign ID returned the secret `recordToken` from `sponsor_pins`; `recordToken` is now returned only after secret-token match or valid PIN verification.
- Removed internal admin `payment.notes` from the public `/api/sponsorship/record/:token` response payload.
- Fixed `requireMerchantSession` so a valid 12-hour PIN session cookie is honored even if the browser happens to be signed into an unrelated Google account, and added a 1.5s fallback in `MerchantModePage` so logged-out merchants never hang waiting for Firebase Auth initialization.

## [1.9.0] (Build 16) — 2026-12-22 · MINOR
- **Separate Ad Creatives per Placement**: Added `bannerImage` (16:9 Deals card), `popupImage` (4:5 Entrance Popup), `logoImage` (1:1 business avatar & notification thumbnail), `galleryImages` (up to 3 optional), `videoUrl` (link-only), and `imageFocalPoints` with full backward-compatible migration/fallback (existing `imageUrl` -> `bannerImage`, popup falls back to banner with smart `object-cover` crop, logo falls back to initial letter).
- **Reusable Creative Manager & Live Preview**: Built `CreativeManager` (Bangla JPG/PNG/WebP & size validation, aspect-accurate focal-point crop preview modal, and live unsaved `Deals Card` / `Entrance Popup` / `Notification` previews) and integrated it across `/advertise`, Admin Campaign Studio, and the Merchant Dashboard `ক্রিয়েটিভ` tab.
- **Live Creative Approval Queue & Popup Frequency Rules**: Merchant edits on live campaigns now save to `creative_change_requests` while old creatives stay live until Admin approves or rejects (before/after preview in Admin `Creative Approvals` tab with merchant notification on reject). Entrance popups enforce server-side `popup_seen_state/{uid}__{campaignId}` rules: max once per Dhaka day, dismiss hides for the day, claiming directly from popup hides permanently for that campaign.
- **Merchant Account Linking & Staff Invites**: Added `merchantMembers` (doc ID `${campaignId}__${uid}`, authorized strictly by verified Firebase Auth UID), auto-owner linking on approval when signed in on `/advertise`, Owner PIN claim flow (`"আমার অ্যাকাউন্টে যুক্ত করুন"`) in Merchant Mode & `/sponsor-record/[token]` (blocks second account claims), Deals `"আমার ব্যবসা"` card with switcher and zero-PIN Firebase Auth opening, verified-email staff invites (`merchant_invites`) with instant revocation across open sessions, and Admin Unlink / Relink Owner controls with audit logging.

## [1.8.0] (Build 15) — 2026-12-22 · MINOR
- Launched dedicated **Merchant Mode** (`/merchant/[campaignToken]`) with PIN-once 12-hour server-side `HttpOnly` device sessions (`merchant_sessions` storing SHA-256 token hashes only), `scrypt`-hashed Owner and Staff PINs (legacy Owner hashes auto-upgrade on login), Lock button, and 5-attempt / 15-minute rate-limit lockout with Bangla messages.
- Enforced strict **Owner vs Staff RBAC** on both UI and API: Staff can only scan/redeem and view today's redemption list (zero revenue/package/settings access; `?tab=report` blocked). Owners can add/remove staff, see who redeemed each coupon, and remotely revoke all active device sessions.
- Added **rotating 60-second HMAC-signed member coupon QR** (`TQ1.<payload>.<hmac>`) with live countdown ring and 6-char manual fallback code, plus a browser camera QR scanner (`jsQR` + torch toggle + Bangla permission guidance), two-step preview-before-redeem (member first name only), strict read-before-write confirm transaction, idempotent network retry, distinct Bangla success/failure screens, and Web Audio chime/vibration feedback.
- Built the **Owner Business Dashboard** with real server KPIs and vs-previous-7-day deltas, clamped conversion funnel, 7-day views bar chart (`recharts`), live 12s polling, date-range report filter, coupon list filter, archive mode after expiry, and one-tap renewal (`/advertise?renew=[token]` prefilled via `/api/sponsorship/renew-info`).
- Upgraded **Admin Ad Control** (Campaign Requests & Ledger) with live merchant session summaries (active device count, staff count, last scan time), Merchant Mode link in Owner share messages, server-backed scrypt `Reset Owner PIN`, and `Revoke All Sessions` with audit logging. Legacy `/verify-coupon` auto-upgrades into the 12-hour Merchant Mode session after one valid PIN.

## [1.7.0] (Build 14) — 2026-12-21 · MINOR
- Fixed `/verify-coupon` Firestore transaction bug (`read-after-write`) by executing all `tx.get` reads (coupon, campaign, sponsor PIN) strictly before any in-memory validation or write, and audited all other `runTransaction` calls across the app (none had read-after-write).
- Standardized friendly Bangla error messages for coupon verification (`PIN সঠিক নয়`, `এই কুপনটি আগেই ব্যবহার করা হয়েছে`, `কুপনটির মেয়াদ শেষ`, `কুপনটি পাওয়া যায়নি`, system failure fallback); failed PIN attempts never alter or consume coupons.
- Added permanent read-only `/sponsor-record/[token]` page served via admin-only `sponsor_record_tokens` (no login, no PIN, zero member PII, printable receipt, live stats, coupon list) plus dedicated `/verify-coupon?campaign=[id]` links.
- Added universal sharing controls (`ShareActionsBar`: Web Share API, WhatsApp, Copy Link, Copy Message) across Campaign Requests, post-approval, Ledger PIN/Receipt, Packages, Record page, and `/advertise`, with PIN and Record Link rotation controls.
- Upgraded Admin Ad Control with an always-visible `Campaign Requests` tab displaying Pending/Approved/Rejected badges, `All`/`Pending`/`Approved`/`Rejected`/`Expired` filters, search, Bangla empty state with `/advertise` share controls, live stats on approved cards, and permanent `sponsorship_deleted_logs` entries on admin deletion (never auto-deleting financial or request records).

## [1.6.1] (Build 13) — 2026-12-21 · PATCH
- Replaced the top-right red Log Out button in the app header with a neutral/gold Settings gear button matching the notification bell style across all main pages.
- Created dedicated standalone `AppSettingsPage` with slide-in animation, back button, and strictly only App Settings rows (`Language`, `Theme` Navy Gold/Pure Black, `App Update`, `Notifications`, `Help & Support`, `About`, and admin-only `Update Management`) — no profile items and no Log Out.
- Simplified `ProfileSettingsView` by removing the Profile/App Settings two-tab bar so Profile shows only profile items, and updated the bottom Log Out button to a subtle red-outline style with a confirmation dialog before signing out.

## [1.6.0] (Build 12) — 2026-12-21 · MINOR
- Replaced all hardcoded fake partner deals, promo codes, CEO quotes, fake countdown timers, and inflated savings totals with a real database-driven Deals & Offers page (`MemberDealsView`). When zero sponsor campaigns are active, only T.U.T.'s own real offer (`T.U.T. অফার`) and the `/advertise` banner are shown.
- Added single-source admin-editable Sponsorship Packages (`Listing` ৳19/৳39, `Banner` ৳29/৳59, `Banner + Popup` ৳49/৳99, 7 days, auto-switching after 10 founding sponsors) stored in `sponsorship_config/default`.
- Added public unauthenticated Bangla-first `/advertise` sponsor application page with compressed logo/banner upload, admin-configured bKash/Nagad numbers (or WhatsApp fallback when unset), and payment TrxID submission.
- Upgraded Admin Ad Control with Applications queue (4-point Halal & Safety checklist, approve/reject with reasons, 4-digit PIN generation + WhatsApp share), separate Sponsorship Income Ledger (isolated from Reserve/deposits, printable receipt modal, manual coupon lookup/redeem), Packages editor, `Reset Stats` button, and typed `DELETE ALL` Clear All confirmation.
- Added unique per-member per-campaign coupon claiming (`My Coupons` with `Active`/`Used`/`Expired`), public PIN-protected `/verify-coupon` redemption endpoint, honest once-per-day per-member impression tracking, and strict max once/day popup rules (removed `Every Session` option, never shown during payment/checkout).

## [1.5.0] (Build 11) — 2026-12-21 · MINOR
- Redesigned Profile page with a smooth animated two-tab segmented bar (`Profile` / `App Settings`) with a sliding gold pill and session-only tab memory.
- Added instant `English` / `বাংলা` language switching (Navigation, Home, Profile, App Settings) persisted to Firestore & `localStorage`, with English digits for money amounts (`৳500`) and synced AI support language.
- Added whole-app `Navy Gold` (default) and `Pure Black` themes persisted to Firestore & `localStorage` and applied before first paint.
- Added real `App Update` status (`Latest` / `Update available`), live `Check for Update`, Bangla `What's New` changelog, and `Auto Update` toggle, plus an admin-only `Update Management` shortcut.
- Cleaned up Profile truth issues: removed fake `Interest Concession`, `103.14.24.72` IP node, `plan: admin` tag sync, fake `1234567890` admin NID, and `VERIFIED KYC L3` on pending profiles; moved `Log Out` to the bottom of the Profile tab.

## [1.4.0] (Build 10) — 2026-12-21 · MINOR
- Unified Credit Score calculation, fixed 5 bands (`0-39 Low`, `40-54 Average`, `55-69 Good`, `70-84 Very Good`, `85-100 Excellent`), and identical colors across Home, Vault, Detail, and Admin (fixed legacy Home `< 580` red `Low` bug).
- Fixed Vault Collateral Coverage so `৳0` deposit always shows `0%` coverage (never `50%`).
- Removed invented charter/statutory clauses (`REG-*`, `Section *`), `৳100,000` / `575` ceiling claims, `+15% / +25% Extra Loan Limit`, `Official Institutional Accreditation`, fake verification codes, and `256-BIT SSL` splash badge.
- Redesigned Credit Score view into a dark navy + gold 3-tab screen (`আমার স্কোর`, `কেন এই স্কোর`, `কীভাবে বাড়াব`) with real Flexible + Amanah balances, `"এখনো তথ্য নেই"` when data is missing, and engine-calculated improvement actions.

## [1.3.2] (Build 9) — 2026-12-21 · PATCH
- Disabled unused Vite WebSocket server (`ws: false`) alongside `hmr: false` in `server.ts` to stop port 24678 conflicts during dev server startup/pre-warming.
- Restricted `uncaughtException` `EADDRINUSE` exit to the main app HTTP port and added clean startup error logging.

## [1.3.1] (Build 8) — 2026-12-20 · PATCH
- Fixed PWA Update Policy save failure caused by `minimumSupportedBuild` being rejected by `isValidAppUpdatePolicy` in `firestore.rules`.
- Added Firestore read-back verification, dirty-edit protection, auto-synced read-only Latest/Recommended versions from `/version.json`, and visible error/success toasts (`আপডেট নীতি সংরক্ষিত হয়েছে`).
- Added stale-policy guard so an older stored policy can never override the running app version.

## [1.3.0] (Build 7) — 2026-12-20 · MINOR
- Permanent single-source-of-truth versioning across splash screen, profile/settings footer, notifications modal, admin sidebar, admin settings, and backup exports.
- Added silent, write-efficient member app version tracking (`appVersion`, `appBuild`, `appLastSeenAt`) with Admin Latest/Old/Unknown badges and an Admin Overview summary.
- Added a non-blocking PWA update refresh banner (`নতুন আপডেট এসেছে, রিফ্রেশ করুন`) triggered on app open and foreground return without interrupting active payments or forms.

## [1.2.1] (Build 6) — 2026-12-19 · PATCH
- Changed Credit Score calculations and displays from 300–850 to a clear 0–100% scale across member, admin, and support views.
- Simplified credit level names to easy-to-understand words (Low, Average, Good, Very Good, Excellent) with plain-language safety ratings and tips.
- Fixed admin approval/update permission errors on legacy records and improved admin action diagnostics.

## [1.2.0] (Build 5) — 2026-12-18 · MINOR
- Replaced the Impact section with a complete Shariah-compliant 0% interest Amanah Goal Savings system (Savings Hub, Deposit Choice, Create Plan wizard, Plan Detail timeline, Loyalty Rewards & Certificates).
- Added dual-confirmation Emergency Unlock flow with 24-hour cooling-off period, WhatsApp escalation, and Admin OTP generation/verification endpoints (`/api/savings/emergency-*`).
- Added Admin Amanah Savings Desk for reviewing pending external installments, emergency unlock requests, active member goal plans, and loyalty reward grants.

## [1.1.1] (Build 4) — 2026-12-18 · PATCH
- Installed permanent single-source-of-truth versioning (`/version.json`) synced across UI, Admin, Service Worker caches, and update checker.
- Hardened push and email notification idempotency, eliminated ghost `"T.U.T. PLA"` fallback alerts, and fixed notification deep-link click routing.
- Added daily due-reminder cooldown, self-alert suppression, stale `404`/`410` endpoint cleanup, and non-blocking email delivery isolation.

## [1.1.0] (Build 3) — 2026-12-17 · MINOR
- Rolled out recommended update test release and core PWA banking update UX.

## [1.0.1] (Build 2) — 2026-12-17 · PATCH
- Updated notification badge alpha asset (`tut-notification-badge-v2.png`) and refined notification box action buttons.

## [1.0.0] (Build 1) — 2026-12-17 · MAJOR
- Initial production PWA release with Web Push notifications, brand icons, and member/admin portals.
