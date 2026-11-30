import { hostWindow } from '../../../utils/HostWindow';

/** How near an edge of what scrolls the pointer starts the scroll (px). */
const EDGE = 50;
/** How far each step scrolls (px). */
const STEP = 20;
/** How often a step is taken (ms). */
const TICK_MS = 16;

/**
 * The step toward the edge `pointer` is near, of the range from `low` to
 * `high`: back near `low`, on near `high`, none in the middle or outside.
 */
export function edgeStep(pointer: number, low: number, high: number): number {
    if (pointer < low || pointer > high) return 0;
    if (pointer < low + EDGE) return -STEP;
    if (pointer > high - EDGE) return STEP;
    return 0;
}

/**
 * Scrolls a board while a card is dragged near an edge of it: across, the
 * board's element, while the pointer is near its left or right edge; down,
 * the body of the column under the pointer, while it is near its top or
 * bottom. Each step is told (`scrolled`), so the drag reads again what is
 * under the pointer, which the scroll moved.
 *
 * The steps are taken on the timer of the window the board is in: a
 * pop-out's drag would wait on the main window's, which slows while it is
 * minimized.
 */
export class BoardAutoScroll {
    private across: HTMLElement | null = null;
    private down: HTMLElement | null = null;
    private dx = 0;
    private dy = 0;
    private timer: number | null = null;
    private win: Window | null = null;

    constructor(private readonly scrolled: () => void) {}

    /**
     * Follow the pointer at (`x`, `y`): scroll `across` (the board) and
     * `down` (the column's body under the pointer, or none) while it is near
     * their edges, and stop when it is near none. The steps scroll the
     * elements of the last call, so a board drawn anew is followed again
     * with its own.
     */
    follow(x: number, y: number, across: HTMLElement | null, down: HTMLElement | null): void {
        this.across = across;
        this.down = down;
        const a = across?.getBoundingClientRect();
        const d = down?.getBoundingClientRect();
        // Across only while the pointer is over the board's height, down only over the column's width.
        this.dx = a && y >= a.top && y <= a.bottom ? edgeStep(x, a.left, a.right) : 0;
        this.dy = d && x >= d.left && x <= d.right ? edgeStep(y, d.top, d.bottom) : 0;
        if (this.dx === 0 && this.dy === 0) {
            this.stop();
            return;
        }
        this.run(across ?? down);
    }

    stop(): void {
        if (this.timer === null) return;
        this.win?.clearInterval(this.timer);
        this.timer = null;
        this.win = null;
    }

    private run(node: HTMLElement | null): void {
        if (this.timer !== null) return;
        this.win = hostWindow(node);
        this.timer = this.win.setInterval(() => this.step(), TICK_MS);
    }

    /** One step: stops once neither moves (an end reached). */
    private step(): void {
        const movedAcross = scrollBy(this.across, 'scrollLeft', this.dx);
        const movedDown = scrollBy(this.down, 'scrollTop', this.dy);
        if (!movedAcross && !movedDown) {
            this.stop();
            return;
        }
        this.scrolled();
    }
}

/** Scroll `el` by `delta` along `axis`; whether it moved. */
function scrollBy(el: HTMLElement | null, axis: 'scrollLeft' | 'scrollTop', delta: number): boolean {
    if (!el || delta === 0) return false;
    const before = el[axis];
    el[axis] = before + delta;
    return el[axis] !== before;
}
