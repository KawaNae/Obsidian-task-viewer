/**
 * A board's columns as values: which board is drawn when none is stored,
 * which columns it shows and the tasks each asks for, and the edits that
 * make a new board of one. Every place that changes a board (a column's
 * menu, the board's settings) writes what an edit here gives back.
 */

import type { BoardColumn, BoardColumnLook, BoardConfig, BoardField, TaskViewerSettings, TopRightConfig } from '../../types';
import { allOf, type FilterState } from '../filter/FilterTypes';
import type { ListQuery } from '../filter/PinnedListQuery';
import { laySeeds, seedOfFilter, type FilterSeed } from '../filter/FilterSeed';
import type { DraftWants } from '../data/TaskDraft';
import type { WindowContext } from '../../utils/DayWindow';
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
    /** The column's condition alone: the tasks of its value, or for the other column of no column's value. */
    condition: FilterState;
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
    return {
        field,
        columns: offered(field, settings).slice(0, DEFAULT_COLUMN_COUNT).map(value => ({ value })),
        other: {},
        showValueName: false,
    };
}

/** The values the settings offer for `field` that a column can have, each once, in the settings' order. */
function offered(field: BoardField, settings: TaskViewerSettings): string[] {
    const def = boardFieldDef(field);
    // The settings may hold a row with no character yet, or one twice.
    return [...new Set(def.choices(settings).filter(v => def.takes(v)))];
}

/** A value a board may make a column of, and its column while it is one. */
export interface BoardChoice {
    value: string;
    column?: BoardColumn;
}

/**
 * The values `board` may make columns of: its columns, in their order, then
 * the values the settings offer that no column has, in the settings' order.
 * A column of a value the settings no longer name is among them, as a column.
 */
export function boardChoices(board: BoardConfig, settings: TaskViewerSettings): BoardChoice[] {
    const held = new Set(board.columns.map(c => c.value));
    return [
        ...board.columns.map(column => ({ value: column.value, column })),
        ...offered(board.field, settings).filter(v => !held.has(v)).map(value => ({ value })),
    ];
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
        lanes.push({ id, key: laneKey(id), look: column, condition, query: ask(condition, column) });
    }
    if (!board.other.hidden) {
        const id: BoardLaneId = { kind: 'other' };
        // With no column, the condition names no value and constrains nothing.
        const condition: FilterState = { filters: [def.condition('excludes', board.columns.map(c => c.value))], logic: 'and' };
        lanes.push({ id, key: laneKey(id), look: board.other, condition, query: ask(condition, board.other) });
    }
    return lanes;
}

/** What a task made in a column opens with, as a list's "+" makes one (`createToMeet`). */
export interface LaneDraft {
    seed: FilterSeed;
    wants: DraftWants | undefined;
}

/**
 * A task made in the column of `lane` under the board's `filter`: its fields
 * may hold what the filter lets them, the column's condition laid over it
 * (`laySeeds`), so the column's value is taken where the filter names
 * another, and the other column, which names none, takes the filter's. It is
 * warned of while it does not meet the filter alone: a task given another
 * column's value shows on the board, in that column.
 */
export function laneDraft(lane: BoardLane, filter: FilterState | undefined, ctx: WindowContext): LaneDraft {
    return {
        seed: laySeeds(seedOfFilter(filter, ctx), seedOfFilter(lane.condition, ctx), ctx),
        wants: filter && { filter, from: 'kanban' },
    };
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

/**
 * `board` with `column` at `at` among its columns, counted with the column
 * of its value taken out: a value made a column, or a column moved with
 * its look. Its tasks leave the other column for it.
 */
export function withColumnAt(board: BoardConfig, column: BoardColumn, at: number): BoardConfig {
    const columns = withoutColumn(board, column.value).columns;
    columns.splice(Math.max(0, Math.min(at, columns.length)), 0, column);
    return { ...board, columns };
}

/** `board` whose cards name their value at their top right, or do not. */
export function withValueName(board: BoardConfig, showValueName: boolean): BoardConfig {
    return { ...board, showValueName };
}
