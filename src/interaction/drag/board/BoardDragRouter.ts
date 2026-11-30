import type { PointerRouter } from '../DragStrategy';
import type { DragSession } from '../DragSession';
import { grabAt, startsDrag } from '../CardGrab';
import type { BoardDragContext } from './BoardDragContext';
import { BoardMoveGesture } from './BoardMoveGesture';

/**
 * A board's router: a press on the handle of a card of the board starts the
 * card's drag to another column (`BoardMoveGesture`), unless the task is
 * read-only. Any other press is left as it is: the board selects nothing.
 *
 * A card is grabbed in the board's element alone (`root`), so a card of the
 * same container that is not the board's (a sidebar's list) is not.
 */
export class BoardDragRouter implements PointerRouter {
    constructor(
        private readonly context: BoardDragContext,
        private readonly session: DragSession<BoardDragContext>,
    ) {}

    handle(e: PointerEvent): void {
        const target = e.target as HTMLElement;
        const root = this.context.root();
        if (!root || !root.contains(target)) return;
        const grab = grabAt(target, this.context.index);
        if (!grab || !startsDrag(grab)) return;
        this.session.start(new BoardMoveGesture(), e, grab.task, grab.card);
        e.preventDefault();
    }
}
