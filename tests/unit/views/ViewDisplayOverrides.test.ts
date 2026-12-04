import { describe, expect, it } from 'vitest';
import { TimelineCodec } from '../../../src/views/timelineview/TimelineSchema';
import { ScheduleCodec } from '../../../src/views/scheduleview/ScheduleSchema';
import { CalendarCodec } from '../../../src/views/calendar/CalendarSchema';
import { MiniCalendarCodec } from '../../../src/views/calendar/MiniCalendarSchema';
import { ViewUriBuilder } from '../../../src/views/sharedLogic/ViewUriBuilder';
import { effectiveSetting, resetPatch, templatePatch } from '../../../src/views/base/ViewSettings';
import type { ViewConfigCodec } from '../../../src/services/viewConfig/ViewConfigCodec';

/**
 * The settings of the plugin a view holds a value of its own of, under the
 * setting's key: each goes through a template, the workspace's state and a
 * URI as the view's other fields do, and a view that holds none follows the
 * setting.
 */

type AnyCodec = ViewConfigCodec<Record<string, unknown>, Record<string, unknown>>;

/** A view's own values of the settings it can hold, as one config. */
const CASES: { view: string; viewType: string; codec: AnyCodec; config: Record<string, unknown> }[] = [
    {
        view: 'Timeline', viewType: 'timeline-view', codec: TimelineCodec as unknown as AnyCodec,
        config: { showWeekRow: false, pastDaysToShow: 4, startFromOldestOverdue: false },
    },
    { view: 'Schedule', viewType: 'schedule-view', codec: ScheduleCodec as unknown as AnyCodec, config: { showWeekRow: false } },
    { view: 'Calendar', viewType: 'calendar-view', codec: CalendarCodec as unknown as AnyCodec, config: { calendarShowWeekNumbers: true } },
    {
        view: 'Mini Calendar', viewType: 'mini-calendar-view', codec: MiniCalendarCodec as unknown as AnyCodec,
        config: { calendarShowWeekNumbers: true },
    },
];

describe.each(CASES)("$view's own display settings", ({ viewType, codec, config }) => {
    it('round-trip through a template\'s dict and the workspace\'s state', () => {
        const dict = codec.serializeConfig(config);
        expect(dict).toEqual(config);
        expect(codec.parseConfig(dict)).toEqual(config);
    });

    it('are written into a copied URI and read back', () => {
        const uri = ViewUriBuilder.build(viewType, { configParams: codec.toUriParams(config) });
        const query = Object.fromEntries(new URL(uri.replace('obsidian://', 'http://x/')).searchParams);
        expect(codec.fromUriParams(query)).toEqual(config);
    });

    it('have no default: a view that holds none follows the settings', () => {
        const fresh = codec.withDefaults({});
        for (const key of Object.keys(config)) expect(fresh).toHaveProperty(key, undefined);
    });

    it('are cleared by Reset view and by a template that has none', () => {
        const reset = resetPatch(codec);
        const applied = templatePatch(codec, { filePath: '', name: 'T', viewType: '', config: {} });
        for (const key of Object.keys(config)) {
            expect(reset).toHaveProperty(key, undefined);
            expect(applied).toHaveProperty(key, undefined);
        }
    });
});

describe("Timeline's own past days to show", () => {
    it('takes a whole number from 0, with no upper bound but the setting\'s', () => {
        expect(TimelineCodec.parseConfig({ pastDaysToShow: 0 }).pastDaysToShow).toBe(0);
        expect(TimelineCodec.fromUriParams({ pastDaysToShow: '40' }).pastDaysToShow).toBe(40);
    });

    it('drops a negative or a fractional number', () => {
        expect(TimelineCodec.parseConfig({ pastDaysToShow: -1 }).pastDaysToShow).toBeUndefined();
        expect(TimelineCodec.parseConfig({ pastDaysToShow: 1.5 }).pastDaysToShow).toBeUndefined();
        expect(TimelineCodec.fromUriParams({ pastDaysToShow: '-2' }).pastDaysToShow).toBeUndefined();
    });
});

describe('effectiveSetting', () => {
    it("takes the view's own value over the setting, and the setting's where the view has none", () => {
        expect(effectiveSetting({ overlapMode: 'cascade' }, { overlapMode: 'sideBySide' }, 'overlapMode')).toBe('cascade');
        expect(effectiveSetting({}, { overlapMode: 'sideBySide' }, 'overlapMode')).toBe('sideBySide');
        expect(effectiveSetting({ overlapMode: undefined }, { overlapMode: 'auto' }, 'overlapMode')).toBe('auto');
    });

    it('keeps a false or a 0 of the view\'s own', () => {
        expect(effectiveSetting({ showWeekRow: false }, { showWeekRow: true }, 'showWeekRow')).toBe(false);
        expect(effectiveSetting({ pastDaysToShow: 0 }, { pastDaysToShow: 3 }, 'pastDaysToShow')).toBe(0);
    });
});
