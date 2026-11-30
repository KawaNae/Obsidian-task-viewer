/**
 * A board's columns as values: which board is drawn when none is stored,
 * which columns it shows and the tasks each asks for, and the edits that
 * make a new board of one. Every place that changes a board (a column's
 * menu, the board's settings) writes what an edit here gives back.
 */

import type { BoardColumnLook, BoardConfig, TaskViewerSettings, TopRightConfig } from '../../types';
import { allOf, type FilterState } from '../filter/FilterTypes';
import type { ListQuery } from '../filter/PinnedListQuery';
import { boardFieldDef } from './BoardFields';

/** How many of the field's first values a board stored by no one makes columns of. */
export const DEFAULT_COLUMN_COUNT = 3;

/** A column of a board: the column of a value, or the other column. */
export type BoardLaneId = { kind: 'value'; value: string } | { kind: 'other' };

/** A column shown, with the tasks it asks for. */
export interface BoardLane {
    id: BoardLaneId;
    /** The column as one text, unique on its board: the key of its page and its scroll. */
    key: string;
    look: BoardColumnLook;
    /** The board's filter and the column's condition, in the column's order. */
    query: ListQuery;
}

/**
 * The board drawn: `stored`, or with none stored the status's first values
 * the settings name, one column each, none hidden. It is stored only once a
 * column is changed, so until then it follows the settings' list.
 */
export function resolveBoard(stored: BoardConfig | undefined, settings: TaskViewerSettings): BoardConfig {
    return stored ?? defaultBoard(settings);
}

function defaultBoard(settings: TaskViewerSettings): BoardConfig {
    const field = { kind: 'status' } as const;
    const def = boardFieldDef(field);
    // The settings may hold a row with no character yet, or one twice.
    const values = [...new Set(def.choices(settings).filter(v => def.takes(v)))];
    return {
        field,
        columns: values.slice(0, DEFAULT_COLUMN_COUNT).map(value => ({ value })),
        other: {},
        showValueName: false,
    };
}

/** The text of a column, unique on its board. */
export function laneKey(id: BoardLaneId): string {
    return id.kind === 'other' ? 'other' : `value:${id.value}`;
}

/**
 * The columns `board` shows under `filter`, in order, the other column
 * last. A column asks for the tasks `filter` passes whose value is its
 * own; the other column for those whose value no column has, a hidden
 * column's counted, so a hidden column's tasks show nowhere.
 */
export function boardLanes(board: BoardConfig, filter: FilterState | undefined): BoardLane[] {
    const def = boardFieldDef(board.field);
    const ask = (condition: FilterState, look: BoardColumnLook): ListQuery => {
        const query = filter ? allOf(filter, condition) : condition;
        return look.sortState ? { filter: query, sort: look.sortState } : { filter: query };
    };
    const lanes: BoardLane[] = [];
    for (const column of board.columns) {
        if (column.hidden) continue;
        const id: BoardLaneId = { kind: 'value', value: column.value };
        const condition: FilterState = { filters: [def.condition('includes', [column.value])], logic: 'and' };
        lanes.push({ id, key: laneKey(id), look: column, query: ask(condition, column) });
    }
    if (!board.other.hidden) {
        const id: BoardLaneId = { kind: 'other' };
        // With no column, the condition names no value and constrains nothing.
        const condition: FilterState = { filters: [def.condition('excludes', board.columns.map(c => c.value))], logic: 'and' };
        lanes.push({ id, key: laneKey(id), look: board.other, query: ask(condition, board.other) });
    }
    return lanes;
}

/** What a card of `board` says at its top right: its value's name when the board names them, else nothing. */
export function boardTopRight(board: BoardConfig): TopRightConfig | undefined {
    if (!board.showValueName) return undefined;
    return { fields: [boardFieldDef(board.field).topRightField], separator: '' };
}

/** `board` with the look of the column `id` changed by `patch`; a key set to undefined is taken out. */
export function withLook(board: BoardConfig, id: BoardLaneId, patch: Partial<BoardColumnLook>): BoardConfig {
    const changed = <L extends BoardColumnLook>(look: L): L => {
        const next = { ...look, ...patch };
        for (const key of Object.keys(patch) as (keyof BoardColumnLook)[]) {
            if (next[key] === undefined) delete next[key];
        }
        return next;
    };
    if (id.kind === 'other') return { ...board, other: changed(board.other) };
    return { ...board, columns: board.columns.map(c => c.value === id.value ? changed(c) : c) };
}

/** `board` without the column of `value`: its tasks go to the other column. */
export function withoutColumn(board: BoardConfig, value: string): BoardConfig {
    return { ...board, columns: board.columns.filter(c => c.value !== value) };
}
