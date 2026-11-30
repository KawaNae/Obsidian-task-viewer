import { describe, it, expect } from 'vitest';
import type { Property, Task } from '../../../src/types';
import { decidedSeed, laySeeds as layIn, meetSeeds as meetIn, seedOfExpr as seedOfExprIn, seedOfFilter as seedIn, type FilterSeed, type Possible, type TagLiteral } from '../../../src/services/filter/FilterSeed';
import type { FilterExpr } from '../../../src/services/filter/FilterExpr';
import { compileFilter } from '../../../src/services/filter/FilterExpr';
import type { FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { PropertyMatch } from '../../../src/services/filter/PropertyMatch';
import { PropertyValues } from '../../../src/services/parsing/utils/PropertyValues';
import { TagRule } from '../../../src/services/parsing/utils/TagRule';
import { cond, evaluateFilter } from '../helpers/filterContext';
import { makeTask } from '../helpers/makeTask';

const and = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'and' });
const or = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'or' });
const prop = (key: string, operator: 'equals' | 'contains' | 'notContains' | 'isSet', value?: string): FilterItem =>
    ({ property: 'property', operator, key, ...(value !== undefined ? { value } : {}) });

/** A clock at noon of 2026-12-01, the day starting at midnight. */
const CTX = { weekStartDay: 1 as const, startHour: 0, now: new Date(2026, 11, 1, 12, 0) };

const seedOfFilter = (filter: FilterState | undefined, ctx = CTX) => seedIn(filter, ctx);
const seedOfExpr = (expr: FilterExpr, ctx = CTX) => seedOfExprIn(expr, ctx);
const meetSeeds = (a: FilterSeed, b: FilterSeed, ctx = CTX) => meetIn(a, b, ctx);
const laySeeds = (a: FilterSeed, b: FilterSeed, ctx = CTX) => layIn(a, b, ctx);

/** What a task made to meet `filter` opens with. */
function decided(filter: FilterState | undefined, ctx = CTX) {
    return decidedSeed(seedOfFilter(filter, ctx));
}

/** A task made of what the filter names, the given values inherited, in the note it names: what the filter shows once it is made. */
function made(filter: FilterState, ctx = CTX): Task {
    const { seed, given, notePath } = decided(filter, ctx);
    return makeTask({ statusChar: seed.statusChar ?? ' ', file: notePath ?? 'note.md', cascadeContext: given, tags: [] });
}

const text = (t: string) => ({ type: 'text' as const, text: t, spelling: t });
const possible = <T>(kind: 'in' | 'notIn', ...values: T[]): Possible<T> => ({ kind, values });

describe('seedOfFilter', () => {
    it('takes nothing of no filter, or of an empty one', () => {
        expect(decided(undefined)).toEqual({ seed: {}, given: {}, notePath: null });
        expect(decided(and())).toEqual({ seed: {}, given: {}, notePath: null });
        const any = possible<never>('notIn');
        expect(seedOfFilter(and())).toEqual({
            status: any, color: any, linestyle: any, note: any, start: any, end: any, due: any,
            properties: new Map(), tags: { clauses: [], exactly: null, required: [], offered: [] },
        });
    });

    it('puts the status in the seed, and the values a place may give in what is given', () => {
        const filter = and(
            cond('status', 'includes', ['/']),
            cond('color', 'includes', ['#ff0000']),
            cond('linestyle', 'includes', ['dashed']),
            cond('tag', 'includes', ['work']),
            cond('tag', 'equals', ['team/a']),
            prop('Area', 'equals', 'home'),
            cond('file', 'includes', ['Projects/A.md']),
        );
        expect(decided(filter)).toEqual({
            seed: { statusChar: '/' },
            given: {
                color: 'ff0000',
                linestyle: 'dashed',
                tags: ['work', 'team/a'],
                properties: { area: { key: 'Area', value: text('home') } },
            },
            notePath: 'Projects/A.md',
        });
        expect(evaluateFilter(made(filter), filter)).toBe(true);
    });

    it('reads groups of "and" in groups of "and", and a group of one, as one; a group of "or" naming two values gives neither', () => {
        const filter = and(
            and(cond('color', 'includes', ['red']), or(cond('tag', 'includes', ['a']))),
            or(cond('status', 'includes', ['x']), cond('status', 'includes', ['-'])),
        );
        expect(decided(filter)).toEqual({ seed: {}, given: { color: 'red', tags: ['a'] }, notePath: null });
        expect(seedOfFilter(filter).status).toEqual(possible('in', 'x', '-'));
    });

    it('takes a list and the view filter applied to it as one filter', () => {
        const list = and(cond('parent', 'isNotSet'), cond('tag', 'includes', ['work']));
        const view = and(cond('color', 'includes', ['blue']));
        expect(decided({ filters: [list, view], logic: 'and' }).given).toEqual({ color: 'blue', tags: ['work'] });
    });

    it('takes nothing of a negative operator alone, a value set or not, more than one value, or a parent\'s condition', () => {
        const filter = and(
            cond('status', 'excludes', ['x']),
            cond('color', 'includes', ['red', 'blue']),
            cond('tag', 'excludes', ['a']),
            cond('tag', 'includes', ['c'], 'parent'),
            cond('content', 'contains', 'meeting'),
            cond('due', 'isSet'),
            prop('area', 'contains', 'ho'),
            prop('area', 'isSet'),
            cond('file', 'includes', ['a.md', 'b.md']),
        );
        expect(decided(filter)).toEqual({ seed: {}, given: {}, notePath: null });
        const values = seedOfFilter(filter);
        expect(values.status).toEqual(possible('notIn', 'x'));
        expect(values.color).toEqual(possible('in', 'red', 'blue'));
        expect(values.due).toEqual(possible('notIn', null));
        expect(values.note).toEqual(possible('in', 'a.md', 'b.md'));
        expect(values.properties).toEqual(new Map());
    });

    it('gives each tag of "only" as one the task has', () => {
        const filter = and(cond('tag', 'only', ['b', 'c']));
        expect(decided(filter).given).toEqual({ tags: ['b', 'c'] });
        expect(evaluateFilter(made(filter), filter)).toBe(true);
    });

    it('gives no field two conditions name different values of, and one they name alike', () => {
        const filter = and(
            cond('status', 'includes', ['x']),
            cond('status', 'includes', [' ']),
            cond('color', 'includes', ['red']),
            cond('color', 'includes', ['#red']),
            prop('area', 'equals', 'home'),
            prop('Area', 'equals', 'work'),
            cond('file', 'includes', ['a.md']),
            cond('file', 'includes', ['b.md']),
        );
        expect(decided(filter)).toEqual({ seed: {}, given: { color: 'red' }, notePath: null });
        const values = seedOfFilter(filter);
        expect(values.status).toEqual(possible('in'));
        expect(values.properties.get('area')).toEqual(possible('in'));
    });

    it('gives a custom property two conditions name alike once, its key\'s case and its value\'s spelling and case aside, keyed as the first names it', () => {
        const filter = and(
            prop('Area', 'equals', 'home'),
            prop('area', 'equals', 'Home'),
            prop('n', 'equals', '3'),
            prop('N', 'equals', '3.0'),
        );
        expect(decided(filter).given).toEqual({
            properties: {
                area: { key: 'Area', value: text('home') },
                n: { key: 'n', value: { type: 'number', number: 3, spelling: '3' } },
            },
        });
        expect(evaluateFilter(made(filter), filter)).toBe(true);
    });

    it('gives each tag once, its case aside, and none that is no tag', () => {
        const filter = and(cond('tag', 'includes', ['Work']), cond('tag', 'equals', ['work']), cond('tag', 'includes', ['has space']));
        expect(decided(filter).given).toEqual({ tags: ['Work'] });
    });

    it('gives a custom property its type as a line reads it, and none for a value that reads as no value or a key a line cannot hold', () => {
        expect(decided(and(prop('n', 'equals', '3'))).given)
            .toEqual({ properties: { n: { key: 'n', value: { type: 'number', number: 3, spelling: '3' } } } });
        expect(decided(and(prop('n', 'equals', ''))).given).toEqual({});
        expect(decided(and(prop('a:b', 'equals', 'x'))).given).toEqual({});
    });

    it('gives the start, the end and the due a date, or a date and a time, that the filter shows', () => {
        const dates = and(cond('startDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-03'), cond('due', 'equals', '2026-12-05T17:00'));
        expect(decided(dates).given).toEqual({ startDate: '2026-12-01', endDate: '2026-12-03', due: '2026-12-05T17:00' });
        expect(evaluateFilter(made(dates), dates)).toBe(true);

        const times = and(cond('startDate', 'equals', '2026-12-01T09:00'), cond('endDate', 'equals', '2026-12-01T10:00'));
        expect(decided(times).given).toEqual({ startDate: '2026-12-01', startTime: '09:00', endDate: '2026-12-01', endTime: '10:00' });
        expect(evaluateFilter(made(times), times)).toBe(true);
    });

    it('gives an end alone a date, and no end of a time without a start\'s time', () => {
        const end = and(cond('endDate', 'equals', '2026-12-03'));
        expect(decided(end).given).toEqual({ endDate: '2026-12-03' });
        expect(evaluateFilter(made(end), end)).toBe(true);
        expect(decided(and(cond('endDate', 'equals', '2026-12-03T10:00'))).given).toEqual({});
        expect(decided(and(cond('startDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-03T10:00'))).given)
            .toEqual({ startDate: '2026-12-01' });
    });

    it('gives a preset of one day as the clock counts it, and nothing of a range, a comparison or a preset of more days', () => {
        const today = and(cond('startDate', 'equals', { preset: 'today' }));
        expect(decided(today, CTX).given).toEqual({ startDate: '2026-12-01' });
        expect(evaluateFilter(made(today), today, { now: CTX.now })).toBe(true);
        const any = possible<never>('notIn');
        const values = seedOfFilter(and(
            cond('startDate', 'equals', { preset: 'thisWeek' }),
            cond('due', 'equals', { from: '2026-12-01', to: '2026-12-02' }),
            cond('endDate', 'before', '2026-12-01'),
        ), CTX);
        expect([values.start, values.end, values.due]).toEqual([any, any, any]);
    });

    describe('"or" and negation', () => {
        it('gives a value both items of an "or" name', () => {
            const filter = or(and(cond('color', 'includes', ['red']), cond('status', 'includes', ['x'])), cond('color', 'includes', ['red']));
            expect(decided(filter)).toEqual({ seed: {}, given: { color: 'red' }, notePath: null });
        });

        it('gives nothing of a field one item of an "or" does not ask of', () => {
            const filter = or(cond('color', 'includes', ['red']), cond('status', 'includes', ['x']));
            const values = seedOfFilter(filter);
            expect(values.color).toEqual(possible('notIn'));
            expect(values.status).toEqual(possible('notIn'));
            expect(decided(filter)).toEqual({ seed: {}, given: {}, notePath: null });
        });

        it('reads "and" and "or" nested in each other', () => {
            const filter = and(
                or(cond('status', 'includes', ['x', '/']), and(cond('status', 'includes', ['-']), cond('color', 'includes', ['red']))),
                or(cond('status', 'includes', ['/']), cond('status', 'includes', ['-'])),
                cond('file', 'includes', ['a.md']),
            );
            expect(seedOfFilter(filter).status).toEqual(possible('in', '/', '-'));
            expect(decided(filter)).toEqual({ seed: {}, given: {}, notePath: 'a.md' });
        });

        it('gives one value of the values a positive condition names and a negative one leaves', () => {
            const filter = and(cond('status', 'includes', ['x', '/']), cond('status', 'excludes', ['x']));
            expect(decided(filter).seed).toEqual({ statusChar: '/' });
            expect(evaluateFilter(made(filter), filter)).toBe(true);
        });

        it('reads a negated group by De Morgan\'s laws', () => {
            // Not (status is x or status is -), and status is one of x, /, -: status is /.
            const filter = and(
                cond('status', 'includes', ['x', '/', '-']),
                and(cond('status', 'excludes', ['x']), cond('status', 'excludes', ['-'])),
            );
            expect(decided(filter).seed).toEqual({ statusChar: '/' });
            // An "or" of two negations is any but what both name.
            expect(seedOfFilter(or(cond('color', 'excludes', ['red', 'blue']), cond('color', 'excludes', ['blue']))).color)
                .toEqual(possible('notIn', 'blue'));
        });

        it('gives nothing of a field two conditions name what no task holds of', () => {
            const filter = and(cond('color', 'includes', ['red']), cond('color', 'excludes', ['red']), cond('linestyle', 'includes', ['dashed']));
            expect(seedOfFilter(filter).color).toEqual(possible('in'));
            expect(decided(filter).given).toEqual({ linestyle: 'dashed' });
        });

        it('asks nothing of the task itself by a parent\'s condition, positive or negative', () => {
            const filter = and(
                cond('color', 'includes', ['red']),
                cond('color', 'includes', ['blue'], 'parent'),
                cond('status', 'excludes', ['x'], 'parent'),
            );
            const values = seedOfFilter(filter);
            expect(values.color).toEqual(possible('in', 'red'));
            expect(values.status).toEqual(possible('notIn'));
            // In an "or", a parent's condition lets the task's own field hold any.
            expect(seedOfFilter(or(cond('color', 'includes', ['red']), cond('color', 'includes', ['red'], 'parent'))).color)
                .toEqual(possible('notIn'));
        });

        it('reads a date set or not as a value of its own, beside a range', () => {
            expect(seedOfFilter(and(cond('due', 'isNotSet'))).due).toEqual(possible('in', null));
            expect(decided(and(cond('due', 'isNotSet'))).given).toEqual({});
            expect(seedOfFilter(and(cond('due', 'isNotSet'), cond('due', 'equals', '2026-12-01'))).due).toEqual(possible('in'));
            const set = and(cond('due', 'isSet'), or(cond('due', 'equals', '2026-12-01'), cond('due', 'isNotSet')));
            expect(decided(set).given).toEqual({ due: '2026-12-01' });
            expect(seedOfFilter(and(cond('due', 'isSet'), cond('due', 'equals', '2026-12-01'))).due)
                .toEqual(possible('in', { date: '2026-12-01' }));
            expect(seedOfFilter(and(cond('startDate', 'after', '2026-12-01'), cond('startDate', 'equals', { from: '2026-12-01' }))).start)
                .toEqual(possible('notIn'));
        });
    });

    describe('custom properties', () => {
        const k = (value: Property['value']): Property => ({ key: 'k', value });
        const num = (spelling: string) => k({ type: 'number', number: Number(spelling), spelling });
        const quoted = (t: string) => k({ type: 'text', text: t, spelling: `"${t}"` });
        const equals = (value: string): FilterExpr => ({ kind: 'propertyEquals', key: 'k', value: PropertyMatch.query(value) });

        it('reads a number given unquoted as the number and the text of its spelling, and gives the number of the two', () => {
            expect(seedOfFilter(and(prop('k', 'equals', '3'))).properties.get('k')).toEqual(possible('in', num('3'), quoted('3')));
            expect(decided(and(prop('k', 'equals', '3'))).given).toEqual({ properties: { k: num('3') } });
            expect(seedOfFilter(and(prop('k', 'equals', 'TRUE'))).properties.get('k'))
                .toEqual(possible('in', k({ type: 'boolean', boolean: true, spelling: 'TRUE' }), quoted('TRUE')));
        });

        it('keeps the text of each spelling of a number apart, as a filter tells them', () => {
            const either = or(prop('k', 'equals', '3'), prop('k', 'equals', '3.0'));
            expect(seedOfFilter(either).properties.get('k')).toEqual(possible('in', num('3'), quoted('3'), quoted('3.0')));
            expect(seedOfFilter(and(either, prop('k', 'equals', '"3.0"'))).properties.get('k')).toEqual(possible('in', quoted('3.0')));
        });

        it('gives the number or the boolean of one and texts each a spelling of it, whatever the order, and nothing of more', () => {
            const p = (value: string) => prop('k', 'equals', value);
            const gives = [
                [or(p('3'), p('3.0')), or(p('3.0'), p('3'))],
                [and(or(p('3'), p('"3.0"')), p('3.0')), and(p('3.0'), or(p('"3.0"'), p('3')))],
                [or(p('3'), p('"3"'), p('"+3"')), or(p('"+3"'), p('"3"'), p('3'))],
                [or(p('true'), p('"TRUE"')), or(p('"TRUE"'), p('true'))],
            ];
            for (const orders of gives) {
                const written = orders.map(filter => {
                    const property = decided(filter).given.properties?.k;
                    const values = seedOfFilter(filter).properties.get('k')?.values ?? [];
                    // The value written is one the field may hold, and a task holding it is shown.
                    expect({ filter, kept: values.some(v => property && PropertyValues.same(v.value, property.value)) }).toEqual({ filter, kept: true });
                    expect({ filter, shown: evaluateFilter(made(filter), filter) }).toEqual({ filter, shown: true });
                    return property?.value;
                });
                expect(PropertyValues.same(written[0]!, written[1]!)).toBe(true);
            }
            for (const filter of [or(p('3'), p('4')), or(p('3'), p('true')), or(p('3'), p('x')), or(p('"3"'), p('"3.0"'))]) {
                expect({ filter, given: decided(filter).given }).toEqual({ filter, given: {} });
            }
        });

        it('keeps the text of a spelling a negation of another spelling leaves', () => {
            const expr: FilterExpr = { kind: 'all', items: [equals('3'), { kind: 'not', item: equals('3.0') }] };
            expect(seedOfExpr(expr).properties.get('k')).toEqual(possible('in', quoted('3')));
        });
    });

    describe('dates', () => {
        const day = { date: '2026-12-01' };
        const nine = { date: '2026-12-01', time: '09:00' };
        const dateAtom = (value: string): FilterExpr => ({ kind: 'date', property: 'startDate', op: 'equals', value });
        const not = (item: FilterExpr): FilterExpr => ({ kind: 'not', item });
        const all = (...items: FilterExpr[]): FilterExpr => ({ kind: 'all', items });
        const any = (...items: FilterExpr[]): FilterExpr => ({ kind: 'any', items });

        it('reads a date as every moment of its day, and a date and a time of it as one of them', () => {
            const both = and(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-01T09:00'));
            expect(seedOfFilter(both).start).toEqual(possible('in', nine));
            expect(decided(both).given).toEqual({ startDate: '2026-12-01', startTime: '09:00' });
            expect(evaluateFilter(made(both), both)).toBe(true);
            expect(seedOfFilter(or(cond('startDate', 'equals', '2026-12-01T09:00'), cond('startDate', 'equals', '2026-12-01'))).start)
                .toEqual(possible('in', day));
        });

        it('counts the day a moment is in from the day\'s first hour, a start in it and an end closing it', () => {
            const early = { ...CTX, startHour: 5 };
            // 03:00 is in the day before's.
            expect(seedOfFilter(and(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-01T03:00')), early).start)
                .toEqual(possible('in'));
            expect(seedOfFilter(and(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-02T03:00')), early).start)
                .toEqual(possible('in', { date: '2026-12-02', time: '03:00' }));
            // An end at the next day's first moment closes the day.
            const end = and(cond('endDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-02T00:00'));
            expect(seedOfFilter(end).end).toEqual(possible('in', { date: '2026-12-02', time: '00:00' }));
            expect(evaluateFilter(makeTask({ endDate: '2026-12-01' }), end)).toBe(true);
            expect(seedOfFilter(and(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-02T00:00'))).start)
                .toEqual(possible('in'));
        });

        it('keeps a day a negation keeps off a moment of, and takes a moment a negation keeps its day off', () => {
            expect(seedOfExpr(all(dateAtom('2026-12-01'), not(dateAtom('2026-12-01T09:00')))).start).toEqual(possible('in', day));
            expect(seedOfExpr(all(dateAtom('2026-12-01T09:00'), not(dateAtom('2026-12-01')))).start).toEqual(possible('in'));
            expect(seedOfExpr(any(dateAtom('2026-12-01'), not(dateAtom('2026-12-01T09:00')))).start).toEqual(possible('notIn'));
            expect(seedOfExpr(any(not(dateAtom('2026-12-01')), not(dateAtom('2026-12-01T09:00')))).start).toEqual(possible('notIn', nine));
        });
    });

    describe('tags', () => {
        it('requires a tag every item of an "or" asks for, and offers the others', () => {
            // `a` or one under it in the one, `A` itself in the other: one under `a` in both.
            const filter = or(
                and(cond('tag', 'includes', ['a']), cond('tag', 'includes', ['b'])),
                and(cond('tag', 'equals', ['A']), cond('tag', 'includes', ['c'])),
            );
            const { required, offered } = seedOfFilter(filter).tags;
            expect(required).toEqual(['a']);
            expect([...offered].sort()).toEqual(['a', 'b', 'c']);
            expect(decided(filter).given).toEqual({ tags: ['a'] });
        });

        it('requires no tag of which the items of an "or" ask different ones', () => {
            const filter = or(
                and(cond('tag', 'equals', ['a/x']), cond('tag', 'includes', ['b'])),
                and(cond('tag', 'equals', ['a/y']), cond('tag', 'includes', ['c'])),
            );
            const { required, offered } = seedOfFilter(filter).tags;
            expect(required).toEqual([]);
            expect([...offered].sort()).toEqual(['a/x', 'a/y', 'b', 'c']);
        });

        it('offers the tags of a condition of more, and requires none of them', () => {
            const filter = and(cond('tag', 'includes', ['a', 'b']), cond('tag', 'includes', ['work']));
            expect(seedOfFilter(filter).tags).toMatchObject({ required: ['work'], offered: ['a', 'b', 'work'] });
        });

        it('requires no tag a negative condition keeps the task from having, and none at all where one required is', () => {
            const none = { required: [], offered: [] };
            expect(seedOfFilter(and(cond('tag', 'includes', ['a']), cond('tag', 'excludes', ['a']))).tags).toMatchObject(none);
            // `a/b` is under `a`, which the task has none under.
            expect(seedOfFilter(and(cond('tag', 'includes', ['work']), cond('tag', 'equals', ['a/b']), cond('tag', 'excludes', ['A']))).tags).toMatchObject(none);
            expect(seedOfFilter(and(cond('tag', 'includes', ['a', 'b']), cond('tag', 'excludes', ['b']))).tags)
                .toMatchObject({ required: [], offered: ['a'] });
            // One under `a/b` is no tag above it.
            expect(seedOfFilter(and(cond('tag', 'includes', ['a']), cond('tag', 'excludes', ['a/b']))).tags)
                .toMatchObject({ required: ['a'], offered: ['a'] });
        });

        it('gives the tags of "only" alone, which the other conditions are met by, and none where they are not', () => {
            // `a/b` is under `a`: the task has `a/b` and no other.
            const under = and(cond('tag', 'only', ['a/b']), cond('tag', 'includes', ['a']));
            expect(seedOfFilter(under).tags).toMatchObject({ exactly: ['a/b'], required: ['a/b'], offered: ['a/b'] });
            expect(evaluateFilter(made(under), under)).toBe(true);
            const none = { exactly: null, required: [], offered: [] };
            expect(seedOfFilter(and(cond('tag', 'only', ['a', 'b']), cond('tag', 'includes', ['c']))).tags).toMatchObject(none);
            expect(seedOfFilter(and(cond('tag', 'only', ['a']), cond('tag', 'excludes', ['A']))).tags).toMatchObject(none);
            expect(seedOfFilter(and(cond('tag', 'only', ['a']), cond('tag', 'only', ['a', 'b']))).tags).toMatchObject(none);
            expect(seedOfFilter(and(cond('tag', 'only', ['a', 'b']), cond('tag', 'only', ['B', 'A']))).tags).toMatchObject({ required: ['a', 'b'] });
            expect(seedOfFilter(and(cond('tag', 'only', ['a', '123']))).tags).toEqual({ clauses: [[]], exactly: null, required: [], offered: [] });
        });

        it('reads an "or" of tags into its clauses up to some, and any tags beyond them', () => {
            // Each item keeps the task from five tags: an "or" of k is 5^k clauses of one tag of each.
            const items = (k: number) => Array.from({ length: k }, (_, i) => and(cond('tag', 'excludes', [0, 1, 2, 3, 4].map(j => `t${i}${j}`))));
            expect(seedOfFilter(or(...items(3))).tags.clauses).toHaveLength(125);
            const many = or(...items(8));
            const started = Date.now();
            expect(seedOfFilter(many).tags).toEqual({ clauses: [], exactly: null, required: [], offered: [] });
            expect(Date.now() - started).toBeLessThan(1000);
            expect(evaluateFilter(makeTask({ tags: ['t00', 't10'] }), many)).toBe(true);
        });

        it('keeps the tags of "only" through an "or" as tags the task has, and as the only ones where both items name them', () => {
            const either = or(cond('tag', 'only', ['a', 'b']), and(cond('tag', 'includes', ['a']), cond('tag', 'includes', ['c'])));
            expect(seedOfFilter(either).tags).toMatchObject({ exactly: null, required: ['a'] });
            const both = or(cond('tag', 'only', ['a']), and(cond('tag', 'only', ['A']), cond('status', 'includes', ['x'])));
            expect(seedOfFilter(both).tags).toMatchObject({ exactly: ['a'], required: ['a'] });
        });
    });

    describe('a part of a filter, and two together', () => {
        const status = (...items: FilterItem[]) => seedOfFilter(and(...items)).status;

        it('tells a field any value, one of some, any but some, and none apart', () => {
            expect(status()).toEqual(possible('notIn'));
            expect(status(cond('status', 'includes', ['x', '/']))).toEqual(possible('in', 'x', '/'));
            expect(status(cond('status', 'excludes', ['x']))).toEqual(possible('notIn', 'x'));
            expect(status(cond('status', 'includes', ['x']), cond('status', 'excludes', ['x']))).toEqual(possible('in'));
        });

        it('reads a condition compiled alone as the filter of it alone', () => {
            const item = cond('due', 'equals', '2026-12-05T17:00');
            expect(seedOfExpr(compileFilter(and(item)), CTX)).toEqual(seedOfFilter(and(item), CTX));
            expect(seedOfExpr(compileFilter(and(item)), CTX).due).toEqual(possible('in', { date: '2026-12-05', time: '17:00' }));
        });

        it('gives of two what "and" gives of both', () => {
            const one = and(cond('status', 'includes', ['x', '/']), cond('tag', 'includes', ['a']), prop('Area', 'equals', 'home'));
            const all = and(cond('status', 'excludes', ['x']), cond('tag', 'excludes', ['a/b']), prop('area', 'equals', 'Home'), cond('color', 'includes', ['red']));
            const met = meetSeeds(seedOfExpr(compileFilter(one)), seedOfFilter(all));
            expect(met).toEqual(seedOfFilter(and(one, all)));
            expect(met.status).toEqual(possible('in', '/'));
            expect(met.properties.get('area')).toEqual(possible('in', { key: 'Area', value: text('home') }));
            expect(met.tags).toMatchObject({ required: ['a'], offered: ['a'] });
            expect(decidedSeed(met)).toEqual({ seed: { statusChar: '/' }, given: { color: 'red', tags: ['a'], properties: { area: { key: 'Area', value: text('home') } } }, notePath: null });
        });

        it('keeps a field two conditions name what no task holds of, the tags too', () => {
            const met = meetSeeds(seedOfFilter(and(cond('tag', 'includes', ['a']), cond('file', 'includes', ['a.md']))), seedOfFilter(and(cond('tag', 'excludes', ['a']), cond('file', 'includes', ['b.md']))));
            expect(met.note).toEqual(possible('in'));
            expect(met.tags).toMatchObject({ required: [], offered: [] });
            expect(meetSeeds(met, seedOfFilter(and(cond('tag', 'includes', ['c']))))).toEqual(seedOfFilter(and(cond('tag', 'includes', ['a']), cond('file', 'includes', ['a.md']), cond('tag', 'excludes', ['a']), cond('file', 'includes', ['b.md']), cond('tag', 'includes', ['c']))));
        });

        it('takes a seed of no filter as one that lets any be held', () => {
            const seed = seedOfFilter(or(and(cond('status', 'includes', ['x']), cond('tag', 'equals', ['a'])), cond('due', 'isNotSet')), CTX);
            expect(meetSeeds(seed, seedOfFilter(undefined))).toEqual(seed);
        });
    });

    describe('one laid over another', () => {
        it('gives what both give where they agree, as "and" does', () => {
            const base = seedOfFilter(and(cond('status', 'includes', ['x', '/']), cond('color', 'includes', ['red'])));
            const over = seedOfFilter(and(cond('status', 'includes', ['/'])));
            expect(laySeeds(base, over)).toEqual(meetSeeds(base, over));
            expect(decidedSeed(laySeeds(base, over))).toEqual({ seed: { statusChar: '/' }, given: { color: 'red' }, notePath: null });
        });

        it("takes the one laid over where the two leave a field no value, the other fields kept", () => {
            const base = seedOfFilter(and(cond('status', 'includes', ['x']), cond('tag', 'includes', ['a']), cond('file', 'includes', ['a.md'])));
            const laid = laySeeds(base, seedOfFilter(and(cond('status', 'includes', ['/']))));
            expect(laid.status).toEqual(possible('in', '/'));
            expect(decidedSeed(laid)).toEqual({ seed: { statusChar: '/' }, given: { tags: ['a'] }, notePath: 'a.md' });
        });

        it('keeps of a value the one laid over keeps out only what is left, and that one where nothing is', () => {
            const over = seedOfFilter(and(cond('status', 'excludes', [' ', 'x'])));
            expect(laySeeds(seedOfFilter(and(cond('status', 'includes', ['x', '?']))), over).status).toEqual(possible('in', '?'));
            expect(laySeeds(seedOfFilter(and(cond('status', 'includes', ['x']))), over).status).toEqual(possible('notIn', ' ', 'x'));
        });

        it('takes the tags laid over where the two name different tags each the only ones', () => {
            const laid = laySeeds(seedOfFilter(and(cond('tag', 'only', ['a']))), seedOfFilter(and(cond('tag', 'only', ['b']))));
            expect(laid.tags).toMatchObject({ exactly: ['b'], required: ['b'] });
        });
    });

    describe('agrees with the filter', () => {
        /**
         * A field: what the calculation lets it hold, a task holding a probe
         * of it, and whether a task holds a value the calculation gives, as
         * the engine says by the conditions naming the value.
         */
        interface Field<T> {
            possible(seed: FilterSeed): Possible<T>;
            task(probe: string): Task;
            holds(task: Task, value: T, clock: Clock): boolean;
        }
        type Clock = { startHour: number; now: Date };
        /** Whether a task holds a value, as the condition naming it says. */
        const named = <T>(naming: (value: T) => FilterItem) => (task: Task, value: T, clock: Clock) => evaluateFilter(task, and(naming(value)), clock);
        /**
         * Probes of a field under a filter. Where `exact` is false, the
         * calculation may let the field hold more than the filter does, as a
         * condition it does not read (`notContains`) or an "or" of "only"
         * leaves.
         */
        interface Case { filter: FilterState; probes: string[]; exact?: false; ctx?: typeof CTX }

        const momentText = (m: { date: string; time?: string }) => (m.time ? `${m.date}T${m.time}` : m.date);
        const dateField = (property: 'startDate' | 'endDate' | 'due', slot: 'start' | 'end' | 'due'): Field<{ date: string; time?: string } | null> => ({
            possible: seed => seed[slot],
            task: probe => {
                if (probe === '') return makeTask();
                if (property === 'due') return makeTask({ due: probe });
                const [date, time] = probe.split('T');
                return makeTask(property === 'startDate' ? { startDate: date, startTime: time } : { endDate: date, endTime: time });
            },
            holds: named(value => (value === null ? cond(property, 'isNotSet') : cond(property, 'equals', momentText(value)))),
        });
        const propertyValue = (probe: string) => (probe.startsWith('[')
            ? { type: 'list' as const, items: probe.slice(1, -1).split(',').map(item => PropertyMatch.query(item.trim()) as never) }
            : PropertyMatch.query(probe));

        const fields = {
            status: { possible: s => s.status, task: probe => makeTask({ statusChar: probe }), holds: named(v => cond('status', 'includes', [v])) } as Field<string>,
            color: { possible: s => s.color, task: probe => makeTask(probe === '' ? {} : { color: probe }), holds: named(v => cond('color', 'includes', [v])) } as Field<string>,
            note: { possible: s => s.note, task: probe => makeTask({ file: probe }), holds: named(v => cond('file', 'includes', [v])) } as Field<string>,
            property: {
                possible: s => s.properties.get('k') ?? possible<never>('notIn'),
                task: probe => {
                    const value = propertyValue(probe);
                    return makeTask(value.type === 'null' ? {} : { properties: { k: { key: 'k', value } } });
                },
                // Unquoted, a number or a boolean names the text of its spelling too, which the number alone is not.
                holds: (task, { value }, clock) => {
                    const equals = (spelling: string) => evaluateFilter(task, and(prop('k', 'equals', spelling)), clock);
                    if (value.type === 'list') return false;
                    if (value.type !== 'number' && value.type !== 'boolean') return equals(value.spelling);
                    return equals(value.spelling) && !equals(`"${value.spelling}"`);
                },
            } as Field<Property>,
            start: dateField('startDate', 'start'),
            end: dateField('endDate', 'end'),
            due: dateField('due', 'due'),
        };

        const cases: { [F in keyof typeof fields]: Case[] } = {
            status: [
                { filter: and(cond('status', 'includes', ['x', '/']), cond('status', 'excludes', ['x'])), probes: [' ', 'x', '/', '-'] },
                { filter: or(cond('status', 'includes', ['x']), and(cond('status', 'excludes', ['x']), cond('status', 'excludes', [' ']))), probes: [' ', 'x', '/', '-'] },
                { filter: and(cond('status', 'excludes', ['x', '/']), or(cond('status', 'includes', ['/', '-']), cond('status', 'includes', [' ']))), probes: [' ', 'x', '/', '-'] },
            ],
            color: [
                { filter: or(cond('color', 'includes', ['#ff0000']), cond('color', 'includes', ['blue'])), probes: ['ff0000', 'blue', 'red', ''] },
                { filter: and(cond('color', 'excludes', ['red'])), probes: ['red', 'blue', ''] },
            ],
            note: [
                { filter: and(cond('file', 'includes', ['a.md', 'b.md']), or(cond('file', 'excludes', ['a.md']), cond('file', 'includes', ['c.md']))), probes: ['a.md', 'b.md', 'c.md'] },
            ],
            property: [
                { filter: and(prop('k', 'equals', 'Home'), prop('K', 'equals', 'home')), probes: ['home', 'HOME', 'work', '', '"home"', '[home, x]', '[x, y]'] },
                { filter: or(prop('k', 'equals', '3'), prop('k', 'equals', '"3"')), probes: ['3', '3.0', '"3"', '4', '', '[3]', '["3", 4]'] },
                { filter: and(prop('k', 'equals', '"3"')), probes: ['3', '"3"', '4', '[3]'] },
                { filter: or(prop('k', 'equals', '3'), prop('k', 'equals', '3.0')), probes: ['3', '3.0', '"3"', '"3.0"', '"3.00"', '4', '', '["3.0"]'] },
                { filter: and(or(prop('k', 'equals', '3'), prop('k', 'equals', '3.0')), prop('k', 'equals', '"3.0"')), probes: ['3', '3.0', '"3"', '"3.0"', '4', ''] },
                { filter: and(prop('k', 'equals', '3'), prop('k', 'equals', '3.0')), probes: ['3', '3.0', '"3"', '"3.0"', '4', ''] },
                { filter: or(prop('k', 'equals', 'true'), and(prop('k', 'equals', 'TRUE'), prop('k', 'equals', '"True"'))), probes: ['true', 'True', '"true"', '"TRUE"', 'false', ''] },
                {
                    filter: and(cond('status', 'includes', [' ']), prop('k', 'equals', '3'), { property: 'property', operator: 'notContains', key: 'k', value: '4' }),
                    probes: ['3', '3.0', '"3"', '4', '', '[3, 5]', '[3, 4]'],
                    exact: false,
                },
            ],
            start: [
                { filter: and(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-01T09:00')), probes: ['2026-12-01', '2026-12-01T09:00', '2026-12-01T10:00', '2026-12-02', ''] },
                {
                    filter: or(cond('startDate', 'equals', '2026-12-01'), cond('startDate', 'equals', '2026-12-01T03:00')),
                    probes: ['2026-12-01', '2026-12-01T03:00', '2026-12-01T04:59', '2026-12-01T05:00', '2026-12-02T03:00', ''],
                    ctx: { ...CTX, startHour: 5 },
                },
            ],
            end: [
                { filter: and(cond('endDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-02T00:00')), probes: ['2026-12-01', '2026-12-02', '2026-12-02T00:00', '2026-12-01T12:00', ''] },
            ],
            due: [
                { filter: or(cond('due', 'equals', '2026-12-05'), cond('due', 'isNotSet')), probes: ['2026-12-05', '2026-12-05T17:00', '2026-12-06', ''] },
                { filter: and(cond('due', 'isSet'), or(cond('due', 'equals', '2026-12-05T17:00'), cond('due', 'equals', '2026-12-05'))), probes: ['2026-12-05', '2026-12-05T17:00', '2026-12-06T00:00', ''] },
            ],
        };

        for (const name of Object.keys(fields) as (keyof typeof fields)[]) {
            it(`shows a task holding a value of the ${name} the calculation lets it hold, and no task holding one it does not`, () => {
                const field = fields[name] as Field<unknown>;
                for (const { filter, probes, exact, ctx = CTX } of cases[name]) {
                    const clock = { startHour: ctx.startHour, now: ctx.now };
                    const p = field.possible(seedOfFilter(filter, ctx));
                    for (const probe of probes) {
                        const task = field.task(probe);
                        const listed = p.values.some(v => field.holds(task, v, clock));
                        const shown = evaluateFilter(task, filter, clock);
                        const held = (p.kind === 'in') === listed;
                        // A task the filter shows holds a value the calculation lets the field hold.
                        if (shown) expect({ filter, probe, held }).toEqual({ filter, probe, held: true });
                        if (exact !== false) expect({ filter, probe, shown }).toEqual({ filter, probe, shown: held });
                    }
                    // A task made of what the calculation gives, where it holds a value of the field (an end's time is not given without a start's), is shown.
                    const task = made(filter, ctx);
                    if (p.kind === 'in' && p.values.some(v => field.holds(task, v, clock))) {
                        expect(evaluateFilter(task, filter, clock)).toBe(true);
                    }
                }
            });
        }

        it('shows a task holding tags the calculation lets it have, and no task holding others', () => {
            const meets = (tags: readonly string[], { tag, under, yes }: TagLiteral) =>
                tags.some(t => (under ? TagRule.isUnder(t, tag) : TagRule.key(t) === TagRule.key(tag))) === yes;
            const lets = (seed: FilterSeed, tags: readonly string[]) => {
                const { clauses, exactly } = seed.tags;
                const keys = new Set(tags.map(TagRule.key));
                return clauses.every(c => c.some(l => meets(tags, l)))
                    && (exactly === null || (exactly.length === keys.size && exactly.every(t => keys.has(TagRule.key(t)))));
            };
            const tagCases: { filter: FilterState; probes: string[][]; exact?: false }[] = [
                { filter: and(cond('tag', 'includes', ['a']), cond('tag', 'excludes', ['a/b'])), probes: [['a'], ['a/b'], ['a/c'], ['a', 'a/b'], ['b'], []] },
                { filter: and(cond('tag', 'equals', ['A']), cond('tag', 'excludes', ['a/b'])), probes: [['a'], ['a', 'a/b'], ['a/c'], ['a/b']] },
                { filter: and(cond('tag', 'only', ['a/b']), cond('tag', 'includes', ['a'])), probes: [['a/b'], ['a/b', 'a'], ['a'], ['A/B'], []] },
                { filter: and(cond('tag', 'only', ['a', 'b']), cond('tag', 'includes', ['c'])), probes: [['a', 'b'], ['a', 'b', 'c'], ['c']] },
                { filter: and(cond('tag', 'only', ['a', 'b']), cond('tag', 'excludes', ['c'])), probes: [['a', 'b'], ['b', 'A'], ['a'], ['a', 'b', 'c'], ['a', 'b', 'd']] },
                { filter: and(cond('tag', 'only', ['a', '123'])), probes: [['a'], ['a', 'b'], []] },
                { filter: or(cond('tag', 'only', ['a', 'b']), and(cond('tag', 'includes', ['a']), cond('tag', 'includes', ['c']))), probes: [['a', 'b'], ['a', 'c'], ['a', 'b', 'x'], ['b']], exact: false },
            ];
            for (const { filter, probes, exact } of tagCases) {
                const seed = seedOfFilter(filter);
                for (const tags of probes) {
                    const shown = evaluateFilter(makeTask({ tags }), filter);
                    const held = lets(seed, tags);
                    if (shown) expect({ filter, tags, held }).toEqual({ filter, tags, held: true });
                    if (exact !== false) expect({ filter, tags, shown }).toEqual({ filter, tags, shown: held });
                }
            }
        });

        it('shows a task holding every tag the calculation requires', () => {
            const filters = [
                and(cond('tag', 'includes', ['a']), or(and(cond('tag', 'equals', ['b']), cond('tag', 'includes', ['c'])), and(cond('tag', 'includes', ['c']), cond('tag', 'includes', ['b'])))),
                and(cond('tag', 'only', ['a', 'b']), cond('tag', 'excludes', ['c'])),
            ];
            for (const filter of filters) {
                const { required } = seedOfFilter(filter).tags;
                expect(required.length).toBeGreaterThan(0);
                expect(evaluateFilter(makeTask({ tags: [...required] }), filter)).toBe(true);
                for (const tag of required) expect(evaluateFilter(makeTask({ tags: required.filter(t => t !== tag) }), filter)).toBe(false);
            }
        });
    });
});
