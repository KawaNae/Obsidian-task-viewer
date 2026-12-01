import { describe, expect, it, vi } from 'vitest';
import { grabAt, startsDrag } from '../../../src/interaction/drag/CardGrab';
import { holdCard } from '../../../src/views/taskcard/CardHold';
import type { DisplayTask, Task } from '../../../src/types';
import { FakeEl } from '../helpers/cardDom';
import { makeTask } from '../helpers/makeTask';

/**
 * A press is read the same way on every surface that drags cards: the card it
 * is on, the task the card was last drawn from, whether it is on a handle, and
 * whether the task can be written.
 */

function card(task: Task | DisplayTask) {
    const el = new FakeEl('div', 'task-card');
    holdCard(el as unknown as HTMLElement, task as DisplayTask, { scope: 's', name: task.id }, []);
    const body = el.createDiv('task-card__content');
    const handle = el.createDiv('task-card__handle').createDiv('task-card__handle-btn');
    return { el, body, handle };
}

function indexOf(...tasks: Task[]) {
    return { getTask: vi.fn((id: string) => tasks.find(t => t.id === id)) };
}

describe('grabAt', () => {
    it('reads the card, the task its hold names, and the handle pressed', () => {
        const task = makeTask({ id: 'note.md:ln:3' });
        const { el, handle } = card(task);

        const grab = grabAt(handle as unknown as HTMLElement, indexOf(task));

        expect(grab).toEqual({ card: el, name: 'note.md:ln:3', task, handle });
    });

    it('reads no handle for a press on the card\'s body', () => {
        const task = makeTask({ id: 'a' });
        const { body } = card(task);

        expect(grabAt(body as unknown as HTMLElement, indexOf(task))?.handle).toBeNull();
    });

    it('reads a segment\'s card as the task it is a part of', () => {
        const task = makeTask({ id: 'base' });
        const segment = { ...task, id: 'base##seg:1', originalTaskId: 'base' } as DisplayTask;
        const { handle } = card(segment);
        const index = indexOf(task);

        const grab = grabAt(handle as unknown as HTMLElement, index);

        expect(index.getTask).toHaveBeenCalledWith('base');
        expect(grab?.name).toBe('base');
        expect(grab?.task).toBe(task);
    });

    it('grabs nothing off a card, or of a task the index no longer has', () => {
        const outside = new FakeEl('div', 'timeline-scroll-area');
        expect(grabAt(outside as unknown as HTMLElement, indexOf())).toBeNull();

        const { handle } = card(makeTask({ id: 'gone' }));
        expect(grabAt(handle as unknown as HTMLElement, indexOf())).toBeNull();
    });
});

describe('startsDrag', () => {
    it('starts a drag from a handle of a task that can be written', () => {
        const task = makeTask({ id: 'a' });
        const { handle } = card(task);

        expect(startsDrag(grabAt(handle as unknown as HTMLElement, indexOf(task))!)).toBe(true);
    });

    it('starts none from the card\'s body, nor from a read-only task\'s handle', () => {
        const task = makeTask({ id: 'a' });
        const { body } = card(task);
        expect(startsDrag(grabAt(body as unknown as HTMLElement, indexOf(task))!)).toBe(false);

        const readOnly = makeTask({ id: 'r', isReadOnly: true });
        const { handle } = card(readOnly);
        expect(startsDrag(grabAt(handle as unknown as HTMLElement, indexOf(readOnly))!)).toBe(false);
    });
});
