import type { Task } from '../../types';
import type { PluginContext } from '../../PluginContext';
import type { IndexReads } from '../../services/core/TaskIndex';
import type { Operations } from '../../services/operations/Operations';

/**
 * What every drag is given, whatever it moves: the element its listeners are
 * on, the index it reads the task from and holds the task's note in while it
 * drags (`setDraggingFile`), and the operations it writes through. A surface's
 * drags take a context that extends it with what their gestures read.
 */
export interface DragContext {
    container: HTMLElement;
    /** The index's copies, and the drag's hold on its note (`PluginContext.getIndex`). */
    index: IndexReads;
    operations: Operations;
}

/** What a drag over the days of Timeline and Calendar is given. */
export interface DateDragContext extends DragContext {
    plugin: PluginContext;
    /** Selects the task: a press on a card, and a drag's end, which draws the task anew. */
    onTaskClick: (taskId: string) => void;
    /** The first day the view draws. */
    getViewStartDate: () => string;
    /** The last day the view draws (inclusive). For range-clip / split-preview. */
    getViewEndDate: () => string;
    /** The view's zoom level. */
    getZoomLevel: () => number;
}

export interface DragStrategy<C extends DragContext> {
    name: string;

    // Called when pointer down is detected on a valid target for this strategy
    onDown(e: PointerEvent, task: Task, el: HTMLElement, context: C): void;

    // Called on every pointer move
    onMove(e: PointerEvent, context: C): void;

    // Called on pointer up
    onUp(e: PointerEvent, context: C): Promise<void>;

    // Called when the gesture is aborted (pointercancel / lost capture):
    // release transient state without committing the edit.
    onCancel(): void;
}

/**
 * Reads a pointerdown on a surface's container and decides what it does: start
 * a gesture (`DragSession.start`), select, or nothing. A surface gives
 * `DragHandler` its own router; the handler owns the listeners, the session the
 * gesture once started.
 */
export interface PointerRouter {
    handle(e: PointerEvent): void;
}
