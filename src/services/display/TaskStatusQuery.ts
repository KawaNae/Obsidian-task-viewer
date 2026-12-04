import type { DisplayTask, StatusDefinition } from '../../types';
import { isCompleteStatusChar } from '../../types';
import type { TaskReadService } from '../data/TaskReadService';

export type OverdueLevel = 'none' | 'past-end' | 'past-due';

/**
 * Whether `task` counts as complete: its status char, and every task below
 * it, its children's and theirs, as displayed
 * (`TaskReadService.getDisplayTask`). A done task with a task not done
 * anywhere below it is still open: its children's lines are its steps,
 * however deep.
 */
export function isTaskCompleted(
    task: DisplayTask,
    defs: StatusDefinition[],
    readService: Pick<TaskReadService, 'getDisplayTask'>,
): boolean {
    return isDoneBelow(task, defs, readService, new Set([task.id]));
}

/**
 * Whether `task` and every task below it are done. `seen` holds the tasks
 * on the way down, so a child that names an ancestor is not walked again.
 */
function isDoneBelow(
    task: DisplayTask,
    defs: StatusDefinition[],
    readService: Pick<TaskReadService, 'getDisplayTask'>,
    seen: Set<string>,
): boolean {
    if (!isCompleteStatusChar(task.statusChar || ' ', defs)) return false;
    for (const entry of task.childEntries) {
        if (entry.kind !== 'task' || seen.has(entry.taskId)) continue;
        const child = readService.getDisplayTask(entry.taskId);
        if (!child) continue;
        seen.add(entry.taskId);
        const done = isDoneBelow(child, defs, readService, seen);
        seen.delete(entry.taskId);
        if (!done) return false;
    }
    return true;
}

/**
 * How a task's line reads, of whether it is done (`isTaskCompleted`):
 * `done` when it counts as complete, `open` when its own status is not
 * complete, and `partial` when its own status is complete but a task below
 * it is not, which keeps it open.
 */
export type TaskCompletion = 'open' | 'done' | 'partial';

/** The completion of `task`'s line (`TaskCompletion`). */
export function taskCompletion(
    task: DisplayTask,
    defs: StatusDefinition[],
    readService: Pick<TaskReadService, 'getDisplayTask'>,
): TaskCompletion {
    if (!isCompleteStatusChar(task.statusChar || ' ', defs)) return 'open';
    return isTaskCompleted(task, defs, readService) ? 'done' : 'partial';
}

/**
 * How late a task's dates are at `now`, were it unfinished: past its due
 * (`dueMs ≤ now`), else past the end of its span (`span.endMs ≤ now`). A
 * segment of a split task holds the span of its line, so it is judged as the
 * whole task.
 */
export function datesOverdueLevel(task: DisplayTask, now: number = Date.now()): OverdueLevel {
    if (task.dueMs !== null && task.dueMs <= now) return 'past-due';
    if (task.span && task.span.endMs <= now) return 'past-end';
    return 'none';
}

/**
 * Whether an unfinished task is late at `now` (`datesOverdueLevel`). The
 * dates are read first: they alone answer most tasks, without walking the
 * tasks below them (`isTaskCompleted`).
 */
export function getOverdueLevel(
    task: DisplayTask,
    defs: StatusDefinition[],
    readService: Pick<TaskReadService, 'getDisplayTask'>,
    now: number = Date.now(),
): OverdueLevel {
    const level = datesOverdueLevel(task, now);
    if (level === 'none') return level;
    return isTaskCompleted(task, defs, readService) ? 'none' : level;
}

/**
 * Whether a task's span runs past its due (`span.endMs > dueMs`): planned to
 * end after it is due. It does not read the clock, so it holds before the
 * due too. Only a card's mark reads it (`cardOverdueLevel`); the overdue
 * counts (Timeline's heading, Schedule, the oldest overdue, the watcher) do
 * not.
 */
export function exceedsDue(task: DisplayTask): boolean {
    return task.span !== null && task.dueMs !== null && task.span.endMs > task.dueMs;
}
