import { describe, it, expect } from 'vitest';
import { cond, testContext } from '../helpers/filterContext';
import { makeTask } from '../helpers/makeTask';
import { fixOf, type UnmetFix } from '../../../src/services/filter/FilterFix';
import type { FilterCondition, FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { toDisplayTask } from '../../../src/services/display/DisplayTaskConverter';
import type { StatusDefinition, Task } from '../../../src/types';

const and = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'and' });
const or = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'or' });

/** Now Sunday 2026-10-04 12:00. */
const ctx = testContext({ now: new Date(2026, 9, 4, 12, 0) });
const DEFS: StatusDefinition[] = [
    { char: ' ', label: 'Todo', isComplete: false },
    { char: 'x', label: 'Done', isComplete: true },
    { char: '/', label: 'Doing', isComplete: false },
] as StatusDefinition[];

/**
 * How `c` of `filter` is met by `task`'s fields, `task` judged where its
 * place gives it `inherits`, and its own lines alone.
 */
function fix(c: FilterCondition, filter: FilterState, task: Partial<Task>, inherits: Task['cascadeContext'] = undefined, noteFixed = false): UnmetFix {
    const own = makeTask({ id: 't', ...task });
    const placed = inherits ? { ...own, cascadeContext: inherits } : own;
    return fixOf(c, filter, {
        task: toDisplayTask(placed, 0, () => undefined),
        own: toDisplayTask(own, 0, () => undefined),
        noteFixed,
    }, ctx, DEFS);
}

const alone = (c: FilterCondition): FilterState => and(c);

describe('fixOf', () => {
    describe('a value the condition names one of', () => {
        it('writes the status, one the whole filter lets it hold too: of "x or /" and "not x", the "/"', () => {
            const doing = cond('status', 'includes', ['x', '/']);
            expect(fix(doing, and(doing, cond('status', 'excludes', ['x'])), {})).toEqual({ kind: 'write', writes: [{ field: 'status', value: '/' }] });
            expect(fix(doing, alone(doing), {})).toEqual({ kind: 'write', writes: [{ field: 'status', value: 'x' }, { field: 'status', value: '/' }] });
        });

        it('writes a status of the settings one keeping the task from a status does not name', () => {
            const notDone = cond('status', 'excludes', ['x']);
            expect(fix(notDone, alone(notDone), { statusChar: 'x' })).toEqual({ kind: 'write', writes: [{ field: 'status', value: ' ' }, { field: 'status', value: '/' }] });
        });

        it('writes those of the condition where the whole filter lets the field hold none of them', () => {
            const done = cond('status', 'includes', ['x']);
            expect(fix(done, and(done, cond('status', 'excludes', ['x'])), {})).toEqual({ kind: 'write', writes: [{ field: 'status', value: 'x' }] });
            const red = cond('color', 'includes', ['red']);
            expect(fix(red, and(red, cond('color', 'excludes', ['red'])), {})).toEqual({ kind: 'write', writes: [{ field: 'color', to: { kind: 'value', value: 'red' } }] });
            const home = { property: 'property', operator: 'equals', key: 'area', value: 'home' } as FilterCondition;
            const work = { property: 'property', operator: 'equals', key: 'area', value: 'work' } as FilterCondition;
            expect(fix(home, and(home, work), {})).toEqual({ kind: 'write', writes: [{ field: 'property', key: 'area', to: { kind: 'value', value: { type: 'text', text: 'home', spelling: 'home' } } }] });
        });

        it('writes the color and the line style as the task\'s own, over what its place gives', () => {
            const red = cond('color', 'includes', ['red', 'blue']);
            expect(fix(red, alone(red), {}, { color: 'green' })).toEqual({
                kind: 'write',
                writes: [{ field: 'color', to: { kind: 'value', value: 'red' } }, { field: 'color', to: { kind: 'value', value: 'blue' } }],
            });
            const dashed = cond('linestyle', 'includes', ['dashed']);
            expect(fix(dashed, alone(dashed), {})).toEqual({ kind: 'write', writes: [{ field: 'linestyle', to: { kind: 'value', value: 'dashed' } }] });
        });

        it('writes the note by its path, but where the note cannot be changed', () => {
            const inA = cond('file', 'includes', ['a.md']);
            expect(fix(inA, alone(inA), { file: 'b.md' })).toEqual({ kind: 'write', writes: [{ field: 'note', path: 'a.md' }] });
            expect(fix(inA, alone(inA), { file: 'b.md' }, undefined, true)).toEqual({ kind: 'none' });
        });

        it('adds one tag the whole filter lets the task have: of "a or b" and "not b", a', () => {
            const ab = cond('tag', 'includes', ['a', 'b']);
            expect(fix(ab, and(ab, cond('tag', 'excludes', ['b'])), {})).toEqual({ kind: 'write', writes: [{ field: 'tags', add: ['a'], remove: [] }] });
            const exact = cond('tag', 'equals', ['a', 'b']);
            expect(fix(exact, alone(exact), { tags: ['a/x'] })).toEqual({
                kind: 'write',
                writes: [{ field: 'tags', add: ['a'], remove: [] }, { field: 'tags', add: ['b'], remove: [] }],
            });
        });

        it('writes a date the condition names one day or moment of, and focuses the field for a range, a comparison or whether it is set', () => {
            const due = cond('due', 'equals', '2026-10-05');
            expect(fix(due, alone(due), {})).toEqual({ kind: 'write', writes: [{ field: 'due', to: { kind: 'value', value: { date: '2026-10-05' } } }] });
            const at = cond('startDate', 'equals', '2026-10-05T09:30');
            expect(fix(at, alone(at), {})).toEqual({ kind: 'write', writes: [{ field: 'start', to: { kind: 'value', value: { date: '2026-10-05', time: '09:30' } } }] });
            const today = cond('endDate', 'equals', { preset: 'today' });
            expect(fix(today, alone(today), {})).toEqual({ kind: 'write', writes: [{ field: 'end', to: { kind: 'value', value: { date: '2026-10-04' } } }] });
            const week = cond('due', 'equals', { preset: 'thisWeek' });
            expect(fix(week, alone(week), {})).toEqual({ kind: 'focus', field: 'due' });
            const range = cond('startDate', 'equals', { from: '2026-10-01', to: '2026-10-03' });
            expect(fix(range, alone(range), {})).toEqual({ kind: 'focus', field: 'start' });
            const before = cond('endDate', 'before', '2026-10-01');
            expect(fix(before, alone(before), { endDate: '2026-10-09' })).toEqual({ kind: 'focus', field: 'end' });
            const set = cond('due', 'isSet');
            expect(fix(set, alone(set), {})).toEqual({ kind: 'focus', field: 'due' });
        });

        it('writes a custom property\'s value as a line writes it: a number given unquoted is the number', () => {
            const three = { property: 'property', operator: 'equals', key: 'Area', value: '3' } as FilterCondition;
            expect(fix(three, alone(three), {})).toEqual({ kind: 'write', writes: [{ field: 'property', key: 'Area', to: { kind: 'value', value: { type: 'number', number: 3, spelling: '3' } } }] });
        });
    });

    describe('a value typed in its field', () => {
        it('focuses the name for the content, the start for a period, a length or any date, and the property for one it contains or has', () => {
            expect(fix(cond('content', 'contains', '会議'), alone(cond('content', 'contains', '会議')), {})).toEqual({ kind: 'focus', field: 'name' });
            const period = cond('period', 'overlaps', { from: '2026-10-01', to: '2026-10-03' });
            expect(fix(period, alone(period), {})).toEqual({ kind: 'focus', field: 'start' });
            const length = { property: 'length', operator: 'greaterThan', value: 2, unit: 'hours' } as FilterCondition;
            expect(fix(length, alone(length), {})).toEqual({ kind: 'focus', field: 'start' });
            expect(fix(cond('anyDate', 'isSet'), alone(cond('anyDate', 'isSet')), {})).toEqual({ kind: 'focus', field: 'start' });
            const contains = { property: 'property', operator: 'contains', key: 'area', value: 'ho' } as FilterCondition;
            expect(fix(contains, alone(contains), {})).toEqual({ kind: 'focus', field: 'property:area' });
            const has = { property: 'property', operator: 'isSet', key: 'area' } as FilterCondition;
            expect(fix(has, alone(has), {})).toEqual({ kind: 'focus', field: 'property:area' });
        });

        it('focuses the note for one the note is kept from, but where the note cannot be changed', () => {
            const notA = cond('file', 'excludes', ['a.md']);
            expect(fix(notA, alone(notA), { file: 'a.md' })).toEqual({ kind: 'focus', field: 'note' });
            expect(fix(notA, alone(notA), { file: 'a.md' }, undefined, true)).toEqual({ kind: 'none' });
        });
    });

    describe('a negation, by whose value fails it', () => {
        it('takes the task\'s own color out where what its place gives then meets it; else hides both at once with no value', () => {
            const notRed = cond('color', 'excludes', ['red']);
            const none = { kind: 'write', writes: [{ field: 'color', to: { kind: 'none' } }] };
            const noValue = { kind: 'write', writes: [{ field: 'color', to: { kind: 'noValue' } }] };
            expect(fix(notRed, alone(notRed), { color: 'red' })).toEqual(none);
            expect(fix(notRed, alone(notRed), { color: 'red' }, { color: 'blue' })).toEqual(none);
            expect(fix(notRed, alone(notRed), {}, { color: 'red' })).toEqual(noValue);
            expect(fix(notRed, alone(notRed), { color: 'red' }, { color: 'red' })).toEqual(noValue);
        });

        it('does the same of the line style', () => {
            const notDashed = cond('linestyle', 'excludes', ['dashed']);
            expect(fix(notDashed, alone(notDashed), { linestyle: 'dashed' }, { linestyle: 'dotted' })).toEqual({ kind: 'write', writes: [{ field: 'linestyle', to: { kind: 'none' } }] });
            expect(fix(notDashed, alone(notDashed), {}, { linestyle: 'dashed' })).toEqual({ kind: 'write', writes: [{ field: 'linestyle', to: { kind: 'noValue' } }] });
            expect(fix(notDashed, alone(notDashed), { linestyle: 'dashed' }, { linestyle: 'dashed' })).toEqual({ kind: 'write', writes: [{ field: 'linestyle', to: { kind: 'noValue' } }] });
        });

        it('does the same of a custom property it does not have or contain, its key whatever its case', () => {
            const text = (s: string) => ({ area: { key: 'area', value: { type: 'text', text: s, spelling: s } } }) as Task['properties'];
            const none = { kind: 'write', writes: [{ field: 'property', key: 'Area', to: { kind: 'none' } }] };
            const noValue = { kind: 'write', writes: [{ field: 'property', key: 'Area', to: { kind: 'noValue' } }] };
            const unset = { property: 'property', operator: 'isNotSet', key: 'Area' } as FilterCondition;
            expect(fix(unset, alone(unset), { properties: text('home') })).toEqual(none);
            expect(fix(unset, alone(unset), {}, { properties: text('home') })).toEqual(noValue);
            expect(fix(unset, alone(unset), { properties: text('home') }, { properties: text('work') })).toEqual(noValue);
            const notHo = { property: 'property', operator: 'notContains', key: 'Area', value: 'ho' } as FilterCondition;
            expect(fix(notHo, alone(notHo), { properties: text('home') })).toEqual(none);
            expect(fix(notHo, alone(notHo), { properties: text('home') }, { properties: text('work') })).toEqual(none);
            expect(fix(notHo, alone(notHo), {}, { properties: text('home') })).toEqual(noValue);
            expect(fix(notHo, alone(notHo), { properties: text('home') }, { properties: text('shop') })).toEqual(noValue);
        });

        it('focuses the name for a text the content does not contain', () => {
            const notMeeting = cond('content', 'notContains', '会議');
            expect(fix(notMeeting, alone(notMeeting), { content: '会議の準備' })).toEqual({ kind: 'focus', field: 'name' });
        });

        it('focuses the start for no date where the task has one of its own, and has the note chosen again where its place alone gives one', () => {
            const noDate = cond('anyDate', 'isNotSet');
            expect(fix(noDate, alone(noDate), { due: '2026-10-05' })).toEqual({ kind: 'focus', field: 'start' });
            expect(fix(noDate, alone(noDate), {}, { due: '2026-10-05' })).toEqual({ kind: 'focus', field: 'note' });
            expect(fix(noDate, alone(noDate), {}, { due: '2026-10-05' }, true)).toEqual({ kind: 'none' });
        });

        it('takes the task\'s own date out, and has the note chosen again for one its place gives, a date having no way of saying no value', () => {
            const noDue = cond('due', 'isNotSet');
            expect(fix(noDue, alone(noDue), { due: '2026-10-05' })).toEqual({ kind: 'write', writes: [{ field: 'due', to: { kind: 'none' } }] });
            expect(fix(noDue, alone(noDue), {}, { due: '2026-10-05' })).toEqual({ kind: 'focus', field: 'note' });
            expect(fix(noDue, alone(noDue), {}, { due: '2026-10-05' }, true)).toEqual({ kind: 'none' });
        });

        it('takes the task\'s own tags out, under the tag too; then mends a tag of the name in the name, and one of the place by the note', () => {
            const notA = cond('tag', 'excludes', ['a']);
            expect(fix(notA, alone(notA), { tags: ['a/x', 'a', 'b'] })).toEqual({ kind: 'write', writes: [{ field: 'tags', add: [], remove: ['a/x', 'a'] }] });
            expect(fix(notA, alone(notA), { content: '準備 #a', tags: ['a'] })).toEqual({ kind: 'focus', field: 'name' });
            expect(fix(notA, alone(notA), { content: '準備 #a', tags: ['a', 'a/y'] })).toEqual({ kind: 'write', writes: [{ field: 'tags', add: [], remove: ['a/y'] }] });
            expect(fix(notA, alone(notA), {}, { tags: ['a'] })).toEqual({ kind: 'focus', field: 'note' });
        });

        it('meets the only tags by adding those lacked and taking the own others out, and not where the place gives another', () => {
            const only = cond('tag', 'only', ['a', 'b']);
            expect(fix(only, alone(only), { tags: ['a', 'c'] })).toEqual({ kind: 'write', writes: [{ field: 'tags', add: ['b'], remove: ['c'] }] });
            expect(fix(only, alone(only), { tags: ['a'] }, { tags: ['b', 'c'] })).toEqual({ kind: 'none' });
            expect(fix(only, alone(only), { content: '準備 #c', tags: ['c', 'a', 'b'] })).toEqual({ kind: 'focus', field: 'name' });
        });
    });

    it('is met by no field of the task: a condition on its parent, its children, whether it has a parent, its notation', () => {
        const parentDone = cond('status', 'includes', ['x'], 'parent');
        expect(fix(parentDone, alone(parentDone), {})).toEqual({ kind: 'none' });
        for (const c of [cond('children', 'isSet'), cond('parent', 'isSet'), cond('notation', 'includes', ['tasks'])]) {
            expect(fix(c, alone(c), {})).toEqual({ kind: 'none' });
        }
    });

    it('reads a condition of a branch of an or with the whole filter, each field apart', () => {
        const done = cond('status', 'includes', ['x']);
        const doing = cond('status', 'includes', ['/']);
        expect(fix(done, or(and(done, cond('tag', 'includes', ['a'])), and(doing, cond('tag', 'includes', ['b']))), {}))
            .toEqual({ kind: 'write', writes: [{ field: 'status', value: 'x' }] });
    });
});
