/**
 * What a board needs to know of the field it splits its tasks by, one kind
 * per member of `BoardField`. A field added is added here and in the type:
 * the codec, the columns and the board read and write a field only through
 * its kind, so a field that holds more than its kind (a property's key)
 * reads and writes that here too.
 */

import type { BoardField, Task, TaskViewerSettings } from '../../types';
import type { FilterCondition } from '../filter/FilterTypes';
import { statusName } from '../../constants/statusOptions';

/** What a board asks of its field. */
export interface BoardFieldDef {
    /**
     * The values the settings offer, in their order: the first ones are a
     * new board's columns. It reads the settings alone; a field whose values
     * are gathered from the tasks needs them handed here too.
     */
    choices(settings: TaskViewerSettings): string[];
    /** Whether `value` is one a task's field can have. */
    takes(value: string): boolean;
    /** The tasks whose value is one of `values` (`includes`), or none of them (`excludes`). */
    condition(operator: 'includes' | 'excludes', values: readonly string[]): FilterCondition;
    /** The name of `value`, a column's; a value the settings do not name is shown as it is written. */
    name(value: string, settings: TaskViewerSettings): string;
    /** The field of a card's top right that says a task's value (`TopRightFieldResolver`). */
    topRightField: string;
    /**
     * What a task dropped on the column of `value` is written: its field
     * made `value`. Null when it holds `value` already, so nothing is written.
     */
    patchFor(task: Task, value: string): Partial<Task> | null;
}

/** A kind of field: how it is read and written, and what a board asks of one. */
interface BoardFieldKind<F extends BoardField> {
    /** The field `obj` holds, its kind aside; undefined, said through `report`, when `obj` makes none. */
    read(obj: Record<string, unknown>, report?: (text: string) => void): F | undefined;
    /** What `field` is written as, its kind aside. */
    write(field: F): Record<string, unknown>;
    /** What a board asks of `field`. */
    def(field: F): BoardFieldDef;
}

const STATUS: BoardFieldDef = {
    choices: (settings) => settings.statusDefinitions.map(d => d.char),
    // A status is the one character between a checkbox's brackets.
    takes: (value) => [...value].length === 1,
    condition: (operator, values) => ({ property: 'status', operator, value: values }),
    name: (value, settings) => statusName(value, settings.statusDefinitions),
    topRightField: 'status',
    patchFor: (task, value) => (task.statusChar === value ? null : { statusChar: value }),
};

const KINDS: { readonly [K in BoardField['kind']]: BoardFieldKind<Extract<BoardField, { kind: K }>> } = {
    status: {
        read: () => ({ kind: 'status' }),
        write: () => ({}),
        def: () => STATUS,
    },
};

function kindOf<F extends BoardField>(field: F): BoardFieldKind<F> {
    return KINDS[field.kind] as BoardFieldKind<F>;
}

/** What a board asks of `field`. */
export function boardFieldDef(field: BoardField): BoardFieldDef {
    return kindOf(field).def(field);
}

/** The field `raw` names, or undefined, said through `report`, when it names none known here. */
export function readBoardField(raw: unknown, report?: (text: string) => void): BoardField | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        report?.('field: missing');
        return undefined;
    }
    const obj = raw as Record<string, unknown>;
    const { kind } = obj;
    if (typeof kind !== 'string' || !Object.hasOwn(KINDS, kind)) {
        report?.(`field: ${typeof kind === 'string' ? `kind "${kind}" is not known` : 'missing'}`);
        return undefined;
    }
    return KINDS[kind as BoardField['kind']].read(obj, report);
}

/** What `field` is written as: its kind and what it holds besides. */
export function writeBoardField(field: BoardField): Record<string, unknown> {
    return { kind: field.kind, ...kindOf(field).write(field) };
}
