import { describe, it, expect, afterEach, vi } from 'vitest';
import { TaskApi } from '../../../src/api/TaskApi';
import { API_REFERENCE, OPERATIONS } from '../../../src/api/Reference';
import { TaskReadService } from '../../../src/services/data/TaskReadService';
import { openLiveVault, makeFile, type VaultSession } from '../helpers/vaultSession';

/**
 * `api.onChange` tells only that tasks changed. The index merges the
 * changes of a frame into one telling, so no one task is named: the
 * callback is called with no arguments, and a caller reads again
 * (`list`, `get`) to learn what changed.
 */

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

/** Past one frame of the index's merging (16ms). */
const frame = () => new Promise<void>(resolve => setTimeout(resolve, 40));

function apiOver(session: VaultSession): TaskApi {
    const plugin = {
        app: session.app,
        settings: { startHour: 0 },
        getTaskReadService: () => new TaskReadService(session.index, () => ({ startHour: 0, weekStartDay: 1 })),
        getIndex: () => session.index,
        getOperations: () => session.ops,
    };
    return new TaskApi(plugin as never);
}

async function openQuiet(text: string) {
    const { contents, session } = await openLiveVault(text, s => { live = s; });
    await frame();
    return { contents, session, api: apiOver(session) };
}

describe('api.onChange', () => {
    it('calls the callback with no arguments after an update through the API', async () => {
        const { api } = await openQuiet('- [ ] a ^a\n');
        const callback = vi.fn();
        api.onChange(callback);

        await api.update({ id: 'note.md#^a', status: 'x' });
        await frame();

        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback.mock.calls[0]).toEqual([]);
    });

    it('calls the callback with no arguments after a change from outside the note', async () => {
        const { contents, session, api } = await openQuiet('- [ ] a\n');
        const callback = vi.fn();
        api.onChange(callback);

        contents.set('note.md', '- [x] a\n');
        await session.fireVault('modify', makeFile('note.md'));
        await frame();

        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback.mock.calls[0]).toEqual([]);
    });

    it('stops calling the callback once unsubscribed', async () => {
        const { api } = await openQuiet('- [ ] a ^a\n');
        const callback = vi.fn();
        const unsubscribe = api.onChange(callback);
        unsubscribe();

        await api.update({ id: 'note.md#^a', status: 'x' });
        await frame();

        expect(callback).not.toHaveBeenCalled();
    });

    it('is shown in the help as a callback with no arguments, its example passing none', () => {
        expect(OPERATIONS.onChange.api.signature).toBe('onChange(callback: () => void): () => void');
        expect(API_REFERENCE).toContain('api.onChange(() =>');
        expect(API_REFERENCE).not.toMatch(/onChange\(\s*\(\s*\w/);
    });
});
