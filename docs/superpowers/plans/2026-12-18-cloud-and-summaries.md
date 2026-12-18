# AI History Migrator: Cloud Storage & AI Summaries (Plan 3 of 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add cloud-drive backup (Google Drive, OneDrive, Dropbox — one-way push, never delete) and optional AI-written pinned-thread summaries (Anthropic, OpenAI, Google — user's own API key, one-time consent).

**Architecture:** A `CloudDrive` interface in `packages/core` with one implementation per provider. The main process holds OAuth tokens (electron-store, encrypted). Stage 4 unlocks the greyed-out cloud options and runs the OAuth flow in the system browser. Stage 3's watcher gains a second watch path (the cloud sync folder). AI summarizers implement a `Summarizer` interface already stubbed in `packages/core/src/plan/summarize.ts`; the UI adds an API-key settings panel and a consent screen.

**Tech additions:** `googleapis` (Drive v3), `@microsoft/microsoft-graph-client` + `@azure/msal-node` (OneDrive), `dropbox` SDK; `@anthropic-ai/sdk`, `openai`, `@google/generative-ai` (summarizers). All network calls are in the main process only.

**Specs:**
- `docs/superpowers/specs/2026-12-17-ai-history-migrator-design.md`
- `docs/superpowers/specs/2026-12-18-cloud-and-summaries.md`

### Plan sequence

1. **Core engine** — done.
2. **Desktop app** — done.
3. **Cloud storage and AI summaries** — this plan.
4. **Verification.**
5. **Packaging and release.**

## Global Constraints

- Never sign in to, click on, scrape or script any AI service's website.
- OAuth flows open in the system browser (`shell.openExternal`); the app listens on a local redirect server (`localhost` on a random port). Tokens stored in electron-store (encrypted).
- One-way push to cloud: write new/updated files, never delete.
- AI summary API calls go only to the provider the user consented to, and only send the content of the pinned thread being summarised — no other history.
- All cloud and AI network calls happen in the main process. The renderer communicates over IPC.

## Review Focus

1. **OAuth callback race:** the local redirect server must be started before `openExternal` is called; it must time out gracefully if the user never completes the flow.
2. **Token refresh:** Google and Microsoft tokens expire. Refresh silently before each sync; surface a "reconnect" prompt only if refresh fails.
3. **Cloud push idempotency:** same file pushed twice must not duplicate; match by remote path, skip if size + mtime match.
4. **Summarizer fallback:** any API error (rate limit, bad key, network, timeout) falls back to the extractive summary without blocking packaging. Never throws out of `summarize()`.
5. **Consent flag tied to key:** if the user changes or deletes their API key, the consent flag is cleared automatically.

---

## File structure additions

```
packages/core/src/
  cloud/
    types.ts           CloudDrive interface, CloudFile, SyncResult
    google.ts          Google Drive implementation
    onedrive.ts        OneDrive implementation
    dropbox.ts         Dropbox implementation
    index.ts           registry + factory
  plan/
    summarize.ts       (exists) extend with real AI providers

packages/app/src/
  main/
    oauth.ts           local redirect server, openExternal flow
    cloudSync.ts       push archive files to connected drive
    ipc.ts             (new) extract all ipcMain.handle calls here
  renderer/
    components/
      stages/
        Stage4Archive.tsx   (update) unlock cloud options
        Stage3Collect.tsx   (update) watch cloud sync folder too
      settings/
        ApiKeySettings.tsx  API key entry + consent screen
        ConsentScreen.tsx   per-provider consent modal
```

---

### Task 1: CloudDrive interface + Google Drive OAuth and push

**Files:**
- Create: `packages/core/src/cloud/types.ts`, `packages/core/src/cloud/google.ts`, `packages/core/src/cloud/index.ts`
- Create: `packages/app/src/main/oauth.ts`
- Create: `packages/app/src/main/cloudSync.ts`
- Update: `packages/app/src/main/index.ts` with IPC handlers for `cloud:connect`, `cloud:status`, `cloud:sync`
- Update: `packages/app/src/preload/index.ts`, `src/renderer/env.d.ts`

**What to build:**

`packages/core/src/cloud/types.ts`:
```ts
export interface CloudFile { remotePath: string; size: number; modifiedAt: string; }
export interface SyncResult { uploaded: number; skipped: number; errors: string[]; }
export interface CloudDrive {
  provider: 'google' | 'onedrive' | 'dropbox';
  connect(token: OAuthToken): void;
  refreshToken(): Promise<OAuthToken>;
  listFiles(folder: string): Promise<CloudFile[]>;
  uploadFile(localPath: string, remotePath: string): Promise<void>;
  getAccountName(): Promise<string>;
  getQuota(): Promise<{ used: number; total: number }>;
}
export interface OAuthToken { accessToken: string; refreshToken?: string; expiresAt: number; }
```

`packages/core/src/cloud/google.ts` — `GoogleDrive implements CloudDrive`. Use `googleapis` Drive v3. Scope: `https://www.googleapis.com/auth/drive.file`. `uploadFile` uses resumable upload for files > 5 MB, simple upload otherwise. `listFiles` uses `q: "'<folderId>' in parents"`. On 401, throws `TokenExpiredError`.

`oauth.ts` (main process):
- `startOAuthFlow(provider, authUrl, redirectPort)` — starts an `http.createServer` on `localhost:redirectPort`, calls `shell.openExternal(authUrl)`, waits for the callback (timeout: 5 minutes), returns the `code` query param or throws on timeout.
- `exchangeCode(provider, code, redirectUri)` — exchanges the code for tokens using the provider's token endpoint. Returns `OAuthToken`.

`cloudSync.ts` — `pushArchive(drive: CloudDrive, archivePath: string): Promise<SyncResult>`:
- Lists all `.md` files in `<archivePath>/conversations/` and the `archive.db`
- Calls `drive.listFiles('ai-history-migrator')` to get current remote state
- For each local file: skip if remote exists with same size and mtime; otherwise upload
- Never deletes remote files
- Returns counts

**IPC handlers:**
- `cloud:connect` → runs OAuth flow, stores token in electron-store, returns `{ accountName, quota }`
- `cloud:status` → returns stored token + account name or null
- `cloud:sync` → runs `pushArchive`, returns `SyncResult`
- `cloud:disconnect` → clears stored token

**Tests:**
- `packages/core/tests/cloud.google.test.ts` — mock googleapis; test `uploadFile` skips when size+mtime match; `listFiles` returns mapped results; `refreshToken` exchanges correctly.
- `packages/app/tests/main/oauth.test.ts` — mock `http.createServer`; test callback received returns code; timeout throws after 5 min.
- `packages/app/tests/main/cloudSync.test.ts` — mock drive; pushes new files; skips unchanged; never calls delete.

**Completion check:** `npm run build && npm test` passes.

---

### Task 2: OneDrive and Dropbox providers

**Files:**
- Create: `packages/core/src/cloud/onedrive.ts`, `packages/core/src/cloud/dropbox.ts`
- Update: `packages/core/src/cloud/index.ts` to register all three

**What to build:**

`onedrive.ts` — `OneDrive implements CloudDrive`. Use `@microsoft/microsoft-graph-client` with `@azure/msal-node`. Scope: `Files.ReadWrite.AppFolder offline_access`. Uploads to the special `/me/drive/special/approot/ai-history-migrator/` folder. Token refresh via MSAL's silent acquire.

`dropbox.ts` — `DropboxDrive implements CloudDrive`. Use `dropbox` SDK. Uploads to `/Apps/<appname>/ai-history-migrator/`. Use `filesUpload` with `mode: 'overwrite'`. Token refresh via the refresh token grant.

`cloud/index.ts` — `createDrive(provider: string, token: OAuthToken): CloudDrive` factory.

**Tests:**
- `packages/core/tests/cloud.onedrive.test.ts` — mock Graph client; upload, list, skip-on-match.
- `packages/core/tests/cloud.dropbox.test.ts` — mock Dropbox SDK; same coverage.

**Completion check:** `npm run build && npm test` passes.

---

### Task 3: Stage 4 — unlock cloud options + OAuth flow UI

**Files:**
- Update: `packages/app/src/renderer/components/stages/Stage4Archive.tsx`
- Update: `packages/app/src/renderer/state/types.ts` and `store.ts` (add `cloudProvider`, `cloudAccountName`)
- `packages/app/tests/renderer/Stage4Archive.cloud.test.tsx`

**What to build:**

Unlock the "Cloud drive" and "Both" cards in `Stage4Archive`. When selected, show a provider picker (three buttons: Google Drive, OneDrive, Dropbox) and a "Connect" button. Clicking "Connect" calls `window.api.connectCloud(provider)` → triggers OAuth flow. While connecting, show a spinner ("Opening browser…"). On success, show the account name and storage quota. On failure, show an error and a "Try again" button.

"Cloud drive only" archives exclusively to the cloud. "Both" archives locally AND to the cloud (shows both the directory picker and the provider picker).

Continue is enabled when:
- "This computer only": path chosen ✓ (unchanged)
- "Cloud drive": cloud connected ✓
- "Both": path chosen AND cloud connected ✓

Add to `RunState`: `cloudProvider: 'google' | 'onedrive' | 'dropbox' | null`, `cloudAccountName: string | null`. Add `setCloudProvider` and `setCloudAccountName` to store.

**Tests (Stage4Archive.cloud.test.tsx):**
- Cloud drive card is now selectable (not disabled)
- Selecting cloud drive shows provider picker
- Clicking Connect calls `window.api.connectCloud` with correct provider
- Shows spinner while connecting
- Shows account name on success
- Shows error + retry on failure
- Continue disabled until connected; enabled after
- Both card shows local picker AND provider picker

**Completion check:** `npm run build && npm test` passes.

---

### Task 4: Archive push sync — trigger from Stage 3 and Stage 5

**Files:**
- Update: `packages/app/src/main/importHandlers.ts` — after successful import, trigger cloud sync if connected
- Update: `packages/app/src/main/index.ts` — `package:build` handler also pushes package files if connected
- Update: `packages/app/src/renderer/components/stages/Stage3Collect.tsx` — show cloud sync status
- Update: `packages/app/src/renderer/components/stages/Stage5Wire.tsx` — show cloud sync status

**What to build:**

After `importExport` succeeds in `importHandlers.ts`: if a cloud token is stored, call `pushArchive(drive, archivePath)` and emit a progress event `{ service, status: 'syncing' }` then `{ service, status: 'synced', syncResult }` or `{ service, status: 'sync-error', message }`.

Stage3Collect shows a cloud sync row per service (below the import status row) when a cloud drive is connected: "Syncing to Google Drive…" → "Synced (12 files uploaded, 3 skipped)".

Same pattern in Stage5Wire after the package build.

**Tests:**
- `importHandlers.test.ts` (update) — when cloud token present, pushArchive is called after import; sync progress events emitted.
- `Stage3Collect.test.tsx` (update) — sync row appears and updates when cloud connected.

**Completion check:** `npm run build && npm test` passes.

---

### Task 5: Stage 3 — cloud sync folder watcher

**Files:**
- Update: `packages/app/src/main/watcher.ts` — accept optional second watch path
- Update: `packages/app/src/main/importHandlers.ts` — pass cloud sync folder when available
- Update: `packages/app/tests/main/watcher.test.ts`

**What to build:**

`startDownloadsWatcher` gains an optional `extraDirs?: string[]` parameter. It watches all provided directories with the same pattern-matching and deduplication logic.

Detect the cloud sync folder for each provider:
```ts
function cloudSyncFolder(provider: 'google' | 'onedrive' | 'dropbox'): string | null {
  const home = os.homedir();
  if (provider === 'google') return [
    path.join(home, 'Google Drive', 'My Drive'),
    path.join(home, 'Google Drive'),
    path.join(home, 'Drive'),
  ].find(fs.existsSync) ?? null;
  if (provider === 'onedrive') return [
    path.join(home, 'OneDrive'),
  ].find(fs.existsSync) ?? null;
  if (provider === 'dropbox') return [
    path.join(home, 'Dropbox'),
  ].find(fs.existsSync) ?? null;
  return null;
}
```

When `import:start` is called, detect the cloud sync folder for the connected provider and add it to the watcher's directories.

**Tests:**
- Watcher emits for a matching file in the extra directory.
- `cloudSyncFolder` returns null when neither path exists (mock `fs.existsSync`).

**Completion check:** `npm run build && npm test` passes.

---

### Task 6: AI summarizer providers

**Files:**
- Update: `packages/core/src/plan/summarize.ts` — implement three real providers
- Create: `packages/core/tests/summarize.test.ts` (update existing if present)

**What to build:**

The existing `summarize.ts` has a `Summarizer` interface and an extractive fallback. Add three real implementations:

```ts
export interface Summarizer {
  provider: 'anthropic' | 'openai' | 'google' | 'extractive';
  summarize(conversation: Conversation): Promise<string>;
}
```

`AnthropicSummarizer` — uses `@anthropic-ai/sdk`. Model: `claude-haiku-4-5-20251001` (fast, cheap). Prompt: "Summarize this conversation in one paragraph (under 400 words), listing 3–5 key decisions or facts and any open items." `max_tokens: 500`. On any error, throws `SummarizerError`.

`OpenAISummarizer` — uses `openai`. Model: `gpt-4o-mini`. Same prompt. On any error, throws `SummarizerError`.

`GoogleSummarizer` — uses `@google/generative-ai`. Model: `gemini-2.0-flash`. Same prompt. On any error, throws `SummarizerError`.

`createSummarizer(provider, apiKey): Summarizer` factory.

The `starters.ts` caller in core already calls `summarize()` and falls back on error — verify that remains true.

**Tests (`summarize.test.ts`):**
- Mock each SDK client; test the prompt is sent correctly and the result returned.
- Any SDK error → `SummarizerError` thrown (not raw SDK error).
- `createSummarizer('extractive', '')` returns the extractive fallback (no API key needed).

**Completion check:** `npm run build && npm test` passes.

---

### Task 7: API key settings UI + consent screen

**Files:**
- Create: `packages/app/src/renderer/components/settings/ApiKeySettings.tsx`
- Create: `packages/app/src/renderer/components/settings/ConsentScreen.tsx`
- Update: `packages/app/src/renderer/App.tsx` — add a settings icon/button in the header that opens a settings panel
- Update: `packages/app/src/main/index.ts` — IPC handlers for `settings:get`, `settings:set`, `settings:clear`
- Update: preload + env.d.ts
- `packages/app/tests/renderer/ApiKeySettings.test.tsx`

**What to build:**

`ApiKeySettings.tsx` — a panel showing three rows (Anthropic, OpenAI, Google). Each row has:
- Provider name + logo
- A password input for the API key (masked)
- "Save" button — calls `window.api.setApiKey(provider, key)`. On save, if no prior consent for this provider, opens `ConsentScreen`.
- "Remove" button — calls `window.api.clearApiKey(provider)`. Clears consent flag.
- Status: "Not set", "Set (last 4: …xxxx)", or "Connected ✓" after a test call.

`ConsentScreen.tsx` — a modal overlay. Text: "To generate summaries, [Provider] will receive the content of your pinned threads. Your other conversations are not sent. Do you agree?" Two buttons: "I agree — enable summaries" (calls `window.api.setConsent(provider, true)`), "Cancel" (clears the key). One-time: once consented, never shown again for that provider unless the key is cleared.

**IPC handlers:**
- `settings:get` → returns `{ [provider]: { keySet: boolean; lastFour: string | null; consented: boolean } }`
- `settings:set` → stores encrypted API key in electron-store
- `settings:clear` → removes key + consent flag
- `settings:consent` → sets consent flag for provider

**Tests (ApiKeySettings.test.tsx):**
- Renders three provider rows
- Saving a key calls `setApiKey` and shows ConsentScreen if not yet consented
- ConsentScreen "I agree" calls `setConsent` and dismisses
- ConsentScreen "Cancel" clears the key
- Removing a key calls `clearApiKey`
- Shows "last 4" chars of set key; "Not set" when absent

**Completion check:** `npm run build && npm test` passes.

---

### Task 8: Wire summaries into packaging + settings button in header

**Files:**
- Update: `packages/app/src/main/index.ts` — `package:build` handler uses AI summarizer if key+consent present
- Update: `packages/app/src/renderer/App.tsx` — settings icon opens `ApiKeySettings` panel
- `packages/app/tests/main/packageBuild.test.ts` (new or update)

**What to build:**

In the `package:build` IPC handler: before calling `writePackage`, check if any API key+consent is stored. If yes, create the matching `Summarizer` and pass it to `writePackage` (the core function already accepts a `Summarizer` option — verify in source). If the summarizer throws, log the error and fall back to extractive (never surface to user as a blocking error — just a warning in the result).

In `App.tsx`: add a small settings gear icon (⚙) in the frameless header drag area (non-draggable region). Clicking opens a right-side slide-in panel containing `<ApiKeySettings />`. An "×" closes it.

**Tests:**
- When API key + consent present, `package:build` creates the right summarizer and passes it to `writePackage`.
- When summarizer throws, `package:build` falls back to extractive and includes a warning in the result.
- Settings panel opens and closes from the header button.

**Completion check:** `npm run build && npm test` passes (all prior tests still green).
