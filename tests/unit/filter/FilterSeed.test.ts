import { describe, it, expect } from 'vitest';
import { seedOfFilter } from '../../../src/services/filter/FilterSeed';
import type { FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { cond, evaluateFilter } from '../helpers/filterContext';
import { makeTask } from '../helpers/makeTask';

const and = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'and' });
const or = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'or' });

/** A clock at noon of 2026-12-01, the day starting at midnight. */
const CTX = { weekStartDay: 1 as const, startHour: 0, now: new Date(2026, 11, 1, 12, 0) };

/** A task made of what the filter names, the given values inherited, in the note it names: what the filter shows once it is made. */
function made(filter: FilterState): ReturnType<typeof makeTask> {
    const { seed, given, notePath } = seedOfFilter(filter, CTX);
    return makeTask({ statusChar: seed.statusChar ?? ' ', file: notePath ?? 'note.md', cascadeContext: given, tags: [] });
}

describe('seedOfFilter', () => {
    it('takes nothing of no filter, or of an empty one', () => {
        expect(seedOfFilter(undefined)).toEqual({ seed: {}, given: {}, notePath: null });
        expect(seedOfFilter(and())).toEqual({ seed: {}, given: {}, notePath: null });
    });

    it('puts the status in the seed, and the values a place may give in what is given', () => {
        const filter = and(
            cond('status', 'includes', ['/']),
            cond('color', 'includes', ['#ff0000']),
            cond('linestyle', 'includes', ['dashed']),
            cond('tag', 'includes', ['work']),
            cond('tag', 'equals', ['team/a']),
            { property: 'property', operator: 'equals', key: 'Area', value: 'home' },
            cond('file', 'includes', ['Projects/A.md']),
        );
        expect(seedOfFilter(filter)).toEqual({
            seed: { statusChar: '/' },
            given: {
                color: 'ff0000',
                linestyle: 'dashed',
                tags: ['work', 'team/a'],
                properties: { area: { key: 'Area', value: { type: 'text', text: 'home', spelling: 'home' } } },
            },
            notePath: 'Projects/A.md',
        });
        expect(evaluateFilter(made(filter), filter)).toBe(true);
    });

    it('reads groups of "and" in groups of "and", and a group of one, as one; a group of "or" with more gives nothing', () => {
        const filter = and(
            and(cond('color', 'includes', ['red']), or(cond('tag', 'includes', ['a']))),
            or(cond('status', 'includes', ['x']), cond('status', 'includes', ['-'])),
        );
        expect(seedOfFilter(filter)).toEqual({ seed: {}, given: { color: 'red', tags: ['a'] }, notePath: null });
    });

    it('takes a list and the view filter applied to it as one filter', () => {
        const list = and(cond('parent', 'isNotSet'), cond('tag', 'includes', ['work']));
        const view = and(cond('color', 'includes', ['blue']));
        expect(seedOfFilter({ filters: [list, view], logic: 'and' }).given).toEqual({ color: 'blue', tags: ['work'] });
    });

    it('takes nothing of a negative operator, a value set or not, more than one value, or a parent\'s condition', () => {
        const filter = and(
            cond('status', 'excludes', ['x']),
            cond('color', 'includes', ['red', 'blue']),
            cond('tag', 'excludes', ['a']),
            cond('tag', 'only', ['b']),
            cond('tag', 'includes', ['c'], 'parent'),
            cond('content', 'contains', 'meeting'),
            cond('due', 'isSet'),
            { property: 'property', operator: 'contains', key: 'area', value: 'ho' },
            { property: 'property', operator: 'isSet', key: 'area' },
            cond('file', 'includes', ['a.md', 'b.md']),
        );
        expect(seedOfFilter(filter)).toEqual({ seed: {}, given: {}, notePath: null });
    });

    it('gives no field two conditions name different values of, and one they name alike', () => {
        const filter = and(
            cond('status', 'includes', ['x']),
            cond('status', 'includes', [' ']),
            cond('color', 'includes', ['red']),
            cond('color', 'includes', ['#red']),
            { property: 'property', operator: 'equals', key: 'area', value: 'home' },
            { property: 'property', operator: 'equals', key: 'Area', value: 'work' },
            cond('file', 'includes', ['a.md']),
            cond('file', 'includes', ['b.md']),
        );
        expect(seedOfFilter(filter)).toEqual({ seed: {}, given: { color: 'red' }, notePath: null });
    });

    it('gives a custom property two conditions name alike once, its key\'s case and its value\'s spelling aside, keyed as the first names it', () => {
        const filter = and(
            { property: 'property', operator: 'equals', key: 'Area', value: 'home' },
            { property: 'property', operator: 'equals', key: 'area', value: 'home' },
            { property: 'property', operator: 'equals', key: 'n', value: '3' },
            { property: 'property', operator: 'equals', key: 'N', value: '3.0' },
        );
        expect(seedOfFilter(filter).given).toEqual({
            properties: {
                area: { key: 'Area', value: { type: 'text', text: 'home', spelling: 'home' } },
                n: { key: 'n', value: { type: 'number', number: 3, spelling: '3' } },
            },
        });
        expect(evaluateFilter(made(filter), filter)).toBe(true);
    });

    it('gives each tag once, its case aside, and none that is no tag', () => {
        const filter = and(cond('tag', 'includes', ['Work']), cond('tag', 'equals', ['work']), cond('tag', 'includes', ['has space']));
        expect(seedOfFilter(filter).given).toEqual({ tags: ['Work'] });
    });

    it('gives a custom property its type as a line reads it, and none for a value that reads as no value or a key a line cannot hold', () => {
        expect(seedOfFilter(and({ property: 'property', operator: 'equals', key: 'n', value: '3' })).given)
            .toEqual({ properties: { n: { key: 'n', value: { type: 'number', number: 3, spelling: '3' } } } });
        expect(seedOfFilter(and({ property: 'property', operator: 'equals', key: 'n', value: '' })).given).toEqual({});
        expect(seedOfFilter(and({ property: 'property', operator: 'equals', key: 'a:b', value: 'x' })).given).toEqual({});
    });

    it('gives the start, the end and the due a date, or a date and a time, that the filter shows', () => {
        const dates = and(cond('startDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-03'), cond('due', 'equals', '2026-12-05T17:00'));
        expect(seedOfFilter(dates).given).toEqual({ startDate: '2026-12-01', endDate: '2026-12-03', due: '2026-12-05T17:00' });
        expect(evaluateFilter(made(dates), dates)).toBe(true);

        const times = and(cond('startDate', 'equals', '2026-12-01T09:00'), cond('endDate', 'equals', '2026-12-01T10:00'));
        expect(seedOfFilter(times).given).toEqual({ startDate: '2026-12-01', startTime: '09:00', endDate: '2026-12-01', endTime: '10:00' });
        expect(evaluateFilter(made(times), times)).toBe(true);
    });

    it('gives an end alone a date, and no end of a time without a start\'s time', () => {
        const end = and(cond('endDate', 'equals', '2026-12-03'));
        expect(seedOfFilter(end).given).toEqual({ endDate: '2026-12-03' });
        expect(evaluateFilter(made(end), end)).toBe(true);
        expect(seedOfFilter(and(cond('endDate', 'equals', '2026-12-03T10:00'))).given).toEqual({});
        expect(seedOfFilter(and(cond('startDate', 'equals', '2026-12-01'), cond('endDate', 'equals', '2026-12-03T10:00'))).given)
            .toEqual({ startDate: '2026-12-01' });
    });

    it('gives a preset of one day as the clock counts it, and nothing of a range, a comparison or a preset of more days', () => {
        const today = and(cond('startDate', 'equals', { preset: 'today' }));
        expect(seedOfFilter(today, CTX).given).toEqual({ startDate: '2026-12-01' });
        expect(evaluateFilter(made(today), today, { now: CTX.now })).toBe(true);
        expect(seedOfFilter(today).given).toEqual({});
        expect(seedOfFilter(and(
            cond('startDate', 'equals', { preset: 'thisWeek' }),
            cond('due', 'equals', { from: '2026-12-01', to: '2026-12-02' }),
            cond('endDate', 'before', '2026-12-01'),
        ), CTX).given).toEqual({});
    });
});
