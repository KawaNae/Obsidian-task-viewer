import type { Task, ChildEntry, StatusDefinition } from '../../types';
import type { ChildRenderItem } from './types';
import type { CardRows } from './CardRows';
import { ChildRenderItemMapper } from './ChildRenderItemMapper';
import { getOriginalTaskId } from '../../services/display/DisplayTaskConverter';
import { taskCompletion } from '../../services/display/TaskStatusQuery';

/**
 * What the builder reads of a card's rows: the rows by name, their children,
 * and each as displayed, for whether its line is done.
 */
export type ChildRows = Pick<CardRows, 'getTask' | 'getChildEntries' | 'getDisplayTask'>;

/**
 * The count a card shows of its children, `completed/total`, whether they
 * are collapsed or the card is compact: `total` is every task below the
 * card's task that the card draws, children and theirs, and `completed`
 * those of them that count as complete (`completion` is `done`), so a done
 * child with a task not done below it is not.
 */
export function countChildTasks(items: readonly ChildRenderItem[]): { completed: number; total: number } {
    let completed = 0;
    let total = 0;
    for (const item of items) {
        if (!item.isCheckbox) continue;
        total++;
        if (item.completion === 'done') completed++;
    }
    return { completed, total };
}

/**
 * Builds child render items by walking `getChildEntries(parent)` of the
 * card's rows (`CardRows`).
 *
 * The data layer (`buildChildEntries`) produces an ordered, partitioned
 * `ChildEntry[]` where each absolute body line is owned by exactly one entry
 * across siblings. This walker simply translates each entry into render items
 * and recurses into 'task' children — no re-classification,
 * no consumed-line tracking, no orphan recovery.
 *
 * Each task's item says whether its line is done (`taskCompletion`), read
 * from the same rows, so a line is drawn done exactly when the task counts
 * as complete.
 */
export class ChildItemBuilder {
    private static readonly MAX_RENDER_DEPTH = 10;

    private mapper: ChildRenderItemMapper = new ChildRenderItemMapper();

    buildChildItems(task: Task, rows: ChildRows, defs: StatusDefinition[], indent: string = ''): ChildRenderItem[] {
        // 表示層の合成 ID（split セグメント等）はここで原タスクへ解決し、
        // 下流（render item / menu / hub）には原タスクの ID と、カードが読む
        // 行の最新状態を渡す。区間 ID は表示の中だけの鍵で、書き込みの口は剥がさない。
        const parent = rows.getTask(getOriginalTaskId(task)) ?? task;
        return this.walk(parent, rows, defs, indent, new Set(), 0);
    }

    private walk(parent: Task, rows: ChildRows, defs: StatusDefinition[], indent: string, visited: Set<string>, depth: number): ChildRenderItem[] {
        if (depth >= ChildItemBuilder.MAX_RENDER_DEPTH) return [];
        if (visited.has(parent.id)) return [];
        const next = new Set(visited);
        next.add(parent.id);

        const items: ChildRenderItem[] = [];
        for (const entry of rows.getChildEntries(parent)) {
            this.appendEntry(entry, rows, defs, indent, next, depth, items);
        }
        return items;
    }

    private appendEntry(
        entry: ChildEntry,
        rows: ChildRows,
        defs: StatusDefinition[],
        indent: string,
        visited: Set<string>,
        depth: number,
        out: ChildRenderItem[]
    ): void {
        if (entry.kind === 'task') {
            const child = rows.getTask(entry.taskId);
            if (!child || visited.has(child.id)) return;
            const shown = rows.getDisplayTask(child.id);
            out.push(this.mapper.createTaskItem(child, indent, shown && taskCompletion(shown, defs, rows)));
            out.push(...this.walk(child, rows, defs, indent + '    ', visited, depth + 1));
            return;
        }

        // 'line'
        out.push(this.mapper.createPlainItem(entry.line, indent));
    }
}
