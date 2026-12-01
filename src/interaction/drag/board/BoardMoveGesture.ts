import type { Task } from '../../../types';
import type { DragStrategy } from '../DragStrategy';
import type { BoardLaneId } from '../../../services/board/BoardColumns';
import { DropReveal, commitAndReveal } from '../DropReveal';
import { GhostRenderer } from '../ghost/GhostRenderer';
import { BOARD_COLUMN_BODY_CLASS, columnAt, type ColumnAt } from '../../../views/board/BoardColumnMark';
import type { BoardDragContext } from './BoardDragContext';
import { BoardAutoScroll } from './BoardAutoScroll';

/** How far the pointer goes before a press on the handle is a drag (px), as the date gestures'. */
const MOVE_THRESHOLD = 5;

/**
 * The value a card from the column `from` dropped on the column `over` is
 * given: the value of `over`, a value's column other than `from`. Null, and
 * nothing written, on the other column (whose tasks are those of no
 * column's value, which no value written makes them), on the column the
 * card is in, and off the board.
 */
export function dropValue(from: BoardLaneId | null, over: BoardLaneId | null): string | null {
    if (!over || over.kind !== 'value') return null;
    if (from?.kind === 'value' && from.value === over.value) return null;
    return over.value;
}

/**
 * Write `task` dropped on the column of `value`: what the board's field
 * writes (`patchFor`), read off the index's copy of the task now. Nothing is
 * written when the task holds `value` already. Whether it was written.
 */
export async function writeDrop(context: BoardDragContext, task: Task, value: string): Promise<boolean> {
    const patch = context.field().patchFor(context.index.getTask(task.id) ?? task, value);
    if (!patch) return false;
    const { written } = await context.operations.updateTask(task.id, patch);
    return written;
}

/**
 * A board's card dragged by its handle to another column, whose value it is
 * given when let go there.
 *
 * Once the pointer has gone past the threshold, the card is hidden where it
 * is (`is-drag-hidden`, so its column keeps its height) and a ghost follows
 * the pointer. The value's column under the pointer, other than the card's
 * own, is marked (`drag-over`); the other column, the card's own and what
 * is off the board are not, and a drop there writes nothing. The board
 * scrolls while the pointer is near an edge (`BoardAutoScroll`), and what
 * is under the pointer is read again at each step.
 *
 * The drop is let go through `commitAndReveal`. A card is not drawn where
 * it was dropped (its column's order is its sort's), so after a write the
 * card stays hidden for the draw that follows, which draws the task in the
 * column of its value; with nothing written, the card is shown again where
 * it was.
 *
 * The board may be drawn again while the card is dragged (another note
 * changed): the card, kept, loses what marks it (`CardReconciler`), and the
 * columns and what scrolls are made anew. None of them is kept: what the
 * drag shows is marked again from the board as drawn now (`track`) at each
 * move, each step of the scroll and each draw (`onDrawn`), so it holds while
 * the pointer rests.
 */
export class BoardMoveGesture implements DragStrategy<BoardDragContext> {
    name = 'BoardMove';

    private task: Task | null = null;
    private card: HTMLElement | null = null;
    private context: BoardDragContext | null = null;
    /** The column the card was in when pressed. */
    private from: BoardLaneId | null = null;
    private ghost: GhostRenderer | null = null;
    private readonly reveal = new DropReveal();
    private readonly scroll = new BoardAutoScroll(() => this.track());
    /** Where in the card the pointer pressed, so the ghost keeps it under the pointer. */
    private grabX = 0;
    private grabY = 0;
    private width = 0;
    private height = 0;
    private startX = 0;
    private startY = 0;
    private lastX = 0;
    private lastY = 0;
    private moved = false;
    private highlighted: HTMLElement | null = null;
    /** Stops the drag hearing of the board's draws (`onDrawn`). */
    private stopHearing: (() => void) | null = null;

    onDown(e: PointerEvent, task: Task, el: HTMLElement, context: BoardDragContext): void {
        this.task = task;
        this.card = el;
        this.context = context;
        this.from = columnAt(el)?.id ?? null;
        const rect = el.getBoundingClientRect();
        this.grabX = e.clientX - rect.left;
        this.grabY = e.clientY - rect.top;
        this.width = rect.width;
        this.height = rect.height;
        this.startX = this.lastX = e.clientX;
        this.startY = this.lastY = e.clientY;
        this.ghost = new GhostRenderer(el, el.ownerDocument ?? document);
        this.stopHearing = context.onDrawn(() => this.track());
        this.track();
    }

    onMove(e: PointerEvent, context: BoardDragContext): void {
        if (!this.card || !this.ghost) return;
        this.context = context;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (!this.moved) {
            if (Math.abs(e.clientX - this.startX) < MOVE_THRESHOLD && Math.abs(e.clientY - this.startY) < MOVE_THRESHOLD) return;
            this.moved = true;
        }
        this.ghost.render([{
            layout: 'fixed',
            left: e.clientX - this.grabX,
            top: e.clientY - this.grabY,
            width: this.width,
            height: this.height,
            splitClasses: [],
        }]);
        this.track();
    }

    async onUp(e: PointerEvent, context: BoardDragContext): Promise<void> {
        const task = this.task;
        const card = this.card;
        if (!task || !card) return;
        this.stopTracking();
        if (!this.moved) {
            this.cleanup();
            return;
        }
        const value = dropValue(this.from, this.columnUnder(context, e.clientX, e.clientY)?.id ?? null);
        await commitAndReveal(this.reveal, {
            commit: () => (value === null ? Promise.resolve(false) : writeDrop(context, task, value)),
            sourceElements: [card],
            clearGhosts: () => this.ghost?.clear(),
        });
        this.cleanup();
    }

    onCancel(): void {
        this.cleanup();
    }

    /**
     * Mark what the drag shows on the board as drawn now, the pointer where
     * it was last seen: the card dragged (`is-dragging`), and once it moved,
     * the card hidden, the column a drop there would write, and the scroll
     * near the board's edges, of the board's element and the column's body
     * drawn now.
     */
    private track(): void {
        const card = this.card;
        const context = this.context;
        if (!card || !context) return;
        card.classList.add('is-dragging');
        if (!this.moved) return;
        card.classList.add('is-drag-hidden');
        const over = this.columnUnder(context, this.lastX, this.lastY);
        this.mark(over && dropValue(this.from, over.id) !== null ? over.column : null);
        const body = over?.column.querySelector<HTMLElement>(`.${BOARD_COLUMN_BODY_CLASS}`) ?? null;
        this.scroll.follow(this.lastX, this.lastY, context.root(), body);
    }

    /** The column of the board drawn under (`x`, `y`), or null off the board. */
    private columnUnder(context: BoardDragContext, x: number, y: number): ColumnAt | null {
        const root = context.root();
        if (!root) return null;
        const hit = (root.ownerDocument ?? document).elementFromPoint(x, y);
        const over = hit ? columnAt(hit) : null;
        return over && root.contains(over.column) ? over : null;
    }

    /** Mark `column` as the one a drop writes to, the one marked before no longer. */
    private mark(column: HTMLElement | null): void {
        if (this.highlighted === column) return;
        this.highlighted?.classList.remove('drag-over');
        column?.classList.add('drag-over');
        this.highlighted = column;
    }

    /** Mark nothing more as the pointer goes or the board is drawn: the scroll stopped, the column no longer marked. */
    private stopTracking(): void {
        this.stopHearing?.();
        this.stopHearing = null;
        this.scroll.stop();
        this.mark(null);
    }

    /**
     * End the drag, however it ends: nothing more tracked, the card shown
     * again unless a write left it hidden for the draw (`DropReveal.finish`),
     * the ghost gone.
     */
    private cleanup(): void {
        this.stopTracking();
        if (this.card) this.reveal.finish([this.card]);
        this.ghost?.clear();
        this.ghost = null;
        this.task = null;
        this.card = null;
        this.context = null;
        this.from = null;
        this.moved = false;
    }
}
