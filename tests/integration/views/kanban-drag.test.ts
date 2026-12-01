/**
 * A card of Kanban's board dragged to another column by the strip at its
 * right edge, in the running E2E vault: dropped on a status's column, the
 * task's status is written to the note and the card shows in that column; a
 * card of the other column moves to a status's column; dropped on the other
 * column, nothing is written and the card stays where it was; a press on
 * the card's body drags nothing, nor does one on a card of the sidebar's
 * lists, which has no strip.
 *
 * A drag is made of pointer events as the user's would be: a press on the
 * strip, moves over the column aimed at, and a release there. The view is
 * the active tab, so the columns have a place on screen to aim at. Each
 * test writes the note again and opens a view of its own, so none depends
 * on what another did. The statuses are the test's own, put in the settings
 * for the file and put back after it.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault open, with the current build
 *     loaded (the preflight builds it into the vault)
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/views/kanban-drag.test.ts
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { deleteTestFile, readTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { PRELUDE, closeViews, ev, openView, overrideSettings, type HeldSettings } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { DROP_POINT } from '../helpers/drop-point';

const FILE = 'test-int-kanban-drag.md';
const TAG = 'tvkbd';

/** The statuses of the test: the first three are the board's columns. */
const STATUSES = [
    { char: ' ', label: 'Todo', isComplete: false },
    { char: '/', label: 'Doing', isComplete: false },
    { char: 'x', label: 'Done', isComplete: true },
    { char: '?', label: 'Question', isComplete: false },
];

/** A task to do, one doing, and one of a status no column has, all tagged. */
const NOTE = [
    `- [ ] kbd todo #${TAG}`,
    `- [/] kbd doing #${TAG}`,
    `- [?] kbd asked #${TAG}`,
].join('\n') + '\n';

const TAGGED = { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: [TAG] }] };

/** The board of the test: Todo, Doing, Done, then the other column. */
const BOARD = { field: { kind: 'status' }, columns: [{ value: ' ' }, { value: '/' }, { value: 'x' }], other: {}, showValueName: false };

interface Drag {
    /** Whether the card was hidden, and which columns were marked, while over the column aimed at. */
    hidden: boolean;
    marked: (string | null)[];
    ghosts: number;
    /** How many strips the card dragged has. */
    strips: number;
    /** The cards' texts of each column once drawn after the drop, by its status (null: the other column). */
    columns: { value: string | null; cards: string[] }[];
    /** What was under the points, for the failure message. */
    seen: unknown;
}

/**
 * Drag the card whose text holds `name`, in the view `view`, to the column
 * of `to` (null: the other column), pressing `on`: the strip, or the card's
 * body. The card is the board's, or with `from` 'sidebar' one of a list of
 * the sidebar, the view wide enough that the sidebar stands beside the
 * board. Read the board once it is drawn after the drop. Throws before the
 * press when the middle of the column is covered by something else
 * (`pointIn`), as a drop there would be on that thing.
 */
function drag(view: string, name: string, to: string | null, on: 'strip' | 'body' = 'strip', from: 'board' | 'sidebar' = 'board'): Drag {
    return ev<Drag>(`(async () => {
        ${PRELUDE}
        ${UNTIL}
        ${DROP_POINT}
        const el = V(${JSON.stringify(view)}).contentEl;
        if (${JSON.stringify(from)} === 'sidebar') {
            // The board's four columns need 1040px beside the panel's 301.
            el.style.width = '1400px';
            await wait(300);
        }
        const columnOf = (v) => [...el.querySelectorAll('.kanban-board__column')]
            .find(c => v === null ? 'boardOther' in c.dataset : c.dataset.boardValue === v);
        const cardsIn = ${JSON.stringify(from)} === 'sidebar' ? '.tv-sidebar__panel .pinned-list .task-card' : '.kanban-board .task-card';
        const card = [...el.querySelectorAll(cardsIn)]
            .find(c => (c.querySelector('.task-card__content')?.textContent ?? '').includes(${JSON.stringify(name)}));
        if (!card) throw new Error('no card ' + ${JSON.stringify(name)});
        const column = columnOf(${JSON.stringify(to)});
        if (!column) throw new Error('no column ' + ${JSON.stringify(to)});
        const pressed = ${JSON.stringify(on)} === 'strip'
            ? card.querySelector('.task-card__handle--move-right .task-card__handle-btn')
            : card.querySelector('.task-card__content');
        if (!pressed) throw new Error('nothing to press on ' + card.className);
        const center = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
        const fire = (type, target, p) => target.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, composed: true, clientX: p.x, clientY: p.y,
            pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
        }));
        const from = center(pressed);
        const target = center(column);
        const hit = (p) => document.elementFromPoint(p.x, p.y)?.className ?? null;
        const seen = { from, target, pressed: hit(from), drop: hit(target) };
        pointIn(column, target);
        fire('pointerdown', pressed, from);
        const steps = 6;
        for (let i = 1; i <= steps; i++) {
            fire('pointermove', document, { x: from.x + (target.x - from.x) * i / steps, y: from.y + (target.y - from.y) * i / steps });
            await wait(30);
        }
        const hidden = card.classList.contains('is-drag-hidden');
        const marked = [...el.querySelectorAll('.kanban-board__column.drag-over')].map(c => c.dataset.boardValue ?? null);
        const ghosts = document.querySelectorAll('.task-card--ghost').length;
        fire('pointerup', document, target);
        // The drag is over once the ghost is gone and no card is hidden: shown again with nothing written, or drawn in its new column after a write.
        await until(() => !document.querySelector('.task-card--ghost')
            && !el.querySelector('.kanban-board .task-card.is-drag-hidden, .kanban-board .task-card.is-dragging'),
            5000, () => 'ghosts ' + document.querySelectorAll('.task-card--ghost').length + ', cards '
                + [...el.querySelectorAll('.kanban-board .task-card')].map(c => c.className).join(' | '));
        const columns = [...el.querySelectorAll('.kanban-board__column')].map(c => ({
            value: c.dataset.boardValue ?? null,
            cards: [...c.querySelectorAll('.kanban-board__column-body > .task-card:not(.is-drag-hidden)')]
                .map(k => k.querySelector('.task-card__content')?.textContent?.trim() ?? ''),
        }));
        const strips = card.querySelectorAll(':scope > .task-card__handle--move-right').length;
        el.style.width = '';
        return JSON.stringify({ hidden, marked, ghosts, strips, columns, seen });
    })()`);
}

/** The cards of the column of `value` (null: the other column) that hold `name`. */
const holding = (d: Drag, value: string | null, name: string) =>
    (d.columns.find(c => c.value === value)?.cards ?? []).filter(text => text.includes(name)).length;

let held: HeldSettings<'statusDefinitions'>;

beforeAll(() => {
    held = overrideSettings({ statusDefinitions: STATUSES });
});

beforeEach(async () => {
    await writeIndexedTestFile(FILE, NOTE);
});

afterAll(async () => {
    await closeViews();
    held.restore();
    deleteTestFile(FILE);
    await waitForFileDeindexed(FILE);
});

describe("A Kanban card dragged by its strip", () => {
    it("to another status's column is given that status, and shows in that column", () => {
        openView('kbd-move', 'kanban-view', { filterState: TAGGED, board: BOARD });

        const d = drag('kbd-move', 'kbd todo', '/');

        expect(d.hidden, JSON.stringify(d.seen)).toBe(true);
        expect(d.marked).toEqual(['/']);
        expect(d.ghosts).toBe(1);
        expect(readTestFile(FILE)).toContain(`- [/] kbd todo #${TAG}`);
        expect(holding(d, '/', 'kbd todo')).toBe(1);
        expect(holding(d, ' ', 'kbd todo')).toBe(0);
    });

    it("from the other column to a status's column is given that status", () => {
        openView('kbd-other', 'kanban-view', { filterState: TAGGED, board: BOARD });

        const d = drag('kbd-other', 'kbd asked', ' ');

        expect(readTestFile(FILE)).toContain(`- [ ] kbd asked #${TAG}`);
        expect(holding(d, ' ', 'kbd asked')).toBe(1);
    });

    it('to the other column writes nothing, the column not marked, and the card stays where it was', () => {
        openView('kbd-to-other', 'kanban-view', { filterState: TAGGED, board: BOARD });

        const d = drag('kbd-to-other', 'kbd doing', null);

        expect(d.hidden, JSON.stringify(d.seen)).toBe(true);
        expect(d.marked).toEqual([]);
        expect(readTestFile(FILE)).toBe(NOTE);
        expect(holding(d, '/', 'kbd doing')).toBe(1);
    });
});

describe('A press on a Kanban card\'s body', () => {
    it('drags nothing: no ghost, nothing written', () => {
        openView('kbd-body', 'kanban-view', { filterState: TAGGED, board: BOARD });

        const d = drag('kbd-body', 'kbd todo', '/', 'body');

        expect(d.hidden).toBe(false);
        expect(d.ghosts).toBe(0);
        expect(readTestFile(FILE)).toBe(NOTE);
        expect(holding(d, ' ', 'kbd todo')).toBe(1);
    });
});

describe("A card of Kanban's sidebar", () => {
    it('has no strip, and a press on it dragged over a column drags nothing: no ghost, nothing written', () => {
        const sidebar = [{
            id: 'kbd-sb-todo', name: 'To do', applyViewFilter: false,
            filterState: { logic: 'and', filters: [
                { property: 'tag', operator: 'includes', value: [TAG] },
                { property: 'status', operator: 'includes', value: [' '] },
            ] },
        }];
        openView('kbd-sidebar', 'kanban-view', { filterState: TAGGED, board: BOARD, sidebar });

        const d = drag('kbd-sidebar', 'kbd todo', '/', 'body', 'sidebar');

        expect(d.strips).toBe(0);
        expect(d.hidden).toBe(false);
        expect(d.ghosts).toBe(0);
        expect(d.marked).toEqual([]);
        expect(readTestFile(FILE)).toBe(NOTE);
        expect(holding(d, ' ', 'kbd todo')).toBe(1);
    });
});
