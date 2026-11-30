import { describe, it, expect } from 'vitest';
import type { Task } from '../../../src/types';
import { decidedSeed, meetSeeds as meetIn, seedOfExpr as seedOfExprIn, seedOfFilter as seedIn, type FilterSeed, type Possible } from '../../../src/services/filter/FilterSeed';
import type { FilterExpr } from '../../../src/services/filter/FilterExpr';
import { compileFilter } from '../../../src/services/filter/FilterExpr';
import type { FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { PropertyMatch } from '../../../src/services/filter/PropertyMatch';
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

/** What a task made to meet `filter` opens with. */
function decided(filter: FilterState | undefined, ctx = CTX) {
    return decidedSeed(seedOfFilter(filter, ctx));
}

/** A task made of what the filter names, the given values inherited, in the note it names: what the filter shows once it is made. */
function made(filter: FilterState): Task {
    const { seed, given, notePath } = decided(filter, CTX);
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
            expect(seedOfFilter(and(cond('due', 'isSet'), cond('due', 'equals', '2026-12-01'))).due)
                .toEqual(possible('in', { date: '2026-12-01' }));
            expect(seedOfFilter(and(cond('startDate', 'after', '2026-12-01'), cond('startDate', 'equals', { from: '2026-12-01' }))).start)
                .toEqual(possible('notIn'));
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

    describe('agrees with the filter', () => {
        type Field = 'status' | 'color' | 'note' | 'property';
        const withValue = (field: Field, value: string): Task => {
            switch (field) {
                case 'status': return makeTask({ statusChar: value });
                case 'color': return makeTask(value === '' ? {} : { color: value });
                case 'note': return makeTask({ file: value });
                case 'property': {
                    const typed = PropertyMatch.query(value);
                    return makeTask(typed.type === 'null' ? {} : { properties: { k: { key: 'k', value: typed } } });
                }
            }
        };
        const possibleOf = (values: FilterSeed, field: Field): Possible<string> => {
            if (field !== 'property') return values[field];
            const p = values.properties.get('k') ?? possible<never>('notIn');
            return { kind: p.kind, values: p.values.map(v => v.value.type === 'list' ? '' : v.value.spelling) };
        };
        const cases: { field: Field; filter: FilterState; probes: string[] }[] = [
            { field: 'status', filter: and(cond('status', 'includes', ['x', '/']), cond('status', 'excludes', ['x'])), probes: [' ', 'x', '/', '-'] },
            { field: 'status', filter: or(cond('status', 'includes', ['x']), and(cond('status', 'excludes', ['x']), cond('status', 'excludes', [' ']))), probes: [' ', 'x', '/', '-'] },
            { field: 'status', filter: and(cond('status', 'excludes', ['x', '/']), or(cond('status', 'includes', ['/', '-']), cond('status', 'includes', [' ']))), probes: [' ', 'x', '/', '-'] },
            { field: 'color', filter: or(cond('color', 'includes', ['#ff0000']), cond('color', 'includes', ['blue'])), probes: ['ff0000', 'blue', 'red', ''] },
            { field: 'color', filter: and(cond('color', 'excludes', ['red'])), probes: ['red', 'blue', ''] },
            { field: 'note', filter: and(cond('file', 'includes', ['a.md', 'b.md']), or(cond('file', 'excludes', ['a.md']), cond('file', 'includes', ['c.md']))), probes: ['a.md', 'b.md', 'c.md'] },
            { field: 'property', filter: and(prop('k', 'equals', 'Home'), prop('K', 'equals', 'home')), probes: ['home', 'HOME', 'work', ''] },
            { field: 'property', filter: and(cond('status', 'includes', [' ']), prop('k', 'equals', '3'), { property: 'property', operator: 'notContains', key: 'k', value: '4' }), probes: ['3', '3.0', '4', ''] },
        ];

        it('shows a task holding a value the calculation lets the field hold, and no task holding one it does not', () => {
            for (const { field, filter, probes } of cases) {
                const p = possibleOf(seedOfFilter(filter, CTX), field);
                for (const probe of probes) {
                    const listed = p.values.some(v => field === 'property'
                        ? PropertyMatch.equals(PropertyMatch.query(probe), PropertyMatch.query(v)) && PropertyMatch.equals(PropertyMatch.query(v), PropertyMatch.query(probe))
                        : v === probe);
                    const held = (p.kind === 'in') === listed;
                    expect({ field, filter, probe, shown: evaluateFilter(withValue(field, probe), filter) }).toEqual({ field, filter, probe, shown: held });
                }
                if (p.kind === 'in' && p.values.length === 1) expect(evaluateFilter(made(filter), filter)).toBe(true);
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
