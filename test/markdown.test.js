const test = require("node:test");
const assert = require("node:assert/strict");
const TaskSwiperPlugin = require("../main.js");

const {
    parseMarkdownToListData,
    serializeListDataToMarkdown,
    serializeItemBlock,
    insertItemBlockIntoMarkdown
} = TaskSwiperPlugin._test;

test("round-trips frontmatter, starred bold items, subtext, subtasks, subtask subtext, and completed items", () => {
    const md = [
        "---",
        "swipe-list: true",
        "---",
        "",
        "**Renew registration**",
        "  Van plate yearly",
        "  Check smog cert",
        "  - [ ] Find paperwork",
        "    In glovebox",
        "  - [x] Pay online",
        "Buy milk",
        "- [x] Call grandma",
        "  Asked about cookies",
        ""
    ].join("\n");

    const parsed = parseMarkdownToListData(md);
    assert.equal(parsed.items.length, 3);

    const [first, second, third] = parsed.items;
    assert.equal(first.title, "Renew registration");
    assert.equal(first.pinned, true);
    assert.equal(first.completed, false);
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

    assert.equal(third.title, "Call grandma");
    assert.equal(third.completed, true);
    assert.equal(third.note, "Asked about cookies");

    const serialized = serializeListDataToMarkdown(parsed);
    assert.equal(serialized, md);
});

test("sorts completed subtasks to bottom and completed top-level items after active items", () => {
    const data = {
        frontmatter: "---\nswipe-list: true\n---",
        defaultPrefix: "",
        items: [
            { id: "1", prefix: "", title: "Done item", pinned: false, completed: true, note: "", subtasks: [] },
            { id: "2", prefix: "", title: "Normal item", pinned: false, completed: false, note: "", subtasks: [] },
            {
                id: "3",
                prefix: "",
                title: "Starred item",
                pinned: true,
                completed: false,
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
            "swipe-list: true",
            "---",
            "",
            "**Starred item**",
            "  - [ ] Active sub",
            "    Detail",
            "  - [x] Done sub",
            "Normal item",
            "- [x] Done item",
            ""
        ].join("\n")
    );
});

test("inserts moved item block cleanly below YAML frontmatter", () => {
    const target = "---\nswipe-list: true\n---\n\nExisting item\n";
    const block = serializeItemBlock({
        prefix: "",
        title: "Moved task",
        pinned: true,
        completed: false,
        note: "Subtext line",
        subtasks: [{ title: "Sub 1", completed: false, note: "" }]
    });
    const updated = insertItemBlockIntoMarkdown(target, block);
    assert.equal(
        updated,
        "---\nswipe-list: true\n---\n\n**Moved task**\n  Subtext line\n  - [ ] Sub 1\nExisting item\n"
    );
});
