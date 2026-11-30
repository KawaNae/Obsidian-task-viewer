import { describe, expect, it, vi } from 'vitest';
import { BoardDragRouter } from '../../../src/interaction/drag/board/BoardDragRouter';
import { BoardMoveGesture } from '../../../src/interaction/drag/board/BoardMoveGesture';
import type { BoardDragContext } from '../../../src/interaction/drag/board/BoardDragContext';
import type { DragSession } from '../../../src/interaction/drag/DragSession';
import { holdCard } from '../../../src/views/taskcard/CardHold';
import { markColumn } from '../../../src/views/board/BoardColumnMark';
import type { DisplayTask, Task } from '../../../src/types';
import { FakeEl } from '../helpers/cardDom';
import { makeTask } from '../helpers/makeTask';

/**
 * A press on a board: on the handle of a card of the board it starts the
 * card's drag, unless the task is read-only; on the card's body, on a card
 * that is not the board's (a sidebar's list in the same container), or
 * before the board is drawn, it does nothing.
 */

function cardIn(parent: FakeEl, task: Task) {
    const card = parent.createDiv('task-card');
    holdCard(card as unknown as HTMLElement, task as DisplayTask, { scope: 'kb', name: task.id }, []);
    const body = card.createDiv('task-card__content');
    const handle = card.createDiv('task-card__handle task-card__handle--move task-card__handle--move-right').createDiv('task-card__handle-btn');
    return { card, body, handle };
}

function rig(task: Task, opts: { drawn?: boolean } = {}) {
    const container = new FakeEl('div', 'kanban-view');
    const root = container.createDiv('kanban-board');
    const column = root.createDiv('kanban-board__column');
    markColumn(column as unknown as HTMLElement, { kind: 'value', value: ' ' });
    const inBoard = cardIn(column.createDiv('kanban-board__column-body'), task);
    const outside = cardIn(container.createDiv('tv-sidebar__frames'), task);
    const start = vi.fn();
    const context = {
        container,
        index: { getTask: (id: string) => (id === task.id ? task : undefined) },
        root: () => (opts.drawn === false ? null : root),
    } as unknown as BoardDragContext;
    const router = new BoardDragRouter(context, { start } as unknown as DragSession<BoardDragContext>);
    const press = (target: FakeEl) => {
        const e = { target, preventDefault: vi.fn() };
        router.handle(e as unknown as PointerEvent);
        return e;
    };
    return { inBoard, outside, start, press };
}

describe('BoardDragRouter', () => {
    it('starts the card\'s drag on a press on its handle', () => {
        const task = makeTask({ id: 'a' });
        const { inBoard, start, press } = rig(task);

        const e = press(inBoard.handle);

        expect(start).toHaveBeenCalledTimes(1);
        const [gesture, , started, card] = start.mock.calls[0];
        expect(gesture).toBeInstanceOf(BoardMoveGesture);
        expect(started).toBe(task);
        expect(card).toBe(inBoard.card);
        expect(e.preventDefault).toHaveBeenCalled();
    });

    it('does nothing on a press on the card\'s body', () => {
        const { inBoard, start, press } = rig(makeTask({ id: 'a' }));

        const e = press(inBoard.body);

        expect(start).not.toHaveBeenCalled();
        expect(e.preventDefault).not.toHaveBeenCalled();
    });

    it('does nothing on a press on a read-only task\'s handle', () => {
        const { inBoard, start, press } = rig(makeTask({ id: 'r', isReadOnly: true }));

        const e = press(inBoard.handle);

        expect(start).not.toHaveBeenCalled();
        expect(e.preventDefault).not.toHaveBeenCalled();
    });

    it('does nothing on a press on the handle of a card that is not the board\'s', () => {
        const { outside, start, press } = rig(makeTask({ id: 'a' }));

        press(outside.handle);

        expect(start).not.toHaveBeenCalled();
    });

    it('does nothing before the board is drawn', () => {
        const { inBoard, start, press } = rig(makeTask({ id: 'a' }), { drawn: false });

        press(inBoard.handle);

        expect(start).not.toHaveBeenCalled();
    });
});
