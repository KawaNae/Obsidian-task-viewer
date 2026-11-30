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
