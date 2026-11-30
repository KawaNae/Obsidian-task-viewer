import { describe, it, expect } from 'vitest';
import { TVInlineParser } from '../../../src/services/parsing/tv-inline/TVInlineParser';
import { TasksPluginParser } from '../../../src/services/parsing/tv-inline/TasksPluginParser';
import { DayPlannerParser } from '../../../src/services/parsing/tv-inline/DayPlannerParser';
import { readDateBlock } from '../../../src/services/parsing/tv-inline/DateBlock';
import type { TasksPluginMapping } from '../../../src/types';

/**
 * A line that writes no start date gives its task no start date: the field
 * holds no value, as an end, a time or a due the line does not write holds
 * none, whichever notation the line is read in.
 */

const tvInline = new TVInlineParser();

describe('a tv-inline line with no start date', () => {
    it.each([
        ['- [ ] a @>>2026-10-04'],
        ['- [ ] a'],
        ['- [ ] a @10:00'],
        ['- [ ] a @>'],
        ['- [ ] a @2026-02-30'],
    ])('%j reads with no start date', (line) => {
        const task = tvInline.parse(line, 'note.md', 0)!;
        expect(task.startDate).toBeUndefined();
    });

    it('reads a written start date as written', () => {
        expect(tvInline.parse('- [ ] a @2026-10-04', 'note.md', 0)!.startDate).toBe('2026-10-04');
    });

    it.each([['@>>2026-10-04'], ['@10:00'], ['@>'], ['@2026-02-30']])('the block %j says no start date', (block) => {
        expect(readDateBlock(`a ${block}`)!.values.startDate).toBeUndefined();
    });
});

describe('a line with no start date reads alike in each notation', () => {
    const mapping: TasksPluginMapping = { start: 'startDate', scheduled: 'startDate', due: 'due' };
    const tasks = new TasksPluginParser(mapping);
    const dayPlanner = new DayPlannerParser();

    it.each([
        ['tv-inline', () => tvInline.parse('- [ ] a @>>2026-10-04', 'note.md', 0)],
        ['tasks-plugin', () => tasks.parse('- [ ] a 📅 2026-10-04', 'note.md', 0)],
        ['day-planner', () => dayPlanner.parse('- [ ] 10:00 a', 'note.md', 0)],
    ])('%s', (parserId, parse) => {
        const task = parse()!;
        expect(task.parserId).toBe(parserId);
        expect(task.startDate).toBeUndefined();
        expect(task.endDate).toBeUndefined();
    });
});
