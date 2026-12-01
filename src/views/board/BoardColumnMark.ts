import type { BoardLaneId } from '../../services/board/BoardColumns';

/** The class of a board's column (`KanbanBoard`). */
export const BOARD_COLUMN_CLASS = 'kanban-board__column';

/** The class of a column's body, which holds its cards and scrolls down. */
export const BOARD_COLUMN_BODY_CLASS = 'kanban-board__column-body';

/** A column of a board as drawn, and the column it is. */
export interface ColumnAt {
    column: HTMLElement;
    id: BoardLaneId;
}

/**
 * Mark `column` as the column of `id`: a value's column holds its value in
 * `data-board-value`, the other column carries `data-board-other`. What is
 * read of a column drawn (a drag's drop) is read back by {@link columnAt}.
 */
export function markColumn(column: HTMLElement, id: BoardLaneId): void {
    if (id.kind === 'value') column.dataset.boardValue = id.value;
    else column.dataset.boardOther = '';
}

/** The column `el` is in, and which it is; null when it is in none. */
export function columnAt(el: Element): ColumnAt | null {
    const column = el.closest<HTMLElement>(`.${BOARD_COLUMN_CLASS}`);
    if (!column) return null;
    const value = column.dataset.boardValue;
    if (value !== undefined) return { column, id: { kind: 'value', value } };
    if (column.dataset.boardOther !== undefined) return { column, id: { kind: 'other' } };
    return null;
}
