# AI History Migrator

A desktop app that moves years of AI chat history between ChatGPT, Claude and Gemini in any direction, using only each service's official data export (never scripting their websites). Built for the author and other people, so it ships as a polished, installable app.

- Design (binding): `docs/superpowers/specs/2026-12-17-ai-history-migrator-design.md`
- Plan 1, done: `docs/superpowers/plans/2026-12-17-core-engine.md`

## Status

Plan 1 (core engine) is complete and merged to `main`: readers for all three exports, the SQLite + Markdown archive, the upload planner, pinned-thread starters, the destination package writer, and the `migrate` CLI. 145 tests pass.

- `npm install && npm run build && npm test && npm run typecheck`
- `node packages/core/dist/cli.js import <export.zip|folder> --archive <dir>`
- `node packages/core/dist/cli.js package --archive <dir> --to claude --out <dir>`
- Public API for the app: `packages/core/src/index.ts`

## Next: Plan 2, the desktop app

Electron + TypeScript, wrapping `packages/core`. The design's six-stage flow:

1. Choose services.
2. Open each service's export page in the user's own browser. The user signs in and presses Export; the app never sees passwords.
3. Watch the Downloads folder and import each export as it arrives.
4. Choose where the archive lives (this computer, a cloud drive, or both), with pros and cons.
5. Build the destination package plus a pre-filled checklist.
6. Dashboard showing every step as waiting, done or verified.

The remaining plans:

- Plan 3: cloud-drive storage and optional AI summaries.
- Plan 4: verification with check codes.
- Plan 5: signed installers and automatic updates.

Way of working used so far (superpowers skills):

1. Brainstorm the design with the user.
2. Write a short design addendum.
3. Write a test-first plan in `docs/superpowers/plans/`.
4. Build it with subagent-driven development, with a review after each task and a whole-branch review at the end.
5. Commit on a feature branch and merge when the user agrees.

Start Plan 2 by brainstorming the dashboard with the user; its look is theirs to decide.

## Do first: check against real exports

All readers were built from synthetic fixtures. Before relying on them, run `migrate import` on a fresh real export from each service the user has, and confirm these points:

- the field names for pinned or starred threads (ChatGPT `is_starred` / `pinned_time`, Claude `is_starred`);
- ChatGPT custom instructions (`user_editable_context` with `user_profile` / `user_instructions`);
- whether Gemini Takeout includes full replies;
- the real upload limits per destination, to replace the placeholders in `packages/core/src/writers/limits.ts`.

Update the readers, fixtures and the spec's "To confirm" list with what you find. Never commit real exports; they are personal data.

## Rules that bind all work

- Never sign in to, click on, scrape or script any AI service's website. Input is official export files only.
- Never read or store AI-service passwords.
- Never lose or silently alter a conversation. Raw exports are kept unchanged in `<archive>/raw/`, and every skipped item produces a warning.

## Known minor issues (not yet fixed)

- **Exports:**
  - ZIP handle not closed if reading the entry list fails.
  - Duplicate ZIP entry names and folder symlinks are dropped without a warning.
  - Only `.zip` files are detected as ZIPs, and there is no cap on decompressed size.
- **Readers:**
  - The ChatGPT unknown-role warning can repeat.
  - The Claude reader may pick a different `conversations.json` than detect did in a multi-folder ZIP.
  - The Gemini language note also fires when every prompt was skipped for a bad time.
  - Gemini re-import stability has no test.
- **Import:**
  - A failed read leaves a raw folder with no log entry.
  - The raw-folder `-2` suffix test depends on timing.
- **Packaging:**
  - Retries re-render everything (slow).
  - A very large pinned thread can crowd out other threads' index lines.
  - The "pinned thread not in full" warning wording is off.
- **CLI:**
  - Crashes with EPIPE when output is piped into something that closes early, such as `head`.
  - The `realpathSync` start-up guard can throw.
  - Missing tests for an unknown service in `--from` and a non-empty `--out`.
- **Store:** a few small untested edge cases.
