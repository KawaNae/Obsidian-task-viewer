/**
 * The "Display" part of a view's settings menu, in the running E2E vault: a
 * view holds a value of its own of a display setting of the plugin (the
 * week-number row, the week-number column, the past days to show, the pull
 * to the oldest overdue task), shows it, saves it, and "Reset display to
 * plugin settings" puts the view back on the settings.
 *
 * The settings are set for the tests, so the vault's own decide nothing, and
 * put back after them. Menu items are picked by the text the vault's locale
 * shows. The overdue test filters its Timeline to a note of its own.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault open, with the current build
 *     loaded (the preflight builds it into the vault)
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/views/view-display.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTeardown } from '../helpers/teardown';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import {
    PRELUDE, act, addDays, closeViews, ev, openUri, openView, overrideSettings, restartView, tr, visualDay,
    type ViewReading,
} from '../helpers/view-helper';
import { waitForFileDeindexed } from '../helpers/waits';

const GEAR = 'button:has(> svg.lucide-settings)';
const MORE = 'button:has(> svg.lucide-more-vertical)';
const FILE = 'test-int-view-display-overdue.md';

let today: string;

const teardown = createTeardown();

beforeAll(async () => {
    const held = overrideSettings<string>({
        showWeekRow: true, calendarShowWeekNumbers: false, pastDaysToShow: 0, startFromOldestOverdue: false,
    }, ['startHour']);
    teardown.add('put the settings back', () => held.restore());
    teardown.add('close the views', closeViews);
    today = visualDay(held.original.startHour as number);
});

afterAll(() => teardown.run());

/**
 * Open the menu of `name`'s `button` and choose the item titled `title`
 * (in the submenu of the item titled `within`, when given), then read the
 * view once drawn.
 */
function choose(name: string, button: string, title: string, within?: string): ViewReading {
    const titled = (text: string) => `i => i.titleEl?.textContent.trim() === ${JSON.stringify(text)}`;
    return act(name, `
        click(${JSON.stringify(name)}, ${JSON.stringify(button)});
        await wait(100);
        menuItem(${titled(title)}${within ? `, { within: ${titled(within)} }` : ''});
    `);
}

/** The titles of `name`'s menu under `button`, separators as ---, the menu closed again. */
function menuOf(name: string, button: string): string[] {
    return ev<string[]>(`(async () => {
        ${PRELUDE}
        click(${JSON.stringify(name)}, ${JSON.stringify(button)});
        await wait(100);
        const titles = menuItems().map(i => i.titleEl?.textContent ?? '---');
        closeMenus();
        return JSON.stringify(titles);
    })()`);
}

/** What of the week numbers `name` draws. */
function weekNumbers(name: string): { row: boolean; column: number; flagged: boolean } {
    return ev(`(() => {
        ${PRELUDE}
        const el = V(${JSON.stringify(name)}).contentEl;
        return JSON.stringify({
            row: !!el.querySelector('.periodic-header'),
            column: el.querySelectorAll('.cal-week-number').length,
            flagged: !!el.querySelector('.has-week-numbers'),
        });
    })()`);
}

describe('Timeline', () => {
    it('lists its display items under the Display heading, the reset last', () => {
        openView('dp-tl', 'timeline-view');
        const titles = menuOf('dp-tl', GEAR);
        const head = titles.indexOf(tr('viewOptions.display'));
        expect(head).toBeGreaterThanOrEqual(0);
        expect(titles.slice(head, head + 15)).toEqual([
            tr('viewOptions.display'),
            tr('viewOptions.toggleSunTimes'), tr('viewOptions.toggleMoonPhase'), '---',
            tr('viewOptions.toggleAllDay'), tr('viewOptions.toggleTimeline'), tr('viewOptions.weekRow'), tr('viewOptions.overlapMode'), '---',
            tr('settings.views.pastDaysToShow'), tr('settings.views.startFromOldestOverdue'), '---',
            tr('viewOptions.restoreDisplay'), '---', tr('toolbar.saveView'),
        ]);
    });

    it('hides its week row as its own, and keeps it through a restart', () => {
        expect(weekNumbers('dp-tl').row).toBe(true);
        const r = choose('dp-tl', GEAR, tr('viewOptions.weekRow'));
        expect(r.state.showWeekRow).toBe(false);
        expect(weekNumbers('dp-tl').row).toBe(false);
        restartView('dp-tl', 'dp-tl-again');
        expect(weekNumbers('dp-tl-again').row).toBe(false);
    });

    it('draws the past days picked before the day it looks at', () => {
        const r = choose('dp-tl', GEAR, tr('viewOptions.pastDaysCount', { n: 2 }), tr('settings.views.pastDaysToShow'));
        expect(r.state.pastDaysToShow).toBe(2);
        expect(r.dates?.[0]).toBe(addDays(today, -2));
    });

    it('goes back to the settings on Reset display, keeping the days shown', () => {
        const before = choose('dp-tl', GEAR, tr('viewOptions.restoreDisplay'));
        expect(before.state).not.toHaveProperty('showWeekRow');
        expect(before.state).not.toHaveProperty('pastDaysToShow');
        expect(before.state.daysToShow).toBeDefined();
        expect(before.dates?.[0]).toBe(today);
        expect(weekNumbers('dp-tl').row).toBe(true);
    });

    it('opens from a URI without its week row', () => {
        openUri('dp-tl-uri', { view: 'timeline', showWeekRow: 'false' });
        expect(weekNumbers('dp-tl-uri').row).toBe(false);
    });
});

describe("Timeline's own pull to the oldest overdue task", () => {
    let overdue: string;
    const filterState = { logic: 'and', filters: [{ property: 'file', operator: 'includes', value: [FILE] }] };

    beforeAll(async () => {
        overdue = addDays(today, -5);
        await writeIndexedTestFile(FILE, `- [ ] 超過のタスク @${overdue}>>${overdue}\n`);
    });

    afterAll(async () => {
        deleteTestFile(FILE);
        await waitForFileDeindexed(FILE);
    });

    it('pulls the window to the overdue day as it is turned on, and lets it go as it is turned off', () => {
        openView('dp-od', 'timeline-view', { filterState });
        expect(act('dp-od', '').dates?.[0]).toBe(today);

        let r = choose('dp-od', GEAR, tr('settings.views.startFromOldestOverdue'));
        expect(r.state.startFromOldestOverdue).toBe(true);
        expect(r.dates?.[0]).toBe(overdue);

        r = choose('dp-od', GEAR, tr('settings.views.startFromOldestOverdue'));
        expect(r.state.startFromOldestOverdue).toBe(false);
        expect(r.dates?.[0]).toBe(today);
    });
});

describe('Schedule', () => {
    it('hides its week row as its own, and shows it again on Reset display', () => {
        openView('dp-sc', 'schedule-view');
        expect(weekNumbers('dp-sc').row).toBe(true);
        let r = choose('dp-sc', GEAR, tr('viewOptions.weekRow'));
        expect(r.state.showWeekRow).toBe(false);
        expect(weekNumbers('dp-sc').row).toBe(false);
        r = choose('dp-sc', GEAR, tr('viewOptions.restoreDisplay'));
        expect(r.state).not.toHaveProperty('showWeekRow');
        expect(weekNumbers('dp-sc').row).toBe(true);
    });
});

describe.each([
    ['Calendar', 'calendar-view', GEAR],
    ['Mini Calendar', 'mini-calendar-view', MORE],
])('%s', (_, type, button) => {
    const name = `dp-${type}`;

    it('shows its week column as its own, keeps it through a restart, and hides it on Reset display', () => {
        openView(name, type);
        expect(weekNumbers(name)).toMatchObject({ column: 0, flagged: false });

        let r = choose(name, button, tr('viewOptions.weekColumn'));
        expect(r.state.calendarShowWeekNumbers).toBe(true);
        expect(weekNumbers(name)).toMatchObject({ column: 6, flagged: true });
        restartView(name, `${name}-again`);
        expect(weekNumbers(`${name}-again`)).toMatchObject({ column: 6, flagged: true });

        r = choose(name, button, tr('viewOptions.restoreDisplay'));
        expect(r.state).not.toHaveProperty('calendarShowWeekNumbers');
        expect(weekNumbers(name)).toMatchObject({ column: 0, flagged: false });
    });
});
