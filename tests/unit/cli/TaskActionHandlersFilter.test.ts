import { describe, it, expect, vi } from 'vitest';
import {
    createTasksForDateRangeHandler,
    createCategorizedTasksForDateRangeHandler,
} from '../../../src/cli/handlers/TaskActionHandlers';
import { cliDataToSimpleFilterParams } from '../../../src/cli/handlers/TaskQueryHandlers';
import { shorthandConditions } from '../../../src/api/QueryShorthand';
import type { FilterCondition } from '../../../src/services/filter/FilterTypes';

function findStatus(conditions: FilterCondition[]): string[] | undefined {
    const found = conditions.find(c => c.property === 'status');
    return found && 'value' in found ? found.value as string[] : undefined;
}

function createMockPlugin(apiOverride: Record<string, any> = {}) {
    return {
        api: {
            tasksForDateRange: vi.fn().mockResolvedValue({ total: 0, count: 0, truncated: false, limit: 100, tasks: [] }),
            categorizedTasksForDateRange: vi.fn().mockResolvedValue({}),
            ...apiOverride,
        },
    } as any;
}

describe('cliDataToSimpleFilterParams', () => {
    it('maps the simple flags, excluding date/from/to/filter/filter-file/list', () => {
        const result = cliDataToSimpleFilterParams({
            status: 'x,-',
            tag: '#work,#reading',
            file: 'daily.md',
            content: '会議',
            due: 'today',
            leaf: 'true',
            property: 'priority:high',
            color: 'red,blue',
            type: 'taskviewer',
            root: 'true',
            // These must never leak through this helper.
            date: '2026-03-15',
            from: '2026-03-01',
            to: '2026-03-31',
            'filter-file': 'x.json',
            list: 'urgent',
        });
        expect(result).toEqual({
            status: 'x,-',
            tag: '#work,#reading',
            file: 'daily.md',
            content: '会議',
            due: 'today',
            leaf: true,
            property: 'priority:high',
            color: 'red,blue',
            type: 'taskviewer',
            root: true,
        });
        expect(result).not.toHaveProperty('date');
        expect(result).not.toHaveProperty('from');
        expect(result).not.toHaveProperty('to');
    });

    it('hands status over as written, so a space and none reach the query as the status of a task not done', () => {
        const statusOf = (status: string) =>
            findStatus(shorthandConditions(cliDataToSimpleFilterParams({ status })));
        expect(statusOf(' ')).toEqual([' ']);
        expect(statusOf('none')).toEqual([' ']);
        expect(statusOf('none,x')).toEqual([' ', 'x']);
    });

    it('returns an empty object when no simple flags are present', () => {
        expect(cliDataToSimpleFilterParams({ from: '2026-03-01', to: '2026-03-31' })).toEqual({});
    });
});

describe('createTasksForDateRangeHandler: wires simple filter flags into the API call', () => {
    it('passes status/tag through to plugin.api.tasksForDateRange', async () => {
        const plugin = createMockPlugin();
        const handler = createTasksForDateRangeHandler(plugin);
        await handler({ from: '2026-03-01', to: '2026-03-31', status: 'x', tag: 'work' });

        expect(plugin.api.tasksForDateRange).toHaveBeenCalledTimes(1);
        const callArgs = plugin.api.tasksForDateRange.mock.calls[0][0];
        expect(callArgs.from).toBe('2026-03-01');
        expect(callArgs.to).toBe('2026-03-31');
        expect(callArgs.status).toBe('x');
        expect(callArgs.tag).toBe('work');
    });

    it('passes filter-file/list through as filterFile/list', async () => {
        const plugin = createMockPlugin();
        const handler = createTasksForDateRangeHandler(plugin);
        await handler({ from: '2026-03-01', to: '2026-03-31', 'filter-file': 'template.md', list: 'urgent' });

        const callArgs = plugin.api.tasksForDateRange.mock.calls[0][0];
        expect(callArgs.filterFile).toBe('template.md');
        expect(callArgs.list).toBe('urgent');
    });

    it('omits filterFile/list when not given (not sent as empty strings)', async () => {
        const plugin = createMockPlugin();
        const handler = createTasksForDateRangeHandler(plugin);
        await handler({ from: '2026-03-01', to: '2026-03-31' });

        const callArgs = plugin.api.tasksForDateRange.mock.calls[0][0];
        expect(callArgs.filterFile).toBeUndefined();
        expect(callArgs.list).toBeUndefined();
    });
});

describe('createCategorizedTasksForDateRangeHandler: wires simple filter flags into the API call', () => {
    it('passes status/tag/filter-file/list through to plugin.api.categorizedTasksForDateRange', async () => {
        const plugin = createMockPlugin();
        const handler = createCategorizedTasksForDateRangeHandler(plugin);
        await handler({ from: '2026-03-01', to: '2026-03-31', status: 'x', 'filter-file': 'template.md' });

        expect(plugin.api.categorizedTasksForDateRange).toHaveBeenCalledTimes(1);
        const callArgs = plugin.api.categorizedTasksForDateRange.mock.calls[0][0];
        expect(callArgs.from).toBe('2026-03-01');
        expect(callArgs.to).toBe('2026-03-31');
        expect(callArgs.status).toBe('x');
        expect(callArgs.filterFile).toBe('template.md');
    });
});
