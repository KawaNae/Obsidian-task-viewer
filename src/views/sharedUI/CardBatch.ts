import type { DisplayTask, TaskViewerSettings } from '../../types';
import type { TaskCardRenderer, TopRightSpec } from '../taskcard/TaskCardRenderer';
import type { CardReconciler } from './CardReconciler';

/** What a place's cards are drawn with, and how. */
export interface CardBatchSpec {
    renderer: TaskCardRenderer;
    settings: TaskViewerSettings;
    /** The place the cards are in (`CardKey.scope`): a card is kept by it and the task's name. */
    scope: string;
    topRight: TopRightSpec;
}

/**
 * Draw the cards of `tasks` at the end of `body`, in their order: the cards
 * of a saved list (`TaskListSections`) and of a board's column
 * (`KanbanBoard`). A card `reconciler` kept under the same key is taken
 * again; with none (a page "Show more" adds), every card is new.
 */
export function drawCardBatch(
    body: HTMLElement,
    tasks: readonly DisplayTask[],
    spec: CardBatchSpec,
    reconciler: CardReconciler | null,
): void {
    const { renderer, settings, scope, topRight } = spec;
    for (const task of tasks) {
        const key = { scope, name: task.id };
        const reused = reconciler?.acquire(key, task);
        const card = reused ?? body.createDiv('task-card');
        if (reused) body.appendChild(reused);
        renderer.render(card, task, settings, { key, topRight });
    }
}
