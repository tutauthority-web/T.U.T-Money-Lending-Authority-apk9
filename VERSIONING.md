# Permanent Versioning & Update Rules

This project uses one permanent, centralized versioning and update policy. Follow these rules in **every** future task automatically without waiting for a reminder.

## 1. Version Format & Single Source of Truth

- **User-facing version**: `MAJOR.MINOR.PATCH` (e.g. `1.3.0`)
- **Build number**: A plain integer that increases by `1` on every change and never decreases or gets reused (e.g. `Build 7`)
- **Display format everywhere**: `Version X.Y.Z (Build N)` (e.g. `Version 1.3.0 (Build 7)`)
- **Single source of truth**: `/version.json` at project root
  - Contains `version`, `build`, `bumpType`, `minSupportedBuild`, and `whatsNew`.
  - All app screens (splash screen, profile/settings footer, notifications modal, admin sidebar, admin settings, backup export), the Service Worker cache name (`/version-sw.js` generated directly from `/version.json`), and the update checker read from `/version.json` via `/src/config/appVersion.ts`.
  - Never hard-code version strings or build numbers in components, hooks, or `public/firebase-messaging-sw.js`.
  - Keep `package.json` `"version"` synchronized with `/version.json`.

## 2. Automatic Build Increment Rule (MANDATORY)

Every time ANY change is made to this app, **before finishing**, increment the build number in `/version.json` (and sync `package.json` `"version"`):

- **Small fix or polish**: `build + 1`, patch digit `+ 1` (e.g. `1.2.1 (Build 6)` -> `1.2.2 (Build 7)`), `bumpType: "PATCH"`.
- **New feature or new screen**: `build + 1`, minor digit `+ 1`, patch digit `0` (e.g. `1.2.1 (Build 6)` -> `1.3.0 (Build 7)`), `bumpType: "MINOR"`.
- **Full redesign or breaking change**: `build + 1`, major digit `+ 1`, minor & patch `0` (e.g. `1.3.0` -> `2.0.0`), `bumpType: "MAJOR"`.
- **Mixed changes**: Use the **biggest** applicable bump.
- **Never decrease**, **never reuse** a build number, and **never skip reporting it**.
- **Completion report rule**: Every completion report MUST end with:
  `Now running Version X.Y.Z (Build N)`

## 3. Member Version Tracking

- On app open (and foreground return after 24h), silently write `{ appVersion, appBuild, appLastSeenAt }` to `users/{uid}` in Firestore.
- Write **only** when `appVersion` or `appBuild` changed, or when `appLastSeenAt` is missing or older than 24 hours.
- Do not show any tracking UI to the member.
- Admin displays member version badges (`Latest` green, `Old - Build N` amber, `Unknown` grey), last-seen timestamps, and an Overview summary of Latest vs Old builds.

## 4. Update Behaviour

- Check `/version.json?t=<now>` (`cache: 'no-store'`) and Service Worker updates on every app open and when returning to foreground (`visibilitychange` / `focus`).
- When a newer build exists on the server, download it in the background so it applies on next cold open, and show a small non-blocking banner (`নতুন আপডেট এসেছে, রিফ্রেশ করুন`) with a refresh button on safe screens.
- **Mandatory update**: Triggered **only** when the running build is strictly below `MIN_SUPPORTED_BUILD` (`version.json -> minSupportedBuild` or admin-set `appConfig/update -> minimumSupportedBuild`, default `0`). Never raise `minSupportedBuild` autonomously.
- **Flow safety**: Never interrupt or reload while a login, form, loan, deposit, payment, or repayment flow is active.

## 5. Service Worker Rules

- Cache names in `public/firebase-messaging-sw.js` include both version and build (`tut-shell-v{version}-b{build}` and `tut-assets-v{version}-b{build}` read via `/version-sw.js`) so every release is detected automatically.
- Older caches are deleted on activation.
- Keep **one** root Service Worker (`/firebase-messaging-sw.js`) handling both caching/updates and Web Push delivery without modifying notification titles, bodies, or delivery mechanics.

## 6. Changelog

- Append every release entry to `/CHANGELOG.md` with: date, version, build number, bump type, and 1–3 concise lines describing what changed.
