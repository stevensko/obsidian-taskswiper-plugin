# Obsidian Task Swiper Plugin

Black-on-black **Task Swiper** view for Obsidian, backed 100% by plain Markdown notes (no external API or database).

## Features
- **Black-on-Black Feed UI:** Matches Task Swiper's Antigravity dark obsidian palette (`#070708` / `#111115` / `#222227` / `#242427` / `#34343A`) with hairline dividers and full-color swipe & undo prompts (`#1D9BF0` Complete, `#F4212E` Delete, `#242427` Move/Details).
- **Squircle / Star / Completed Checkmark:** Superellipse squircle toggles to sharp star outline (`**bold**` in Markdown), and filled muted squircle with dark checkmark for completed items (`- [x]` in Markdown). Includes a visual `[ ★ ↔ ○✓ ]` toggle in Settings to reverse star and complete roles.
- **Threaded Subtext & Subtasks:** Parent-to-child curved thread connectors for 2-space indented subtext and `  - [ ]` / `  - [x]` subtasks (with 4-space indented subtask subtext, squircle completion sorting to bottom, and directional swipe-to-delete).
- **Two-Level Expansion & Hold Actions:** Tap a card to expand inline (only one open at a time unless locked), tap the vertical outward arrows for a centered Level-2 focus card, or hold without moving for a quick 5-icon action strip (hold & drag to reorder).
- **Edge-to-Edge Rollout Completed List & GitHub-Bordered Menus:** Compact pane header fits cleanly beneath Obsidian's native bar, with quick list switching, per-sort "Starred on top" toggles (`Manual`, `Inverted`, `Alphabetical`), and an edge-to-edge rollout Completed list (plus optional collapsible `Completed (N)` section at the bottom).
- **Chat-Style Floating Composer:** Idle `+ Add an item...` pill expands into a translucent rounded composer with collapsible subtext, star toggle, and vertically centered `+` submit button, respecting Obsidian Mobile's bottom navbar and keyboard.

## Markdown Format
Any Markdown note with `swipe-list: true` (or `task-swiper: true` / legacy `swipe-todo: true`) in YAML frontmatter opens automatically in Task Swiper view:

```markdown
---
swipe-list: true
---

**Starred item**
  Two-space indented subtext
  - [ ] Active subtask
    Four-space indented subtask subtext
  - [x] Completed subtask
Regular active item
- [x] Completed item
```

## Installation
1. Copy `manifest.json`, `main.js`, and `styles.css` into `<vault>/.obsidian/plugins/obsidian-taskswiper-plugin/`.
2. Reload Obsidian and enable **Task Swiper** in **Settings → Community Plugins**.
3. Open any Markdown note's three-dot menu and choose **Switch to Task Swiper** (or run the command `Toggle Task Swiper Mode`).
