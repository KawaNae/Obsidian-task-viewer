import type { Task } from '../../types';
import type { IndexReads } from '../../services/core/TaskIndex';
import { heldBy } from '../../views/taskcard/CardHold';
import { HANDLE_GRIP_CLASS } from './constants';

/** A card a press is on, and the task it is drawn from. */
export interface CardGrab {
    card: HTMLElement;
    /** The task's name, read from the card's hold. */
    name: string;
    task: Task;
    /** The handle pressed (`.task-card__handle-btn`), or null for the card's body. */
    handle: HTMLElement | null;
}

/**
 * What a press on `target` grabs: the card it is on and the task the card was
 * last drawn from, read now from its hold (a card, with the handles in it, is
 * kept across readings that rename the task: `CardHold`). Null when the press
 * is on no card, or the card's task is no longer in the index.
 */
export function grabAt(target: HTMLElement, index: Pick<IndexReads, 'getTask'>): CardGrab | null {
    const card = target.closest<HTMLElement>('.task-card');
    const name = card ? (heldBy(card)?.name ?? null) : null;
    if (!card || !name) return null;
    const task = index.getTask(name);
    if (!task) return null;
    return { card, name, task, handle: target.closest<HTMLElement>(`.${HANDLE_GRIP_CLASS}`) };
}

/** Whether a grab starts a drag: it is on a handle, and the task can be written. */
export function startsDrag(grab: CardGrab): boolean {
    return grab.handle !== null && !grab.task.isReadOnly;
}
