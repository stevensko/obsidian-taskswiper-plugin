# Obsidian Task Swiper Plugin

Black-on-black **Task Swiper** view for Obsidian, built to natively open, edit, sort, and round-trip **Task Swiper Android's Google Tasks Markdown exports** (as well as plain Markdown notes — no external API or database required).

## Features
- **Black-on-Black Feed UI:** Matches Task Swiper's Antigravity dark obsidian palette (`#070708` / `#111115` / `#222227` / `#242427` / `#34343A`) with hairline dividers and full-color swipe & undo prompts (`#1D9BF0` Complete, `#F4212E` Delete, `#242427` Move/Details).
- **Full Google Tasks Field Fidelity:** Natively displays and edits **Schedule dates & times** (`[schedule:: YYYY-MM-DD HH:mm]`), **Expiration dates** (`[expire:: YYYY-MM-DD]` + `[expire-set:: YYYY-MM-DD]`), **relative timestamps** (`[updated:: ISO-8601]`, shown as `now`/`5m`/`3h`/`4d`), **starred tasks** (`**bold**`), **subtext**, **nested subtasks + subtask subtext**, and a dedicated `## Completed` section.
- **Exact Task Swiper Date Color System:**
  - **Schedule:** Neutral when future → Blue `#1D9BF0` on today → Red `#F4212E` when overdue (icons stay uncolored until a date is set).
  - **Expiration:** Smooth daily gradient from Blue `#1D9BF0` (fresh) → Purple `#A855F7` (halfway) → Red `#F4212E` (expired).
  - **Translucent GitHub-Bordered Calendar Picker:** Dates can only be cleared inside the calendar/time picker dialog (`Clear`), preventing accidental clears.
- **Squircle / Star / Completed Checkmark:** Superellipse squircle toggles to sharp star outline (`**bold**` in Markdown), and filled muted squircle with dark checkmark for completed items (`- [x]` in Markdown). Includes a visual `[ ★ ↔ ○✓ ]` toggle in Settings to reverse star and complete roles.
- **Threaded Subtext & Subtasks:** Parent-to-child curved thread connectors for 2-space indented subtext and `  - [ ]` / `  - [x]` subtasks (with 4-space indented subtask subtext, squircle completion sorting to bottom, and directional swipe-to-delete).
- **Two-Level Expansion & Hold Actions:** Tap a card to expand inline (only one open at a time unless locked), tap the vertical outward arrows for a centered Level-2 focus card with hairline Schedule/Expiration rows, or hold without moving for a quick 5-icon action strip (hold & drag to reorder).
- **5 Sort Modes & List Ordering:** Sort by `Manual`, `Recent`, `Schedule`, `Expiration`, or `Alphabetical` with independent per-sort **Starred on top** toggles, plus automatic list ordering from `list-order` YAML frontmatter.
- **Edge-to-Edge Rollout Completed List & Chat-Style Composer:** Edge-to-edge rollout Completed panel (matching `## Completed` in Markdown) and translucent floating composer with collapsible subtext, Schedule, Expiration, and Star controls.

## Shared Google Tasks Markdown Format
Any Markdown note exported by Task Swiper Android (`v1.1.7+`) or containing `task-swiper: true` / `swipe-list: true` in YAML frontmatter opens automatically in Task Swiper view:

```markdown
---
task-swiper: true
swipe-list: true
list-title: "Tasks"
list-order: 0
exported-at: "2026-12-29T20:20:00Z"
---

- [ ] **Renew registration** [schedule:: 2026-12-30 09:00] [expire:: 2027-01-15] [expire-set:: 2026-12-29] [updated:: 2026-12-29T18:00:00Z]
  Van plate yearly
  - [ ] Find paperwork
    In glovebox
  - [x] Pay online
- [ ] Regular active item [updated:: 2026-12-28T12:30:00Z]

## Completed
- [x] Finished task [updated:: 2026-12-27T09:15:00Z]
  Done note
```

Legacy plain-line `swipe-list: true` notes remain fully supported.

## Installation
1. Copy `manifest.json`, `main.js`, and `styles.css` into `<vault>/.obsidian/plugins/obsidian-taskswiper-plugin/`.
2. Reload Obsidian and enable **Task Swiper** in **Settings → Community Plugins**.
3. Drop your Task Swiper Android Markdown exports into your vault (or toggle any note via **Switch to Task Swiper** / command `Toggle Task Swiper Mode`).
