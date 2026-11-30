/**
 * A task created from a column of Kanban's board, in the running E2E vault,
 * as a user does it: the "+" of a column's header, between its count and
 * its ⋯, opens the hub on a task not written yet as a list's "+" does, the
 * column read as a list of the board's filter and the column's status. The
 * column's status is the task's where the filter names another; the other
 * column gives no column's status, and the status the filter names where no
 * column has it. A task that would not meet the board's filter is warned of
 * above the create as one Kanban will not show, and is created all the same.
 *
 * The notes' bytes are read back from the disk.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open,
 *     the settings' task heading "Tasks"
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/draft-from-column.test.ts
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

const NOTE_NAME = 'test-int-draft-column';
const NOTE = `${NOTE_NAME}.md`;
const TAG = 'e2e-from-column';

/** A section to put tasks in, and a task of a status no column has, so the other column shows. */
const NOTE_TEXT = ['## Tasks', '', '## Other', `- [?] 問い #${TAG}`, ''].join('\n');

const INFO = 'tv-form__info';
const WARNING = 'tv-form__warning';

/** The board of the test: a column of each of three statuses. */
const BOARD = { field: { kind: 'status' }, columns: [{ value: ' ' }, { value: '/' }, { value: 'x' }], other: {}, showValueName: false };

const PRELUDE = `
${UNTIL}
${DIALOG_ROWS}
${MENUS}
${DRAFT_HUB}
/** A Kanban of the test's board under \`filter\`, its leaf kept to be closed after. */
const withBoard = async filter => {
    const leaf = app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: 'kanban-view', state: { board: ${JSON.stringify(BOARD)}, filterState: filter }, active: true });
    R.leaves.kb = leaf;
    return leaf.view.contentEl;
};
/** The "+" of the column of \`value\` (null: the other column) pressed: the hub's note, the line above the create, and where the "+" stands in its header. */
const openIn = async (filter, value) => {
    const el = await withBoard(filter);
    let plus = null;
    await until(() => {
        const column = [...el.querySelectorAll('.kanban-board__column')].find(c => value === null ? 'boardOther' in c.dataset : c.dataset.boardValue === value);
        return (plus = column?.querySelector('.kanban-board__column-header button[aria-label=' + JSON.stringify(${JSON.stringify(tr('kanban.createTask'))}) + ']'));
    });
    const before = plus.previousElementSibling?.className ?? '';
    const after = plus.nextElementSibling?.className ?? '';
    plus.click();
    await until(() => draft() && noteInput());
    await until(() => lineSays().length > 0);
    await new Promise(r => setTimeout(r, 300));
    return { before, after, note: noteInput().value, line: lineSays() };
};
const createNamed = async name => {
    typeIn(nameInput(), name);
    nameInput().dispatchEvent(new FocusEvent('blur'));
    create();
    await until(() => !draft(), 5000, () => lineSays().join('|'));
};
`;

function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

interface Opened {
    before: string;
    after: string;
    note: string;
    line: string[];
}

const filter = (...filters: unknown[]) => JSON.stringify({ filters, logic: 'and' });
const TAGGED = { property: 'tag', operator: 'includes', value: [TAG] };
const IN_NOTE = { property: 'file', operator: 'includes', value: [NOTE] };
const status = (...value: string[]) => ({ property: 'status', operator: 'includes', value });

/** The task's line named `name` in the note, and the lines under it, trimmed. */
function written(name: string): string[] {
    const lines = readTestFile(NOTE).split('\n');
    const at = lines.findIndex(l => l.includes(name));
    expect(at).toBeGreaterThan(-1);
    const under = [];
    for (let i = at + 1; i < lines.length && /^\s+- /.test(lines[i]); i++) under.push(lines[i].trim());
    return [lines[at], ...under];
}

const place = `${INFO}: ${tr('modal.newTask.toHead', { note: NOTE, heading: 'Tasks' })}`;

beforeAll(async () => {
    if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']);
    expect(run<string>(`return JSON.stringify(plugin.settings.taskHeading);`)).toBe('Tasks');
});

afterEach(async () => {
    run(`await cleanUpHubs(); return 'ok';`);
    deleteTestFile(NOTE);
    await waitForFileDeindexed(NOTE);
});

afterAll(() => {
    run(`await cleanUpHubs(); return 'ok';`);
});

describe('a task created from a column of the board', () => {
    it("the column's status written, the filter's tag and note given, no warning while it meets the filter", async () => {
        await writeIndexedTestFile(NOTE, NOTE_TEXT);
        const opened = run<Opened>(`
            const opened = await openIn(${filter(TAGGED, IN_NOTE)}, '/');
            await createNamed('列から');
            return JSON.stringify(opened);
        `);
        expect(opened).toEqual({ before: 'kanban-board__column-count', after: expect.stringContaining('kanban-board__column-more'), note: NOTE_NAME, line: [place] });
        expect(written('列から')).toEqual(['- [/] 列から', `- tags:: #${TAG}`]);
    });

    it("the column's status taken over the one the filter names, warned of as Kanban will not show it, and created all the same", async () => {
        await writeIndexedTestFile(NOTE, NOTE_TEXT);
        const opened = run<Opened>(`
            const opened = await openIn(${filter(TAGGED, IN_NOTE, status('x', '?'))}, '/');
            await createNamed('食い違う列から');
            return JSON.stringify(opened);
        `);
        expect(opened.line).toEqual([place, `${WARNING}: ${tr('modal.newTask.unmet.kanban')}`]);
        expect(written('食い違う列から')).toEqual(['- [/] 食い違う列から', `- tags:: #${TAG}`]);
    });

    it("the other column: no column's status, and the status the filter names that no column has", async () => {
        await writeIndexedTestFile(NOTE, NOTE_TEXT);
        const steps = run<{ plain: Opened; asked: Opened }>(`
            const plain = await openIn(${filter(TAGGED, IN_NOTE)}, null);
            await createNamed('ほかの列から');
            await cleanUpHubs();
            const asked = await openIn(${filter(TAGGED, IN_NOTE, status('x', '?'))}, null);
            await createNamed('問いを残して');
            return JSON.stringify({ plain, asked });
        `);
        expect(steps.plain.line).toEqual([place]);
        expect(steps.asked.line).toEqual([place]);
        expect(written('ほかの列から')).toEqual(['- [ ] ほかの列から', `- tags:: #${TAG}`]);
        expect(written('問いを残して')).toEqual(['- [?] 問いを残して', `- tags:: #${TAG}`]);
    });

    it('warns while the task would not meet the filter, the conditions it does not meet listed, and takes it back once it does', async () => {
        await writeIndexedTestFile(NOTE, NOTE_TEXT);
        const steps = run<{ unmet: string[]; list: string[][]; met: string[] }>(`
            await openIn(${filter(TAGGED, IN_NOTE, { property: 'content', operator: 'contains', value: '会議' })}, ' ');
            const unmet = lineSays();
            const list = lineList();
            typeIn(nameInput(), '会議');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => lineSays().length === 1);
            return JSON.stringify({ unmet, list, met: lineSays() });
        `);
        expect(steps.unmet).toEqual([place, `${WARNING}: ${tr('modal.newTask.unmet.kanban')}`]);
        expect(steps.list).toEqual([[tr('filter.sentence.content.contains', { property: tr('filter.property.content'), value: '会議' })]]);
        expect(steps.met).toEqual([place]);
    });
});
