const test = require("node:test");
const assert = require("node:assert/strict");
const TaskSwiperPlugin = require("../main.js");

const {
    parseMarkdownToListData,
    serializeListDataToMarkdown,
    serializeItemBlock,
    insertItemBlockIntoMarkdown,
    getScheduleColor,
    getExpirationColor,
    formatCompactAge
} = TaskSwiperPlugin._test;

test("round-trips full Google Tasks Markdown export format with metadata, subtasks, and Completed section", () => {
    const md = [
        "---",
        "task-swiper: true",
        "swipe-list: true",
        'list-title: "Tasks"',
        "list-order: 0",
        'exported-at: "2026-12-29T20:20:00Z"',
        "---",
        "",
        "- [ ] **Renew registration** [schedule:: 2026-12-30 09:00] [expire:: 2027-01-15] [expire-set:: 2026-12-29] [updated:: 2026-12-29T18:00:00Z]",
        "  Van plate yearly",
        "  Check smog cert",
        "  - [ ] Find paperwork",
        "    In glovebox",
        "  - [x] Pay online",
        "- [ ] Buy milk [updated:: 2026-12-28T12:30:00Z]",
        "",
        "## Completed",
        "- [x] Call grandma [updated:: 2026-12-27T09:15:00Z]",
        "  Asked about cookies",
        ""
    ].join("\n");

    const parsed = parseMarkdownToListData(md);
    assert.equal(parsed.defaultPrefix, "- [ ] ");
    assert.equal(parsed.items.length, 3);

    const [first, second, third] = parsed.items;
    assert.equal(first.title, "Renew registration");
    assert.equal(first.pinned, true);
    assert.equal(first.completed, false);
    assert.equal(first.dueDate, "2026-12-30");
    assert.equal(first.dueTime, "09:00");
    assert.equal(first.deadlineDate, "2027-01-15");
    assert.equal(first.deadlineSetDate, "2026-12-29");
    assert.equal(first.updatedAt, Date.parse("2026-12-29T18:00:00Z"));
    assert.equal(first.note, "Van plate yearly\nCheck smog cert");
    assert.equal(first.subtasks.length, 2);
    assert.equal(first.subtasks[0].title, "Find paperwork");
    assert.equal(first.subtasks[0].completed, false);
    assert.equal(first.subtasks[0].note, "In glovebox");
    assert.equal(first.subtasks[1].title, "Pay online");
    assert.equal(first.subtasks[1].completed, true);

    assert.equal(second.title, "Buy milk");
    assert.equal(second.pinned, false);
    assert.equal(second.completed, false);
    assert.equal(second.dueDate, null);
    assert.equal(second.deadlineDate, null);
    assert.equal(second.updatedAt, Date.parse("2026-12-28T12:30:00Z"));

    assert.equal(third.title, "Call grandma");
    assert.equal(third.completed, true);
    assert.equal(third.updatedAt, Date.parse("2026-12-27T09:15:00Z"));
    assert.equal(third.note, "Asked about cookies");

    const serialized = serializeListDataToMarkdown(parsed);
    assert.equal(serialized, md);
});

test("maintains backward compatibility with legacy plain-line swipe-list notes", () => {
    const legacy = [
        "---",
        "swipe-list: true",
        "---",
        "",
        "**Starred legacy item**",
        "  Legacy subtext",
        "  - [ ] Legacy sub",
        "Plain task",
        ""
    ].join("\n");

    const parsed = parseMarkdownToListData(legacy);
    assert.equal(parsed.defaultPrefix, "");
    assert.equal(parsed.items.length, 2);
    assert.equal(parsed.items[0].title, "Starred legacy item");
    assert.equal(parsed.items[0].pinned, true);
    assert.equal(parsed.items[0].note, "Legacy subtext");
    assert.equal(parsed.items[0].subtasks.length, 1);
    assert.equal(parsed.items[1].title, "Plain task");
    assert.equal(parsed.items[1].prefix, "");

    assert.equal(serializeListDataToMarkdown(parsed), legacy);
});

test("sorts completed subtasks to bottom and places completed top-level items under ## Completed", () => {
    const data = {
        frontmatter: "---\ntask-swiper: true\nswipe-list: true\n---",
        defaultPrefix: "- [ ] ",
        items: [
            { id: "1", prefix: "- [ ] ", title: "Done item", pinned: false, completed: true, note: "", subtasks: [] },
            { id: "2", prefix: "- [ ] ", title: "Normal item", pinned: false, completed: false, note: "", subtasks: [] },
            {
                id: "3",
                prefix: "- [ ] ",
                title: "Starred item",
                pinned: true,
                completed: false,
                dueDate: "2027-02-01",
                dueTime: null,
                note: "",
                subtasks: [
                    { id: "s1", title: "Done sub", completed: true, note: "" },
                    { id: "s2", title: "Active sub", completed: false, note: "Detail" }
                ]
            }
        ]
    };

    const out = serializeListDataToMarkdown(data);
    assert.equal(
        out,
        [
            "---",
            "task-swiper: true",
            "swipe-list: true",
            "---",
            "",
            "- [ ] **Starred item** [schedule:: 2027-02-01]",
            "  - [ ] Active sub",
            "    Detail",
            "  - [x] Done sub",
            "- [ ] Normal item",
            "",
            "## Completed",
            "- [x] Done item",
            ""
        ].join("\n")
    );
});

test("inserts moved item block cleanly below YAML frontmatter", () => {
    const target = "---\ntask-swiper: true\nswipe-list: true\n---\n\n- [ ] Existing item\n";
    const block = serializeItemBlock({
        prefix: "- [ ] ",
        title: "Moved task",
        pinned: true,
        completed: false,
        dueDate: "2027-01-05",
        dueTime: "14:30",
        note: "Subtext line",
        subtasks: [{ title: "Sub 1", completed: false, note: "" }]
    });
    const updated = insertItemBlockIntoMarkdown(target, block);
    assert.equal(
        updated,
        "---\ntask-swiper: true\nswipe-list: true\n---\n\n- [ ] **Moved task** [schedule:: 2027-01-05 14:30]\n  Subtext line\n  - [ ] Sub 1\n- [ ] Existing item\n"
    );
});

test("computes Task Swiper schedule colors, expiration Blue→Purple→Red gradient, and compact ages", () => {
    const today = "2026-12-29";
    assert.equal(getScheduleColor("2026-12-30", "#E6E6EA", today), "#E6E6EA");
    assert.equal(getScheduleColor("2026-12-29", "#E6E6EA", today), "#1D9BF0");
    assert.equal(getScheduleColor("2026-12-28", "#E6E6EA", today), "#F4212E");

    assert.equal(getExpirationColor("2027-01-08", "2026-12-29", today), "#1d9bf0");
    assert.equal(getExpirationColor("2027-01-03", "2026-12-24", today), "#a855f7");
    assert.equal(getExpirationColor("2026-12-29", "2026-12-20", today), "#F4212E");

    const now = Date.parse("2026-12-29T20:00:00Z");
    assert.equal(formatCompactAge(now - 20 * 1000, now), "now");
    assert.equal(formatCompactAge(now - 15 * 60 * 1000, now), "15m");
    assert.equal(formatCompactAge(now - 5 * 3600 * 1000, now), "5h");
    assert.equal(formatCompactAge(now - 4 * 86400 * 1000, now), "4d");
    assert.equal(formatCompactAge(now - 400 * 86400 * 1000, now), "1y");
});
