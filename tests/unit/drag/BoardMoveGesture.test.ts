import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/interaction/drag/ghost/GhostRenderer', () => ({
    GhostRenderer: class {
        render = vi.fn();
        clear = vi.fn();
    },
}));

import { BoardMoveGesture, dropValue, writeDrop } from '../../../src/interaction/drag/board/BoardMoveGesture';
import type { BoardDragContext } from '../../../src/interaction/drag/board/BoardDragContext';
import { boardFieldDef } from '../../../src/services/board/BoardFields';
import { columnAt, markColumn } from '../../../src/views/board/BoardColumnMark';
import type { BoardLaneId } from '../../../src/services/board/BoardColumns';
import type { Task } from '../../../src/types';
import { FakeEl } from '../helpers/cardDom';
import { makeTask } from '../helpers/makeTask';

/**
 * A board's card dragged by its handle: dropped on a value's column other
 * than its own, the task is given the column's value, written once, and the
 * card left hidden for the draw that follows; dropped on the other column,
 * on its own column or off the board, or let go before it moved, nothing is
 * written and the card is shown again where it was.
 */

const value = (v: string): BoardLaneId => ({ kind: 'value', value: v });
const OTHER: BoardLaneId = { kind: 'other' };

describe('dropValue', () => {
    it('is the value of a value\'s column other than the card\'s own', () => {
        expect(dropValue(value(' '), value('x'))).toBe('x');
        expect(dropValue(OTHER, value('x'))).toBe('x');
    });

    it('is none on the other column, on the card\'s own column and off the board', () => {
        expect(dropValue(value(' '), OTHER)).toBeNull();
        expect(dropValue(OTHER, OTHER)).toBeNull();
        expect(dropValue(value(' '), value(' '))).toBeNull();
        expect(dropValue(value(' '), null)).toBeNull();
    });
});

describe('columnAt', () => {
    it('reads the column an element is in, a value\'s or the other, and none outside a column', () => {
        const root = new FakeEl('div', 'kanban-board');
        const a = root.createDiv('kanban-board__column');
        markColumn(a as unknown as HTMLElement, value('/'));
        const b = root.createDiv('kanban-board__column');
        markColumn(b as unknown as HTMLElement, OTHER);
        const inA = a.createDiv('kanban-board__column-body').createDiv('task-card');

        expect(columnAt(inA as unknown as Element)).toEqual({ column: a, id: value('/') });
        expect(columnAt(b as unknown as Element)).toEqual({ column: b, id: OTHER });
        expect(columnAt(root as unknown as Element)).toBeNull();
    });
});

type Rect = { left: number; right: number; top: number; bottom: number };

/** Let `el` stand over `rect` and scroll from 0 to 1000 along both axes. */
function scrollable(el: FakeEl, rect: Rect): FakeEl & { scrollLeft: number; scrollTop: number } {
    let left = 0;
    let top = 0;
    return Object.defineProperties(el, {
        getBoundingClientRect: { value: () => rect },
        scrollLeft: { get: () => left, set: (v: number) => { left = Math.max(0, Math.min(1000, v)); } },
        scrollTop: { get: () => top, set: (v: number) => { top = Math.max(0, Math.min(1000, v)); } },
    }) as FakeEl & { scrollLeft: number; scrollTop: number };
}

/**
 * The columns of the board, side by side, 100px each: Todo, Done, the other
 * column, 400px high, the board as wide as they are. `redraw` draws the
 * board anew as a board is drawn: a new element and new columns, the card
 * kept and moved to the column of its task's value, what marked it taken.
 */
function rig(opts: { task?: Task; inIndex?: Task; written?: boolean | Promise<boolean>; from?: 'todo' | 'other' } = {}) {
    const task = opts.task ?? makeTask({ id: 'a', statusChar: ' ' });
    const container = new FakeEl('div', 'kanban-view');
    const outside = container.createDiv('view-toolbar');
    // What is under a point: a column's body by its 100px, the toolbar past them.
    const doc = {
        defaultView: globalThis,
        elementFromPoint: (x: number) => (x < 300 ? board.columns[Math.floor(x / 100)].body : outside),
    };
    const draw = () => {
        const root = scrollable(container.createDiv('kanban-board'), { left: 0, right: 300, top: 0, bottom: 400 });
        Object.defineProperty(root, 'ownerDocument', { value: doc });
        const columns = [value(' '), value('x'), OTHER].map((id, i) => {
            const column = root.createDiv('kanban-board__column');
            markColumn(column as unknown as HTMLElement, id);
            const body = column.createDiv('kanban-board__column-body');
            scrollable(body, { left: i * 100, right: (i + 1) * 100, top: 0, bottom: 400 });
            return { column, body };
        });
        return { root, columns };
    };
    let board = draw();
    const [todo, done, other] = board.columns;
    const card = (opts.from === 'other' ? other : todo).body.createDiv('task-card');
    const drawn = new Set<() => void>();
    const redraw = (column: number) => {
        board.root.remove();
        board = draw();
        board.columns[column].body.appendChild(card);
        card.classList.remove('is-dragging', 'is-drag-hidden');
        for (const listener of [...drawn]) listener();
        return board;
    };
    const updateTask = vi.fn(async () => ({ written: await (opts.written ?? true) }));
    const context = {
        container,
        index: { getTask: (id: string) => (id === task.id ? (opts.inIndex ?? task) : undefined) },
        operations: { updateTask },
        root: () => board.root,
        onDrawn: (listener: () => void) => {
            drawn.add(listener);
            return () => drawn.delete(listener);
        },
        field: () => boardFieldDef({ kind: 'status' }),
    } as unknown as BoardDragContext;
    const gesture = new BoardMoveGesture();
    const at = (x: number, y = 200) => ({ clientX: x, clientY: y }) as PointerEvent;
    const drag = async (...xs: number[]) => {
        gesture.onDown(at(xs[0]), task, card as unknown as HTMLElement, context);
        for (const x of xs.slice(1, -1)) gesture.onMove(at(x), context);
        await gesture.onUp(at(xs[xs.length - 1]), context);
    };
    return { task, card, todo, done, other, root: board.root, gesture, context, updateTask, at, drag, redraw, drawn };
}

describe('BoardMoveGesture', () => {
    beforeEach(() => vi.clearAllMocks());

    it('hides the card once moved and marks the value\'s column under the pointer', () => {
        const { card, done, other, gesture, context, at, task } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        gesture.onMove(at(52), context);
        expect(card.classes.has('is-drag-hidden')).toBe(false);

        gesture.onMove(at(150), context);
        expect(card.classes.has('is-drag-hidden')).toBe(true);
        expect(done.column.classes.has('drag-over')).toBe(true);

        gesture.onMove(at(250), context);
        expect(done.column.classes.has('drag-over')).toBe(false);
        expect(other.column.classes.has('drag-over')).toBe(false);
    });

    it('marks neither the card\'s own column nor the other column', () => {
        const { card, todo, other, gesture, context, at, task } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        gesture.onMove(at(80), context);
        expect(todo.column.classes.has('drag-over')).toBe(false);
        gesture.onMove(at(250), context);
        expect(other.column.classes.has('drag-over')).toBe(false);
    });

    it('hides the card again at a move after a draw took its mark', () => {
        const { card, gesture, context, at, task } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        gesture.onMove(at(150), context);
        card.classList.remove('is-drag-hidden');
        gesture.onMove(at(160), context);

        expect(card.classes.has('is-drag-hidden')).toBe(true);
    });

    it('marks again, at a draw while the pointer rests, the card hidden and the column under it drawn now', () => {
        const { card, gesture, context, at, task, redraw } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        gesture.onMove(at(150), context);
        const drawn = redraw(0);

        expect(card.classes.has('is-drag-hidden')).toBe(true);
        expect(card.classes.has('is-dragging')).toBe(true);
        expect(drawn.columns[1].column.classes.has('drag-over')).toBe(true);
        gesture.onCancel();
    });

    it('marks the card as dragged again at a draw before it moved, and hides it not', () => {
        const { card, gesture, context, at, task, redraw } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        const drawn = redraw(0);

        expect(card.classes.has('is-dragging')).toBe(true);
        expect(card.classes.has('is-drag-hidden')).toBe(false);
        expect(drawn.columns.some(c => c.column.classes.has('drag-over'))).toBe(false);
        gesture.onCancel();
    });

    it('marks nothing at a draw once let go', async () => {
        const { card, drag, redraw, drawn } = rig();

        await drag(50, 250, 250);
        const after = redraw(0);

        expect(drawn.size).toBe(0);
        expect(card.classes.size).toBe(1);
        expect(after.columns.some(c => c.column.classes.has('drag-over'))).toBe(false);
    });

    describe('near an edge of the board', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('scrolls the board, and after a draw the board drawn now, the pointer resting', () => {
            const { card, root, gesture, context, at, task, redraw } = rig();

            gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
            gesture.onMove(at(280), context);
            vi.advanceTimersByTime(50);
            expect(root.scrollLeft).toBeGreaterThan(0);

            const drawn = redraw(0);
            const before = root.scrollLeft;
            vi.advanceTimersByTime(50);

            expect(drawn.root.scrollLeft).toBeGreaterThan(0);
            expect(root.scrollLeft).toBe(before);
            gesture.onCancel();
        });

        it('stops the scroll as the card is let go, before the write has answered', async () => {
            let answer!: (written: boolean) => void;
            const { card, root, gesture, context, at, task, updateTask } = rig({ written: new Promise<boolean>(r => { answer = r; }) });

            gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
            gesture.onMove(at(150), context);
            gesture.onMove(at(280), context);
            const up = gesture.onUp(at(150), context);
            const at0 = root.scrollLeft;
            vi.advanceTimersByTime(100);

            expect(updateTask).toHaveBeenCalledTimes(1);
            expect(root.scrollLeft).toBe(at0);
            expect(vi.getTimerCount()).toBe(0);
            answer(true);
            await up;
        });

        it('stops the scroll when the drag ends without a drop', () => {
            const { card, root, gesture, context, at, task } = rig();

            gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
            gesture.onMove(at(280), context);
            vi.advanceTimersByTime(50);
            gesture.onCancel();
            const at0 = root.scrollLeft;
            vi.advanceTimersByTime(100);

            expect(root.scrollLeft).toBe(at0);
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    it('writes the column\'s value once, dropped on another value\'s column, and leaves the card hidden for the draw', async () => {
        const { task, card, done, updateTask, drag } = rig();

        await drag(50, 150, 150);

        expect(updateTask).toHaveBeenCalledTimes(1);
        expect(updateTask).toHaveBeenCalledWith(task.id, { statusChar: 'x' });
        expect(card.classes.has('is-drag-hidden')).toBe(true);
        expect(card.classes.has('is-dragging')).toBe(false);
        expect(done.column.classes.has('drag-over')).toBe(false);
    });

    it('writes a card of the other column dropped on a value\'s column', async () => {
        const { task, updateTask, drag } = rig({ task: makeTask({ id: 'a', statusChar: '?' }), from: 'other' });

        await drag(250, 150, 50);

        expect(updateTask).toHaveBeenCalledWith(task.id, { statusChar: ' ' });
    });

    it.each([
        ['the other column', 250],
        ['the card\'s own column', 80],
        ['off the board', 350],
    ])('writes nothing dropped on %s, and shows the card again', async (_where, x) => {
        const { card, updateTask, drag } = rig();

        await drag(50, 150, x, x);

        expect(updateTask).not.toHaveBeenCalled();
        expect(card.classes.has('is-drag-hidden')).toBe(false);
        expect(card.classes.has('is-dragging')).toBe(false);
    });

    it('writes nothing when let go before it moved', async () => {
        const { card, updateTask, drag } = rig();

        await drag(50, 52);

        expect(updateTask).not.toHaveBeenCalled();
        expect(card.classes.size).toBe(1);
    });

    it('shows the card again where it was when the write is refused', async () => {
        const { card, updateTask, drag } = rig({ written: false });

        await drag(50, 150, 150);

        expect(updateTask).toHaveBeenCalledTimes(1);
        expect(card.classes.has('is-drag-hidden')).toBe(false);
    });

    it('shows the card again, ended without a drop', () => {
        const { card, done, gesture, context, at, task } = rig();

        gesture.onDown(at(50), task, card as unknown as HTMLElement, context);
        gesture.onMove(at(150), context);
        gesture.onCancel();

        expect(card.classes.has('is-drag-hidden')).toBe(false);
        expect(done.column.classes.has('drag-over')).toBe(false);
    });
});

describe('writeDrop', () => {
    it('writes nothing when the index\'s copy of the task holds the value already', async () => {
        const { task, context, updateTask } = rig({ inIndex: makeTask({ id: 'a', statusChar: 'x' }) });

        expect(await writeDrop(context, task, 'x')).toBe(false);
        expect(updateTask).not.toHaveBeenCalled();
    });

    it('writes the field\'s value through updateTask, and says whether it was written', async () => {
        const { task, context, updateTask } = rig({ written: false });

        expect(await writeDrop(context, task, '/')).toBe(false);
        expect(updateTask).toHaveBeenCalledWith(task.id, { statusChar: '/' });
    });
});
