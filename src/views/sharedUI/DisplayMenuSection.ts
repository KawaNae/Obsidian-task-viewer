import type { Menu, MenuItem } from 'obsidian';
import { t } from '../../i18n';
import type { AstronomyDisplay, TaskViewerSettings } from '../../types';
import { getEffectiveAstronomyDisplay } from '../../services/astronomy/AstronomyService';
import { effectiveSetting, type ViewOverrideKey } from '../base/ViewSettings';
import type { StateSource } from '../base/ViewStore';

/**
 * The fields of a view's state the "Display" part of its settings menu
 * writes: the settings of the plugin the view holds a value of its own of,
 * under the setting's key, and its own sun and moon display.
 */
export type DisplayState =
    Partial<Pick<TaskViewerSettings, ViewOverrideKey>>
    & { astronomyDisplay?: Partial<AstronomyDisplay> };

type DisplayKey = keyof DisplayState;

/** What an item of the part reads and writes. */
export interface DisplayContext {
    readonly store: StateSource<DisplayState>;
    readonly settings: TaskViewerSettings;
}

/**
 * An item of the part: the fields of the view's state it writes, which
 * "Reset display to plugin settings" clears, and how it is put in a menu.
 */
export interface DisplayItem {
    readonly keys: readonly DisplayKey[];
    append(menu: Menu, ctx: DisplayContext): void;
}

const OVERLAY_LABELS: Record<'sunTimes' | 'moonPhase', () => string> = {
    sunTimes: () => t('viewOptions.toggleSunTimes'),
    moonPhase: () => t('viewOptions.toggleMoonPhase'),
};

/** The setting `key` of a view: a value it holds of its own, or none. */
function holds(state: Readonly<DisplayState>, key: DisplayKey): boolean {
    const value = state[key];
    if (value === undefined) return false;
    // An empty sun and moon override is no override: each overlay follows the setting.
    if (key === 'astronomyDisplay') return Object.keys(value as object).length > 0;
    return true;
}

/** The items of the part, each checked or picked by the value the view shows. */
export const DisplayItems = {
    /** One toggle per sun or moon overlay, written into the view's own `astronomyDisplay`. */
    astronomy(overlays: ReadonlyArray<'sunTimes' | 'moonPhase'>): DisplayItem[] {
        return overlays.map((overlay): DisplayItem => ({
            keys: ['astronomyDisplay'],
            append(menu, { store, settings }) {
                const own = store.get().astronomyDisplay;
                const shown = getEffectiveAstronomyDisplay(own, settings.astronomy)[overlay];
                menu.addItem((item: MenuItem) => {
                    item.setTitle(OVERLAY_LABELS[overlay]())
                        .setChecked(shown)
                        .onClick(() => store.update({ astronomyDisplay: { ...(own ?? {}), [overlay]: !shown } }));
                });
            },
        }));
    },

    /** A toggle of a setting the view holds of its own once pressed. */
    toggle<K extends 'showAllDay' | 'showTimeline' | 'showWeekRow' | 'startFromOldestOverdue' | 'calendarShowWeekNumbers'>(
        key: K,
        title: () => string,
    ): DisplayItem {
        return {
            keys: [key],
            append(menu, { store, settings }) {
                const shown = effectiveSetting(store.get(), settings, key) as boolean;
                menu.addItem((item: MenuItem) => {
                    item.setTitle(title())
                        .setChecked(shown)
                        .onClick(() => store.update({ [key]: !shown }));
                });
            },
        };
    },

    /**
     * A submenu of the values of a setting, the one the view shows checked;
     * a value picked is the view's own.
     *
     * @param choices the values offered, given the view's value and the setting's
     */
    choice<K extends 'overlapMode' | 'pastDaysToShow'>(
        key: K,
        title: () => string,
        choices: (shown: TaskViewerSettings[K], setting: TaskViewerSettings[K]) => readonly TaskViewerSettings[K][],
        label: (value: TaskViewerSettings[K]) => string,
    ): DisplayItem {
        return {
            keys: [key],
            append(menu, { store, settings }) {
                const shown = effectiveSetting(store.get(), settings, key);
                menu.addItem((item: MenuItem) => {
                    item.setTitle(title());
                    const sub = item.setSubmenu();
                    for (const value of choices(shown, settings[key])) {
                        sub.addItem((choice: MenuItem) => {
                            choice.setTitle(label(value))
                                .setChecked(value === shown)
                                .onClick(() => store.update({ [key]: value }));
                        });
                    }
                });
            },
        };
    },
};

/** The past days offered: a few, and the view's and the setting's value where they are not among them. */
const PAST_DAYS_PRESETS: readonly number[] = [0, 1, 2, 3, 7];

/** The values of "past days to show" its submenu offers, in order. */
export function pastDaysChoices(shown: number, setting: number): number[] {
    return [...new Set([...PAST_DAYS_PRESETS, shown, setting])].sort((a, b) => a - b);
}

/** "Past days to show", for Timeline. */
export function pastDaysItem(): DisplayItem {
    return DisplayItems.choice(
        'pastDaysToShow',
        () => t('settings.views.pastDaysToShow'),
        pastDaysChoices,
        (n) => n === 1 ? t('viewOptions.pastDaysOne') : t('viewOptions.pastDaysCount', { n }),
    );
}

/**
 * The "Display" part of a view's settings menu: a heading, the groups of
 * items with a separator between them, and last "Reset display to plugin
 * settings", which clears every field the items write, so the view shows
 * the plugin's settings again. It is disabled while the view holds none.
 */
export function appendDisplaySection(
    menu: Menu,
    ctx: DisplayContext,
    groups: ReadonlyArray<readonly DisplayItem[]>,
): void {
    menu.addItem((item: MenuItem) => {
        item.setTitle(t('viewOptions.display')).setIsLabel(true);
    });

    for (const group of groups) {
        for (const item of group) item.append(menu, ctx);
        menu.addSeparator();
    }

    const keys = [...new Set(groups.flatMap(group => group.flatMap(item => item.keys)))];
    const state = ctx.store.get();
    menu.addItem((item: MenuItem) => {
        item.setTitle(t('viewOptions.restoreDisplay'))
            .setIcon('rotate-ccw')
            .setDisabled(!keys.some(key => holds(state, key)))
            .onClick(() => ctx.store.update(Object.fromEntries(keys.map(key => [key, undefined])) as DisplayState));
    });
}
