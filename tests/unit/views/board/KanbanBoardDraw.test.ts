import { describe, expect, it, vi } from 'vitest';
import { KanbanBoard } from '../../../../src/views/board/KanbanBoard';
import type { CardReconciler } from '../../../../src/views/sharedUI/CardReconciler';
import { DEFAULT_SETTINGS, type BoardConfig, type DisplayTask } from '../../../../src/types';
import { FakeEl } from '../../helpers/cardDom';
import { makeTask } from '../../helpers/makeTask';

/**
 * A board draws each card with the strip it is moved by, but a read-only
 * task's, and tells those listening once it is drawn, until they stop.
 */

const BOARD: BoardConfig = { field: { kind: 'status' }, columns: [{ value: ' ' }, { value: 'x' }], other: {}, showValueName: false };

function board(tasks: DisplayTask[]) {
    const settings = { ...DEFAULT_SETTINGS };
    const deps = {
        plugin: { settings, app: { keymap: {} } },
        // The first column holds the tasks, the others none.
        readService: { getFilteredTasks: vi.fn().mockReturnValueOnce(tasks).mockReturnValue([]) },
        taskRenderer: { render: vi.fn() },
    };
    const host = { board: () => BOARD, filter: () => undefined, writeBoard: vi.fn() };
    return new KanbanBoard(deps as never, host);
}

const draw = (b: KanbanBoard) => {
    const container = new FakeEl('div', 'kanban-view');
    b.draw(container as unknown as HTMLElement, null as unknown as CardReconciler);
    return container;
};

describe('KanbanBoard.draw', () => {
    it('gives each card the strip it is moved by, but a read-only task\'s', () => {
        const container = draw(board([
            makeTask({ id: 'w', statusChar: ' ' }) as DisplayTask,
            makeTask({ id: 'r', statusChar: ' ', isReadOnly: true }) as DisplayTask,
        ]));

        const cards = container.querySelectorAll('.kanban-board__column-body > .task-card');
        expect(cards.map(card => card.querySelectorAll(':scope > .task-card__handle--move-right').length)).toEqual([1, 0]);
    });

    it('tells those listening once drawn, until they stop', () => {
        const b = board([]);
        const heard = vi.fn();
        const stop = b.onDrawn(heard);

        draw(b);
        expect(heard).toHaveBeenCalledTimes(1);

        stop();
        draw(b);
        expect(heard).toHaveBeenCalledTimes(1);
    });
});
