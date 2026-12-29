/*
 * Obsidian Swipe List Plugin v2.62.0
 * Clean swipable list view for plain lines, bullet lists, and checklists.
 * - Three-dot menu toggle (supports swipe-list: true & legacy swipe-todo: true)
 * - Bigger, sharper pointed Star button on the left side pins items to the top
 * - Tap entry body to expand/collapse auto-sizing notes; tap right edit button to edit mainline inline
 * - Easier, faster hold-to-reorder (240ms hold, forgiving jitter, smooth edge auto-scroll)
 * - Floating circular + button that expands flush at the bottom / above the keyboard
 * - Swipe left to delete (with Undo), swipe right to move to another Swipe List
 * - Manual / Inverted sort
 */

const { Plugin, PluginSettingTab, Setting, TextFileView, MarkdownView, Modal, Notice, TFile, setIcon } = require("obsidian");

const DEFAULT_SETTINGS = {
    swipeLeftAction: "delete", // "delete" | "move" | "none"
    swipeRightAction: "move"   // "delete" | "move" | "none"
};

const VIEW_TYPE_SWIPE_LIST = "swipe-list-view";
const FRONTMATTER_KEY = "swipe-list";
const LEGACY_FRONTMATTER_KEY = "swipe-todo";

// Hollow circle (unpinned) & filled circle (pinned) SVGs
const CIRCLE_HOLLOW_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>`;
const CIRCLE_FILLED_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>`;

function setCircleIcon(el, filled) {
    el.innerHTML = filled ? CIRCLE_FILLED_SVG : CIRCLE_HOLLOW_SVG;
}

// Closed & wide-gap unlocked padlock SVGs for unmistakable lock state
const LOCK_CLOSED_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
const LOCK_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.33-2.5"/></svg>`;

function setLockIcon(el, locked) {
    el.innerHTML = locked ? LOCK_CLOSED_SVG : LOCK_OPEN_SVG;
}

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function generateId() {
    return "i_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ---------------------------------------------------------------------------
// Markdown Parser & Serializer
// ---------------------------------------------------------------------------

function parseMarkdownToListData(rawText) {
    const text = (rawText || "").replace(/\r\n/g, "\n");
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

    const indentedRegex = /^(?:\t|  +)(.*)$/;
    // Match any leading list marker:
    // - Bullet + checkbox: "- [ ] ", "* [x] ", "+ [/] ", "- [] "
    // - Standalone checkbox: "[ ] ", "[x] ", "[] "
    // - Numbered list (+ optional checkbox): "1. ", "2) ", "1. [ ] "
    // - Standard or unicode bullets/symbols: "- ", "* ", "+ ", "• ", "◦ ", "▪ ", "▫ ", "– ", "— ", "☐ ", "☑ ", "☒ ", "> "
    const listPrefixRegex = /^(\s*(?:(?:[-*+•◦▪▫–—]|\d+[.)])\s+(?:\[[^\]]?\]\s*)?|\[[^\]]?\]\s*|[☐☑☒✓✔]\s+|(?:[-*+•◦▪▫–—]|\d+[.)]|>)\s+))(.*)$/;

    let bulletCount = 0;
    let plainCount = 0;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (line.trim() === "") {
            currentItem = null;
            continue;
        }

        const indentMatch = line.match(indentedRegex);
        if (indentMatch && currentItem) {
            let noteLine = indentMatch[1];
            if (noteLine.startsWith("> ")) {
                noteLine = noteLine.slice(2);
            } else if (noteLine === ">") {
                noteLine = "";
            }
            currentItem.notes.push(noteLine);
            continue;
        }

        let prefix = "";
        let content = line;

        const prefixMatch = line.match(listPrefixRegex);
        if (prefixMatch) {
            prefix = prefixMatch[1];
            content = prefixMatch[2];
            bulletCount++;
        } else {
            prefix = "";
            content = line.trim();
            plainCount++;
        }

        let pinned = false;
        content = content.trim();
        const boldMatch = content.match(/^\*\*(.+)\*\*$/);
        if (boldMatch && !boldMatch[1].includes("**")) {
            pinned = true;
            content = boldMatch[1].trim();
        }

        currentItem = {
            id: generateId(),
            prefix,
            title: content,
            pinned,
            notes: []
        };
        items.push(currentItem);
    }

    for (const item of items) {
        item.note = item.notes.join("\n").trimEnd();
        delete item.notes;
    }

    const defaultPrefix = bulletCount > plainCount ? "- " : "";

    return { frontmatter, defaultPrefix, items };
}

function serializeItemBlock(item) {
    const prefix = item.prefix != null ? item.prefix : "";
    const cleanTitle = item.title.trim();
    const line = item.pinned ? `${prefix}**${cleanTitle}**` : `${prefix}${cleanTitle}`;

    const out = [line];
    if (item.note && item.note.trim().length > 0) {
        const noteLines = item.note.replace(/\r\n/g, "\n").split("\n");
        for (const nl of noteLines) {
            out.push(`  ${nl}`);
        }
    }
    return out.join("\n");
}

function serializeListDataToMarkdown(data) {
    const chunks = [];

    if (data.frontmatter && data.frontmatter.trim()) {
        chunks.push(data.frontmatter.replace(/\n+$/, ""));
    }

    const pinned = data.items.filter(it => it.pinned);
    const unpinned = data.items.filter(it => !it.pinned);
    const ordered = [...pinned, ...unpinned];

    const itemLines = ordered.map(serializeItemBlock);
    if (itemLines.length > 0) {
        chunks.push(itemLines.join("\n"));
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
// Move Item Modal (Swipe Right Destination Picker)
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
        const files = this.app.vault.getMarkdownFiles();
        const result = [];
        for (const f of files) {
            if (this.currentFile && f.path === this.currentFile.path) continue;
            if (this.plugin.isFileSwipable(f)) {
                result.push(f);
            }
        }
        result.sort((a, b) => a.basename.localeCompare(b.basename));
        return result;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass("sl-move-modal");

        const header = contentEl.createDiv({ cls: "sl-modal-header" });
        header.createEl("h3", { text: "Move to list" });
        header.createDiv({
            cls: "sl-modal-subtitle",
            text: this.item.title
        });

        const searchWrap = contentEl.createDiv({ cls: "sl-modal-search-wrap" });
        const searchInput = searchWrap.createEl("input", {
            type: "text",
            placeholder: "Filter swipe lists...",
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
                    `---\n${FRONTMATTER_KEY}: true\n---\n\n`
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
                    ? "No matching swipe lists."
                    : "No other swipe lists yet. Enable another note from its three-dot menu or create one below."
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
// Custom Swipe List TextFileView
// ---------------------------------------------------------------------------

class SwipeListView extends TextFileView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
        this.listData = { frontmatter: "", defaultPrefix: "", items: [] };
        this.expandedItemIds = new Set();
        this.heldItemIds = new Set();
        this.selectedItemId = null;
        this.editingItemId = null;
        this.focusNoteItemId = null;
        this.sortMode = "manual"; // manual | inverted
        this.undoState = null;
        this.undoTimer = null;
        this.newItemPinned = false;
        this.isAddExpanded = false;
        this.addDockPosition = "bottom"; // "bottom" | "top"
        this._vpHandler = null;
        this._winResizeHandler = null;
        this._navObserver = null;
        this._navTransHandler = null;
        this._kbRecheckTimers = [];
        this._wasKbOpen = false;
        this._fabDelayTimer = null;
        this._fabCooldown = false;
        this._scrollFadeTimer = null;
        this._activeSwipeReset = null;
    }

    getViewType() {
        return VIEW_TYPE_SWIPE_LIST;
    }

    getDisplayText() {
        return this.file ? this.file.basename : "Swipe List";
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
            this.selectedItemId = null;
            this.editingItemId = null;
            this.isAddExpanded = false;
        }
        this.listData = parseMarkdownToListData(data);
        this.render();
    }

    clear() {
        this.listData = { frontmatter: "", defaultPrefix: "", items: [] };
        this.expandedItemIds.clear();
        this.heldItemIds.clear();
        this.selectedItemId = null;
        this.editingItemId = null;
        this.isAddExpanded = false;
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
        if (this._fabDelayTimer) clearTimeout(this._fabDelayTimer);
        if (this._scrollFadeTimer) clearTimeout(this._scrollFadeTimer);
        this.teardownViewportListener();
        await super.onClose();
    }

    scheduleKeyboardRechecks() {
        this.clearKeyboardRechecks();
        // Catch Obsidian's .mobile-navbar slide/fade-in after keyboard stows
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
            if (this.isAddExpanded) {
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
                this._navObserver = new MutationObserver(() => {
                    if (this.isAddExpanded) {
                        this.updateKeyboardOffset();
                        this.scheduleKeyboardRechecks();
                    }
                });
                this._navObserver.observe(navbar, { attributes: true, attributeFilter: ["class", "style"] });
                this._navTransHandler = () => {
                    if (this.isAddExpanded) this.updateKeyboardOffset();
                };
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

    triggerFabDelay(ms = 500) {
        if (!this.contentEl) return;
        this._fabCooldown = true;
        this.contentEl.addClass("sl-fab-cooldown");
        if (this._fabDelayTimer) clearTimeout(this._fabDelayTimer);
        this._fabDelayTimer = setTimeout(() => {
            this._fabDelayTimer = null;
            this._fabCooldown = false;
            if (this.contentEl) {
                this.contentEl.removeClass("sl-fab-cooldown");
            }
        }, ms);
    }

    getMobileNavbarOverlap(rootRect) {
        if (!document.body.classList.contains("is-mobile")) return 0;
        const navbar = document.querySelector(".mobile-navbar");
        if (!navbar) return 0;
        const style = window.getComputedStyle(navbar);
        if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) < 0.1) {
            return 0;
        }
        const navRect = navbar.getBoundingClientRect();
        if (navRect.height <= 0 || navRect.width <= 0) return 0;
        if (navRect.top >= rootRect.bottom - 2) return 0;
        const overlap = Math.round(rootRect.bottom - navRect.top);
        const bottomGap = Math.max(8, Math.round(window.innerHeight - navRect.bottom));
        return overlap > 0 ? overlap + bottomGap : 0;
    }

    updateKeyboardOffset() {
        if (!this.contentEl) return;
        const composer = this.contentEl.querySelector(".sl-add-bar");
        const rootRect = this.contentEl.getBoundingClientRect();

        let isKbOpen = false;
        let kbOverlap = 0;

        if (window.visualViewport) {
            const vv = window.visualViewport;
            const kbInsetFromScreen = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
            const isMobileInputFocused = Boolean(
                document.body.classList.contains("is-mobile") &&
                (this.isAddExpanded || this.editingItemId || this.contentEl.classList.contains("sl-input-focused"))
            );
            isKbOpen = kbInsetFromScreen > 120 || isMobileInputFocused;
            kbOverlap = kbInsetFromScreen > 120
                ? Math.max(0, Math.round(rootRect.bottom - (vv.offsetTop + vv.height)))
                : 0;
        } else if (
            document.body.classList.contains("is-mobile") &&
            (this.isAddExpanded || this.editingItemId || this.contentEl.classList.contains("sl-input-focused"))
        ) {
            isKbOpen = true;
            kbOverlap = 0;
        }

        if (this._wasKbOpen && !isKbOpen) {
            this.triggerFabDelay(500);
        }
        this._wasKbOpen = isKbOpen;
        this.contentEl.toggleClass("sl-kb-open", isKbOpen);

        if (!composer) return;

        if (isKbOpen) {
            composer.removeClass("sl-dock-top");
            composer.removeClass("sl-above-navbar");
            composer.addClass("sl-dock-bottom");
            composer.addClass("sl-kb-docked");
            composer.style.removeProperty("--sl-top-offset");
            composer.style.setProperty("--sl-kb-offset", `${(kbOverlap > 0 ? kbOverlap : 0) + 10}px`);
            return;
        }

        composer.removeClass("sl-kb-docked");
        const isTop = this.addDockPosition === "top";
        composer.toggleClass("sl-dock-top", isTop);
        composer.toggleClass("sl-dock-bottom", !isTop);

        if (isTop) {
            composer.removeClass("sl-above-navbar");
            composer.style.removeProperty("--sl-kb-offset");
            const headerEl = this.contentEl.querySelector(".sl-header");
            const topOffset = headerEl ? (headerEl.offsetTop + headerEl.offsetHeight + 6) : 44;
            composer.style.setProperty("--sl-top-offset", `${topOffset}px`);
            return;
        }

        composer.style.removeProperty("--sl-top-offset");
        const navOffset = this.getMobileNavbarOverlap(rootRect);
        const fallbackOffset = document.body.classList.contains("is-mobile") ? 132 : 0;
        const finalOffset = Math.max(navOffset, fallbackOffset);
        if (finalOffset > 0) {
            composer.style.setProperty("--sl-kb-offset", `${finalOffset}px`);
            composer.addClass("sl-above-navbar");
        } else {
            composer.style.removeProperty("--sl-kb-offset");
            composer.removeClass("sl-above-navbar");
        }
    }

    commitChange() {
        this.requestSave();
        this.render();
    }

    showUndoBanner(message, undoCallback) {
        if (this.undoTimer) clearTimeout(this.undoTimer);
        this.undoState = { message, undoCallback };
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

        const toast = this.contentEl.createDiv({ cls: "sl-undo-toast" });
        const headerEl = this.contentEl.querySelector(".sl-header");
        if (headerEl) {
            toast.style.top = `${headerEl.offsetTop + headerEl.offsetHeight + 4}px`;
        }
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

    getOrderedItems() {
        const pinned = this.listData.items.filter(it => it.pinned);
        const unpinned = this.listData.items.filter(it => !it.pinned);
        if (this.sortMode === "inverted") {
            return [...pinned, ...unpinned.reverse()];
        }
        return [...pinned, ...unpinned];
    }

    applyDomOrderToData(listEl) {
        const wrappers = Array.from(listEl.querySelectorAll(":scope > .sl-swipe-wrapper"));
        const idMap = new Map(this.listData.items.map(it => [it.id, it]));
        const domOrdered = [];
        for (const w of wrappers) {
            const id = w.dataset.itemId;
            if (id && idMap.has(id)) {
                domOrdered.push(idMap.get(id));
            }
        }
        if (domOrdered.length !== this.listData.items.length) return;

        const pinned = domOrdered.filter(it => it.pinned);
        const unpinned = domOrdered.filter(it => !it.pinned);

        if (this.sortMode === "inverted") {
            unpinned.reverse();
        }
        this.listData.items = [...pinned, ...unpinned];
        this.commitChange();
    }

    collapseUnheld(exceptId = null) {
        for (const id of Array.from(this.expandedItemIds)) {
            if (id !== exceptId && !this.heldItemIds.has(id)) {
                this.expandedItemIds.delete(id);
            }
        }
    }

    expandItem(itemId) {
        this.collapseUnheld(itemId);
        this.expandedItemIds.add(itemId);
    }

    async deleteItem(item) {
        const idx = this.listData.items.findIndex(it => it.id === item.id);
        if (idx === -1) return;
        const removed = this.listData.items.splice(idx, 1)[0];
        this.expandedItemIds.delete(removed.id);
        this.heldItemIds.delete(removed.id);
        if (this.editingItemId === removed.id) this.editingItemId = null;
        this.commitChange();

        this.showUndoBanner(`Deleted "${removed.title}"`, async () => {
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
        if (this.editingItemId === removed.id) this.editingItemId = null;

        try {
            await this.app.vault.process(targetFile, (content) => {
                return insertItemBlockIntoMarkdown(content, itemBlock);
            });
            this.commitChange();

            this.showUndoBanner(`Moved to "${targetFile.basename}"`, async () => {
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

    render() {
        const container = this.contentEl;
        const prevScrollTop = container.querySelector(".sl-scroll-area")?.scrollTop || 0;
        container.empty();
        container.addClass("sl-view-root");
        if (this._fabCooldown) container.addClass("sl-fab-cooldown");

        // 1. Compact Header Bar (no redundant main title)
        const header = container.createDiv({ cls: "sl-header" });
        const headerLeft = header.createDiv({ cls: "sl-header-left" });

        const totalCount = this.listData.items.length;
        const starredCount = this.listData.items.filter(it => it.pinned).length;
        const subText = starredCount > 0
            ? `${totalCount} items  •  ${starredCount} starred`
            : `${totalCount} ${totalCount === 1 ? "item" : "items"}`;
        headerLeft.createDiv({
            cls: "sl-list-subtitle",
            text: subText
        });

        const headerRight = header.createDiv({ cls: "sl-header-right" });

        // Sort toggle: Manual <-> Inverted
        const isInverted = this.sortMode === "inverted";
        const sortBtn = headerRight.createEl("button", {
            cls: "sl-sort-btn" + (isInverted ? " sl-sort-active" : ""),
            attr: {
                "aria-label": isInverted ? "Sort: Inverted" : "Sort: Manual",
                title: isInverted ? "Sort: Inverted" : "Sort: Manual"
            }
        });
        const sortIcon = sortBtn.createSpan({ cls: "sl-sort-icon" });
        setIcon(sortIcon, "arrow-up-down");
        sortBtn.createSpan({ cls: "sl-sort-label", text: isInverted ? "Inverted" : "Manual" });
        sortBtn.addEventListener("click", () => {
            this.sortMode = isInverted ? "manual" : "inverted";
            this.render();
        });

        // 2. Scrollable Item List Area
        const scrollArea = container.createDiv({ cls: "sl-scroll-area" });
        const orderedItems = this.getOrderedItems();

        if (orderedItems.length === 0) {
            const empty = scrollArea.createDiv({ cls: "sl-empty-state" });
            const emptyIcon = empty.createDiv({ cls: "sl-empty-icon" });
            setIcon(emptyIcon, "list");
            empty.createDiv({ cls: "sl-empty-title", text: "Empty list" });
            const actionLabels = { delete: "delete", move: "move" };
            const swipeParts = [];
            if (actionLabels[this.plugin.settings.swipeLeftAction]) {
                swipeParts.push(`swipe left to ${actionLabels[this.plugin.settings.swipeLeftAction]}`);
            }
            if (actionLabels[this.plugin.settings.swipeRightAction]) {
                swipeParts.push(`swipe right to ${actionLabels[this.plugin.settings.swipeRightAction]}`);
            }
            const swipeHint = swipeParts.length > 0 ? ", " + swipeParts.join(", ") : "";
            empty.createDiv({
                cls: "sl-empty-desc",
                text: `Tap + to add an item. Hold to reorder${swipeHint}.`
            });
        } else {
            const listEl = scrollArea.createDiv({ cls: "sl-item-list" });
            for (const item of orderedItems) {
                this.renderItemCard(listEl, scrollArea, item);
            }
        }

        // 3. Single Floating Draggable Add-Item Bar (no duplicate FAB)
        const addBar = container.createDiv({
            cls: "sl-add-bar sl-expanded sl-dock-" + this.addDockPosition
        });
        const addRow = addBar.createDiv({ cls: "sl-add-input-row" });

        const addInput = addRow.createEl("input", {
            type: "text",
            cls: "sl-add-input",
            placeholder: "Add an item"
        });

        const addStarBtn = addRow.createEl("button", {
            cls: "sl-add-meta-btn sl-circle-btn-wrap" + (this.newItemPinned ? " sl-active" : ""),
            attr: { "aria-label": "Pin to top", title: "Pin to top" }
        });
        setCircleIcon(addStarBtn, this.newItemPinned);
        addStarBtn.addEventListener("click", (e) => {
            e.preventDefault();
            this.newItemPinned = !this.newItemPinned;
            addStarBtn.toggleClass("sl-active", this.newItemPinned);
            setCircleIcon(addStarBtn, this.newItemPinned);
            addInput.focus();
        });

        const addSubmitBtn = addRow.createEl("button", {
            cls: "sl-add-submit-btn",
            attr: { "aria-label": "Add item" }
        });
        setIcon(addSubmitBtn, "plus");

        const submitNewItem = () => {
            const val = addInput.value.trim();
            if (!val) {
                addInput.blur();
                return;
            }
            this.listData.items.unshift({
                id: generateId(),
                prefix: this.listData.defaultPrefix,
                title: val,
                pinned: this.newItemPinned,
                note: ""
            });
            this.newItemPinned = false;
            this.commitChange();
            const nextInput = this.contentEl.querySelector(".sl-add-input");
            if (nextInput) {
                nextInput.focus();
                this.updateKeyboardOffset();
            }
        };

        addSubmitBtn.addEventListener("mousedown", (e) => {
            e.preventDefault();
        });

        addSubmitBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            submitNewItem();
        });

        addInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                submitNewItem();
            } else if (e.key === "Escape") {
                e.preventDefault();
                addInput.blur();
            }
        });

        addInput.addEventListener("focus", () => {
            this.isAddExpanded = true;
            this.updateKeyboardOffset();
            setTimeout(() => this.updateKeyboardOffset(), 120);
            setTimeout(() => this.updateKeyboardOffset(), 320);
        });

        addInput.addEventListener("blur", () => {
            this.isAddExpanded = false;
            setTimeout(() => this.updateKeyboardOffset(), 120);
            setTimeout(() => this.updateKeyboardOffset(), 320);
        });

        // Touch anywhere on the bar: tap to focus/activate, vertical drag to snap top/bottom
        let barTracking = false;
        let barDragging = false;
        let barStartY = 0;
        let barDeltaY = 0;
        const BAR_DRAG_THRESHOLD = 8;

        const onBarPointerStart = (clientY, target) => {
            if (target && target.closest("button")) return false;
            // Don't start bar-dragging while the keyboard is actively open
            if (this.contentEl.classList.contains("sl-kb-open")) return false;
            barTracking = true;
            barDragging = false;
            barStartY = clientY;
            barDeltaY = 0;
            return true;
        };

        const onBarPointerMove = (clientY, e) => {
            if (!barTracking) return;
            const dy = clientY - barStartY;
            if (!barDragging && Math.abs(dy) >= BAR_DRAG_THRESHOLD) {
                barDragging = true;
                addBar.addClass("sl-dragging-bar");
                addBar.style.transition = "none";
                if (document.activeElement === addInput) addInput.blur();
            }
            if (barDragging) {
                barDeltaY = dy;
                addBar.style.transform = `translateY(${barDeltaY}px)`;
                if (e.cancelable) e.preventDefault();
                e.stopPropagation();
            }
        };

        const onBarPointerEnd = (fromTouch) => {
            if (!barTracking) return;
            barTracking = false;
            if (barDragging) {
                barDragging = false;
                addBar.removeClass("sl-dragging-bar");
                addBar.style.transition = "";
                addBar.style.transform = "";

                if (barDeltaY < -28) {
                    this.addDockPosition = "top";
                } else if (barDeltaY > 28) {
                    this.addDockPosition = "bottom";
                }
                this.updateKeyboardOffset();
            } else if (fromTouch) {
                addInput.focus();
            }
        };

        addRow.addEventListener("touchstart", (e) => {
            e.stopPropagation();
            if (e.touches.length !== 1) return;
            if (!onBarPointerStart(e.touches[0].clientY, e.target)) return;
            const onMove = (ev) => {
                if (ev.touches.length === 1) onBarPointerMove(ev.touches[0].clientY, ev);
            };
            const onEnd = (ev) => {
                window.removeEventListener("touchmove", onMove, true);
                window.removeEventListener("touchend", onEnd, true);
                window.removeEventListener("touchcancel", onEnd, true);
                if (ev && ev.cancelable) ev.preventDefault();
                if (ev) ev.stopPropagation();
                onBarPointerEnd(true);
            };
            window.addEventListener("touchmove", onMove, { passive: false, capture: true });
            window.addEventListener("touchend", onEnd, { passive: false, capture: true });
            window.addEventListener("touchcancel", onEnd, { passive: true, capture: true });
        }, { passive: true });

        addRow.addEventListener("click", (e) => {
            e.stopPropagation();
        });

        addRow.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            if (!onBarPointerStart(e.clientY, e.target)) return;
            const onMove = (ev) => onBarPointerMove(ev.clientY, ev);
            const onEnd = () => {
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onEnd);
                onBarPointerEnd(false);
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onEnd);
        });

        // Sleek floating overlay scroll indicator (zero gutter width, fades out when idle)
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
                }, 900);
            }
        };

        scrollArea.addEventListener("scroll", () => {
            if (this._activeSwipeReset) {
                this._activeSwipeReset();
            }
            updateScrollIndicator(true);
        }, { passive: true });
        scrollArea.scrollTop = prevScrollTop;
        requestAnimationFrame(() => updateScrollIndicator(false));
        this.renderUndoToast();
        if (this.isAddExpanded) {
            this.updateKeyboardOffset();
        }
    }

    renderItemCard(listEl, scrollArea, item) {
        const isExpanded = this.expandedItemIds.has(item.id);
        const isHeld = this.heldItemIds.has(item.id);
        const isSelected = this.selectedItemId === item.id;
        const isEditing = this.editingItemId === item.id;
        const hasNote = Boolean(item.note && item.note.trim());

        const wrapper = listEl.createDiv({ cls: "sl-swipe-wrapper" });
        wrapper.dataset.itemId = item.id;
        wrapper.dataset.pinned = item.pinned ? "1" : "0";

        const swipeRightAction = this.plugin.settings.swipeRightAction || "none";
        const swipeLeftAction = this.plugin.settings.swipeLeftAction || "none";

        const buildBackdrop = (action, alignSide) => {
            const colorCls = action === "delete" ? "sl-swipe-bg-delete" : (action === "move" ? "sl-swipe-bg-move" : "sl-swipe-bg-none");
            const alignCls = alignSide === "left" ? "sl-swipe-bg-left" : "sl-swipe-bg-right";
            const bg = wrapper.createDiv({ cls: `sl-swipe-bg ${colorCls} ${alignCls}` });
            if (action === "none") return bg;
            const label = action === "delete" ? "Delete" : "Move to list";
            const iconName = action === "delete" ? "trash-2" : "folder-input";
            if (alignSide === "left") {
                const iconEl = bg.createSpan({ cls: "sl-swipe-bg-icon" });
                setIcon(iconEl, iconName);
                bg.createSpan({ cls: "sl-swipe-bg-text", text: label });
            } else {
                bg.createSpan({ cls: "sl-swipe-bg-text", text: label });
                const iconEl = bg.createSpan({ cls: "sl-swipe-bg-icon" });
                setIcon(iconEl, iconName);
            }
            return bg;
        };

        // Left-reveal backdrop (revealed when swiping RIGHT)
        const bgRightSwipe = buildBackdrop(swipeRightAction, "left");
        // Right-reveal backdrop (revealed when swiping LEFT)
        const bgLeftSwipe = buildBackdrop(swipeLeftAction, "right");

        const card = wrapper.createDiv({
            cls: "sl-item-card"
                + (item.pinned ? " sl-is-pinned" : "")
                + (isSelected ? " sl-selected" : "")
                + (isExpanded ? " sl-expanded" : "")
                + (isHeld && isExpanded ? " sl-held" : "")
                + (isEditing ? " sl-editing" : "")
        });

        const mainRow = card.createDiv({ cls: "sl-item-main-row" });

        // Left side: Hollow circle (unpinned) -> Filled circle (pinned to top)
        const starBtn = mainRow.createEl("button", {
            cls: "sl-circle-toggle-btn" + (item.pinned ? " sl-starred" : " sl-unstarred"),
            attr: {
                "aria-label": item.pinned ? "Unpin item" : "Pin to top",
                title: item.pinned ? "Pinned (tap to unpin)" : "Tap to pin to top"
            }
        });
        setCircleIcon(starBtn, item.pinned);
        starBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            item.pinned = !item.pinned;
            if (item.pinned) {
                const idx = this.listData.items.findIndex(it => it.id === item.id);
                if (idx > 0) {
                    const [moved] = this.listData.items.splice(idx, 1);
                    this.listData.items.unshift(moved);
                }
            }
            if (navigator.vibrate) navigator.vibrate(10);
            this.commitChange();
        });

        // Center body: Tap to select (makes main text editable with outline box; expands notes if present)
        const bodyEl = mainRow.createDiv({ cls: "sl-item-body" });

        if (isSelected) {
            const editInput = bodyEl.createEl("textarea", {
                cls: "sl-inline-edit-input",
                attr: { rows: "1", "aria-label": "Edit entry" }
            });
            editInput.value = item.title;

            const autoResize = () => {
                editInput.style.height = "auto";
                editInput.style.height = editInput.scrollHeight + "px";
            };
            requestAnimationFrame(autoResize);

            editInput.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
            editInput.addEventListener("mousedown", (e) => e.stopPropagation());
            editInput.addEventListener("click", (e) => e.stopPropagation());

            editInput.addEventListener("focus", () => {
                this.editingItemId = item.id;
                this.contentEl.addClass("sl-input-focused");
                card.addClass("sl-editing");
                // Expand notes drawer when main text is being edited (without losing focus/keyboard)
                if (!this.expandedItemIds.has(item.id)) {
                    this.expandItem(item.id);
                    card.addClass("sl-expanded");
                    setIcon(editBtn, "chevron-up");
                    editBtn.setAttribute("aria-label", "Collapse notes");
                    editBtn.setAttribute("title", "Collapse notes");
                    if (!card.querySelector(".sl-details-drawer")) {
                        this.renderCollapsibleDetails(card, item);
                    }
                    // Collapse any other unheld cards in the DOM
                    listEl.querySelectorAll(":scope > .sl-swipe-wrapper").forEach((w) => {
                        const wid = w.dataset.itemId;
                        if (wid && wid !== item.id && !this.heldItemIds.has(wid)) {
                            const otherCard = w.querySelector(".sl-item-card");
                            if (otherCard) {
                                otherCard.removeClass("sl-expanded");
                                const otherDrawer = otherCard.querySelector(".sl-details-drawer");
                                if (otherDrawer) otherDrawer.remove();
                                const otherBtn = otherCard.querySelector(".sl-edit-pill-btn");
                                if (otherBtn) {
                                    setIcon(otherBtn, "chevron-down");
                                    otherBtn.setAttribute("aria-label", "Expand notes");
                                    otherBtn.setAttribute("title", "Expand notes");
                                }
                            }
                        }
                    });
                }
                setTimeout(() => this.updateKeyboardOffset(), 120);
            });

            editInput.addEventListener("input", () => {
                autoResize();
                const nextVal = editInput.value.replace(/\r?\n/g, " ").trim();
                if (nextVal) {
                    item.title = nextVal;
                    this.requestSave();
                }
            });

            editInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    editInput.blur();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    editInput.value = item.title;
                    autoResize();
                    editInput.blur();
                }
            });

            editInput.addEventListener("blur", () => {
                this.editingItemId = null;
                card.removeClass("sl-editing");
                this.contentEl.removeClass("sl-input-focused");
                this.triggerFabDelay(500);
                const nextVal = editInput.value.replace(/\r?\n/g, " ").trim();
                if (nextVal && nextVal !== item.title) {
                    item.title = nextVal;
                    this.requestSave();
                }
            });
        } else {
            bodyEl.createDiv({ cls: "sl-item-title", text: item.title });

            if (hasNote && !isExpanded) {
                const metaRow = bodyEl.createDiv({ cls: "sl-item-meta" });
                const noteBadge = metaRow.createSpan({ cls: "sl-meta-badge" });
                const firstLine = item.note.trim().split("\n")[0];
                noteBadge.createSpan({
                    cls: "sl-note-preview",
                    text: firstLine.length > 60 ? firstLine.slice(0, 60) + "…" : firstLine
                });
            }

            // Tap entry body -> select, collapse unheld entries, auto-expand if sub-notes exist
            bodyEl.addEventListener("click", (e) => {
                e.stopPropagation();
                if (wrapper.dataset.justDragged === "1") return;
                this.selectedItemId = item.id;
                this.collapseUnheld(item.id);
                if (hasNote) {
                    this.expandedItemIds.add(item.id);
                }
                this.render();
            });
        }

        // Right side: Down/Up caret button acts as Expand/Collapse toggle (no active highlight)
        const rightControls = mainRow.createDiv({ cls: "sl-item-right" });
        const editBtn = rightControls.createEl("button", {
            cls: "sl-edit-pill-btn",
            attr: {
                "aria-label": isExpanded ? "Collapse notes" : "Expand notes",
                title: isExpanded ? "Collapse notes" : "Expand notes"
            }
        });
        setIcon(editBtn, isExpanded ? "chevron-up" : "chevron-down");
        editBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.expandedItemIds.has(item.id)) {
                this.expandedItemIds.delete(item.id);
                this.heldItemIds.delete(item.id);
                if (this.selectedItemId === item.id) {
                    this.selectedItemId = null;
                }
            } else {
                this.selectedItemId = item.id;
                this.expandItem(item.id);
            }
            this.render();
        });

        if (isExpanded) {
            this.renderCollapsibleDetails(card, item);
        }

        this.attachGestureHandlers(listEl, scrollArea, wrapper, card, bgRightSwipe, bgLeftSwipe, item);
    }

    renderCollapsibleDetails(cardEl, item) {
        const details = cardEl.createDiv({ cls: "sl-details-drawer" });
        details.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
        details.addEventListener("mousedown", (e) => e.stopPropagation());

        const noteSection = details.createDiv({ cls: "sl-detail-section sl-note-wrap" });
        const noteArea = noteSection.createEl("textarea", {
            cls: "sl-note-textarea",
            attr: { rows: "1" },
            placeholder: "Add notes (saved indented below this entry)..."
        });
        noteArea.value = item.note || "";

        // Floating lock button in bottom-right corner of notes field (visible only when there is text)
        const isHeld = this.heldItemIds.has(item.id);
        const lockBtn = noteSection.createEl("button", {
            cls: "sl-note-lock-btn"
                + (isHeld ? " sl-locked" : "")
                + (noteArea.value.trim().length > 0 ? " sl-visible" : ""),
            attr: {
                "aria-label": isHeld ? "Unlock notes" : "Lock notes open",
                title: isHeld ? "Locked open (tap to unlock)" : "Lock open"
            }
        });
        setLockIcon(lockBtn, isHeld);

        const updateLockVisibility = () => {
            const hasText = noteArea.value.trim().length > 0;
            lockBtn.toggleClass("sl-visible", hasText);
            if (!hasText && this.heldItemIds.has(item.id)) {
                this.heldItemIds.delete(item.id);
                cardEl.removeClass("sl-held");
                lockBtn.removeClass("sl-locked");
                setLockIcon(lockBtn, false);
            }
        };

        lockBtn.addEventListener("mousedown", (e) => {
            // Prevent blur on textarea if user taps lock while typing
            e.preventDefault();
            e.stopPropagation();
        });
        lockBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.heldItemIds.has(item.id)) {
                this.heldItemIds.delete(item.id);
            } else {
                this.heldItemIds.add(item.id);
                this.expandedItemIds.add(item.id);
            }
            const nowHeld = this.heldItemIds.has(item.id);
            cardEl.toggleClass("sl-held", nowHeld);
            lockBtn.toggleClass("sl-locked", nowHeld);
            setLockIcon(lockBtn, nowHeld);
            lockBtn.setAttribute("aria-label", nowHeld ? "Unlock notes" : "Lock notes open");
            lockBtn.setAttribute("title", nowHeld ? "Locked open (tap to unlock)" : "Lock open");
            if (navigator.vibrate) navigator.vibrate(10);
        });

        // Auto-size notes box: 44px min until clicked/focused, 138px min when clicked/focused
        let isNoteFocused = false;
        const autoSizeNote = () => {
            const minH = isNoteFocused ? 138 : 44;
            noteArea.style.height = "auto";
            const finalH = Math.max(minH, noteArea.scrollHeight);
            noteArea.style.height = finalH + "px";
            noteSection.toggleClass("sl-note-tall", finalH > 54);
        };
        requestAnimationFrame(() => {
            if (this.focusNoteItemId === item.id) {
                this.focusNoteItemId = null;
                noteArea.focus();
                const len = noteArea.value.length;
                noteArea.setSelectionRange(len, len);
            }
            autoSizeNote();
        });

        noteArea.addEventListener("focus", () => {
            isNoteFocused = true;
            autoSizeNote();
            this.contentEl.addClass("sl-input-focused");
            setTimeout(() => this.updateKeyboardOffset(), 120);
        });
        noteArea.addEventListener("input", () => {
            item.note = noteArea.value;
            autoSizeNote();
            updateLockVisibility();
            this.requestSave();
        });
        noteArea.addEventListener("blur", () => {
            isNoteFocused = false;
            autoSizeNote();
            this.contentEl.removeClass("sl-input-focused");
            this.triggerFabDelay(500);
            this.commitChange();
        });
    }

    attachGestureHandlers(listEl, scrollArea, wrapper, card, bgRightSwipe, bgLeftSwipe, item) {
        let startX = 0;
        let startY = 0;
        let currentDx = 0;
        let isSwiping = false;
        let isScrolling = false;
        let isDragging = false;
        let thresholdHit = false;
        let holdTimer = null;
        let autoScrollRaf = null;
        let lastPointerY = 0;
        let lastReorderY = 0;

        const SWIPE_THRESHOLD = 85;
        const HOLD_MS = 170; // Snappy hold-to-reorder activation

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
            const myPinned = wrapper.dataset.pinned;
            const dy = clientY - lastReorderY;
            const movingDown = dy > 0 || scrollDir > 0;
            const movingUp = dy < 0 || scrollDir < 0;

            if (movingDown) {
                let nextSib = wrapper.nextElementSibling;
                while (nextSib && nextSib.classList.contains("sl-swipe-wrapper") && nextSib.dataset.pinned === myPinned) {
                    const rect = nextSib.getBoundingClientRect();
                    const triggerY = rect.top + Math.min(20, rect.height * 0.25);
                    if (clientY >= triggerY) {
                        listEl.insertBefore(wrapper, nextSib.nextSibling);
                        if (navigator.vibrate) navigator.vibrate(6);
                        nextSib = wrapper.nextElementSibling;
                    } else {
                        break;
                    }
                }
            } else if (movingUp) {
                let prevSib = wrapper.previousElementSibling;
                while (prevSib && prevSib.classList.contains("sl-swipe-wrapper") && prevSib.dataset.pinned === myPinned) {
                    const rect = prevSib.getBoundingClientRect();
                    const triggerY = rect.bottom - Math.min(20, rect.height * 0.25);
                    if (clientY <= triggerY) {
                        listEl.insertBefore(wrapper, prevSib);
                        if (navigator.vibrate) navigator.vibrate(6);
                        prevSib = wrapper.previousElementSibling;
                    } else {
                        break;
                    }
                }
            }

            lastReorderY = clientY;
        };

        const runAutoScroll = () => {
            if (!isDragging) return;
            const areaRect = scrollArea.getBoundingClientRect();
            const edgeZone = 75;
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
            isSwiping = false;
            isScrolling = false;
            lastReorderY = lastPointerY;
            clearHold();
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            wrapper.addClass("sl-dragging");
            listEl.addClass("sl-reordering");
            if (navigator.vibrate) navigator.vibrate(20);
            autoScrollRaf = requestAnimationFrame(runAutoScroll);
        };

        const endDrag = () => {
            stopAutoScroll();
            isDragging = false;
            wrapper.removeClass("sl-dragging");
            listEl.removeClass("sl-reordering");
            wrapper.dataset.justDragged = "1";
            setTimeout(() => { delete wrapper.dataset.justDragged; }, 140);
            this.applyDomOrderToData(listEl);
        };

        const onStart = (clientX, clientY, e, isTouch) => {
            if (e.target && (
                e.target.closest(".sl-details-drawer") ||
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
            thresholdHit = false;
            card.style.transition = "none";

            if (isTouch) {
                e.stopPropagation();
            } else {
                // Prevent native browser text selection while mouse-dragging or swiping on desktop
                if (e.cancelable) e.preventDefault();
            }

            clearHold();
            holdTimer = setTimeout(() => {
                holdTimer = null;
                if (!isSwiping && !isScrolling) {
                    beginDrag();
                }
            }, HOLD_MS);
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

            // Forgiving 12px jitter tolerance during hold so drag activates effortlessly
            if (holdTimer && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
                clearHold();
            }

            if (isScrolling) return;

            if (!isSwiping) {
                if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
                    if (!isTouch) {
                        // On desktop mouse, vertical drag immediately reorders instead of scrolling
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
            card.style.transition = "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)";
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

            card.style.transition = "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)";

            const leftAction = this.plugin.settings.swipeLeftAction || "none";
            const rightAction = this.plugin.settings.swipeRightAction || "none";

            const triggerAction = (action, direction) => {
                if (action === "delete") {
                    card.style.transform = direction === "left" ? "translateX(-110%)" : "translateX(110%)";
                    setTimeout(() => {
                        this.deleteItem(item);
                    }, 180);
                } else if (action === "move") {
                    card.style.transform = "translateX(0px)";
                    bgRightSwipe.style.opacity = "0";
                    bgLeftSwipe.style.opacity = "0";
                    setTimeout(() => {
                        this.openMoveModal(item);
                    }, 120);
                } else {
                    card.style.transform = "translateX(0px)";
                    bgRightSwipe.style.opacity = "0";
                    bgLeftSwipe.style.opacity = "0";
                }
            };

            if (currentDx <= -SWIPE_THRESHOLD && leftAction !== "none") {
                triggerAction(leftAction, "left");
            } else if (currentDx >= SWIPE_THRESHOLD && rightAction !== "none") {
                triggerAction(rightAction, "right");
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
// Plugin Settings Tab (accessible from Community Plugins options & Settings)
// ---------------------------------------------------------------------------

class SwipeListSettingTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();

        const swipeOptions = {
            delete: "Delete item",
            move: "Move to list",
            none: "None (disabled)"
        };

        new Setting(containerEl)
            .setName("Swipe left")
            .setDesc("Action performed when swiping a card to the left.")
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
            .setDesc("Action performed when swiping a card to the right.")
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
    }
}

// ---------------------------------------------------------------------------
// Main Plugin Class
// ---------------------------------------------------------------------------

class SwipeListPlugin extends Plugin {
    async onload() {
        await this.loadSettings();
        this.addSettingTab(new SwipeListSettingTab(this.app, this));

        this.inFlightSwitches = new WeakMap(); // leaf -> file.path currently switching
        this.manualOffLeaves = new WeakMap();  // leaf -> { path, until } when user toggled OFF
        this.retryTimers = new WeakMap();      // leaf -> number[] of pending timeout IDs

        this.registerView(
            VIEW_TYPE_SWIPE_LIST,
            (leaf) => new SwipeListView(leaf, this)
        );

        this.addCommand({
            id: "toggle-swipe-list",
            name: "Toggle Swipe List Mode",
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
                        .setTitle(isSwipable ? "Switch to Markdown View" : "Switch to Swipe List")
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
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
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
        const legacyVal = cache.frontmatter[LEGACY_FRONTMATTER_KEY];
        return val === true || val === "true" || legacyVal === true || legacyVal === "true";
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
                fm[FRONTMATTER_KEY] = enable;
                if (LEGACY_FRONTMATTER_KEY in fm) {
                    delete fm[LEGACY_FRONTMATTER_KEY];
                }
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

            // Respect explicit manual toggle-off for this exact file
            const manualOff = this.manualOffLeaves.get(leaf);
            if (manualOff && manualOff.path === file.path && Date.now() < manualOff.until) {
                return;
            }

            // Skip only if we are already switching this leaf to this exact file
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

module.exports = SwipeListPlugin;
