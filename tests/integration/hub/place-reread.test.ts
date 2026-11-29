/**
 * The place fields of a hub read again as the note they name changes in
 * the vault, in the running E2E vault, with nothing typed: a note made
 * outside where the fields named a note to make, then written outside (a
 * heading, and a value lines under it inherit), as another plugin writes a
 * template into a note just made.
 *
 * - The hub on a task not written yet, opened on a daily note not there:
 *   the warning under the note field goes, the line above the create says
 *   the heading's head, the color field shows what is inherited, and the
 *   create writes under the heading; with the heading field focused as the
 *   note changes too.
 * - A row's hub moving the row to a note not there: under the note field
 *   the note there is, under the heading the heading's head, the value the
 *   row inherits where it stands and the note does not give filled into
 *   the draft, and [Move] puts the row under the heading with it.
 *
 * The day is far off (2031-02-03) and its daily note is not made before.
 * The notes' bytes are read back from the disk.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open,
 *     its daily notes at the vault's root as YYYY-MM-DD, with no template
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/place-reread.test.ts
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

const DAY = '2031-02-03';
const DAILY = `${DAY}.md`;
/** The note a row is moved from, the row inheriting a color there. */
const FROM = 'test-int-place-reread.md';
/** The note the row is moved to, not there as the move names it. */
const TO_NAME = 'test-int-place-reread-to';
const TO = `${TO_NAME}.md`;

const FROM_NOTE = ['# 予定', '- tv-color:: 5db89a', '- [ ] 動かす行', ''].join('\n');
/** What the vault is written outside once the note is made: a heading, and a color its lines inherit. */
const WRITTEN = ['## Later', '## Tasks', '- tv-color:: abcdef', ''].join('\n');

const INFO = 'tv-form__info';
const WARNING = 'tv-form__warning';

const PRELUDE = `
${UNTIL}
${DIALOG_ROWS}
${MENUS}
${DRAFT_HUB}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const colorInput = () => draft().querySelector('.tv-form__input-with-picker--color input.tv-ctrl__text-input');
/** The note at \`path\` made empty outside, and then written \`text\`, as a plugin writing a template into it does. */
const madeOutside = async (path, text) => {
    const file = await app.vault.create(path, '');
    await sleep(150);
    await app.vault.modify(file, text);
};
const rowHub = () => document.querySelector('.tv-overlay:not(.is-closing) .task-hub');
const rowPlaceInputs = () => [...rowHub().querySelectorAll('.task-hub__place input.tv-ctrl__text-input')];
const saysUnder = input => [...input.closest('.tv-form__row').nextElementSibling.children].map(c => c.className + ': ' + c.textContent);
const act = () => formRow(rowHub()).querySelector('.mod-cta');
const typeOut = (input, text) => { input.focus(); input.value = text; input.dispatchEvent(new InputEvent('input', { bubbles: true })); };
`;

/** Run `body` (statements, ending in a `return`) in Obsidian after the prelude. */
function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

beforeAll(() => {
    // Focus moves need the window to have the focus.
    if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']);
    const there = run<string[]>(`return JSON.stringify(${JSON.stringify([DAILY, TO])}.filter(p => app.vault.getAbstractFileByPath(p)));`);
    if (there.length > 0) throw new Error(`${there.join(', ')} in the E2E vault: the test makes none of them over one there.`);
});

afterEach(async () => {
    run(`await cleanUpHubs(); return 'ok';`);
    for (const file of [DAILY, TO]) {
        deleteTestFile(file);
        await waitForFileDeindexed(file);
    }
});

afterAll(async () => {
    deleteTestFile(FROM);
    await waitForFileDeindexed(FROM);
});

interface DraftSeen {
    before: { under: string[]; line: string[]; color: string };
    after: { under: string[]; line: string[]; color: string };
}

describe('the hub on a task not written yet, its daily note made and written outside', () => {
    const steps = (openList: boolean) => run<DraftSeen>(`
        await fromAllDay(${JSON.stringify(DAY)}, ${JSON.stringify(tr('menu.createTaskForDailyNote'))});
        await until(() => draft() && noteInput() && lineSays().length > 0);
        const look = () => ({ under: says(noteInput()), line: lineSays(), color: colorInput().placeholder });
        const before = look();
        ${openList ? `headingInput().focus(); await sleep(100);` : ''}
        await madeOutside(${JSON.stringify(DAILY)}, ${JSON.stringify(WRITTEN)});
        const toHead = ${JSON.stringify(`${INFO}: ${tr('modal.newTask.toHead', { note: DAILY, heading: 'Tasks' })}`)};
        await until(() => lineSays().join('|') === toHead && colorInput().placeholder !== before.color, 5000, () => lineSays().join('|') + ' ' + colorInput().placeholder);
        const after = look();
        typeIn(nameInput(), '読み直した後');
        create();
        await until(() => !draft(), 5000, () => lineSays().join('|'));
        return JSON.stringify({ before, after });
    `);

    it('reads the note again: the warning gone, where the task goes and what it inherits changed, created under the heading', () => {
        const seen = steps(false);
        // The warning, and after it the button that makes the note now.
        expect(seen.before.under).toEqual([`${WARNING}: ${tr('modal.newTask.noteNew')}${tr('modal.destination.makeNow')}`]);
        expect(seen.before.line).toEqual([`${INFO}: ${tr('modal.newTask.toNew', { note: DAILY, heading: 'Tasks' })}`]);
        expect(seen.after.under).toEqual([]);
        expect(seen.after.color).toContain('abcdef');
        const lines = readTestFile(DAILY).split('\n');
        expect(lines.slice(0, 3)).toEqual(['## Later', '## Tasks', '- tv-color:: abcdef']);
        expect(lines[3]).toContain('読み直した後');
    });

    it('reads it again with the heading field focused', () => {
        const seen = steps(true);
        expect(seen.after.under).toEqual([]);
        expect(seen.after.color).toContain('abcdef');
        expect(readTestFile(DAILY).split('\n')[3]).toContain('読み直した後');
    });
});

describe('a row moved to a note made and written outside', () => {
    it('reads the note again: the note there said, the row\'s color filled into the draft, and moved under the heading', async () => {
        await writeIndexedTestFile(FROM, FROM_NOTE);
        const seen = run<{ before: { note: string[]; heading: string[] }; after: { note: string[]; heading: string[] }; canMove: boolean }>(`
            const row = plugin.getIndex().getTasks().find(t => t.file === ${JSON.stringify(FROM)} && t.content.startsWith('動かす行'));
            plugin.openTaskHub(row.id);
            await until(() => rowHub()?.querySelector('.task-hub__move'));
            rowHub().querySelector('.task-hub__move').click();
            await until(() => rowPlaceInputs().length === 2 && act());
            typeOut(rowPlaceInputs()[1], 'Tasks');
            typeOut(rowPlaceInputs()[0], ${JSON.stringify(TO_NAME)});
            const madeSays = ${JSON.stringify(tr('modal.send.toNew', { heading: 'Tasks' }))};
            await until(() => saysUnder(rowPlaceInputs()[1]).some(s => s.endsWith(madeSays)) && !act().disabled, 5000, () => saysUnder(rowPlaceInputs()[1]).join('|'));
            const look = () => ({ note: saysUnder(rowPlaceInputs()[0]), heading: saysUnder(rowPlaceInputs()[1]) });
            const before = look();
            await madeOutside(${JSON.stringify(TO)}, ${JSON.stringify(WRITTEN)});
            const headSays = ${JSON.stringify(tr(`modal.send.toHead`, { heading: 'Tasks' }))};
            const endSays = ${JSON.stringify(tr(`modal.send.toEnd`, { heading: 'Tasks' }))};
            await until(() => saysUnder(rowPlaceInputs()[1]).some(s => s.endsWith(headSays) || s.endsWith(endSays)) && !act().disabled, 5000, () => saysUnder(rowPlaceInputs()[1]).join('|'));
            const after = look();
            const canMove = !act().disabled;
            act().click();
            await until(() => !rowHub(), 5000);
            return JSON.stringify({ before, after, canMove });
        `);
        expect(seen.before.note.some(s => s.startsWith(WARNING))).toBe(true);
        expect(seen.after.note).toEqual([`${WARNING}: ${tr('modal.destination.noteExisting', { note: TO })}`]);
        expect(seen.canMove).toBe(true);
        const lines = readTestFile(TO).split('\n');
        const at = lines.findIndex(l => l.includes('動かす行'));
        expect(lines.slice(0, 2)).toEqual(['## Later', '## Tasks']);
        expect(at).toBeGreaterThan(1);
        expect(lines.slice(at + 1).some(l => l.trim() === '- tv-color:: 5db89a')).toBe(true);
        expect(readTestFile(FROM)).not.toContain('動かす行');
    });
});
