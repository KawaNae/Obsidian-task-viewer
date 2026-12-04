import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskCardRenderer, type RenderOptions } from '../../../../src/views/taskcard/TaskCardRenderer';
import { TIME_TOP_RIGHT } from '../../../../src/views/taskcard/TopRightFieldResolver';
import { buildChildEntries } from '../../../../src/services/data/ChildEntryBuilder';
import { toDisplayTask, type TaskLookup } from '../../../../src/services/display/DisplayTaskConverter';
import { makeTask } from '../../helpers/makeTask';
import type { Task, TaskViewerSettings } from '../../../../src/types';
import { FakeEl, stubCardDocument } from '../../helpers/cardDom';
import { t } from '../../../../src/i18n';

/**
 * A card's overdue mark: the glyph of its level, a filled circle with a cross
 * past the due and a filled triangle with an exclamation mark past the end.
 * It goes before the name, right after the checkbox, on every card, whatever
 * its top right shows; the top right has none. A done parent kept open by a
 * child not done has the same mark in the same place, and the count of its
 * children carries none. Nothing of the mark is in the markdown Obsidian
 * draws.
 */

const drawn: string[] = [];

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('obsidian');
    const dom = await import('../../helpers/cardDom');
    return {
        ...actual,
        Component: dom.FakeComponent,
        MarkdownRenderer: {
            render: async (_app: unknown, markdown: string, el: FakeEl) => {
                drawn.push(markdown);
                dom.drawMarkdown(markdown, el);
            },
        },
    };
});

beforeEach(() => {
    drawn.length = 0;
    stubCardDocument();
});

const settings = {
    startHour: 0,
    childCollapseThreshold: 5,
    enableCardFileLink: false,
    statusDefinitions: [
        { char: ' ', label: 'Todo', isComplete: false },
        { char: 'x', label: 'Done', isComplete: true },
    ],
} as unknown as TaskViewerSettings;

const PARENT = 'tv-inline:a.md:n:0';
const CHILD = 'tv-outside:a.md:1';

/** Past its due: a day long gone, with a time. */
const PAST_DUE: Partial<Task> = { startDate: '2020-01-01', startTime: '10:00', endTime: '11:00', due: '2020-01-01' };
/** Past its end, with no due. */
const PAST_END: Partial<Task> = { startDate: '2020-01-01', startTime: '10:00', endTime: '11:00' };
/** Ahead: not overdue. */
const AHEAD: Partial<Task> = { startDate: '2999-01-01', startTime: '10:00', endTime: '11:00' };

function draw(rows: Map<string, Task>, options: Partial<RenderOptions> = {}) {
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
    renderer.render(card as unknown as HTMLElement, toDisplayTask(rows.get(PARENT)!, 0, lookup), settings, {
        key: { scope: 'test', name: PARENT },
        topRight: { mode: 'fields', config: TIME_TOP_RIGHT },
        ...options,
    });
    const parentLine = card.querySelector('.task-card__content')!.querySelector(':scope > ul > li')!;
    const atTime = card.querySelectorAll('.task-card__time .task-card__overdue-icon');
    const atName = parentLine.querySelectorAll('.task-card__overdue-icon');
    return { card, parentLine, atTime, atName };
}

/** A mark's glyph: the tag of its filled shape, and the paths cut out of it. */
function glyph(mark: FakeEl) {
    const svg = mark.children[0];
    return {
        svg: svg.tagName,
        fill: svg.querySelectorAll('.task-card__overdue-fill').map(el => el.tagName),
        cut: svg.querySelectorAll('.task-card__overdue-cut').map(el => el.getAttribute('d')),
    };
}

function alone(dates: Partial<Task>, statusChar = ' '): Map<string, Task> {
    return new Map([[PARENT, makeTask({ id: PARENT, file: 'a.md', content: 'parent', statusChar, ...dates })]]);
}

/** A done parent with one child not done. */
function keptOpen(dates: Partial<Task>): Map<string, Task> {
    return new Map([
        [PARENT, makeTask({ id: PARENT, file: 'a.md', content: 'parent', statusChar: 'x', childIds: [CHILD], ...dates })],
        [CHILD, makeTask({ id: CHILD, file: 'a.md', line: 1, content: 'child', parentId: PARENT })],
    ]);
}

describe("a card's mark", () => {
    it('is a filled circle with a cross past the due', () => {
        const [mark] = draw(alone(PAST_DUE)).atName;
        expect(glyph(mark)).toEqual({ svg: 'svg', fill: ['circle'], cut: ['m15 9-6 6', 'm9 9 6 6'] });
    });

    it('is a filled triangle with an exclamation mark past the end', () => {
        const [mark] = draw(alone(PAST_END)).atName;
        expect(glyph(mark)).toEqual({ svg: 'svg', fill: ['path'], cut: ['M12 9v4', 'M12 17h.01'] });
    });

    it('is named for a screen reader and its tooltip, by its level', () => {
        expect(draw(alone(PAST_DUE)).atName[0].getAttribute('aria-label')).toBe(t('aria.pastDue'));
        expect(draw(alone(PAST_DUE)).atName[0].getAttribute('role')).toBe('img');
        expect(draw(alone(PAST_END)).atName[0].getAttribute('aria-label')).toBe(t('aria.pastEnd'));
        expect(t('aria.pastDue')).not.toBe(t('aria.pastEnd'));
    });

    it('is none when the task is not overdue', () => {
        const { card } = draw(alone(AHEAD));
        expect(card.querySelectorAll('.task-card__overdue-icon')).toHaveLength(0);
    });
});

describe('the place of the mark', () => {
    it.each([
        ['a time', { topRight: { mode: 'fields', config: TIME_TOP_RIGHT } }],
        ['no top right', { topRight: { mode: 'none' } }],
        ['a field other than a time', { topRight: { mode: 'fields', config: { fields: ['status'], separator: '' } } }],
    ] as [string, Partial<RenderOptions>][])('is before the name alone, right after the checkbox, on a card that shows %s at its top right', (_, options) => {
        const { card, parentLine, atTime, atName } = draw(alone(PAST_DUE), options);
        expect(atTime).toHaveLength(0);
        expect(card.querySelectorAll('.task-card__overdue-icon')).toHaveLength(1);
        expect(parentLine.children.map(c => c.tagName).slice(0, 2)).toEqual(['input', 'span']);
        expect(parentLine.children[1]).toBe(atName[0]);
    });

    it('is before the name of a task with no time', () => {
        const { card, atName } = draw(alone({ startDate: '2020-01-01', due: '2020-01-01' }));
        expect(card.querySelector('.task-card__time')).toBeNull();
        expect(atName).toHaveLength(1);
    });
});

describe('a done parent kept open by a child not done', () => {
    it.each([
        ['its children under its line', {}],
        ['its children collapsed', {}, 1],
        ['compact', { compact: true }],
    ] as [string, Partial<RenderOptions>, number?][])('has the mark in the same places, %s', (_, options, threshold) => {
        const rows = keptOpen(PAST_END);
        const { card, atTime, atName } = threshold === undefined
            ? draw(rows, options)
            : drawCollapsed(rows);
        expect(card.dataset.overdueCause).toBe('child');
        expect(atTime).toHaveLength(0);
        expect(atName).toHaveLength(1);
        expect(glyph(atName[0]).fill).toEqual(['path']);
    });

    it('counts its children with no mark', () => {
        const compact = draw(keptOpen(PAST_DUE), { compact: true });
        expect(compact.card.querySelector('.task-card__child-count')!.textContent).toBe('0/1');
        const collapsed = drawCollapsed(keptOpen(PAST_DUE));
        expect(collapsed.card.querySelector('.task-card__children-toggle')!.innerHTML).toMatch(/<\/span> 0\/1$/);
    });
});

describe('the stripes', () => {
    it('are one box in the shape, the first child of the card, overdue or not: the stylesheet shows it by data-overdue', () => {
        for (const dates of [PAST_DUE, AHEAD]) {
            const { card } = draw(alone(dates));
            const shape = card.children[0];
            expect(shape.className).toBe('task-card__shape');
            expect(shape.children.map(c => c.className)).toEqual(['task-card__overdue-stripes']);
        }
        expect(draw(alone(PAST_DUE)).card.dataset.overdue).toBe('past-due');
        expect(draw(alone(AHEAD)).card.dataset.overdue).toBeUndefined();
    });
});

describe('the markdown', () => {
    it('is the status and the name, with no mark', () => {
        draw(alone(PAST_DUE));
        draw(keptOpen(PAST_END));
        expect(drawn).toContain('- [ ] parent');
        expect(drawn.join('\n')).not.toMatch(/🚨|⚠️/);
    });
});

/** Drawn with the children collapsed: a threshold of one child. */
function drawCollapsed(rows: Map<string, Task>) {
    const saved = settings.childCollapseThreshold;
    settings.childCollapseThreshold = 1;
    try {
        return draw(rows);
    } finally {
        settings.childCollapseThreshold = saved;
    }
}
