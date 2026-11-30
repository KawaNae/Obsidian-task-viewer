import { describe, it, expect } from 'vitest';
import type { App } from 'obsidian';
import type { PluginContext } from '../../../src/PluginContext';
import { CreatePlaces } from '../../../src/services/data/CreatePlaces';
import type { Operations } from '../../../src/services/operations/Operations';
import { seedOfFilter } from '../../../src/services/filter/FilterSeed';
import type { FilterState } from '../../../src/services/filter/FilterTypes';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { createToMeet } from '../../../src/views/sharedLogic/CreateToMeet';
import { cond } from '../helpers/filterContext';

/** A clock at noon of 2026-12-01, the day starting at midnight. */
const CTX = { weekStartDay: 1 as const, startHour: 0, now: new Date(2026, 11, 1, 12, 0) };

/** A plugin whose hub records what it was opened on. */
function makePlugin() {
    const opened: unknown[][] = [];
    const app = {} as App;
    const plugin = {
        app,
        settings: DEFAULT_SETTINGS,
        openDraftHub: (...args: unknown[]) => { opened.push(args); },
        getCreatePlaces: () => new CreatePlaces(app, {} as Operations, () => DEFAULT_SETTINGS, () => undefined),
    } as unknown as PluginContext;
    return { plugin, opened };
}

const and = (...filters: FilterState['filters']): FilterState => ({ filters, logic: 'and' });

describe('createToMeet', () => {
    it('opens the hub in the settings\' section of the note the seed names, its status the task\'s and the values a note may give given', () => {
        const { plugin, opened } = makePlugin();
        const filter = and(cond('status', 'includes', ['/']), cond('tag', 'includes', ['work']), cond('file', 'includes', ['Projects/A.md']));

        createToMeet(plugin, seedOfFilter(filter, CTX), { filter, from: 'list' });

        expect(opened).toEqual([[
            { kind: 'note', note: { kind: 'path', path: 'Projects/A.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } },
            { statusChar: '/' },
            { given: { tags: ['work'] }, wants: { filter, from: 'list' } },
        ]]);
    });

    it('opens the hub on no note where the seed names none, for the user to choose one', () => {
        const { plugin, opened } = makePlugin();
        createToMeet(plugin, seedOfFilter(and(cond('file', 'includes', ['a.md', 'b.md'])), CTX), { filter: and(), from: 'kanban' });
        expect(opened[0][0]).toBeNull();
    });

    it('passes on where the task is made from, which the warning says, and no warning with nothing to meet', () => {
        const { plugin, opened } = makePlugin();
        const filter = and(cond('tag', 'includes', ['work']));
        createToMeet(plugin, seedOfFilter(filter, CTX), { filter, from: 'kanban' });
        createToMeet(plugin, seedOfFilter(undefined, CTX), undefined);
        expect(opened.map(args => args[2])).toEqual([
            { given: { tags: ['work'] }, wants: { filter, from: 'kanban' } },
            { given: {} },
        ]);
    });
});
