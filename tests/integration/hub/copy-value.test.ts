/**
 * Copy value in the … of the hub's fields, in the running E2E vault: what
 * each puts on the clipboard, and that it writes nothing and keeps what is
 * typed. The due a section gives is copied from its date field as its date
 * alone and from its time field as its time alone; the tags as the chips
 * show them (`#a #b`, the inherited and the name's among them); the note
 * where the row stands as its name and as its path in the vault, from the
 * place shown; the note field of a move as its text, typed or not. The clipboard is stood in
 * for while an item runs, so the user's is left alone; the notice it says
 * is read from the document.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/copy-value.test.ts
 */
import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, deleteTestFolder, readTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { MENUS } from '../helpers/menus';

const TEST_FOLDER = 'test-int-copy-value';
const TEST_FILE = `${TEST_FOLDER}/写す.md`;

const NOTE = [
    '# 予定',
    '- tv-due:: 2026-12-05T18:00',
    '- tags:: #共通',
    '- [ ] 写す行 #名前のタグ @2026-11-26',
    '    - tags:: #自分',
    '',
].join('\n');

const COPY = tr('modal.hub.copyValue');
const DATE_OF = (group: string) => `${group} — ${tr('modal.date')}`;
const TIME_OF = (group: string) => `${group} — ${tr('modal.time')}`;

const PRELUDE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plugin = app.plugins.plugins['obsidian-task-viewer'];
${UNTIL}
${DIALOG_ROWS}
${MENUS}
const hub = () => document.querySelector('.tv-overlay:not(.is-closing) .task-hub');
const nameInput = () => hub().querySelector('.tv-form__name-section input');
const byLabel = label => hub().querySelector('input[aria-label="' + label + '"]');
/** The … over the end of the field \`input\`, its tab chosen. */
const menuOf = input => chooseTabOf(input.closest('.tv-form__has-menu').querySelector('button.tv-form__menu-button'));
const shown = el => !!el && getComputedStyle(el).display !== 'none';
/** The titles of the menu \`button\` opens, the menu closed again. */
const titlesOf = button => { button.click(); const titles = menuTitles(); closeMenus(); return titles; };
/**
 * Run \`steps\`, each a button and the title of the item of its menu to pick,
 * with the clipboard stood in for: what was written to it, in order, and the
 * notices that came.
 */
const copying = async (steps) => {
    const clip = navigator.clipboard;
    const original = clip.writeText;
    const written = [];
    const before = new Set(document.querySelectorAll('.notice'));
    clip.writeText = async (text) => { written.push(text); };
    try {
        for (const [button, title] of steps) {
            button().click();
            await sleep(50);
            menuItem(i => i.titleEl?.textContent === title);
            await sleep(50);
        }
        await sleep(100);
    } finally {
        clip.writeText = original;
        closeMenus();
    }
    const notices = [...document.querySelectorAll('.notice')].filter(n => !before.has(n)).map(n => n.textContent);
    return { written, notices };
};
`;

/** Run `body` (statements, ending in a `return`) in Obsidian after the prelude. */
function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

function openHub(name: string): void {
    run(`
        const task = plugin.getIndex().getTasks().find(t => t.file === ${JSON.stringify(TEST_FILE)} && t.content.startsWith(${JSON.stringify(name)}));
        if (!task) throw new Error('no row ' + ${JSON.stringify(name)});
        plugin.openTaskHub(task.id);
        await until(() => hub() && nameInput());
        await until(() => hub().querySelector('.task-hub__shown-value')?.textContent !== '');
        return 'ok';
    `);
}

interface Copied {
    written: string[];
    notices: string[];
}

beforeEach(async () => { await writeIndexedTestFile(TEST_FILE, NOTE); });
afterEach(() => {
    run(`
        closeMenus();
        document.querySelectorAll('.tv-overlay:not(.is-closing) .tv-overlay__close').forEach(b => b.click());
        await sleep(100);
        formRow(hub())?.querySelector('.tv-form__discard')?.click();
        await until(() => !hub());
        return 'ok';
    `);
});

afterAll(async () => {
    deleteTestFile(TEST_FILE);
    await waitForFileDeindexed(TEST_FILE);
    deleteTestFolder(TEST_FOLDER);
});

describe('Copy value in the hub\'s …', () => {
    it('copies the due its section gives from its date field as its date alone, and from its time field as its time alone, writing nothing', () => {
        openHub('写す行');
        const out = run<Copied & { titles: string[] }>(`
            const date = byLabel(${JSON.stringify(DATE_OF(tr('modal.due')))});
            const time = byLabel(${JSON.stringify(TIME_OF(tr('modal.due')))});
            const titles = titlesOf(menuOf(date));
            const copied = await copying([[() => menuOf(date), ${JSON.stringify(COPY)}], [() => menuOf(time), ${JSON.stringify(COPY)}]]);
            return JSON.stringify({ titles, ...copied });
        `);
        expect(out.titles).toContain(COPY);
        expect(out.titles.indexOf(COPY)).toBeLessThan(out.titles.indexOf(tr('modal.hub.openInheritedLine')));
        expect(out.written).toEqual(['2026-12-05', '18:00']);
        expect(out.notices).toEqual([tr('notice.valueCopied'), tr('notice.valueCopied')]);
        expect(readTestFile(TEST_FILE)).toBe(NOTE);
    });

    it('copies what is typed in a field and does not read, keeping it in the field', () => {
        openHub('写す行');
        const out = run<Copied & { after: string }>(`
            const date = byLabel(${JSON.stringify(DATE_OF(tr('modal.start')))});
            chooseTabOf(date);
            date.focus();
            date.value = 'あした';
            date.dispatchEvent(new InputEvent('input', { bubbles: true }));
            const copied = await copying([[() => menuOf(date), ${JSON.stringify(COPY)}]]);
            return JSON.stringify({ ...copied, after: date.value });
        `);
        expect(out.written).toEqual(['あした']);
        expect(out.after).toBe('あした');
        expect(readTestFile(TEST_FILE)).toBe(NOTE);
    });

    it('copies the tags the chips show as #a #b, the inherited and the name\'s among them', () => {
        openHub('写す行');
        const out = run<Copied & { chips: string[] }>(`
            const add = hub().querySelector('.task-hub__tag-add-wrap input');
            const chips = [...hub().querySelectorAll('.task-hub__tag-chip')].map(chip => chip.firstElementChild.textContent);
            const copied = await copying([[() => menuOf(add), ${JSON.stringify(COPY)}]]);
            return JSON.stringify({ ...copied, chips });
        `);
        expect([...out.chips].sort()).toEqual(['#共通', '#名前のタグ', '#自分']);
        expect(out.written).toEqual([out.chips.join(' ')]);
    });

    it('copies the note where the row stands as its name with no .md and as its path in the vault from the place shown', () => {
        openHub('写す行');
        const out = run<{ shown: Copied; shownTitles: string[] }>(`
            const noteRow = () => hub().querySelector('.task-hub__shown .tv-form__row');
            const shownMenu = () => noteRow().querySelector('button.tv-form__menu-button');
            const shownTitles = titlesOf(shownMenu());
            const names = [${JSON.stringify(tr('modal.hub.copyNoteName'))}, ${JSON.stringify(tr('modal.hub.copyNotePath'))}];
            const shownCopied = await copying(names.map(title => [shownMenu, title]));
            return JSON.stringify({ shown: shownCopied, shownTitles });
        `);
        expect(out.shownTitles).toEqual([tr('modal.hub.copyNoteName'), tr('modal.hub.copyNotePath')]);
        expect(out.shown.written).toEqual(['写す', TEST_FILE]);
    });

    it('copies the text of a move\'s note field as it is, a note there by it or not, and keeps it', () => {
        openHub('写す行');
        const out = run<{ opened: string; openedTitles: string[]; typedTitles: string[]; copied: Copied; after: string }>(`
            hub().querySelector('.task-hub__move').click();
            await until(() => hub().querySelector('.task-hub__place input.tv-ctrl__text-input'));
            const noteInput = () => hub().querySelector('.task-hub__place input.tv-ctrl__text-input');
            await sleep(300);
            const opened = noteInput().value;
            const openedTitles = titlesOf(menuOf(noteInput()));
            const first = await copying([[() => menuOf(noteInput()), ${JSON.stringify(COPY)}]]);
            noteInput().focus();
            noteInput().value = '無いノート';
            noteInput().dispatchEvent(new InputEvent('input', { bubbles: true }));
            await sleep(300);
            const typedTitles = titlesOf(menuOf(noteInput()));
            const second = await copying([[() => menuOf(noteInput()), ${JSON.stringify(COPY)}]]);
            const copied = { written: [...first.written, ...second.written], notices: [...first.notices, ...second.notices] };
            return JSON.stringify({ opened, openedTitles, typedTitles, copied, after: noteInput().value });
        `);
        const items = [COPY, tr('modal.hub.clearValue')];
        expect(out.opened).not.toBe('');
        expect(out.openedTitles).toEqual(items);
        expect(out.typedTitles).toEqual(items);
        expect(out.copied.written).toEqual([out.opened, '無いノート']);
        expect(out.copied.notices).toEqual([tr('notice.valueCopied'), tr('notice.valueCopied')]);
        expect(out.after).toBe('無いノート');
    });
});
