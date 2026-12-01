import type { DisplayTask, PropertyValue, StatusDefinition } from '../../types';
import { PropertyKey } from '../parsing/utils/PropertyKey';
import { TagExtractor } from '../parsing/utils/TagExtractor';
import { TagRule } from '../parsing/utils/TagRule';
import type { FilterContext } from './FilterContext';
import { compileCondition } from './FilterExpr';
import { givenProperties, meetSeeds, seedOfExpr, seedOfFilter, type FilterSeed, type Moment, type Possible } from './FilterSeed';
import type { DateProperty, FilterCondition, FilterState } from './FilterTypes';
import { TaskFilterEngine } from './TaskFilterEngine';

/**
 * What a field's own line is made to say: a value, none (what the field
 * inherits shows through), or no value (`- tv-color::`, `- key::`), which
 * hides what it inherits.
 */
export type FixValue<V> =
    | { readonly kind: 'value'; readonly value: V }
    | { readonly kind: 'none' }
    | { readonly kind: 'noValue' };

/**
 * A change of one field of a task, as a user makes it in the field: the
 * status, the color or the line style, the note the task goes to (by its
 * path), the tags added and the task's own taken out, a date, or a custom
 * property (by its key as the condition writes it).
 */
export type FixWrite =
    | { readonly field: 'status'; readonly value: string }
    | { readonly field: 'color' | 'linestyle'; readonly to: FixValue<string> }
    | { readonly field: 'note'; readonly path: string }
    | { readonly field: 'tags'; readonly add: readonly string[]; readonly remove: readonly string[] }
    | { readonly field: 'start' | 'end' | 'due'; readonly to: FixValue<Moment> }
    | { readonly field: 'property'; readonly key: string; readonly to: FixValue<PropertyValue> };

/** A field a value is typed in by the user: the name, the note, a date, or a custom property's value (by its key). */
export type FixFocus = 'name' | 'note' | 'start' | 'end' | 'due' | `property:${string}`;

/**
 * How a condition a task does not meet is met by the task's fields:
 *
 * - `write`: one of `writes`, each meeting it. One is made at once; of more,
 *   the user chooses one
 * - `focus`: a value typed in the field, which no value named fits (a range,
 *   a text contained)
 * - `none`: not by the task's fields (a condition on its parent, its
 *   children, its notation, a tag its place gives)
 */
export type UnmetFix =
    | { readonly kind: 'write'; readonly writes: readonly FixWrite[] }
    | { readonly kind: 'focus'; readonly field: FixFocus }
    | { readonly kind: 'none' };

/** The task a condition is judged on, and what of it can be changed. */
export interface FixFacts {
    /** The task as it is judged: where its place puts it, inheriting what the place gives. */
    readonly task: DisplayTask;
    /** The same task inheriting nothing: what its own lines say. */
    readonly own: DisplayTask;
    /** Whether the note the task goes to cannot be changed (a child's, under its parent). */
    readonly noteFixed: boolean;
}

const NONE: UnmetFix = { kind: 'none' };

/**
 * How `c`, a condition of `filter` the task does not meet, is met by the
 * task's fields. A value it names one of is written: the values `c` lets
 * the field hold that the whole filter lets it hold too (`meetSeeds`), as
 * a value written to meet one condition should not break another; where
 * none is both, those `c` lets it hold. A status `c` keeps it from holding
 * is met by a status of the settings it does not. A negation the task's
 * own value alone fails takes that value out; one its place's value fails
 * hides it with no value, which takes the own out too, or, where the field
 * cannot say no value (a date, a tag), has the note chosen again once the
 * own is out.
 */
export function fixOf(c: FilterCondition, filter: FilterState, facts: FixFacts, ctx: FilterContext, statusDefs: readonly StatusDefinition[]): UnmetFix {
    if (c.target === 'parent') return NONE;
    const seed = (): FilterSeed => meetSeeds(seedOfExpr(compileCondition(c), ctx), seedOfFilter(filter, ctx), ctx);
    const alone = (): FilterSeed => seedOfExpr(compileCondition(c), ctx);
    const note: UnmetFix = facts.noteFixed ? NONE : { kind: 'focus', field: 'note' };
    switch (c.property) {
        case 'status': {
            const domain = statusDefs.map(def => def.char);
            const chars = valuesIn(seed().status, domain);
            return writes((chars.length > 0 ? chars : valuesIn(alone().status, domain)).map(value => ({ field: 'status', value })));
        }
        case 'color':
        case 'linestyle': {
            const field = c.property;
            if (c.operator === 'excludes') return hide(c, { ...facts.task, [field]: undefined }, ctx, to => ({ field, to }));
            return writes(inOf(seed()[field], alone()[field]).map(value => ({ field, to: { kind: 'value', value } })));
        }
        case 'file':
            if (facts.noteFixed) return NONE;
            if (c.operator === 'excludes') return note;
            return writes(inOf(seed().note, alone().note).map(path => ({ field: 'note', path })));
        case 'tag':
            return tagFix(c.operator, c.value ?? [], seed, facts, note);
        case 'startDate':
        case 'endDate':
        case 'due': {
            const field = slotOf(c.property);
            // No value to hide one the place gives: the own taken out first, then the note chosen again.
            if (c.operator === 'isNotSet') return evaluates(c, facts.own, ctx) ? note : writes([{ field, to: { kind: 'none' } }]);
            if (c.operator !== 'equals') return { kind: 'focus', field };
            const moments = inOf(seed()[field], alone()[field]).filter((m): m is Moment => m !== null);
            return moments.length > 0 ? writes(moments.map(value => ({ field, to: { kind: 'value', value } }))) : { kind: 'focus', field };
        }
        case 'anyDate':
            return c.operator === 'isSet' || !evaluates(c, facts.own, ctx) ? { kind: 'focus', field: 'start' } : note;
        case 'period':
        case 'length':
            return { kind: 'focus', field: 'start' };
        case 'content':
            return { kind: 'focus', field: 'name' };
        case 'property': {
            const key = c.key ?? '';
            if (c.operator === 'notContains' || c.operator === 'isNotSet') {
                const properties = { ...facts.task.properties };
                delete properties[PropertyKey.fold(key)];
                return hide(c, { ...facts.task, properties }, ctx, to => ({ field: 'property', key, to }));
            }
            if (c.operator !== 'equals') return { kind: 'focus', field: `property:${key}` };
            const of = (s: FilterSeed) => givenProperties(s.properties.get(PropertyKey.fold(key)) ?? ANY_PROPERTY);
            const both = of(seed());
            const kept = (both.length > 0 ? both : of(alone())).filter(p => p.value.type !== 'null');
            return kept.length > 0
                ? writes(kept.map(p => ({ field: 'property', key, to: { kind: 'value', value: p.value } })))
                : { kind: 'focus', field: `property:${key}` };
        }
        case 'parent':
        case 'children':
        case 'notation':
            return NONE;
    }
}

/** Any value: what a field a filter does not ask of may hold. */
const ANY_PROPERTY: Possible<never> = { kind: 'notIn', values: [] };

function writes(list: readonly FixWrite[]): UnmetFix {
    return list.length > 0 ? { kind: 'write', writes: list } : NONE;
}

/** The values `possible` names: one of its own, or of `domain` any but its. */
function valuesIn<T>(possible: Possible<T>, domain: readonly T[]): T[] {
    return possible.kind === 'in' ? [...possible.values] : domain.filter(v => !possible.values.includes(v));
}

/** The values the field may hold one of, of both conditions, else of the condition alone. */
function inOf<T>(both: Possible<T>, alone: Possible<T>): T[] {
    const values = both.kind === 'in' ? both.values : [];
    return [...(values.length > 0 ? values : alone.kind === 'in' ? alone.values : [])];
}

function slotOf(property: DateProperty): 'start' | 'end' | 'due' {
    return property === 'startDate' ? 'start' : property === 'endDate' ? 'end' : 'due';
}

function evaluates(c: FilterCondition, task: DisplayTask, ctx: FilterContext): boolean {
    return TaskFilterEngine.evaluate(task, compileCondition(c), ctx);
}

/**
 * A negation the task fails, of a field that can say no value: its own
 * value taken out (`none`) where the task then meets it, what its place
 * gives showing through (`bare`, the task so); else no value, which takes
 * its own out and hides what its place gives at once.
 */
function hide(c: FilterCondition, bare: DisplayTask, ctx: FilterContext, write: (to: FixValue<never>) => FixWrite): UnmetFix {
    return writes([write({ kind: evaluates(c, bare, ctx) ? 'none' : 'noValue' })]);
}

/**
 * A tag condition the task fails. One naming tags it has one of (`includes`,
 * `equals`) is met by adding one of them the whole filter lets it have.
 * One naming tags it has none of takes out its own that are; then a tag of
 * its name is mended in the name, and one its place gives has the note
 * chosen again. One naming the only tags it has adds those it lacks and
 * takes out its own others, a tag of its name beside them mended in the
 * name; one its place gives beside them is not met by its fields.
 */
function tagFix(
    operator: 'includes' | 'excludes' | 'equals' | 'only', named: readonly string[],
    seed: () => FilterSeed, facts: FixFacts, note: UnmetFix,
): UnmetFix {
    const { task } = facts;
    const inName = TagExtractor.fromContent(task.content ?? '');
    const ownWritten = task.tags.filter(tag => !inName.some(n => TagRule.key(n) === TagRule.key(tag)));
    const inherited = task.cascadeContext?.tags ?? [];
    /** Take out the task's own tags `out` holds and add `add`; with nothing to, mend a tag of the name, else of the place. */
    const mend = (out: (tag: string) => boolean, add: readonly string[], place: UnmetFix): UnmetFix => {
        const remove = ownWritten.filter(out);
        if (remove.length > 0 || add.length > 0) return writes([{ field: 'tags', add, remove }]);
        return inName.some(out) ? { kind: 'focus', field: 'name' } : place;
    };
    if (operator === 'excludes') return mend(tag => named.some(n => TagRule.isUnder(tag, n)), [], note);
    if (operator === 'only') {
        const wanted = new Set(named.map(TagRule.key));
        const other = (tag: string): boolean => !wanted.has(TagRule.key(tag));
        if (inherited.some(other) || !named.every(TagRule.isWord)) return NONE;
        const has = new Set(task.tags.map(TagRule.key));
        return mend(other, named.filter(tag => !has.has(TagRule.key(tag)) && !inherited.some(i => TagRule.key(i) === TagRule.key(tag))), NONE);
    }
    const offered = new Set(seed().tags.offered.map(TagRule.key));
    const words = named.filter(TagRule.isWord);
    const kept = words.filter(tag => offered.has(TagRule.key(tag)));
    return writes((kept.length > 0 ? kept : words).map(tag => ({ field: 'tags', add: [tag], remove: [] })));
}
