/**
 * KanbanSchema — declarative persistence schema for Kanban view.
 *
 * Kanban has no astronomy overlay (no time axis) so astronomyDisplay is not
 * a field. Its board (`board`) is absent until a column is changed: the
 * view then draws the one the settings make (`resolveBoard`). Its saved
 * lists are the list frames of its sidebar, as Timeline's and Calendar's
 * are: the board is no list.
 */

import { F, T } from '../../services/viewConfig/FieldCodecs';
import { ViewConfigCodec } from '../../services/viewConfig/ViewConfigCodec';
import type { ViewSchema } from '../../services/viewConfig/ViewConfigSchema';
import type { FilterState } from '../../services/filter/FilterTypes';
import { listFramesOf, type BoardConfig, type SidebarFrame } from '../../types';

export interface KanbanConfig {
    customName?: string;
    filterState?: FilterState;
    maskMode?: boolean;
    board?: BoardConfig;
    showSidebar?: boolean;
    /** The frames of the sidebar, in the order they are stacked. */
    sidebar?: SidebarFrame[];
}

export interface KanbanTransient {
    /** Which frames of the sidebar are collapsed, by frame id. */
    sidebarCollapsed?: Record<string, boolean>;
}

/** The view's state: its config and transient fields as one value (`ViewStore`). */
export type KanbanState = Partial<KanbanConfig> & Partial<KanbanTransient>;

export const KanbanSchema: ViewSchema<KanbanConfig, KanbanTransient> = {
    viewType: 'kanban-view',
    shortName: 'kanban',
    defaults: {
        showSidebar: true,
        maskMode: false,
    },
    config: {
        customName:  F.optionalString('customName'),
        filterState: F.filter('filterState', { legacyKeys: ['filter'] }),
        maskMode:    F.boolean('maskMode'),
        board:       F.board('board'),
        showSidebar: F.boolean('showSidebar'),
        sidebar:     F.sidebarFrames('sidebar'),
    },
    listsOf: (config) => listFramesOf(config.sidebar ?? []),
    transient: {
        sidebarCollapsed: T.collapsedKeys('sidebarCollapsed'),
    },
};

/** The codec of this schema; the views, toolbars and the view table share this instance. */
export const KanbanCodec = new ViewConfigCodec(KanbanSchema);
