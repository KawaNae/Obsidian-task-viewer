import { describe, expect, it } from 'vitest';
import { ExportUtils } from '../../../../src/services/export/ExportUtils';
import { FakeEl } from '../../helpers/cardDom';

/**
 * The clone of a view an image is captured from has what the image leaves
 * out taken out before it is laid out: a card's handles (a board's strip
 * among them, so the card keeps no room for it), the toolbar and the current
 * time's line; and no card is selected. The rest is kept.
 */

describe('ExportUtils.leaveOutOfImage', () => {
    it('takes out the handles, the toolbar and the time line, and the selection of a card', () => {
        const clone = new FakeEl('div', 'view-content');
        clone.createDiv('tv-view__toolbar-host');
        const body = clone.createDiv('tv-view__body');
        const day = body.createDiv('timeline-scroll-area__day-column');
        day.createDiv('current-time-indicator');
        const board = body.createDiv('kanban-board');
        const column = board.createDiv('kanban-board__column is-selected');
        const card = column.createDiv('task-card is-selected');
        card.createDiv('task-card__shape');
        card.createDiv('task-card__content');
        card.createDiv('task-card__handle task-card__handle--move task-card__handle--move-right')
            .createDiv('task-card__handle-btn');

        ExportUtils.leaveOutOfImage(clone as unknown as HTMLElement);

        expect(clone.children.map(c => c.className)).toEqual(['tv-view__body']);
        expect(day.children).toEqual([]);
        expect(card.className).toBe('task-card');
        expect(card.children.map(c => c.className)).toEqual(['task-card__shape', 'task-card__content']);
        expect(column.classes.has('is-selected')).toBe(true);
    });
});
