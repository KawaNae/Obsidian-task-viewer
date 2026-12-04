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
 * A card's overdue mark: a lucide icon of its level, `calendar-x` past the
 * due and `clock-alert` past the end. It goes before the start time when
 * the top right shows one, else before the name, right after the checkbox.
 * A card with the mark at its time has it before its name too, as a
 * fallback the stylesheet shows only where the time row is not (a low timed
 * card). A done parent kept open by a child not done has the same mark in
 * the same places, and the count of its children carries none. Nothing of
 * the mark is in the markdown Obsidian draws.
 */

const drawn: string[] = [];

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('obsidian');
    const dom = await import('../../helpers/cardDom');
    return {
        ...actual,
        Component: dom.FakeComponent,
        setIcon: (el: FakeEl, name: string) => { el.setAttribute('data-icon', name); },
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

describe('a card with a time in its top right', () => {
    it('puts the mark of a task past its due right before the start time, in its unit', () => {
        const { card, atTime } = draw(alone(PAST_DUE));
        expect(atTime).toHaveLength(1);
        expect(atTime[0].dataset.icon).toBe('calendar-x');
        const unit = card.querySelector('.task-card__time-unit')!;
        expect(unit.children.map(c => c.className)).toEqual(['task-card__overdue-icon', 'task-card__time-start']);
    });

    it('marks a task past its end with clock-alert', () => {
        expect(draw(alone(PAST_END)).atTime[0].dataset.icon).toBe('clock-alert');
    });

    it('names each mark for a screen reader and its tooltip, by its level, at the time and before the name', () => {
        const due = draw(alone(PAST_DUE));
        for (const mark of [...due.atTime, ...due.atName]) expect(mark.getAttribute('aria-label')).toBe(t('aria.pastDue'));
        const end = draw(alone(PAST_END));
        for (const mark of [...end.atTime, ...end.atName]) expect(mark.getAttribute('aria-label')).toBe(t('aria.pastEnd'));
        expect(t('aria.pastDue')).not.toBe(t('aria.pastEnd'));
    });

    it('has the mark before its name too, as the fallback, right after the checkbox', () => {
        const { parentLine, atName } = draw(alone(PAST_DUE));
        expect(atName).toHaveLength(1);
        expect(atName[0].classes.has('task-card__overdue-icon--fallback')).toBe(true);
        expect(parentLine.children.map(c => c.tagName).slice(0, 2)).toEqual(['input', 'span']);
        expect(parentLine.children[1]).toBe(atName[0]);
    });

    it('has no mark when the task is not overdue', () => {
        const { card } = draw(alone(AHEAD));
        expect(card.querySelectorAll('.task-card__overdue-icon')).toHaveLength(0);
    });
});

describe('a card with no time in its top right', () => {
    it('puts the mark before the name alone, not as a fallback, when there is no top right', () => {
        const { atTime, atName } = draw(alone(PAST_DUE), { topRight: { mode: 'none' } });
        expect(atTime).toHaveLength(0);
        expect(atName).toHaveLength(1);
        expect(atName[0].classes.has('task-card__overdue-icon--fallback')).toBe(false);
    });

    it('puts the mark before the name when the top right shows something other than a time', () => {
        const { card, atTime, atName } = draw(alone(PAST_DUE), { topRight: { mode: 'fields', config: { fields: ['status'], separator: '' } } });
        expect(card.querySelector('.task-card__time')).not.toBeNull();
        expect(atTime).toHaveLength(0);
        expect(atName).toHaveLength(1);
        expect(atName[0].classes.has('task-card__overdue-icon--fallback')).toBe(false);
    });

    it('puts the mark before the name of a task with no time', () => {
        const { card, atName } = draw(alone({ startDate: '2020-01-01', due: '2020-01-01' }));
        expect(card.querySelector('.task-card__time')).toBeNull();
        expect(atName[0].dataset.icon).toBe('calendar-x');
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
        expect(atTime[0].dataset.icon).toBe('clock-alert');
        expect(atName).toHaveLength(1);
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
