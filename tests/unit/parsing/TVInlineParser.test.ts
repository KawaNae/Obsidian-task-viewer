import { describe, it, expect } from 'vitest';
import { TVInlineParser } from '../../../src/services/parsing/tv-inline/TVInlineParser';
import type { Task } from '../../../src/types';
import { formatRow } from '../../../src/services/parsing/TaskLineFormat';
import { nameOutsideIndex, readLine } from '../helpers/readLine';
import { makeTask as baseMakeTask } from '../helpers/makeTask';
import { t } from '../../../src/i18n';

const parser = new TVInlineParser();

/** Helper to build a minimal Task for formatRow testing. */
function makeTask(overrides: Partial<Task>): Task {
    return baseMakeTask({
        id: 'test:file.md:ln:1',
        file: 'file.md',
        line: 0,
        content: 'task',
        statusChar: ' ',
        indent: 0,
        childIds: [],
        childLines: [],
        tags: [],
        originalText: '- [ ] task @2026-01-01',
        parserId: 'tv-inline',
        ...overrides,
    });
}

describe('TVInlineParser', () => {
    describe('parse', () => {
        it('parses basic date-only task', () => {
            const result = parser.parse('- [ ] hello @2026-01-15', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.content).toBe('hello');
            expect(result!.statusChar).toBe(' ');
            expect(result!.startDate).toBe('2026-01-15');
            expect(result!.startTime).toBeUndefined();
            expect(result!.endDate).toBeUndefined();
            expect(result!.endTime).toBeUndefined();
            expect(result!.due).toBeUndefined();
        });

        it('parses date with time', () => {
            const result = parser.parse('- [ ] meeting @2026-01-15T09:00', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startDate).toBe('2026-01-15');
            expect(result!.startTime).toBe('09:00');
        });

        it('parses start>end range', () => {
            const result = parser.parse('- [ ] event @2026-01-15T09:00>2026-01-15T17:00', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startDate).toBe('2026-01-15');
            expect(result!.startTime).toBe('09:00');
            expect(result!.endDate).toBe('2026-01-15');
            expect(result!.endTime).toBe('17:00');
        });

        it('parses start>end>due', () => {
            const result = parser.parse('- [ ] task @2026-01-15>2026-01-16>2026-01-20', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startDate).toBe('2026-01-15');
            expect(result!.endDate).toBe('2026-01-16');
            expect(result!.due).toBe('2026-01-20');
        });

        it('parses time-only start', () => {
            const result = parser.parse('- [ ] task @T09:00', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startDate).toBeUndefined();
            expect(result!.startTime).toBe('09:00');
        });

        it('parses same-day end time', () => {
            const result = parser.parse('- [ ] task @2026-01-15T09:00>17:00', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startTime).toBe('09:00');
            expect(result!.endTime).toBe('17:00');
            expect(result!.endDate).toBeUndefined();
        });

        it('parses completed status', () => {
            const result = parser.parse('- [x] done @2026-01-15', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.statusChar).toBe('x');
        });

        it('parses flow commands into an executable program', () => {
            const result = readLine('- [ ] task @2026-01-15 ==> move([[#target]])');
            expect(result).not.toBeNull();
            expect(result!.flow?.raw).toBe('move([[#target]])');
            expect(result!.flow?.program?.move).toBeDefined();
            expect(result!.validation).toBeUndefined();
        });

        it('keeps raw and surfaces diagnostics for invalid flow', () => {
            const result = readLine('- [ ] task @2026-01-15 ==> evry mon');
            expect(result).not.toBeNull();
            expect(result!.flow?.raw).toBe('evry mon');
            expect(result!.flow?.program).toBeNull();
            expect(result!.flow?.diagnostics.length).toBeGreaterThan(0);
            expect(result!.validation?.severity).toBe('error');
        });

        it('flags legacy repeat() syntax as an unknown clause', () => {
            const result = readLine('- [ ] task @2026-01-15 ==> repeat(weekly)');
            expect(result!.flow?.program).toBeNull();
            expect(result!.flow?.diagnostics.some(d => d.code === 'flow.unknown-head')).toBe(true);
        });

        it('cuts the command off the content and reads none of it: the note is read for that', () => {
            const result = parser.parse('- [ ] task @2026-01-15 ==> evry mon', 'test.md', 0);
            expect(result!.content).toBe('task');
            expect(result!.flow).toBeUndefined();
            expect(result!.validation).toBeUndefined();
        });

        it('parses block id', () => {
            const result = parser.parse('- [ ] task @2026-01-15 ^abc123', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.blockId).toBe('abc123');
        });

        it('extracts tags from content', () => {
            const result = parser.parse('- [ ] task #important #urgent @2026-01-15', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.tags).toContain('important');
            expect(result!.tags).toContain('urgent');
        });

        it('returns null for non-task line', () => {
            expect(parser.parse('just text', 'test.md', 0)).toBeNull();
            expect(parser.parse('- plain list', 'test.md', 0)).toBeNull();
            expect(parser.parse('', 'test.md', 0)).toBeNull();
        });

        it('parses bare checkbox (no date/command) as a no-scheduling task', () => {
            const result = parser.parse('- [ ] no date here', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.content).toBe('no date here');
            expect(result!.startDate).toBeUndefined();
            expect(result!.startTime).toBeUndefined();
            expect(result!.endDate).toBeUndefined();
            expect(result!.endTime).toBeUndefined();
            expect(result!.due).toBeUndefined();
            expect(result!.flow).toBeUndefined();
        });

        it('parses with asterisk marker', () => {
            const result = parser.parse('* [ ] star task @2026-03-01', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.content).toBe('star task');
            expect(result!.startDate).toBe('2026-03-01');
        });

        it('parses with plus marker', () => {
            const result = parser.parse('+ [ ] plus task @2026-03-01', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.content).toBe('plus task');
        });

        it('parses with numbered marker', () => {
            const result = parser.parse('1. [ ] numbered task @2026-03-01', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.content).toBe('numbered task');
        });

        it('parses flow-command-only task (no date)', () => {
            const result = readLine('- [ ] task ==> at(today + 3d)');
            expect(result).not.toBeNull();
            expect(result!.flow?.program?.schedule).toMatchObject({ kind: 'at' });
            expect(result!.startDate).toBeUndefined();
        });

        it('parses empty end segment (@start>>due)', () => {
            const result = parser.parse('- [ ] task @2026-01-15>>2026-02-01', 'test.md', 0);
            expect(result).not.toBeNull();
            expect(result!.startDate).toBe('2026-01-15');
            expect(result!.endDate).toBeUndefined();
            expect(result!.due).toBe('2026-02-01');
        });
    });

    describe('formatRow', () => {
        it('formats basic task', () => {
            const task = makeTask({
                content: 'hello',
                startDate: '2026-01-15',
            });
            expect(formatRow(task)).toBe('- [ ] hello @2026-01-15');
        });

        it('formats task with time', () => {
            const task = makeTask({
                content: 'meeting',
                startDate: '2026-01-15',
                startTime: '09:00',
            });
            expect(formatRow(task)).toBe('- [ ] meeting @2026-01-15T09:00');
        });

        it('formats task with end date/time', () => {
            const task = makeTask({
                content: 'event',
                startDate: '2026-01-15',
                startTime: '09:00',
                endDate: '2026-01-15',
                endTime: '17:00',
            });
            expect(formatRow(task)).toBe('- [ ] event @2026-01-15T09:00>17:00');
        });

        it('formats task with due', () => {
            const task = makeTask({
                content: 'task',
                startDate: '2026-01-15',
                due: '2026-01-20',
            });
            expect(formatRow(task)).toBe('- [ ] task @2026-01-15>>2026-01-20');
        });

        it('formats task with different end date', () => {
            const task = makeTask({
                content: 'multi-day',
                startDate: '2026-01-15',
                endDate: '2026-01-17',
            });
            expect(formatRow(task)).toBe('- [ ] multi-day @2026-01-15>2026-01-17');
        });

        it('formats flow raw verbatim (round-trip contract)', () => {
            const task = makeTask({
                content: 'task',
                startDate: '2026-01-15',
                // Deliberately non-canonical order — format must NOT normalize
                flow: { raw: 'x3 every mon', childSegments: [], program: null, diagnostics: [] },
            });
            expect(formatRow(task)).toBe('- [ ] task @2026-01-15 ==> x3 every mon');
        });

        it('formats task with block id', () => {
            const task = makeTask({
                content: 'task',
                startDate: '2026-01-15',
                blockId: 'abc123',
            });
            expect(formatRow(task)).toBe('- [ ] task @2026-01-15 ^abc123');
        });

        it('preserves asterisk marker', () => {
            const task = makeTask({
                content: 'star task',
                startDate: '2026-03-01',
                originalText: '* [ ] star task @2026-03-01',
            });
            expect(formatRow(task)).toBe('* [ ] star task @2026-03-01');
        });

        it('preserves plus marker', () => {
            const task = makeTask({
                content: 'plus task',
                startDate: '2026-03-01',
                originalText: '+ [ ] plus task @2026-03-01',
            });
            expect(formatRow(task)).toBe('+ [ ] plus task @2026-03-01');
        });

        it('preserves numbered marker', () => {
            const task = makeTask({
                content: 'num task',
                startDate: '2026-03-01',
                originalText: '1. [ ] num task @2026-03-01',
            });
            expect(formatRow(task)).toBe('1. [ ] num task @2026-03-01');
        });

        it('formats completed status', () => {
            const task = makeTask({
                content: 'done',
                statusChar: 'x',
                startDate: '2026-01-15',
            });
            expect(formatRow(task)).toBe('- [x] done @2026-01-15');
        });

        // Regression: a parsed bare checkbox that later gains a startDate via
        // an in-place update (e.g. context-menu "set date") must emit the
        // @notation block when re-formatted. Before parser unification this
        // lost the date because PlainTaskParser.format ignored date fields.
        it('emits @notation when a bare-checkbox task is updated with a startDate', () => {
            const parsed = parser.parse('- [ ] test', 'inbox.md', 0);
            expect(parsed).not.toBeNull();
            expect(parsed!.startDate).toBeUndefined();

            const updated: Task = { ...nameOutsideIndex(parsed!), startDate: '2026-05-01' };
            expect(formatRow(updated)).toBe('- [ ] test @2026-05-01');
        });

        it('emits @notation with start time when bare checkbox gains startTime', () => {
            const parsed = nameOutsideIndex(parser.parse('- [ ] focus', 'inbox.md', 0)!);
            const updated: Task = { ...parsed, startDate: '2026-05-01', startTime: '09:00' };
            expect(formatRow(updated)).toBe('- [ ] focus @2026-05-01T09:00');
        });

        it('returns to bare line when all date fields are cleared', () => {
            const parsed = nameOutsideIndex(parser.parse('- [ ] foo @2026-05-01', 'inbox.md', 0)!);
            const cleared: Task = {
                ...parsed,
                startDate: undefined,
                startTime: undefined,
                endDate: undefined,
                endTime: undefined,
                due: undefined,
            };
            expect(formatRow(cleared)).toBe('- [ ] foo');
        });
    });

    describe('parse → formatRow round-trip', () => {
        // A line read as the index reads it: its command too (`readFlow`).
        const roundTrip = (line: string) => {
            const task = readLine(line);
            expect(task).not.toBeNull();
            return formatRow(task!);
        };

        it('round-trips basic task', () => {
            expect(roundTrip('- [ ] hello @2026-01-15')).toBe('- [ ] hello @2026-01-15');
        });

        it('round-trips timed task', () => {
            expect(roundTrip('- [ ] meeting @2026-01-15T09:00')).toBe('- [ ] meeting @2026-01-15T09:00');
        });

        it('round-trips same-day range', () => {
            expect(roundTrip('- [ ] event @2026-01-15T09:00>17:00')).toBe('- [ ] event @2026-01-15T09:00>17:00');
        });

        it('round-trips multi-day range', () => {
            expect(roundTrip('- [ ] trip @2026-01-15>2026-01-17')).toBe('- [ ] trip @2026-01-15>2026-01-17');
        });

        it('round-trips with due', () => {
            expect(roundTrip('- [ ] task @2026-01-15>>2026-01-20')).toBe('- [ ] task @2026-01-15>>2026-01-20');
        });

        it('round-trips asterisk marker', () => {
            expect(roundTrip('* [ ] star @2026-01-15')).toBe('* [ ] star @2026-01-15');
        });

        it('round-trips plus marker', () => {
            expect(roundTrip('+ [ ] plus @2026-01-15')).toBe('+ [ ] plus @2026-01-15');
        });

        it('round-trips numbered marker', () => {
            expect(roundTrip('1. [ ] num @2026-01-15')).toBe('1. [ ] num @2026-01-15');
        });

        // A second @date token is no part of the content and no date: it must
        // not hijack the start date on re-parse (the bug reproduced live: a
        // status toggle silently changed the date). Writing the row back keeps
        // it verbatim right after the first block (issue #198).
        it('keeps a second @date token out of the content and writes it back after the first', () => {
            const task = nameOutsideIndex(parser.parse('- [ ] task @2026-01-01 foo @2026-02-02', 'test.md', 0)!);
            expect(task.startDate).toBe('2026-01-01');
            expect(task.content).toBe('task foo');
            expect(task.unreadDateBlocks).toEqual(['@2026-02-02']);
            expect(task.validation?.rule).toBe('parse-error');
            const formatted = formatRow({ ...task, statusChar: 'x' });
            expect(formatted).toBe('- [x] task foo @2026-01-01 @2026-02-02');
            // Idempotent: re-parsing the formatted line keeps the same start date.
            const again = nameOutsideIndex(parser.parse(formatted, 'test.md', 0)!);
            expect(again.startDate).toBe('2026-01-01');
            expect(again.unreadDateBlocks).toEqual(['@2026-02-02']);
            expect(again.validation?.rule).toBe('parse-error');
            expect(formatRow(again)).toBe(formatted);
        });

        it('keeps the extra blocks of every notation and order (issue #198)', () => {
            for (const [line, written] of [
                ['- [ ] two blocks @2026-09-22 and @2026-09-21T10:00', '- [x] two blocks and @2026-09-22 @2026-09-21T10:00'],
                ['- [ ] two blocks @2026-09-21T10:00 and @>2026-09-22', '- [x] two blocks and @2026-09-21T10:00 @>2026-09-22'],
                ['- [ ] two blocks @2026-09-21T10:00 and @>>2026-09-22 ^abc', '- [x] two blocks and @2026-09-21T10:00 @>>2026-09-22 ^abc'],
            ]) {
                const task = nameOutsideIndex(parser.parse(line, 'test.md', 0)!);
                expect(formatRow({ ...task, statusChar: 'x' })).toBe(written);
            }
        });

        it('writes the empty block @> first when the dates are cleared, so an extra block does not become the dates', () => {
            const task = nameOutsideIndex(parser.parse('- [ ] task @2026-01-01 foo @2026-02-02', 'test.md', 0)!);
            const formatted = formatRow({ ...task, startDate: undefined });
            expect(formatted).toBe('- [ ] task foo @> @2026-02-02');
            const again = nameOutsideIndex(parser.parse(formatted, 'test.md', 0)!);
            expect(again.startDate).toBeUndefined();
            expect(again.unreadDateBlocks).toEqual(['@2026-02-02']);
            expect(formatRow(again)).toBe(formatted);
        });

        // A block naming a day or a time that does not exist is not read, and
        // is kept on the line as written: a write-back (a status toggle) does
        // not drop it, nor guess a date for it.
        it('reads no dates of a block naming a day that does not exist, and flags it', () => {
            for (const line of ['- [ ] task @2026-02-30', '- [ ] task @2026-13-45', '- [ ] task @2026-03-01T25:00>26:00']) {
                const task = parser.parse(line, 'test.md', 0)!;
                expect(task.startDate, line).toBeUndefined();
                expect(task.startTime, line).toBeUndefined();
                expect(task.endTime, line).toBeUndefined();
                expect(task.content, line).toBe('task');
                expect(task.validation?.rule, line).toBe('parse-error');
                expect(task.validation?.severity, line).toBe('error');
            }
        });

        it('keeps a block that does not read as written when the row is written back', () => {
            for (const [line, written] of [
                ['- [ ] task @2026-02-30', '- [x] task @2026-02-30'],
                ['- [ ] task @2026-13-45 ^abc', '- [x] task @2026-13-45 ^abc'],
                ['- [ ] task @2026-03-01T25:00>2026-03-02>2026-03-05', '- [x] task @2026-03-01T25:00>2026-03-02>2026-03-05'],
                ['- [ ] @2026-02-30 meeting', '- [x] meeting @2026-02-30'],
                ['- [ ] task @2026-02-30 and @2026-03-05', '- [x] task and @2026-02-30 @2026-03-05'],
            ]) {
                const task = nameOutsideIndex(parser.parse(line, 'test.md', 0)!);
                const formatted = formatRow({ ...task, statusChar: 'x' });
                expect(formatted).toBe(written);
                const again = nameOutsideIndex(parser.parse(formatted, 'test.md', 0)!);
                expect(again.startDate, line).toBeUndefined();
                expect(again.validation?.rule, line).toBe('parse-error');
                expect(formatRow(again)).toBe(formatted);
            }
        });

        // A due of a time alone names no due: the block is not read, the task
        // is told why, and the line keeps the block through a write-back.
        it('reads no dates of a block whose due writes a time alone, and flags it', () => {
            for (const line of ['- [ ] task @2026-10-12>>17:00', '- [ ] task @>>17:00', '- [ ] task @2026-10-12T09:00>10:00>17:00']) {
                const task = nameOutsideIndex(parser.parse(line, 'test.md', 0)!);
                expect(task.startDate, line).toBeUndefined();
                expect(task.startTime, line).toBeUndefined();
                expect(task.endTime, line).toBeUndefined();
                expect(task.due, line).toBeUndefined();
                expect(task.content, line).toBe('task');
                expect(task.validation?.rule, line).toBe('parse-error');
                expect(task.validation?.severity, line).toBe('error');
                expect(task.validation?.message, line).toBe(t('validation.dueWithoutDate', { value: '17:00' }));
                const formatted = formatRow({ ...task, statusChar: 'x' });
                expect(formatted, line).toBe(line.replace('[ ]', '[x]'));
            }
        });

        it('tells both a day that does not exist and a due of a time alone', () => {
            const task = parser.parse('- [ ] task @2026-02-30>>17:00', 'test.md', 0)!;
            expect(task.validation?.message).toBe(
                `${t('validation.noSuchDate', { values: '2026-02-30' })} ${t('validation.dueWithoutDate', { value: '17:00' })}`,
            );
        });

        it('writes new dates before a block that does not read, which stays as written', () => {
            const task = nameOutsideIndex(parser.parse('- [ ] task @2026-02-30', 'test.md', 0)!);
            expect(task.unreadDateBlocks).toEqual(['@2026-02-30']);
            const formatted = formatRow({ ...task, startDate: '2026-03-02' });
            expect(formatted).toBe('- [ ] task @2026-03-02 @2026-02-30');
            const again = parser.parse(formatted, 'test.md', 0)!;
            expect(again.startDate).toBe('2026-03-02');
            expect(again.unreadDateBlocks).toEqual(['@2026-02-30']);
        });

        it('skips a bare @ before the block (as the editor\'s reading does)', () => {
            const task = parser.parse('- [ ] @1on1 sync @2026-01-15', 'test.md', 0)!;
            expect(task.startDate).toBe('2026-01-15');
            expect(task.content).toBe('@1on1 sync');
        });

        it('preserves non-command text after ==> verbatim', () => {
            expect(roundTrip('- [ ] note ==> see https://example.com'))
                .toBe('- [ ] note ==> see https://example.com');
        });

        it('preserves a bare ==> word (missing parens) instead of dropping it', () => {
            expect(roundTrip('- [ ] task ==> next')).toBe('- [ ] task ==> next');
        });
    });
});
