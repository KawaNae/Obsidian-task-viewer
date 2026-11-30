/**
 * Drag a row by its handle to another place among the rows of its list:
 * the place it would go is marked as the pointer moves (`is-drop-before`,
 * `is-drop-after` on the row there, `is-dragging` on the row dragged), and
 * the place it is let go at is handed to `moved`. Moves and the release
 * are heard on the document, so the row may be dragged past the list, and
 * nothing is moved in the DOM: whoever writes the new order builds the
 * rows anew. An abort of `signal` (the rows built anew during the drag)
 * ends it, handing nothing.
 *
 * It reads pointer events alone, a touch's as a mouse's; the handle's
 * `touch-action: none` keeps a drag on a touch screen from scrolling.
 */
export function reorderByHandle(
    handle: HTMLElement,
    row: HTMLElement,
    list: HTMLElement,
    opts: {
        /** The row's place among the list's rows. */
        from: number;
        /** The row let go at `to`, a place among the rows counted with it taken out. */
        moved(from: number, to: number): void;
        signal: AbortSignal;
    },
): void {
    const { from, signal } = opts;
    handle.addEventListener('pointerdown', (down: PointerEvent) => {
        if (down.button !== 0) return;
        down.preventDefault();
        const doc = handle.ownerDocument;
        const rows = Array.from(list.children) as HTMLElement[];
        let to = from;
        const mark = () => {
            rows.forEach((r, i) => {
                r.toggleClass('is-drop-before', to !== from && i === to && to < from);
                r.toggleClass('is-drop-after', to !== from && i === to && to > from);
            });
        };
        row.addClass('is-dragging');
        const move = (e: PointerEvent) => {
            // The row goes before the first row whose middle is below the pointer, or last.
            const before = rows.findIndex(r => {
                const rect = r.getBoundingClientRect();
                return e.clientY < rect.top + rect.height / 2;
            });
            to = before === -1 ? rows.length - 1 : before > from ? before - 1 : before;
            mark();
        };
        const up = () => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', up);
            doc.removeEventListener('pointercancel', up);
            row.removeClass('is-dragging');
            const target = to;
            to = from;
            mark();
            if (target !== from) opts.moved(from, target);
        };
        doc.addEventListener('pointermove', move, { signal });
        doc.addEventListener('pointerup', up, { signal });
        doc.addEventListener('pointercancel', up, { signal });
    }, { signal });
}
