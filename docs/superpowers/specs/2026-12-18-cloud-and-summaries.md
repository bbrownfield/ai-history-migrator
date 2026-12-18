# AI History Migrator: Cloud Storage & AI Summaries Design Addendum

Dec 18, 2026 · @Benjamin Brownfield

Supplements the main design and Plan 3.

## Cloud storage

### Providers (all three in Plan 3)

| Provider | Permission scope | Sync folder (typical path) |
|---|---|---|
| Google Drive | `drive.file` — only files the app created | `~/Google Drive/` or `~/Google Drive/My Drive/` |
| OneDrive | `Files.ReadWrite.AppFolder` — app folder only | `~/OneDrive/` |
| Dropbox | `files.content.write` scoped to `/Apps/<appname>/` | `~/Dropbox/Apps/<appname>/` |

All three use OAuth 2.0. The app opens the provider's auth URL in the system browser (same pattern as Stage 2), waits for the callback on a local redirect server (`localhost:PORT`), and stores the token in `electron-store` (encrypted at rest).

### Sync direction

One-way push only: each run writes new and updated archive files to the cloud copy. The cloud copy is never deleted from — not even when a local conversation is removed. This keeps the cloud copy as a durable backup.

### Archive sync strategy

On completing Stage 3 (import), and again when Stage 5 (package) completes, the app pushes:
- All new `.md` files in `<archive>/conversations/`
- The updated `archive.db` (as a snapshot export — SQLite binary or a JSON dump)
- The generated package files from `<archive>/packages/<dest>/`

Files are matched by path; if the remote file has the same size and modification time it is skipped.

### Stage 4 changes

"Cloud drive" and "Both" cards become fully selectable. Selecting either shows a cloud provider picker (Google Drive / OneDrive / Dropbox) with a "Connect" button that triggers the OAuth flow. After connecting, Stage 4 shows the connected account name and storage quota.

### Stage 3 — cloud watcher

Stage 3 watches both `~/Downloads` and the provider's sync folder (detected from the connected drive). If the user's Takeout or Claude export landed in their cloud-synced folder rather than Downloads, the watcher picks it up automatically. Same deduplication logic applies.

## AI summaries

### Purpose

Pinned-thread starters need a short summary of each thread. By default the app uses an extractive fallback (first + last exchange). With a user-supplied API key, a model can write a richer one-paragraph summary plus key decisions and open items.

### Providers

Anthropic (Claude), OpenAI (GPT-4o), Google (Gemini). The user enters their API key in a settings panel. Any key can be used regardless of which services they are migrating from or to.

### Consent

One-time consent per provider, stored in `electron-store`. The consent screen names exactly which service will receive the conversation text ("Your pinned thread content will be sent to Anthropic's API to generate summaries"). Revoking a key clears the consent flag.

### Prompt design

Each summary request sends only the pinned thread's messages (no other history). The prompt asks for: a one-paragraph summary, 3–5 key decisions or facts, any open items, in under 400 words. The result replaces the extractive fallback in the pinned starter.

### Failure handling

If the API call fails (rate limit, bad key, network), the app falls back to the extractive summary and shows a warning. It never blocks packaging.
