# Permanent Versioning & Update Rules

This project uses one permanent, centralized versioning and update policy. Follow these rules in every future task and release.

## 1. Version Format & Single Source of Truth

- **User-facing version**: `MAJOR.MINOR.PATCH` (e.g. `1.1.1`)
- **Build number**: A plain integer that increases by `1` on every release and never decreases (e.g. `Build 4`)
- **Display format everywhere**: `Version X.Y.Z (Build N)` (e.g. `Version 1.1.1 (Build 4)`)
- **Single source of truth**: `/version.json` at project root
  - Contains `version`, `build`, `bumpType`, `minSupportedBuild`, and `whatsNew`.
  - All app screens, Admin settings, the Service Worker cache name (`/version-sw.js` generated directly from `/version.json`), and the update checker read from `/version.json`.
  - Never hard-code version strings or build numbers in components, hooks, or `public/firebase-messaging-sw.js`.
  - Keep `package.json` `"version"` synchronized with `version.json` on release commits.

## 2. When to Bump

- **Do NOT bump** during normal edits, experiments, or fixes in progress.
- **Bump ONLY** when explicitly instructed with `"publish"`, `"final"`, or `"ready to release"`.
- Choose the SemVer bump based on all changes since the previous release:
  - Bug fix, copy fix, or small UI correction -> **PATCH** (`1.1.0 -> 1.1.1`)
  - New feature or new screen -> **MINOR** (`1.1.1 -> 1.2.0`)
  - Full redesign or breaking change -> **MAJOR** (`1.2.0 -> 2.0.0`)
  - Mixed changes -> use the **biggest** applicable bump.
- Increment `build` by `1` on every release regardless of bump type (`PATCH`, `MINOR`, or `MAJOR`).

## 3. Update Behaviour

- **PATCH release**: Silent update. Downloads in background and applies cleanly on next app launch with no popup.
- **MINOR release**: Shows the dismissible update prompt once per release with a short line summarizing what changed (`whatsNew`).
- **MAJOR release**: Shows the update prompt once per release with what changed, still dismissible.
- **Mandatory update**: Triggered **only** when the running build is strictly below `MIN_SUPPORTED_BUILD` (`version.json -> minSupportedBuild` or admin-set `appConfig/update -> minimumSupportedBuild`).
  - **Default**: `0` (no mandatory update).
  - Never set or raise `MIN_SUPPORTED_BUILD` autonomously; only update it when explicitly requested.
- **Flow safety**: Never interrupt or reload while a login, form, loan, deposit, payment, or repayment flow is active. Defer activation until the user reaches a safe screen or reopens the app.

## 4. Service Worker Rules

- Cache names in `public/firebase-messaging-sw.js` include both version and build (`tut-shell-v{version}-b{build}` and `tut-assets-v{version}-b{build}` read via `/version-sw.js`) so every release is detected automatically.
- Older caches are deleted on activation.
- Updates are checked on app open and whenever the app returns to foreground (`visibilitychange` / `focus`).
- Keep **one** root Service Worker (`/firebase-messaging-sw.js`) handling both caching/updates and Web Push delivery without modifying notification titles, bodies, or delivery mechanics.

## 5. Changelog & Reporting

- Append every release entry to `/CHANGELOG.md` with: date, version, build number, bump type, and 1–3 concise lines describing what changed.
- Include the latest `whatsNew` summary in the update prompt for `MINOR` and `MAJOR` releases.
- In every final task report, state the current version and build (`Version X.Y.Z (Build N)`).
- On a release, also state `old version/build -> new version/build` plus one line explaining why that bump type was chosen.
