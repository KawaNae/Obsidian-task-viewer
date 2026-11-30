/**
 * What a board needs to know of the field it splits its tasks by, one
 * definition per kind of field (`BoardField`). A field added is added here
 * and in the type: the codec, the columns and the board read a field only
 * through its definition.
 */

import type { BoardField, TaskViewerSettings } from '../../types';
import type { FilterCondition } from '../filter/FilterTypes';
import { statusName } from '../../constants/statusOptions';

export interface BoardFieldDef {
    /** The values the settings offer, in their order: the first ones are a new board's columns. */
    choices(settings: TaskViewerSettings): string[];
    /** Whether `value` is one a task's field can have. */
    takes(value: string): boolean;
    /** The tasks whose value is one of `values` (`includes`), or none of them (`excludes`). */
    condition(operator: 'includes' | 'excludes', values: readonly string[]): FilterCondition;
    /** The name of `value`, a column's; a value the settings do not name is shown as it is written. */
    name(value: string, settings: TaskViewerSettings): string;
    /** The field of a card's top right that says a task's value (`TopRightFieldResolver`). */
    topRightField: string;
}

const STATUS: BoardFieldDef = {
    choices: (settings) => settings.statusDefinitions.map(d => d.char),
    // A status is the one character between a checkbox's brackets.
    takes: (value) => [...value].length === 1,
    condition: (operator, values) => ({ property: 'status', operator, value: values }),
    name: (value, settings) => statusName(value, settings.statusDefinitions),
    topRightField: 'status',
};

const DEFS: { readonly [K in BoardField['kind']]: BoardFieldDef } = {
    status: STATUS,
};

/** The definition of `field`. */
export function boardFieldDef(field: BoardField): BoardFieldDef {
    return DEFS[field.kind];
}

/** The field `raw` names, or undefined when it names no kind known here. */
export function readBoardField(raw: unknown): BoardField | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const { kind } = raw as Record<string, unknown>;
    return typeof kind === 'string' && Object.hasOwn(DEFS, kind)
        ? { kind: kind as BoardField['kind'] }
        : undefined;
}
