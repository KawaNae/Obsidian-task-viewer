/**
 * KanbanSchema — declarative persistence schema for Kanban view.
 *
 * Kanban has no astronomy overlay (no time axis) so astronomyDisplay is not
 * a field. Its board (`board`) is absent until a column is changed: the
 * view then draws the one the settings make (`resolveBoard`). It holds no
 * saved list.
 */

import { F } from '../../services/viewConfig/FieldCodecs';
import { ViewConfigCodec } from '../../services/viewConfig/ViewConfigCodec';
import type { ViewSchema } from '../../services/viewConfig/ViewConfigSchema';
import type { FilterState } from '../../services/filter/FilterTypes';
import type { BoardConfig } from '../../types';

export interface KanbanConfig {
    customName?: string;
    filterState?: FilterState;
    maskMode?: boolean;
    board?: BoardConfig;
}

export type KanbanTransient = Record<never, never>;

/** The view's state: its config as one value (`ViewStore`). */
export type KanbanState = Partial<KanbanConfig>;

export const KanbanSchema: ViewSchema<KanbanConfig, KanbanTransient> = {
    viewType: 'kanban-view',
    shortName: 'kanban',
    defaults: {
        maskMode: false,
    },
    config: {
        customName:  F.optionalString('customName'),
        filterState: F.filter('filterState', { legacyKeys: ['filter'] }),
        maskMode:    F.boolean('maskMode'),
        board:       F.board('board'),
    },
    transient: {},
};

/** The codec of this schema; the views, toolbars and the view table share this instance. */
export const KanbanCodec = new ViewConfigCodec(KanbanSchema);
