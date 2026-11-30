import { describe, it, expect, afterEach } from 'vitest';
import { TaskApi } from '../../../src/api/TaskApi';
import { TaskReadService } from '../../../src/services/data/TaskReadService';
import { openVault, type VaultSession } from '../helpers/vaultSession';
import type { Task } from '../../../src/types';

/**
 * A task whose line writes no start date: `list` answers its start date as
 * none (`null`), and a write through the operations writes its line as it
 * did, with no start date of its own.
 */

const FILE = 'note.md';
const LF = String.fromCharCode(10);

const NO_START = [
    '- [ ] a @>>2026-10-04',
    '- [ ] a',
    '- [ ] a @10:00',
    '- [ ] a @>',
    '- [ ] a @2026-02-30',
];

let live: VaultSession[] = [];

afterEach(() => {
    for (const session of live) session.dispose();
    live = [];
});

async function open(lines: string[]): Promise<{ session: VaultSession; contents: Map<string, string> }> {
    const opened = await openVault(lines.join(LF));
    live.push(opened.session);
    return opened;
}

function apiOf(session: VaultSession): TaskApi {
    return new TaskApi({
        app: session.app,
        settings: { startHour: 0 },
        getTaskReadService: () => new TaskReadService(session.index, () => ({ startHour: 0, weekStartDay: 1 })),
        getIndex: () => session.index,
        getOperations: () => session.ops,
    } as never);
}

function onlyTask(session: VaultSession): Task {
    const tasks = session.index.getTasks().filter(t => t.file === FILE);
    expect(tasks).toHaveLength(1);
    return tasks[0];
}

describe('list answers a start date the line does not write as null', () => {
    it.each(NO_START)('%j', async (line) => {
        const { session } = await open([line, '']);
        const { tasks } = await apiOf(session).list();
        expect(tasks).toHaveLength(1);
        expect(tasks[0].startDate).toBeNull();
    });

    it('a written start date as written', async () => {
        const { session } = await open(['- [ ] a @2026-10-04', '']);
        const { tasks } = await apiOf(session).list();
        expect(tasks[0].startDate).toBe('2026-10-04');
    });
});

describe('a write keeps the line of a task with no start date', () => {
    async function afterWrite(line: string, updates: Partial<Task>): Promise<string> {
        const { session, contents } = await open([line, '']);
        expect((await session.ops.updateTask(onlyTask(session).id, updates)).written).toBe(true);
        await session.settle(FILE);
        return contents.get(FILE)!.split(LF)[0];
    }

    it.each([
        ['- [ ] a @>>2026-10-04', '- [x] a @>>2026-10-04', '- [ ] b @>>2026-10-04', '- [ ] a @>>2026-10-09'],
        ['- [ ] a', '- [x] a', '- [ ] b', '- [ ] a @>>2026-10-09'],
        ['- [ ] a @10:00', '- [x] a @10:00', '- [ ] b @10:00', '- [ ] a @10:00>>2026-10-09'],
        ['- [ ] a @>', '- [x] a', '- [ ] b', '- [ ] a @>>2026-10-09'],
        ['- [ ] a @2026-02-30', '- [x] a @2026-02-30', '- [ ] b @2026-02-30', '- [ ] a @>>2026-10-09 @2026-02-30'],
    ])('%j', async (line, checked, renamed, dueMoved) => {
        expect(await afterWrite(line, { statusChar: 'x' })).toBe(checked);
        expect(await afterWrite(line, { content: 'b' })).toBe(renamed);
        expect(await afterWrite(line, { due: '2026-10-09' })).toBe(dueMoved);
    });

    it.each(NO_START)('a copy of %j', async (line) => {
        const { session, contents } = await open([line, '']);
        expect(await session.ops.duplicateTask(onlyTask(session).id)).toBe(true);
        await session.settle(FILE);
        expect(contents.get(FILE)!.split(LF).slice(0, 2)).toEqual([line, line]);
    });
});
