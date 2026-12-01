import { describe, expect, it, vi } from 'vitest';
import { KanbanBoard } from '../../../../src/views/board/KanbanBoard';
import type { CardReconciler } from '../../../../src/views/sharedUI/CardReconciler';
import { DEFAULT_SETTINGS, type BoardConfig } from '../../../../src/types';
import { FakeEl } from '../../helpers/cardDom';

/**
 * How wide a board needs to be: each column it shows at 250px, 8px between
 * two, 8px of padding each side. A hidden column is not counted; the other
 * column is, while it is not hidden, though it holds no task and is not
 * drawn. The board is drawn by the same widths.
 */

function boardOf(config: BoardConfig) {
    const deps = {
        plugin: { settings: { ...DEFAULT_SETTINGS }, app: { keymap: {} } },
        // No column holds a task, so the other column is not drawn.
        readService: { getFilteredTasks: vi.fn().mockReturnValue([]) },
        taskRenderer: { render: vi.fn() },
    };
    return new KanbanBoard(deps as never, { board: () => config, filter: () => undefined, writeBoard: vi.fn() });
}

const columns = (values: string[], hidden: string[] = []) =>
    values.map(value => hidden.includes(value) ? { value, hidden: true } : { value });

describe('KanbanBoard.minWidth', () => {
    it('counts each column shown and the other column, which holds no task and is not drawn', () => {
        const board = boardOf({ field: { kind: 'status' }, columns: columns([' ', '/', 'x']), other: {}, showValueName: false });
        expect(board.minWidth()).toBe(4 * 250 + 3 * 8 + 2 * 8);

        const container = new FakeEl('div', 'kanban-view');
        board.draw(container as unknown as HTMLElement, null as unknown as CardReconciler);
        expect(container.querySelectorAll('.kanban-board__column')).toHaveLength(3);
    });

    it('counts no hidden column, nor the other column once hidden', () => {
        const hiddenColumn = boardOf({ field: { kind: 'status' }, columns: columns([' ', '/', 'x'], ['/']), other: {}, showValueName: false });
        expect(hiddenColumn.minWidth()).toBe(3 * 250 + 2 * 8 + 2 * 8);

        const hiddenOther = boardOf({ field: { kind: 'status' }, columns: columns([' ', '/', 'x']), other: { hidden: true }, showValueName: false });
        expect(hiddenOther.minWidth()).toBe(3 * 250 + 2 * 8 + 2 * 8);
    });

    it('is the padding alone for a board with every column hidden', () => {
        const board = boardOf({ field: { kind: 'status' }, columns: columns([' '], [' ']), other: { hidden: true }, showValueName: false });
        expect(board.minWidth()).toBe(2 * 8);
    });

    it('draws the board by the widths it counts with', () => {
        const board = boardOf({ field: { kind: 'status' }, columns: columns([' ']), other: {}, showValueName: false });
        const container = new FakeEl('div', 'kanban-view');
        board.draw(container as unknown as HTMLElement, null as unknown as CardReconciler);
        const root = container.querySelector('.kanban-board') as unknown as FakeEl;
        expect(Object.fromEntries(root.styles)).toEqual({
            '--kanban-board-column-width': '250px',
            '--kanban-board-gap': '8px',
            '--kanban-board-padding': '8px',
        });
    });
});
