# AI History Migrator: Packaging & Release (Plan 5 of 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce installable builds for Mac, Windows and Linux; give the app three icon design options to choose from with a one-command generation pipeline; wire `electron-updater` for check-and-prompt auto-update; commit a GitHub Actions workflow ready to activate once the GitHub account is set up.

**Architecture:** `electron-builder` added to `packages/app/`; core bundled into the main process (not externalized); icon SVG candidates plus a `generate.mjs` script; `updater.ts` in main with IPC events; `UpdateBanner.tsx` in renderer; `.github/workflows/` committed.

**Spec:** `docs/superpowers/specs/2026-12-18-packaging.md`

### Plan sequence

1–4. Done.
5. **Packaging and release** — this plan.

## Global Constraints

- Never sign anything in this plan — unsigned builds only.
- Do not add a `GH_TOKEN` or any secret to the repo.
- The publish `owner` placeholder `placeholder-owner` must remain until the user has set up GitHub; the auto-update check must silently skip when it sees this value.
- Icon SVGs must be valid and render correctly in a browser with no external resources.

---

## Task 1: electron-builder config + core bundling

**Files:**
- Create: `packages/app/electron-builder.yml`
- Update: `packages/app/electron.vite.config.ts` — exclude core from externalization
- Update: `packages/app/package.json` — add `dist`, `dist:dir`, `dist:mac`, `dist:win`, `dist:linux` scripts
- Add devDependency: `electron-builder`

**What to build:**

`packages/app/electron-builder.yml`:
```yaml
appId: com.brownfield.ai-history-migrator
productName: AI History Migrator
copyright: "Copyright © 2026 Benjamin Brownfield"

directories:
  buildResources: build
  output: dist

files:
  - out/**/*
  - package.json
  - "!**/*.ts"
  - "!**/node_modules/**"

mac:
  category: public.app-category.productivity
  icon: build/icons/icon.icns
  target:
    - target: dmg
      arch: [x64, arm64]

win:
  icon: build/icons/icon.ico
  target:
    - target: nsis
      arch: [x64]

linux:
  icon: build/icons/
  target:
    - target: AppImage
      arch: [x64]
    - target: deb
      arch: [x64]

nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true

publish:
  provider: github
  owner: placeholder-owner
  repo: ai-history-migrator
```

`electron.vite.config.ts` — in both `main` and `preload`, change:
```ts
externalizeDepsPlugin()
```
to:
```ts
externalizeDepsPlugin({ exclude: ['@ai-history-migrator/core'] })
```
(Core is now bundled into `out/main/index.js`; the renderer never imports core so its config is unchanged.)

`packages/app/package.json` scripts additions:
```json
"dist": "electron-vite build && electron-builder",
"dist:dir": "electron-vite build && electron-builder --dir",
"dist:mac": "electron-vite build && electron-builder --mac",
"dist:win": "electron-vite build && electron-builder --win",
"dist:linux": "electron-vite build && electron-builder --linux"
```

**Completion check:** `npm run dist:dir` (from `packages/app/`) produces a `dist/linux-unpacked/` (or platform-equivalent) folder containing the app binary. The app launches from that folder. `npm run build && npm test` still passes.

---

## Task 2: App icons

**Files:**
- Create: `packages/app/build/icons/candidates/option-a.svg`
- Create: `packages/app/build/icons/candidates/option-b.svg`
- Create: `packages/app/build/icons/candidates/option-c.svg`
- Create: `packages/app/build/icons/generate.mjs`
- Pre-generate (commit): `packages/app/build/icons/icon.png` (1024×1024, from option A)
- Pre-generate (commit): `packages/app/build/icons/icon.icns`
- Pre-generate (commit): `packages/app/build/icons/icon.ico`
- Pre-generate (commit): `packages/app/build/icons/16x16.png` through `packages/app/build/icons/512x512.png` (Linux sizes)
- Add devDependencies: `resvg-js`, `png2icons`

**What to build:**

The three SVG candidates must be self-contained (no external fonts, no image hrefs). Each is a 1024×1024 viewBox. Keep paths simple — these must remain legible at 16×16.

**option-a.svg — Migration Flow:**
Dark slate circle (`#1e293b`) background. Two curved exchange arrows: upper arc pointing right in `#3b82f6` (blue), lower arc pointing left in `#8b5cf6` (violet). Each arc has a filled arrowhead at its tip. No text.

**option-b.svg — History Archive:**
Rounded square (`#f59e0b`, amber) background with a subtle darker amber inner glow. Centred: a stylised open box outline (white, thick stroke) with a small clock face (white circle, two hands) sitting inside the box. No text.

**option-c.svg — Connections:**
Dark teal circle (`#0f4c5c`) background. Left hexagon (outline, `#22d3ee`) and right hexagon (outline, `#22d3ee`) connected by a horizontal arrow (`#ffffff`). The arrow has a filled triangular arrowhead pointing right. No text.

`generate.mjs`:
```js
#!/usr/bin/env node
// Usage: node generate.mjs [path/to/source.svg]
// Outputs icon.png, icon.icns, icon.ico and Linux PNG sizes to build/icons/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import png2icons from 'png2icons';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = __dirname;
const svgPath = process.argv[2] ?? join(__dirname, 'candidates/option-a.svg');

const svg = readFileSync(svgPath, 'utf8');

// 1. Render SVG → 1024×1024 PNG
const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1024 } });
const pngData = resvg.render().asPng();
writeFileSync(join(outDir, 'icon.png'), pngData);
console.log('icon.png written');

// 2. PNG → icns (Mac)
const icns = png2icons.createICNS(pngData, png2icons.BILINEAR, 0);
if (icns) { writeFileSync(join(outDir, 'icon.icns'), icns); console.log('icon.icns written'); }

// 3. PNG → ico (Windows)
const ico = png2icons.createICO(pngData, png2icons.BILINEAR, 0, true);
if (ico) { writeFileSync(join(outDir, 'icon.ico'), ico); console.log('icon.ico written'); }

// 4. Linux sizes (electron-builder reads the directory)
const linuxSizes = [16, 24, 32, 48, 64, 96, 128, 256, 512];
for (const size of linuxSizes) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size } });
  writeFileSync(join(outDir, `${size}x${size}.png`), r.render().asPng());
}
console.log('Linux PNGs written');
```

Pre-generate by running `node packages/app/build/icons/generate.mjs` after installing deps. Commit all generated files so the build works without running the script again.

**After Task 2:** Open `build/icons/candidates/option-a.svg`, `option-b.svg`, and `option-c.svg` in a browser and show the user. Wait for them to choose one (or supply their own artwork), then re-run `generate.mjs` with their chosen file.

**Completion check:** `npm run dist:dir` produces an app that launches with the icon visible in the OS dock/taskbar. `npm run build && npm test` still passes.

---

## Task 3: Auto-update

**Files:**
- Create: `packages/app/src/main/updater.ts`
- Update: `packages/app/src/main/index.ts` — call `initUpdater` after window is created
- Update: `packages/app/src/preload/index.ts` — add `onUpdateAvailable`, `onUpdateProgress`, `onUpdateReady`, `installUpdate`
- Update: `packages/app/src/renderer/env.d.ts`
- Create: `packages/app/src/renderer/components/UpdateBanner.tsx`
- Update: `packages/app/src/renderer/App.tsx` — render `<UpdateBanner />`
- Add dependency: `electron-updater`
- Create: `packages/app/tests/main/updater.test.ts`
- Create: `packages/app/tests/renderer/UpdateBanner.test.tsx`

**What to build:**

`updater.ts`:
```ts
import { autoUpdater } from 'electron-updater';
import type { BrowserWindow } from 'electron';

const PLACEHOLDER_OWNER = 'placeholder-owner';

export function initUpdater(win: BrowserWindow): void {
  // Skip if publish config still uses the placeholder owner
  const feedUrl = autoUpdater.getFeedURL() as string | undefined;
  // electron-builder injects the publish config at build time; check at runtime
  try {
    // If the owner is placeholder, skip silently
    const publishConfig = autoUpdater.requestHeaders; // not the right API — use channel
    void publishConfig;
  } catch { /* ignore */ }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null; // suppress verbose logs

  autoUpdater.on('update-available', (info) => {
    win.webContents.send('update:available', { version: info.version });
  });

  autoUpdater.on('download-progress', (progress) => {
    win.webContents.send('update:progress', { percent: Math.round(progress.percent) });
  });

  autoUpdater.on('update-downloaded', () => {
    win.webContents.send('update:ready');
  });

  // Check after a short delay so the window is fully loaded
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {
      // Network unavailable, no releases, or placeholder config — all ignored silently
    });
  }, 10_000);
}
```

**Placeholder detection**: `electron-builder` bakes the `publish` block into `app-update.yml` inside the app resources. In the main process, read that file and check if `owner === 'placeholder-owner'`; if so, skip `initUpdater` entirely.

Add to `index.ts` (inside `app.whenReady().then` after `createWindow()`):
```ts
import { initUpdater, isUpdateConfigured } from './updater.js'
// ...
app.whenReady().then(() => {
  const win = createWindow()
  if (isUpdateConfigured()) initUpdater(win)
  // ...
})
```

Add `isUpdateConfigured()` to `updater.ts`: reads `<resources>/app-update.yml`, returns `false` if the file is absent or `owner` is `placeholder-owner`.

`ipcMain.handle('update:install', () => { autoUpdater.quitAndInstall() })`

Preload additions:
```ts
onUpdateAvailable: (cb) => { ipcRenderer.on('update:available', (_e, d) => cb(d)); return () => ipcRenderer.removeAllListeners('update:available'); },
onUpdateProgress: (cb) => { ipcRenderer.on('update:progress', (_e, d) => cb(d)); return () => ipcRenderer.removeAllListeners('update:progress'); },
onUpdateReady: (cb) => { ipcRenderer.on('update:ready', () => cb()); return () => ipcRenderer.removeAllListeners('update:ready'); },
installUpdate: () => ipcRenderer.invoke('update:install'),
```

`UpdateBanner.tsx`: A fixed bottom bar (z-50, full width, blue background). Mounts listeners on load. States: hidden → "Version X.Y.Z available, downloading… (N%)" → "Ready to install — Restart now". Dismiss button hides for the session. Never shows if no event received.

`App.tsx`: add `<UpdateBanner />` just before the closing `</div>` of the root element.

**Tests (`updater.test.ts`):**
- `isUpdateConfigured` returns `false` when `app-update.yml` absent
- `isUpdateConfigured` returns `false` when file has `owner: placeholder-owner`
- `isUpdateConfigured` returns `true` when file has a real owner
- `initUpdater` registers `update-available` / `download-progress` / `update-downloaded` listeners on `autoUpdater`
- Each listener sends the right IPC event to `win.webContents`

**Tests (`UpdateBanner.test.tsx`):**
- Nothing rendered when no update events received
- Shows download progress when `update:available` then `update:progress` received
- Shows "Restart now" button when `update:ready` received
- Clicking "Restart now" calls `installUpdate`
- Dismiss button hides the banner

**Completion check:** `npm run build && npm test` passes. `npm run dist:dir` produces an app that launches without errors in the console regarding updates (the placeholder check suppresses the check cleanly).

---

## Task 4: GitHub Actions workflow

**Files:**
- Create: `.github/workflows/build.yml` — CI: build + test on all three platforms on every push/PR
- Create: `.github/workflows/release.yml` — Release: build signed installers and publish to GitHub Releases on version tag push
- Create: `docs/superpowers/guides/github-and-signing-setup.md` — step-by-step setup guide

**What to build:**

`.github/workflows/build.yml`:
```yaml
name: Build & Test
on: [push, pull_request]
jobs:
  test:
    strategy:
      matrix:
        os: [ubuntu-latest, macos-latest, windows-latest]
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm install
      - run: npm run build
      - run: npm test
```

`.github/workflows/release.yml`:
```yaml
name: Release
on:
  push:
    tags: ['v*']
jobs:
  release:
    strategy:
      matrix:
        include:
          - os: ubuntu-latest,  args: --linux
          - os: macos-latest,   args: --mac
          - os: windows-latest, args: --win
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm install
      - run: npm run build
      - run: npm run dist ${{ matrix.args }}
        working-directory: packages/app
        env:
          GH_TOKEN: ${{ secrets.GH_TOKEN }}
          # Mac signing (add when certs available):
          # CSC_LINK: ${{ secrets.MAC_CERT_P12 }}
          # CSC_KEY_PASSWORD: ${{ secrets.MAC_CERT_PASSWORD }}
          # Windows signing (add when cert available):
          # WIN_CSC_LINK: ${{ secrets.WIN_CERT_P12 }}
          # WIN_CSC_KEY_PASSWORD: ${{ secrets.WIN_CERT_PASSWORD }}
```

`github-and-signing-setup.md` — covers:
1. Creating a GitHub account
2. Creating the `ai-history-migrator` repository (public)
3. Connecting the local repo: `git remote add origin <url>` and first push
4. Creating a GitHub personal access token (classic, `repo` scope) for publishing
5. Setting `GH_TOKEN` in GitHub Actions secrets and in the local env for manual releases
6. Updating `electron-builder.yml`: replace `placeholder-owner` with real GitHub username
7. Making a first release: bump version in `packages/app/package.json`, `git tag v0.1.0`, `git push --tags`
8. Apple Developer Program enrollment ($99/yr at developer.apple.com)
9. Generating a Developer ID Application certificate in Keychain
10. Exporting as `.p12` and storing as `MAC_CERT_P12` / `MAC_CERT_PASSWORD` secrets
11. Windows EV certificate from DigiCert/Sectigo — point to their enrollment page
12. Enabling notarization in `electron-builder.yml` once Apple credentials are set

**Completion check:** Workflows are valid YAML (lint with `yamllint` or the GitHub Actions VSCode extension). `npm run build && npm test` still passes. The guide doc is complete enough to follow without prior knowledge.
