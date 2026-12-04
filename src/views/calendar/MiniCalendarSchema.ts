/**
 * MiniCalendarSchema — declarative persistence schema for MiniCalendar view.
 *
 * MiniCalendar has no time axis, so it shows only moonPhase (no sunTimes)
 * in its astronomy menu — but the persisted astronomyDisplay shape is still
 * the same Partial<AstronomyDisplay>.
 */

import { F, T } from '../../services/viewConfig/FieldCodecs';
import { ViewConfigCodec } from '../../services/viewConfig/ViewConfigCodec';
import type { ViewSchema } from '../../services/viewConfig/ViewConfigSchema';
import type { FilterState } from '../../services/filter/FilterTypes';
import type { AstronomyDisplay } from '../../types';

export interface MiniCalendarConfig {
    customName?: string;
    filterState?: FilterState;
    astronomyDisplay?: Partial<AstronomyDisplay>;
    /** Per-view override of the week-number column. undefined = follow global. */
    calendarShowWeekNumbers?: boolean;
}

export interface MiniCalendarTransient {
    /**
     * The day looked at, as given (`ViewedDay`). Absent, the view follows
     * today. The grid drawn is this day's month grid (`CalendarGrid`).
     */
    date?: string;
    /** How many weeks the grid was moved from `date`'s month grid; absent is 0. */
    weekOffset?: number;
}

/** The view's state: its config and transient fields as one value (`ViewStore`). */
export type MiniCalendarState = Partial<MiniCalendarConfig> & Partial<MiniCalendarTransient>;

export const MiniCalendarSchema: ViewSchema<MiniCalendarConfig, MiniCalendarTransient> = {
    viewType: 'mini-calendar-view',
    shortName: 'mini-calendar',
    defaults: {},
    config: {
        customName:       F.optionalString('customName'),
        filterState:      F.filter('filterState', { legacyKeys: ['filter'] }),
        astronomyDisplay: F.astronomyDisplay('astronomyDisplay'),
        // No default: a view that sets none follows the global setting.
        calendarShowWeekNumbers: F.boolean('calendarShowWeekNumbers'),
    },
    anchorKey: 'date',
    anchorOffsetKeys: ['weekOffset'],
    transient: {
        date:       T.dateString('date'),
        weekOffset: T.int('weekOffset'),
    },
};

/** The codec of this schema; the views, toolbars and the view table share this instance. */
export const MiniCalendarCodec = new ViewConfigCodec(MiniCalendarSchema);
