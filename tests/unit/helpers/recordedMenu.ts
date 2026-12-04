import type { Menu } from 'obsidian';

/**
 * Recording stand-ins for Obsidian's Menu / MenuItem. The shared obsidian mock
 * ships a no-op Menu, and the menu tests need to read back what was appended,
 * so they model just enough here — the "plain object, no jsdom" pattern used
 * in tests/unit/drag/GridMoveGesture.test.ts.
 */
export interface RecordedItem {
    title: string;
    icon?: string;
    checked?: boolean;
    disabled?: boolean;
    /** A heading that cannot be pressed (`setIsLabel`). */
    label?: boolean;
    click?: () => void;
    submenu?: RecordedMenu;
}

/** What `layout` writes for a separator. */
export const SEPARATOR = '---';

export class RecordedMenu {
    readonly items: RecordedItem[] = [];
    separators = 0;
    /** Where each separator falls: the count of items above it. */
    readonly separatorsAt: number[] = [];

    addItem(cb: (item: RecordedMenuItem) => void): this {
        const rec: RecordedItem = { title: '' };
        this.items.push(rec);
        cb(new RecordedMenuItem(rec));
        return this;
    }

    addSeparator(): this {
        this.separators++;
        this.separatorsAt.push(this.items.length);
        return this;
    }

    /** Titles of the items, in order. */
    titles(): string[] {
        return this.items.map(i => i.title);
    }

    /** Titles of the items, in order, with {@link SEPARATOR} where a separator falls. */
    layout(): string[] {
        const out: string[] = [];
        this.items.forEach((item, i) => {
            for (const at of this.separatorsAt) if (at === i) out.push(SEPARATOR);
            out.push(item.title);
        });
        for (const at of this.separatorsAt) if (at === this.items.length) out.push(SEPARATOR);
        return out;
    }

    /** Titles that were rendered with a check mark. */
    checkedTitles(): string[] {
        return this.items.filter(i => i.checked).map(i => i.title);
    }

    /** Titles that were rendered disabled. */
    disabledTitles(): string[] {
        return this.items.filter(i => i.disabled).map(i => i.title);
    }

    /** The item titled `title`. */
    item(title: string): RecordedItem {
        const item = this.items.find(i => i.title === title);
        if (!item) throw new Error(`no item titled "${title}"`);
        return item;
    }

    click(title: string): void {
        const item = this.items.find(i => i.title === title);
        if (!item?.click) throw new Error(`no clickable item titled "${title}"`);
        item.click();
    }

    /** Cast for APIs typed against Obsidian's Menu. */
    asMenu(): Menu {
        return this as unknown as Menu;
    }
}

export class RecordedMenuItem {
    constructor(private rec: RecordedItem) {}
    setTitle(title: string): this { this.rec.title = title; return this; }
    setIcon(icon: string): this { this.rec.icon = icon; return this; }
    setChecked(checked: boolean): this { this.rec.checked = checked; return this; }
    setDisabled(disabled: boolean): this { this.rec.disabled = disabled; return this; }
    setIsLabel(label: boolean): this { this.rec.label = label; return this; }
    onClick(cb: () => void): this { this.rec.click = cb; return this; }
    setSubmenu(): RecordedMenu {
        const sub = new RecordedMenu();
        this.rec.submenu = sub;
        return sub;
    }
}
