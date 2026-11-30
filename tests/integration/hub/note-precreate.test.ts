/**
 * A note the place fields of a hub name to make, made before the task by
 * the button after what is said under the note field, in the running E2E
 * vault (whose daily notes have no template, so the note is made empty):
 *
 * - the hub on a task not written yet, opened on a daily note not there:
 *   the button after the warning; pressed, the note made empty, the warning
 *   and the button gone; written outside then (a heading, a color), as
 *   another plugin writes a template into a note just made, the create
 *   writes under the heading;
 * - a note not there by its name alone, in the hub opened on no place:
 *   made empty where the create would make it;
 * - a row's hub moving the row to a note not there: made, written outside,
 *   [Move] puts the row under the heading;
 * - pressed by the mouse with a name typed in the note field: the note the
 *   warning says made, the focus left in the field; focused and pressed
 *   by Space or Enter as the keyboard sends it: once it is gone, the focus
 *   on the note field;
 * - on a phone's sheet (`.is-phone` on the body): the button
 *   in the line under the note field, inside it, and pressed.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open,
 *     its daily notes at the vault's root as YYYY-MM-DD, with no template
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/note-precreate.test.ts
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, readTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { MENUS } from '../helpers/menus';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { DRAFT_HUB } from '../helpers/draft-hub';
import { REAL_INPUT } from '../helpers/real-input';

const DAY = '2031-02-05';
const DAILY = `${DAY}.md`;
const FROM = 'test-int-note-precreate.md';
const TO_NAME = 'test-int-note-precreate-to';
const TO = `${TO_NAME}.md`;
/** A note not there, by its name alone, made in the folder for new notes seen from no note. */
const NEW_NAME = 'test-int-note-precreate-new';

const FROM_NOTE = ['# 予定', '- [ ] 動かす行', ''].join('\n');
const WRITTEN = ['## Later', '## Tasks', '- tv-color:: abcdef', ''].join('\n');

const WARNING = 'tv-form__warning';
const MAKE = tr('modal.destination.makeNow');

const PRELUDE = `
${UNTIL}
${DIALOG_ROWS}
${MENUS}
${DRAFT_HUB}
${REAL_INPUT}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const anyHub = () => document.querySelector('.tv-overlay:not(.is-closing) .task-hub');
const hubInputs = () => [...anyHub().querySelectorAll('.task-hub__place input.tv-ctrl__text-input')];
const saysUnder = input => [...input.closest('.tv-form__row').nextElementSibling.children].map(c => c.className + ': ' + c.firstChild.textContent);
const makeButton = () => anyHub()?.querySelector('.task-hub__place .tv-form__issue-action') ?? null;
const act = () => formRow(anyHub()).querySelector('.mod-cta');
const typeOut = (input, text) => { input.focus(); input.value = text; input.dispatchEvent(new InputEvent('input', { bubbles: true })); };
/** The button pressed by script, and waited for the note to be there and the button gone. */
const madeBy = async (path, pressIt) => {
    await pressIt();
    await until(() => app.vault.getAbstractFileByPath(path) && !makeButton(), 5000, () => (makeButton()?.textContent ?? 'none') + ' ' + !!app.vault.getAbstractFileByPath(path));
};
/** What the focus is on: the note field, the heading field, the button, the body, or another. */
const focusOn = () => {
    const a = document.activeElement;
    if (a === hubInputs()[0]) return 'note';
    if (a === hubInputs()[1]) return 'heading';
    if (a && a === makeButton()) return 'button';
    if (a === nameInput()) return 'name';
    if (a === document.body) return 'body';
    return a ? a.tagName + '.' + a.className : 'none';
};
const openDaily = async () => {
    await fromAllDay(${JSON.stringify(DAY)}, ${JSON.stringify(tr('menu.createTaskForDailyNote'))});
    await until(() => draft() && noteInput() && lineSays().length > 0 && makeButton());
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

let newPath: string | null = null;

beforeAll(() => {
    // Focus moves and the OS's input need the window to have the focus.
    if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']);
    newPath = run<string>(`
        const folder = app.fileManager.getNewFileParent('').path;
        return JSON.stringify((folder === '/' || folder === '' ? '' : folder + '/') + ${JSON.stringify(`${NEW_NAME}.md`)});
    `);
    const there = run<string[]>(`return JSON.stringify(${JSON.stringify([DAILY, TO, newPath])}.filter(p => app.vault.getAbstractFileByPath(p)));`);
    if (there.length > 0) throw new Error(`${there.join(', ')} in the E2E vault: the test makes none of them over one there.`);
});

afterEach(async () => {
    run(`document.body.classList.remove('is-phone'); await cleanUpHubs(); return 'ok';`);
    for (const file of [DAILY, TO, newPath].filter((p): p is string => p !== null)) {
        deleteTestFile(file);
        await waitForFileDeindexed(file);
    }
});

afterAll(async () => {
    deleteTestFile(FROM);
    await waitForFileDeindexed(FROM);
});

describe('the hub on a task not written yet', () => {
    it('a daily note not there: made empty by the button, the warning and the button gone, and created under the heading written into it after', () => {
        const seen = run<{ before: string[]; label: string; after: string[]; disk: string }>(`
            await openDaily();
            const before = saysUnder(noteInput());
            const label = makeButton().textContent;
            await madeBy(${JSON.stringify(DAILY)}, async () => makeButton().click());
            const after = saysUnder(noteInput());
            const bytes = await app.vault.adapter.read(${JSON.stringify(DAILY)});
            const file = app.vault.getAbstractFileByPath(${JSON.stringify(DAILY)});
            await app.vault.modify(file, ${JSON.stringify(WRITTEN)});
            const toHead = ${JSON.stringify(`tv-form__info: ${tr('modal.newTask.toHead', { note: DAILY, heading: 'Tasks' })}`)};
            await until(() => lineSays().join('|') === toHead, 5000, () => lineSays().join('|'));
            typeIn(nameInput(), '先に作ったノートへ');
            create();
            await until(() => !draft(), 5000, () => lineSays().join('|'));
            return JSON.stringify({ before, label, after, disk: bytes });
        `);
        expect(seen.before).toEqual([`${WARNING}: ${tr('modal.newTask.noteNew')}`]);
        expect(seen.label).toBe(MAKE);
        expect(seen.after).toEqual([]);
        expect(seen.disk).toBe('');
        const lines = readTestFile(DAILY).split('\n');
        expect(lines.slice(0, 3)).toEqual(['## Later', '## Tasks', '- tv-color:: abcdef']);
        expect(lines[3]).toContain('先に作ったノートへ');
    });

    it('a note not there by its name alone: made empty where the create would make it', () => {
        const seen = run<{ after: string[] }>(`
            await fromAllDay(${JSON.stringify(DAY)}, ${JSON.stringify(tr('menu.createTaskInNote'))});
            await until(() => draft() && noteInput());
            await retyped(noteInput(), ${JSON.stringify(NEW_NAME)});
            await until(() => makeButton());
            await madeBy(${JSON.stringify(newPath)}, async () => makeButton().click());
            return JSON.stringify({ after: saysUnder(noteInput()) });
        `);
        expect(seen.after).toEqual([]);
        expect(readTestFile(newPath!)).toBe('');
    });

    it('pressed by the mouse with a name typed in the note field: the note said made, the focus left in the field', () => {
        const seen = run<{ focus: string; path: boolean; after: string[] }>(`
            await fromAllDay(${JSON.stringify(DAY)}, ${JSON.stringify(tr('menu.createTaskInNote'))});
            await until(() => draft() && noteInput());
            await retyped(noteInput(), ${JSON.stringify(NEW_NAME)});
            await until(() => makeButton());
            noteInput().focus();
            await madeBy(${JSON.stringify(newPath)}, () => press(makeButton(), { holdMs: 80 }));
            await sleep(100);
            return JSON.stringify({ focus: focusOn(), path: !!app.vault.getAbstractFileByPath(${JSON.stringify(newPath)}), after: saysUnder(noteInput()) });
        `);
        expect(seen).toEqual({ focus: 'note', path: true, after: [] });
    });

    it('focused and pressed by Enter: made once, and once gone, the focus on the note field', () => {
        const seen = run<{ reached: string; focus: string; clicks: number }>(`
            await openDaily();
            makeButton().focus();
            const reached = focusOn();
            let clicks = 0;
            const count = (e) => { if (e.target.classList?.contains('tv-form__issue-action')) clicks++; };
            document.addEventListener('click', count, true);
            await madeBy(${JSON.stringify(DAILY)}, async () => keys('Enter'));
            await sleep(100);
            document.removeEventListener('click', count, true);
            return JSON.stringify({ reached, focus: focusOn(), clicks });
        `);
        expect(seen).toEqual({ reached: 'button', focus: 'note', clicks: 1 });
    });

    it('focused and pressed by Space: once gone, the focus on the note field', () => {
        const seen = run<{ reached: string; focus: string; trail: string[] }>(`
            await openDaily();
            makeButton().focus();
            const reached = focusOn();
            const trail = [];
            const log = (e) => trail.push(e.type + ':' + focusOn() + ':' + (makeButton()?.textContent ?? '-'));
            document.addEventListener('focusin', log, true);
            document.addEventListener('focusout', log, true);
            document.addEventListener('click', log, true);
            await madeBy(${JSON.stringify(DAILY)}, async () => keys('Space'));
            await sleep(100);
            document.removeEventListener('focusin', log, true);
            document.removeEventListener('focusout', log, true);
            document.removeEventListener('click', log, true);
            return JSON.stringify({ reached, focus: focusOn(), trail });
        `);
        expect(seen.reached).toBe('button');
        expect(seen.focus).toBe('note');
        // Drawn anew as creating, the button keeps the focus; gone, the focus goes to the note field, never to another.
        expect(seen.trail.filter(step => step.startsWith('focusin'))).toEqual([`focusin:button:${tr('modal.destination.making')}`, 'focusin:note:-']);
    });

    it('on a phone\'s sheet: the button in the line under the note field, inside it, and pressed', () => {
        const seen = run<{ inside: boolean; height: number; lineWidth: number }>(`
            document.body.classList.add('is-phone');
            await openDaily();
            await sleep(200);
            const line = makeButton().closest('.tv-form__warning');
            const box = line.parentElement.getBoundingClientRect();
            const r = makeButton().getBoundingClientRect();
            const inside = r.left >= box.left - 1 && r.right <= box.right + 1;
            const height = r.height;
            await madeBy(${JSON.stringify(DAILY)}, () => press(makeButton(), { holdMs: 80 }));
            return JSON.stringify({ inside, height, lineWidth: box.width });
        `);
        expect(seen.inside).toBe(true);
        expect(seen.height).toBeGreaterThan(10);
    });
});

describe('a row\'s hub moving the row', () => {
    it('a note not there: made by the button, then written outside, and [Move] puts the row under its heading', async () => {
        await writeIndexedTestFile(FROM, FROM_NOTE);
        const seen = run<{ before: string[]; after: string[] }>(`
            const row = plugin.getIndex().getTasks().find(t => t.file === ${JSON.stringify(FROM)} && t.content.startsWith('動かす行'));
            plugin.openTaskHub(row.id);
            await until(() => anyHub()?.querySelector('.task-hub__move'));
            anyHub().querySelector('.task-hub__move').click();
            await until(() => hubInputs().length === 2 && act());
            typeOut(hubInputs()[1], 'Tasks');
            typeOut(hubInputs()[0], ${JSON.stringify(TO_NAME)});
            await until(() => makeButton() && !act().disabled, 5000);
            const before = saysUnder(hubInputs()[0]);
            await madeBy(${JSON.stringify(TO)}, async () => makeButton().click());
            const existing = ${JSON.stringify(`${WARNING}: ${tr('modal.destination.noteExisting', { note: TO })}`)};
            await until(() => saysUnder(hubInputs()[0]).join('|') === existing, 5000, () => saysUnder(hubInputs()[0]).join('|'));
            const after = saysUnder(hubInputs()[0]);
            const file = app.vault.getAbstractFileByPath(${JSON.stringify(TO)});
            await app.vault.modify(file, ${JSON.stringify(WRITTEN)});
            const headSays = ${JSON.stringify(tr('modal.send.toHead', { heading: 'Tasks' }))};
            const endSays = ${JSON.stringify(tr('modal.send.toEnd', { heading: 'Tasks' }))};
            await until(() => saysUnder(hubInputs()[1]).some(s => s.endsWith(headSays) || s.endsWith(endSays)) && !act().disabled, 5000, () => saysUnder(hubInputs()[1]).join('|'));
            act().click();
            await until(() => !anyHub(), 5000);
            return JSON.stringify({ before, after });
        `);
        expect(seen.before[0]).toBe(`${WARNING}: ${tr('modal.destination.noteNewByName', { note: TO })}`);
        expect(seen.after).toEqual([`${WARNING}: ${tr('modal.destination.noteExisting', { note: TO })}`]);
        const lines = readTestFile(TO).split('\n');
        expect(lines.slice(0, 2)).toEqual(['## Later', '## Tasks']);
        expect(lines.findIndex(l => l.includes('動かす行'))).toBeGreaterThan(1);
        expect(readTestFile(FROM)).not.toContain('動かす行');
    });
});
