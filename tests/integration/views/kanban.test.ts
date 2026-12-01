/**
 * Kanban's board, in the running E2E vault, driven as the user clicks it: a
 * column for each status, the other column last, each column's ⋯ menu
 * (sort, hide, take out), the toolbar's filter, a card's status at its top
 * right, a restart, a reset, the column settings opened from the gear's
 * menu (their rows, a checkbox, a handle dragged, an eye, the value's name),
 * the sidebar beside the board (its toggle, its lists), where the sidebar
 * lies (beside a board it keeps whole, over one it would not, by the columns
 * shown, its panel above the board either way), the lists of a Kanban
 * template named by the CLI's `list=` and the API's `list`, and the image
 * export. What the board and the sidebar show is read from the DOM, what
 * the view keeps from `getState` (`board`, `filterState`, `showSidebar`).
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
import { cliList } from '../helpers/cli-helper';
import { deleteTestFile, writeIndexedTestFile, writeTestFile } from '../helpers/test-file-manager';
import { PRELUDE, SETTLE_MS, closeViews, ev, openView, overrideSettings, readView, restartView, saveSettings, tr, type HeldSettings } from '../helpers/view-helper';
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
    more: 'kanban-board__column-more',
    create: 'kanban-board__column-create',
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
                sorted: c.querySelector('.' + C.more)?.classList.contains('is-sorted') ?? false,
            };
        });
        return JSON.stringify({ board: state.board ?? null, filterState: state.filterState ?? null, columns });
    })()`);
}

/** Open the ⋯ menu of the column of `value` (null: the other column) and run its item `title`. */
function more(value: string | null, title: string): string {
    return `
        col(${JSON.stringify(value)}).querySelector('.' + C.more).click();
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
        c.querySelector('.' + C.more).click();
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

/**
 * Open the column settings from the gear's menu, run `body` in them
 * (`dlg`, the dialog's panel; `row(v)`, the row of the status `v`, null for
 * the other column, found anew at each call, as a change draws the rows
 * anew), and close them.
 */
function columnSettings(body: string): string {
    return `
        el.querySelector('button:has(> svg.lucide-settings)').click();
        await wait(100);
        menuItem(it => it.titleEl?.textContent === ${JSON.stringify(tr('kanban.columnSettings'))});
        await wait(300);
        const dlg = [...document.querySelectorAll('.tv-overlay__panel.board-columns')].pop();
        if (!dlg) throw new Error('no column settings');
        const row = (v) => {
            const r = [...dlg.querySelectorAll('.board-columns__row')].find(r => v === null ? 'boardOther' in r.dataset : r.dataset.boardValue === v);
            if (!r) throw new Error('no row ' + JSON.stringify(v));
            return r;
        };
        const check = (v) => { row(v).querySelector('.board-columns__check').click(); };
        const eye = (v) => { row(v).querySelector('.board-columns__eye').click(); };
        // Drag the row of v by its handle onto the upper half of the row of w.
        const drag = (v, w) => {
            const handle = row(v).querySelector('.board-columns__handle');
            const from = handle.getBoundingClientRect();
            const to = row(w).getBoundingClientRect();
            handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: from.top + from.height / 2 }));
            document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: to.top + 1 }));
            document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: to.top + 1 }));
        };
        ${body}
        await wait(100);
        closeOverlays();
    `;
}

interface SettingsRow {
    /** The status of the row; null for the other column. */
    value: string | null;
    name: string;
    /** Whether its checkbox is checked; null for the other column, which has none. */
    checked: boolean | null;
    handle: boolean;
    /** Its eye: open, struck through (hidden), or none. */
    eye: 'eye' | 'eye-off' | null;
}

interface SettingsReading {
    rows: SettingsRow[];
    valueName: boolean;
    /** Where the focus is: on the row of a status (`row:<status>`), the other column's (`row:other`), the dialog's panel (`panel`), elsewhere in it (`dialog`), or out of it (`outside`). */
    focus: string;
}

/**
 * The rows of the column settings of the view `name`, in order, whether its
 * cards name their value, and where the focus is, read once `first` has run
 * in them (as `columnSettings`' body); the dialog closed after.
 */
function settingsRows(name: string, first = ''): SettingsReading {
    return ev<SettingsReading>(`(async () => {
        ${PRELUDE}
        const el = V(${JSON.stringify(name)}).contentEl;
        let out;
        ${columnSettings(`
            ${first}
            await wait(${SETTLE_MS});
            const active = document.activeElement;
            const activeRow = active?.closest?.('.board-columns__row');
            out = {
                focus: !dlg.contains(active) ? 'outside'
                    : activeRow ? 'row:' + (activeRow.dataset.boardValue ?? 'other')
                    : active === dlg ? 'panel' : 'dialog',
                rows: [...dlg.querySelectorAll('.board-columns__row')].map(r => {
                    const check = r.querySelector('.board-columns__check:not(.is-placeholder)');
                    const eye = r.querySelector('.board-columns__eye svg');
                    return {
                        value: r.dataset.boardValue ?? null,
                        name: r.querySelector('.board-columns__name')?.textContent ?? '',
                        checked: check ? check.checked : null,
                        handle: !!r.querySelector('.board-columns__handle:not(.is-placeholder)'),
                        eye: eye ? (eye.classList.contains('lucide-eye-off') ? 'eye-off' : 'eye') : null,
                    };
                }),
                valueName: dlg.querySelector('.board-columns__value-name input').checked,
            };
        `)}
        return JSON.stringify(out);
    })()`);
}

describe("Kanban's column settings", () => {
    it('offer the columns, then the statuses no column has, then the other column, and write nothing when opened and closed', () => {
        openView('kbs-open', 'kanban-view', { filterState: TAGGED });
        const { rows, valueName } = settingsRows('kbs-open');
        expect(rows).toEqual([
            { value: ' ', name: 'Todo', checked: true, handle: true, eye: 'eye' },
            { value: '/', name: 'Doing', checked: true, handle: true, eye: 'eye' },
            { value: 'x', name: 'Done', checked: true, handle: true, eye: 'eye' },
            { value: '-', name: 'Cancelled', checked: false, handle: false, eye: null },
            { value: '?', name: 'Question', checked: false, handle: false, eye: null },
            { value: null, name: tr('kanban.other'), checked: null, handle: false, eye: 'eye' },
        ]);
        expect(valueName).toBe(false);
        expect(op('kbs-open', '', 0).board).toBeNull();
    });

    it("make a status a column by its checkbox, after the others, and take one out by it, its tasks going to the other column", () => {
        openView('kbs-check', 'kanban-view', { filterState: TAGGED });
        let r = op('kbs-check', columnSettings(`check('?');`));
        expect(r.board).toEqual(board([' ', '/', 'x', '?']));
        expect(values(r)).toEqual([' ', '/', 'x', '?', null]);
        expect(counts(r)).toEqual([2, 1, 1, 1, 1]);

        r = op('kbs-check', columnSettings(`check('/');`));
        expect(r.board).toEqual(board([' ', 'x', '?']));
        expect(values(r)).toEqual([' ', 'x', '?', null]);
        expect(counts(r)).toEqual([2, 1, 1, 2]);
        expect(settingsRows('kbs-check').rows.map(row => [row.value, row.checked])).toEqual([
            [' ', true], ['x', true], ['?', true], ['/', false], ['-', false], [null, null],
        ]);
    });

    it("move a column by its handle, and the board's columns follow", () => {
        openView('kbs-drag', 'kanban-view', { filterState: TAGGED });
        const r = op('kbs-drag', columnSettings(`drag('x', ' ');`));
        expect(r.board).toEqual(board(['x', ' ', '/']));
        expect(values(r)).toEqual(['x', ' ', '/', null]);
    });

    it("hide a column by its eye, its tasks showing nowhere, and show it again", () => {
        openView('kbs-eye', 'kanban-view', { filterState: TAGGED });
        let r = op('kbs-eye', columnSettings(`eye('/');`));
        expect(r.board?.columns).toEqual([{ value: ' ' }, { value: '/', hidden: true }, { value: 'x' }]);
        expect(values(r)).toEqual([' ', 'x', null]);
        expect(counts(r)).toEqual([2, 1, 2]);
        expect(settingsRows('kbs-eye').rows[1].eye).toBe('eye-off');

        r = op('kbs-eye', columnSettings(`eye('/');`));
        expect(r.board?.columns).toEqual([{ value: ' ' }, { value: '/' }, { value: 'x' }]);
        expect(values(r)).toEqual([' ', '/', 'x', null]);
    });

    it('hide the other column by its eye, and show it again', () => {
        openView('kbs-other', 'kanban-view', { filterState: TAGGED });
        let r = op('kbs-other', columnSettings(`eye(null);`));
        expect(r.board?.other).toEqual({ hidden: true });
        expect(values(r)).toEqual([' ', '/', 'x']);

        r = op('kbs-other', columnSettings(`eye(null);`));
        expect(r.board?.other).toEqual({});
        expect(values(r)).toEqual([' ', '/', 'x', null]);
    });

    it("have each card say its status at its top right by the value's name checkbox, and stop", () => {
        openView('kbs-name', 'kanban-view', { filterState: TAGGED, board: board([' ', '/']) });
        const turn = columnSettings(`dlg.querySelector('.board-columns__value-name input').click();`);
        let r = op('kbs-name', turn);
        expect(r.board?.showValueName).toBe(true);
        expect(r.columns[0].labels).toEqual(['Todo', 'Todo']);

        r = op('kbs-name', turn);
        expect(r.board?.showValueName).toBe(false);
        expect(r.columns[0].labels).toEqual(['', '']);
    });

    it('move a column a place by Alt+Up and Alt+Down on its checkbox, the focus staying on it', () => {
        openView('kbs-keys', 'kanban-view', { filterState: TAGGED });
        const key = (v: string, k: string) => `
            row(${JSON.stringify(v)}).querySelector('.board-columns__check').focus();
            row(${JSON.stringify(v)}).querySelector('.board-columns__check').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, altKey: true, bubbles: true, cancelable: true }));
            await wait(${SETTLE_MS});
        `;
        let reading = settingsRows('kbs-keys', key('x', 'ArrowUp') + key('x', 'ArrowUp'));
        expect(reading.rows.slice(0, 3).map(r => r.value)).toEqual(['x', ' ', '/']);
        expect(reading.focus).toBe('row:x');
        // At the first place, Alt+Up moves nothing; Alt+Down moves it back a place.
        reading = settingsRows('kbs-keys', key('x', 'ArrowUp') + key('x', 'ArrowDown'));
        expect(reading.rows.slice(0, 3).map(r => r.value)).toEqual([' ', 'x', '/']);
        expect(op('kbs-keys', '', 0).board).toEqual(board([' ', 'x', '/']));
    });

    it('keep the focus on their panel when the row it was on is gone', () => {
        openView('kbs-gone', 'kanban-view', { filterState: TAGGED, board: board([' ', '~']) });
        const reading = settingsRows('kbs-gone', `
            const box = row('~').querySelector('.board-columns__check');
            box.focus();
            box.click();
        `);
        expect(reading.rows.map(r => r.value)).toEqual([' ', '/', 'x', '-', '?', null]);
        expect(reading.focus).toBe('panel');
    });

    it("show a status the settings' list gains while they are open, and a column hidden elsewhere meanwhile", () => {
        openView('kbs-live', 'kanban-view', { filterState: TAGGED });
        let reading: SettingsReading;
        try {
            reading = settingsRows('kbs-live', `
                P.settings.statusDefinitions = [...P.settings.statusDefinitions, { char: '!', label: 'Urgent', isComplete: false }];
                await P.saveSettings();
                await wait(${SETTLE_MS});
                V('kbs-live').update({ board: ${JSON.stringify(board([' ', '/'], { columns: [{ value: ' ' }, { value: '/', hidden: true }] }))} });
            `);
        } finally {
            saveSettings({ statusDefinitions: STATUSES });
        }
        expect(reading.rows.map(row => [row.value, row.checked, row.eye])).toEqual([
            [' ', true, 'eye'], ['/', true, 'eye-off'], ['x', false, null], ['-', false, null], ['?', false, null], ['!', false, null], [null, null, 'eye'],
        ]);
        expect(reading.rows[5].name).toBe('Urgent');
    });

    it('are kept on restart', () => {
        openView('kbs-keep', 'kanban-view', { filterState: TAGGED });
        op('kbs-keep', columnSettings(`
            check('?');
            await wait(100);
            drag('?', ' ');
            await wait(100);
            eye('x');
            await wait(100);
            eye(null);
            await wait(100);
            dlg.querySelector('.board-columns__value-name input').click();
        `));
        restartView('kbs-keep', 'kbs-keep-2');
        const r = op('kbs-keep-2', '', 0);
        expect(r.board).toEqual(board([], {
            columns: [{ value: '?' }, { value: ' ' }, { value: '/' }, { value: 'x', hidden: true }],
            other: { hidden: true },
            showValueName: true,
        }));
        expect(values(r)).toEqual(['?', ' ', '/']);
    });
});

/**
 * A width at which the sidebar stands beside the board, not over it: a new
 * board, three columns and the other column, needs 1040px beside the
 * panel's 301.
 */
const WIDE = 1400;

/** A list of the sidebar, of the tagged tasks of `status`. */
function statusList(id: string, name: string, status: string) {
    return {
        id, name, applyViewFilter: false,
        filterState: { logic: 'and', filters: [
            { property: 'tag', operator: 'includes', value: [TAG] },
            { property: 'status', operator: 'includes', value: [status] },
        ] },
    };
}

interface SidebarReading {
    /** Whether the panel shows, the toggle says it is open, and the view saves it open. */
    shown: boolean;
    button: boolean;
    saved: boolean;
    /** Whether the toggle is the toolbar's last button. */
    toggleLast: boolean;
    /** The lists of the panel: their names, counts and the text of their cards. */
    lists: { name: string; count: number; cards: string[] }[];
    /** Whether the board stands in the sidebar's main area, and how many cards it shows. */
    boardInMain: boolean;
    boardCards: number;
}

/** Run `body` in the view `name` at `WIDE` (with `toggle()`, a click of the sidebar's toggle), and read its sidebar. */
function side(name: string, body = ''): SidebarReading {
    return ev<SidebarReading>(`(async () => {
        ${PRELUDE}
        const el = V(${JSON.stringify(name)}).contentEl;
        el.style.width = '${WIDE}px';
        await wait(200);
        const toggle = async () => { el.querySelector('.sidebar-toggle-button-icon').click(); await wait(400); };
        ${body}
        await wait(${SETTLE_MS});
        const toggleBtn = el.querySelector('.sidebar-toggle-button-icon');
        const buttons = [...el.querySelectorAll('.view-toolbar button')].filter(b => b.offsetParent !== null);
        const board = el.querySelector('.kanban-board');
        const out = {
            shown: !el.querySelector('.tv-sidebar__panel').classList.contains('tv-sidebar__panel--hidden'),
            button: toggleBtn.classList.contains('is-open'),
            saved: V(${JSON.stringify(name)}).getState().showSidebar ?? true,
            toggleLast: buttons[buttons.length - 1] === toggleBtn,
            lists: [...el.querySelectorAll('.tv-sidebar__panel .pinned-list')].map(s => ({
                name: s.querySelector('.sidebar-frame__name')?.textContent ?? '',
                count: Number((s.querySelector('.pinned-list__count')?.textContent ?? '').replace(/[()]/g, '')),
                cards: [...s.querySelectorAll('.pinned-list__body > .task-card')].map(c => c.querySelector('.task-card__content')?.textContent?.trim() ?? ''),
            })),
            boardInMain: !!board?.parentElement?.classList.contains('tv-sidebar__main'),
            boardCards: board ? board.querySelectorAll('.task-card').length : 0,
        };
        el.style.width = '';
        return JSON.stringify(out);
    })()`);
}

describe("Kanban's sidebar", () => {
    it("is open in a new view, beside the board, and its toggle is the toolbar's last button", () => {
        openView('kbsb-new', 'kanban-view', { filterState: TAGGED });
        const r = side('kbsb-new');
        expect(r).toMatchObject({ shown: true, button: true, saved: true, toggleLast: true, boardInMain: true, lists: [] });
        expect(r.boardCards).toBe(6);
    });

    it('is closed and opened by its toggle, which writes showSidebar, kept on restart', () => {
        openView('kbsb-toggle', 'kanban-view', { filterState: TAGGED });
        let r = side('kbsb-toggle', 'await toggle();');
        expect(r).toMatchObject({ shown: false, button: false, saved: false });

        restartView('kbsb-toggle', 'kbsb-toggle-2');
        r = side('kbsb-toggle-2');
        expect(r).toMatchObject({ shown: false, button: false, saved: false });
        expect(r.boardCards).toBe(6);

        r = side('kbsb-toggle-2', 'await toggle();');
        expect(r).toMatchObject({ shown: true, button: true, saved: true });
        restartView('kbsb-toggle-2', 'kbsb-toggle-3');
        expect(side('kbsb-toggle-3')).toMatchObject({ shown: true, saved: true });
    });

    it('shows the tasks of its lists, by their own filters, and leaves the board as it was', () => {
        const sidebar = [statusList('kb-sb-done', 'Finished', 'x'), statusList('kb-sb-todo', 'To do', ' ')];
        openView('kbsb-lists', 'kanban-view', { filterState: TAGGED, board: board(['/']), sidebar });
        const r = side('kbsb-lists');
        // A list's card shows its tags and its note after its name.
        expect(r.lists).toEqual([
            { name: 'Finished', count: 1, cards: ['kb done #tvkb : test-int-kanban'] },
            { name: 'To do', count: 2, cards: expect.arrayContaining(['kb todo 1 #tvkb : test-int-kanban', 'kb todo 2 #tvkb : test-int-kanban']) },
        ]);
        // The board's column of Doing and its other column, which holds the five tasks of the other statuses.
        expect(r.boardCards).toBe(6);
        expect(op('kbsb-lists', '', 0).columns.map(c => [c.value, c.count])).toEqual([['/', 1], [null, 5]]);

        restartView('kbsb-lists', 'kbsb-lists-2');
        expect(side('kbsb-lists-2').lists.map(l => [l.name, l.count])).toEqual([['Finished', 1], ['To do', 2]]);
    });
});

interface Placing {
    /** Whether the panel lies over the board, and whether it shows. */
    over: boolean;
    shown: boolean;
    /** The board's width, the width of what it holds, and each column's width drawn. */
    boardWidth: number;
    boardScrollWidth: number;
    columns: number[];
    /** The panel's z-index, as computed. */
    panelZ: string;
}

/**
 * Give the view `name` the width `width`, run `body` (with `toggle()`, a
 * click of the sidebar's toggle), and read where its sidebar lies and how
 * the board is drawn.
 */
function placing(name: string, width: number, body = ''): Placing {
    return ev<Placing>(`(async () => {
        ${PRELUDE}
        const el = V(${JSON.stringify(name)}).contentEl;
        el.style.width = '${width}px';
        await wait(300);
        const toggle = async () => { el.querySelector('.sidebar-toggle-button-icon').click(); await wait(400); };
        ${body}
        await wait(${SETTLE_MS});
        const board = el.querySelector('.kanban-board');
        const panel = el.querySelector('.tv-sidebar__panel');
        const out = {
            over: el.querySelector('.tv-sidebar').classList.contains('tv-sidebar--over'),
            shown: !panel.classList.contains('tv-sidebar__panel--hidden'),
            boardWidth: board.clientWidth,
            boardScrollWidth: board.scrollWidth,
            columns: [...board.querySelectorAll('.kanban-board__column')].map(c => Math.round(c.getBoundingClientRect().width * 10) / 10),
            panelZ: getComputedStyle(panel).zIndex,
        };
        el.style.width = '';
        return JSON.stringify(out);
    })()`);
}

describe("Where Kanban's sidebar lies", () => {
    it('lies over a board it would narrow past its columns, which keep their widths as it opens', () => {
        // A new board: three columns and the other column, 1040px wide at their narrowest.
        openView('kbsb-over', 'kanban-view', { filterState: TAGGED, showSidebar: true });
        const closed = placing('kbsb-over', 1133);
        const opened = placing('kbsb-over', 1133, 'await toggle();');
        expect(closed).toMatchObject({ over: true, shown: false });
        expect(opened).toMatchObject({ over: true, shown: true, boardWidth: closed.boardWidth });
        expect(opened.columns).toEqual(closed.columns);
        expect(opened.columns.every(w => w > 250)).toBe(true);
        expect(readView('kbsb-over').state.showSidebar).toBe(true);
    });

    it('lies beside a board that keeps its columns at their narrowest beside it, the board not scrolling across', () => {
        // Three columns, the other hidden: 782px, and the panel's 301.
        openView('kbsb-beside', 'kanban-view', { filterState: TAGGED, board: board([' ', '/', 'x'], { other: { hidden: true } }) });
        const beside = placing('kbsb-beside', 1083);
        expect(beside).toMatchObject({ over: false, shown: true, boardWidth: 782 });
        expect(beside.boardScrollWidth).toBeLessThanOrEqual(beside.boardWidth);
        expect(placing('kbsb-beside', 1082)).toMatchObject({ over: true, shown: false });
    });

    it('lies beside the board once a column is hidden, where it lay over the board before', () => {
        openView('kbsb-hide', 'kanban-view', { filterState: TAGGED, board: board([' ', '/', 'x'], { other: { hidden: true } }) });
        expect(placing('kbsb-hide', 1000)).toMatchObject({ over: true, shown: false });
        // Two columns: 524px, and the panel's 301.
        const hidden = placing('kbsb-hide', 1000, `
            const column = [...el.querySelectorAll('.kanban-board__column')].find(c => c.dataset.boardValue === '/');
            column.querySelector('.kanban-board__column-more').click();
            await wait(100);
            menuItem(it => it.titleEl?.textContent === ${JSON.stringify(tr('kanban.hideColumn'))});
        `);
        expect(hidden).toMatchObject({ over: false, shown: true });
        expect(hidden.columns).toHaveLength(2);
    });

    it('counts the other column while it is not hidden, though it holds no task and is not drawn', () => {
        // Every status of the note has a column: the other column holds nothing.
        const columns = [' ', '/', 'x', '?', '~'];
        openView('kbsb-other', 'kanban-view', { filterState: TAGGED, board: board(columns) });
        const counted = placing('kbsb-other', 1600);
        expect(counted.columns).toHaveLength(5);
        // Six columns need 1556px; five, 1298px, and the panel's 301.
        expect(counted).toMatchObject({ over: true, shown: false });
        openView('kbsb-other', 'kanban-view', { filterState: TAGGED, board: board(columns, { other: { hidden: true } }) });
        expect(placing('kbsb-other', 1600)).toMatchObject({ over: false, shown: true });
    });

    it('stands its panel above the board beside it as over it', () => {
        openView('kbsb-z', 'kanban-view', { filterState: TAGGED, board: board(['/']) });
        const beside = placing('kbsb-z', 1000);
        const over = placing('kbsb-z', 700, 'await toggle();');
        expect(beside).toMatchObject({ over: false, shown: true });
        expect(over).toMatchObject({ over: true, shown: true });
        expect(beside.panelZ).toBe(over.panelZ);
        expect(Number(beside.panelZ)).toBeGreaterThan(0);
    });
});

/** A Kanban template of the test's own: the tagged tasks on its board, a list of Doing in its sidebar. */
const TEMPLATE = 'test-int-kanban-template.md';

describe("A Kanban template's lists", () => {
    beforeAll(() => {
        writeTestFile(TEMPLATE, [
            '---', '_tv-view: kanban', '_tv-name: "E2E kanban template"', '---', '',
            '```json', JSON.stringify({ filterState: TAGGED, sidebar: [statusList('kb-tpl-doing', 'Doing now', '/')] }, null, 2), '```', '',
        ].join('\n'));
        const read = ev<boolean>(`(async () => {
            ${PRELUDE}
            for (let i = 0; i < 50; i++) {
                const f = app.vault.getAbstractFileByPath(${JSON.stringify(TEMPLATE)});
                if (f && app.metadataCache.getFileCache(f)?.frontmatter?.['_tv-view']) return JSON.stringify(true);
                await wait(100);
            }
            return JSON.stringify(false);
        })()`);
        if (!read) throw new Error('the template was not read');
    });

    afterAll(() => {
        deleteTestFile(TEMPLATE);
    });

    /** The text of the tasks of the test's note among `tasks`, their tags left out. */
    const contents = (tasks: Record<string, unknown>[]) => tasks
        .filter(t => t.file === FILE)
        .map(t => String(t.content).replace(/\s*#\S+/g, '').trim())
        .sort();

    it("are its sidebar's lists, which the CLI's list= names", () => {
        const fields = { 'filter-file': TEMPLATE, 'output-fields': 'id,content,file', limit: 'all' };
        expect(contents(cliList({ ...fields, list: 'Doing now' }).tasks)).toEqual(['kb doing']);
        expect(cliList(fields)).toMatchObject({ error: "Template has pinned lists. Name one with 'list': Doing now" });
        expect(cliList({ ...fields, list: 'Doing' })).toMatchObject({ error: 'Pinned list "Doing" not found. Available: Doing now' });
    });

    it("are its sidebar's lists, which the API's list names", () => {
        const tasks = ev<Record<string, unknown>[]>(`(async () => {
            const api = app.plugins.plugins['obsidian-task-viewer'].api;
            const r = await api.list({ filterFile: ${JSON.stringify(TEMPLATE)}, list: 'Doing now', limit: Infinity });
            return JSON.stringify(r.tasks);
        })()`);
        expect(contents(tasks)).toEqual(['kb doing']);
    });
});

describe("Kanban's image", () => {
    it('is the board alone, not the sidebar open beside it', async () => {
        await closeViews();
        // One column, so the board does not scroll across and is as wide as the image of it.
        openView('kb-image-sidebar', 'kanban-view', {
            filterState: TAGGED,
            board: board(['/'], { other: { hidden: true } }),
            sidebar: [statusList('kb-img-done', 'Finished', 'x')],
        });
        const result = ev<{ shown: boolean; viewWidth: number; boardWidth: number; width: number }>(`(async () => {
            ${PRELUDE}
            const el = V('kb-image-sidebar').contentEl;
            el.style.width = '${WIDE}px';
            await wait(${SETTLE_MS});
            const shown = !el.querySelector('.tv-sidebar__panel').classList.contains('tv-sidebar__panel--hidden');
            const viewWidth = el.getBoundingClientRect().width;
            const boardWidth = el.querySelector('.kanban-board').getBoundingClientRect().width;
            let out;
            try {
                out = await P.exportService.exportOpenView('kanban-view', { folder: ${JSON.stringify(FOLDER)}, filename: 'board-beside-sidebar.png' });
            } finally {
                el.style.width = '';
            }
            return JSON.stringify({ shown, viewWidth, boardWidth, width: out.width });
        })()`);
        expect(result.shown).toBe(true);
        // The sidebar takes 300px of the view beside the board; the image has none of them.
        expect(result.boardWidth).toBeLessThanOrEqual(result.viewWidth - 300);
        expect(result.width).toBeGreaterThanOrEqual(result.boardWidth);
        expect(result.width).toBeLessThan(result.boardWidth + 300);
    });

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
