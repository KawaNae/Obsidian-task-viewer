import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskCardRenderer, type RenderOptions } from '../../../../src/views/taskcard/TaskCardRenderer';
import { buildChildEntries } from '../../../../src/services/data/ChildEntryBuilder';
import { toDisplayTask, type TaskLookup } from '../../../../src/services/display/DisplayTaskConverter';
import { makeTask } from '../../helpers/makeTask';
import type { Task, TaskViewerSettings } from '../../../../src/types';
import { FakeEl, stubCardDocument } from '../../helpers/cardDom';

/**
 * Every task line a card draws carries whether it is done
 * (`data-completion`, `taskCompletion`): `done`, `open`, or `partial` for a
 * line whose own status is done with a task not done below it. The parent's
 * line and each child's are judged by the one rule, whether the children are
 * under the parent's line, collapsed, or only counted (compact). The
 * stylesheet draws a partial line without the strike of a done one.
 */

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('obsidian');
    const dom = await import('../../helpers/cardDom');
    return {
        ...actual,
        Component: dom.FakeComponent,
        setIcon: () => { },
        MarkdownRenderer: {
            render: async (_app: unknown, markdown: string, el: FakeEl) => { dom.drawMarkdown(markdown, el); },
        },
    };
});

beforeEach(() => {
    stubCardDocument();
});

const settings = {
    startHour: 0,
    childCollapseThreshold: 5,
    enableCardFileLink: false,
    statusDefinitions: [
        { char: ' ', label: 'Todo', isComplete: false },
        { char: 'x', label: 'Done', isComplete: true },
        { char: '-', label: 'Cancelled', isComplete: true },
        { char: '!', label: 'Important', isComplete: true },
    ],
} as unknown as TaskViewerSettings;

const PARENT = 'tv-inline:a.md:n:0';
const CHILD = 'tv-outside:a.md:1';
const GRAND = 'tv-outside:a.md:2';

/** A parent, its child and the child's child, of these statuses. */
function family(parent: string, child: string, grand: string): Map<string, Task> {
    return new Map([
        [PARENT, makeTask({ id: PARENT, file: 'a.md', content: 'parent', statusChar: parent, childIds: [CHILD] })],
        [CHILD, makeTask({ id: CHILD, file: 'a.md', line: 1, content: 'child', statusChar: child, parentId: PARENT, childIds: [GRAND] })],
        [GRAND, makeTask({ id: GRAND, file: 'a.md', line: 2, content: 'grand', statusChar: grand, parentId: CHILD })],
    ]);
}

function draw(rows: Map<string, Task>, options: Partial<RenderOptions> = {}, threshold = 5) {
    const lookup: TaskLookup = (id) => rows.get(id);
    const readService = {
        getChildEntries: (task: Task) => buildChildEntries(task, lookup),
        getDisplayTask: (id: string) => { const row = lookup(id); return row && toDisplayTask(row, 0, lookup); },
    };
    const renderer = new TaskCardRenderer({
        app: { workspace: { trigger: () => { } } } as never,
        readService: readService as never,
        index: { getTask: lookup, onTaskDeleted: () => () => { } } as never,
        operations: { updateTask: vi.fn() } as never,
        menuPresenter: { present: vi.fn() } as never,
        linkRuntime: { hoverSource: 'test', getHoverParent: () => ({}) } as never,
        getSettings: () => settings,
        getMaskMode: () => false,
        actions: {
            openDetail: vi.fn(), showMenu: vi.fn(), showChildMenu: vi.fn(), openInEditor: vi.fn(),
            doubleTapAction: vi.fn(() => 'detail' as const), bindMenu: vi.fn(),
        },
    });
    const card = new FakeEl('div', 'task-card');
    renderer.render(card as unknown as HTMLElement, toDisplayTask(rows.get(PARENT)!, 0, lookup), { ...settings, childCollapseThreshold: threshold }, {
        key: { scope: 'test', name: PARENT },
        topRight: { mode: 'none' },
        ...options,
    });
    const content = card.querySelector('.task-card__content')!;
    const parentLine = content.querySelector(':scope > ul > li')!;
    /** Each task line's completion, in the order drawn. */
    const lines = content.querySelectorAll('.task-list-item').map(li => li.dataset.completion);
    return { card, parentLine, lines };
}

describe('a done parent and child with a grandchild not done', () => {
    it('has its parent and child partial and its grandchild open, the children under its line', () => {
        expect(draw(family('x', 'x', ' ')).lines).toEqual(['partial', 'partial', 'open']);
    });

    it('has the same lines with its children collapsed', () => {
        const { card, lines } = draw(family('x', 'x', ' '), {}, 1);
        expect(card.querySelector('.task-card__children')).not.toBeNull();
        expect(lines).toEqual(['partial', 'partial', 'open']);
    });

    it('has its parent partial when compact', () => {
        expect(draw(family('x', 'x', ' '), { compact: true }).lines).toEqual(['partial']);
    });
});

describe('the count of the tasks below a card', () => {
    /** The count of a collapsed section, or of a compact card. */
    function count(rows: Map<string, Task>, compact: boolean): string {
        const { card } = compact ? draw(rows, { compact: true }) : draw(rows, {}, 1);
        const text = compact
            ? card.querySelector('.task-card__child-count')!.textContent
            : card.querySelector('.task-card__children-toggle')!.innerHTML.replace(/^.*<\/span> /, '');
        return text ?? '';
    }

    it.each([false, true])('counts every task below it, and as done only those done with all below them (compact: %s)', (compact) => {
        expect(count(family('x', 'x', ' '), compact)).toBe('0/2');
        expect(count(family('x', 'x', 'x'), compact)).toBe('2/2');
        expect(count(family(' ', ' ', 'x'), compact)).toBe('1/2');
    });

    /** A done parent with a line of `depth` tasks below it, each the child of the one before; the last of `last`. */
    function chain(depth: number, last: string): Map<string, Task> {
        const id = (n: number) => n === 0 ? PARENT : `tv-outside:a.md:${n}`;
        const rows = new Map<string, Task>();
        for (let n = 0; n <= depth; n++) {
            rows.set(id(n), makeTask({
                id: id(n), file: 'a.md', line: n, content: `level ${n}`,
                statusChar: n === depth ? last : 'x',
                ...(n > 0 && { parentId: id(n - 1) }),
                childIds: n < depth ? [id(n + 1)] : [],
            }));
        }
        return rows;
    }

    it.each([false, true])('counts the ten levels it draws, and a task not done deeper keeps those above it from done (compact: %s)', (compact) => {
        // Twelve levels below the card: the card draws ten, so m is 10.
        expect(count(chain(12, 'x'), compact)).toBe('10/10');
        // The twelfth, not drawn, is not done: each of the ten drawn has it below.
        expect(count(chain(12, ' '), compact)).toBe('0/10');
    });
});

describe('a line', () => {
    it('is done when every task below it is done', () => {
        expect(draw(family('x', 'x', 'x')).lines).toEqual(['done', 'done', 'done']);
    });

    it('is open when its own status is not done, whatever is below it', () => {
        expect(draw(family(' ', 'x', ' ')).lines).toEqual(['open', 'partial', 'open']);
    });

    it.each(['-', '!'])('of a status %s that counts as done is partial too, above a task not done', (statusChar) => {
        expect(draw(family(statusChar, statusChar, ' ')).lines).toEqual(['partial', 'partial', 'open']);
    });
});
