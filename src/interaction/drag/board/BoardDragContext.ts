import type { DragContext } from '../DragStrategy';
import type { BoardFieldDef } from '../../../services/board/BoardFields';

/** What a drag of a board's card to another column is given. */
export interface BoardDragContext extends DragContext {
    /**
     * The board's element as last drawn (the board is made anew at each
     * draw); null before it is drawn. A card is grabbed in it alone, and
     * dropped on a column of it.
     */
    root(): HTMLElement | null;
    /**
     * Call `listener` each time the board is drawn, until the function given
     * back is called. A draw makes the columns anew and takes from a kept
     * card what a drag marked it with, so a drag under way marks again what
     * it shows.
     */
    onDrawn(listener: () => void): () => void;
    /** What the board asks of its field, read when a card is let go: what the drop writes. */
    field(): BoardFieldDef;
}
