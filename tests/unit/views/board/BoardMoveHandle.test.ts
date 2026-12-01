import { describe, expect, it } from 'vitest';
import { placeMoveHandle } from '../../../../src/views/board/KanbanBoard';
import { HANDLE_GRIP_CLASS } from '../../../../src/interaction/drag/constants';
import { FakeEl } from '../../helpers/cardDom';
import { makeTask } from '../../helpers/makeTask';

/**
 * A board's card is moved by a strip down its right edge, the whole strip
 * the grip a drag reads, shown always but for a read-only task. A card kept
 * across draws gets one strip, and loses it once its task is read-only.
 */

const strips = (card: FakeEl) => card.querySelectorAll(':scope > .task-card__handle--move-right');

describe('placeMoveHandle', () => {
    it('gives a writable task\'s card one strip, its grip the handle a drag reads', () => {
        const card = new FakeEl('div', 'task-card');

        placeMoveHandle(card as unknown as HTMLElement, makeTask());

        expect(strips(card)).toHaveLength(1);
        expect(strips(card)[0].classes.has('task-card__handle--move')).toBe(true);
        expect(strips(card)[0].children.map(c => [...c.classes])).toEqual([[HANDLE_GRIP_CLASS]]);
    });

    it('keeps one strip on a card drawn again', () => {
        const card = new FakeEl('div', 'task-card');

        placeMoveHandle(card as unknown as HTMLElement, makeTask());
        placeMoveHandle(card as unknown as HTMLElement, makeTask());

        expect(strips(card)).toHaveLength(1);
    });

    it('gives a read-only task\'s card none, and takes it from a card whose task became read-only', () => {
        const fresh = new FakeEl('div', 'task-card');
        placeMoveHandle(fresh as unknown as HTMLElement, makeTask({ isReadOnly: true }));
        expect(strips(fresh)).toHaveLength(0);

        const kept = new FakeEl('div', 'task-card');
        placeMoveHandle(kept as unknown as HTMLElement, makeTask());
        placeMoveHandle(kept as unknown as HTMLElement, makeTask({ isReadOnly: true }));
        expect(strips(kept)).toHaveLength(0);
    });
});
