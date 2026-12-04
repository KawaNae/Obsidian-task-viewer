import type { HoverParent } from 'obsidian';
import type { TaskCompletion } from '../../services/display/TaskStatusQuery';

export interface ChildRenderItem {
    markdown: string;
    notation: string | null;
    isCheckbox: boolean;
    handler: CheckboxHandler | null;
    /**
     * Of a task's line, whether it is done (`taskCompletion`), which the
     * drawn line carries as `data-completion` for the stylesheet. Absent
     * for a plain line.
     */
    completion?: TaskCompletion;
    /** Set when line is a key-value property (e.g. "- 金額: 2000") */
    propertyKey?: string;
}

/**
 * Click target for a rendered child item.
 *
 * Every checkbox is a task, so a click routes through
 * Operations.updateTask(taskId).
 */
export type CheckboxHandler = { type: 'task'; taskId: string };

export interface TaskCardLinkRuntime {
    hoverSource: string;
    getHoverParent: () => HoverParent;
}

export interface TaskLinkBindContext {
    sourcePath: string;
    hoverSource: string;
    hoverParent: HoverParent;
}

export interface HoverLinkPayload {
    event: MouseEvent | FocusEvent;
    source: string;
    hoverParent: HoverParent;
    targetEl: HTMLElement;
    linktext: string;
    sourcePath: string;
}
