import { describe, expect, it } from 'vitest';
import { DropReveal, commitAndReveal } from '../../../src/interaction/drag/DropReveal';
import { BaseDragStrategy } from '../../../src/interaction/drag/strategies/BaseDragStrategy';
import type { DateDragContext } from '../../../src/interaction/drag/DragStrategy';
import type { DragPlan } from '../../../src/interaction/drag/DragPlan';
import type { Task } from '../../../src/types';
import { makeTask as baseMakeTask } from '../helpers/makeTask';

/** classList だけを持つ最小の要素スタブ（vitest は node environment）。 */
function makeEl(...classes: string[]): HTMLElement & { classes: Set<string> } {
    const set = new Set(classes);
    const el = {
        classes: set,
        classList: {
            add: (...c: string[]) => c.forEach(x => set.add(x)),
            remove: (...c: string[]) => c.forEach(x => set.delete(x)),
            contains: (c: string) => set.has(c),
        },
        style: {} as CSSStyleDeclaration,
    };
    return el as unknown as HTMLElement & { classes: Set<string> };
}

describe('DropReveal', () => {
    it('reveals everything when no commit happened (cancel / click / no-op drag)', () => {
        const reveal = new DropReveal();
        const el = makeEl('task-card', 'is-dragging', 'is-drag-hidden');

        reveal.finish([el]);

        expect(el.classes.has('is-drag-hidden')).toBe(false);
        expect(el.classes.has('is-dragging')).toBe(false);
        expect(el.classes.has('task-card')).toBe(true);
    });

    it('reveals a source card whose committed geometry was applied', () => {
        const reveal = new DropReveal();
        const el = makeEl('is-drag-hidden');

        reveal.gate();
        reveal.markApplied(el);
        reveal.finish([el]);

        expect(el.classes.has('is-drag-hidden')).toBe(false);
    });

    it('keeps a committed-but-unapplied source card hidden for the next render', () => {
        const reveal = new DropReveal();
        const el = makeEl('is-dragging', 'is-drag-hidden');

        reveal.gate();
        reveal.finish([el]);

        // 旧ジオメトリのまま可視にすると 1 フレーム露出する → 隠したまま渡す
        expect(el.classes.has('is-drag-hidden')).toBe(true);
        expect(el.classes.has('is-dragging')).toBe(false);
    });

    it('converts a dimmed cross-view source to hidden rather than restoring it', () => {
        const reveal = new DropReveal();
        const el = makeEl('is-drag-source-dimmed');

        reveal.gate();
        reveal.finish([el]);

        expect(el.classes.has('is-drag-source-dimmed')).toBe(false);
        expect(el.classes.has('is-drag-hidden')).toBe(true);
    });

    it('never invents concealment for a card the gesture was not hiding', () => {
        // Grid の同一週 resize: ソースカードを直接動かすので hide も ghost も無い
        const reveal = new DropReveal();
        const el = makeEl('is-dragging');

        reveal.gate();
        reveal.finish([el]);

        expect(el.classes.has('is-drag-hidden')).toBe(false);
        expect(el.classes.has('is-dragging')).toBe(false);
    });

    it('is idempotent — dragEl is passed through both base and subclass cleanup', () => {
        const reveal = new DropReveal();
        const applied = makeEl('is-drag-hidden');
        const unapplied = makeEl('is-drag-hidden');

        reveal.gate();
        reveal.markApplied(applied);
        reveal.finish([applied, unapplied]);
        reveal.finish([applied, unapplied]);

        expect(applied.classes.has('is-drag-hidden')).toBe(false);
        expect(unapplied.classes.has('is-drag-hidden')).toBe(true);
    });
});

/**
 * Every surface's gesture lets go through `commitAndReveal`, whatever its
 * write: the order after the write is what keeps the source's old place from
 * showing for a frame.
 */
describe('commitAndReveal', () => {
    it('writes, gates, lets the gesture mark what it drew, reveals what it marked, then drops the ghosts', async () => {
        const log: string[] = [];
        const reveal = new DropReveal();
        const drawn = makeEl('is-drag-hidden');
        const left = makeEl('is-drag-hidden');

        await commitAndReveal(reveal, {
            commit: async () => { log.push('commit'); return true; },
            sourceElements: [drawn, left],
            applyGeometry: () => {
                log.push('applyGeometry');
                reveal.markApplied(drawn);
            },
            clearGhosts: () => log.push('clearGhosts'),
        });

        expect(log).toEqual(['commit', 'applyGeometry', 'clearGhosts']);
        expect(drawn.classes.has('is-drag-hidden')).toBe(false);
        // Not drawn where it was let go: left hidden for the next render.
        expect(left.classes.has('is-drag-hidden')).toBe(true);
    });

    it('leaves every source hidden for the next render when the gesture draws none of them', async () => {
        // A card that moves to where the view's order puts it is drawn anew
        // by the next render, not by the gesture.
        const reveal = new DropReveal();
        const el = makeEl('is-dragging', 'is-drag-hidden');
        let ghosts = 1;

        await commitAndReveal(reveal, {
            commit: async () => true,
            sourceElements: [el],
            clearGhosts: () => { ghosts = 0; },
        });

        expect(el.classes.has('is-drag-hidden')).toBe(true);
        expect(el.classes.has('is-dragging')).toBe(false);
        expect(ghosts).toBe(0);
    });

    it('reveals every source, drawing none, when nothing was written', async () => {
        const log: string[] = [];
        const reveal = new DropReveal();
        const el = makeEl('is-drag-hidden');

        await commitAndReveal(reveal, {
            commit: async () => { log.push('commit'); return false; },
            sourceElements: [el],
            applyGeometry: () => log.push('applyGeometry'),
            clearGhosts: () => log.push('clearGhosts'),
        });

        expect(log).toEqual(['commit', 'clearGhosts']);
        expect(el.classes.has('is-drag-hidden')).toBe(false);
    });

    it('keeps the sources hidden and the ghosts up while the write is in flight', async () => {
        const reveal = new DropReveal();
        const el = makeEl('is-drag-hidden');
        let finishWrite!: (wrote: boolean) => void;
        let ghosts = 1;

        const done = commitAndReveal(reveal, {
            commit: () => new Promise<boolean>(resolve => { finishWrite = resolve; }),
            sourceElements: [el],
            clearGhosts: () => { ghosts = 0; },
        });
        await Promise.resolve();

        expect(el.classes.has('is-drag-hidden')).toBe(true);
        expect(ghosts).toBe(1);

        finishWrite(false);
        await done;
        expect(el.classes.has('is-drag-hidden')).toBe(false);
        expect(ghosts).toBe(0);
    });
});

// ---------------------------------------------------------------------------

function makeTask(overrides: Partial<Task> = {}): Task {
    return baseMakeTask({
        id: 'tv-inline:test.md:ln:1',
        file: 'test.md',
        line: 0,
        content: 'test',
        statusChar: ' ',
        indent: 0,
        childIds: [],
        childLines: [],
        tags: [],
        originalText: '- [ ] test',
        parserId: 'tv-inline',
        startDate: '2026-08-12',
        startTime: '10:00',
        endDate: '2026-08-12',
        endTime: '11:00',
        ...overrides,
    });
}

/** commitAndReveal の順序だけを観測する最小の Strategy。 */
class OrderProbeStrategy extends BaseDragStrategy {
    name = 'OrderProbe';
    readonly log: string[] = [];

    onDown(): void { /* unused */ }
    onMove(): void { /* unused */ }
    async onUp(): Promise<void> { /* unused */ }

    async run(context: DateDragContext, plan: DragPlan | null, elements: HTMLElement[]): Promise<void> {
        await this.commitAndReveal({
            context,
            plan,
            taskId: 'tv-inline:test.md:ln:1',
            sourceElements: elements,
            applyGeometry: () => {
                this.log.push('applyGeometry');
                for (const el of elements) this.dropReveal.markApplied(el);
            },
            clearGhosts: () => this.log.push('clearGhosts'),
        });
    }
}

function makeContext(log: string[], onUpdate?: () => void, written = true): DateDragContext {
    return {
        plugin: { settings: { startHour: 5 } },
        index: { getTask: () => undefined },
        operations: {
            updateTask: async () => {
                log.push('commit');
                onUpdate?.();
                await Promise.resolve();
                return { written };
            },
        },
        onTaskClick: () => log.push('restoreSelection'),
    } as unknown as DateDragContext;
}

describe('BaseDragStrategy.commitAndReveal', () => {
    it('commits, applies the committed geometry, then reveals and drops the ghosts', async () => {
        const strategy = new OrderProbeStrategy();
        const context = makeContext(strategy.log);
        const el = makeEl('is-drag-hidden');
        const plan: DragPlan = {
            edits: { startDay: '2026-08-13', startTime: '10:00' },
            baseTask: makeTask(),
        };

        await strategy.run(context, plan, [el]);

        expect(strategy.log).toEqual(['commit', 'restoreSelection', 'applyGeometry', 'clearGhosts']);
        expect(el.classes.has('is-drag-hidden')).toBe(false);
    });

    it('reveals the old geometry, applying nothing, when the write was refused', async () => {
        // The file still holds the old geometry, so the source card is right
        // as it is; drawing it at the drop would show a place the task is not.
        const strategy = new OrderProbeStrategy();
        const context = makeContext(strategy.log, undefined, false);
        const el = makeEl('is-drag-hidden');

        await strategy.run(context, {
            edits: { startDay: '2026-08-13', startTime: '10:00' },
            baseTask: makeTask(),
        }, [el]);

        expect(strategy.log).toEqual(['commit', 'restoreSelection', 'clearGhosts']);
        expect(el.classes.has('is-drag-hidden')).toBe(false);
    });

    it('leaves the source hidden while the write is in flight', async () => {
        const strategy = new OrderProbeStrategy();
        const el = makeEl('is-drag-hidden');
        let hiddenDuringWrite: boolean | null = null;
        const context = makeContext(strategy.log, () => {
            hiddenDuringWrite = el.classes.has('is-drag-hidden');
        });

        await strategy.run(context, {
            edits: { startDay: '2026-08-13', startTime: '10:00' },
            baseTask: makeTask(),
        }, [el]);

        // write の往復中に可視へ戻ると、その間ずっと旧位置が見える
        expect(hiddenDuringWrite).toBe(true);
    });

    it('reveals without gating when the drag produced no write', async () => {
        const strategy = new OrderProbeStrategy();
        const context = makeContext(strategy.log);
        const el = makeEl('is-drag-hidden');

        // 掴んだだけで値が変わっていない → updateTask は呼ばれない
        await strategy.run(context, {
            edits: { startDay: '2026-08-12', startTime: '10:00' },
            baseTask: makeTask(),
        }, [el]);

        expect(strategy.log).toEqual(['clearGhosts']);
        // 旧ジオメトリがそのまま正しいので、隠したままにしてはいけない
        expect(el.classes.has('is-drag-hidden')).toBe(false);
    });
});
