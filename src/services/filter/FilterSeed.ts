import type { Properties } from '../../types';
import type { DraftGiven, DraftSeed } from '../data/TaskDraft';
import { normalizeColor } from '../../utils/ColorUtils';
import { DateUtils } from '../../utils/DateUtils';
import { daysOfValue, type WindowContext } from '../../utils/DayWindow';
import { PropertyKey } from '../parsing/utils/PropertyKey';
import { PropertyValues } from '../parsing/utils/PropertyValues';
import { TagRule } from '../parsing/utils/TagRule';
import { PropertyMatch } from './PropertyMatch';
import {
    isDateRange, isDateTimeText, isFilterCondition, isPresetValue,
    type DateFilterValue, type FilterCondition, type FilterItem, type FilterState,
} from './FilterTypes';

/**
 * What a task made to meet a filter opens with, worked out of the filter
 * alone: the values the filter names one of, and the note it names one of.
 * Read by whatever makes a task for what a filter shows (a list's "+"), so
 * it knows nothing of where the filter comes from.
 *
 * - `seed`: the values written as the task's own whatever the place gives.
 *   The status, which nothing inherits
 * - `given`: the values the place the task is put in may give already
 *   (`Task.cascadeContext`'s shape): the color, the line style, the tags,
 *   the custom properties and the dates. Where the place gives the same, the
 *   task needs not write it
 * - `notePath`: the note the filter names one of; null where it names none,
 *   or more than one
 */
export interface FilterSeed {
    readonly seed: DraftSeed;
    readonly given: DraftGiven;
    readonly notePath: string | null;
}

/**
 * The values `filter` names one of, and the note (see {@link FilterSeed}).
 *
 * A value is taken from a condition every task the filter shows meets: one
 * of the conditions joined by "and", groups of "and" in groups of "and"
 * read as one, and a group of one item as that item. A group of "or" with
 * more than one item names no one value, and nothing is taken from it. Of
 * those, a condition gives a value where it asks of the task itself, by a
 * positive operator, for one value:
 * - the status, the color, the line style and the note: `includes` of one
 *   value
 * - a tag: `includes` or `equals` of one tag; every such condition's tag is
 *   given
 * - a custom property: `equals` a value a line can hold (one that reads as
 *   no value is none)
 * - the start, the end and the due: `equals` a date, a date and a time, or a
 *   preset that names one day as `ctx` counts it (none without `ctx`). An
 *   end with a time is given only with a start with a time, which a line
 *   writing an end's time needs
 *
 * A field two conditions name different values of is given neither: no
 * one value is named. A custom property named twice is one value where its
 * values are the same as a property's are compared, its key's case and its
 * value's spelling aside; the first condition's key is written. A negative condition, a range, a value set or not,
 * and a parent's condition give nothing.
 */
export function seedOfFilter(filter: FilterState | undefined, ctx?: WindowContext): FilterSeed {
    const named = new Map<string, Named>();
    const clashed = new Set<string>();
    const tags: string[] = [];
    for (const c of filter ? conditionsOf(filter) : []) {
        for (const [slot, value] of picksOf(c, ctx)) {
            if (slot === 'tag') {
                const tag = value as string;
                if (!tags.some(had => TagRule.key(had) === TagRule.key(tag))) tags.push(tag);
                continue;
            }
            const had = named.get(slot);
            // The first condition's spelling is kept: a property's key is written as it first names it.
            if (had === undefined) named.set(slot, value);
            else if (!sameNamed(had, value)) clashed.add(slot);
        }
    }
    const one = <V extends Named>(slot: string): V | undefined => (clashed.has(slot) ? undefined : named.get(slot) as V | undefined);

    const seed: DraftSeed = {};
    const status = one<string>('status');
    if (status !== undefined) seed.statusChar = status;

    const given: DraftGiven = {};
    const color = one<string>('color');
    if (color !== undefined) given.color = color;
    const linestyle = one<string>('linestyle');
    if (linestyle !== undefined) given.linestyle = linestyle;
    if (tags.length > 0) given.tags = tags;
    const start = one<Moment>('start');
    if (start) {
        given.startDate = start.date;
        if (start.time) given.startTime = start.time;
    }
    const end = one<Moment>('end');
    if (end && (!end.time || start?.time)) {
        given.endDate = end.date;
        if (end.time) given.endTime = end.time;
    }
    const due = one<Moment>('due');
    if (due) given.due = DateUtils.joinDateTime(due.date, due.time) ?? due.date;
    const properties: Properties = {};
    for (const slot of named.keys()) {
        if (!slot.startsWith('prop:')) continue;
        const property = one<Properties[string]>(slot);
        if (property) properties[slot.slice('prop:'.length)] = property;
    }
    if (Object.keys(properties).length > 0) given.properties = properties;

    return { seed, given, notePath: one<string>('file') ?? null };
}

/** A value a condition names: a text, a moment, or a custom property. */
type Named = string | Moment | Properties[string];

/** A day, and a time of it where one is named. */
interface Moment {
    readonly date: string;
    readonly time?: string;
}

/** The conditions every task `item` shows meets, as far as they can be read so: "and" read through, a group of one as its item. */
function conditionsOf(item: FilterItem): FilterCondition[] {
    if (isFilterCondition(item)) return [item];
    if (item.logic === 'or' && item.filters.length > 1) return [];
    return item.filters.flatMap(conditionsOf);
}

/** The values `c` names one of, each with the field it is of: none where it names no one value. */
function picksOf(c: FilterCondition, ctx: WindowContext | undefined): [string, Named][] {
    if (c.target === 'parent') return [];
    switch (c.property) {
        case 'status':
        case 'file':
        case 'linestyle':
        case 'color': {
            const value = c.operator === 'includes' ? onlyOf(c.value) : null;
            if (value === null || value === '') return [];
            return [[c.property, c.property === 'color' ? normalizeColor(value) : value]];
        }
        case 'tag': {
            const tag = c.operator === 'includes' || c.operator === 'equals' ? onlyOf(c.value) : null;
            return tag !== null && TagRule.isWord(tag) ? [['tag', tag]] : [];
        }
        case 'property': {
            const key = c.key ?? '';
            if (c.operator !== 'equals' || c.value === undefined || key === '' || PropertyKey.charsNotIn(key).length > 0) return [];
            const value = PropertyMatch.query(c.value);
            if (value.type === 'null') return [];
            return [[`prop:${PropertyKey.fold(key)}`, { key, value }]];
        }
        case 'startDate':
        case 'endDate':
        case 'due': {
            if (c.operator !== 'equals' || c.value === undefined) return [];
            const moment = momentOf(c.value, ctx);
            return moment ? [[c.property === 'startDate' ? 'start' : c.property === 'endDate' ? 'end' : 'due', moment]] : [];
        }
        default:
            return [];
    }
}

/** The one item of `values`; null for none or more than one. */
function onlyOf(values: readonly string[] | undefined): string | null {
    return values?.length === 1 ? values[0] : null;
}

/** The moment `value` names one of: a date, a date and a time, or a preset of one day as `ctx` counts it; none for a range or a preset of more days. */
function momentOf(value: DateFilterValue, ctx: WindowContext | undefined): Moment | null {
    if (isDateRange(value)) return null;
    if (isPresetValue(value)) {
        if (!ctx) return null;
        const { from, to } = daysOfValue(value, ctx);
        return from !== undefined && from === to ? { date: from } : null;
    }
    if (isDateTimeText(value)) return { date: value.slice(0, 10), time: value.slice(11) };
    return DateUtils.isValidDateString(value) ? { date: value } : null;
}

/**
 * Whether `a` and `b`, named of one field, are one value: a custom
 * property's as a property's values are compared (`PropertyValues.same`),
 * whatever its key's case or its value's spelling; else as they are.
 */
function sameNamed(a: Named, b: Named): boolean {
    if (isProperty(a) && isProperty(b)) return PropertyValues.same(a.value, b.value);
    return JSON.stringify(a) === JSON.stringify(b);
}

function isProperty(named: Named): named is Properties[string] {
    return typeof named === 'object' && 'value' in named;
}
