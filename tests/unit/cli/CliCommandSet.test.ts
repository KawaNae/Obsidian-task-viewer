import { describe, it, expect } from 'vitest';
import { registerCliHandlers } from '../../../src/cli/CliRegistrar';

/**
 * The CLI's command set, pinned by name. `convert` and `create-tv-file` went
 * with the file task: frontmatter makes no task, so there is nothing to
 * convert a line into or to create. A command dropping out, or a stale one
 * coming back, should be a decision someone sees in a diff.
 */
describe('registerCliHandlers', () => {
    it('registers exactly the current commands', () => {
        const names: string[] = [];
        const plugin = {
            registerCliHandler: (name: string) => { names.push(name); },
        };

        registerCliHandlers(plugin as never);

        expect(names.map(n => n.replace('obsidian-task-viewer:', '')).sort()).toEqual([
            'categorized-tasks-for-date-range',
            'create',
            'delete',
            'duplicate',
            'export-image',
            'get',
            'get-start-hour',
            'help',
            'insert-child-task',
            'list',
            'tasks-for-date-range',
            'today',
            'update',
        ]);
    });
});

describe('the export-image registration', () => {
    function exportImage() {
        const handlers = new Map<string, (params: Record<string, string>) => Promise<string>>();
        const plugin = {
            registerCliHandler: (name: string, _d: string, _f: unknown, handler: (p: Record<string, string>) => Promise<string>) => {
                handlers.set(name.replace('obsidian-task-viewer:', ''), handler);
            },
        };
        registerCliHandlers(plugin as never);
        return handlers.get('export-image')!;
    }

    const errorOf = (out: string) => (JSON.parse(out) as { error: string }).error;

    it("passes the view's own flags to the handler, which checks them", async () => {
        const out = await exportImage()({ view: 'timeline', 'days-to-show': 'abc' });
        expect(errorOf(out)).toMatch(/Invalid days-to-show/);
    });

    it('turns an error the handler throws into a cliError', async () => {
        // No settings on the plugin: reading the template folder throws.
        const out = await exportImage()({ template: 'x' });
        expect(errorOf(out)).toMatch(/viewTemplateFolder|undefined/);
    });
});


describe('the output flags each command takes', () => {
    function registered() {
        const flags = new Map<string, Record<string, unknown> | null>();
        const handlers = new Map<string, (params: Record<string, string>) => Promise<string>>();
        const plugin = {
            registerCliHandler: (name: string, _d: string, f: Record<string, unknown> | null, handler: (p: Record<string, string>) => Promise<string>) => {
                const command = name.replace('obsidian-task-viewer:', '');
                flags.set(command, f);
                handlers.set(command, handler);
            },
        };
        registerCliHandlers(plugin as never);
        return { flags, handlers };
    }

    const errorOf = (out: string) => (JSON.parse(out) as { error: string }).error;
    const taking = (flag: string) => [...registered().flags].filter(([, f]) => f && flag in f).map(([name]) => name).sort();

    it('format is taken by the commands that print tasks in a format, and no other', () => {
        expect(taking('format')).toEqual(['get', 'list', 'tasks-for-date-range', 'today']);
    });

    it('output-fields is taken by those and by create and update, which print the task they wrote', () => {
        expect(taking('output-fields')).toEqual(['create', 'get', 'list', 'tasks-for-date-range', 'today', 'update']);
    });

    it.each([
        ['get', { id: 'a.md#^x' }],
        ['list', {}],
        ['tasks-for-date-range', { from: '2026-03-01', to: '2026-03-31' }],
        ['today', {}],
    ])('%s reads the format it takes', async (command, params) => {
        const out = await registered().handlers.get(command)!({ ...params, format: 'xml' });
        expect(errorOf(out)).toBe('Invalid format: xml. Must be json, tsv, or jsonl');
    });

    it.each([
        ['create', { file: 'a.md', content: 'task', format: 'json' }],
        ['update', { id: 'a.md#^x', status: 'x', format: 'tsv' }],
    ])('%s refuses format, as any flag it does not take', async (command, params) => {
        expect(errorOf(await registered().handlers.get(command)!(params))).toMatch(/^Unknown flag: format\./);
    });
});
