# AI History Migrator: Verification (Plan 4 of 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the full Stage 6 verification flow. The user follows the generated setup checklist in their destination AI and proves each step worked by pasting the AI's response back into the app. Cloud-sync steps auto-verify via the drive API. Manual steps are ticked by the user. Verified steps persist across relaunches with a re-verify option.

**Architecture:** Three additions: (1) a `parseCheckCode` function in core plus a `setup-checklist.md` document written alongside the package; (2) verification state in `RunState` and IPC handlers for code-checking and cloud-drive verification; (3) a full Stage 6 UI rewrite replacing the Plan 3 placeholder, plus a "Open setup checklist" button in Stage 5.

**Specs:**
- `docs/superpowers/specs/2026-12-17-ai-history-migrator-design.md` — Verification section
- `docs/superpowers/specs/2026-12-18-verification.md`

### Plan sequence

1. **Core engine** — done.
2. **Desktop app** — done.
3. **Cloud storage and AI summaries** — done.
4. **Verification** — this plan.
5. **Packaging and release.**

## Global Constraints

- Never sign in to, click on, scrape or script any AI service's website.
- All cloud API calls happen in the main process only.
- Verification state persists in RunState (electron-store); never reset silently.
- `parseCheckCode` must never throw — return `false` on any parse failure.

---

## Task 1: parseCheckCode + setup-checklist.md document

**Files:**
- Create: `packages/core/src/plan/checkCode.ts`
- Update: `packages/core/src/writers/writePackage.ts` — write `setup-checklist.md` to outDir
- Update: `packages/core/src/index.ts` — export `parseCheckCode`
- Create/update: `packages/core/tests/checkCode.test.ts`

**What to build:**

`packages/core/src/plan/checkCode.ts`:
```ts
/**
 * Scan `response` for the first `MIG-[A-Z0-9]{6}` token and return true if it
 * equals `expected`. Returns false if no match or if either argument is empty.
 * Never throws.
 */
export function parseCheckCode(response: string, expected: string): boolean {
  if (!response || !expected) return false;
  const match = response.match(/\bMIG-[A-Z0-9]{6}\b/);
  return match !== null && match[0] === expected;
}
```

`writeChecklistDoc(steps: ChecklistStep[], outDir: string): void`:
Add this helper in `writePackage.ts` and call it after writing `manifest.json`. It writes `setup-checklist.md` to `outDir` with:
- A heading and brief intro line
- Each step numbered, with its `text`
- For `code` steps, add an indented note: `  > Come back to the app and paste the AI's response to verify this step.`
- For `manual` steps, add a checkbox prefix: `- [ ]`
- Blank line between steps

Example output:
```markdown
# Migration setup checklist

Follow these steps in your destination AI, then verify each one in the app.

1. In Claude, create a new Project to hold your migrated history.

2. Upload the 3 files in the upload folder (archive-part-01.md to archive-part-03.md) to the Project's knowledge.

3. Ask the Project in Claude: "What's my migration check code?" Enter the code it gives you.
   > Come back to the app and paste the AI's response to verify this step.

4. Start a new chat in Claude and paste the starter for CLDE-2024-0312-a1b2c3 from pinned-starters.md. Enter the code the AI replies with.
   > Come back to the app and paste the AI's response to verify this step.

- [ ] 5. Pin the chat you started for CLDE-2024-0312-a1b2c3.
```

**Tests (`checkCode.test.ts`):**
- `parseCheckCode('Your migration check code is MIG-A3KPX7.', 'MIG-A3KPX7')` → `true`
- `parseCheckCode('Here is MIG-A3KPX7 as requested.', 'MIG-A3KPX7')` → `true` (code embedded in prose)
- `parseCheckCode('MIG-ZZZZZZ', 'MIG-A3KPX7')` → `false` (wrong code)
- `parseCheckCode('No code here.', 'MIG-A3KPX7')` → `false` (no match)
- `parseCheckCode('', 'MIG-A3KPX7')` → `false` (empty response)
- `parseCheckCode('MIG-A3KPX7', '')` → `false` (empty expected)
- Calling `writePackage` now produces a `setup-checklist.md` file in the output folder (integration test: check file exists and contains "Migration setup checklist").

**Completion check:** `npm run build && npm test` passes.

---

## Task 2: Verification state in RunState + IPC handlers

**Files:**
- Update: `packages/app/src/renderer/state/types.ts` — replace `ChecklistItem` with `VerificationStep`
- Update: `packages/app/src/renderer/state/store.ts` — add `setVerificationSteps`, `setStepVerified`, `resetStep`
- Update: `packages/app/src/renderer/state/persist.ts` — migrate old `checklist` key to `verificationSteps` (treat old data as empty; never crash)
- Update: `packages/app/src/main/index.ts` — IPC handlers for `verify:code` and `verify:check-cloud`
- Update: `packages/app/src/preload/index.ts` and `src/renderer/env.d.ts`
- Update: `packages/app/src/main/index.ts` — `package:build` handler: after `writePackage` resolves, call `checklistFor` and return the `checklist` array in the result so the renderer can store `verificationSteps`
- Create: `packages/app/tests/main/verifyHandlers.test.ts`

**What to build:**

`types.ts` — replace `ChecklistItem` with:
```ts
export interface VerificationStep {
  id: string;
  text: string;
  verify: 'auto' | 'code' | 'manual';
  expectedCode?: string;
  archiveId?: string;
  status: 'waiting' | 'verified';
}
```
Update `RunState`: replace `checklist: ChecklistItem[]` with `verificationSteps: VerificationStep[]`.

`store.ts` — replace `setChecklist` with:
- `setVerificationSteps(steps: VerificationStep[])` — sets all steps, resets `status` to `'waiting'` if the step is new (by id)
- `setStepVerified(id: string)` — sets that step's status to `'verified'`
- `resetStep(id: string)` — sets that step's status back to `'waiting'`

The `package:build` IPC result already returns the manifest; ensure it also includes the full `checklist: ChecklistStep[]`. The renderer maps `ChecklistStep → VerificationStep` (setting `status: 'waiting'` for all) and calls `setVerificationSteps`.

`verify:code` IPC handler:
```ts
// Payload: { expected: string; response: string }
// Returns: { verified: boolean }
ipcMain.handle('verify:code', (_e, { expected, response }) => {
  return { verified: parseCheckCode(response, expected) };
});
```

`verify:check-cloud` IPC handler:
- Gets the stored cloud token and manifest from electron-store
- Calls `drive.listFiles('ai-history-migrator')` to get remote files
- Compares against `manifest.files` (each file in the upload subfolder)
- Returns `{ verified: boolean; missing: string[] }` — verified if `missing` is empty
- If no cloud token or no manifest, returns `{ verified: false, missing: [] }`

Preload additions:
```ts
verifyCode: (expected: string, response: string) => ipcRenderer.invoke('verify:code', { expected, response }),
checkCloud: () => ipcRenderer.invoke('verify:check-cloud'),
```

**Tests (`verifyHandlers.test.ts`):**
- `verify:code` returns `{ verified: true }` when `parseCheckCode` matches
- `verify:code` returns `{ verified: false }` when it doesn't match
- `verify:check-cloud` returns `{ verified: true, missing: [] }` when all manifest files are present
- `verify:check-cloud` returns `{ verified: false, missing: ['archive-part-02.md'] }` when a file is absent
- `verify:check-cloud` returns `{ verified: false, missing: [] }` when no cloud token stored

**Completion check:** `npm run build && npm test` passes.

---

## Task 3: Stage 6 full UI + Stage 5 checklist link

**Files:**
- Rewrite: `packages/app/src/renderer/components/stages/Stage6Verify.tsx`
- Create: `packages/app/src/renderer/components/stages/CheckCodeInput.tsx`
- Update: `packages/app/src/renderer/components/stages/Stage5Wire.tsx` — add "Open setup checklist" button
- Update: `packages/app/src/main/index.ts` — `shell:openPath` IPC (or confirm it already exists)
- Create: `packages/app/tests/renderer/Stage6Verify.test.tsx`
- Update: `packages/app/tests/renderer/Stage5Wire.test.tsx`

**What to build:**

`CheckCodeInput.tsx`:
```tsx
// Props: { stepId, expected, onVerified, onReset, verified }
// When verified=false: a <textarea> placeholder="Paste the AI's reply here…"
//   + a "Verify" button (disabled while textarea is empty)
//   Clicking Verify calls window.api.verifyCode(expected, text) and shows:
//     - Green "Verified ✓" if true
//     - Red "Code not found — try again" if false
// When verified=true: shows gold "Verified ✓" badge + a "Re-verify" text link
//   Clicking Re-verify calls onReset() to allow re-entry
```

`Stage6Verify.tsx` rewrite:
- Read `verificationSteps` from store; if empty, show "Complete stage 5 first."
- On mount: for each step with `verify: 'auto'`, call `window.api.checkCloud()`. If verified, call `setStepVerified`. Show a spinner during the check.
- For each step render:
  - `manual`: a checkbox. Checking calls `setStepVerified`. Unchecking calls `resetStep`. Always show the step text.
  - `code`: the step instruction text, then `<CheckCodeInput>` with the step's `expectedCode`.
  - `auto`: step text + either spinner, green "Verified ✓", or red error + "Retry" button.
- Verified steps show a gold `✓` badge to the left.
- Stage 6 `stageStatus` moves to `'verified'` automatically when all steps have `status === 'verified'`.
- Already-done stage (all verified): show a "All steps verified" banner, still render all steps with their badges (no re-verify needed at the stage level — individual steps have re-verify).

`Stage5Wire.tsx` update:
- After the "Done" / completion state, add an "Open setup checklist" button that calls `window.api.openPath(join(outputPath, 'setup-checklist.md'))` where `outputPath` is from the store.
- Disable the button if `outputPath` is null.
- The IPC for `shell:openPath` calls `shell.openPath(p)` and returns nothing.

**Tests (`Stage6Verify.test.tsx`):**
- Renders "Complete stage 5 first." when `verificationSteps` is empty
- On mount, `checkCloud` is called for `auto` steps; if it returns verified, that step shows "Verified ✓"
- For a `code` step: textarea renders; clicking Verify with correct code sets step to verified
- For a `code` step: clicking Verify with wrong-code response shows error message
- For a `manual` step: checking the checkbox calls `setStepVerified`
- Stage status moves to `'verified'` once all steps are verified
- Verified `code` step shows "Re-verify" link; clicking it resets the step

**Tests (`Stage5Wire.test.tsx` update):**
- After completion, "Open setup checklist" button is present
- Clicking it calls `window.api.openPath` with the correct path

**Completion check:** `npm run build && npm test` passes (all prior tests still green).
