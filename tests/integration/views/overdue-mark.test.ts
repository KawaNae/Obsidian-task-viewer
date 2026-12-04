/**
 * A card's overdue mark, in the running E2E vault: a lucide icon of the
 * overdue level (`calendar-x` past the due, `clock-alert` past the end), in
 * the task's colour, before the start time when the top right shows one,
 * else before the name, right after the checkbox. A timed card too low for
 * its time row (32px or lower) shows the mark before its name instead, in
 * its name band when it has one. A done parent kept open by a child not
 * done has the same mark.
 *
 * The tasks are on a day long past, in a note of the test's own; the views
 * are opened on that day. A card is found by the name its text starts with.
 * Whether a mark shows is read from its boxes (`getClientRects`): a mark in
 * a hidden time row, or one the stylesheet hides, has none. A mark at the
 * time shows only inside the time row's box, which cuts what does not fit.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault open, with the current build
 *     loaded (the preflight builds it into the vault)
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/views/overdue-mark.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { PRELUDE, SETTLE_MS, closeViews, ev, openView, tr } from '../helpers/view-helper';
import { waitForFileDeindexed } from '../helpers/waits';

const FILE = 'test-int-overdue-mark.md';
const DAY = '2026-01-14';
const TAG = 'tvoverduemark';

const NOTE = [
    `- [ ] od-tall #${TAG} @${DAY}T10:00>11:30>${DAY}`,
    `- [ ] od-low #${TAG} @${DAY}T13:00>13:30`,
    `- [ ] od-band #${TAG} @${DAY}T15:00>15:15>${DAY}`,
    `- [x] od-parent #${TAG} @${DAY}T17:00>18:30`,
    `    - [ ] od-child`,
    `- [ ] od-allday #${TAG} @${DAY}>>${DAY}`,
    `- [ ] od-tinted #${TAG} @${DAY}T19:00>20:00`,
    `    - tv-color:: teal`,
    '',
].join('\n');

/** What one card shows of its mark. */
interface Mark {
    name: string;
    height: number;
    overdue: string | null;
    /** The icon of each mark the card has, where it is, and whether it shows. */
    marks: Array<{ at: 'time' | 'name'; icon: string | null; shows: boolean; startShows: boolean; color: string; opacity: string; afterBox: boolean; label: string | null; hovered: boolean }>;
    /** Whether the time row shows. */
    timeShows: boolean;
    /** The text of the other fields in the time row, and whether each is cut. */
    fields: Array<{ text: string; cut: boolean }>;
    /** The opacity of the time row's box and of its start time. */
    timeOpacity: [string, string] | null;
}

/**
 * The marks of the test's cards in `view`; `pinned` reads the pinned lists'
 * cards, else the view's own. `cardWidth`, when given, narrows each card read
 * to it (in px) first.
 */
function marks(view: string, pinned = false, cardWidth?: number): Record<string, Mark[]> {
    return ev(`(async () => {
        ${PRELUDE}
        const el = V(${JSON.stringify(view)}).contentEl;
        const mine = (card) => !!card.closest('.tv-sidebar__frames, .pinned-list') === ${pinned};
        const width = ${JSON.stringify(cardWidth ?? null)};
        if (width !== null) for (const card of el.querySelectorAll('.task-card')) if (mine(card)) card.style.width = width + 'px';
        await wait(${SETTLE_MS});
        const out = {};
        for (const card of el.querySelectorAll('.task-card')) {
            if (!mine(card)) continue;
            const text = card.querySelector('.task-card__content')?.textContent ?? '';
            const name = text.match(/od-[a-z]+/)?.[0];
            if (!name) continue;
            const time = card.querySelector(':scope > .task-card__time');
            const start = time?.querySelector('.task-card__time-start');
            // Inside the time row's box, which cuts what does not fit on its line.
            const inRow = (r) => {
                const b = time.getBoundingClientRect();
                return r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
            };
            const read = (icon, at) => ({
                at,
                icon: icon.querySelector('svg')?.getAttribute('class') ?? null,
                shows: icon.getClientRects().length > 0 && (at === 'name' || inRow(icon.getBoundingClientRect())),
                startShows: !!start && inRow(start.getBoundingClientRect()),
                color: getComputedStyle(icon).color,
                opacity: getComputedStyle(icon).opacity,
                afterBox: icon.previousElementSibling?.matches('input.task-list-item-checkbox') ?? false,
                label: icon.getAttribute('aria-label'),
                // What a pointer at its middle lands on, for its tooltip.
                hovered: (() => {
                    const r = icon.getBoundingClientRect();
                    return r.width > 0 && !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.task-card__overdue-icon');
                })(),
            });
            (out[name] ??= []).push({
                name,
                height: card.getBoundingClientRect().height,
                overdue: card.dataset.overdue ?? null,
                marks: [
                    ...[...card.querySelectorAll(':scope > .task-card__time .task-card__overdue-icon')].map(i => read(i, 'time')),
                    ...[...card.querySelectorAll(':scope > .task-card__content > ul > li > .task-card__overdue-icon, :scope > .task-card__content > ul > li > p > .task-card__overdue-icon')].map(i => read(i, 'name')),
                ],
                timeShows: !!time && time.getClientRects().length > 0,
                fields: time ? [...time.querySelectorAll('.task-card__time-seg')].map(s => ({ text: s.textContent, cut: s.scrollWidth > s.clientWidth + 0.5 })) : [],
                timeOpacity: time && start ? [getComputedStyle(time).opacity, getComputedStyle(start).opacity] : null,
            });
        }
        return JSON.stringify(out);
    })()`);
}

/** The colour `value` resolves to in the view, as a computed colour. */
function colorOf(view: string, value: string): string {
    return ev(`(async () => {
        ${PRELUDE}
        const probe = V(${JSON.stringify(view)}).contentEl.createSpan();
        probe.style.color = ${JSON.stringify(value)};
        const color = getComputedStyle(probe).color;
        probe.remove();
        return JSON.stringify(color);
    })()`);
}

/** The one mark of `card` that shows. */
function shown(card: Mark) {
    const showing = card.marks.filter(m => m.shows);
    expect(showing, JSON.stringify(card)).toHaveLength(1);
    return showing[0];
}

const TAGGED = { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: [TAG] }] };

/** A list of the test's tasks, showing `fields` at its top right, joined by `separator`. */
function list(id: string, fields: string[], separator = '') {
    return {
        id,
        name: id,
        filterState: TAGGED,
        applyViewFilter: false,
        ...(fields.length > 0 && { topRight: { fields, separator } }),
    };
}

/** Each overdue card of `r` shows one mark; how many there are. */
function eachOverdueShowsOne(r: Record<string, Mark[]>): number {
    const overdue = Object.values(r).flat().filter(card => card.overdue !== null);
    for (const card of overdue) shown(card);
    return overdue.length;
}

beforeAll(async () => {
    await writeIndexedTestFile(FILE, NOTE);
});

afterAll(async () => {
    await closeViews();
    deleteTestFile(FILE);
    await waitForFileDeindexed(FILE);
});

describe("Timeline's timed cards", () => {
    let r: Record<string, Mark[]>;
    let link: string;

    beforeAll(() => {
        openView('od-tl', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        r = marks('od-tl');
        link = colorOf('od-tl', 'var(--tv-link)');
    });

    it('show the mark before the start time on a card tall enough for its time, in full and in the colour of a task with none, a link\'s', () => {
        const [card] = r['od-tall'];
        expect(card.height).toBeGreaterThan(32);
        expect(card.overdue).toBe('past-due');
        const mark = shown(card);
        expect(mark.at).toBe('time');
        expect(mark.icon).toContain('lucide-calendar-x');
        expect(mark.color).toBe(link);
        expect(card.timeOpacity).toEqual(['1', '0.8']);
        // Named for its tooltip, and a pointer reaches it through the time row, which takes none.
        expect(mark.label).toBe(tr('aria.pastDue'));
        expect(mark.hovered).toBe(true);
    });

    it('show the mark before the name, right after the checkbox, on a card too low for its time', () => {
        const [card] = r['od-low'];
        expect(card.height).toBeLessThanOrEqual(32);
        expect(card.timeShows).toBe(false);
        expect(card.overdue).toBe('past-end');
        const mark = shown(card);
        expect(mark).toMatchObject({ at: 'name', afterBox: true });
        expect(mark.icon).toContain('lucide-clock-alert');
        expect(mark.color).toBe(link);
    });

    it("show the mark in the task's colour", () => {
        const [card] = r['od-tinted'];
        expect(shown(card).color).toBe(colorOf('od-tl', 'teal'));
    });

    it('show the mark in the name band of a card that has one', () => {
        const [card] = r['od-band'];
        expect(card.height).toBeLessThan(22);
        expect(shown(card)).toMatchObject({ at: 'name', afterBox: true });
    });

    it('show the mark of a done parent kept open by its child, its children under its line', () => {
        const [card] = r['od-parent'];
        expect(card.overdue).toBe('past-end');
        expect(shown(card).at).toBe('time');
    });
});

describe('pinned lists', () => {
    it('show the mark before the start time where the top right shows the times, else before the name', () => {
        openView('od-pl', 'timeline-view', {
            date: DAY,
            showSidebar: true,
            sidebar: [list('od-none', []), list('od-times', ['times']), list('od-status', ['status'])],
        });
        const r = marks('od-pl', true);
        // Each task is in the three lists, in their order.
        const [none, times, status] = r['od-tall'];
        expect(shown(none)).toMatchObject({ at: 'name', afterBox: true });
        expect(shown(times).at).toBe('time');
        expect(status.timeShows).toBe(true);
        expect(shown(status)).toMatchObject({ at: 'name', afterBox: true });
        // A task with no time has its mark before its name in every list.
        for (const card of r['od-allday']) expect(shown(card).at).toBe('name');
    });
});

describe('a pinned list with fields before the times', () => {
    beforeAll(() => {
        openView('od-pf', 'timeline-view', {
            date: DAY,
            showSidebar: true,
            sidebar: [list('od-tags-times', ['tags', 'times'], ' ')],
        });
    });

    it('shows the mark and the start time on the line, the fields giving way to them where the card is too narrow for all', () => {
        const wide = marks('od-pf', true)['od-tall'][0];
        expect(shown(wide)).toMatchObject({ at: 'time', startShows: true });
        expect(wide.fields).toEqual([{ text: `#${TAG}`, cut: false }]);

        // The tag is wider than what is left of the line beside the mark and the start time.
        const narrow = marks('od-pf', true, 120)['od-tall'][0];
        expect(shown(narrow)).toMatchObject({ at: 'time', startShows: true });
        expect(narrow.fields).toEqual([{ text: `#${TAG}`, cut: true }]);
    });

    it('keeps the mark where the line is too narrow for the start time too', () => {
        const card = marks('od-pf', true, 50)['od-tall'][0];
        expect(shown(card)).toMatchObject({ at: 'time', startShows: false });
    });
});

describe('every view', () => {
    it.each([
        ['Calendar', 'calendar-view', { date: DAY, showSidebar: false }],
        ['Schedule', 'schedule-view', { date: DAY }],
        ['Kanban, naming its values at the top right', 'kanban-view', {
            filterState: TAGGED,
            showSidebar: false,
            board: { field: { kind: 'status' }, columns: [{ value: ' ' }, { value: 'x' }], other: {}, showValueName: true },
        }],
    ])('shows one mark on each overdue card: %s', (_, type, state) => {
        openView('od-every', type, state);
        const r = marks('od-every');
        // The six tasks are overdue, the done parent by its child.
        expect(eachOverdueShowsOne(r)).toBeGreaterThanOrEqual(5);
    });
});

describe('a press on the mark at the time', () => {
    it('is a press on its card: one selects it and two open its hub, and the handles stay over the mark', () => {
        openView('od-press', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        const got = ev<{ hit: boolean; selected: boolean; hub: boolean; handle: boolean | null; ghost: string }>(`(async () => {
            ${PRELUDE}
            await wait(${SETTLE_MS});
            const el = V('od-press').contentEl;
            const find = () => [...el.querySelectorAll('.timeline-scroll-area__day-column > .task-card')]
                .find(c => c.querySelector('.task-card__content')?.textContent.trim().startsWith('od-tall'));
            find().scrollIntoView({ block: 'center' });
            await wait(300);
            const icon = find().querySelector(':scope > .task-card__time .task-card__overdue-icon');
            const r = icon.getBoundingClientRect();
            const x = r.left + r.width / 2, y = r.top + r.height / 2;
            // What a pointer at the mark lands on, pressed as the user does.
            const target = document.elementFromPoint(x, y);
            const hit = !!target?.closest('.task-card__overdue-icon');
            const at = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0, pointerId: 1 };
            target.dispatchEvent(new PointerEvent('pointerdown', at));
            target.dispatchEvent(new PointerEvent('pointerup', at));
            await wait(300);
            const selected = find().classList.contains('is-selected');
            // The selected card's handles stand over its time row: a press at
            // the middle of each lands on the handle, not on the mark.
            const handles = [...find().querySelectorAll(':scope > .task-card__handle .task-card__handle-btn')];
            const handle = handles.length === 0 ? null : handles.every(b => {
                const h = b.getBoundingClientRect();
                return document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2)?.closest('.task-card__handle') === b.closest('.task-card__handle');
            });
            target.dispatchEvent(new MouseEvent('click', at));
            target.dispatchEvent(new MouseEvent('click', at));
            await wait(500);
            const hub = !!document.querySelector('.task-hub');
            document.querySelector('.task-hub .tv-overlay__close')?.click();
            await wait(300);
            // A drag's ghost, a clone of the card, takes no pointer anywhere, its mark neither.
            const ghost = find().cloneNode(true);
            ghost.classList.add('task-card--ghost');
            find().parentElement.appendChild(ghost);
            const ghostPointer = getComputedStyle(ghost.querySelector('.task-card__time .task-card__overdue-icon')).pointerEvents;
            ghost.remove();
            return JSON.stringify({ hit, selected, hub, handle, ghost: ghostPointer });
        })()`);
        expect(got).toEqual({ hit: true, selected: true, hub: true, handle: true, ghost: 'none' });
    });
});
