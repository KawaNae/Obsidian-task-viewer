import { describe, expect, it, vi } from 'vitest';
import { DateDragRouter } from '../../../src/interaction/drag/DateDragRouter';
import type { DragSession } from '../../../src/interaction/drag/DragSession';
import type { DateDragContext } from '../../../src/interaction/drag/DragStrategy';
import { holdCard } from '../../../src/views/taskcard/CardHold';
import type { DisplayTask, Task } from '../../../src/types';
import { FakeEl } from '../helpers/cardDom';
import { makeTask } from '../helpers/makeTask';

/**
 * A press on Timeline's and Calendar's cards: on the card's body it selects
 * the task, a read-only one's too; on a handle it starts a drag, unless the
 * task is read-only, which nothing may write.
 */

function rig(task: Task) {
    const card = new FakeEl('div', 'task-card');
    holdCard(card as unknown as HTMLElement, task as DisplayTask, { scope: 's', name: task.id }, []);
    const body = card.createDiv('task-card__content');
    const handle = card.createDiv('task-card__handle task-card__handle--move').createDiv('task-card__handle-btn');
    const onTaskClick = vi.fn();
    const start = vi.fn();
    const context = { index: { getTask: (id: string) => (id === task.id ? task : undefined) }, onTaskClick } as unknown as DateDragContext;
    const router = new DateDragRouter(context, { start } as unknown as DragSession<DateDragContext>);
    const press = (target: FakeEl) => {
        const e = { target, preventDefault: vi.fn() };
        router.handle(e as unknown as PointerEvent);
        return e;
    };
    return { body, handle, onTaskClick, start, press };
}

describe('DateDragRouter', () => {
    it('selects the task on a press on the card\'s body, and starts no drag', () => {
        const { body, onTaskClick, start, press } = rig(makeTask({ id: 'a' }));

        press(body);

        expect(onTaskClick).toHaveBeenCalledWith('a');
        expect(start).not.toHaveBeenCalled();
    });

    it('selects a read-only task on a press on the card\'s body', () => {
        const { body, onTaskClick, start, press } = rig(makeTask({ id: 'r', isReadOnly: true }));

        press(body);

        expect(onTaskClick).toHaveBeenCalledWith('r');
        expect(start).not.toHaveBeenCalled();
    });

    it('starts a drag on a press on a handle, selecting nothing', () => {
        const task = makeTask({ id: 'a' });
        const { handle, onTaskClick, start, press } = rig(task);

        const e = press(handle);

        expect(start).toHaveBeenCalledTimes(1);
        expect(start.mock.calls[0][2]).toBe(task);
        expect(e.preventDefault).toHaveBeenCalled();
        expect(onTaskClick).not.toHaveBeenCalled();
    });

    it('does nothing on a press on a read-only task\'s handle', () => {
        const { handle, onTaskClick, start, press } = rig(makeTask({ id: 'r', isReadOnly: true }));

        const e = press(handle);

        expect(start).not.toHaveBeenCalled();
        expect(onTaskClick).not.toHaveBeenCalled();
        expect(e.preventDefault).not.toHaveBeenCalled();
    });
});
