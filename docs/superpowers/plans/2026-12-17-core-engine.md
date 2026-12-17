# AI History Migrator: Core Engine Implementation Plan (Plan 1 of 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested TypeScript library and command-line tool that imports ChatGPT, Claude and Gemini exports into one merged archive and produces an upload package for any of the three as a destination.

**Architecture:** Readers (one per service) turn an export into shared `Conversation` records. `ArchiveStore` keeps them in SQLite plus one Markdown file each, de-duplicating across runs. A planner fits the archive into a destination's limits (pinned first, then newest, longer threads first within a month, summaries for the rest), and a writer per destination emits upload files, pinned starters, a memory text and a checklist with check codes. Everything here is UI-free so the Electron app (Plan 2) wraps it.

**Tech Stack:** Node 22, TypeScript 5 (strict, ESM), npm workspaces, vitest, better-sqlite3, yauzl (streamed ZIP reading), html-to-text, commander.

**Spec:** `docs/superpowers/specs/2026-12-17-ai-history-migrator-design.md`

### Plan sequence (this file is Plan 1)

1. **Core engine** (this plan): readers, archive, planner, starters, writers, CLI.
2. **Desktop app:** Electron shell, six-stage dashboard, opening export pages in the user's browser, Downloads-folder watcher, pinned-thread picker, archive-location choice with pros and cons.
3. **Cloud storage and AI summaries:** Google Drive (files-created-by-app permission only), OneDrive, Dropbox sync of the archive; optional AI summarizers using the user's API key, with a consent screen naming the service.
4. **Verification:** dashboard states (waiting, done, verified), check-code entry, drive checksum checks.
5. **Packaging and release:** signed installers for Mac, Windows and Linux, automatic updates, guided first run.

## Global Constraints

- Never sign in to, click on, scrape or script any AI service's website. Input is official export files only.
- Never read, request or store AI-service passwords.
- Nothing in this plan makes a network call. History leaves the machine only in later plans, to the user's chosen storage, destination AI, or consented summarizer.
- Never lose or silently alter a conversation: raw export files are copied unchanged into `<archive>/raw/`; every skipped item produces a warning.
- Archive = SQLite database `<archive>/archive.db` plus `<archive>/conversations/<archiveId>.md` per conversation.
- Archive ID format: `<PREFIX>-<YYYY>-<MMDD>-<6 hex>` from the conversation's creation date (UTC) and the first 6 hex chars of sha256(`<service>:<originalId>`). Prefixes: chatgpt `CGPT`, claude `CLDE`, gemini `GEMI`. Example: `CGPT-2024-0312-a1b2c3`.
- Re-runs match by (source, originalId); a conversation whose content hash changed is updated in place.
- Upload priority: pinned threads first, then the rest newest first, with longer threads ahead of shorter ones from the same calendar month (UTC); whatever does not fit goes in as one short summary per thread.
- By default a package for destination X excludes conversations whose source is X.
- v1 services: `chatgpt`, `claude`, `gemini`.

## Review Focus

1. **Re-importing the same export, or a later overlapping one:** no duplicates; threads that grew are updated, untouched ones counted as unchanged. Test in Task 4.
2. **One malformed conversation inside an otherwise good export:** it is skipped with a warning naming its ID; the rest import. Tests in Tasks 5, 6, 7.
3. **A single conversation larger than one upload file:** split across consecutive part files with a "continued" header, never truncated. Test in Task 11.
4. **Titles with `/ : ? * "` or emoji, and non-Latin text:** text preserved byte for byte in Markdown; file names use only the archive ID. Test in Task 3.
5. **Empty conversations (no messages) and an archive smaller than the limits:** empty ones are skipped with a warning; a small archive goes in whole with no summaries. Tests in Tasks 5 and 9.

---

## File structure

```
package.json                      workspaces root
tsconfig.base.json
packages/core/
  package.json                    bin: migrate -> dist/cli.js
  tsconfig.json
  src/
    types.ts                      shared records and plug-in interfaces
    ids.ts                        archive IDs, content hashes, check codes
    exportFiles.ts                open ZIP / folder / single JSON as ExportFiles
    store/ArchiveStore.ts         SQLite + Markdown archive
    store/schema.sql
    render/markdown.ts            conversation -> Markdown
    readers/chatgpt.ts
    readers/claude.ts
    readers/gemini.ts
    readers/index.ts              registry, detectReader, importExport
    plan/planner.ts               fit archive to destination budget
    plan/summarize.ts             Summarizer interface + extractive summarizer
    starters.ts                   pinned-thread starter text
    writers/limits.ts             per-destination limits
    writers/checklists.ts         per-destination checklist steps
    writers/writePackage.ts       one writer, parameterised by destination
    cli.ts
  tests/
    fixtures/{chatgpt,claude,gemini}/...
    *.test.ts
```

---

### Task 1: Workspace, shared types, IDs

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/src/types.ts`, `packages/core/src/ids.ts`
- Test: `packages/core/tests/ids.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type ServiceId = 'chatgpt' | 'claude' | 'gemini';
  export type Role = 'user' | 'assistant' | 'system' | 'tool';
  export interface Attachment { fileName: string; mimeType: string | null; archivePath: string | null }
  export interface Message { order: number; role: Role; text: string; time: string | null; model: string | null; branch: string /* 'main' or 'alt-N' */; attachments: Attachment[] }
  export interface Conversation { archiveId: string; source: ServiceId; originalId: string; title: string; createdAt: string; updatedAt: string; pinned: boolean | null /* null = export does not record pins */; project: string | null; messages: Message[] }
  export interface ConversationSummary { archiveId: string; source: ServiceId; title: string; createdAt: string; updatedAt: string; pinned: boolean | null; charCount: number; messageCount: number }
  export interface ProfileItem { source: ServiceId; kind: 'memory' | 'custom_instructions'; text: string }
  export interface ReadWarning { originalId: string | null; message: string }
  export interface ReadResult { conversations: Conversation[]; profile: ProfileItem[]; warnings: ReadWarning[] }
  export interface ExportFiles { root: string; list(): string[]; readText(path: string): Promise<string> }
  export interface Reader { service: ServiceId; detect(files: ExportFiles): boolean; read(files: ExportFiles): Promise<ReadResult> }
  ```
  Times are ISO 8601 UTC strings.
- Produces (`ids.ts`): `archiveId(service: ServiceId, originalId: string, createdAt: string): string`, `contentHash(c: Conversation): string` (sha256 hex over title + messages' role/text/branch), `makeCheckCode(seed: string): string`.

- [ ] **Step 1: Scaffold.** Root `package.json` with `"workspaces": ["packages/*"]`, scripts `test` (`vitest run`) and `build` (`tsc -b packages/core`). `packages/core` depends on better-sqlite3, yauzl, html-to-text, commander; dev deps typescript, vitest, @types/*. Strict ESM TypeScript.
- [ ] **Step 2: Write the failing tests**
  ```ts
  test('archiveId follows PREFIX-YYYY-MMDD-hex6', () => {
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z')).toMatch(/^CGPT-2024-0312-[0-9a-f]{6}$/);
    expect(archiveId('claude', 'abc', '2024-03-12T23:30:00Z').startsWith('CLDE-2024-0312-')).toBe(true);
    expect(archiveId('gemini', 'x', '2025-01-02T00:00:00Z').startsWith('GEMI-2025-0102-')).toBe(true);
  });
  test('archiveId is stable and source-specific', () => {
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z')).toBe(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z'));
    expect(archiveId('chatgpt', 'abc', '2024-03-12T10:00:00Z').slice(-6)).not.toBe(archiveId('claude', 'abc', '2024-03-12T10:00:00Z').slice(-6));
  });
  test('makeCheckCode is MIG- plus 6 unambiguous chars, deterministic per seed', () => {
    expect(makeCheckCode('s1')).toMatch(/^MIG-[A-HJ-NP-Z2-9]{6}$/);
    expect(makeCheckCode('s1')).toBe(makeCheckCode('s1'));
    expect(makeCheckCode('s1')).not.toBe(makeCheckCode('s2'));
  });
  test('contentHash changes when a message is added', () => { /* build a Conversation, hash, push a message, hash again, expect different */ });
  ```
- [ ] **Step 3: Run** `npm test -- ids` — expect FAIL (module not found).
- [ ] **Step 4: Implement `types.ts` and `ids.ts`.** Check codes: sha256(seed), map bytes onto the 32-char alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.
- [ ] **Step 5: Run** `npm test -- ids` — expect PASS.
- [ ] **Step 6: Commit** `git commit -m "core: workspace, shared types, archive IDs and check codes"`

---

### Task 2: Opening exports (ZIP, folder, single JSON)

**Files:**
- Create: `packages/core/src/exportFiles.ts`
- Test: `packages/core/tests/exportFiles.test.ts` (fixtures built in the test with a tiny zip writer or a checked-in `tests/fixtures/sample.zip`)

**Interfaces:**
- Produces: `openExport(path: string): Promise<ExportFiles>`. Paths in `list()` use `/` separators and are relative to the export root. For a single JSON file, `list()` returns its base name. ZIP entries are read lazily with yauzl; only entries passed to `readText` are inflated.

- [ ] **Step 1: Failing tests:** `openExport` on a folder lists nested files with `/`; on a ZIP lists entries and `readText('a/b.json')` returns its text; on a `.json` file lists one entry; on a missing path rejects with an error naming the path.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement `openExport`.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `git commit -m "core: open exports from zip, folder or json"`

---

### Task 3: Markdown rendering

**Files:**
- Create: `packages/core/src/render/markdown.ts`
- Test: `packages/core/tests/markdown.test.ts`

**Interfaces:**
- Produces: `renderConversation(c: Conversation): string`. Layout: a header block (`# <title>`, then lines `Archive ID:`, `Source:`, `Created:`, `Updated:`, `Pinned:`, `Project:`), then for each `main` message `## <Role> · <time>` and its text; alternate branches after a `## Alternate branches` heading, grouped by branch. Attachments render as `[attachment: <fileName>]`.

- [ ] **Step 1: Failing tests:** header contains `Archive ID: CGPT-2024-0312-a1b2c3`; messages appear in `order`; alternates appear only under `## Alternate branches`; a title `Plans: Q3/Q4 "final"? 🚀` and Arabic and Japanese message text appear unchanged in the output.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `git commit -m "core: render conversations to Markdown"`

---

### Task 4: ArchiveStore

**Files:**
- Create: `packages/core/src/store/ArchiveStore.ts`, `packages/core/src/store/schema.sql`
- Test: `packages/core/tests/store.test.ts`

**Interfaces:**
- Consumes: `Conversation`, `ConversationSummary`, `ProfileItem`, `contentHash`, `renderConversation` (Task 3).
- Produces:
  ```ts
  export type UpsertResult = 'added' | 'updated' | 'unchanged';
  export interface ImportLogEntry { source: ServiceId; exportPath: string; importedAt: string; added: number; updated: number; unchanged: number; skipped: number }
  export class ArchiveStore {
    static open(dir: string): ArchiveStore;          // creates dir, archive.db, conversations/, raw/
    readonly dir: string;
    upsert(c: Conversation): UpsertResult;            // also writes conversations/<archiveId>.md via renderConversation
    get(archiveId: string): Conversation | null;
    list(filter?: { sources?: ServiceId[] }): ConversationSummary[];
    setPinned(archiveId: string, pinned: boolean): void;
    addProfile(items: ProfileItem[]): void;           // de-duplicates on (source, kind, text)
    listProfile(): ProfileItem[];
    logImport(e: ImportLogEntry): void;
    listImports(): ImportLogEntry[];
    close(): void;
  }
  ```
  Tables: `conversations` (archive_id PK, source, original_id, title, created_at, updated_at, pinned INTEGER NULL, pinned_by_user INTEGER, project, content_hash, char_count, message_count; UNIQUE(source, original_id)), `messages` (archive_id, ord, role, text, time, model, branch, attachments_json), `profile`, `imports`.

- [ ] **Step 1: Failing tests**
  ```ts
  test('upsert adds, then reports unchanged for identical content', ...)        // 'added' then 'unchanged'; list() has 1 row
  test('upsert of a grown thread updates in place', ...)                         // same originalId + extra message -> 'updated'; get() has the new message; list() still 1 row
  test('same originalId from different sources are separate', ...)
  test('user-set pin survives a re-import that reports pinned=null', ...)        // setPinned(id,true); upsert same conv with pinned:null -> get().pinned === true
  test('list() reports charCount = sum of message text lengths', ...)
  test('a Markdown file exists at conversations/<archiveId>.md after upsert', ...)
  ```
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.** Each upsert runs in one transaction; messages are replaced wholesale on update. An export's pinned value overrides the stored one only when it is not null and the user has not set it.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `git commit -m "core: SQLite archive store with idempotent upsert"`

---

### Task 5: ChatGPT reader

**Files:**
- Create: `packages/core/src/readers/chatgpt.ts`, `packages/core/tests/fixtures/chatgpt/split/conversations-000.json`, `.../conversations-001.json`, `.../single/conversations.json`
- Test: `packages/core/tests/readers.chatgpt.test.ts`

**Interfaces:**
- Produces: `chatgptReader: Reader`.
- Format: a JSON array of conversations, either in `conversations.json` or split across `conversations-NNN.json` (any directory depth). Each has `id` or `conversation_id`, `title`, `create_time` and `update_time` (Unix seconds, float), `current_node`, and `mapping: { [nodeId]: { id, parent, children, message | null } }`. A message has `author.role`, `create_time`, `content.content_type`, `content.parts` (strings or objects), or `content.text` for `code`, and `metadata.model_slug`.

- [ ] **Step 1: Write fixtures** covering: a conversation with one regenerated reply (two children under one user node), a split export over two files, an image part (`{content_type:'image_asset_pointer', asset_pointer:'file-123'}`), a hidden system node (`metadata.is_visually_hidden_from_conversation: true`), one conversation with `mapping` missing, and one with no messages.
- [ ] **Step 2: Failing tests**
  - `detect` true for both layouts, false for a Claude fixture.
  - Main branch = path from `current_node` up to the root, oldest first, hidden and empty nodes dropped; its messages have `branch: 'main'`.
  - The other regenerated reply is kept with `branch: 'alt-1'`.
  - Image parts become `[image: file-123]` in the text.
  - Times convert to ISO UTC; `model` comes from `model_slug`.
  - The conversation with no `mapping` and the empty one each produce one warning naming the ID; the other conversations still import.
  - `pinned` is `true` when `is_starred === true` or `pinned_time` is set, `false` when either field exists but is unset, and `null` for every conversation when no conversation in the export has either field.
- [ ] **Step 3: Run** — expect FAIL.
- [ ] **Step 4: Implement.** Alternate branches: every leaf not on the main path contributes the messages on its path that are not on the main path, numbered `alt-1`, `alt-2` in leaf order.
- [ ] **Step 5: Run** — expect PASS.
- [ ] **Step 6: Check against a real export if one is available** (run the reader on it and spot-check three conversations against ChatGPT). Record the real pin field name in the spec's "To confirm" list.
- [ ] **Step 7: Commit** `git commit -m "core: ChatGPT export reader"`

---

### Task 6: Claude reader

**Files:**
- Create: `packages/core/src/readers/claude.ts`, `packages/core/tests/fixtures/claude/conversations.json`, `.../projects.json`, `.../memories.json`
- Test: `packages/core/tests/readers.claude.test.ts`

**Interfaces:**
- Produces: `claudeReader: Reader`.
- Format: `conversations.json` = array of `{ uuid, name, created_at, updated_at, chat_messages: [{ uuid, sender: 'human' | 'assistant', text, created_at, attachments: [{ file_name, extracted_content }], files: [{ file_name }] }] }`; optional `projects.json` and `memories.json`. Detect by `chat_messages` on the first conversation.

- [ ] **Step 1: Fixtures** for: a normal two-turn conversation, one with an attachment, an empty conversation, one malformed entry (no `uuid`), a project, and a memory entry.
- [ ] **Step 2: Failing tests:** `sender: 'human'` maps to `user`; attachments become `Attachment` records and attachment `extracted_content` is appended to the message text under `[attachment: <name>]`; empty and malformed entries warn and are skipped; `pinned` uses `is_starred` when present, else `null`; memories become `ProfileItem`s of kind `memory`; `detect` false for ChatGPT fixtures.
- [ ] **Step 3: Run** — FAIL. **Step 4: Implement.** **Step 5: Run** — PASS.
- [ ] **Step 6: Check against a real export if available;** record field names that differ.
- [ ] **Step 7: Commit** `git commit -m "core: Claude export reader"`

---

### Task 7: Gemini reader

**Files:**
- Create: `packages/core/src/readers/gemini.ts`, `packages/core/tests/fixtures/gemini/Takeout/My Activity/Gemini Apps/MyActivity.json`
- Test: `packages/core/tests/readers.gemini.test.ts`

**Interfaces:**
- Produces: `geminiReader: Reader`, and `GEMINI_SESSION_GAP_MINUTES = 30`.
- Format: Google Takeout's `My Activity/Gemini Apps/MyActivity.json`, an array of `{ title: 'Prompted <prompt>', time, safeHtmlItem: [{ html }] }`, newest first. Takeout has no conversation IDs, so exchanges are grouped into conversations.

- [ ] **Step 1: Failing tests:** entries sorted oldest first; consecutive exchanges less than 30 minutes apart form one conversation; a 31-minute gap starts a new one; each exchange yields a `user` message (title without the `Prompted ` prefix) and an `assistant` message (HTML converted to text with html-to-text); `originalId` = the first exchange's `time`; title = first prompt cut to 60 chars; `pinned` = `null`; entries with no `title` warn and are skipped.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Check against a real Takeout if available**, and record in the spec whether full replies are present (spec "To confirm" item).
- [ ] **Step 6: Commit** `git commit -m "core: Gemini Takeout reader"`

---

### Task 8: Reader registry and import pipeline

**Files:**
- Create: `packages/core/src/readers/index.ts`
- Test: `packages/core/tests/import.test.ts`

**Interfaces:**
- Consumes: `openExport`, the three readers, `ArchiveStore`.
- Produces:
  ```ts
  export const readers: Reader[];
  export function detectReader(files: ExportFiles): Reader | null;
  export interface ImportReport { source: ServiceId; added: number; updated: number; unchanged: number; skipped: number; warnings: ReadWarning[] }
  export function importExport(path: string, store: ArchiveStore): Promise<ImportReport>;
  ```
  `importExport` copies the export file or folder unchanged into `<archive>/raw/<service>-<timestamp>/`, reads it, upserts every conversation, adds profile items, logs the import, and returns the report. An export no reader recognises rejects with `Unrecognised export: <path>`.

- [ ] **Step 1: Failing tests:** importing the ChatGPT fixture twice gives `added: N` then `unchanged: N`; the raw copy exists; an unrecognised folder rejects with that message; warnings from the reader appear in the report and `skipped` equals their count.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "core: import pipeline with reader detection"`

---

### Task 9: Summaries and the upload planner

**Files:**
- Create: `packages/core/src/plan/summarize.ts`, `packages/core/src/plan/planner.ts`
- Test: `packages/core/tests/planner.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Summarizer { summarize(c: Conversation, maxChars: number): Promise<string> }
  export const extractiveSummarizer: Summarizer;   // title, first user message, last assistant message, trimmed to maxChars
  export const SUMMARY_CHARS = 600;
  export interface UploadPlan { full: string[]; summarized: string[]; usedChars: number }  // archive IDs, in priority order
  export function prioritise(items: ConversationSummary[]): ConversationSummary[];
  export function planUpload(items: ConversationSummary[], maxTotalChars: number): UploadPlan;
  ```
- `prioritise`: pinned (`true`) first, newest `updatedAt` first among them; then the rest grouped by UTC calendar month of `updatedAt`, newest month first, and within a month by `charCount` descending, ties broken by `updatedAt` descending.
- `planUpload` algorithm (decides when a thread goes in whole):
  ```
  ordered = prioritise(items); remaining = ordered.length; used = 0
  for c in ordered:
    remaining -= 1
    if used + c.charCount + remaining * SUMMARY_CHARS <= maxTotalChars: full.push(c); used += c.charCount
    else: summarized.push(c); used += SUMMARY_CHARS
  ```
  This reserves room so every thread that does not fit whole still gets its summary.

- [ ] **Step 1: Failing tests**
  - `prioritise`: a pinned thread from 2022 comes before an unpinned one from yesterday; within March 2025 a 50,000-char thread precedes a 2,000-char one updated later that month; April 2025 threads precede all March 2025 threads.
  - `planUpload` with a budget larger than the total puts everything in `full` and nothing in `summarized`.
  - With a tight budget, `usedChars <= maxTotalChars`, every ID appears exactly once across `full` and `summarized`, and the first item of `prioritise` is in `full` when it alone fits.
  - `extractiveSummarizer` output is at most `maxChars` characters and contains the title.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "core: upload planner and extractive summaries"`

---

### Task 10: Pinned-thread starters

**Files:**
- Create: `packages/core/src/starters.ts`
- Test: `packages/core/tests/starters.test.ts`

**Interfaces:**
- Consumes: `Conversation`, `makeCheckCode`, `Summarizer`.
- Produces: `buildStarter(c: Conversation, summary: string, checkCode: string): string`. The starter contains, in order: a line saying this continues a conversation moved from `<source>`; `Original title:`; `Archive ID:`; the summary; an instruction to look up the full conversation by that archive ID in the uploaded migration archive when more detail is needed; and an instruction to reply first with exactly `<checkCode>`, nothing else.

- [ ] **Step 1: Failing test:** the output contains the archive ID, the title, the summary and the check code, and the check code appears in the reply instruction.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "core: pinned-thread starter text"`

---

### Task 11: Destination package writer

**Files:**
- Create: `packages/core/src/writers/limits.ts`, `packages/core/src/writers/checklists.ts`, `packages/core/src/writers/writePackage.ts`
- Test: `packages/core/tests/writePackage.test.ts`

**Interfaces:**
- Consumes: `ArchiveStore`, `planUpload`, `prioritise`, `Summarizer`, `buildStarter`, `renderConversation`, `makeCheckCode`.
- Produces:
  ```ts
  export interface DestinationLimits { maxFiles: number; maxFileChars: number; maxTotalChars: number }
  export const LIMITS: Record<ServiceId, DestinationLimits>;
  export type VerifyKind = 'auto' | 'code' | 'manual';
  export interface ChecklistStep { id: string; text: string; verify: VerifyKind; expectedCode?: string; archiveId?: string }
  export function checklistFor(dest: ServiceId, m: PackageManifest): ChecklistStep[];
  export interface PackageManifest { destination: ServiceId; createdAt: string; masterCheckCode: string; files: string[]; full: string[]; summarized: string[]; starters: { archiveId: string; checkCode: string }[]; checklist: ChecklistStep[] }
  export interface PackageOptions { destination: ServiceId; outDir: string; sources?: ServiceId[]; summarizer?: Summarizer }
  export function writePackage(store: ArchiveStore, opts: PackageOptions): Promise<PackageManifest>;
  ```
- `LIMITS` starts at deliberately conservative values for every destination: `{ maxFiles: 20, maxFileChars: 400_000, maxTotalChars: 1_500_000 }`, Gemini `maxFiles: 10, maxTotalChars: 1_000_000`. Replacing them with current published limits is a spec "To confirm" item; keep them in this one file.
- Output in `outDir`: `upload/archive-part-NN.md` (each starts with a header line `Migration check code: <masterCheckCode>` and a short note that each conversation is headed by its Archive ID), then whole conversations in priority order, then a `## Summaries of older conversations` section with one entry per summarized thread (archive ID, title, dates, summary); `pinned-starters.md` (one starter per pinned thread, oldest first, separated by `---`); `memory.txt` (profile items, grouped by source, as plain statements, omitted when empty); `manifest.json`.
- Default `sources` = every service except `destination`. Default `summarizer` = `extractiveSummarizer`. `maxTotalChars` passed to `planUpload` = `min(LIMITS.maxTotalChars, LIMITS.maxFiles * LIMITS.maxFileChars)` minus the part headers.
- Checklists (`checklist.json` inside the manifest). Claude: create a Project, upload the `upload/` files to its knowledge, (if memory.txt) paste it at claude.ai/import-memory, ask the Project "What's my migration check code?" (`code`, expects master code), one step per starter (`code`, expects that starter's code), one step per starter to pin the chat (`manual`). ChatGPT: create a Project, upload the files, paste memory.txt into custom instructions, then the same check and starter steps. Gemini: create a Gem (or NotebookLM notebook) with the files as knowledge, paste memory.txt into the Gem's instructions, then the same check and starter steps.

- [ ] **Step 1: Failing tests**
  - A store holding ChatGPT and Claude conversations packaged for `claude` contains only ChatGPT conversations.
  - Every part file is at most `maxFileChars` chars, there are at most `maxFiles`, and every part starts with the master check code line.
  - A single conversation of 900,000 chars spans three consecutive parts, the second and third headed `(continued) Archive ID: <id>`, and the concatenated text equals its full rendering.
  - With a budget forcing summaries, every summarized ID appears in the summaries section and nowhere as full text.
  - `pinned-starters.md` holds one starter per pinned conversation, and `manifest.starters` codes match the codes inside it.
  - The Claude checklist includes a `code` step whose `expectedCode` is `masterCheckCode`, and one `manual` pin step per starter.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `git commit -m "core: destination package writer with checklists and check codes"`

---

### Task 12: Command-line tool

**Files:**
- Create: `packages/core/src/cli.ts`
- Test: `packages/core/tests/cli.test.ts` (runs the built CLI with `execa` or `node:child_process` against fixtures in a temp dir)

**Interfaces:**
- Consumes: everything above.
- Produces the `migrate` command:
  - `migrate import <paths...> --archive <dir>` prints one line per export: `<service>: added A, updated U, unchanged N, skipped S`, then each warning.
  - `migrate list --archive <dir> [--source <id>] [--pinned]` prints `archiveId  source  updated  chars  pinned  title`.
  - `migrate pin <archiveId...> --archive <dir> [--unset]`.
  - `migrate package --archive <dir> --to <service> --out <dir> [--from <ids>]` prints the files written, full vs summarized counts, the master check code and the checklist.
  - Exit code 1 with a one-line message for an unrecognised export, unknown service or missing archive.

- [ ] **Step 1: Failing tests:** import the three fixtures into a temp archive and check the printed counts; `package --to gemini` writes `manifest.json` and prints the master check code; `import` of an unrecognised folder exits 1 with `Unrecognised export:`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement with commander.** **Step 4: Run** `npm run build && npm test` — PASS, all suites.
- [ ] **Step 5: Commit** `git commit -m "core: migrate CLI"`
