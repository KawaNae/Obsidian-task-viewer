/**
 * ScheduleSchema — declarative persistence schema for Schedule view.
 */

import { F, T } from '../../services/viewConfig/FieldCodecs';
import { ViewConfigCodec } from '../../services/viewConfig/ViewConfigCodec';
import type { ViewSchema } from '../../services/viewConfig/ViewConfigSchema';
import type { FilterState } from '../../services/filter/FilterTypes';
import type { AstronomyDisplay } from '../../types';

export interface ScheduleConfig {
    customName?: string;
    filterState?: FilterState;
    maskMode?: boolean;
    astronomyDisplay?: Partial<AstronomyDisplay>;
    /** Per-view override of the week-number row above the date header. undefined = follow global. */
    showWeekRow?: boolean;
}

export interface ScheduleTransient {
    /** The day the view draws. Absent, the view follows today. */
    date?: string;
}

/** The view's state: its config and transient fields as one value (`ViewStore`). */
export type ScheduleState = Partial<ScheduleConfig> & Partial<ScheduleTransient>;

export const ScheduleSchema: ViewSchema<ScheduleConfig, ScheduleTransient> = {
    viewType: 'schedule-view',
    shortName: 'schedule',
    defaults: {
        maskMode: false,
    },
    config: {
        customName:       F.optionalString('customName'),
        filterState:      F.filter('filterState', { legacyKeys: ['filter'] }),
        maskMode:         F.boolean('maskMode'),
        astronomyDisplay: F.astronomyDisplay('astronomyDisplay'),
        // No default: a view that sets none follows the global setting.
        showWeekRow:      F.boolean('showWeekRow'),
    },
    anchorKey: 'date',
    transient: {
        date:                    T.dateString('date'),
    },
};

/** The codec of this schema; the views, toolbars and the view table share this instance. */
export const ScheduleCodec = new ViewConfigCodec(ScheduleSchema);
