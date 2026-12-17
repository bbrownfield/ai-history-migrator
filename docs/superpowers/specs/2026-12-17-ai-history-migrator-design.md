# AI history migrator: design

Dec 17, 2026 · @Benjamin Brownfield

## Intent

The migrator is a local app that moves years of AI chat history between Claude, ChatGPT and Gemini in any direction, so switching assistants does not mean starting over.

People build up context in one assistant: decisions, projects, preferences, long-running threads. Each service locks that history inside its own interface. The migrator pulls it out through each service’s official export, keeps one merged archive the user controls, and sets up the destination assistant so it can search and build on that history.

The user should do as little as possible. Every step the app is allowed to automate, it automates; every step it is not allowed to do, it prepares and then verifies.

## Goals, non-goals, anti-goals

**Goals**

- Any-to-any migration between Claude, ChatGPT and Gemini, with new services added as plug-ins (one reader, one writer each).
- One merged, de-duplicated archive of every conversation from every service, kept where the user chooses.
- Pinned threads carried over as new starter chats that link back to the full original in the archive.
- The destination assistant can search the whole archive, through uploaded files or a cloud-drive connector.
- Maximum automation within each service’s rules, and a dashboard that verifies each step actually works.
- Re-runnable: later runs add new conversations and update threads that grew since the last export.
- Polished for other people, not just its author: signed installers for Mac, Windows and Linux, automatic updates, and a guided first run.

**Non-goals (v1)**

- Recreating old threads as real threads in the destination’s chat list. No service allows this for consumer accounts.
- API-based thread replay into a self-hosted chat app (option C). Possible later addition.
- Team, Business and Enterprise workspaces, which often have no self-serve export.

**Anti-goals: the app fails if it**

- signs in, clicks or types on any AI service’s website by script, or scrapes it;
- sees or stores the user’s AI-service passwords;
- sends history anywhere the user has not chosen: only their chosen storage, their destination AI and, if they turn summaries on, the AI that writes them;
- loses or silently alters a conversation.

## Constraints

The services’ terms forbid scripted use of their websites, and none offers an API to read or write consumer chat history. Everything else in this design follows from that.

- **No scripted website access.** OpenAI’s terms forbid automatically or programmatically extracting data or output ([OpenAI Terms of Use](https://openai.com/policies/row-terms-of-use/)). Anthropic’s consumer terms forbid access by bots or scripts except through an API key ([Anthropic Consumer Terms](https://www.anthropic.com/legal/consumer-terms), section 3). Breaking these risks suspension of the very account being migrated into.
- **Reading = official exports only.** ChatGPT: Settings → Data controls → Export, emailed as a ZIP ([OpenAI help](https://help.openai.com/en/articles/7260999-how-can-i-export-my-data-from-chatgpt)). Since early 2026 the ZIP splits conversations across conversations-000.json, conversations-001.json and so on; older exports use one conversations.json. Claude: its own data export, emailed. Gemini: Google Takeout. Exports arrive by email, minutes to days later.
- **Writing = what the user does with prepared files.** No service lets an outside app create chats, Projects, Gems, pins or connectors in a consumer account. The app prepares everything and the user performs a few pre-filled steps.
- **Destination limits differ.** Each service caps upload count, file size and total text per Project or Gem. Writers fill each destination in the priority order set out under Decisions.
- **Privacy.** The archive holds years of personal conversations. It never leaves the user’s machine or chosen cloud drive.

## Approaches

The user chose B: official exports in, permitted routes out.

| Approach | How it works | Trade-offs | Decision |
| --- | --- | --- | --- |
| A. Website automation both ways | Script signs in, scrapes every chat, pastes each into a new chat on the destination | Breaks both services’ terms; risks account suspension; each thread becomes one huge paste plus a new reply, all dated today; hits usage limits; breaks on every site redesign | Rejected |
| B. Exports in, permitted routes out | Read official exports into one archive; produce upload files, cloud-drive copy, pinned starters and a checklist; verify each step | Within the rules, any direction, durable. Old threads do not appear in the destination’s chat list | **Chosen for v1** |
| C. API replay into a self-hosted chat app | Rebuild each thread turn by turn through an API key in an app like Open WebUI | Real, continuable threads with original dates, but outside claude.ai and paid per use | Possible later addition |

## User flow

The user runs six stages from one dashboard; only stages 2 and 5 need their hands, and each of those takes a few clicks.

1. **Choose services.** Tick which AIs hold history (sources) and which one to move to (destination). Any service can be either.
2. **Request exports.** For each source, the app opens that service’s export page in the user’s normal browser. The user signs in there and presses Export. The app never sees passwords.
3. **Collect and import.** The app watches the Downloads folder for each export. When one arrives it imports it with no further input. Status per service: waiting, received, imported.
4. **Choose where the archive lives.** The app shows three options with pros and cons: this computer only, a cloud drive (Google Drive, OneDrive, Dropbox), or both. It writes the archive there.
5. **Wire up the destination.** The app builds what the destination needs: upload files sized to its limits, pinned-thread starters, and a checklist with each step pre-filled (create this Project, upload these files, turn on this connector, paste these starters and pin them).
6. **Verify.** The dashboard marks each step waiting, done or verified, using the checks in the Verification section.

Later runs repeat stages 2, 3 and 5, add new conversations and update threads that grew; the raw export behind each version is kept.

## Architecture

The app has four parts: a reader per source service, the merged archive, a writer per destination service, and a dashboard that tracks and verifies every step.

```
Official exports            readers        writers      For the destination AI
  ChatGPT export ZIP  ──┐                ┌──►  Upload files
  Claude export       ──┼──► Merged archive ─┼──►  Pinned starters
  Gemini Takeout      ──┘  (SQLite + Markdown; ──►  Checklist
                            computer, drive or both)
        │ watches for exports                     │ check codes
        └──────────►  Dashboard and verifier  ◄───┘
                (waiting / done / verified per step)
```

Readers and writers are plug-ins with a fixed interface, so adding a service means adding one of each. The archive sits in the middle, so any source can reach any destination.

## Archive format

Every reader converts its service’s export into one shared format, so any source can feed any destination.

| Record | Key fields |
| --- | --- |
| Conversation | archive ID (stable, e.g. CGPT-2024-0312-a1b2), source service, original ID, title, created and updated times, pinned flag, project or folder name |
| Message | conversation ID, order, role (user, assistant, system, tool), text, time, model name where given |
| Attachment | message ID, file name, type, path inside the archive |
| Import log | source, export file, date imported, counts added and skipped |

The master archive is a folder holding a SQLite database plus one readable Markdown file per conversation. Markdown is what gets uploaded and what an AI reads through a drive connector; the database drives search, de-duplication and re-runs.

ChatGPT exports store each conversation as a branching tree of edits and regenerations. The reader keeps the branch the user last saw as the main thread and stores other branches as alternates. Raw export files are kept unchanged beside the archive so nothing is ever lost.

## Pinned threads

Each pinned thread becomes a starter message the user pastes into a new chat on the destination and pins there.

- **Finding them.** The reader takes the pinned or starred flag from the export where one exists. Where an export does not record pins, the app lists the conversations and the user ticks which to treat as pinned.
- **The starter.** A summary of the thread, its key decisions and facts, open items, and its archive ID. It ends with an instruction: look up the full original in the uploaded archive by that ID when more detail is needed, and reply first with the thread’s check code.
- **Writing the summary.** Summaries are produced by an AI model through an API key the user provides (any supported service), or the user can choose a no-AI mode that uses the first and last exchanges instead.
- **Order.** Starters are listed oldest first so the destination’s pinned list keeps the original order.

## Verification

The app proves each step works rather than watching the user do it, because no service exposes Projects, uploads, connectors or pins to outside apps.

| Step | How it is checked | Result |
| --- | --- | --- |
| Export requested and received | Export file appears in Downloads | Automatic |
| Archive written to cloud drive | Drive API confirms every file is present with the right size and checksum | Automatic |
| Files uploaded or drive connector on | A unique migration check code is planted in the archive; user asks the AI for it and pastes the answer back | Verified on correct answer |
| Pinned starter created | Each starter asks the AI to reply with that thread’s own code; user pastes the reply back | Verified on correct answer |
| Chat pinned | Nothing exposes pins | User ticks it |
| Local search connector (later version, where the destination supports one) | The app logs the AI’s first search request | Automatic |

A step reads **verified** only when the check passed end to end. The dashboard shows waiting, done or verified for every step and service.

## Decisions and open questions

**Decided by the user**

- Approach B for v1; any service can be source or destination.
- Automate everything the rules allow; the user only signs in, presses Export, and does the pre-filled destination steps.
- Pinned threads become starter chats linked to the archive.
- The app offers archive location (computer, cloud drive, both) with pros and cons, then wires the destination to match.
- The app verifies checklist steps wherever it can.

**Design calls (changeable)**

- **Audience:** the author and other people, so the app ships as a polished, installable product.
- **Upload priority** when the archive exceeds a destination’s limits: pinned threads first, then the rest newest first, with longer threads moved ahead of short ones from the same period. Whatever does not fit goes in as a short summary per thread, so every thread stays findable.
- Built in TypeScript as an Electron desktop app: one-click signed installers, automatic updates, and readers and writers as plug-ins in one language.
- Archive = SQLite plus one Markdown file per conversation, raw exports kept unchanged.
- v1 services: ChatGPT, Claude, Gemini.
- Cloud drives use the narrowest permission each offers. For Google Drive that is access only to files the app itself creates, which keeps Google’s review light.
- v1 watches the Downloads folder only. Reading email would need Google’s strictest review.
- AI-written summaries use the user’s own API key and ask for consent naming the service that will see the history.
- Saved memories and custom instructions are imported where an export includes them, and written out as text for the destination’s memory import or custom-instructions box.
- Re-runs match conversations by source and original ID; a thread that grew is updated in place.
- The local search connector is a later version; v1 search goes through uploaded files or a cloud-drive connector.

**To confirm while building**

- [x] Which exports record pinned or starred threads, and in what field.
  **Confirmed Dec 17 2026:** Neither Claude nor Gemini real exports include a pinned/starred field. Claude conversations have no `is_starred` key; Gemini per-file format has no pinned field. Both readers correctly set `pinned: null`. ChatGPT still unconfirmed.
- [x] How complete Gemini’s Google Takeout export is (full replies or prompts only).
  **Confirmed Dec 17 2026:** Full replies are included. The Takeout format has also changed entirely: instead of a single `MyActivity.json` activity log, exports now contain per-conversation `.txt` files (JSON despite the extension) under `Takeout/Gemini in Workspace/Conversation History/conversation_<id>.txt`. Each file has `conversation_turns` with `user_turn.prompt` and `system_turn.text[].data`. The Gemini reader has been rewritten to match.
- [x] Claude export format confirmed.
  **Confirmed Dec 17 2026:** Claude’s export now uses a manifest JSON (`manifest-*.json`) plus 4 separate ZIPs downloaded via authenticated links: `conversations-000.zip`, `projects-000.zip`, `frames-000.zip`, `light_metadata-000.zip`. The reader handles `conversations-000.zip` directly (it contains `conversations.json`). Links expire in 24 hours and require a browser session to download.
- [ ] Current upload limits for Claude Projects, ChatGPT Projects and Gemini Gems or NotebookLM.
- [ ] Which destinations accept a local or remote search connector.
- [ ] Google’s app review for the limited Drive permission, and Apple and Microsoft code-signing accounts.
