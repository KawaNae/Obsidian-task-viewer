import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardAutoScroll, edgeStep } from '../../../src/interaction/drag/board/BoardAutoScroll';

/**
 * A board scrolls while a dragged card is near an edge: across near the
 * board's left or right edge, down near the top or bottom of the column's
 * body, each step told so the drag reads again what is under the pointer,
 * until the pointer leaves the edge or the end is reached. The steps run on
 * the timer of the board's window.
 */

interface Scrolled {
    scrollLeft: number;
    scrollTop: number;
    getBoundingClientRect(): { left: number; right: number; top: number; bottom: number };
    ownerDocument: { defaultView: Window };
}

/** An element over `rect` that scrolls up to `max` along both axes. */
function scrolled(rect: { left: number; right: number; top: number; bottom: number }, max = 1000): Scrolled {
    let left = 0;
    let top = 0;
    return {
        get scrollLeft() { return left; },
        set scrollLeft(v: number) { left = Math.max(0, Math.min(max, v)); },
        get scrollTop() { return top; },
        set scrollTop(v: number) { top = Math.max(0, Math.min(max, v)); },
        getBoundingClientRect: () => rect,
        ownerDocument: { defaultView: globalThis as unknown as Window },
    };
}

const el = (s: Scrolled) => s as unknown as HTMLElement;

describe('edgeStep', () => {
    it('steps back near the low edge, on near the high one, and none between or outside', () => {
        expect(edgeStep(10, 0, 500)).toBeLessThan(0);
        expect(edgeStep(490, 0, 500)).toBeGreaterThan(0);
        expect(edgeStep(250, 0, 500)).toBe(0);
        expect(edgeStep(-5, 0, 500)).toBe(0);
        expect(edgeStep(505, 0, 500)).toBe(0);
    });
});

describe('BoardAutoScroll', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('scrolls the board across near its right edge, telling each step', () => {
        const board = scrolled({ left: 0, right: 500, top: 0, bottom: 400 });
        const told = vi.fn();
        const scroll = new BoardAutoScroll(told);

        scroll.follow(490, 200, el(board), null);
        vi.advanceTimersByTime(50);

        expect(board.scrollLeft).toBeGreaterThan(0);
        expect(board.scrollTop).toBe(0);
        expect(told).toHaveBeenCalled();
        scroll.stop();
    });

    it('scrolls the column\'s body down near its bottom, and not the board', () => {
        const board = scrolled({ left: 0, right: 500, top: 0, bottom: 400 });
        const body = scrolled({ left: 100, right: 200, top: 40, bottom: 400 });
        const scroll = new BoardAutoScroll(() => {});

        scroll.follow(150, 390, el(board), el(body));
        vi.advanceTimersByTime(50);

        expect(body.scrollTop).toBeGreaterThan(0);
        expect(board.scrollLeft).toBe(0);
        scroll.stop();
    });

    it('does not scroll the column\'s body down while the pointer is beside it', () => {
        const body = scrolled({ left: 100, right: 200, top: 40, bottom: 400 });
        const scroll = new BoardAutoScroll(() => {});

        scroll.follow(250, 390, null, el(body));
        scroll.follow(50, 390, null, el(body));
        vi.advanceTimersByTime(50);

        expect(body.scrollTop).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('stops when the pointer leaves the edges', () => {
        const board = scrolled({ left: 0, right: 500, top: 0, bottom: 400 });
        const told = vi.fn();
        const scroll = new BoardAutoScroll(told);

        scroll.follow(490, 200, el(board), null);
        vi.advanceTimersByTime(20);
        scroll.follow(250, 200, el(board), null);
        const at = board.scrollLeft;
        told.mockClear();
        vi.advanceTimersByTime(100);

        expect(board.scrollLeft).toBe(at);
        expect(told).not.toHaveBeenCalled();
    });

    it('stops at the end, telling no step that moved nothing', () => {
        const board = scrolled({ left: 0, right: 500, top: 0, bottom: 400 }, 30);
        const told = vi.fn();
        const scroll = new BoardAutoScroll(told);

        scroll.follow(490, 200, el(board), null);
        vi.advanceTimersByTime(500);

        expect(board.scrollLeft).toBe(30);
        expect(told).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not scroll the board across while the pointer is above or below it', () => {
        const board = scrolled({ left: 0, right: 500, top: 100, bottom: 400 });
        const scroll = new BoardAutoScroll(() => {});

        scroll.follow(490, 50, el(board), null);
        vi.advanceTimersByTime(50);

        expect(board.scrollLeft).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
    });
});
