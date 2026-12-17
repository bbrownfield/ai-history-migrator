# AI History Migrator: Desktop App (Plan 2 of 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Electron desktop app wrapping `packages/core` that walks the user through all six migration stages from one dashboard — service selection, export requests, import, archive location, destination wiring, and verification — with no passwords ever seen by the app.

**Architecture:** Electron main process manages the window, IPC, Downloads-folder watcher, and calls into `packages/core`. A React renderer draws the two-column dashboard (sidebar + active-stage panel). State is persisted with `electron-store` (dashboard state only; archive is managed by core). Services are registered as plug-ins so adding one later needs no UI changes.

**Tech Stack:** Electron 33, TypeScript 5 (strict, ESM via electron-vite), React 18, Tailwind CSS 4, Zustand, electron-store 10, Vitest (renderer: happy-dom; main: node), `@testing-library/react`.

**Specs:**
- `docs/superpowers/specs/2026-12-17-ai-history-migrator-design.md`
- `docs/superpowers/specs/2026-12-17-desktop-app-dashboard.md`

### Plan sequence

1. **Core engine** — done, merged.
2. **Desktop app** — this plan.
3. **Cloud storage and AI summaries.**
4. **Verification.**
5. **Packaging and release.**

## Global Constraints

- Never sign in to, click on, scrape or script any AI service's website.
- Never read, request or store AI-service passwords.
- The app opens export pages in the user's **default system browser** via `shell.openExternal`. It does not embed a browser or intercept credentials.
- Dashboard state and archive state are stored separately. "Start over" resets dashboard state only; it never touches the archive.
- All `packages/core` calls happen in the main process (Node access to filesystem); results are sent to the renderer over IPC.
- Minimum window: 900 × 600 px. Custom frameless window with drag-handle header.

## Review Focus

1. **IPC surface:** renderer never gets raw filesystem access; all file operations go through typed IPC handlers in main.
2. **Stage 2 / 5 "your turn" amber treatment:** visually distinct from automated stages; action buttons are bold and copy is plain English.
3. **Continue vs start over on re-launch:** correct stage is resumed; archive is untouched by start-over.
4. **Service registry:** adding a fourth service to the registry is the only change needed to make it appear in the picker and sidebar badge.
5. **Downloads watcher:** fires for each service independently; multiple exports can arrive and be imported in any order.

---

## File structure

```
packages/app/
  package.json
  tsconfig.json
  electron.vite.config.ts
  src/
    main/
      index.ts               window creation, app lifecycle
      ipc.ts                 all IPC handlers (typed)
      watcher.ts             Downloads-folder watcher per service
    preload/
      index.ts               contextBridge — typed API only, no raw Node
    renderer/
      index.html
      index.tsx
      App.tsx                root: sidebar + panel layout
      services/
        registry.ts          ServiceDefinition interface + register()
        chatgpt.ts
        claude.ts
        gemini.ts
        index.ts             registers all three; re-exports registry
      components/
        Sidebar.tsx           six stage rows + service badge on stage 1
        StatusCircle.tsx      gray / spinner / green / gold states
        ServiceBadge.tsx      logo row from registry
        StagePanel.tsx        routes to the right stage component
        stages/
          Stage1Choose.tsx    service picker (sources + destination)
          Stage2Export.tsx    your-turn amber — opens export URLs
          Stage3Collect.tsx   per-service import progress
          Stage4Archive.tsx   location picker with pros/cons
          Stage5Wire.tsx      your-turn amber — checklist
          Stage6Verify.tsx    per-step verified/done/waiting
        shared/
          YourTurnCard.tsx    amber wrapper used by stages 2 and 5
          ActionButton.tsx
      state/
        store.ts             Zustand store (UI state only)
        persist.ts           electron-store bridge (persists store)
        types.ts             StageStatus, RunState, ServiceChoice
  tests/
    main/
      watcher.test.ts
      ipc.test.ts
    renderer/
      Sidebar.test.tsx
      StatusCircle.test.tsx
      ServiceBadge.test.tsx
      Stage1Choose.test.tsx
      Stage2Export.test.tsx
      Stage3Collect.test.tsx
      Stage4Archive.test.tsx
      Stage5Wire.test.tsx
      store.test.ts
```

---

### Task 1: Electron workspace and frameless window

**Files:**
- Create: `packages/app/package.json`, `packages/app/tsconfig.json`, `packages/app/electron.vite.config.ts`
- Create: `packages/app/src/main/index.ts`, `packages/app/src/preload/index.ts`
- Create: `packages/app/src/renderer/index.html`, `packages/app/src/renderer/index.tsx`, `packages/app/src/renderer/App.tsx`
- Update: root `package.json` to add `packages/app` to workspaces

**What to build:**

`packages/app/package.json` — Electron 33, electron-vite, React 18, Tailwind 4, Zustand, electron-store 10, `@testing-library/react`, vitest. Dev script: `electron-vite dev`. Build: `electron-vite build`. Test: `vitest`.

`src/main/index.ts` — Create a `BrowserWindow` (900 × 600 min, `frame: false`, `titleBarStyle: 'hidden'`). Load the vite dev server URL in dev, the built `index.html` in prod. No `nodeIntegration`; use the preload.

`src/preload/index.ts` — Empty `contextBridge.exposeInMainWorld('api', {})` placeholder. Will be filled in later tasks.

`src/renderer/App.tsx` — Frameless header div with `-webkit-app-region: drag` and 40 px height. Below: placeholder text "Dashboard coming in Task 2." Tailwind classes throughout.

**Tests (`tests/renderer/`):**
- `App.test.tsx` — renders without throwing; header element has the drag class.

**Completion check:** `npm run dev` (in `packages/app`) opens a window with the drag header and placeholder text. `npm test` passes.

---

### Task 2: Service registry and Sidebar skeleton

**Files:**
- Create: `src/renderer/services/registry.ts`, `src/renderer/services/chatgpt.ts`, `src/renderer/services/claude.ts`, `src/renderer/services/gemini.ts`, `src/renderer/services/index.ts`
- Create: `src/renderer/state/types.ts`
- Create: `src/renderer/components/StatusCircle.tsx`, `src/renderer/components/ServiceBadge.tsx`, `src/renderer/components/Sidebar.tsx`
- Update: `App.tsx` to render `<Sidebar>`

**What to build:**

`registry.ts`:
```ts
export interface ServiceDefinition {
  id: string;          // 'chatgpt' | 'claude' | 'gemini' | …
  name: string;
  logoUrl: string;     // path to bundled SVG asset
  exportUrl: string;   // opened in system browser at stage 2
}
const services = new Map<string, ServiceDefinition>();
export function register(def: ServiceDefinition) { services.set(def.id, def); }
export function all(): ServiceDefinition[] { return [...services.values()]; }
export function get(id: string): ServiceDefinition | undefined { return services.get(id); }
```

`chatgpt.ts`, `claude.ts`, `gemini.ts` — each calls `register({ id, name, logoUrl, exportUrl })`.

`services/index.ts` — imports all three files (side-effect registrations), re-exports `registry.ts`.

`state/types.ts`:
```ts
export type StageStatus = 'waiting' | 'in-progress' | 'done' | 'verified';
export interface RunState {
  stageStatuses: Record<1|2|3|4|5|6, StageStatus>;
  activeStage: 1|2|3|4|5|6;
  chosenSources: string[];   // service IDs
  chosenDest: string | null;
  archivePath: string | null;
}
```

`StatusCircle.tsx` — `props: { stage: number; status: StageStatus }`. Gray circle for waiting, spinning ring for in-progress, green checkmark for done, gold badge for verified. Pure Tailwind; no image assets.

`ServiceBadge.tsx` — `props: { serviceIds: string[] }`. Renders a row of service logo `<img>` elements from the registry.

`Sidebar.tsx` — renders six rows. Each row: `<StatusCircle>` + stage name. Row 1 also renders `<ServiceBadge serviceIds={chosenSources.concat(chosenDest ?? [])} />` below the name. Clicking a row sets `activeStage` in store (only allowed for stages already reached).

**Tests:**
- `StatusCircle.test.tsx` — renders correct element for each of the four states.
- `ServiceBadge.test.tsx` — renders one img per service ID; unknown ID renders nothing.
- `Sidebar.test.tsx` — renders six rows; stage 1 shows service badge; clicking a done stage changes active stage; clicking a waiting stage does not.

**Completion check:** Sidebar visible in running app with six rows and correct status marks.

---

### Task 3: Zustand store + electron-store persistence

**Files:**
- Create: `src/renderer/state/store.ts`, `src/renderer/state/persist.ts`
- Create: `tests/renderer/store.test.ts`

**What to build:**

`store.ts` — Zustand store holding `RunState`. Actions: `setActiveStage`, `setStageStatus`, `setChosenSources`, `setChosenDest`, `setArchivePath`, `resetDashboard` (resets all fields to initial values, never touches archive).

`persist.ts` — On store change, write `RunState` to `electron-store`. On app load, read it back and hydrate the store. Exposes `loadPersistedState(): RunState | null`.

The main process exposes two IPC channels through the preload:
- `state:load` → returns persisted `RunState | null`
- `state:save` → accepts `RunState`, writes to electron-store

Update `preload/index.ts` to expose `api.loadState()` and `api.saveState(state)`.

Update `main/index.ts` with IPC handlers for `state:load` and `state:save`.

**Re-launch behaviour:** On app start, `persist.ts` calls `api.loadState()`. If a state exists and no stage is fully done yet, it resumes (sets `activeStage` to last incomplete stage). If the user clicks "Start over", `resetDashboard()` is called and `api.saveState(initialState)` is called — archive is untouched.

**Tests:**
- `store.test.ts` — `resetDashboard` returns all stages to `waiting` and `activeStage` to 1; `setStageStatus` updates the correct stage; `setChosenSources` replaces the array.
- `ipc.test.ts` (in `tests/main/`) — mock electron-store; `state:load` returns stored value; `state:save` writes it.

**Completion check:** Closing and re-opening the app restores the last active stage. "Start over" (call `resetDashboard` from DevTools console) resets to stage 1.

---

### Task 4: StagePanel + Stage 1 — Choose services

**Files:**
- Create: `src/renderer/components/StagePanel.tsx`
- Create: `src/renderer/components/stages/Stage1Choose.tsx`
- Update: `App.tsx` to render `<Sidebar>` + `<StagePanel>` side by side
- Create: `tests/renderer/Stage1Choose.test.tsx`

**What to build:**

`StagePanel.tsx` — reads `activeStage` from store, renders the matching `Stage<N>` component.

`Stage1Choose.tsx`:
- Heading: "Choose your services"
- Two sections: "Where is your history?" (checkboxes, one per registered service, multi-select) and "Where are you moving to?" (radio buttons, one per service, single-select).
- A service cannot be both source and destination at the same time (radio selection clears that service from sources and vice-versa).
- "Continue" button enabled when at least one source is chosen and a destination is chosen. On click: saves choices to store, sets stage 1 to `done`, advances `activeStage` to 2.
- If returning (stage 1 already `done`): shows current choices read-only with an "Edit" button that resets stage 1 to `in-progress` and clears stages 2–6 back to `waiting`.

**Tests (`Stage1Choose.test.tsx`):**
- Renders all registered services as options.
- Disallows choosing the same service as both source and destination.
- "Continue" is disabled with no selection; enabled with valid selection.
- Clicking "Continue" sets stage 1 done and activeStage to 2.
- In read-only mode, "Edit" re-opens selection.

**Completion check:** Stage 1 panel functional; choosing services and clicking Continue advances sidebar to stage 2.

---

### Task 5: Stage 2 — Request exports ("your turn", amber)

**Files:**
- Create: `src/renderer/components/shared/YourTurnCard.tsx`, `src/renderer/components/shared/ActionButton.tsx`
- Create: `src/renderer/components/stages/Stage2Export.tsx`
- Update: `preload/index.ts` and `main/ipc.ts` to expose `api.openExternal(url)`
- Create: `tests/renderer/Stage2Export.test.tsx`

**What to build:**

`YourTurnCard.tsx` — amber-background card (`bg-amber-50 border-amber-300`). Accepts `title`, `description`, and `children`. Used by stages 2 and 5 only.

`ActionButton.tsx` — bold primary button. Variant prop: `'default'` (blue) | `'amber'` (amber, used inside `YourTurnCard`).

`Stage2Export.tsx`:
- Renders inside a `<YourTurnCard>`.
- For each chosen source service: show the service name and logo, a plain-English instruction ("Sign in and press Export — we'll detect the file when it arrives"), and an `<ActionButton variant="amber">` labelled "Open [Service] export page". Clicking calls `api.openExternal(service.exportUrl)`.
- After clicking, that service's row shows "Waiting for export…" with a spinner. This state is local (not persisted) — if the app is closed, the user can click again.
- Stage 2 advances to `done` automatically when all services have reported `received` (wired up in Task 6). Until then it stays `in-progress`.
- If returning (all received): shows "All exports received" summary read-only.

`main/ipc.ts` — handler for `open-external`: calls `shell.openExternal(url)`. Validate that url starts with `https://` before opening.

**Tests:**
- `Stage2Export.test.tsx` — renders one action button per chosen source; button click triggers `api.openExternal` with the correct URL; unknown URL rejected (not called with `http://`).

**Completion check:** Clicking "Open ChatGPT export page" opens the browser. Amber card is visually distinct from other stages in the running app.

---

### Task 6: Downloads watcher + Stage 3 — Collect and import

**Files:**
- Create: `src/main/watcher.ts`
- Update: `src/main/ipc.ts` with import handlers
- Update: `src/preload/index.ts` to expose `api.startWatching(archivePath)`, `api.onImportProgress(cb)`
- Create: `src/renderer/components/stages/Stage3Collect.tsx`
- Create: `tests/main/watcher.test.ts`, `tests/renderer/Stage3Collect.test.tsx`

**What to build:**

`watcher.ts` — watches `~/Downloads` (resolved at runtime) using `fs.watch` or `chokidar` (add as dependency). When a new file appears that matches a known export pattern (`.zip` for ChatGPT and Claude; a folder named `Takeout*` for Gemini), detect which service it belongs to with `detectReader` from `packages/core`, and emit an event `{ service, filePath }`. Deduplicates by file path so the same file does not trigger twice.

`ipc.ts` import handler:
- On `import:start`: starts the watcher. As each export is detected, calls `importExport` from `packages/core` with the archive path, emits progress events back to renderer via `webContents.send('import:progress', { service, status, counts })`.
- Status values: `'waiting' | 'received' | 'importing' | 'done' | 'error'`.

`Stage3Collect.tsx`:
- For each chosen source service: a row showing service name + logo + current status (waiting / received / importing with spinner / done with count / error with message).
- Once all services are `done`: "Continue" button advances to stage 4 and marks stage 3 `done`.
- If returning (all done): shows import summary (counts) read-only.

**Tests:**
- `watcher.test.ts` — watcher emits event when a `.zip` file appears in the watched folder; does not re-emit for the same file; ignores unrelated files.
- `Stage3Collect.test.tsx` — renders one row per source; row updates to spinner on `importing`; "Continue" only enabled when all done.

**Completion check:** Dropping a copy of a test export ZIP into `~/Downloads` while stage 3 is active causes the row to progress to `done`.

---

### Task 7: Stage 4 — Choose archive location

**Files:**
- Create: `src/renderer/components/stages/Stage4Archive.tsx`
- Update: `preload/index.ts`, `main/ipc.ts` for `dialog:openDirectory`
- Create: `tests/renderer/Stage4Archive.test.tsx`

**What to build:**

`Stage4Archive.tsx`:
- Three options as cards (radio-group): **This computer only**, **Cloud drive** (greyed out, labelled "Coming in Plan 3"), **Both** (greyed out, labelled "Coming in Plan 3"). Only "This computer only" is selectable in Plan 2.
- Each card shows a pros/cons list (2–3 bullet points each). Example for "This computer only": pros — fast, private, no account needed; cons — only accessible from this machine, no automatic backup.
- Selecting "This computer only" shows a directory-picker button. Clicking calls `api.openDirectory()` → `dialog.showOpenDialog`. Chosen path is stored in state.
- "Continue" enabled when a path is chosen. On click: writes `archivePath` to store, marks stage 4 `done`, advances to stage 5.

**Tests:**
- `Stage4Archive.test.tsx` — three cards render; cloud options are disabled; selecting local shows path picker; Continue disabled until path chosen.

**Completion check:** Picking a folder and clicking Continue persists the path and advances to stage 5.

---

### Task 8: Stage 5 — Wire up destination ("your turn", amber)

**Files:**
- Create: `src/renderer/components/stages/Stage5Wire.tsx`
- Update: `preload/index.ts`, `main/ipc.ts` with `package:build` handler
- Create: `tests/renderer/Stage5Wire.test.tsx`

**What to build:**

`main/ipc.ts` — `package:build` handler: calls `writePackage` from `packages/core` with the archive path and destination service. Returns the output folder path and checklist steps.

`Stage5Wire.tsx`:
- Rendered inside `<YourTurnCard>`.
- On mount (or on entering stage 5), triggers `api.buildPackage({ archivePath, dest })` over IPC. Shows a spinner ("Preparing your files…") while it runs.
- On success: shows the generated checklist. Each checklist item is a row: a checkbox the user ticks, plus the step text (e.g., "Create a new Project in Claude named 'My History'", "Upload these 3 files", etc.). The checklist text comes from `packages/core`'s `writePackage` output unchanged.
- A "Continue" button (amber `ActionButton`) is enabled when every checklist item is ticked. On click: marks stage 5 `done`, advances to stage 6.
- An "Open output folder" link calls `api.openExternal('file://' + outputPath)` to open the folder in Finder/Explorer.

**Tests:**
- `Stage5Wire.test.tsx` — spinner shown during build; checklist renders after; Continue disabled until all items checked; "Open output folder" calls openExternal.

**Completion check:** Stage 5 runs `writePackage`, shows checklist inside amber card, Continue enabled after all items ticked.

---

### Task 9: Stage 6 — Verify

**Files:**
- Create: `src/renderer/components/stages/Stage6Verify.tsx`
- Create: `tests/renderer/Stage6Verify.test.tsx`

**What to build:**

Stage 6 is the Plan 2 version — no live check codes yet (those come in Plan 4). It shows the same checklist items from stage 5, now as a "did it work?" summary with three states per item: waiting, done (user ticked), verified (Plan 4 auto-check, greyed out for now).

`Stage6Verify.tsx`:
- Renders each checklist step with its current state.
- Items that were ticked in stage 5 start as `done`.
- Rows that will be auto-verified in Plan 4 show a "Verification coming in Plan 4" label instead of a manual checkbox.
- A "Done" button appears when all manually-verifiable steps are `done`. Clicking marks stage 6 `done`.
- Stage 6 never reaches `verified` in Plan 2 (that requires check codes from Plan 4).

**Tests:**
- `Stage6Verify.test.tsx` — items ticked in stage 5 appear as done; Plan 4 items show placeholder label; Done button enabled when all manual items done.

**Completion check:** Walking through all six stages reaches a "Done" state on the dashboard.

---

### Task 10: Polish, re-launch UX, and integration smoke test

**Files:**
- Update: `App.tsx` — re-launch screen ("Welcome back" / "Start over" / "Continue")
- Update: `Sidebar.tsx` — active stage highlighted; completed stages show correct marks
- Create: `tests/renderer/relaunch.test.tsx`

**What to build:**

Re-launch screen: if persisted state exists and `activeStage > 1`, show a full-panel "Welcome back" screen before the dashboard. Two buttons: **Continue** (resumes at `activeStage`) and **Start over** (calls `resetDashboard()`, saves initial state, goes to stage 1). Copy under "Start over": "Your archive is kept. Only the dashboard progress is reset."

Sidebar polish:
- Active stage row gets a left accent bar (2 px, blue).
- Completed stages have the green circle; the user can click back to any completed stage to review it (read-only).
- Current stage shows a subtle background highlight.

Header bar: app name "AI History Migrator" in the drag region, left-aligned. Right side: a small window-controls area (close / minimise) using Electron's `ipcRenderer`-triggered `win.close()` / `win.minimize()` — only on Windows/Linux; on Mac the native traffic lights are kept.

**Tests:**
- `relaunch.test.tsx` — "Welcome back" renders when persisted state has activeStage > 1; "Start over" clears state; "Continue" preserves it.

**Completion check:** Full end-to-end walkthrough from stage 1 to stage 6 in the running app. Close and reopen: "Welcome back" screen appears with correct stage. "Start over" resets. Window controls work on all three platforms (manual check).
