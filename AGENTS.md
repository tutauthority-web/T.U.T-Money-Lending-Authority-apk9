# Project Standing Rules (T.U.T. Private Lending Authority)

These rules apply permanently to **every** future task in this repository.

## Mandatory Automatic Version & Build Increment

1. **Single source of truth**: `/version.json` (read by `/src/config/appVersion.ts` and `vite.config.ts`). Keep `package.json` `"version"` synced with `/version.json`. Never hardcode version/build strings anywhere else.
2. **Increment on EVERY change before finishing** (without waiting to be reminded):
   - **Small fix or polish**: `build + 1`, last digit `+ 1` (e.g. `1.2.1 (Build 6)` -> `1.2.2 (Build 7)`), `bumpType: "PATCH"`.
   - **New feature**: `build + 1`, middle digit `+ 1`, last digit `0` (e.g. `1.2.1 (Build 6)` -> `1.3.0 (Build 7)`), `bumpType: "MINOR"`.
   - **Breaking change / full redesign**: `build + 1`, first digit `+ 1`, middle & last `0`, `bumpType: "MAJOR"`.
3. **Never decrease or reuse a build number.**
4. **Update `/CHANGELOG.md`** with the new version, build, date, bump type, and concise summary.
5. **Always report the version at the end of every completion message**:
   `Now running Version X.Y.Z (Build N)`

See `/VERSIONING.md` for full details on member version tracking, update detection, and Service Worker rules.
