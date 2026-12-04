/**
 * A card's overdue mark, in the running E2E vault: a lucide icon of the
 * overdue level (`calendar-x` past the due, `clock-alert` past the end), in
 * the level's colour, before the start time when the top right shows one,
 * else before the name, right after the checkbox. A timed card too low for
 * its time row (32px or lower) shows the mark before its name instead, in
 * its name band when it has one. A done parent kept open by a child not
 * done has the same mark.
 *
 * The tasks are on a day long past, in a note of the test's own; the views
 * are opened on that day. A card is found by the name its text starts with.
 * Whether a mark shows is read from its boxes (`getClientRects`): a mark in
 * a hidden time row, or one the stylesheet hides, has none.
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
    '',
].join('\n');

/** What one card shows of its mark. */
interface Mark {
    name: string;
    height: number;
    overdue: string | null;
    /** The icon of each mark the card has, where it is, and whether it shows. */
    marks: Array<{ at: 'time' | 'name'; icon: string | null; shows: boolean; color: string; opacity: string; afterBox: boolean; label: string | null; hovered: boolean }>;
    /** Whether the time row shows. */
    timeShows: boolean;
    /** The opacity of the time row's box and of its start time. */
    timeOpacity: [string, string] | null;
}

/** The marks of the test's cards in `view`; `pinned` reads the pinned lists' cards, else the view's own. */
function marks(view: string, pinned = false): Record<string, Mark[]> {
    return ev(`(async () => {
        ${PRELUDE}
        await wait(${SETTLE_MS});
        const el = V(${JSON.stringify(view)}).contentEl;
        const out = {};
        for (const card of el.querySelectorAll('.task-card')) {
            if (!!card.closest('.tv-sidebar__frames, .pinned-list') !== ${pinned}) continue;
            const text = card.querySelector('.task-card__content')?.textContent ?? '';
            const name = text.match(/od-[a-z]+/)?.[0];
            if (!name) continue;
            const time = card.querySelector(':scope > .task-card__time');
            const start = time?.querySelector('.task-card__time-start');
            const read = (icon, at) => ({
                at,
                icon: icon.querySelector('svg')?.getAttribute('class') ?? null,
                shows: icon.getClientRects().length > 0,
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

/** A list of the test's tasks, showing `fields` at its top right. */
function list(id: string, fields: string[]) {
    return {
        id,
        name: id,
        filterState: { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: [TAG] }] },
        applyViewFilter: false,
        ...(fields.length > 0 && { topRight: { fields, separator: '' } }),
    };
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
    let red: string;
    let orange: string;

    beforeAll(() => {
        openView('od-tl', 'timeline-view', { date: DAY, daysToShow: 1, zoomLevel: 1, showSidebar: false });
        r = marks('od-tl');
        red = colorOf('od-tl', 'var(--color-red)');
        orange = colorOf('od-tl', 'var(--color-orange)');
    });

    it('show the mark before the start time on a card tall enough for its time, in full and in the colour of its level', () => {
        const [card] = r['od-tall'];
        expect(card.height).toBeGreaterThan(32);
        expect(card.overdue).toBe('past-due');
        const mark = shown(card);
        expect(mark.at).toBe('time');
        expect(mark.icon).toContain('lucide-calendar-x');
        expect(mark.color).toBe(red);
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
        expect(mark.color).toBe(orange);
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
