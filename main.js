/*
 * Obsidian Task Swiper Plugin v1.1.0
 * Black-on-black Task Swiper UI for Obsidian — natively consuming and round-tripping
 * the rich Google Tasks Markdown export format from Task Swiper Android.
 *
 * Markdown format:
 *   ---
 *   task-swiper: true
 *   swipe-list: true
 *   list-title: "Tasks"
 *   list-order: 0
 *   exported-at: "2026-12-29T20:20:00Z"
 *   ---
 *
 *   - [ ] **Starred task** [schedule:: 2026-12-30 09:00] [expire:: 2027-01-15] [expire-set:: 2026-12-29] [updated:: 2026-12-29T20:00:00Z]
 *     Two-space indented subtext
 *     - [ ] Active subtask
 *       Four-space indented subtask subtext
 *     - [x] Completed subtask
 *   - [ ] Regular active task [updated:: 2026-12-28T10:00:00Z]
 *
 *   ## Completed
 *   - [x] Completed task [updated:: 2026-12-27T18:00:00Z]
 */

let obsidianApi = null;
try {
    obsidianApi = require("obsidian");
} catch (_) {
    // Allows running pure Markdown parser/serializer unit tests under Node.js
}

const {
    Plugin = class {},
    PluginSettingTab = class {},
    Setting = class {},
    TextFileView = class {},
    MarkdownView = class {},
    Modal = class {},
    Notice = class {},
    TFile = class {},
    setIcon = () => {}
} = obsidianApi || {};

const DEFAULT_SETTINGS = {
    swipeLeftAction: "delete",       // "complete" | "delete" | "move" | "details" | "none"
    swipeRightAction: "complete",    // "complete" | "delete" | "move" | "details" | "none"
    swapCompleteAndStar: false,      // false: squircle stars / button completes; true: reversed
    showCompletedAtBottom: true,     // collapsible "Completed (N)" section at bottom of feed
    sortMode: "manual",              // "manual" | "recent" | "schedule" | "expiration" | "alphabetical"
    starredOnTopBySort: {
        manual: true,
        recent: true,
        schedule: true,
        expiration: true,
        alphabetical: true
    }
};

const VIEW_TYPE_SWIPE_LIST = "swipe-list-view";
const FRONTMATTER_KEY = "swipe-list";
const ALT_FRONTMATTER_KEY = "task-swiper";
const LEGACY_FRONTMATTER_KEY = "swipe-todo";

// ---------------------------------------------------------------------------
// Task Swiper Custom SVG Icons (matching Android GoogleTasksIcons.kt)
// ---------------------------------------------------------------------------

const SQUIRCLE_HOLLOW_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M12 3.2C18.2 3.2 20.8 5.8 20.8 12C20.8 18.2 18.2 20.8 12 20.8C5.8 20.8 3.2 18.2 3.2 12C3.2 5.8 5.8 3.2 12 3.2Z"/></svg>`;

const SQUIRCLE_CHECK_FILLED_SVG = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.4C18.8 2.4 21.6 5.2 21.6 12C21.6 18.8 18.8 21.6 12 21.6C5.2 21.6 2.4 18.8 2.4 12C2.4 5.2 5.2 2.4 12 2.4Z" fill="currentColor"/><path d="M7.8 12.2L10.7 15.1L16.4 9.1" stroke="var(--sl-bg, #070708)" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const STAR_OUTLINE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="miter" aria-hidden="true"><polygon points="12,2.4 14.7,8.7 21.5,9.3 16.3,13.8 17.9,20.5 12,16.9 6.1,20.5 7.7,13.8 2.5,9.3 9.3,8.7"/></svg>`;

const STAR_FILLED_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="miter" aria-hidden="true"><polygon points="12,2.4 14.7,8.7 21.5,9.3 16.3,13.8 17.9,20.5 12,16.9 6.1,20.5 7.7,13.8 2.5,9.3 9.3,8.7"/></svg>`;

const SUBTASKS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="3.0" width="4.4" height="4.4" rx="1.35"/><line x1="10.6" y1="5.2" x2="21.0" y2="5.2"/><rect x="4.3" y="9.8" width="4.4" height="4.4" rx="1.35"/><line x1="11.7" y1="12.0" x2="21.0" y2="12.0"/><rect x="5.4" y="16.6" width="4.4" height="4.4" rx="1.35"/><line x1="12.8" y1="18.8" x2="21.0" y2="18.8"/></svg>`;

const SCHEDULE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/><line x1="3.5" y1="10" x2="20.5" y2="10"/></svg>`;

const EXPIRATION_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>`;

const EXPAND_L2_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8.2V2.4M9.6 4.8L12 2.4L14.4 4.8"/><path d="M12 15.8V21.6M9.6 19.2L12 21.6L14.4 19.2"/><path d="M8.2 12H2.4M4.8 9.6L2.4 12L4.8 14.4"/><path d="M15.8 12H21.6M19.2 9.6L21.6 12L19.2 14.4"/></svg>`;

const COLLAPSE_L2_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.4V8.2M9.6 5.8L12 8.2L14.4 5.8"/><path d="M12 21.6V15.8M9.6 18.2L12 15.8L14.4 18.2"/><path d="M2.4 12H8.2M5.8 9.6L8.2 12L5.8 14.4"/><path d="M21.6 12H15.8M18.2 9.6L15.8 12L18.2 14.4"/></svg>`;

const THREE_VERT_SQUARES_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="10.2" y="4.2" width="3.6" height="3.6" rx="0.6"/><rect x="10.2" y="10.2" width="3.6" height="3.6" rx="0.6"/><rect x="10.2" y="16.2" width="3.6" height="3.6" rx="0.6"/></svg>`;

const THREE_HORIZ_SQUARES_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4.2" y="10.2" width="3.6" height="3.6" rx="0.6"/><rect x="10.2" y="10.2" width="3.6" height="3.6" rx="0.6"/><rect x="16.2" y="10.2" width="3.6" height="3.6" rx="0.6"/></svg>`;

const CHECK_CIRCLE_OUTLINE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.2L10.9 14.6L15.8 9.6"/></svg>`;

const CHECK_CIRCLE_FILLED_SVG = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="currentColor"/><path d="M8.2 12.2L10.8 14.8L16.0 9.4" stroke="var(--sl-bg, #070708)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const DELETE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`;

const MOVE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/><path d="M12 11l3 3-3 3"/><path d="M9 14h6"/></svg>`;

const LOCK_CLOSED_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="11" width="15" height="9.5" rx="2"/><path d="M7.5 11V7.5a4.5 4.5 0 0 1 9 0V11"/></svg>`;

const LOCK_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="11" width="15" height="9.5" rx="2"/><path d="M7.5 11V7.5a4.5 4.5 0 0 1 8.5-2.2"/></svg>`;

const SORT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5v14M4.5 8.5L8 5l3.5 3.5"/><path d="M16 19V5M12.5 15.5L16 19l3.5-3.5"/></svg>`;

const PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;

const CLOSE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`;

const SUBTEXT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="18" y2="12"/><line x1="4" y1="17" x2="13" y2="17"/></svg>`;

const SWAP_HORIZ_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 16l-4-4 4-4"/><path d="M3 12h18"/><path d="M17 8l4 4-4 4"/></svg>`;

const CHEVRON_DOWN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;

const CHEVRON_UP_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>`;

const CHEVRON_LEFT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>`;

const CHEVRON_RIGHT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;

const CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>`;

function setSvg(el, svg) {
    el.innerHTML = svg;
}

// ---------------------------------------------------------------------------
// Date, Timestamp & Color System (Matching Task Swiper Android Exactly)
// ---------------------------------------------------------------------------

const COLOR_DATE_BLUE = [0x1D, 0x9B, 0xF0];   // #1D9BF0
const COLOR_DATE_PURPLE = [0xA8, 0x55, 0xF7]; // #A855F7
const COLOR_DELETE_RED = [0xF4, 0x21, 0x2E];  // #F4212E

function lerpRgbHex(a, b, t) {
    const clamped = Math.max(0, Math.min(1, t));
    const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
    const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
    const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bl.toString(16).padStart(2, "0")}`;
}

function todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function addDaysIso(isoDate, deltaDays) {
    const parts = parseIsoDateParts(isoDate);
    if (!parts) return todayIsoDate();
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function parseIsoDateParts(iso) {
    if (!iso || typeof iso !== "string") return null;
    const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return [y, mo, d];
}

function daysBetweenIso(startIso, endIso) {
    const a = parseIsoDateParts(startIso);
    const b = parseIsoDateParts(endIso);
    if (!a || !b) return null;
    const msA = Date.UTC(a[0], a[1] - 1, a[2]);
    const msB = Date.UTC(b[0], b[1] - 1, b[2]);
    return Math.round((msB - msA) / 86400000);
}

function getScheduleColor(dueDate, uncolored = "var(--sl-text-muted)", today = todayIsoDate()) {
    if (!dueDate) return "var(--sl-text-muted)";
    if (dueDate < today) return "#F4212E";
    if (dueDate === today) return "#1D9BF0";
    return uncolored;
}

function getExpirationColor(expireDate, expireSetDate, today = todayIsoDate()) {
    if (!expireDate) return "var(--sl-text-muted)";
    const remaining = daysBetweenIso(today, expireDate);
    if (remaining == null) return "var(--sl-text-muted)";
    if (remaining <= 0) return "#F4212E";
    const recordedSpan = expireSetDate ? daysBetweenIso(expireSetDate, expireDate) : null;
    const totalDays = (recordedSpan != null && recordedSpan > 0) ? recordedSpan : Math.max(remaining, 30);
    const progress = Math.max(0, Math.min(1, 1 - remaining / totalDays));
    if (progress <= 0.5) {
        return lerpRgbHex(COLOR_DATE_BLUE, COLOR_DATE_PURPLE, progress * 2);
    }
    return lerpRgbHex(COLOR_DATE_PURPLE, COLOR_DELETE_RED, (progress - 0.5) * 2);
}

function formatTimeForDisplay(time24) {
    if (!time24) return null;
    const m = time24.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
}

function formatDateLabel(isoDate, time24 = null, today = todayIsoDate()) {
    const parts = parseIsoDateParts(isoDate);
    if (!parts) return null;
    const diff = daysBetweenIso(today, isoDate);
    let dateText;
    if (diff === -1) dateText = "Yesterday";
    else if (diff === 0) dateText = "Today";
    else if (diff === 1) dateText = "Tomorrow";
    else {
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        const todayYear = parseIsoDateParts(today)[0];
        const opts = parts[0] === todayYear
            ? { weekday: "short", month: "short", day: "numeric" }
            : { month: "short", day: "numeric", year: "numeric" };
        dateText = dt.toLocaleDateString(undefined, opts);
    }
    const tLabel = formatTimeForDisplay(time24);
    return tLabel ? `${dateText} · ${tLabel}` : dateText;
}

function formatUtcIsoTimestamp(millis) {
    if (!millis || millis <= 0) return null;
    const d = new Date(millis);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function parseUtcIsoTimestamp(raw) {
    if (!raw || typeof raw !== "string") return null;
    const ms = Date.parse(raw.trim());
    return Number.isNaN(ms) ? null : ms;
}

function formatCompactAge(timestampMillis, nowMillis = Date.now()) {
    if (!timestampMillis || timestampMillis <= 0) return null;
    const diffMs = Math.max(0, nowMillis - timestampMillis);
    const minutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(diffMs / 3600000);
    const days = Math.floor(diffMs / 86400000);
    if (minutes < 1) return "now";
    if (hours < 1) return `${minutes}m`;
    if (days < 1) return `${hours}h`;
    if (days < 365) return `${days}d`;
    return `${Math.floor(days / 365)}y`;
}

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function generateId() {
    return "i_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function stripSingleIndent(line) {
    if (line.startsWith("\t")) return line.slice(1);
    if (line.startsWith("  ")) return line.slice(2);
    return line.replace(/^\s+/, "");
}

function decodeBoldPin(text) {
    const trimmed = (text || "").trim();
    const boldMatch = trimmed.match(/^\*\*(.+)\*\*$/);
    if (boldMatch && !boldMatch[1].includes("**")) {
        return { title: boldMatch[1].trim(), pinned: true };
    }
    return { title: trimmed, pinned: false };
}

function encodeBoldPin(title, pinned) {
    const clean = (title || "").replace(/\r?\n/g, " ").trim();
    return pinned ? `**${clean}**` : clean;
}

// ---------------------------------------------------------------------------
// Google Tasks–Rich Markdown Parser & Serializer
// ---------------------------------------------------------------------------

const SUBTASK_CHECKBOX_REGEX = /^[-*+]\s+\[([ xX])\]\s+(.*)$/;
const TOP_COMPLETED_CHECKBOX_REGEX = /^(\s*(?:[-*+•◦▪▫–—]|\d+[.)])?\s*\[[xX]\]\s+|[☑☒✓✔]\s+)(.*)$/;
const TOP_UNCHECKED_CHECKBOX_REGEX = /^(\s*(?:[-*+•◦▪▫–—]|\d+[.)])?\s*\[\s?\]\s+|☐\s+)(.*)$/;
const TOP_BULLET_REGEX = /^(\s*(?:[-*+•◦▪▫–—]|\d+[.)]|>)\s+)(.*)$/;
const HEADING_REGEX = /^#{1,6}\s+.*$/;
const INLINE_META_REGEX = /\s*\[(schedule|expire|expire-set|updated)::\s*([^\]]+)\]/gi;
const SCHEDULE_VALUE_REGEX = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?$/;

function extractInlineMetadata(raw) {
    let dueDate = null;
    let dueTime = null;
    let deadlineDate = null;
    let deadlineSetDate = null;
    let updatedAt = null;

    const cleanText = (raw || "").replace(INLINE_META_REGEX, (_, rawKey, rawVal) => {
        const key = String(rawKey).toLowerCase();
        const val = String(rawVal).trim();
        if (key === "schedule") {
            const m = val.match(SCHEDULE_VALUE_REGEX);
            if (m) {
                dueDate = m[1];
                if (m[2]) {
                    const [h, min] = m[2].split(":").map(Number);
                    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
                        dueTime = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
                    }
                }
            }
        } else if (key === "expire") {
            if (parseIsoDateParts(val)) deadlineDate = val;
        } else if (key === "expire-set") {
            if (parseIsoDateParts(val)) deadlineSetDate = val;
        } else if (key === "updated") {
            const parsedMs = parseUtcIsoTimestamp(val);
            if (parsedMs != null) updatedAt = parsedMs;
        }
        return "";
    }).trim();

    return { cleanText, dueDate, dueTime, deadlineDate, deadlineSetDate, updatedAt };
}

function parseMarkdownToListData(rawText) {
    const text = (rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let frontmatter = "";
    let body = text;

    const fmMatch = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (fmMatch) {
        frontmatter = fmMatch[0];
        body = text.slice(fmMatch[0].length);
    }

    const lines = body.split("\n");
    const items = [];
    let currentItem = null;
    let currentSubtask = null;

    let checkboxCount = 0;
    let bulletCount = 0;
    let plainCount = 0;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (line.trim() === "") {
            currentItem = null;
            currentSubtask = null;
            continue;
        }

        const isIndented = line.startsWith("  ") || line.startsWith("\t");
        if (isIndented && currentItem) {
            const afterOne = stripSingleIndent(line);
            const isDoubleIndented = afterOne.startsWith("  ") || afterOne.startsWith("\t");

            if (isDoubleIndented && currentSubtask) {
                let subNoteLine = stripSingleIndent(afterOne);
                if (subNoteLine.startsWith("> ")) subNoteLine = subNoteLine.slice(2);
                else if (subNoteLine === ">") subNoteLine = "";
                currentSubtask._noteLines.push(subNoteLine);
                continue;
            }

            const subMatch = afterOne.trim().match(SUBTASK_CHECKBOX_REGEX);
            if (subMatch) {
                const subCompleted = subMatch[1].toLowerCase() === "x";
                const subTitle = subMatch[2].trim();
                if (subTitle) {
                    const sub = {
                        id: generateId(),
                        title: subTitle,
                        completed: subCompleted,
                        _noteLines: []
                    };
                    currentItem.subtasks.push(sub);
                    currentSubtask = sub;
                }
                continue;
            }

            currentSubtask = null;
            let noteLine = afterOne;
            if (noteLine.startsWith("> ")) noteLine = noteLine.slice(2);
            else if (noteLine === ">") noteLine = "";
            currentItem._noteLines.push(noteLine);
            continue;
        }

        currentSubtask = null;
        if (HEADING_REGEX.test(line.trim())) {
            currentItem = null;
            continue;
        }

        let prefix = "";
        let content = line;
        let completed = false;

        const completedMatch = line.match(TOP_COMPLETED_CHECKBOX_REGEX);
        const uncheckedMatch = !completedMatch ? line.match(TOP_UNCHECKED_CHECKBOX_REGEX) : null;
        const bulletMatch = (!completedMatch && !uncheckedMatch) ? line.match(TOP_BULLET_REGEX) : null;

        if (completedMatch) {
            completed = true;
            prefix = "- [ ] ";
            content = completedMatch[2];
            checkboxCount++;
        } else if (uncheckedMatch) {
            prefix = uncheckedMatch[1];
            content = uncheckedMatch[2];
            checkboxCount++;
        } else if (bulletMatch) {
            prefix = bulletMatch[1];
            content = bulletMatch[2];
            bulletCount++;
        } else {
            prefix = "";
            content = line.trim();
            plainCount++;
        }

        const meta = extractInlineMetadata(content);
        const decoded = decodeBoldPin(meta.cleanText);
        if (!decoded.title) {
            currentItem = null;
            continue;
        }

        currentItem = {
            id: generateId(),
            prefix,
            title: decoded.title,
            pinned: decoded.pinned,
            completed,
            dueDate: meta.dueDate,
            dueTime: meta.dueTime,
            deadlineDate: meta.deadlineDate,
            deadlineSetDate: meta.deadlineSetDate,
            updatedAt: meta.updatedAt,
            _noteLines: [],
            subtasks: []
        };
        items.push(currentItem);
    }

    for (const item of items) {
        item.note = item._noteLines.join("\n").trimEnd();
        delete item._noteLines;
        for (const sub of item.subtasks) {
            sub.note = sub._noteLines.join("\n").trimEnd();
            delete sub._noteLines;
        }
    }

    // Default to standard Google Tasks Markdown checkboxes (`- [ ] `) unless the file is explicitly plain-lines legacy
    let defaultPrefix = "- [ ] ";
    if (checkboxCount === 0 && plainCount > 0 && plainCount >= bulletCount) {
        defaultPrefix = "";
    } else if (checkboxCount === 0 && bulletCount > plainCount) {
        defaultPrefix = "- ";
    }

    return { frontmatter, defaultPrefix, items };
}

function serializeItemBlock(item) {
    const cleanTitle = (item.title || "").replace(/\r?\n/g, " ").trim();
    const encodedTitle = encodeBoldPin(cleanTitle, Boolean(item.pinned));
    const prefix = item.completed ? "- [x] " : (item.prefix != null ? item.prefix : "- [ ] ");

    let line = `${prefix}${encodedTitle}`;
    if (item.dueDate) {
        const sched = item.dueTime ? `${item.dueDate} ${item.dueTime}` : item.dueDate;
        line += ` [schedule:: ${sched}]`;
    }
    if (item.deadlineDate) {
        line += ` [expire:: ${item.deadlineDate}]`;
        if (item.deadlineSetDate) {
            line += ` [expire-set:: ${item.deadlineSetDate}]`;
        }
    }
    const updatedIso = formatUtcIsoTimestamp(item.updatedAt);
    if (updatedIso) {
        line += ` [updated:: ${updatedIso}]`;
    }

    const out = [line];

    if (item.note && item.note.trim().length > 0) {
        const noteLines = item.note.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd().split("\n");
        for (const nl of noteLines) {
            out.push(`  ${nl}`);
        }
    }

    const subtasks = Array.isArray(item.subtasks) ? item.subtasks : [];
    const orderedSubtasks = [
        ...subtasks.filter(s => !s.completed),
        ...subtasks.filter(s => s.completed)
    ];
    for (const sub of orderedSubtasks) {
        const subTitle = (sub.title || "").replace(/\r?\n/g, " ").trim();
        if (!subTitle) continue;
        const marker = sub.completed ? "  - [x] " : "  - [ ] ";
        out.push(`${marker}${subTitle}`);
        if (sub.note && sub.note.trim().length > 0) {
            const subNoteLines = sub.note.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trimEnd().split("\n");
            for (const snl of subNoteLines) {
                out.push(`    ${snl}`);
            }
        }
    }

    return out.join("\n");
}

function serializeListDataToMarkdown(data) {
    const chunks = [];

    if (data.frontmatter && data.frontmatter.trim()) {
        chunks.push(data.frontmatter.replace(/\n+$/, ""));
    }

    const active = data.items.filter(it => !it.completed);
    const completed = data.items.filter(it => it.completed);
    const pinnedActive = active.filter(it => it.pinned);
    const unpinnedActive = active.filter(it => !it.pinned);
    const activeOrdered = [...pinnedActive, ...unpinnedActive];

    if (activeOrdered.length > 0) {
        chunks.push(activeOrdered.map(serializeItemBlock).join("\n"));
    }

    if (completed.length > 0) {
        chunks.push("## Completed\n" + completed.map(serializeItemBlock).join("\n"));
    }

    return chunks.join("\n\n") + (chunks.length > 0 ? "\n" : "");
}

function insertItemBlockIntoMarkdown(rawText, itemBlock) {
    const text = (rawText || "").replace(/\r\n/g, "\n");
    const fmMatch = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (fmMatch) {
        const fm = fmMatch[0].replace(/\n+$/, "");
        const rest = text.slice(fmMatch[0].length).replace(/^\n+/, "");
        if (!rest.trim()) {
            return `${fm}\n\n${itemBlock}\n`;
        }
        return `${fm}\n\n${itemBlock}\n${rest}`;
    }
    const clean = text.replace(/^\n+/, "");
    if (!clean.trim()) return `${itemBlock}\n`;
    return `${itemBlock}\n${clean}`;
}

// ---------------------------------------------------------------------------
// Move Item Modal (GitHub-Bordered Obsidian Dark Picker)
// ---------------------------------------------------------------------------

class MoveItemModal extends Modal {
    constructor(app, plugin, currentFile, item, onMoveConfirmed) {
        super(app);
        this.plugin = plugin;
        this.currentFile = currentFile;
        this.item = item;
        this.onMoveConfirmed = onMoveConfirmed;
        this.searchQuery = "";
    }

    getSwipableFiles() {
        return this.plugin.getSortedSwipableFiles().filter(f =>
            !this.currentFile || f.path !== this.currentFile.path
        );
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("sl-move-modal");

        const header = contentEl.createDiv({ cls: "sl-modal-header" });
        header.createEl("h3", { text: "Move to list" });
        header.createDiv({ cls: "sl-modal-subtitle", text: this.item.title });

        const searchWrap = contentEl.createDiv({ cls: "sl-modal-search-wrap" });
        const searchInput = searchWrap.createEl("input", {
            type: "text",
            placeholder: "Filter lists...",
            cls: "sl-modal-input"
        });
        searchInput.addEventListener("input", () => {
            this.searchQuery = searchInput.value.trim().toLowerCase();
            this.renderList(listContainer);
        });

        const listContainer = contentEl.createDiv({ cls: "sl-modal-list" });
        this.renderList(listContainer);

        const createWrap = contentEl.createDiv({ cls: "sl-modal-create" });
        const newInput = createWrap.createEl("input", {
            type: "text",
            placeholder: "Or create new list & move...",
            cls: "sl-modal-input"
        });
        const createBtn = createWrap.createEl("button", {
            text: "Create & Move",
            cls: "sl-modal-create-btn"
        });

        const handleCreate = async () => {
            const rawName = newInput.value.trim().replace(/[\\/:*?"<>|]/g, "");
            if (!rawName) return;
            const folderPath = this.currentFile && this.currentFile.parent && this.currentFile.parent.path !== "/"
                ? this.currentFile.parent.path + "/"
                : "";
            const newPath = `${folderPath}${rawName}.md`;
            let targetFile = this.app.vault.getAbstractFileByPath(newPath);
            if (!targetFile) {
                targetFile = await this.app.vault.create(
                    newPath,
                    `---\n${ALT_FRONTMATTER_KEY}: true\n${FRONTMATTER_KEY}: true\n---\n\n`
                );
            }
            if (targetFile instanceof TFile) {
                this.close();
                await this.onMoveConfirmed(targetFile);
            }
        };

        createBtn.addEventListener("click", handleCreate);
        newInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") handleCreate();
        });
    }

    renderList(container) {
        container.empty();
        const files = this.getSwipableFiles().filter(f =>
            !this.searchQuery ||
            f.basename.toLowerCase().includes(this.searchQuery) ||
            f.path.toLowerCase().includes(this.searchQuery)
        );

        if (files.length === 0) {
            const emptyEl = container.createDiv({ cls: "sl-modal-empty" });
            emptyEl.setText(
                this.searchQuery
                    ? "No matching lists."
                    : "No other Task Swiper lists yet. Enable another note from its three-dot menu or create one below."
            );
            return;
        }

        for (const file of files) {
            const row = container.createDiv({ cls: "sl-modal-list-item" });
            const iconEl = row.createSpan({ cls: "sl-modal-list-icon" });
            setIcon(iconEl, "list");

            const info = row.createDiv({ cls: "sl-modal-list-info" });
            info.createDiv({ cls: "sl-modal-list-name", text: file.basename });
            if (file.parent && file.parent.path && file.parent.path !== "/") {
                info.createDiv({ cls: "sl-modal-list-path", text: file.parent.path });
            }

            const arrowEl = row.createSpan({ cls: "sl-modal-list-arrow" });
            setIcon(arrowEl, "chevron-right");

            row.addEventListener("click", async () => {
                this.close();
                await this.onMoveConfirmed(file);
            });
        }
    }

    onClose() {
        this.contentEl.empty();
    }
}

// ---------------------------------------------------------------------------
// Simple Create / Rename List Modal
// ---------------------------------------------------------------------------

class ListNameModal extends Modal {
    constructor(app, titleText, placeholder, initialValue, buttonText, onSubmit) {
        super(app);
        this.titleText = titleText;
        this.placeholder = placeholder;
        this.initialValue = initialValue || "";
        this.buttonText = buttonText;
        this.onSubmit = onSubmit;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("sl-new-list-modal");

        const header = contentEl.createDiv({ cls: "sl-modal-header" });
        header.createEl("h3", { text: this.titleText });

        const wrap = contentEl.createDiv({ cls: "sl-modal-create" });
        wrap.style.borderTop = "none";
        wrap.style.paddingTop = "6px";

        const input = wrap.createEl("input", {
            type: "text",
            placeholder: this.placeholder,
            cls: "sl-modal-input"
        });
        input.value = this.initialValue;

        const btn = wrap.createEl("button", {
            text: this.buttonText,
            cls: "sl-modal-create-btn"
        });

        const submit = async () => {
            const clean = input.value.trim().replace(/[\\/:*?"<>|]/g, "");
            if (!clean) return;
            this.close();
            await this.onSubmit(clean);
        };

        btn.addEventListener("click", submit);
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") submit();
        });
        requestAnimationFrame(() => {
            input.focus();
            input.select();
        });
    }

    onClose() {
        this.contentEl.empty();
    }
}

// ---------------------------------------------------------------------------
// Custom Task Swiper TextFileView
// ---------------------------------------------------------------------------

class SwipeListView extends TextFileView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
        this.listData = { frontmatter: "", defaultPrefix: "- [ ] ", items: [] };
        this.expandedItemIds = new Set();
        this.heldItemIds = new Set();
        this.secondaryActionsItemIds = new Set();
        this.subtaskAddOpenIds = new Set();
        this.selectedItemId = null;
        this.editingItemId = null;
        this.quickActionsItemId = null;
        this.level2ItemId = null;
        this.isCompletedSectionExpanded = false;
        this.activePanel = null; // null | "lists" | "sort" | "completed" | "more"
        this.activeCalendarPicker = null; // { title, showTime, initialDate, initialTime, onConfirm, onClear }
        this.isComposerOpen = false;
        this.composerShowSubtext = false;
        this.composerPinned = false;
        this.composerDraftTitle = "";
        this.composerDraftSubtext = "";
        this.composerDueDate = null;
        this.composerDueTime = null;
        this.composerDeadlineDate = null;
        this.undoState = null;
        this.undoTimer = null;
        this._vpHandler = null;
        this._winResizeHandler = null;
        this._navObserver = null;
        this._navTransHandler = null;
        this._kbRecheckTimers = [];
        this._scrollFadeTimer = null;
        this._activeSwipeReset = null;
    }

    getViewType() {
        return VIEW_TYPE_SWIPE_LIST;
    }

    getDisplayText() {
        return this.file ? this.file.basename : "Task Swiper";
    }

    getIcon() {
        return "list";
    }

    onPaneMenu(menu, source) {
        menu.addItem((item) => {
            item
                .setTitle("Switch to Markdown View")
                .setIcon("file-text")
                .onClick(async () => {
                    if (this.file) {
                        await this.save();
                        await this.plugin.setSwipableMode(this.leaf, this.file, false);
                    }
                });
        });
        menu.addSeparator();
        super.onPaneMenu(menu, source);
    }

    getViewData() {
        return serializeListDataToMarkdown(this.listData);
    }

    setViewData(data, clear) {
        if (clear) {
            this.expandedItemIds.clear();
            this.heldItemIds.clear();
            this.secondaryActionsItemIds.clear();
            this.subtaskAddOpenIds.clear();
            this.selectedItemId = null;
            this.editingItemId = null;
            this.quickActionsItemId = null;
            this.level2ItemId = null;
            this.activePanel = null;
            this.activeCalendarPicker = null;
            this.isComposerOpen = false;
        }
        this.listData = parseMarkdownToListData(data);
        this.render();
    }

    clear() {
        this.listData = { frontmatter: "", defaultPrefix: "- [ ] ", items: [] };
        this.expandedItemIds.clear();
        this.heldItemIds.clear();
        this.secondaryActionsItemIds.clear();
        this.subtaskAddOpenIds.clear();
        this.selectedItemId = null;
        this.editingItemId = null;
        this.quickActionsItemId = null;
        this.level2ItemId = null;
        this.activePanel = null;
        this.activeCalendarPicker = null;
        this.isComposerOpen = false;
        if (this.contentEl) {
            this.contentEl.empty();
        }
    }

    async onOpen() {
        await super.onOpen();
        this.contentEl.addClass("sl-view-root");
        this.setupViewportListener();
    }

    async onClose() {
        if (this.undoTimer) clearTimeout(this.undoTimer);
        if (this._scrollFadeTimer) clearTimeout(this._scrollFadeTimer);
        this.teardownViewportListener();
        await super.onClose();
    }

    scheduleKeyboardRechecks() {
        this.clearKeyboardRechecks();
        for (const delay of [80, 220, 420]) {
            const id = setTimeout(() => this.updateKeyboardOffset(), delay);
            this._kbRecheckTimers.push(id);
        }
    }

    clearKeyboardRechecks() {
        if (this._kbRecheckTimers && this._kbRecheckTimers.length > 0) {
            for (const id of this._kbRecheckTimers) clearTimeout(id);
            this._kbRecheckTimers = [];
        }
    }

    setupViewportListener() {
        if (this._vpHandler || this._winResizeHandler) return;

        const onViewportChange = () => {
            this.updateKeyboardOffset();
            if (this.isComposerOpen) {
                this.scheduleKeyboardRechecks();
            }
        };

        if (window.visualViewport) {
            this._vpHandler = onViewportChange;
            window.visualViewport.addEventListener("resize", this._vpHandler);
            window.visualViewport.addEventListener("scroll", this._vpHandler);
        }

        this._winResizeHandler = onViewportChange;
        window.addEventListener("resize", this._winResizeHandler);

        if (document.body.classList.contains("is-mobile")) {
            const navbar = document.querySelector(".mobile-navbar");
            if (navbar && typeof MutationObserver !== "undefined") {
                this._navObserver = new MutationObserver(() => this.updateKeyboardOffset());
                this._navObserver.observe(navbar, { attributes: true, attributeFilter: ["class", "style"] });
                this._navTransHandler = () => this.updateKeyboardOffset();
                navbar.addEventListener("transitionend", this._navTransHandler);
            }
        }
    }

    teardownViewportListener() {
        this.clearKeyboardRechecks();
        if (window.visualViewport && this._vpHandler) {
            window.visualViewport.removeEventListener("resize", this._vpHandler);
            window.visualViewport.removeEventListener("scroll", this._vpHandler);
            this._vpHandler = null;
        }
        if (this._winResizeHandler) {
            window.removeEventListener("resize", this._winResizeHandler);
            this._winResizeHandler = null;
        }
        if (this._navObserver) {
            this._navObserver.disconnect();
            this._navObserver = null;
        }
        if (this._navTransHandler) {
            const navbar = document.querySelector(".mobile-navbar");
            if (navbar) navbar.removeEventListener("transitionend", this._navTransHandler);
            this._navTransHandler = null;
        }
    }

    getMobileNavbarOverlap(rootRect) {
        if (!document.body.classList.contains("is-mobile")) return 0;
        const winH = window.innerHeight || 0;
        if (winH <= 0) return 0;

        let highestTop = Infinity;
        const checkEl = (el) => {
            if (!el || (this.contentEl && this.contentEl.contains(el))) return;
            const style = window.getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) < 0.1) {
                return;
            }
            const rect = el.getBoundingClientRect();
            if (rect.height < 24 || rect.height > 150 || rect.width < 24) return;
            if (rect.top < winH * 0.70 || rect.top >= rootRect.bottom - 2) return;
            if (rect.bottom > winH + 6) return;
            if (rect.top < highestTop) highestTop = rect.top;
        };

        const selectors = [
            ".mobile-navbar",
            ".mobile-navbar > *",
            ".mobile-navbar .clickable-icon",
            ".mobile-navbar button",
            ".mobile-navbar-action",
            ".mobile-navbar-actions",
            ".mobile-toolbar",
            ".mobile-quick-switcher-button",
            ".workspace > .clickable-icon",
            ".app-container > .clickable-icon",
            "button.mobile-navbar-action"
        ];
        const seen = new Set();
        for (const sel of selectors) {
            const nodes = document.querySelectorAll(sel);
            for (const el of nodes) {
                if (seen.has(el)) continue;
                seen.add(el);
                checkEl(el);
            }
        }

        // Also catch any fixed/absolute floating Obsidian mobile controls (e.g., floating '+' FAB or pill)
        const floatingNodes = document.querySelectorAll(".app-container button, .app-container .clickable-icon, body > div > button");
        for (const el of floatingNodes) {
            if (seen.has(el) || (this.contentEl && this.contentEl.contains(el))) continue;
            const style = window.getComputedStyle(el);
            if (style.position === "fixed" || style.position === "absolute") {
                seen.add(el);
                checkEl(el);
            }
        }

        if (!Number.isFinite(highestTop)) return 0;
        const overlap = Math.round(rootRect.bottom - highestTop);
        return overlap > 0 ? overlap + 16 : 0;
    }

    updateKeyboardOffset() {
        if (!this.contentEl) return;
        const rootRect = this.contentEl.getBoundingClientRect();
        let isKbOpen = false;
        let kbOverlap = 0;

        if (window.visualViewport) {
            const vv = window.visualViewport;
            const kbInset = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
            isKbOpen = kbInset > 120;
            kbOverlap = isKbOpen ? Math.max(0, Math.round(rootRect.bottom - (vv.offsetTop + vv.height))) : 0;
        }

        this.contentEl.toggleClass("sl-kb-open", isKbOpen);

        const isMobile = document.body.classList.contains("is-mobile");
        const navOffset = isKbOpen ? 0 : this.getMobileNavbarOverlap(rootRect);
        const mobileFallback = (!isKbOpen && isMobile) ? 116 : 14;
        const offsetPx = isKbOpen ? (kbOverlap + 10) : Math.max(navOffset, mobileFallback);
        this.contentEl.style.setProperty("--sl-kb-offset", `${offsetPx}px`);
    }

    commitChange() {
        this.requestSave();
        this.render();
    }

    showUndoBanner(message, type, undoCallback) {
        if (this.undoTimer) clearTimeout(this.undoTimer);
        this.undoState = { message, type, undoCallback };
        this.renderUndoToast();
        this.undoTimer = setTimeout(() => {
            this.undoState = null;
            this.renderUndoToast();
        }, 5500);
    }

    renderUndoToast() {
        const existing = this.contentEl.querySelector(".sl-undo-toast");
        if (existing) existing.remove();
        if (!this.undoState) return;

        const typeCls = this.undoState.type === "complete"
            ? "sl-undo-complete"
            : (this.undoState.type === "delete" ? "sl-undo-delete" : "sl-undo-move");

        const toast = this.contentEl.createDiv({ cls: `sl-undo-toast ${typeCls}` });
        toast.createSpan({ cls: "sl-undo-msg", text: this.undoState.message });
        const btn = toast.createEl("button", { cls: "sl-undo-btn", text: "Undo" });
        btn.addEventListener("click", async () => {
            const cb = this.undoState.undoCallback;
            this.undoState = null;
            if (this.undoTimer) clearTimeout(this.undoTimer);
            toast.remove();
            if (cb) await cb();
        });
    }

    getSortMode() {
        const raw = this.plugin.settings.sortMode || "manual";
        return ["manual", "recent", "schedule", "expiration", "alphabetical"].includes(raw) ? raw : "manual";
    }

    isStarredOnTop(mode) {
        const map = this.plugin.settings.starredOnTopBySort || DEFAULT_SETTINGS.starredOnTopBySort;
        return map[mode] !== false;
    }

    getOrderedActiveItems() {
        const active = this.listData.items.filter(it => !it.completed);
        const mode = this.getSortMode();
        const starredOnTop = this.isStarredOnTop(mode);

        const sortSubset = (arr) => {
            if (mode === "recent") {
                return [...arr].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            }
            if (mode === "schedule") {
                return [...arr].sort((a, b) => {
                    if (!a.dueDate && !b.dueDate) return 0;
                    if (!a.dueDate) return 1;
                    if (!b.dueDate) return -1;
                    const cmpDate = a.dueDate.localeCompare(b.dueDate);
                    if (cmpDate !== 0) return cmpDate;
                    return (a.dueTime || "99:99").localeCompare(b.dueTime || "99:99");
                });
            }
            if (mode === "expiration") {
                return [...arr].sort((a, b) => {
                    if (!a.deadlineDate && !b.deadlineDate) return 0;
                    if (!a.deadlineDate) return 1;
                    if (!b.deadlineDate) return -1;
                    return a.deadlineDate.localeCompare(b.deadlineDate);
                });
            }
            if (mode === "alphabetical") {
                return [...arr].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
            }
            return [...arr];
        };

        if (starredOnTop) {
            const pinned = sortSubset(active.filter(it => it.pinned));
            const unpinned = sortSubset(active.filter(it => !it.pinned));
            return [...pinned, ...unpinned];
        }
        return sortSubset(active);
    }

    getCompletedItems() {
        return this.listData.items
            .filter(it => it.completed)
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    applyDomOrderToData(listEl) {
        const wrappers = Array.from(listEl.querySelectorAll(":scope > .sl-swipe-wrapper"));
        const activeItems = this.listData.items.filter(it => !it.completed);
        const completedItems = this.listData.items.filter(it => it.completed);
        const idMap = new Map(activeItems.map(it => [it.id, it]));
        const domOrdered = [];
        for (const w of wrappers) {
            const id = w.dataset.itemId;
            if (id && idMap.has(id)) {
                domOrdered.push(idMap.get(id));
            }
        }
        if (domOrdered.length !== activeItems.length) return;

        const starredOnTop = this.isStarredOnTop(this.getSortMode());
        const nextActive = starredOnTop
            ? [...domOrdered.filter(it => it.pinned), ...domOrdered.filter(it => !it.pinned)]
            : domOrdered;

        this.listData.items = [...nextActive, ...completedItems];
        this.commitChange();
    }

    collapseUnheld(exceptId = null) {
        for (const id of Array.from(this.expandedItemIds)) {
            if (id !== exceptId && !this.heldItemIds.has(id)) {
                this.expandedItemIds.delete(id);
                this.secondaryActionsItemIds.delete(id);
            }
        }
    }

    toggleExpandItem(item) {
        this.quickActionsItemId = null;
        if (this.expandedItemIds.has(item.id)) {
            if (!this.heldItemIds.has(item.id)) {
                this.expandedItemIds.delete(item.id);
                this.secondaryActionsItemIds.delete(item.id);
                if (this.selectedItemId === item.id) this.selectedItemId = null;
            }
        } else {
            this.collapseUnheld(item.id);
            this.expandedItemIds.add(item.id);
            this.selectedItemId = item.id;
        }
        this.render();
    }

    toggleLockItem(item) {
        if (this.heldItemIds.has(item.id)) {
            this.heldItemIds.delete(item.id);
        } else {
            this.heldItemIds.add(item.id);
            this.expandedItemIds.add(item.id);
        }
        if (navigator.vibrate) navigator.vibrate(10);
        this.render();
    }

    togglePinItem(item) {
        item.pinned = !item.pinned;
        item.updatedAt = Date.now();
        if (item.pinned && !item.completed) {
            const idx = this.listData.items.findIndex(it => it.id === item.id);
            if (idx > 0) {
                const [moved] = this.listData.items.splice(idx, 1);
                this.listData.items.unshift(moved);
            }
        }
        if (navigator.vibrate) navigator.vibrate(10);
        this.commitChange();
    }

    toggleCompleteItem(item) {
        const wasCompleted = Boolean(item.completed);
        item.completed = !wasCompleted;
        item.updatedAt = Date.now();
        this.expandedItemIds.delete(item.id);
        this.heldItemIds.delete(item.id);
        this.secondaryActionsItemIds.delete(item.id);
        if (this.selectedItemId === item.id) this.selectedItemId = null;
        if (this.level2ItemId === item.id) this.level2ItemId = null;
        if (this.quickActionsItemId === item.id) this.quickActionsItemId = null;
        if (navigator.vibrate) navigator.vibrate(12);
        this.commitChange();

        if (!wasCompleted) {
            this.showUndoBanner(`Completed "${item.title.slice(0, 36)}"`, "complete", async () => {
                item.completed = false;
                item.updatedAt = Date.now();
                this.commitChange();
            });
        }
    }

    openSchedulePickerForItem(item) {
        this.activeCalendarPicker = {
            title: "Schedule",
            showTime: true,
            initialDate: item.dueDate,
            initialTime: item.dueTime,
            onConfirm: (dateIso, time24) => {
                item.dueDate = dateIso;
                item.dueTime = dateIso ? (time24 || null) : null;
                item.updatedAt = Date.now();
                this.activeCalendarPicker = null;
                this.commitChange();
            },
            onClear: () => {
                item.dueDate = null;
                item.dueTime = null;
                item.updatedAt = Date.now();
                this.activeCalendarPicker = null;
                this.commitChange();
            }
        };
        this.render();
    }

    openExpirationPickerForItem(item) {
        this.activeCalendarPicker = {
            title: "Expiration",
            showTime: false,
            initialDate: item.deadlineDate,
            initialTime: null,
            onConfirm: (dateIso) => {
                const changed = dateIso !== item.deadlineDate;
                item.deadlineDate = dateIso;
                if (!dateIso) {
                    item.deadlineSetDate = null;
                } else if (changed || !item.deadlineSetDate) {
                    item.deadlineSetDate = todayIsoDate();
                }
                item.updatedAt = Date.now();
                this.activeCalendarPicker = null;
                this.commitChange();
            },
            onClear: () => {
                item.deadlineDate = null;
                item.deadlineSetDate = null;
                item.updatedAt = Date.now();
                this.activeCalendarPicker = null;
                this.commitChange();
            }
        };
        this.render();
    }

    async deleteItem(item) {
        const idx = this.listData.items.findIndex(it => it.id === item.id);
        if (idx === -1) return;
        const removed = this.listData.items.splice(idx, 1)[0];
        this.expandedItemIds.delete(removed.id);
        this.heldItemIds.delete(removed.id);
        this.secondaryActionsItemIds.delete(removed.id);
        if (this.selectedItemId === removed.id) this.selectedItemId = null;
        if (this.editingItemId === removed.id) this.editingItemId = null;
        if (this.level2ItemId === removed.id) this.level2ItemId = null;
        if (this.quickActionsItemId === removed.id) this.quickActionsItemId = null;
        this.commitChange();

        this.showUndoBanner(`Deleted "${removed.title.slice(0, 36)}"`, "delete", async () => {
            this.listData.items.splice(Math.min(idx, this.listData.items.length), 0, removed);
            this.commitChange();
        });
    }

    openMoveModal(item) {
        const modal = new MoveItemModal(this.app, this.plugin, this.file, item, async (targetFile) => {
            await this.moveItemToFile(item, targetFile);
        });
        modal.open();
    }

    async moveItemToFile(item, targetFile) {
        const idx = this.listData.items.findIndex(it => it.id === item.id);
        if (idx === -1) return;

        const itemBlock = serializeItemBlock(item);
        const removed = this.listData.items.splice(idx, 1)[0];
        this.expandedItemIds.delete(removed.id);
        this.heldItemIds.delete(removed.id);
        this.secondaryActionsItemIds.delete(removed.id);
        if (this.selectedItemId === removed.id) this.selectedItemId = null;
        if (this.level2ItemId === removed.id) this.level2ItemId = null;
        if (this.quickActionsItemId === removed.id) this.quickActionsItemId = null;

        try {
            await this.app.vault.process(targetFile, (content) => insertItemBlockIntoMarkdown(content, itemBlock));
            this.commitChange();

            this.showUndoBanner(`Moved to "${targetFile.basename}"`, "move", async () => {
                await this.app.vault.process(targetFile, (content) => {
                    const normalized = content.replace(/\r\n/g, "\n");
                    const idxBlock = normalized.indexOf(itemBlock);
                    if (idxBlock === -1) return content;
                    const before = normalized.slice(0, idxBlock);
                    const after = normalized.slice(idxBlock + itemBlock.length).replace(/^\n/, "");
                    return before + after;
                });
                this.listData.items.splice(Math.min(idx, this.listData.items.length), 0, removed);
                this.commitChange();
            });
        } catch (err) {
            this.listData.items.splice(idx, 0, removed);
            this.render();
            new Notice("Failed to move item: " + err.message);
        }
    }

    triggerItemAction(item, action) {
        if (action === "complete") {
            this.toggleCompleteItem(item);
        } else if (action === "delete") {
            this.deleteItem(item);
        } else if (action === "move") {
            this.openMoveModal(item);
        } else if (action === "details") {
            this.quickActionsItemId = null;
            this.level2ItemId = item.id;
            this.render();
        }
    }

    openCreateListModal() {
        const modal = new ListNameModal(
            this.app,
            "New list",
            "List name...",
            "",
            "Create",
            async (name) => {
                const folderPath = this.file && this.file.parent && this.file.parent.path !== "/"
                    ? this.file.parent.path + "/"
                    : "";
                const newPath = `${folderPath}${name}.md`;
                let targetFile = this.app.vault.getAbstractFileByPath(newPath);
                if (!targetFile) {
                    targetFile = await this.app.vault.create(
                        newPath,
                        `---\n${ALT_FRONTMATTER_KEY}: true\n${FRONTMATTER_KEY}: true\n---\n\n`
                    );
                }
                if (targetFile instanceof TFile) {
                    await this.leaf.openFile(targetFile);
                }
            }
        );
        modal.open();
    }

    openRenameListModal() {
        if (!this.file) return;
        const modal = new ListNameModal(
            this.app,
            "Rename list",
            "New list name...",
            this.file.basename,
            "Rename",
            async (newName) => {
                if (!this.file || newName === this.file.basename) return;
                const folderPath = this.file.parent && this.file.parent.path !== "/"
                    ? this.file.parent.path + "/"
                    : "";
                await this.app.fileManager.renameFile(this.file, `${folderPath}${newName}.md`);
            }
        );
        modal.open();
    }

    // -----------------------------------------------------------------------
    // Main Render
    // -----------------------------------------------------------------------

    render() {
        const container = this.contentEl;
        const prevScrollTop = container.querySelector(".sl-scroll-area")?.scrollTop || 0;
        const prevCompletedScroll = container.querySelector(".sl-completed-rollout-scroll")?.scrollTop || 0;

        container.empty();
        container.addClass("sl-view-root");
        container.toggleClass("sl-composer-open", this.isComposerOpen);
        container.toggleClass("sl-panel-open", Boolean(this.activePanel || this.level2ItemId || this.activeCalendarPicker));

        const activeItems = this.getOrderedActiveItems();
        const completedItems = this.getCompletedItems();
        const starredCount = activeItems.filter(it => it.pinned).length;

        // 1. Compact Pane Header Bar (sits cleanly beneath Obsidian's native top bar)
        const header = container.createDiv({ cls: "sl-header" });
        const headerLeft = header.createDiv({ cls: "sl-header-left" });

        const listSwitchBtn = headerLeft.createEl("button", {
            cls: "sl-list-switcher-btn",
            attr: { "aria-label": "Switch list", title: "Switch list" }
        });
        const countLabel = starredCount > 0
            ? `${activeItems.length} items · ${starredCount} starred`
            : `${activeItems.length} ${activeItems.length === 1 ? "item" : "items"}`;
        listSwitchBtn.createSpan({ cls: "sl-list-switcher-label", text: countLabel });
        const chevWrap = listSwitchBtn.createSpan({ cls: "sl-list-switcher-chevron" });
        setSvg(chevWrap, this.activePanel === "lists" ? CHEVRON_UP_SVG : CHEVRON_DOWN_SVG);
        listSwitchBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.quickActionsItemId = null;
            this.activePanel = this.activePanel === "lists" ? null : "lists";
            this.render();
        });

        const headerActions = header.createDiv({ cls: "sl-header-actions" });

        // Sort icon button (inward-spaced)
        const sortBtn = headerActions.createEl("button", {
            cls: "sl-bar-icon-btn" + (this.activePanel === "sort" ? " sl-active" : ""),
            attr: { "aria-label": "Sort tasks", title: "Sort tasks" }
        });
        setSvg(sortBtn, SORT_SVG);
        sortBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.quickActionsItemId = null;
            this.activePanel = this.activePanel === "sort" ? null : "sort";
            this.render();
        });

        // Completed tasks button (filled squircle check matching completed list items)
        const completedBtn = headerActions.createEl("button", {
            cls: "sl-bar-icon-btn" + (this.activePanel === "completed" ? " sl-active" : ""),
            attr: {
                "aria-label": `Completed tasks (${completedItems.length})`,
                title: `Completed tasks (${completedItems.length})`
            }
        });
        const completedIconWrap = completedBtn.createSpan({ cls: "sl-completed-squircle-icon" });
        setSvg(completedIconWrap, SQUIRCLE_CHECK_FILLED_SVG);
        completedBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.quickActionsItemId = null;
            this.activePanel = this.activePanel === "completed" ? null : "completed";
            this.render();
        });

        // Three solid vertical squares More Options button
        const moreBtn = headerActions.createEl("button", {
            cls: "sl-bar-icon-btn" + (this.activePanel === "more" ? " sl-active" : ""),
            attr: { "aria-label": "More options", title: "More options" }
        });
        setSvg(moreBtn, THREE_VERT_SQUARES_SVG);
        moreBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.quickActionsItemId = null;
            this.activePanel = this.activePanel === "more" ? null : "more";
            this.render();
        });

        // 2. Scrollable Feed Area
        const scrollArea = container.createDiv({ cls: "sl-scroll-area" });
        scrollArea.addEventListener("click", () => {
            if (this.selectedItemId || this.quickActionsItemId || this.expandedItemIds.size > 0) {
                this.selectedItemId = null;
                this.quickActionsItemId = null;
                this.collapseUnheld(null);
                this.render();
            }
        });

        const feedCol = scrollArea.createDiv({ cls: "sl-feed-column" });

        if (activeItems.length === 0 && completedItems.length === 0) {
            const empty = feedCol.createDiv({ cls: "sl-empty-state" });
            empty.createDiv({ cls: "sl-empty-title", text: "Nothing here yet" });
            empty.createDiv({
                cls: "sl-empty-desc",
                text: "Tap the bar below to add an item, or export your lists from Task Swiper."
            });
        } else {
            const listEl = feedCol.createDiv({ cls: "sl-item-list" });
            const canDragReorder = this.getSortMode() === "manual";
            for (const item of activeItems) {
                this.renderItemCard(listEl, scrollArea, item, { allowReorder: canDragReorder });
            }
            if (activeItems.length > 0 && !(this.plugin.settings.showCompletedAtBottom && completedItems.length > 0)) {
                listEl.createDiv({ cls: "sl-list-bottom-divider" });
            }

            // Bottom collapsible Completed (N) section
            if (this.plugin.settings.showCompletedAtBottom && completedItems.length > 0) {
                const secHeader = feedCol.createEl("button", {
                    cls: "sl-completed-section-header",
                    attr: { "aria-expanded": String(this.isCompletedSectionExpanded) }
                });
                secHeader.createSpan({ text: `Completed (${completedItems.length})` });
                const secChev = secHeader.createSpan();
                setSvg(secChev, this.isCompletedSectionExpanded ? CHEVRON_UP_SVG : CHEVRON_DOWN_SVG);
                secHeader.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.isCompletedSectionExpanded = !this.isCompletedSectionExpanded;
                    this.render();
                });

                if (this.isCompletedSectionExpanded) {
                    const compListEl = feedCol.createDiv({ cls: "sl-item-list" });
                    for (const cItem of completedItems) {
                        this.renderItemCard(compListEl, scrollArea, cItem, { allowReorder: false });
                    }
                    compListEl.createDiv({ cls: "sl-list-bottom-divider" });
                }
            }
        }

        // 3. Floating Idle "Add an item..." Pill
        const idleWrap = container.createDiv({ cls: "sl-idle-add-wrap" });
        const idlePill = idleWrap.createEl("button", {
            cls: "sl-idle-add-pill",
            attr: { "aria-label": "Add an item" }
        });
        const pillPlus = idlePill.createSpan();
        setSvg(pillPlus, PLUS_SVG);
        idlePill.createSpan({ text: "Add an item..." });
        idlePill.addEventListener("click", (e) => {
            e.stopPropagation();
            this.activePanel = null;
            this.quickActionsItemId = null;
            this.isComposerOpen = true;
            this.render();
        });

        // 4. Translucent Chat-Style New Item Composer
        if (this.isComposerOpen) {
            this.renderComposerOverlay(container);
        }

        // 5. Directional Dropdown / Edge-to-Edge Rollout Panels
        if (this.activePanel) {
            this.renderActivePanel(container, completedItems, prevCompletedScroll);
        }

        // 6. Level-2 Centered Full-Expanded Focus Card (layers above Completed rollout)
        if (this.level2ItemId) {
            const detailItem = this.listData.items.find(it => it.id === this.level2ItemId);
            if (detailItem) {
                this.renderLevel2Overlay(container, detailItem);
            } else {
                this.level2ItemId = null;
            }
        }

        // 7. Translucent GitHub-Bordered Calendar & Time Picker Dialog (topmost layer)
        if (this.activeCalendarPicker) {
            this.renderCalendarOverlay(container, this.activeCalendarPicker);
        }

        // 8. Overlay Scroll Indicator
        const scrollTrack = container.createDiv({ cls: "sl-scroll-indicator" });
        const scrollThumb = scrollTrack.createDiv({ cls: "sl-scroll-thumb" });

        const updateScrollIndicator = (show) => {
            const scrollHeight = scrollArea.scrollHeight;
            const clientHeight = scrollArea.clientHeight;
            if (scrollHeight <= clientHeight + 8) {
                scrollTrack.removeClass("sl-visible");
                return;
            }
            const trackTop = scrollArea.offsetTop + 6;
            const trackHeight = Math.max(40, clientHeight - 12);
            scrollTrack.style.top = `${trackTop}px`;
            scrollTrack.style.height = `${trackHeight}px`;

            const thumbHeight = Math.max(28, Math.round((clientHeight / scrollHeight) * trackHeight));
            const maxScroll = scrollHeight - clientHeight;
            const scrollRatio = maxScroll > 0 ? scrollArea.scrollTop / maxScroll : 0;
            const thumbTop = Math.round(scrollRatio * (trackHeight - thumbHeight));

            scrollThumb.style.height = `${thumbHeight}px`;
            scrollThumb.style.transform = `translateY(${thumbTop}px)`;

            if (show) {
                scrollTrack.addClass("sl-visible");
                if (this._scrollFadeTimer) clearTimeout(this._scrollFadeTimer);
                this._scrollFadeTimer = setTimeout(() => {
                    scrollTrack.removeClass("sl-visible");
                }, 850);
            }
        };

        scrollArea.addEventListener("scroll", () => {
            if (this._activeSwipeReset) this._activeSwipeReset();
            updateScrollIndicator(true);
        }, { passive: true });

        scrollArea.scrollTop = prevScrollTop;
        requestAnimationFrame(() => {
            updateScrollIndicator(false);
            this.updateKeyboardOffset();
        });
        this.renderUndoToast();
    }

    // -----------------------------------------------------------------------
    // Translucent GitHub-Bordered Calendar & Time Picker Dialog
    // -----------------------------------------------------------------------

    renderCalendarOverlay(container, config) {
        const today = todayIsoDate();
        let selectedDate = config.initialDate || today;
        let selectedTime = config.initialTime || "";
        const initParts = parseIsoDateParts(selectedDate) || parseIsoDateParts(today);
        let viewYear = initParts[0];
        let viewMonth = initParts[1] - 1; // 0-indexed

        const scrim = container.createDiv({ cls: "sl-cal-scrim" });
        scrim.addEventListener("click", (e) => {
            e.stopPropagation();
            this.activeCalendarPicker = null;
            this.render();
        });

        const dialog = scrim.createDiv({ cls: "sl-cal-dialog" });
        dialog.addEventListener("click", (e) => e.stopPropagation());

        const renderDialogBody = () => {
            dialog.empty();

            const header = dialog.createDiv({ cls: "sl-cal-header" });
            const monthName = new Date(viewYear, viewMonth, 1).toLocaleDateString(undefined, {
                month: "long",
                year: "numeric"
            });
            header.createSpan({ cls: "sl-cal-month-label", text: `${config.title} · ${monthName}` });

            const navGroup = header.createDiv({ cls: "sl-cal-nav-group" });
            const prevBtn = navGroup.createEl("button", { cls: "sl-cal-nav-btn", attr: { "aria-label": "Previous month" } });
            setSvg(prevBtn, CHEVRON_LEFT_SVG);
            prevBtn.addEventListener("click", () => {
                viewMonth -= 1;
                if (viewMonth < 0) {
                    viewMonth = 11;
                    viewYear -= 1;
                }
                renderDialogBody();
            });

            const nextBtn = navGroup.createEl("button", { cls: "sl-cal-nav-btn", attr: { "aria-label": "Next month" } });
            setSvg(nextBtn, CHEVRON_RIGHT_SVG);
            nextBtn.addEventListener("click", () => {
                viewMonth += 1;
                if (viewMonth > 11) {
                    viewMonth = 0;
                    viewYear += 1;
                }
                renderDialogBody();
            });

            const quickRow = dialog.createDiv({ cls: "sl-cal-quick-row" });
            const todayBtn = quickRow.createEl("button", { cls: "sl-cal-quick-btn", text: "Today" });
            todayBtn.addEventListener("click", () => {
                selectedDate = today;
                const p = parseIsoDateParts(selectedDate);
                viewYear = p[0];
                viewMonth = p[1] - 1;
                renderDialogBody();
            });
            const tomorrowBtn = quickRow.createEl("button", { cls: "sl-cal-quick-btn", text: "Tomorrow" });
            tomorrowBtn.addEventListener("click", () => {
                selectedDate = addDaysIso(today, 1);
                const p = parseIsoDateParts(selectedDate);
                viewYear = p[0];
                viewMonth = p[1] - 1;
                renderDialogBody();
            });
            const nextWeekBtn = quickRow.createEl("button", { cls: "sl-cal-quick-btn", text: "+7 days" });
            nextWeekBtn.addEventListener("click", () => {
                selectedDate = addDaysIso(today, 7);
                const p = parseIsoDateParts(selectedDate);
                viewYear = p[0];
                viewMonth = p[1] - 1;
                renderDialogBody();
            });

            const weekdays = dialog.createDiv({ cls: "sl-cal-weekdays" });
            for (const wd of ["S", "M", "T", "W", "T", "F", "S"]) {
                weekdays.createSpan({ text: wd });
            }

            const grid = dialog.createDiv({ cls: "sl-cal-grid" });
            const firstDow = new Date(viewYear, viewMonth, 1).getDay();
            const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

            for (let i = 0; i < firstDow; i++) {
                grid.createSpan();
            }

            for (let day = 1; day <= daysInMonth; day++) {
                const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const btn = grid.createEl("button", {
                    cls: "sl-cal-day-btn"
                        + (iso === today ? " sl-today" : "")
                        + (iso === selectedDate ? " sl-selected" : ""),
                    text: String(day)
                });
                btn.addEventListener("click", () => {
                    selectedDate = iso;
                    renderDialogBody();
                });
            }

            if (config.showTime) {
                const timeRow = dialog.createDiv({ cls: "sl-cal-time-row" });
                timeRow.createSpan({ cls: "sl-cal-time-label", text: "Time (optional)" });
                const timeInput = timeRow.createEl("input", {
                    type: "time",
                    cls: "sl-cal-time-input"
                });
                timeInput.value = selectedTime;
                timeInput.addEventListener("input", () => {
                    selectedTime = timeInput.value;
                });
            }

            const footer = dialog.createDiv({ cls: "sl-cal-footer" });
            const clearBtn = footer.createEl("button", {
                cls: "sl-cal-action-btn sl-clear",
                text: "Clear"
            });
            clearBtn.addEventListener("click", () => {
                if (config.onClear) config.onClear();
            });

            const rightGroup = footer.createDiv({ cls: "sl-cal-footer-right" });
            const cancelBtn = rightGroup.createEl("button", {
                cls: "sl-cal-action-btn",
                text: "Cancel"
            });
            cancelBtn.addEventListener("click", () => {
                this.activeCalendarPicker = null;
                this.render();
            });

            const doneBtn = rightGroup.createEl("button", {
                cls: "sl-cal-action-btn sl-primary",
                text: "Done"
            });
            doneBtn.addEventListener("click", () => {
                if (config.onConfirm) config.onConfirm(selectedDate, selectedTime || null);
            });
        };

        renderDialogBody();
    }

    // -----------------------------------------------------------------------
    // Translucent Chat-Style New Item Composer
    // -----------------------------------------------------------------------

    renderComposerOverlay(container) {
        const scrim = container.createDiv({ cls: "sl-composer-scrim" });
        scrim.addEventListener("click", (e) => {
            e.stopPropagation();
            this.isComposerOpen = false;
            this.render();
        });

        const wrap = container.createDiv({ cls: "sl-composer-wrap" });
        const card = wrap.createDiv({ cls: "sl-composer-card" });
        card.addEventListener("click", (e) => e.stopPropagation());

        const left = card.createDiv({ cls: "sl-composer-left" });

        // Row 1: Borderless primary input
        const titleWrap = left.createDiv({ cls: "sl-composer-title-wrap" });
        const titleInput = titleWrap.createEl("input", {
            type: "text",
            cls: "sl-composer-input",
            placeholder: "Add an item"
        });
        titleInput.value = this.composerDraftTitle;

        // Optional collapsible subtext strip BELOW the main title input
        let subtextInput = null;
        if (this.composerShowSubtext) {
            const subWrap = left.createDiv({ cls: "sl-composer-subtext-wrap" });
            subtextInput = subWrap.createEl("textarea", {
                cls: "sl-composer-subtext-input",
                attr: { rows: "1" },
                placeholder: "Add subtext..."
            });
            subtextInput.value = this.composerDraftSubtext;
            const autoResizeSub = () => {
                subtextInput.style.height = "auto";
                subtextInput.style.height = Math.max(32, subtextInput.scrollHeight) + "px";
            };
            requestAnimationFrame(autoResizeSub);
            subtextInput.addEventListener("input", () => {
                this.composerDraftSubtext = subtextInput.value;
                autoResizeSub();
            });

            const hideSubBtn = subWrap.createEl("button", {
                cls: "sl-subtask-del-btn",
                attr: { "aria-label": "Hide subtext" }
            });
            setSvg(hideSubBtn, CLOSE_SVG);
            hideSubBtn.addEventListener("click", () => {
                this.composerShowSubtext = false;
                this.render();
            });
        }

        // Row 2: Dark-bordered chips (Subtext, Schedule, Expire, Star)
        const actionsRow = left.createDiv({ cls: "sl-composer-actions" });

        const subtextBtn = actionsRow.createEl("button", {
            cls: "sl-composer-chip-btn sl-icon-only" + (this.composerShowSubtext || this.composerDraftSubtext.trim() ? " sl-active" : ""),
            attr: { "aria-label": "Add subtext", title: "Add subtext" }
        });
        setSvg(subtextBtn, SUBTEXT_SVG);
        subtextBtn.addEventListener("mousedown", (e) => e.preventDefault());
        subtextBtn.addEventListener("click", () => {
            this.composerShowSubtext = !this.composerShowSubtext;
            this.render();
        });

        // Schedule chip (calendar-only clear)
        const schedLabel = formatDateLabel(this.composerDueDate, this.composerDueTime);
        const schedBtn = actionsRow.createEl("button", {
            cls: "sl-composer-chip-btn" + (schedLabel ? " sl-active" : ""),
            attr: { "aria-label": "Set schedule" }
        });
        const schedIcon = schedBtn.createSpan();
        setSvg(schedIcon, SCHEDULE_SVG);
        const schedText = schedBtn.createSpan({ text: schedLabel || "Schedule" });
        if (this.composerDueDate) {
            const c = getScheduleColor(this.composerDueDate, "var(--sl-text)");
            schedIcon.style.color = c;
            schedText.style.color = c;
        }
        schedBtn.addEventListener("mousedown", (e) => e.preventDefault());
        schedBtn.addEventListener("click", () => {
            this.activeCalendarPicker = {
                title: "Schedule",
                showTime: true,
                initialDate: this.composerDueDate,
                initialTime: this.composerDueTime,
                onConfirm: (dateIso, time24) => {
                    this.composerDueDate = dateIso;
                    this.composerDueTime = dateIso ? (time24 || null) : null;
                    this.activeCalendarPicker = null;
                    this.render();
                },
                onClear: () => {
                    this.composerDueDate = null;
                    this.composerDueTime = null;
                    this.activeCalendarPicker = null;
                    this.render();
                }
            };
            this.render();
        });

        // Expiration chip (calendar-only clear)
        const expLabel = formatDateLabel(this.composerDeadlineDate, null);
        const expBtn = actionsRow.createEl("button", {
            cls: "sl-composer-chip-btn" + (expLabel ? " sl-active" : ""),
            attr: { "aria-label": "Set expiration" }
        });
        const expIcon = expBtn.createSpan();
        setSvg(expIcon, EXPIRATION_SVG);
        const expText = expBtn.createSpan({ text: expLabel || "Expire" });
        if (this.composerDeadlineDate) {
            const c = getExpirationColor(this.composerDeadlineDate, todayIsoDate());
            expIcon.style.color = c;
            expText.style.color = c;
        }
        expBtn.addEventListener("mousedown", (e) => e.preventDefault());
        expBtn.addEventListener("click", () => {
            this.activeCalendarPicker = {
                title: "Expiration",
                showTime: false,
                initialDate: this.composerDeadlineDate,
                initialTime: null,
                onConfirm: (dateIso) => {
                    this.composerDeadlineDate = dateIso;
                    this.activeCalendarPicker = null;
                    this.render();
                },
                onClear: () => {
                    this.composerDeadlineDate = null;
                    this.activeCalendarPicker = null;
                    this.render();
                }
            };
            this.render();
        });

        // Star toggle
        const starBtn = actionsRow.createEl("button", {
            cls: "sl-composer-chip-btn sl-icon-only" + (this.composerPinned ? " sl-active" : ""),
            attr: { "aria-label": this.composerPinned ? "Unstar new task" : "Star new task" }
        });
        setSvg(starBtn, this.composerPinned ? STAR_FILLED_SVG : STAR_OUTLINE_SVG);
        starBtn.addEventListener("mousedown", (e) => e.preventDefault());
        starBtn.addEventListener("click", () => {
            this.composerPinned = !this.composerPinned;
            starBtn.toggleClass("sl-active", this.composerPinned);
            setSvg(starBtn, this.composerPinned ? STAR_FILLED_SVG : STAR_OUTLINE_SVG);
        });

        // Vertically centered circular '+' submit button with tight 8px right padding
        const submitBtn = card.createEl("button", {
            cls: "sl-composer-submit-btn" + (this.composerDraftTitle.trim() ? " sl-ready" : ""),
            attr: { "aria-label": "Save new task" }
        });
        setSvg(submitBtn, PLUS_SVG);

        const doSubmit = () => {
            const cleanTitle = titleInput.value.trim();
            if (!cleanTitle) return;
            const cleanNote = (subtextInput ? subtextInput.value : this.composerDraftSubtext).trim();
            this.listData.items.unshift({
                id: generateId(),
                prefix: this.listData.defaultPrefix,
                title: cleanTitle,
                pinned: this.composerPinned,
                completed: false,
                dueDate: this.composerDueDate,
                dueTime: this.composerDueDate ? this.composerDueTime : null,
                deadlineDate: this.composerDeadlineDate,
                deadlineSetDate: this.composerDeadlineDate ? todayIsoDate() : null,
                updatedAt: Date.now(),
                note: cleanNote,
                subtasks: []
            });
            this.composerDraftTitle = "";
            this.composerDraftSubtext = "";
            this.composerShowSubtext = false;
            this.composerPinned = false;
            this.composerDueDate = null;
            this.composerDueTime = null;
            this.composerDeadlineDate = null;
            this.isComposerOpen = false;
            if (navigator.vibrate) navigator.vibrate(10);
            this.commitChange();
        };

        titleInput.addEventListener("input", () => {
            this.composerDraftTitle = titleInput.value;
            submitBtn.toggleClass("sl-ready", Boolean(titleInput.value.trim()));
        });
        titleInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                doSubmit();
            } else if (e.key === "Escape") {
                e.preventDefault();
                this.isComposerOpen = false;
                this.render();
            }
        });
        submitBtn.addEventListener("mousedown", (e) => e.preventDefault());
        submitBtn.addEventListener("click", doSubmit);

        if (!this.activeCalendarPicker) {
            requestAnimationFrame(() => {
                if (this.composerShowSubtext && subtextInput && this.composerDraftTitle.trim()) {
                    subtextInput.focus();
                } else {
                    titleInput.focus();
                }
                this.updateKeyboardOffset();
            });
        }
    }

    // -----------------------------------------------------------------------
    // Dropdown & Edge-to-Edge Rollout Panels
    // -----------------------------------------------------------------------

    renderActivePanel(container, completedItems, prevCompletedScroll) {
        const scrim = container.createDiv({ cls: "sl-panel-scrim" });
        scrim.addEventListener("click", (e) => {
            e.stopPropagation();
            this.activePanel = null;
            this.quickActionsItemId = null;
            this.render();
        });

        if (this.activePanel === "lists") {
            const panel = container.createDiv({ cls: "sl-dropdown-panel" });
            panel.addEventListener("click", (e) => e.stopPropagation());
            const hdr = panel.createDiv({ cls: "sl-dropdown-header" });
            hdr.createSpan({ text: "Lists" });

            const inner = panel.createDiv({ cls: "sl-dropdown-inner" });
            const files = this.plugin.getSortedSwipableFiles();

            for (const f of files) {
                const isCurrent = this.file && f.path === this.file.path;
                const opt = inner.createEl("button", {
                    cls: "sl-dropdown-option" + (isCurrent ? " sl-selected" : "")
                });
                const left = opt.createDiv({ cls: "sl-dropdown-opt-left" });
                left.createSpan({ cls: "sl-dropdown-opt-text", text: f.basename });
                if (isCurrent) {
                    const chk = opt.createSpan();
                    setSvg(chk, CHECK_SVG);
                }
                opt.addEventListener("click", async () => {
                    this.activePanel = null;
                    if (!isCurrent) {
                        await this.leaf.openFile(f);
                    } else {
                        this.render();
                    }
                });
            }

            const newOpt = inner.createEl("button", { cls: "sl-dropdown-option" });
            const newLeft = newOpt.createDiv({ cls: "sl-dropdown-opt-left" });
            const plusSpan = newLeft.createSpan();
            setSvg(plusSpan, PLUS_SVG);
            newLeft.createSpan({ cls: "sl-dropdown-opt-text", text: "New list" });
            newOpt.addEventListener("click", () => {
                this.activePanel = null;
                this.render();
                this.openCreateListModal();
            });
            return;
        }

        if (this.activePanel === "sort") {
            const panel = container.createDiv({ cls: "sl-dropdown-panel" });
            panel.addEventListener("click", (e) => e.stopPropagation());
            const hdr = panel.createDiv({ cls: "sl-dropdown-header" });
            hdr.createSpan({ text: "Sort by" });

            const inner = panel.createDiv({ cls: "sl-dropdown-inner" });
            const sortOptions = [
                { key: "manual", label: "Manual" },
                { key: "recent", label: "Recent" },
                { key: "schedule", label: "Schedule" },
                { key: "expiration", label: "Expiration" },
                { key: "alphabetical", label: "Alphabetical" }
            ];
            const currentMode = this.getSortMode();

            for (const s of sortOptions) {
                const isSelected = currentMode === s.key;
                const row = inner.createDiv({
                    cls: "sl-dropdown-option" + (isSelected ? " sl-selected" : "")
                });
                const left = row.createDiv({ cls: "sl-dropdown-opt-left" });
                left.createSpan({ cls: "sl-dropdown-opt-text", text: s.label });

                const starOnTop = this.isStarredOnTop(s.key);
                const starToggle = row.createEl("button", {
                    cls: "sl-sort-star-toggle" + (starOnTop ? " sl-on" : ""),
                    attr: { title: "Keep starred items on top for " + s.label }
                });
                const stIcon = starToggle.createSpan();
                setSvg(stIcon, starOnTop ? STAR_FILLED_SVG : STAR_OUTLINE_SVG);
                starToggle.createSpan({ text: "Top" });
                starToggle.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    if (!this.plugin.settings.starredOnTopBySort) {
                        this.plugin.settings.starredOnTopBySort = Object.assign({}, DEFAULT_SETTINGS.starredOnTopBySort);
                    }
                    this.plugin.settings.starredOnTopBySort[s.key] = !starOnTop;
                    await this.plugin.saveSettings();
                });

                row.addEventListener("click", async () => {
                    this.plugin.settings.sortMode = s.key;
                    this.activePanel = null;
                    await this.plugin.saveSettings();
                });
            }
            return;
        }

        if (this.activePanel === "more") {
            const panel = container.createDiv({ cls: "sl-dropdown-panel" });
            panel.addEventListener("click", (e) => e.stopPropagation());
            const hdr = panel.createDiv({ cls: "sl-dropdown-header" });
            hdr.createSpan({ text: this.file ? this.file.basename : "Options" });

            const inner = panel.createDiv({ cls: "sl-dropdown-inner" });
            const addMenuRow = (label, iconSvg, subLabel, onClick) => {
                const opt = inner.createEl("button", { cls: "sl-dropdown-option" });
                const left = opt.createDiv({ cls: "sl-dropdown-opt-left" });
                if (iconSvg) {
                    const ic = left.createSpan();
                    setSvg(ic, iconSvg);
                }
                left.createSpan({ cls: "sl-dropdown-opt-text", text: label });
                if (subLabel) {
                    opt.createSpan({ cls: "sl-dropdown-opt-sub", text: subLabel });
                }
                opt.addEventListener("click", onClick);
            };

            const modeLabels = {
                manual: "Manual",
                recent: "Recent",
                schedule: "Schedule",
                expiration: "Expiration",
                alphabetical: "Alphabetical"
            };
            addMenuRow("Sort by", SORT_SVG, modeLabels[this.getSortMode()] || "Manual", () => {
                this.activePanel = "sort";
                this.render();
            });
            addMenuRow("New list", PLUS_SVG, null, () => {
                this.activePanel = null;
                this.render();
                this.openCreateListModal();
            });
            addMenuRow("Rename list", SUBTEXT_SVG, null, () => {
                this.activePanel = null;
                this.render();
                this.openRenameListModal();
            });
            addMenuRow("Completed tasks", SQUIRCLE_CHECK_FILLED_SVG, String(completedItems.length), () => {
                this.activePanel = "completed";
                this.render();
            });
            addMenuRow("Switch to Markdown View", null, ".md", async () => {
                this.activePanel = null;
                if (this.file) {
                    await this.save();
                    await this.plugin.setSwipableMode(this.leaf, this.file, false);
                }
            });
            return;
        }

        if (this.activePanel === "completed") {
            const rollout = container.createDiv({ cls: "sl-completed-rollout" });
            rollout.addEventListener("click", (e) => e.stopPropagation());

            const hdr = rollout.createDiv({ cls: "sl-completed-rollout-header" });
            const leftIcon = hdr.createDiv({ cls: "sl-bar-icon-btn" });
            leftIcon.style.pointerEvents = "none";
            const sqWrap = leftIcon.createSpan({ cls: "sl-completed-squircle-icon" });
            setSvg(sqWrap, SQUIRCLE_CHECK_FILLED_SVG);

            hdr.createDiv({
                cls: "sl-completed-rollout-title",
                text: `Completed (${completedItems.length})`
            });

            const closeBtn = hdr.createEl("button", {
                cls: "sl-bar-icon-btn",
                attr: { "aria-label": "Close completed tasks" }
            });
            setSvg(closeBtn, CLOSE_SVG);
            closeBtn.addEventListener("click", () => {
                this.activePanel = null;
                this.render();
            });

            const scroll = rollout.createDiv({ cls: "sl-completed-rollout-scroll" });
            const col = scroll.createDiv({ cls: "sl-feed-column" });
            if (completedItems.length === 0) {
                const empty = col.createDiv({ cls: "sl-empty-state" });
                empty.createDiv({ cls: "sl-empty-title", text: "No completed tasks" });
                empty.createDiv({ cls: "sl-empty-desc", text: "Completed items appear here." });
            } else {
                const listEl = col.createDiv({ cls: "sl-item-list" });
                for (const cItem of completedItems) {
                    this.renderItemCard(listEl, scroll, cItem, { allowReorder: false });
                }
                listEl.createDiv({ cls: "sl-list-bottom-divider" });
            }
            scroll.scrollTop = prevCompletedScroll;
        }
    }

    // -----------------------------------------------------------------------
    // Level-2 Centered Full-Expanded Focus Card Overlay
    // -----------------------------------------------------------------------

    renderLevel2Overlay(container, item) {
        const backdrop = container.createDiv({ cls: "sl-level2-backdrop" });
        backdrop.addEventListener("click", () => {
            this.level2ItemId = null;
            this.commitChange();
        });

        const card = backdrop.createDiv({ cls: "sl-level2-card" });
        card.addEventListener("click", (e) => e.stopPropagation());

        // Row 1: Right-aligned compact age + 3-horizontal-squares switcher
        const topStrip = card.createDiv({ cls: "sl-expanded-top-strip" });
        const ageLabel = formatCompactAge(item.updatedAt);
        if (ageLabel) {
            topStrip.createSpan({ cls: "sl-age-label", text: ageLabel });
        }
        const switcherBtn = topStrip.createEl("button", {
            cls: "sl-card-icon-btn" + (this.secondaryActionsItemIds.has(item.id) ? " sl-active" : ""),
            attr: { "aria-label": "Toggle lock option" }
        });
        setSvg(switcherBtn, THREE_HORIZ_SQUARES_SVG);
        switcherBtn.addEventListener("click", () => {
            if (this.secondaryActionsItemIds.has(item.id)) this.secondaryActionsItemIds.delete(item.id);
            else this.secondaryActionsItemIds.add(item.id);
            this.render();
        });

        // Row 2: Squircle/Star + Full editable title
        const titleRow = card.createDiv({ cls: "sl-expanded-title-row" });
        this.renderLeftSquircleButton(titleRow, item);

        const titleArea = titleRow.createEl("textarea", {
            cls: "sl-inline-edit-input",
            attr: { rows: "1", "aria-label": "Task title" }
        });
        titleArea.value = item.title;
        const autoResizeTitle = () => {
            titleArea.style.height = "auto";
            titleArea.style.height = titleArea.scrollHeight + "px";
        };
        requestAnimationFrame(autoResizeTitle);
        titleArea.addEventListener("input", () => {
            autoResizeTitle();
            const clean = titleArea.value.replace(/\r?\n/g, " ").trim();
            if (clean) {
                item.title = clean;
                item.updatedAt = Date.now();
                this.requestSave();
            }
        });

        this.renderExpandedDetailsBody(card, item, { isLevel2: true });
    }

    // -----------------------------------------------------------------------
    // Individual Black-on-Black Feed Card (Level 0 & Level 1)
    // -----------------------------------------------------------------------

    renderLeftSquircleButton(parentEl, item) {
        const swap = Boolean(this.plugin.settings.swapCompleteAndStar);
        const btn = parentEl.createEl("button", {
            cls: "sl-squircle-btn"
                + (item.completed ? " sl-completed-check" : (item.pinned ? " sl-starred" : "")),
            attr: {
                "aria-label": item.completed
                    ? `Restore ${item.title}`
                    : (swap ? `Complete ${item.title}` : (item.pinned ? `Unstar ${item.title}` : `Star ${item.title}`))
            }
        });

        if (item.completed) {
            setSvg(btn, SQUIRCLE_CHECK_FILLED_SVG);
        } else if (item.pinned) {
            setSvg(btn, STAR_OUTLINE_SVG);
        } else {
            setSvg(btn, SQUIRCLE_HOLLOW_SVG);
        }

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (item.completed || swap) {
                this.toggleCompleteItem(item);
            } else {
                this.togglePinItem(item);
            }
        });
        return btn;
    }

    renderItemCard(listEl, scrollArea, item, opts = {}) {
        const allowReorder = opts.allowReorder !== false;
        const isExpanded = this.expandedItemIds.has(item.id);
        const isHeld = this.heldItemIds.has(item.id);
        const isSelected = this.selectedItemId === item.id;
        const isQuickOpen = this.quickActionsItemId === item.id && !isExpanded;
        const hasNote = Boolean(item.note && item.note.trim());
        const subtasks = Array.isArray(item.subtasks) ? item.subtasks : [];
        const ageLabel = formatCompactAge(item.updatedAt);

        const wrapper = listEl.createDiv({ cls: "sl-swipe-wrapper" });
        wrapper.dataset.itemId = item.id;
        wrapper.dataset.pinned = item.pinned ? "1" : "0";

        const swipeRightAction = this.plugin.settings.swipeRightAction || "none";
        const swipeLeftAction = this.plugin.settings.swipeLeftAction || "none";

        const buildBackdrop = (action, alignSide) => {
            const colorMap = {
                complete: "sl-swipe-bg-complete",
                delete: "sl-swipe-bg-delete",
                move: "sl-swipe-bg-move",
                details: "sl-swipe-bg-details",
                none: "sl-swipe-bg-none"
            };
            const labelMap = {
                complete: item.completed ? "Restore" : "Complete",
                delete: "Delete",
                move: "Move to list",
                details: "More details",
                none: ""
            };
            const svgMap = {
                complete: CHECK_CIRCLE_FILLED_SVG,
                delete: DELETE_SVG,
                move: MOVE_SVG,
                details: EXPAND_L2_SVG
            };

            const alignCls = alignSide === "left" ? "sl-swipe-bg-left" : "sl-swipe-bg-right";
            const bg = wrapper.createDiv({ cls: `sl-swipe-bg ${colorMap[action] || "sl-swipe-bg-none"} ${alignCls}` });
            if (action === "none") return bg;

            if (alignSide === "left") {
                const iconEl = bg.createSpan({ cls: "sl-swipe-bg-icon" });
                setSvg(iconEl, svgMap[action] || "");
                bg.createSpan({ text: labelMap[action] || "" });
            } else {
                bg.createSpan({ text: labelMap[action] || "" });
                const iconEl = bg.createSpan({ cls: "sl-swipe-bg-icon" });
                setSvg(iconEl, svgMap[action] || "");
            }
            return bg;
        };

        const bgRightSwipe = buildBackdrop(swipeRightAction, "left");
        const bgLeftSwipe = buildBackdrop(swipeLeftAction, "right");

        const card = wrapper.createDiv({
            cls: "sl-item-card"
                + (item.pinned ? " sl-is-pinned" : "")
                + (item.completed ? " sl-is-completed" : "")
                + (isSelected ? " sl-selected" : "")
                + (isExpanded ? " sl-expanded" : "")
                + (isHeld && isExpanded ? " sl-held" : "")
                + (isQuickOpen ? " sl-quick-open" : "")
        });

        if (isExpanded) {
            // Level 1 Expanded Header: Row 1 right-aligned age + lock + 3-horizontal-squares switcher
            const topStrip = card.createDiv({ cls: "sl-expanded-top-strip" });
            if (ageLabel) {
                topStrip.createSpan({ cls: "sl-age-label", text: ageLabel });
            }
            if (isHeld) {
                const lockInd = topStrip.createEl("button", {
                    cls: "sl-card-icon-btn sl-active",
                    attr: { "aria-label": "Unlock card", title: "Locked open (tap to unlock)" }
                });
                setSvg(lockInd, LOCK_CLOSED_SVG);
                lockInd.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.toggleLockItem(item);
                });
            }
            const switcherBtn = topStrip.createEl("button", {
                cls: "sl-card-icon-btn" + (this.secondaryActionsItemIds.has(item.id) ? " sl-active" : ""),
                attr: { "aria-label": "Switch card actions", title: "Switch card actions" }
            });
            setSvg(switcherBtn, THREE_HORIZ_SQUARES_SVG);
            switcherBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                if (this.secondaryActionsItemIds.has(item.id)) this.secondaryActionsItemIds.delete(item.id);
                else this.secondaryActionsItemIds.add(item.id);
                this.render();
            });

            // Row 2: Squircle/Star stays paired right alongside inline title editor
            const titleRow = card.createDiv({ cls: "sl-expanded-title-row" });
            this.renderLeftSquircleButton(titleRow, item);

            const titleWrap = titleRow.createDiv({ cls: "sl-item-body" });
            const titleInput = titleWrap.createEl("textarea", {
                cls: "sl-inline-edit-input",
                attr: { rows: "1", "aria-label": "Edit task title" }
            });
            titleInput.value = item.title;
            const autoResize = () => {
                titleInput.style.height = "auto";
                titleInput.style.height = titleInput.scrollHeight + "px";
            };
            requestAnimationFrame(autoResize);

            titleInput.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
            titleInput.addEventListener("mousedown", (e) => e.stopPropagation());
            titleInput.addEventListener("click", (e) => e.stopPropagation());
            titleInput.addEventListener("focus", () => {
                this.editingItemId = item.id;
                this.contentEl.addClass("sl-input-focused");
            });
            titleInput.addEventListener("input", () => {
                autoResize();
                const clean = titleInput.value.replace(/\r?\n/g, " ").trim();
                if (clean) {
                    item.title = clean;
                    item.updatedAt = Date.now();
                    this.requestSave();
                }
            });
            titleInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    titleInput.blur();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    titleInput.value = item.title;
                    autoResize();
                    titleInput.blur();
                }
            });
            titleInput.addEventListener("blur", () => {
                this.editingItemId = null;
                this.contentEl.removeClass("sl-input-focused");
                this.requestSave();
            });

            this.renderExpandedDetailsBody(card, item, { isLevel2: false });
        } else {
            // Level 0 Collapsed Row
            const previewLine = hasNote ? item.note.trim().split("\n")[0] : null;
            const mainRow = card.createDiv({ cls: "sl-item-main-row" + (previewLine ? " sl-has-preview" : "") });

            this.renderLeftSquircleButton(mainRow, item);

            const bodyEl = mainRow.createDiv({ cls: "sl-item-body" });
            bodyEl.createDiv({ cls: "sl-item-title", text: item.title });

            const schedLabel = formatDateLabel(item.dueDate, item.dueTime);
            const expLabel = formatDateLabel(item.deadlineDate, null);

            if (expLabel || schedLabel || subtasks.length > 0) {
                const metaRow = bodyEl.createDiv({ cls: "sl-item-meta" });
                if (expLabel) {
                    const pill = metaRow.createSpan({ cls: "sl-meta-pill" });
                    const color = getExpirationColor(item.deadlineDate, item.deadlineSetDate);
                    pill.style.color = color;
                    const ic = pill.createSpan();
                    setSvg(ic, EXPIRATION_SVG);
                    pill.createSpan({ text: expLabel });
                }
                if (schedLabel) {
                    const pill = metaRow.createSpan({ cls: "sl-meta-pill" });
                    const color = getScheduleColor(item.dueDate, "var(--sl-text-muted)");
                    pill.style.color = color;
                    const ic = pill.createSpan();
                    setSvg(ic, SCHEDULE_SVG);
                    pill.createSpan({ text: schedLabel });
                }
                if (subtasks.length > 0) {
                    const doneCount = subtasks.filter(s => s.completed).length;
                    const pill = metaRow.createSpan({ cls: "sl-meta-pill" });
                    const ic = pill.createSpan();
                    setSvg(ic, SUBTASKS_SVG);
                    pill.createSpan({ text: `${doneCount}/${subtasks.length}` });
                }
            }

            bodyEl.addEventListener("click", (e) => {
                e.stopPropagation();
                if (wrapper.dataset.justDragged === "1") return;
                this.toggleExpandItem(item);
            });

            if (ageLabel) {
                mainRow.createSpan({ cls: "sl-age-label", text: ageLabel });
            }

            const rightControls = mainRow.createDiv({ cls: "sl-item-right" });
            if (isHeld) {
                const lockBtn = rightControls.createEl("button", {
                    cls: "sl-card-icon-btn sl-active",
                    attr: { "aria-label": "Unlock", title: "Locked open" }
                });
                setSvg(lockBtn, LOCK_CLOSED_SVG);
                lockBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    this.toggleLockItem(item);
                });
            }

            const expandL2Btn = rightControls.createEl("button", {
                cls: "sl-card-icon-btn sl-expand-btn",
                attr: { "aria-label": `Expand details for ${item.title}`, title: "Expand details" }
            });
            setSvg(expandL2Btn, EXPAND_L2_SVG);
            expandL2Btn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.quickActionsItemId = null;
                this.level2ItemId = item.id;
                this.render();
            });

            if (previewLine) {
                const previewRow = card.createDiv({ cls: "sl-thread-row sl-thread-last sl-note-preview-row" });
                previewRow.createDiv({ cls: "sl-note-preview-text", text: previewLine });
                previewRow.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (wrapper.dataset.justDragged === "1") return;
                    this.toggleExpandItem(item);
                });
            }

            if (isQuickOpen) {
                this.renderQuickActionsStrip(card, item);
            }
        }

        this.attachGestureHandlers(listEl, scrollArea, wrapper, card, bgRightSwipe, bgLeftSwipe, item, allowReorder);
    }

    renderQuickActionsStrip(card, item) {
        const swap = Boolean(this.plugin.settings.swapCompleteAndStar);
        const strip = card.createDiv({ cls: "sl-quick-actions-strip" });
        strip.addEventListener("click", (e) => e.stopPropagation());

        if (swap && !item.completed) {
            const b = strip.createEl("button", { cls: "sl-card-icon-btn", attr: { "aria-label": "Star task" } });
            setSvg(b, STAR_OUTLINE_SVG);
            b.addEventListener("click", () => {
                this.quickActionsItemId = null;
                this.togglePinItem(item);
            });
        } else {
            const b = strip.createEl("button", { cls: "sl-card-icon-btn", attr: { "aria-label": item.completed ? "Restore task" : "Complete task" } });
            setSvg(b, item.completed ? CHECK_CIRCLE_FILLED_SVG : CHECK_CIRCLE_OUTLINE_SVG);
            b.addEventListener("click", () => {
                this.quickActionsItemId = null;
                this.toggleCompleteItem(item);
            });
        }

        const delBtn = strip.createEl("button", { cls: "sl-card-icon-btn sl-danger", attr: { "aria-label": "Delete task" } });
        setSvg(delBtn, DELETE_SVG);
        delBtn.addEventListener("click", () => {
            this.quickActionsItemId = null;
            this.deleteItem(item);
        });

        const moveBtn = strip.createEl("button", { cls: "sl-card-icon-btn", attr: { "aria-label": "Move to list" } });
        setSvg(moveBtn, MOVE_SVG);
        moveBtn.addEventListener("click", () => {
            this.quickActionsItemId = null;
            this.openMoveModal(item);
        });

        const isHeld = this.heldItemIds.has(item.id);
        const lockBtn = strip.createEl("button", {
            cls: "sl-card-icon-btn" + (isHeld ? " sl-active" : ""),
            attr: { "aria-label": isHeld ? "Unlock" : "Lock open" }
        });
        setSvg(lockBtn, isHeld ? LOCK_OPEN_SVG : LOCK_CLOSED_SVG);
        lockBtn.addEventListener("click", () => {
            this.quickActionsItemId = null;
            this.toggleLockItem(item);
        });

        const expBtn = strip.createEl("button", { cls: "sl-card-icon-btn sl-expand-btn", attr: { "aria-label": "Expand details" } });
        setSvg(expBtn, EXPAND_L2_SVG);
        expBtn.addEventListener("click", () => {
            this.quickActionsItemId = null;
            this.level2ItemId = item.id;
            this.render();
        });
    }

    // -----------------------------------------------------------------------
    // Expanded Details Body (Shared by Level-1 In-List & Level-2 Focus Card)
    // -----------------------------------------------------------------------

    renderExpandedDetailsBody(cardEl, item, opts = {}) {
        const isLevel2 = Boolean(opts.isLevel2);
        const details = cardEl.createDiv({ cls: "sl-details-drawer" });
        details.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
        details.addEventListener("mousedown", (e) => e.stopPropagation());
        details.addEventListener("click", (e) => e.stopPropagation());

        if (!Array.isArray(item.subtasks)) item.subtasks = [];
        const sortedSubtasks = [
            ...item.subtasks.filter(s => !s.completed),
            ...item.subtasks.filter(s => s.completed)
        ];
        const showSubtaskAdd = isLevel2 || this.subtaskAddOpenIds.has(item.id);
        const hasSubtaskRows = sortedSubtasks.length > 0 || showSubtaskAdd;

        // 1. Borderless Threaded Subtext Area
        const subtextRow = details.createDiv({
            cls: "sl-thread-row sl-subtext-thread" + (hasSubtaskRows ? "" : " sl-thread-last")
        });
        const noteArea = subtextRow.createEl("textarea", {
            cls: "sl-note-textarea",
            attr: { rows: "1" },
            placeholder: "Add subtext"
        });
        noteArea.value = item.note || "";
        const autoSizeNote = () => {
            noteArea.style.height = "auto";
            noteArea.style.height = Math.max(isLevel2 ? 54 : 26, noteArea.scrollHeight) + "px";
        };
        requestAnimationFrame(autoSizeNote);

        noteArea.addEventListener("focus", () => {
            this.contentEl.addClass("sl-input-focused");
            autoSizeNote();
        });
        noteArea.addEventListener("input", () => {
            item.note = noteArea.value;
            item.updatedAt = Date.now();
            autoSizeNote();
            this.requestSave();
        });
        noteArea.addEventListener("blur", () => {
            this.contentEl.removeClass("sl-input-focused");
            this.requestSave();
        });

        // 2. Threaded Subtasks List
        if (hasSubtaskRows) {
            const subtasksContainer = details.createDiv({ cls: "sl-subtasks-list" });
            const swipeLeftDel = this.plugin.settings.swipeLeftAction === "delete";
            const swipeRightDel = this.plugin.settings.swipeRightAction === "delete";

            sortedSubtasks.forEach((sub, idx) => {
                const isLast = !showSubtaskAdd && idx === sortedSubtasks.length - 1;
                this.renderSubtaskRow(subtasksContainer, item, sub, isLast, swipeLeftDel, swipeRightDel);
            });

            if (showSubtaskAdd) {
                const addRowWrap = subtasksContainer.createDiv({
                    cls: "sl-thread-row sl-subtask-thread sl-thread-last"
                });
                const addRow = addRowWrap.createDiv({ cls: "sl-add-subtask-row" });

                const miniSq = addRow.createSpan({ cls: "sl-mini-squircle" });
                setSvg(miniSq, SQUIRCLE_HOLLOW_SVG);

                const addInput = addRow.createEl("input", {
                    type: "text",
                    cls: "sl-add-subtask-input",
                    placeholder: "Add subtask"
                });

                const addPlusBtn = addRow.createEl("button", {
                    cls: "sl-circle-plus-btn",
                    attr: { "aria-label": "Add subtask" }
                });
                setSvg(addPlusBtn, PLUS_SVG);

                const commitSubtask = () => {
                    const clean = addInput.value.trim();
                    if (!clean) return;
                    item.subtasks.push({
                        id: generateId(),
                        title: clean,
                        completed: false,
                        note: ""
                    });
                    item.updatedAt = Date.now();
                    addInput.value = "";
                    this.commitChange();
                };

                addInput.addEventListener("input", () => {
                    addPlusBtn.toggleClass("sl-ready", Boolean(addInput.value.trim()));
                });
                addInput.addEventListener("focus", () => this.contentEl.addClass("sl-input-focused"));
                addInput.addEventListener("blur", () => this.contentEl.removeClass("sl-input-focused"));
                addInput.addEventListener("keydown", (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        commitSubtask();
                    }
                });
                addPlusBtn.addEventListener("mousedown", (e) => e.preventDefault());
                addPlusBtn.addEventListener("click", commitSubtask);
            }
        }

        // 3. Level-2 Full Hairline-Separated Schedule & Expiration Rows (calendar-only clear)
        if (isLevel2) {
            const dateRows = details.createDiv({ cls: "sl-l2-date-rows" });

            const schedRow = dateRows.createEl("button", { cls: "sl-l2-date-row" });
            const schedColor = item.dueDate ? getScheduleColor(item.dueDate, "var(--sl-text)") : "var(--sl-text-muted)";
            schedRow.style.color = schedColor;
            const sIc = schedRow.createSpan();
            setSvg(sIc, SCHEDULE_SVG);
            const schedDateText = formatDateLabel(item.dueDate, null);
            schedRow.createSpan({ cls: "sl-l2-date-text", text: schedDateText || "Add schedule" });
            if (item.dueDate) {
                const timeChip = schedRow.createSpan({
                    cls: "sl-l2-time-chip",
                    text: formatTimeForDisplay(item.dueTime) || "Add time"
                });
                if (item.dueTime) timeChip.style.color = schedColor;
            }
            schedRow.addEventListener("click", () => this.openSchedulePickerForItem(item));

            const expRow = dateRows.createEl("button", { cls: "sl-l2-date-row" });
            const expColor = item.deadlineDate ? getExpirationColor(item.deadlineDate, item.deadlineSetDate) : "var(--sl-text-muted)";
            expRow.style.color = expColor;
            const eIc = expRow.createSpan();
            setSvg(eIc, EXPIRATION_SVG);
            const expDateText = formatDateLabel(item.deadlineDate, null);
            expRow.createSpan({ cls: "sl-l2-date-text", text: expDateText || "Add expiration" });
            expRow.addEventListener("click", () => this.openExpirationPickerForItem(item));
        }

        // 4. Evenly-spaced Tweet-style Bottom Action Row
        const actionBar = details.createDiv({ cls: "sl-card-action-bar" });
        const swap = Boolean(this.plugin.settings.swapCompleteAndStar);
        const showSecondary = this.secondaryActionsItemIds.has(item.id);
        const isHeld = this.heldItemIds.has(item.id);

        // Slot 1: Complete / Star
        if (swap && !item.completed) {
            const b = actionBar.createEl("button", {
                cls: "sl-card-icon-btn",
                attr: { "aria-label": item.pinned ? "Unstar task" : "Star task", title: item.pinned ? "Unstar" : "Star" }
            });
            setSvg(b, STAR_OUTLINE_SVG);
            b.addEventListener("click", () => this.togglePinItem(item));
        } else {
            const b = actionBar.createEl("button", {
                cls: "sl-card-icon-btn",
                attr: { "aria-label": item.completed ? "Restore task" : "Complete task", title: item.completed ? "Restore" : "Complete" }
            });
            setSvg(b, item.completed ? CHECK_CIRCLE_FILLED_SVG : CHECK_CIRCLE_OUTLINE_SVG);
            b.addEventListener("click", () => this.toggleCompleteItem(item));
        }

        if (isLevel2) {
            // Level 2: Complete/Star, Delete, Move, (Lock if toggled/locked), Collapse
            const delBtn = actionBar.createEl("button", {
                cls: "sl-card-icon-btn sl-danger",
                attr: { "aria-label": "Delete task", title: "Delete" }
            });
            setSvg(delBtn, DELETE_SVG);
            delBtn.addEventListener("click", () => this.deleteItem(item));

            const moveBtn = actionBar.createEl("button", {
                cls: "sl-card-icon-btn",
                attr: { "aria-label": "Move to list", title: "Move to list" }
            });
            setSvg(moveBtn, MOVE_SVG);
            moveBtn.addEventListener("click", () => this.openMoveModal(item));

            if (showSecondary || isHeld) {
                const lockBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn" + (isHeld ? " sl-active" : ""),
                    attr: { "aria-label": isHeld ? "Unlock card" : "Lock open", title: isHeld ? "Unlock" : "Lock open" }
                });
                setSvg(lockBtn, isHeld ? LOCK_OPEN_SVG : LOCK_CLOSED_SVG);
                lockBtn.addEventListener("click", () => this.toggleLockItem(item));
            }

            const collapseBtn = actionBar.createEl("button", {
                cls: "sl-card-icon-btn sl-expand-btn",
                attr: { "aria-label": "Collapse details", title: "Collapse" }
            });
            setSvg(collapseBtn, COLLAPSE_L2_SVG);
            collapseBtn.addEventListener("click", () => {
                this.level2ItemId = null;
                this.commitChange();
            });
        } else {
            // Level 1 (exact Task Swiper Android layout):
            // Primary:   Complete/Star · Subtasks · Schedule · Expiration · Expand
            // Secondary: Complete/Star · Delete   · Move     · Lock       · Expand
            if (showSecondary) {
                const delBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn sl-danger",
                    attr: { "aria-label": "Delete task", title: "Delete" }
                });
                setSvg(delBtn, DELETE_SVG);
                delBtn.addEventListener("click", () => this.deleteItem(item));

                const moveBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn",
                    attr: { "aria-label": "Move to list", title: "Move to list" }
                });
                setSvg(moveBtn, MOVE_SVG);
                moveBtn.addEventListener("click", () => this.openMoveModal(item));

                const lockBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn" + (isHeld ? " sl-active" : ""),
                    attr: { "aria-label": isHeld ? "Unlock card" : "Lock open", title: isHeld ? "Unlock" : "Lock open" }
                });
                setSvg(lockBtn, isHeld ? LOCK_OPEN_SVG : LOCK_CLOSED_SVG);
                lockBtn.addEventListener("click", () => this.toggleLockItem(item));
            } else {
                const subBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn" + (showSubtaskAdd || sortedSubtasks.length > 0 ? " sl-active" : ""),
                    attr: { "aria-label": "Subtasks", title: "Subtasks" }
                });
                setSvg(subBtn, SUBTASKS_SVG);
                subBtn.addEventListener("click", () => {
                    if (this.subtaskAddOpenIds.has(item.id)) this.subtaskAddOpenIds.delete(item.id);
                    else this.subtaskAddOpenIds.add(item.id);
                    this.render();
                });

                const schedBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn",
                    attr: { "aria-label": "Schedule", title: formatDateLabel(item.dueDate, item.dueTime) || "Schedule" }
                });
                setSvg(schedBtn, SCHEDULE_SVG);
                if (item.dueDate) {
                    schedBtn.style.setProperty("color", getScheduleColor(item.dueDate, "var(--sl-text)"), "important");
                }
                schedBtn.addEventListener("click", () => this.openSchedulePickerForItem(item));

                const expBtn = actionBar.createEl("button", {
                    cls: "sl-card-icon-btn",
                    attr: { "aria-label": "Expiration", title: formatDateLabel(item.deadlineDate, null) || "Expiration" }
                });
                setSvg(expBtn, EXPIRATION_SVG);
                if (item.deadlineDate) {
                    expBtn.style.setProperty("color", getExpirationColor(item.deadlineDate, item.deadlineSetDate), "important");
                }
                expBtn.addEventListener("click", () => this.openExpirationPickerForItem(item));
            }

            const expandBtn = actionBar.createEl("button", {
                cls: "sl-card-icon-btn sl-expand-btn",
                attr: { "aria-label": "Expand full details", title: "Expand details" }
            });
            setSvg(expandBtn, EXPAND_L2_SVG);
            expandBtn.addEventListener("click", () => {
                this.level2ItemId = item.id;
                this.render();
            });
        }
    }

    renderSubtaskRow(container, parentItem, sub, isLast, swipeLeftDel, swipeRightDel) {
        const threadRow = container.createDiv({
            cls: "sl-thread-row sl-subtask-thread" + (isLast ? " sl-thread-last" : "")
        });
        const swipeWrap = threadRow.createDiv({ cls: "sl-subtask-swipe-wrap" });

        const bg = swipeWrap.createDiv({ cls: "sl-subtask-swipe-bg" });
        setSvg(bg, DELETE_SVG);

        const inner = swipeWrap.createDiv({ cls: "sl-subtask-inner" });
        const mainRow = inner.createDiv({ cls: "sl-subtask-main" });

        const checkBtn = mainRow.createEl("button", {
            cls: "sl-subtask-check-btn" + (sub.completed ? " sl-done" : ""),
            attr: { "aria-label": sub.completed ? "Mark subtask incomplete" : "Complete subtask" }
        });
        setSvg(checkBtn, sub.completed ? SQUIRCLE_CHECK_FILLED_SVG : SQUIRCLE_HOLLOW_SVG);
        checkBtn.addEventListener("click", () => {
            sub.completed = !sub.completed;
            parentItem.updatedAt = Date.now();
            if (navigator.vibrate) navigator.vibrate(10);
            this.commitChange();
        });

        const titleInput = mainRow.createEl("input", {
            type: "text",
            cls: "sl-subtask-title-input" + (sub.completed ? " sl-done" : "")
        });
        titleInput.value = sub.title;

        const delBtn = mainRow.createEl("button", {
            cls: "sl-subtask-del-btn",
            attr: { "aria-label": "Delete subtask" }
        });
        setSvg(delBtn, CLOSE_SVG);
        delBtn.addEventListener("click", () => {
            parentItem.subtasks = parentItem.subtasks.filter(s => s.id !== sub.id);
            parentItem.updatedAt = Date.now();
            this.commitChange();
        });

        const notesWrap = inner.createDiv({ cls: "sl-subtask-notes-wrap" });
        const hasSubNote = Boolean(sub.note && sub.note.trim());
        notesWrap.style.display = hasSubNote ? "block" : "none";

        const notesArea = notesWrap.createEl("textarea", {
            cls: "sl-subtask-notes-input" + (sub.completed ? " sl-done" : ""),
            attr: { rows: "1" },
            placeholder: "Add subtext"
        });
        notesArea.value = sub.note || "";
        const autoSizeSubNote = () => {
            notesArea.style.height = "auto";
            notesArea.style.height = Math.max(20, notesArea.scrollHeight) + "px";
        };
        if (hasSubNote) requestAnimationFrame(autoSizeSubNote);

        let hideTimer = null;
        const showNotes = () => {
            if (hideTimer) clearTimeout(hideTimer);
            notesWrap.style.display = "block";
            requestAnimationFrame(autoSizeSubNote);
        };
        const maybeHideNotes = () => {
            hideTimer = setTimeout(() => {
                if (document.activeElement !== titleInput && document.activeElement !== notesArea && !notesArea.value.trim()) {
                    notesWrap.style.display = "none";
                }
            }, 180);
        };

        titleInput.addEventListener("focus", () => {
            this.contentEl.addClass("sl-input-focused");
            showNotes();
        });
        titleInput.addEventListener("input", () => {
            const clean = titleInput.value.trim();
            if (clean) {
                sub.title = clean;
                parentItem.updatedAt = Date.now();
                this.requestSave();
            }
        });
        titleInput.addEventListener("blur", () => {
            this.contentEl.removeClass("sl-input-focused");
            this.requestSave();
            maybeHideNotes();
        });

        notesArea.addEventListener("focus", () => {
            this.contentEl.addClass("sl-input-focused");
            showNotes();
        });
        notesArea.addEventListener("input", () => {
            sub.note = notesArea.value;
            parentItem.updatedAt = Date.now();
            autoSizeSubNote();
            this.requestSave();
        });
        notesArea.addEventListener("blur", () => {
            this.contentEl.removeClass("sl-input-focused");
            this.requestSave();
            maybeHideNotes();
        });

        if (swipeLeftDel || swipeRightDel) {
            let sStartX = 0;
            let sStartY = 0;
            let sDx = 0;
            let sSwiping = false;
            const SUB_THRESH = 68;

            inner.addEventListener("touchstart", (e) => {
                if (e.touches.length !== 1) return;
                if (document.activeElement === titleInput || document.activeElement === notesArea) return;
                sStartX = e.touches[0].clientX;
                sStartY = e.touches[0].clientY;
                sDx = 0;
                sSwiping = false;
                inner.style.transition = "none";
            }, { passive: true });

            inner.addEventListener("touchmove", (e) => {
                if (e.touches.length !== 1) return;
                const dx = e.touches[0].clientX - sStartX;
                const dy = e.touches[0].clientY - sStartY;
                if (!sSwiping) {
                    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return;
                    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                        sSwiping = true;
                    } else return;
                }
                const minX = swipeLeftDel ? -128 : 0;
                const maxX = swipeRightDel ? 128 : 0;
                const clamped = Math.max(minX, Math.min(maxX, dx));
                if (clamped === 0) return;
                e.stopPropagation();
                if (e.cancelable) e.preventDefault();
                sDx = clamped;
                inner.style.transform = `translateX(${clamped}px)`;
                bg.toggleClass("sl-right", clamped < 0);
                bg.toggleClass("sl-left", clamped > 0);
                bg.style.opacity = String(Math.min(1, Math.abs(clamped) / 52));
            }, { passive: false });

            inner.addEventListener("touchend", () => {
                if (!sSwiping) return;
                sSwiping = false;
                const shouldDelete = (sDx <= -SUB_THRESH && swipeLeftDel) || (sDx >= SUB_THRESH && swipeRightDel);
                if (shouldDelete) {
                    parentItem.subtasks = parentItem.subtasks.filter(s => s.id !== sub.id);
                    parentItem.updatedAt = Date.now();
                    if (navigator.vibrate) navigator.vibrate(12);
                    this.commitChange();
                } else {
                    inner.style.transition = "transform 0.18s ease";
                    inner.style.transform = "translateX(0px)";
                    bg.style.opacity = "0";
                }
                sDx = 0;
            }, { passive: true });
        }
    }

    // -----------------------------------------------------------------------
    // Touch & Mouse Gesture Handlers (Swipe + Hold-to-Reorder + Hold-Quick-Bar)
    // -----------------------------------------------------------------------

    attachGestureHandlers(listEl, scrollArea, wrapper, card, bgRightSwipe, bgLeftSwipe, item, allowReorder) {
        let startX = 0;
        let startY = 0;
        let currentDx = 0;
        let isSwiping = false;
        let isScrolling = false;
        let isDragging = false;
        let didReorderMove = false;
        let thresholdHit = false;
        let holdTimer = null;
        let autoScrollRaf = null;
        let lastPointerY = 0;
        let lastReorderY = 0;

        const SWIPE_THRESHOLD = 82;
        const HOLD_MS = 220;

        const clearHold = () => {
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
        };

        const stopAutoScroll = () => {
            if (autoScrollRaf) {
                cancelAnimationFrame(autoScrollRaf);
                autoScrollRaf = null;
            }
        };

        const reorderAtPointerY = (clientY, scrollDir = 0) => {
            if (!allowReorder) return;
            const myPinned = wrapper.dataset.pinned;
            const enforcePinGroup = this.isStarredOnTop(this.getSortMode());
            const dy = clientY - lastReorderY;
            const movingDown = dy > 0 || scrollDir > 0;
            const movingUp = dy < 0 || scrollDir < 0;

            if (movingDown) {
                let nextSib = wrapper.nextElementSibling;
                while (nextSib && nextSib.classList.contains("sl-swipe-wrapper") && (!enforcePinGroup || nextSib.dataset.pinned === myPinned)) {
                    const rect = nextSib.getBoundingClientRect();
                    const triggerY = rect.top + Math.min(20, rect.height * 0.28);
                    if (clientY >= triggerY) {
                        listEl.insertBefore(wrapper, nextSib.nextSibling);
                        didReorderMove = true;
                        if (navigator.vibrate) navigator.vibrate(6);
                        nextSib = wrapper.nextElementSibling;
                    } else break;
                }
            } else if (movingUp) {
                let prevSib = wrapper.previousElementSibling;
                while (prevSib && prevSib.classList.contains("sl-swipe-wrapper") && (!enforcePinGroup || prevSib.dataset.pinned === myPinned)) {
                    const rect = prevSib.getBoundingClientRect();
                    const triggerY = rect.bottom - Math.min(20, rect.height * 0.28);
                    if (clientY <= triggerY) {
                        listEl.insertBefore(wrapper, prevSib);
                        didReorderMove = true;
                        if (navigator.vibrate) navigator.vibrate(6);
                        prevSib = wrapper.previousElementSibling;
                    } else break;
                }
            }
            lastReorderY = clientY;
        };

        const runAutoScroll = () => {
            if (!isDragging || !allowReorder) return;
            const areaRect = scrollArea.getBoundingClientRect();
            const edgeZone = 72;
            let delta = 0;
            if (lastPointerY < areaRect.top + edgeZone) {
                const ratio = (areaRect.top + edgeZone - lastPointerY) / edgeZone;
                delta = -Math.max(4, Math.round(14 * ratio));
            } else if (lastPointerY > areaRect.bottom - edgeZone) {
                const ratio = (lastPointerY - (areaRect.bottom - edgeZone)) / edgeZone;
                delta = Math.max(4, Math.round(14 * ratio));
            }
            if (delta !== 0) {
                scrollArea.scrollTop += delta;
                reorderAtPointerY(lastPointerY, delta > 0 ? 1 : -1);
            }
            autoScrollRaf = requestAnimationFrame(runAutoScroll);
        };

        const beginDrag = () => {
            isDragging = true;
            didReorderMove = false;
            isSwiping = false;
            isScrolling = false;
            lastReorderY = lastPointerY;
            clearHold();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            if (allowReorder) {
                wrapper.addClass("sl-dragging");
                listEl.addClass("sl-reordering");
                autoScrollRaf = requestAnimationFrame(runAutoScroll);
            }
            if (navigator.vibrate) navigator.vibrate(18);
        };

        const endDrag = () => {
            stopAutoScroll();
            isDragging = false;
            wrapper.removeClass("sl-dragging");
            listEl.removeClass("sl-reordering");
            wrapper.dataset.justDragged = "1";
            setTimeout(() => { delete wrapper.dataset.justDragged; }, 160);

            if (didReorderMove && allowReorder) {
                this.applyDomOrderToData(listEl);
            } else if (!this.expandedItemIds.has(item.id)) {
                this.quickActionsItemId = this.quickActionsItemId === item.id ? null : item.id;
                this.render();
            }
        };

        const onStart = (clientX, clientY, e, isTouch) => {
            if (e.target && (
                e.target.closest(".sl-details-drawer") ||
                e.target.closest(".sl-quick-actions-strip") ||
                e.target.closest("button") ||
                e.target.closest("input") ||
                e.target.closest("textarea")
            )) {
                return;
            }

            startX = clientX;
            startY = clientY;
            lastPointerY = clientY;
            currentDx = 0;
            isSwiping = false;
            isScrolling = false;
            isDragging = false;
            didReorderMove = false;
            thresholdHit = false;
            card.style.transition = "none";

            if (isTouch) {
                e.stopPropagation();
            } else if (e.cancelable) {
                e.preventDefault();
            }

            clearHold();
            if (!this.expandedItemIds.has(item.id)) {
                holdTimer = setTimeout(() => {
                    holdTimer = null;
                    if (!isSwiping && !isScrolling) {
                        beginDrag();
                    }
                }, HOLD_MS);
            }
        };

        const onMove = (clientX, clientY, e, isTouch) => {
            lastPointerY = clientY;

            if (isDragging) {
                e.stopPropagation();
                if (e.cancelable) e.preventDefault();
                reorderAtPointerY(clientY);
                return;
            }

            const dx = clientX - startX;
            const dy = clientY - startY;

            if (holdTimer && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
                clearHold();
            }

            if (isScrolling) return;

            if (!isSwiping) {
                if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
                    if (!isTouch && allowReorder && !this.expandedItemIds.has(item.id)) {
                        beginDrag();
                        reorderAtPointerY(clientY);
                        return;
                    }
                    isScrolling = true;
                    return;
                }
                if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                    isSwiping = true;
                } else {
                    return;
                }
            }

            if (isSwiping) {
                const rightAction = this.plugin.settings.swipeRightAction || "none";
                const leftAction = this.plugin.settings.swipeLeftAction || "none";
                if (rightAction === "none" && leftAction === "none") return;

                e.stopPropagation();
                if (e.cancelable) e.preventDefault();

                const maxPull = card.offsetWidth || window.innerWidth || 600;
                const minAllowed = leftAction === "none" ? 0 : -maxPull;
                const maxAllowed = rightAction === "none" ? 0 : maxPull;
                const clamped = Math.max(minAllowed, Math.min(maxAllowed, dx));
                currentDx = clamped;
                card.style.transform = `translateX(${clamped}px)`;

                if (clamped > 0) {
                    bgRightSwipe.style.opacity = String(Math.min(1, clamped / 65));
                    bgLeftSwipe.style.opacity = "0";
                } else if (clamped < 0) {
                    bgLeftSwipe.style.opacity = String(Math.min(1, Math.abs(clamped) / 65));
                    bgRightSwipe.style.opacity = "0";
                } else {
                    bgRightSwipe.style.opacity = "0";
                    bgLeftSwipe.style.opacity = "0";
                }

                const crossed = Math.abs(clamped) >= SWIPE_THRESHOLD;
                if (crossed && !thresholdHit) {
                    thresholdHit = true;
                    wrapper.addClass("sl-swipe-armed");
                    if (navigator.vibrate) navigator.vibrate(14);
                } else if (!crossed && thresholdHit) {
                    thresholdHit = false;
                    wrapper.removeClass("sl-swipe-armed");
                }
            }
        };

        let cleanupWindowTouch = null;

        const resetSwipeVisuals = () => {
            if (isDragging) return;
            if (cleanupWindowTouch) {
                cleanupWindowTouch();
                cleanupWindowTouch = null;
            }
            if (this._activeSwipeReset === resetSwipeVisuals) {
                this._activeSwipeReset = null;
            }
            wrapper.removeClass("sl-swipe-armed");
            card.style.transition = "transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)";
            card.style.transform = "translateX(0px)";
            bgRightSwipe.style.opacity = "0";
            bgLeftSwipe.style.opacity = "0";
            isSwiping = false;
            currentDx = 0;
        };

        const onCancel = () => {
            clearHold();
            if (isDragging) {
                endDrag();
                return;
            }
            resetSwipeVisuals();
        };

        const onEnd = () => {
            clearHold();
            if (cleanupWindowTouch) {
                cleanupWindowTouch();
                cleanupWindowTouch = null;
            }
            if (this._activeSwipeReset === resetSwipeVisuals) {
                this._activeSwipeReset = null;
            }

            if (isDragging) {
                endDrag();
                return;
            }

            wrapper.removeClass("sl-swipe-armed");
            if (!isSwiping) {
                if (currentDx !== 0 || (card.style.transform && card.style.transform !== "translateX(0px)")) {
                    resetSwipeVisuals();
                }
                return;
            }

            wrapper.dataset.justDragged = "1";
            setTimeout(() => { delete wrapper.dataset.justDragged; }, 140);

            card.style.transition = "transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)";
            const leftAction = this.plugin.settings.swipeLeftAction || "none";
            const rightAction = this.plugin.settings.swipeRightAction || "none";

            const execute = (action, direction) => {
                if (action === "delete" || action === "complete") {
                    card.style.transform = direction === "left" ? "translateX(-110%)" : "translateX(110%)";
                    setTimeout(() => this.triggerItemAction(item, action), 140);
                } else if (action === "move" || action === "details") {
                    card.style.transform = "translateX(0px)";
                    bgRightSwipe.style.opacity = "0";
                    bgLeftSwipe.style.opacity = "0";
                    setTimeout(() => this.triggerItemAction(item, action), 90);
                } else {
                    resetSwipeVisuals();
                }
            };

            if (currentDx <= -SWIPE_THRESHOLD && leftAction !== "none") {
                execute(leftAction, "left");
            } else if (currentDx >= SWIPE_THRESHOLD && rightAction !== "none") {
                execute(rightAction, "right");
            } else {
                card.style.transform = "translateX(0px)";
                bgRightSwipe.style.opacity = "0";
                bgLeftSwipe.style.opacity = "0";
            }

            isSwiping = false;
            currentDx = 0;
        };

        card.addEventListener("touchstart", (e) => {
            if (this._activeSwipeReset && this._activeSwipeReset !== resetSwipeVisuals) {
                this._activeSwipeReset();
            }
            if (e.touches.length !== 1) {
                onCancel();
                return;
            }
            if (cleanupWindowTouch) {
                cleanupWindowTouch();
                cleanupWindowTouch = null;
            }
            this._activeSwipeReset = resetSwipeVisuals;

            const handleWinTouchEnd = () => onEnd();
            const handleWinTouchCancel = () => onCancel();
            window.addEventListener("touchend", handleWinTouchEnd, { passive: true, capture: true });
            window.addEventListener("touchcancel", handleWinTouchCancel, { passive: true, capture: true });
            window.addEventListener("blur", handleWinTouchCancel);
            cleanupWindowTouch = () => {
                window.removeEventListener("touchend", handleWinTouchEnd, true);
                window.removeEventListener("touchcancel", handleWinTouchCancel, true);
                window.removeEventListener("blur", handleWinTouchCancel);
            };

            onStart(e.touches[0].clientX, e.touches[0].clientY, e, true);
        }, { passive: true });

        card.addEventListener("touchmove", (e) => {
            if (e.touches.length !== 1) {
                onCancel();
                return;
            }
            onMove(e.touches[0].clientX, e.touches[0].clientY, e, true);
        }, { passive: false });

        card.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            onStart(e.clientX, e.clientY, e, false);

            const handleMouseMove = (ev) => onMove(ev.clientX, ev.clientY, ev, false);
            const handleMouseUp = () => {
                window.removeEventListener("mousemove", handleMouseMove);
                window.removeEventListener("mouseup", handleMouseUp);
                onEnd();
            };
            window.addEventListener("mousemove", handleMouseMove);
            window.addEventListener("mouseup", handleMouseUp);
        });
    }
}

// ---------------------------------------------------------------------------
// Obsidian Plugin Settings Tab (Task Swiper)
// ---------------------------------------------------------------------------

class TaskSwiperSettingTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();
        containerEl.addClass("sl-settings-root");

        const swipeOptions = {
            complete: "Complete task",
            delete: "Delete item",
            move: "Move to list",
            details: "More details",
            none: "None (disabled)"
        };

        new Setting(containerEl)
            .setName("Swipe left")
            .setDesc("Action performed when swiping an item to the left.")
            .addDropdown((dropdown) => {
                dropdown
                    .addOptions(swipeOptions)
                    .setValue(this.plugin.settings.swipeLeftAction)
                    .onChange(async (value) => {
                        this.plugin.settings.swipeLeftAction = value;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName("Swipe right")
            .setDesc("Action performed when swiping an item to the right.")
            .addDropdown((dropdown) => {
                dropdown
                    .addOptions(swipeOptions)
                    .setValue(this.plugin.settings.swipeRightAction)
                    .onChange(async (value) => {
                        this.plugin.settings.swipeRightAction = value;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName("Swap swipe directions")
            .setDesc("Quickly flip your swipe left and swipe right actions.")
            .addButton((btn) => {
                btn
                    .setButtonText("Swap")
                    .onClick(async () => {
                        const prevLeft = this.plugin.settings.swipeLeftAction;
                        this.plugin.settings.swipeLeftAction = this.plugin.settings.swipeRightAction;
                        this.plugin.settings.swipeRightAction = prevLeft;
                        await this.plugin.saveSettings();
                        this.display();
                    });
            });

        // Single button that switches directly between Star and Complete icons
        const reversed = Boolean(this.plugin.settings.swapCompleteAndStar);
        const swapSetting = new Setting(containerEl)
            .setName("Reverse star & complete")
            .setDesc(reversed
                ? "Squircle completes task · Button stars task"
                : "Squircle stars task · Button completes task");

        const visualToggleBtn = swapSetting.controlEl.createEl("button", {
            cls: "sl-swap-visual-toggle",
            attr: {
                "aria-label": reversed
                    ? "Complete (click to switch to Star)"
                    : "Star (click to switch to Complete)"
            }
        });
        setSvg(visualToggleBtn, reversed ? CHECK_CIRCLE_OUTLINE_SVG : STAR_OUTLINE_SVG);

        visualToggleBtn.addEventListener("click", async () => {
            this.plugin.settings.swapCompleteAndStar = !this.plugin.settings.swapCompleteAndStar;
            await this.plugin.saveSettings();
            this.display();
        });

        new Setting(containerEl)
            .setName("Show Completed section at bottom")
            .setDesc("Display a collapsible Completed (N) section at the bottom of each list (also always accessible from the top checkmark button).")
            .addToggle((toggle) => {
                toggle
                    .setValue(this.plugin.settings.showCompletedAtBottom !== false)
                    .onChange(async (value) => {
                        this.plugin.settings.showCompletedAtBottom = value;
                        await this.plugin.saveSettings();
                    });
            });
    }
}

// ---------------------------------------------------------------------------
// Main Plugin Class
// ---------------------------------------------------------------------------

class TaskSwiperPlugin extends Plugin {
    async onload() {
        await this.loadSettings();
        this.addSettingTab(new TaskSwiperSettingTab(this.app, this));

        this.inFlightSwitches = new WeakMap();
        this.manualOffLeaves = new WeakMap();
        this.retryTimers = new WeakMap();

        this.registerView(
            VIEW_TYPE_SWIPE_LIST,
            (leaf) => new SwipeListView(leaf, this)
        );

        this.addCommand({
            id: "toggle-task-swiper",
            name: "Toggle Task Swiper Mode",
            callback: async () => {
                const leaf = this.app.workspace.getMostRecentLeaf();
                if (!leaf) return;
                const view = leaf.view;
                if (view instanceof SwipeListView && view.file) {
                    await view.save();
                    await this.setSwipableMode(leaf, view.file, false);
                } else if (view instanceof MarkdownView && view.file) {
                    await this.setSwipableMode(leaf, view.file, true);
                }
            }
        });

        this.registerEvent(
            this.app.workspace.on("file-menu", (menu, file, source, leaf) => {
                if (!(file instanceof TFile) || file.extension !== "md") return;
                const targetLeaf = leaf || this.app.workspace.getMostRecentLeaf();
                if (targetLeaf && targetLeaf.view instanceof SwipeListView) return;

                const isSwipable = this.isFileSwipable(file);
                menu.addItem((item) => {
                    item
                        .setTitle(isSwipable ? "Switch to Markdown View" : "Switch to Task Swiper")
                        .setIcon(isSwipable ? "file-text" : "list")
                        .onClick(async () => {
                            const activeLeaf = leaf || this.app.workspace.getMostRecentLeaf();
                            if (activeLeaf) {
                                await this.setSwipableMode(activeLeaf, file, !isSwipable);
                            }
                        });
                });
            })
        );

        this.registerEvent(
            this.app.workspace.on("active-leaf-change", (leaf) => {
                this.checkLeafWithRetry(leaf);
            })
        );

        this.registerEvent(
            this.app.workspace.on("file-open", () => {
                this.checkAllMarkdownLeaves();
            })
        );

        this.registerEvent(
            this.app.workspace.on("layout-change", () => {
                this.checkAllMarkdownLeaves();
            })
        );

        this.registerEvent(
            this.app.metadataCache.on("changed", (file) => {
                this.app.workspace.iterateAllLeaves((leaf) => {
                    if (leaf.view instanceof MarkdownView && leaf.view.file && leaf.view.file.path === file.path) {
                        this.checkLeafWithRetry(leaf);
                    }
                });
            })
        );

        this.app.workspace.onLayoutReady(() => {
            this.checkAllMarkdownLeaves();
        });
    }

    async loadSettings() {
        const loaded = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded || {});
        this.settings.starredOnTopBySort = Object.assign(
            {},
            DEFAULT_SETTINGS.starredOnTopBySort,
            (loaded && loaded.starredOnTopBySort) || {}
        );
    }

    async saveSettings() {
        await this.saveData(this.settings);
        this.refreshOpenViews();
    }

    refreshOpenViews() {
        this.app.workspace.iterateAllLeaves((leaf) => {
            if (leaf.view instanceof SwipeListView) {
                leaf.view.render();
            }
        });
    }

    isFileSwipable(file) {
        if (!file) return false;
        const cache = this.app.metadataCache.getFileCache(file);
        if (!cache || !cache.frontmatter) return false;
        const val = cache.frontmatter[FRONTMATTER_KEY];
        const altVal = cache.frontmatter[ALT_FRONTMATTER_KEY];
        const legacyVal = cache.frontmatter[LEGACY_FRONTMATTER_KEY];
        return val === true || val === "true"
            || altVal === true || altVal === "true"
            || legacyVal === true || legacyVal === "true";
    }

    getListSortOrder(file) {
        const cache = this.app.metadataCache.getFileCache(file);
        const raw = cache && cache.frontmatter ? cache.frontmatter["list-order"] : null;
        const num = typeof raw === "number" ? raw : Number(raw);
        return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
    }

    getSortedSwipableFiles() {
        const files = this.app.vault.getMarkdownFiles().filter(f => this.isFileSwipable(f));
        files.sort((a, b) => {
            const oa = this.getListSortOrder(a);
            const ob = this.getListSortOrder(b);
            if (oa !== ob) return oa - ob;
            return a.basename.localeCompare(b.basename);
        });
        return files;
    }

    clearLeafRetries(leaf) {
        const timers = this.retryTimers.get(leaf);
        if (timers) {
            for (const id of timers) clearTimeout(id);
            this.retryTimers.delete(leaf);
        }
    }

    async setSwipableMode(leaf, file, enable) {
        if (!leaf || !file) return;
        this.clearLeafRetries(leaf);
        this.inFlightSwitches.set(leaf, file.path);

        if (!enable) {
            this.manualOffLeaves.set(leaf, { path: file.path, until: Date.now() + 1200 });
        } else {
            this.manualOffLeaves.delete(leaf);
        }

        try {
            await this.app.fileManager.processFrontMatter(file, (fm) => {
                fm[ALT_FRONTMATTER_KEY] = enable;
                fm[FRONTMATTER_KEY] = enable;
                if (LEGACY_FRONTMATTER_KEY in fm) delete fm[LEGACY_FRONTMATTER_KEY];
            });

            if (enable) {
                await leaf.setViewState({
                    type: VIEW_TYPE_SWIPE_LIST,
                    state: { file: file.path }
                });
            } else {
                await leaf.setViewState({
                    type: "markdown",
                    state: { file: file.path }
                });
            }
        } finally {
            if (this.inFlightSwitches.get(leaf) === file.path) {
                this.inFlightSwitches.delete(leaf);
            }
        }
    }

    checkAllMarkdownLeaves() {
        this.app.workspace.iterateAllLeaves((leaf) => {
            if (leaf.view instanceof MarkdownView) {
                this.checkLeafWithRetry(leaf);
            }
        });
    }

    checkLeafWithRetry(leaf) {
        if (!leaf) return;
        this.clearLeafRetries(leaf);

        const attempt = () => {
            if (!(leaf.view instanceof MarkdownView)) return;
            const file = leaf.view.file;
            if (!file) return;

            const manualOff = this.manualOffLeaves.get(leaf);
            if (manualOff && manualOff.path === file.path && Date.now() < manualOff.until) {
                return;
            }

            if (this.inFlightSwitches.get(leaf) === file.path) return;

            if (this.isFileSwipable(file)) {
                this.inFlightSwitches.set(leaf, file.path);
                leaf.setViewState({
                    type: VIEW_TYPE_SWIPE_LIST,
                    state: { file: file.path }
                }).finally(() => {
                    if (this.inFlightSwitches.get(leaf) === file.path) {
                        this.inFlightSwitches.delete(leaf);
                    }
                });
            }
        };

        attempt();
        const timers = [
            setTimeout(attempt, 60),
            setTimeout(attempt, 180),
            setTimeout(attempt, 380)
        ];
        this.retryTimers.set(leaf, timers);
    }
}

TaskSwiperPlugin._test = {
    parseMarkdownToListData,
    serializeListDataToMarkdown,
    serializeItemBlock,
    insertItemBlockIntoMarkdown,
    getScheduleColor,
    getExpirationColor,
    formatCompactAge
};

module.exports = TaskSwiperPlugin;
