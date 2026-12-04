import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NO_TASK_LOOKUP, toDisplayTask } from '../../../../src/services/display/DisplayTaskConverter';
import { isTaskCompleted, getOverdueLevel, exceedsDue, taskCompletion } from '../../../../src/services/display/TaskStatusQuery';
import { cardOverdueLevel } from '../../../../src/views/taskcard/TaskCardRenderer';
import type { DisplayTask, Task, StatusDefinition } from '../../../../src/types';
import { DEFAULT_STATUS_DEFINITIONS } from '../../../../src/types';
import type { TaskReadService } from '../../../../src/services/data/TaskReadService';
import { makeTask as baseMakeTask } from '../../helpers/makeTask';

function makeTask(overrides: Partial<Task> = {}): Task {
    return baseMakeTask({
        id: 'tv-inline:test.md:ln:1',
        file: 'test.md',
        line: 0,
        content: 'test task',
        statusChar: ' ',
        indent: 0,
        childIds: [],
        childLines: [],
        tags: [],
        originalText: '- [ ] test task',
        parserId: 'tv-inline',
        ...overrides,
    });
}

/** A display copy of a task with the given line values (startHour 5). */
function makeDisplayTask(overrides: Partial<DisplayTask> = {}): DisplayTask {
    return { ...toDisplayTask(makeTask(overrides), 5, NO_TASK_LOOKUP), ...overrides };
}

const defs = DEFAULT_STATUS_DEFINITIONS;

const mockReadService = {
    getDisplayTask: vi.fn(),
} as unknown as TaskReadService;

describe('isTaskCompleted', () => {
    it('statusChar=x → true', () => {
        const dt = makeDisplayTask({ statusChar: 'x' });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });

    it('statusChar=space → false', () => {
        const dt = makeDisplayTask({ statusChar: ' ' });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(false);
    });

    it('statusChar=- (cancelled) → true', () => {
        const dt = makeDisplayTask({ statusChar: '-' });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });

    it('statusChar=/ (doing) → false', () => {
        const dt = makeDisplayTask({ statusChar: '/' });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(false);
    });

    it('parent incomplete → false regardless of children', () => {
        const childTask = makeDisplayTask({ id: 'child-1', statusChar: 'x' });
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(childTask);
        const dt = makeDisplayTask({
            statusChar: ' ',
            childEntries: [
                { kind: 'task', taskId: 'child-1', bodyLine: 1 },
            ],
        });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(false);
    });

    it('parent complete + child task complete → true', () => {
        const childTask = makeDisplayTask({ id: 'child-1', statusChar: 'x' });
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(childTask);
        const dt = makeDisplayTask({
            statusChar: 'x',
            childEntries: [
                { kind: 'task', taskId: 'child-1', bodyLine: 1 },
            ],
        });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });

    it('parent complete + child task incomplete → false', () => {
        const childTask = makeDisplayTask({ id: 'child-1', statusChar: ' ' });
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(childTask);
        const dt = makeDisplayTask({
            statusChar: 'x',
            childEntries: [
                { kind: 'task', taskId: 'child-1', bodyLine: 1 },
            ],
        });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(false);
    });

    /** Answer `getDisplayTask` from `tasks`, by name. */
    function lookupOf(...tasks: DisplayTask[]) {
        vi.mocked(mockReadService.getDisplayTask).mockImplementation((id: string) => tasks.find(t => t.id === id));
    }

    it('parent and child complete + grandchild incomplete → false', () => {
        const grand = makeDisplayTask({ id: 'grand-1', statusChar: ' ' });
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'grand-1', bodyLine: 2 }] });
        lookupOf(child, grand);
        const dt = makeDisplayTask({ statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(false);
        expect(getOverdueLevel({ ...dt, dueMs: 0 }, defs, mockReadService, 1)).toBe('past-due');
    });

    it('every task below complete, however deep → true', () => {
        const grand = makeDisplayTask({ id: 'grand-1', statusChar: '-' });
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'grand-1', bodyLine: 2 }] });
        lookupOf(child, grand);
        const dt = makeDisplayTask({ statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });

    it('a child that names its ancestor is not walked again', () => {
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'tv-inline:test.md:ln:1', bodyLine: 2 }] });
        const dt = makeDisplayTask({ statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        lookupOf(child, dt);
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });

    // A child line is never a checkbox; even a `- [ ]` inside a code fence is
    // an example, not an unfinished step.
    it('child lines never count, even one that looks like a checkbox', () => {
        const dt = makeDisplayTask({
            statusChar: 'x',
            childEntries: [
                { kind: 'line', bodyLine: 1, line: { text: '- [ ] fenced example', bodyLine: 1, indent: '', wikilinkTarget: null, propertyKey: null, propertyValue: null } },
            ],
        });
        expect(isTaskCompleted(dt, defs, mockReadService)).toBe(true);
    });
});

describe('taskCompletion', () => {
    function lookupOf(...tasks: DisplayTask[]) {
        vi.mocked(mockReadService.getDisplayTask).mockImplementation((id: string) => tasks.find(t => t.id === id));
    }

    it('is open when the own status is not complete, whatever is below', () => {
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x' });
        lookupOf(child);
        const dt = makeDisplayTask({ statusChar: '/', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        expect(taskCompletion(dt, defs, mockReadService)).toBe('open');
    });

    it('is done when it and every task below are done', () => {
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x' });
        lookupOf(child);
        const dt = makeDisplayTask({ statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        expect(taskCompletion(dt, defs, mockReadService)).toBe('done');
    });

    it('is partial for a done line with a task not done below it, however deep', () => {
        const grand = makeDisplayTask({ id: 'grand-1', statusChar: ' ' });
        const child = makeDisplayTask({ id: 'child-1', statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'grand-1', bodyLine: 2 }] });
        lookupOf(child, grand);
        const dt = makeDisplayTask({ statusChar: 'x', childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
        expect(taskCompletion(dt, defs, mockReadService)).toBe('partial');
        expect(taskCompletion(child, defs, mockReadService)).toBe('partial');
        expect(taskCompletion(grand, defs, mockReadService)).toBe('open');
    });

    it('is partial for any status that counts as complete, not x alone', () => {
        const child = makeDisplayTask({ id: 'child-1', statusChar: ' ' });
        lookupOf(child);
        for (const statusChar of ['-', '!']) {
            const dt = makeDisplayTask({ statusChar, childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }] });
            expect(taskCompletion(dt, defs, mockReadService)).toBe('partial');
        }
    });
});

describe('getOverdueLevel', () => {
    const NOW = new Date(2026, 6, 13, 10, 0); // 2026-07-13 10:00

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(undefined);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const level = (dt: DisplayTask, svc = mockReadService) => getOverdueLevel(dt, defs, svc);

    it('completed task → none', () => {
        expect(level(makeDisplayTask({ statusChar: 'x', due: '2026-07-01' }))).toBe('none');
    });

    it('due in the past → past-due', () => {
        expect(level(makeDisplayTask({ statusChar: ' ', due: '2026-07-12' }))).toBe('past-due');
    });

    it('due in the future → none', () => {
        expect(level(makeDisplayTask({ statusChar: ' ', due: '2026-07-14' }))).toBe('none');
    });

    it('due today → none', () => {
        expect(level(makeDisplayTask({ statusChar: ' ', due: '2026-07-13' }))).toBe('none');
    });

    it('a bare due D is past-due from the start of D+1 exactly', () => {
        const dt = makeDisplayTask({ statusChar: ' ', due: '2026-07-13' });
        vi.setSystemTime(new Date(2026, 6, 14, 4, 59));
        expect(level(dt)).toBe('none');
        vi.setSystemTime(new Date(2026, 6, 14, 5, 0));
        expect(level(dt)).toBe('past-due');
    });

    it('a timed due is past-due from its minute', () => {
        const dt = makeDisplayTask({ statusChar: ' ', due: '2026-07-13T10:00' });
        expect(level(dt)).toBe('past-due');
    });

    it('end in the past, no due → past-end', () => {
        const dt = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-12', startTime: '17:00', endTime: '18:00' });
        expect(level(dt)).toBe('past-end');
    });

    it('end in the future, no due → none', () => {
        const dt = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-15', startTime: '17:00', endTime: '18:00' });
        expect(level(dt)).toBe('none');
    });

    it('both due and end past → past-due (higher severity wins)', () => {
        const dt = makeDisplayTask({ statusChar: ' ', due: '2026-07-10', startDate: '2026-07-08' });
        expect(level(dt)).toBe('past-due');
    });

    it('end past but due still in future → past-end', () => {
        const dt = makeDisplayTask({ statusChar: ' ', due: '2026-07-15', startDate: '2026-07-12' });
        expect(level(dt)).toBe('past-end');
    });

    it('start>end>due example: @7-11>7-13>7-15, now=7-14 → past-end', () => {
        const dt = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-11', endDate: '2026-07-13', due: '2026-07-15' });
        vi.setSystemTime(new Date(2026, 6, 14, 10, 0));
        expect(level(dt)).toBe('past-end');
    });

    it('start>end>due example: @7-11>7-13>7-15, now=7-16 → past-due', () => {
        const dt = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-11', endDate: '2026-07-13', due: '2026-07-15' });
        vi.setSystemTime(new Date(2026, 6, 16, 10, 0));
        expect(level(dt)).toBe('past-due');
    });

    it('start only example: @7-11, now=7-12 → past-end (implicit end)', () => {
        const dt = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-11' });
        vi.setSystemTime(new Date(2026, 6, 12, 10, 0));
        expect(level(dt)).toBe('past-end');
    });

    it('no dates at all → none', () => {
        expect(level(makeDisplayTask({ statusChar: ' ' }))).toBe('none');
    });

    it('does not walk the tasks below one its dates already say is not late', () => {
        vi.mocked(mockReadService.getDisplayTask).mockClear();
        const children = { childEntries: [{ kind: 'task' as const, taskId: 'child-1', bodyLine: 1 }] };
        expect(level(makeDisplayTask({ statusChar: 'x', ...children }))).toBe('none');
        expect(level(makeDisplayTask({ statusChar: 'x', due: '2026-07-14', ...children }))).toBe('none');
        expect(mockReadService.getDisplayTask).not.toHaveBeenCalled();
    });

    it('child incomplete makes parent not completed → overdue possible', () => {
        const childTask = makeDisplayTask({ id: 'child-1', statusChar: ' ' });
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(childTask);
        const dt = makeDisplayTask({
            statusChar: 'x',
            due: '2026-07-10',
            childEntries: [{ kind: 'task', taskId: 'child-1', bodyLine: 1 }],
        });
        expect(level(dt)).toBe('past-due');
    });

    it('a segment holds the span of its line, so what it is drawn over does not count', () => {
        // @2026-07-17>2026-07-20, now=07-18: the segment drawn up to 07-18 05:00 is not late
        const whole = makeDisplayTask({ statusChar: ' ', startDate: '2026-07-17', endDate: '2026-07-20' });
        const segment: DisplayTask = {
            ...whole,
            id: `${whole.id}##seg:2026-07-17`,
            isSplit: true,
            drawn: { startMs: whole.span!.startMs, endMs: new Date(2026, 6, 18, 5, 0).getTime() },
        };
        vi.setSystemTime(new Date(2026, 6, 18, 17, 0));
        expect(level(segment)).toBe('none');
    });
});

describe('exceedsDue', () => {
    // It does not read the clock: the same answer at any now (10/09 here).
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 9, 9, 10, 0));
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(undefined);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const exceeds = (dt: DisplayTask) => exceedsDue(dt);

    it('@2026-10-12>>2026-10-10 runs past its due', () => {
        expect(exceeds(makeDisplayTask({ startDate: '2026-10-12', due: '2026-10-10' }))).toBe(true);
    });

    it('@2026-10-10>>2026-10-10 ends with its due', () => {
        expect(exceeds(makeDisplayTask({ startDate: '2026-10-10', due: '2026-10-10' }))).toBe(false);
    });

    it('@2026-10-10T10:00>>2026-10-10T09:00 runs past its due', () => {
        expect(exceeds(makeDisplayTask({ startDate: '2026-10-10', startTime: '10:00', due: '2026-10-10T09:00' }))).toBe(true);
    });

    it('a task with only a due, or no due, does not', () => {
        expect(exceeds(makeDisplayTask({ due: '2026-10-10' }))).toBe(false);
        expect(exceeds(makeDisplayTask({ startDate: '2026-10-12' }))).toBe(false);
    });
});

describe('cardOverdueLevel', () => {
    const at = (m: number, d: number, h: number) => new Date(2026, m - 1, d, h, 0).getTime();
    const card = (dt: DisplayTask, now: number) => cardOverdueLevel(dt, taskCompletion(dt, defs, mockReadService), now);

    beforeEach(() => {
        vi.mocked(mockReadService.getDisplayTask).mockReturnValue(undefined);
    });

    it('shows past-due before the due when the span runs past it', () => {
        expect(card(makeDisplayTask({ startDate: '2026-10-12', due: '2026-10-10' }), at(10, 9, 10))).toBe('past-due');
    });

    it('turns none into past-due; the overdue level alone stays none', () => {
        const dt = makeDisplayTask({ startDate: '2026-10-10', startTime: '10:00', due: '2026-10-10T09:00' });
        expect(getOverdueLevel(dt, defs, mockReadService, at(10, 9, 10))).toBe('none');
        expect(card(dt, at(10, 9, 10))).toBe('past-due');
    });

    // A span that has ended (past-end) and runs past the due has passed the
    // due as well, so past-end and exceedsDue meet only as past-due.

    it('is none for a task that counts as complete, a span past its due too', () => {
        expect(card(makeDisplayTask({ statusChar: 'x', startDate: '2026-10-12', due: '2026-10-10' }), at(10, 9, 10))).toBe('none');
        expect(card(makeDisplayTask({ statusChar: 'x', due: '2026-10-01' }), at(10, 9, 10))).toBe('none');
    });

    it('is the overdue level otherwise', () => {
        expect(card(makeDisplayTask({ startDate: '2026-10-10', due: '2026-10-10' }), at(10, 9, 10))).toBe('none');
        expect(card(makeDisplayTask({ startDate: '2026-10-08', due: '2026-10-10' }), at(10, 9, 10))).toBe('past-end');
    });
});
