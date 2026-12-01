import { describe, it, expect } from 'vitest';
import { cond, evaluateFilter, testContext } from '../helpers/filterContext';
import { makeTask } from '../helpers/makeTask';
import { unmetOf, type Unmet } from '../../../src/services/filter/FilterUnmet';
import type { FilterCondition, FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { toDisplayTask } from '../../../src/services/display/DisplayTaskConverter';
import type { Task } from '../../../src/types';

const and = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'and' });
const or = (...filters: FilterItem[]): FilterState => ({ filters, logic: 'or' });

/** The week on Monday, now Sunday 2026-10-04 12:00. */
const NOW = { now: new Date(2026, 9, 4, 12, 0) };

const parent = makeTask({ id: 'p', tags: ['project'], childIds: ['c'] });
const tasks: Record<string, Task> = {
    plain: makeTask({ id: 'plain' }),
    work: makeTask({ id: 'work', tags: ['work'], statusChar: 'x', color: 'red' }),
    dated: makeTask({ id: 'dated', startDate: '2026-09-30', endDate: '2026-10-06', tags: ['home'] }),
    child: makeTask({ id: 'c', parentId: 'p', tags: ['work'], due: '2026-10-02' }),
};
const lookup = (id: string) => (id === 'p' ? parent : Object.values(tasks).find(task => task.id === id));
const ctx = testContext({ ...NOW, taskLookup: lookup });

const unmet = (task: Task, filter: FilterState): Unmet[] => unmetOf(toDisplayTask(task, 0, lookup), filter, ctx);
/** `c` unmet, at the index `at` gives in each group down to it. */
const condition = (c: FilterCondition, ...at: number[]): Unmet => ({ kind: 'condition', condition: c, at });

const WORK = cond('tag', 'includes', ['work']);
const HOME = cond('tag', 'includes', ['home']);
const DONE = cond('status', 'includes', ['x']);
const RED = cond('color', 'includes', ['red']);

describe('unmetOf', () => {
    it('is nothing for a task that meets the filter, and each condition of an and it fails', () => {
        expect(unmet(tasks.work, and(WORK, DONE))).toEqual([]);
        expect(unmet(tasks.plain, and(WORK, DONE, RED))).toEqual([condition(WORK, 0), condition(DONE, 1), condition(RED, 2)]);
        expect(unmet(tasks.dated, and(WORK, HOME))).toEqual([condition(WORK, 0)]);
    });

    it('reads an and within an and as part of it', () => {
        expect(unmet(tasks.plain, and(WORK, and(DONE, and(RED))))).toEqual([condition(WORK, 0), condition(DONE, 1, 0), condition(RED, 1, 1, 0)]);
    });

    it('is nothing for an or any branch of which is met, and a choice of its branches where none is', () => {
        expect(unmet(tasks.dated, or(WORK, HOME))).toEqual([]);
        expect(unmet(tasks.plain, or(WORK, HOME))).toEqual([{ kind: 'anyOf', branches: [[condition(WORK, 0)], [condition(HOME, 1)]] }]);
    });

    it('keeps a branch of more than one condition whole, and reads an or within an or as more branches of it', () => {
        expect(unmet(tasks.plain, or(and(WORK, DONE), or(HOME, RED)))).toEqual([{
            kind: 'anyOf',
            branches: [[condition(WORK, 0, 0), condition(DONE, 0, 1)], [condition(HOME, 1, 0)], [condition(RED, 1, 1)]],
        }]);
    });

    it('reads an or of one branch as that branch', () => {
        expect(unmet(tasks.plain, and(or(and(WORK, DONE))))).toEqual([condition(WORK, 0, 0, 0), condition(DONE, 0, 0, 1)]);
    });

    it('says where a condition stands in the filter, the same whatever else of it is met', () => {
        const filter = and(or(WORK, DONE), or(HOME, RED));
        expect(unmet(tasks.plain, filter)).toEqual([
            { kind: 'anyOf', branches: [[condition(WORK, 0, 0)], [condition(DONE, 0, 1)]] },
            { kind: 'anyOf', branches: [[condition(HOME, 1, 0)], [condition(RED, 1, 1)]] },
        ]);
        expect(unmet(makeTask({ id: 'w', tags: ['work'] }), filter)).toEqual([
            { kind: 'anyOf', branches: [[condition(HOME, 1, 0)], [condition(RED, 1, 1)]] },
        ]);
    });

    it('reads an empty group, of either logic, as met: an empty or in an and constrains nothing, and meets an or it is a branch of', () => {
        expect(unmet(tasks.plain, and(or(), WORK))).toEqual([condition(WORK, 1)]);
        expect(unmet(tasks.plain, or(WORK, and()))).toEqual([]);
        expect(unmet(tasks.plain, or())).toEqual([]);
    });

    it('does not list a condition whose value is not chosen yet', () => {
        expect(unmet(tasks.plain, and(cond('tag', 'excludes', []), cond('due', 'equals', ''), WORK))).toEqual([condition(WORK, 2)]);
    });

    it('lists a condition on the ancestors, or its negation, as the condition itself', () => {
        const project = cond('tag', 'includes', ['project'], 'parent');
        const notProject = cond('tag', 'excludes', ['project'], 'parent');
        expect(unmet(tasks.child, and(project))).toEqual([]);
        expect(unmet(tasks.plain, and(project))).toEqual([condition(project, 0)]);
        expect(unmet(tasks.child, and(notProject))).toEqual([condition(notProject, 0)]);
        // No ancestor has it: a task with none meets the negation.
        expect(unmet(tasks.plain, and(notProject))).toEqual([]);
    });

    it('lists a period\'s negation as one condition, a task with no span failing it', () => {
        const notThisWeek = { property: 'period', operator: 'notOverlaps', value: { preset: 'thisWeek' } } as const;
        expect(unmet(tasks.dated, and(notThisWeek))).toEqual([condition(notThisWeek, 0)]);
        expect(unmet(tasks.plain, and(notThisWeek))).toEqual([condition(notThisWeek, 0)]);
    });

    describe('is nothing exactly where the views show the task', () => {
        const filters: Record<string, FilterState> = {
            'and': and(WORK, DONE),
            'or': or(WORK, HOME),
            'nested': and(or(and(WORK, DONE), HOME), or(RED, cond('due', 'isSet'))),
            'or of ors': or(or(WORK, DONE), or(and(HOME, RED), and())),
            'empty or': and(or(), cond('tag', 'excludes', ['home'])),
            'empty top': and(),
            'empty top or': or(),
            'unfinished': or(cond('status', 'includes', []), WORK),
            'unfinished only': or(cond('property', 'equals')),
            'parent': or(cond('tag', 'includes', ['project'], 'parent'), DONE),
            'parent negated': and(cond('tag', 'excludes', ['project'], 'parent'), cond('parent', 'isNotSet')),
            'period negated': or(
                { property: 'period', operator: 'notOverlaps', value: { preset: 'thisWeek' } },
                { property: 'period', operator: 'notWithin', value: { from: '2026-10-01' } },
            ),
            'dates': and(cond('due', 'before', { preset: 'today' }), cond('startDate', 'isNotSet')),
        };
        const cases = Object.entries(filters).flatMap(([name, filter]) =>
            Object.entries(tasks).map(([taskName, task]) => [`${name} on ${taskName}`, filter, task] as const));

        it.each(cases)('%s', (_, filter, task) => {
            expect(unmet(task, filter).length === 0).toBe(evaluateFilter(task, filter, { ...NOW, taskLookup: lookup }));
        });

        it('both answers differ among the cases: the table is not all met or all unmet', () => {
            const answers = new Set(cases.map(([, filter, task]) => unmet(task, filter).length === 0));
            expect(answers).toEqual(new Set([true, false]));
        });
    });
});
