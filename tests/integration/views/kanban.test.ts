/**
 * Kanban's board, in the running E2E vault, driven as the user clicks it: a
 * column for each status, the other column last, each column's ⋯ menu
 * (sort, hide, take out), the toolbar's filter, a card's status at its top
 * right, a restart, a reset and the image export. What the board shows is
 * read from its DOM, what the view keeps from `getState` (`board`,
 * `filterState`).
 *
 * Each test opens a view of its own with the state it needs, so none
 * depends on what another did. The statuses are the test's own, put in the
 * settings for the file and put back after it. The board counts the tasks
 * of a note of the test's own, tagged so that only they pass the filter a
 * test gives it. Menu items are picked by the text the vault's locale shows.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault open, with the current build
 *     loaded (the preflight builds it into the vault)
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/views/kanban.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { PRELUDE, SETTLE_MS, closeViews, ev, openView, overrideSettings, restartView, tr, type HeldSettings } from '../helpers/view-helper';
import { waitForFileDeindexed } from '../helpers/waits';

const FILE = 'test-int-kanban.md';
const FOLDER = 'test-int-kanban-images';
const TAG = 'tvkb';

/** The statuses of the test: the first three are a new board's columns. `~` is none of them. */
const STATUSES = [
    { char: ' ', label: 'Todo', isComplete: false },
    { char: '/', label: 'Doing', isComplete: false },
    { char: 'x', label: 'Done', isComplete: true },
    { char: '-', label: 'Cancelled', isComplete: true },
    { char: '?', label: 'Question', isComplete: false },
];

/** Two tasks to do, one of each other status, and one of a status the settings do not name, all tagged. */
const NOTE = [
    `- [ ] kb todo 1 #${TAG}`,
    `- [ ] kb todo 2 #${TAG}`,
    `- [/] kb doing #${TAG}`,
    `- [x] kb done #${TAG}`,
    `- [?] kb asked #${TAG}`,
    `- [~] kb odd #${TAG}`,
].join('\n') + '\n';

const TAGGED = { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: [TAG] }] };

interface ColumnLook { hidden?: boolean; sortState?: { rules: unknown[] } }
interface Board {
    field: { kind: string };
    columns: ({ value: string } & ColumnLook)[];
    other: ColumnLook;
    showValueName: boolean;
}

/** A board of `values`, none hidden, its cards not naming their status. */
function board(values: string[], patch: Partial<Board> = {}): Board {
    return { field: { kind: 'status' }, columns: values.map(value => ({ value })), other: {}, showValueName: false, ...patch };
}

interface Column {
    /** The status of a value's column; null for the other column. */
    value: string | null;
    name: string;
    count: number;
    /** The text of each card, in order. */
    cards: string[];
    /** What each card says at its top right. */
    labels: string[];
    /** Whether its ⋯ button says the column has a sort. */
    sorted: boolean;
}

interface Reading {
    board: Board | null;
    filterState: unknown;
    columns: Column[];
}

/** The classes of the board (KanbanBoard). */
const C = {
    column: 'kanban-board__column',
    name: 'kanban-board__column-name',
    count: 'kanban-board__column-count',
    body: 'kanban-board__column-body',
    button: 'kanban-board__column-btn',
};

/**
 * Run `body` in the view `name` (with `col(v)`, the column of the status
 * `v`, or the other column for null), and read the board once drawn.
 */
function op(name: string, body: string, settleMs = SETTLE_MS): Reading {
    return ev<Reading>(`(async () => {
        ${PRELUDE}
        const C = ${JSON.stringify(C)};
        const el = V(${JSON.stringify(name)}).contentEl;
        const col = (v) => {
            const c = [...el.querySelectorAll('.' + C.column)].find(c => v === null ? 'boardOther' in c.dataset : c.dataset.boardValue === v);
            if (!c) throw new Error('no column ' + JSON.stringify(v));
            return c;
        };
        ${body}
        await wait(${settleMs});
        const state = V(${JSON.stringify(name)}).getState();
        const columns = [...el.querySelectorAll('.' + C.column)].map(c => {
            const cards = [...c.querySelectorAll('.' + C.body + ' > .task-card')];
            return {
                value: c.dataset.boardValue ?? null,
                name: c.querySelector('.' + C.name)?.textContent ?? '',
                count: Number((c.querySelector('.' + C.count)?.textContent ?? '').replace(/[()]/g, '')),
                cards: cards.map(card => card.querySelector('.task-card__content')?.textContent?.trim() ?? card.textContent.trim()),
                labels: cards.map(card => card.querySelector('.task-card__time')?.textContent ?? ''),
                sorted: c.querySelector('.' + C.button)?.classList.contains('is-sorted') ?? false,
            };
        });
        return JSON.stringify({ board: state.board ?? null, filterState: state.filterState ?? null, columns });
    })()`);
}

/** Open the ⋯ menu of the column of `value` (null: the other column) and run its item `title`. */
function more(value: string | null, title: string): string {
    return `
        col(${JSON.stringify(value)}).querySelector('.' + C.button).click();
        await wait(100);
        menuItem(it => it.titleEl?.textContent === ${JSON.stringify(title)});
    `;
}

/** The titles of the ⋯ menu of the column of `value` (null: the other column). */
function moreTitles(name: string, value: string | null): string[] {
    return ev<string[]>(`(async () => {
        ${PRELUDE}
        const C = ${JSON.stringify(C)};
        const el = V(${JSON.stringify(name)}).contentEl;
        const c = [...el.querySelectorAll('.' + C.column)].find(c => ${JSON.stringify(value)} === null ? 'boardOther' in c.dataset : c.dataset.boardValue === ${JSON.stringify(value)});
        c.querySelector('.' + C.button).click();
        await wait(100);
        const titles = menuTitles();
        closeMenus();
        return JSON.stringify(titles);
    })()`);
}

const values = (r: Reading) => r.columns.map(c => c.value);
const counts = (r: Reading) => r.columns.map(c => c.count);

let held: HeldSettings<'statusDefinitions'>;

beforeAll(async () => {
    held = overrideSettings({ statusDefinitions: STATUSES });
    await writeIndexedTestFile(FILE, NOTE);
});

afterAll(async () => {
    ev(`(() => { document.querySelectorAll('.tv-overlay__panel .tv-overlay__close').forEach(b => b.click()); return JSON.stringify(true); })()`);
    await closeViews();
    held.restore();
    deleteTestFile(FILE);
    await waitForFileDeindexed(FILE);
    ev(`(async () => {
        const folder = app.vault.getAbstractFileByPath(${JSON.stringify(FOLDER)});
        if (folder) await app.vault.delete(folder, true);
        return JSON.stringify(true);
    })()`);
});

describe("Kanban's board", () => {
    it('opens with no filter, the first three statuses as its columns, and no board written', () => {
        openView('kb-new', 'kanban-view');
        const r = op('kb-new', '', 0);
        expect(r.filterState).toBeNull();
        expect(r.board).toBeNull();
        expect(values(r).slice(0, 3)).toEqual([' ', '/', 'x']);
        expect(r.columns.slice(0, 3).map(c => c.name)).toEqual(['Todo', 'Doing', 'Done']);
        // Whatever else the vault holds goes to the other column, the last.
        expect(values(r).slice(3)).toEqual(r.columns.length > 3 ? [null] : []);
    });

    it('puts each task in the column of its status, and one of a status no column has in the other column, last', () => {
        openView('kb-split', 'kanban-view', { filterState: TAGGED });
        const r = op('kb-split', '', 0);
        expect(values(r)).toEqual([' ', '/', 'x', null]);
        expect(counts(r)).toEqual([2, 1, 1, 2]);
        expect(r.columns[0].cards.every(text => text.includes('kb todo'))).toBe(true);
        expect(r.columns[3].name).toBe(tr('kanban.other'));
        expect(r.columns[3].cards.map(text => text.includes('kb asked') || text.includes('kb odd'))).toEqual([true, true]);
    });

    it('shows no other column when no task is in it, and names a status the settings do not by its character', () => {
        openView('kb-all', 'kanban-view', { filterState: TAGGED, board: board([' ', '/', 'x', '?', '~']) });
        const r = op('kb-all', '', 0);
        expect(values(r)).toEqual([' ', '/', 'x', '?', '~']);
        expect(r.columns.map(c => c.name)).toEqual(['Todo', 'Doing', 'Done', 'Question', '[~]']);
        expect(counts(r)).toEqual([2, 1, 1, 1, 1]);
    });

    it('narrows every column by the filter built in the toolbar', () => {
        openView('kb-filter', 'kanban-view', { board: board([' ', '/']) });
        const r = op('kb-filter', `
            el.querySelector('.view-toolbar__btn--icon:has(svg.lucide-filter)').click();
            await wait(200);
            buttonText(fFooter(), ${JSON.stringify(tr('filter.addFilter'))}).click();
            await wait(100);
            fSetTags(0, ${JSON.stringify(TAG)});
            await wait(100);
            closeOverlays();
        `);
        expect(r.filterState).toEqual(TAGGED);
        expect(values(r)).toEqual([' ', '/', null]);
        expect(counts(r)).toEqual([2, 1, 3]);
    });

    it("hides a column from its ⋯ menu: its tasks show nowhere, and the board is written", () => {
        openView('kb-hide', 'kanban-view', { filterState: TAGGED });
        const r = op('kb-hide', more('/', tr('kanban.hideColumn')));
        expect(r.board).toEqual(board([' ', '/', 'x'], { columns: [{ value: ' ' }, { value: '/', hidden: true }, { value: 'x' }] }));
        expect(values(r)).toEqual([' ', 'x', null]);
        expect(counts(r)).toEqual([2, 1, 2]);
    });

    it('hides the other column from its ⋯ menu, which offers no taking out', () => {
        openView('kb-other', 'kanban-view', { filterState: TAGGED });
        expect(moreTitles('kb-other', null)).toEqual([tr('kanban.sort'), tr('kanban.hideColumn')]);
        expect(moreTitles('kb-other', ' ')).toEqual([tr('kanban.sort'), tr('kanban.hideColumn'), tr('kanban.removeColumn')]);
        const r = op('kb-other', more(null, tr('kanban.hideColumn')));
        expect(r.board?.other).toEqual({ hidden: true });
        expect(values(r)).toEqual([' ', '/', 'x']);
    });

    it('takes a column out from its ⋯ menu: its tasks go to the other column', () => {
        openView('kb-out', 'kanban-view', { filterState: TAGGED });
        const r = op('kb-out', more('x', tr('kanban.removeColumn')));
        expect(r.board).toEqual(board([' ', '/']));
        expect(values(r)).toEqual([' ', '/', null]);
        expect(counts(r)).toEqual([2, 1, 3]);
    });

    it("sorts a column by its sort menu's rule, its ⋯ button saying so, and leaves the others as they were", () => {
        openView('kb-sort', 'kanban-view', { filterState: TAGGED });
        let r = op('kb-sort', more(' ', tr('kanban.sort')) + `
            await wait(200);
            buttonText(overlay('sort-popover'), ${JSON.stringify(tr('sort.addSort'))}).click();
            await wait(100);
            closeOverlays();
        `);
        expect(r.board?.columns[0]).toEqual({ value: ' ', sortState: { rules: [{ property: 'due', direction: 'asc' }] } });
        expect(r.board?.columns.slice(1)).toEqual([{ value: '/' }, { value: 'x' }]);
        expect(r.columns.map(c => c.sorted)).toEqual([true, false, false, false]);

        r = op('kb-sort', more(' ', tr('kanban.sort')) + `
            await wait(200);
            buttonText(overlay('sort-popover'), ${JSON.stringify(tr('sort.deleteSort'))}).click();
            await wait(100);
            closeOverlays();
        `);
        expect(r.board?.columns[0]).toEqual({ value: ' ' });
        expect(r.columns.some(c => c.sorted)).toBe(false);
    });

    it("has each card say its status at its top right when the board names its values", () => {
        openView('kb-names', 'kanban-view', { filterState: TAGGED, board: board([' ', '/'], { showValueName: true }) });
        let r = op('kb-names', '', 0);
        expect(r.columns[0].labels).toEqual(['Todo', 'Todo']);
        expect(r.columns[1].labels).toEqual(['Doing']);
        expect(r.columns[2].labels.sort()).toEqual(['Question', '[~]', 'Done'].sort());

        openView('kb-plain', 'kanban-view', { filterState: TAGGED, board: board([' ', '/']) });
        r = op('kb-plain', '', 0);
        expect(r.columns.flatMap(c => c.labels)).toEqual(['', '', '', '', '', '']);
    });

    it('keeps its board and its filter on restart', () => {
        const kept = board([' ', 'x'], { columns: [{ value: ' ', hidden: true }, { value: 'x' }], other: { hidden: true } });
        openView('kb-keep', 'kanban-view', { filterState: TAGGED, board: kept });
        restartView('kb-keep', 'kb-keep-2');
        const r = op('kb-keep-2', '', 0);
        expect(r.board).toEqual(kept);
        expect(r.filterState).toEqual(TAGGED);
        expect(values(r)).toEqual(['x']);
    });

    it("is reset to the board the settings make by the gear's Reset", () => {
        openView('kb-reset', 'kanban-view', { filterState: TAGGED, board: board(['?']) });
        const r = op('kb-reset', `
            el.querySelector('button:has(> svg.lucide-settings)').click();
            await wait(100);
            menuItem(it => it.titleEl?.textContent === ${JSON.stringify(tr('toolbar.resetView'))});
        `);
        expect(r.board).toBeNull();
        expect(values(r).slice(0, 3)).toEqual([' ', '/', 'x']);
    });
});

describe("Kanban's image", () => {
    it('is the board alone, every column across and every card down', async () => {
        await closeViews();
        openView('kb-image', 'kanban-view', { filterState: TAGGED, board: board([' ', '/', 'x', '?', '~', '-']) });
        const result = ev<{ width: number; height: number; boardWidth: number; bodyHeight: number; tallest: number }>(`(async () => {
            ${PRELUDE}
            const el = V('kb-image').contentEl;
            const boardEl = el.querySelector('.kanban-board');
            // Small enough that the board scrolls across, and its columns down.
            el.style.width = '400px';
            el.style.height = '120px';
            await wait(${SETTLE_MS});
            const bodies = [...el.querySelectorAll('.kanban-board__column-body')];
            const boardWidth = boardEl.scrollWidth;
            const bodyHeight = bodies[0].clientHeight;
            const tallest = Math.max(...bodies.map(b => b.scrollHeight));
            let out;
            try {
                out = await P.exportService.exportOpenView('kanban-view', { folder: ${JSON.stringify(FOLDER)}, filename: 'board.png' });
            } finally {
                el.style.width = '';
                el.style.height = '';
            }
            return JSON.stringify({ width: out.width, height: out.height, boardWidth, bodyHeight, tallest });
        })()`);
        expect(result.boardWidth).toBeGreaterThan(400);
        expect(result.tallest).toBeGreaterThan(result.bodyHeight);
        expect(result.width).toBeGreaterThanOrEqual(result.boardWidth);
        expect(result.height).toBeGreaterThan(result.tallest);
    });
});
