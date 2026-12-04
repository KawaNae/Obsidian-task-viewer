import { describe, expect, it } from 'vitest';
import { appendDisplaySection, pastDaysChoices, type DisplayItem, type DisplayState } from '../../../src/views/sharedUI/DisplayMenuSection';
import { TIMELINE_DISPLAY } from '../../../src/views/timelineview/TimelineToolbar';
import { SCHEDULE_DISPLAY } from '../../../src/views/scheduleview/ScheduleToolbar';
import { CALENDAR_DISPLAY } from '../../../src/views/calendar/CalendarToolbar';
import { MINI_CALENDAR_DISPLAY } from '../../../src/views/calendar/MiniCalendarToolbar';
import { ViewStore } from '../../../src/views/base/ViewStore';
import { DEFAULT_SETTINGS, type TaskViewerSettings } from '../../../src/types';
import { RecordedMenu, SEPARATOR } from '../helpers/recordedMenu';

/**
 * The "Display" part of a view's settings menu: the items that show the
 * plugin's settings or the view's own value of them, and "Reset display to
 * plugin settings", which clears exactly the values those items write.
 */

const RESTORE = 'Reset display to plugin settings';

function settingsWith(patch: Partial<TaskViewerSettings> = {}): TaskViewerSettings {
    return { ...structuredClone(DEFAULT_SETTINGS), ...patch };
}

/** The part drawn for `groups` over a view holding `state`. */
function draw(
    groups: readonly (readonly DisplayItem[])[],
    state: DisplayState & Record<string, unknown> = {},
    settings = settingsWith(),
) {
    const store = new ViewStore<DisplayState & Record<string, unknown>>({ ...state });
    const menu = new RecordedMenu();
    appendDisplaySection(menu.asMenu(), { store, settings }, groups);
    return { menu, store };
}

describe('the part of each view', () => {
    it('Timeline: the sun and moon, the parts drawn, the days drawn, then the reset', () => {
        expect(draw(TIMELINE_DISPLAY).menu.layout()).toEqual([
            'Display',
            'Show sunrise / sunset lines', 'Show moon phase', SEPARATOR,
            'All-day section', 'Timeline', 'Week row', 'Overlapping cards', SEPARATOR,
            'Past Days to Show', 'Start from oldest overdue task', SEPARATOR,
            RESTORE,
        ]);
    });

    it('Schedule: the sun and moon, the week row, then the reset', () => {
        expect(draw(SCHEDULE_DISPLAY).menu.layout()).toEqual([
            'Display', 'Show sunrise / sunset lines', 'Show moon phase', SEPARATOR, 'Week row', SEPARATOR, RESTORE,
        ]);
    });

    it.each([
        ['Calendar', CALENDAR_DISPLAY],
        ['Mini Calendar', MINI_CALENDAR_DISPLAY],
    ])('%s: the moon, the week column, then the reset', (_, groups) => {
        expect(draw(groups).menu.layout()).toEqual([
            'Display', 'Show moon phase', SEPARATOR, 'Week column', SEPARATOR, RESTORE,
        ]);
    });

    it('heads the part with a label that cannot be pressed, and resets with the rotate icon', () => {
        const { menu } = draw(SCHEDULE_DISPLAY);
        expect(menu.items[0].label).toBe(true);
        expect(menu.items[0].click).toBeUndefined();
        expect(menu.item(RESTORE).icon).toBe('rotate-ccw');
    });
});

describe('a toggle', () => {
    it("checks the setting's value while the view holds none, and the view's own over it", () => {
        expect(draw(SCHEDULE_DISPLAY, {}, settingsWith({ showWeekRow: true })).menu.item('Week row').checked).toBe(true);
        expect(draw(SCHEDULE_DISPLAY, { showWeekRow: false }, settingsWith({ showWeekRow: true })).menu.item('Week row').checked).toBe(false);
    });

    it('writes the opposite of what it shows as the view\'s own', () => {
        const { menu, store } = draw(CALENDAR_DISPLAY, {}, settingsWith({ calendarShowWeekNumbers: false }));
        menu.click('Week column');
        expect(store.get().calendarShowWeekNumbers).toBe(true);
    });

    it('writes a sun or moon overlay into the view\'s own sun and moon display, keeping the other', () => {
        const { menu, store } = draw(SCHEDULE_DISPLAY, { astronomyDisplay: { sunTimes: true } });
        menu.click('Show moon phase');
        expect(store.get().astronomyDisplay).toEqual({ sunTimes: true, moonPhase: true });
    });
});

describe('a submenu of values', () => {
    const submenu = (menu: RecordedMenu, title: string) => menu.item(title).submenu!;

    it('offers the ways of laying out overlapping cards, the one shown checked, and no item to follow the setting', () => {
        const sub = submenu(draw(TIMELINE_DISPLAY, {}, settingsWith({ overlapMode: 'cascade' })).menu, 'Overlapping cards');
        expect(sub.titles()).toEqual(['Shift right', 'Switch automatically', 'Side by side']);
        expect(sub.checkedTitles()).toEqual(['Shift right']);
    });

    it('writes the value picked as the view\'s own', () => {
        const { menu, store } = draw(TIMELINE_DISPLAY);
        submenu(menu, 'Past Days to Show').click('2 days');
        expect(store.get().pastDaysToShow).toBe(2);
    });

    it('offers 0, 1, 2, 3 and 7 past days, the one shown checked', () => {
        const sub = submenu(draw(TIMELINE_DISPLAY, {}, settingsWith({ pastDaysToShow: 1 })).menu, 'Past Days to Show');
        expect(sub.titles()).toEqual(['0 days', '1 day', '2 days', '3 days', '7 days']);
        expect(sub.checkedTitles()).toEqual(['1 day']);
    });

    it("adds the setting's value and the view's own, in order, where they are not among them", () => {
        expect(pastDaysChoices(10, 5)).toEqual([0, 1, 2, 3, 5, 7, 10]);
        expect(pastDaysChoices(3, 3)).toEqual([0, 1, 2, 3, 7]);
        const sub = submenu(draw(TIMELINE_DISPLAY, { pastDaysToShow: 10 }, settingsWith({ pastDaysToShow: 5 })).menu, 'Past Days to Show');
        expect(sub.checkedTitles()).toEqual(['10 days']);
    });
});

describe('Reset display to plugin settings', () => {
    it('cannot be pressed while the view holds no value of its own', () => {
        expect(draw(TIMELINE_DISPLAY).menu.item(RESTORE).disabled).toBe(true);
        // An empty sun and moon display holds nothing.
        expect(draw(TIMELINE_DISPLAY, { astronomyDisplay: {} }).menu.item(RESTORE).disabled).toBe(true);
    });

    it('clears every value the part writes, and leaves the days shown, the zoom and the filter', () => {
        const held = {
            astronomyDisplay: { moonPhase: true }, showAllDay: false, showTimeline: false, showWeekRow: false,
            overlapMode: 'cascade' as const, pastDaysToShow: 2, startFromOldestOverdue: false,
            daysToShow: 7, zoomLevel: 2, maskMode: true,
        };
        const { menu, store } = draw(TIMELINE_DISPLAY, held);
        expect(menu.item(RESTORE).disabled).toBe(false);
        menu.click(RESTORE);
        expect(store.get()).toEqual({
            astronomyDisplay: undefined, showAllDay: undefined, showTimeline: undefined, showWeekRow: undefined,
            overlapMode: undefined, pastDaysToShow: undefined, startFromOldestOverdue: undefined,
            daysToShow: 7, zoomLevel: 2, maskMode: true,
        });
    });

    it.each([
        ['Schedule', SCHEDULE_DISPLAY, { showWeekRow: false }, ['astronomyDisplay', 'showWeekRow']],
        ['Calendar', CALENDAR_DISPLAY, { calendarShowWeekNumbers: true }, ['astronomyDisplay', 'calendarShowWeekNumbers']],
        ['Mini Calendar', MINI_CALENDAR_DISPLAY, { calendarShowWeekNumbers: true }, ['astronomyDisplay', 'calendarShowWeekNumbers']],
    ])("clears %s's own values", (_, groups, state, keys) => {
        const { menu, store } = draw(groups, state);
        menu.click(RESTORE);
        expect(Object.keys(store.get()).sort()).toEqual([...keys].sort());
        for (const key of keys) expect(store.get()).toHaveProperty(key, undefined);
    });
});
