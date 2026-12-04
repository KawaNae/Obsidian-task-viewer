import type { Menu, MenuItem } from 'obsidian';
import { t } from '../../i18n';
import type { AstronomyDisplay, TaskViewerSettings } from '../../types';
import { getEffectiveAstronomyDisplay } from '../../services/astronomy/AstronomyService';
import {
    effectiveSetting,
    type ViewOverrideChoiceKey,
    type ViewOverrideKey,
    type ViewOverrideToggleKey,
} from '../base/ViewSettings';
import type { StateSource } from '../base/ViewStore';

/**
 * The fields of a view's state the display items of its settings menu
 * write: the settings of the plugin the view holds a value of its own of,
 * under the setting's key, and its own sun and moon display.
 */
export type DisplayState =
    Partial<Pick<TaskViewerSettings, ViewOverrideKey>>
    & { astronomyDisplay?: Partial<AstronomyDisplay> };

type DisplayKey = keyof DisplayState;

/** What a display item reads and writes. */
export interface DisplayContext {
    readonly store: StateSource<DisplayState>;
    readonly settings: TaskViewerSettings;
}

/**
 * A display item: the fields of the view's state it writes, which "Reset
 * display to plugin settings" clears, whether the view holds a value of its
 * own there, and how it is put in a menu.
 */
export interface DisplayItem {
    readonly keys: readonly DisplayKey[];
    holds(state: Readonly<DisplayState>): boolean;
    append(menu: Menu, ctx: DisplayContext): void;
}

const OVERLAY_LABELS: Record<'sunTimes' | 'moonPhase', () => string> = {
    sunTimes: () => t('viewOptions.toggleSunTimes'),
    moonPhase: () => t('viewOptions.toggleMoonPhase'),
};

/** The view holds a value of its own of the setting `key` when the field is set. */
function ownSetting(key: ViewOverrideKey): Pick<DisplayItem, 'keys' | 'holds'> {
    return { keys: [key], holds: (state) => state[key] !== undefined };
}

/** The display items, each checked or picked by the value the view shows. */
export const DisplayItems = {
    /** One toggle per sun or moon overlay, written into the view's own `astronomyDisplay`. */
    astronomy(overlays: ReadonlyArray<'sunTimes' | 'moonPhase'>): DisplayItem[] {
        return overlays.map((overlay): DisplayItem => ({
            keys: ['astronomyDisplay'],
            // An empty sun and moon display is none of its own: each overlay follows the setting.
            holds: (state) => Object.keys(state.astronomyDisplay ?? {}).length > 0,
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
    toggle(key: ViewOverrideToggleKey, title: () => string): DisplayItem {
        return {
            ...ownSetting(key),
            append(menu, { store, settings }) {
                const shown = effectiveSetting(store.get(), settings, key);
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
    choice<K extends ViewOverrideChoiceKey>(
        key: K,
        title: () => string,
        choices: (shown: TaskViewerSettings[K], setting: TaskViewerSettings[K]) => readonly TaskViewerSettings[K][],
        label: (value: TaskViewerSettings[K]) => string,
    ): DisplayItem {
        return {
            ...ownSetting(key),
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
 * The top of a view's settings menu: its display items, and right after
 * them "Reset display to plugin settings", which clears every field the
 * items write, so the view shows the plugin's settings again. The items and
 * the reset stand together with no separator among them, which shows what
 * the reset puts back; it is disabled while the view holds none of them.
 */
export function appendDisplaySection(menu: Menu, ctx: DisplayContext, items: readonly DisplayItem[]): void {
    for (const item of items) item.append(menu, ctx);

    const state = ctx.store.get();
    const keys = [...new Set(items.flatMap(item => item.keys))];
    menu.addItem((item: MenuItem) => {
        item.setTitle(t('viewOptions.restoreDisplay'))
            .setIcon('rotate-ccw')
            .setDisabled(!items.some(display => display.holds(state)))
            .onClick(() => ctx.store.update(Object.fromEntries(keys.map(key => [key, undefined])) as DisplayState));
    });
}
