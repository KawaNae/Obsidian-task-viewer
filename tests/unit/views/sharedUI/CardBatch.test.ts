import { describe, expect, it, vi } from 'vitest';
import { drawCardBatch, type CardBatchSpec } from '../../../../src/views/sharedUI/CardBatch';
import type { CardReconciler } from '../../../../src/views/sharedUI/CardReconciler';
import { DEFAULT_SETTINGS, type DisplayTask } from '../../../../src/types';
import { FakeEl } from '../../helpers/cardDom';
import { makeTask } from '../../helpers/makeTask';

/**
 * A batch of cards is drawn in order, a card kept under the same key taken
 * again, and what the place adds to a card (`decorate`) is added to each
 * once the renderer has drawn it, kept or new.
 */

describe('drawCardBatch', () => {
    it('adds what the place adds to each card once drawn, a kept card and a new one', () => {
        const body = new FakeEl('div', 'body');
        const kept = new FakeEl('div', 'task-card');
        const reconciler = { acquire: (key: { name: string }) => (key.name === 'k' ? kept : undefined) };
        const order: string[] = [];
        const spec = {
            renderer: { render: vi.fn((_card: unknown, task: DisplayTask) => order.push(`render ${task.id}`)) },
            settings: DEFAULT_SETTINGS,
            scope: 'p',
            topRight: { mode: 'none' },
            decorate: vi.fn((_card: HTMLElement, task: DisplayTask) => order.push(`decorate ${task.id}`)),
        } as unknown as CardBatchSpec;
        const tasks = [makeTask({ id: 'k' }), makeTask({ id: 'n' })] as DisplayTask[];

        drawCardBatch(body as unknown as HTMLElement, tasks, spec, reconciler as unknown as CardReconciler);

        expect(order).toEqual(['render k', 'decorate k', 'render n', 'decorate n']);
        expect(spec.decorate).toHaveBeenNthCalledWith(1, kept, tasks[0]);
        expect(spec.decorate).toHaveBeenNthCalledWith(2, body.children[1], tasks[1]);
        expect(body.children[0]).toBe(kept);
    });
});
