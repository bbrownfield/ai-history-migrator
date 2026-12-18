# AI History Migrator: Packaging & Release Design Addendum

Dec 18, 2026 · @Benjamin Brownfield

Supplements the main design and Plan 5.

## Goals

Produce one-click installable builds for Mac (Intel + Apple Silicon), Windows (x64), and Linux (AppImage + deb). Wire automatic update checking so the app can notify users when a new version is available. Signing and publishing are both deferred until GitHub and code-signing accounts are set up (see the side guide).

## Tooling choices

| Concern | Choice | Reason |
|---|---|---|
| Packaging | `electron-builder` | Industry standard; works with electron-vite output; supports all three platforms from one config |
| Auto-update | `electron-updater` | Companion to electron-builder; supports GitHub Releases as the update feed |
| Icon generation | `resvg-js` + `png2icons` | Pure-JS, no system deps; `resvg-js` renders SVG → PNG; `png2icons` converts PNG → icns/ico |
| CI builds | GitHub Actions | Free for public repos; matrix builds across all three platform runners |

## electron-builder config

Located at `packages/app/electron-builder.yml`. Key settings:

- `appId: com.brownfield.ai-history-migrator`
- `productName: AI History Migrator`
- Mac targets: `dmg` for both `x64` and `arm64` (universal build)
- Windows target: `nsis` installer for `x64`
- Linux targets: `AppImage` and `deb` for `x64`
- Code signing: **not configured in v1** — unsigned builds only. Gatekeeper/SmartScreen warnings are bypassed by right-clicking → Open (Mac) or "More info → Run anyway" (Windows).
- `publish` provider: `github`, with owner/repo set once the account exists. Until then, the auto-update check is skipped gracefully.

## Core bundling

`electron-vite`'s `externalizeDepsPlugin` externalizes all workspace packages, which causes npm-hoisting problems when electron-builder packages the app. Fix: add `@ai-history-migrator/core` to the `exclude` list so it is bundled into `out/main/index.js`. Preload and renderer do not import core directly so they are unaffected.

## App icons

Three SVG design candidates are committed to `build/icons/candidates/`. Each is viewable in any browser. The user picks one (or provides a 1024×1024 PNG of their own), then runs `node build/icons/generate.mjs <candidate.svg>` to produce all required platform formats in `build/icons/`.

**Option A — Migration Flow**: A dark slate circle containing two curved exchange arrows, one blue and one violet, forming a cycle. Clean and immediately legible at small sizes.

**Option B — History Archive**: A warm amber rounded square with a stylised open box and a small clock face inside, suggesting archived history ready to move.

**Option C — Connections**: A dark teal circle containing two hexagonal nodes connected by a horizontal arrow, representing two AI services linked by a bridge.

The default build uses Option A. Generated files are committed so the build works without re-running the script.

## Auto-update flow

1. App starts; after a 10-second delay, `autoUpdater.checkForUpdates()` is called.
2. Main process emits `update:available` to the renderer with the new version number.
3. Renderer shows a dismissible banner: "Version X.Y.Z is available — restart to install."
4. User clicks "Restart to install" → `autoUpdater.quitAndInstall()`.
5. Download progress is forwarded as `update:progress` and shown in the banner.
6. If no update or any error, nothing is shown. `checkForUpdates` is never retried in the same session.

The check is skipped when the GitHub owner in `electron-builder.yml` is still the placeholder value `placeholder-owner`.

## Side guide

`docs/superpowers/guides/github-and-signing-setup.md` — step-by-step instructions for:
1. Creating a GitHub account and repository
2. Connecting the local repo and pushing
3. Creating a GitHub personal access token for `electron-builder` publishing
4. Apple Developer Program enrollment and Developer ID certificate (for Mac signing)
5. Windows EV code-signing certificate (DigiCert or Sectigo)
6. Wiring credentials into GitHub Actions secrets
