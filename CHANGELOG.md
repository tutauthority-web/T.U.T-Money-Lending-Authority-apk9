# Changelog

All notable releases for **T.U.T. Private Lending Authority** are recorded in this file.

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
