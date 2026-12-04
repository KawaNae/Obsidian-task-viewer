/**
 * A card's overdue mark, in the running E2E vault: the glyph of the overdue
 * level (a filled circle with a cross past the due, a filled triangle with
 * an exclamation mark past the end, the cut in the card's surface), in the
 * task's colour, before the name, right after the checkbox, on every card:
 * whatever its top right shows, however low it is, in its name band when it
 * has one. A done parent kept open by a child not done has the same mark.
 *
 * An overdue card also draws stripes in the task's colour from right of its
 * accent bar to its checkbox's right edge, in every view, crossed past the
 * due and slanted one way past the end, and fills its own checkbox's empty
 * box with its surface. A card not overdue, or done, has none.
 *
 * The tasks are on a day long past, in a note of the test's own; the views
 * are opened on that day. A card is found by the name its text starts with.
 * Whether a mark shows is read from its boxes (`getClientRects`): one the
 * stylesheet hides has none.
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
    `- [ ] od-span #${TAG} @2026-01-13>2026-01-15`,
    `- [x] od-done #${TAG} @${DAY}T21:00>22:00`,
    `- [ ] od-undated #${TAG}`,
    '',
].join('\n');

/** What one card shows of its mark. */
interface Mark {
    name: string;
    height: number;
    overdue: string | null;
    /**
     * Each mark the card has, where it is, and whether it shows: its glyph
     * (the tag of its filled shape), whether the shape is filled in the
     * mark's colour and the cut drawn in the card's surface.
     */
    marks: Array<{ at: 'time' | 'name'; fill: string | null; filled: boolean; cutInSurface: boolean; shows: boolean; color: string; afterBox: boolean; label: string | null; hovered: boolean }>;
    /** Whether the time row shows, and its start time inside its box, which cuts what does not fit. */
    timeShows: boolean;
    startShows: boolean;
    /** Whether the time row's box lies within the card. */
    timeInCard: boolean;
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
            const probe = card.createSpan();
            probe.style.color = 'var(--task-card-surface)';
            const surface = getComputedStyle(probe).color;
            probe.remove();
            const read = (icon, at) => ({
                at,
                fill: icon.querySelector('svg > .task-card__overdue-fill')?.tagName ?? null,
                filled: [...icon.querySelectorAll('.task-card__overdue-fill')].every(f => getComputedStyle(f).fill === getComputedStyle(icon).color),
                cutInSurface: [...icon.querySelectorAll('.task-card__overdue-cut')].every(c => getComputedStyle(c).stroke === surface),
                shows: icon.getClientRects().length > 0,
                color: getComputedStyle(icon).color,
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
                startShows: !!start && inRow(start.getBoundingClientRect()),
                timeInCard: !!time && (() => {
                    const b = time.getBoundingClientRect();
                    const c = card.getBoundingClientRect();
                    return b.left >= c.left - 0.5 && b.right <= c.right + 0.5;
                })(),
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

/**
 * The seven tasks of the note that are overdue: the done parent by its child,
 * and od-span by its end, which past its day is cut on both sides.
 */
const OVERDUE = ['od-allday', 'od-band', 'od-low', 'od-parent', 'od-span', 'od-tall', 'od-tinted'];

/** The names of the overdue cards in `cards`, once each, in order. */
function overdueNames(cards: Array<{ name: string; overdue: string | null }>): string[] {
    return [...new Set(cards.filter(card => card.overdue !== null).map(card => card.name))].sort();
}

/** Each overdue card of `r` shows one mark; the names of them. */
function eachOverdueShowsOne(r: Record<string, Mark[]>): string[] {
    const cards = Object.values(r).flat();
    for (const card of cards.filter(c => c.overdue !== null)) shown(card);
    return overdueNames(cards);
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
    let accent: string;

    beforeAll(() => {
        openView('od-tl', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        r = marks('od-tl');
        accent = colorOf('od-tl', 'var(--tv-accent)');
    });

    it('show a filled circle cut with a cross past the due before the name, right after the checkbox, on a card tall enough for its time, in the colour of a task with none, the theme\'s accent as its bar\'s', () => {
        const [card] = r['od-tall'];
        expect(card.height).toBeGreaterThan(32);
        expect(card.timeShows).toBe(true);
        expect(card.overdue).toBe('past-due');
        expect(card.marks).toHaveLength(1);
        const mark = shown(card);
        expect(mark).toMatchObject({ at: 'name', afterBox: true, fill: 'circle', filled: true, cutInSurface: true });
        expect(mark.color).toBe(accent);
        // Named for its tooltip, which shows where a pointer lands on it.
        expect(mark.label).toBe(tr('aria.pastDue'));
        expect(mark.hovered).toBe(true);
    });

    it('show a filled triangle cut with an exclamation mark past the end, before the name of a card too low for its time', () => {
        const [card] = r['od-low'];
        expect(card.height).toBeLessThanOrEqual(32);
        expect(card.timeShows).toBe(false);
        expect(card.overdue).toBe('past-end');
        const mark = shown(card);
        expect(mark).toMatchObject({ at: 'name', afterBox: true, fill: 'path', filled: true, cutInSurface: true });
        expect(mark.label).toBe(tr('aria.pastEnd'));
        expect(mark.hovered).toBe(true);
        expect(mark.color).toBe(accent);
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
        expect(shown(card)).toMatchObject({ at: 'name', fill: 'path' });
    });
});

describe('pinned lists', () => {
    it('show the mark before the name, whatever the top right shows', () => {
        openView('od-pl', 'timeline-view', {
            date: DAY,
            showSidebar: true,
            sidebar: [list('od-none', []), list('od-times', ['times']), list('od-status', ['status'])],
        });
        const r = marks('od-pl', true);
        // Each task is in the three lists, in their order.
        const [none, times, status] = r['od-tall'];
        expect(shown(none)).toMatchObject({ at: 'name', afterBox: true });
        expect(times.timeShows).toBe(true);
        expect(shown(times)).toMatchObject({ at: 'name', afterBox: true });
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

    it('shows the start time at the right of the line, and cuts the line at the card\'s right edge where the card is too narrow for all', () => {
        const wide = marks('od-pf', true)['od-tall'][0];
        expect(wide.startShows).toBe(true);
        expect(wide.timeInCard).toBe(true);

        // The tag and the start time together are wider than the line: the line starts at the left and is cut at the right.
        const narrow = marks('od-pf', true, 120)['od-tall'][0];
        expect(narrow.startShows).toBe(false);
        expect(narrow.timeInCard).toBe(true);
        expect(shown(narrow).at).toBe('name');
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
        expect(eachOverdueShowsOne(r)).toEqual(OVERDUE);
    });
});

/** What one card shows of its stripes, its places in px from the card's left edge. */
interface Stripes {
    name: string;
    overdue: string | null;
    shows: boolean;
    left: number;
    right: number;
    /** Where the accent bar ends: its start and width, as the bar is drawn (`__shape::before`). */
    barEnd: number;
    /** Whether the stripes' image holds the colour of the card's mark, the task's. */
    taskColour: boolean;
    /** The slant of each layer of stripes in the image, in its order. */
    slants: string[];
    /** The parent's checkbox: its right edge, whether it is checked, and whether its fill is the card's surface. */
    box: { right: number; checked: boolean; surface: boolean } | null;
    /** Whether the card's name is in its band (a timed card lower than 22px). */
    band: boolean;
}

/**
 * The stripes of the test's cards in `view`, as `marks` reads; `css` is laid
 * on each card read first (a property of the card that the stripes read).
 */
function stripes(view: string, pinned = false, css: Record<string, string> = {}): Record<string, Stripes[]> {
    return ev(`(async () => {
        ${PRELUDE}
        const el = V(${JSON.stringify(view)}).contentEl;
        const mine = (card) => !card.classList.contains('task-card--ghost') && !!card.closest('.tv-sidebar__frames, .pinned-list') === ${pinned};
        const css = ${JSON.stringify(css)};
        for (const card of el.querySelectorAll('.task-card')) if (mine(card)) for (const [k, v] of Object.entries(css)) card.style.setProperty(k, v);
        await wait(${SETTLE_MS});
        const out = {};
        for (const card of el.querySelectorAll('.task-card')) {
            if (!mine(card)) continue;
            const name = (card.querySelector('.task-card__content')?.textContent ?? '').match(/od-[a-z]+/)?.[0];
            if (!name) continue;
            const c = card.getBoundingClientRect();
            const shape = card.querySelector(':scope > .task-card__shape');
            const box = shape.querySelector(':scope > .task-card__overdue-stripes');
            const b = box.getBoundingClientRect();
            const bar = getComputedStyle(shape, '::before');
            const input = card.querySelector(':scope > .task-card__content > ul > li > input.task-list-item-checkbox');
            // The mark's colour, where the card has one, else the task's colour resolved in the card.
            const probe = card.createSpan();
            probe.style.color = 'var(--file-accent, var(--tv-accent))';
            const accent = getComputedStyle(probe).color;
            probe.style.backgroundColor = 'var(--task-card-surface)';
            const surface = getComputedStyle(probe).backgroundColor;
            probe.remove();
            (out[name] ??= []).push({
                name,
                overdue: card.dataset.overdue ?? null,
                shows: box.getClientRects().length > 0 && b.width > 0,
                left: b.left - c.left,
                right: b.right - c.left,
                barEnd: parseFloat(bar.left) + parseFloat(bar.width),
                taskColour: getComputedStyle(box).backgroundImage.includes(accent),
                slants: getComputedStyle(box).backgroundImage.split('repeating-linear-gradient(').slice(1).map(layer => layer.split(',')[0].trim()),
                box: input ? {
                    right: input.getBoundingClientRect().right - c.left,
                    checked: input.checked,
                    surface: getComputedStyle(input).backgroundColor === surface,
                } : null,
                band: getComputedStyle(card.querySelector(':scope > .task-card__content')).position === 'absolute',
            });
        }
        return JSON.stringify(out);
    })()`);
}

/** Every overdue card of `r` draws its stripes from right of its bar to its checkbox's right edge; the names of them. */
function eachOverdueHasStripes(r: Record<string, Stripes[]>): string[] {
    const all = Object.values(r).flat();
    const overdue = all.filter(card => card.overdue !== null);
    for (const card of overdue) {
        const at = JSON.stringify(card);
        expect(card.shows, at).toBe(true);
        expect(card.taskColour, at).toBe(true);
        expect(card.slants, at).toEqual(card.overdue === 'past-due' ? ['-45deg', '45deg'] : ['-45deg']);
        expect(card.left, at).toBeCloseTo(card.barEnd + 1, 0);
        // A band lies over the stripes past its left edge, its checkbox in it.
        if (!card.band) {
            expect(card.right, at).toBeCloseTo(card.box!.right, 0);
            if (!card.box!.checked) expect(card.box!.surface, at).toBe(true);
        }
    }
    for (const card of all.filter(c => c.overdue === null)) expect(card.shows, JSON.stringify(card)).toBe(false);
    return overdueNames(all);
}

describe('the stripes', () => {
    let r: Record<string, Stripes[]>;

    beforeAll(() => {
        openView('od-st', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        r = stripes('od-st');
    });

    it("run from right of the bar to the checkbox's right edge on each overdue card of Timeline, timed and all-day, low and in a band", () => {
        expect(eachOverdueHasStripes(r)).toEqual(OVERDUE);
        // Crossed past the due, one way past the end.
        expect(r['od-tall'][0]).toMatchObject({ overdue: 'past-due', slants: ['-45deg', '45deg'] });
        expect(r['od-low'][0]).toMatchObject({ overdue: 'past-end', slants: ['-45deg'] });
        expect(r['od-band'][0].band).toBe(true);
        expect(r['od-low'][0].band).toBe(false);
    });

    it('follow the checkbox where it moves: a card cut on both sides starts its content past the teeth', () => {
        const [span] = r['od-span'];
        const [allday] = r['od-allday'];
        expect(span.box!.right).toBeGreaterThan(allday.box!.right + 4);
        expect(span.right).toBeCloseTo(span.box!.right, 0);
    });

    it("follow the checkbox's size", () => {
        const big = stripes('od-st', false, { '--checkbox-size': '26px' });
        const [before] = r['od-tall'];
        const [after] = big['od-tall'];
        expect(after.box!.right).not.toBeCloseTo(before.box!.right, 0);
        expect(after.right).toBeCloseTo(after.box!.right, 0);
    });

    it("are in the task's colour, and none on a done card", () => {
        expect(r['od-tinted'][0].taskColour).toBe(true);
        expect(r['od-done'][0]).toMatchObject({ overdue: null, shows: false });
    });

    it("leave the checkbox of a done parent kept open by its child its own fill", () => {
        const [parent] = r['od-parent'];
        expect(parent.box).toMatchObject({ checked: true, surface: false });
    });

    it.each([
        ['Calendar', 'calendar-view', { date: DAY, showSidebar: false }, false],
        ['Schedule', 'schedule-view', { date: DAY }, false],
        ['Kanban', 'kanban-view', {
            filterState: TAGGED,
            showSidebar: false,
            board: { field: { kind: 'status' }, columns: [{ value: ' ' }, { value: 'x' }], other: {}, showValueName: true },
        }, false],
        ['pinned lists', 'timeline-view', { date: DAY, showSidebar: true, sidebar: [list('od-st-list', ['times'])] }, true],
    ])('are drawn in %s too, and on no card not overdue', (_, type, state, pinned) => {
        openView('od-st-every', type, state);
        const got = stripes('od-st-every', pinned as boolean);
        expect(eachOverdueHasStripes(got)).toEqual(OVERDUE);
    });

    it("are gone when the task is done, the card drawn again", async () => {
        openView('od-st-done', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        expect(stripes('od-st-done')['od-tall'][0].shows).toBe(true);
        await writeIndexedTestFile(FILE, NOTE.replace('- [ ] od-tall', '- [x] od-tall'));
        const [card] = stripes('od-st-done')['od-tall'];
        expect(card).toMatchObject({ overdue: null, shows: false });
        await writeIndexedTestFile(FILE, NOTE);
    });
});

describe('a press on the mark', () => {
    it('is a press on its card: one selects it and two open its hub, and the handles stay over the time row', () => {
        openView('od-press', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        const got = ev<{ hit: boolean; selected: boolean; hub: boolean; handle: boolean | null; ghost: string }>(`(async () => {
            ${PRELUDE}
            await wait(${SETTLE_MS});
            const el = V('od-press').contentEl;
            const find = () => [...el.querySelectorAll('.timeline-scroll-area__day-column > .task-card')]
                .find(c => c.querySelector('.task-card__content')?.textContent.trim().startsWith('od-tall'));
            find().scrollIntoView({ block: 'center' });
            await wait(300);
            const icon = find().querySelector(':scope > .task-card__content .task-card__overdue-icon');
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
            // the middle of each lands on the handle.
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
            const ghostPointer = getComputedStyle(ghost.querySelector('.task-card__overdue-icon')).pointerEvents;
            ghost.remove();
            return JSON.stringify({ hit, selected, hub, handle, ghost: ghostPointer });
        })()`);
        expect(got).toEqual({ hit: true, selected: true, hub: true, handle: true, ghost: 'none' });
    });
});
