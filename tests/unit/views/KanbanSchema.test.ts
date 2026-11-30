import { describe, expect, it } from 'vitest';
import { KanbanCodec } from '../../../src/views/kanban/KanbanSchema';
import type { ConfigIssue } from '../../../src/services/viewConfig/ViewConfigSchema';

/** A state saved when Kanban was a grid of lists, with its folded cells. */
const GRID_STATE = {
    customName: 'Board',
    grid: [
        [{ id: 'pl-a', name: 'Todo', filterState: { logic: 'and', filters: [] } }],
        [{ id: 'pl-b', name: 'Done' }],
    ],
    gridCollapsed: { 'pl-a': true },
};

describe('KanbanSchema', () => {
    it('reads a state saved with a grid as one with no board, and says nothing of it', () => {
        const issues: ConfigIssue[] = [];
        const config = KanbanCodec.parseConfig(GRID_STATE, issues);

        expect(config).toEqual({ customName: 'Board' });
        expect(issues).toEqual([]);
    });

    it('keeps nothing of the grid\'s folded cells', () => {
        expect(KanbanCodec.parseTransient(GRID_STATE)).toEqual({});
    });

    it('reads a URI that holds a grid as one with no board, and says nothing of it', () => {
        const issues: ConfigIssue[] = [];
        const config = KanbanCodec.fromUriParams({ grid: 'W1tdXQ', gridCollapsed: 'e30' }, issues);

        expect(config).toEqual({});
        expect(issues).toEqual([]);
    });
});

describe("Kanban's sidebar", () => {
    /** A list as it is stored: a frame's entry without a kind. */
    const stored = { id: 'pl-a', name: 'Urgent', filterState: { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: ['a'] }] }, applyViewFilter: false };
    const memo = { kind: 'markdown', id: 'md-1', link: 'Folder/Note#Memo' };

    it('is open in a new view', () => {
        expect(KanbanCodec.withDefaults({}).showSidebar).toBe(true);
    });

    it('keeps whether it is open, and its frames, in their order, written back as they were read', () => {
        const raw = { showSidebar: false, sidebar: [stored, memo] };
        const config = KanbanCodec.parseConfig(raw);

        expect(config.showSidebar).toBe(false);
        expect(config.sidebar).toEqual([{ kind: 'list', ...stored }, memo]);
        expect(KanbanCodec.serializeConfig(config)).toEqual(raw);
    });

    it('keeps which frames are collapsed, by id, as a transient field', () => {
        const transient = KanbanCodec.parseTransient({ sidebarCollapsed: { 'pl-a': true, 'md-1': false } });

        expect(transient).toEqual({ sidebarCollapsed: { 'pl-a': true } });
        expect(KanbanCodec.serializeTransient(transient)).toEqual({ sidebarCollapsed: { 'pl-a': true } });
    });

    it('is carried by a copied URI, and read back', () => {
        const config = KanbanCodec.parseConfig({ showSidebar: false, sidebar: [memo, stored] });
        const back = KanbanCodec.fromUriParams(KanbanCodec.toUriParams(config));

        expect(back.showSidebar).toBe(false);
        expect(back.sidebar).toEqual([memo, { kind: 'list', ...stored }]);
    });
});
