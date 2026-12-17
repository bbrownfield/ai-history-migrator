# AI History Migrator: Desktop App Dashboard Design Addendum

Dec 17, 2026 · @Benjamin Brownfield

Supplements the main design (`2026-12-17-ai-history-migrator-design.md`) with dashboard decisions made in the Plan 2 brainstorm.

## Dashboard layout

The dashboard is a single window with two columns:

- **Left sidebar** — all six stages always visible. Each entry is a numbered circle (status mark) plus a stage name. Stage 1 also shows a "Services" badge: small logos for the chosen source(s) and destination, drawn from a service registry (extensible beyond the v1 three).
- **Right panel** — the active stage fills the panel. Only one stage is expanded at a time.

## Status marks (numbered circles)

Each sidebar circle moves through four states:

| State | Appearance |
|---|---|
| Waiting | Gray fill, white number |
| In progress | Spinning ring, white number |
| Done | Solid green fill, white ✓ |
| Verified | Gold fill, white badge |

Not every stage reaches "verified" — that state is reserved for stages where the app can prove the step worked end to end (see main design).

## "Your turn" treatment

Stages 2 (Request exports) and 5 (Wire up destination) require the user's hands. These stages render with an **amber accent** instead of the default neutral/green, a prominent bold action button, and plain-English instruction text ("Open Claude's export page and press Export — we'll watch for the file."). All other stages are automated and use neutral or green accents.

## Tone

Warm setup-wizard: clear headings, friendly copy, visible forward progress. Not a data dashboard.

## Window chrome

Custom frameless window with a subtle drag-handle header bar. No native OS title bar. Gives consistent feel across Mac, Windows and Linux.

## Service registry

Services are registered as plug-ins (name, logo, export URL, reader, writer). The UI renders whatever the registry contains, so adding a service in a later plan automatically appears in the stage-1 picker and the sidebar badge without UI changes.

## State persistence

Dashboard state (chosen services, per-stage status, archive path, run history) is persisted on disk separately from the archive. On re-launch the app offers:

- **Continue** — resume from the last incomplete stage.
- **Start over** — reset dashboard state only. The archive is never touched.

The archive is precious; "start over" cannot delete it.

## Screen size

Target minimum: 900 × 600 px. Sidebar fixed width ~220 px; panel takes the rest.
