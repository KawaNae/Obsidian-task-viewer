import { describe, it, expect, afterEach, vi } from 'vitest';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { DEFAULT_SETTINGS, type Task } from '../../../src/types';
import { NoteOps } from '../../../src/services/data/NoteOps';
import { NotePlaces, type DestinationAsk } from '../../../src/services/data/NotePlaces';
import { RowMove, type MoveHost } from '../../../src/modals/hub/RowMove';
import { FileParsePipeline } from '../../../src/services/parsing/FileParsePipeline';
import { namesOutsideIndex } from '../../../src/services/core/RowNames';
import { getEffectiveColor, getEffectiveLinestyle, getEffectiveMask, getEffectiveProperties, getEffectiveTags } from '../../../src/services/data/EffectiveProperties';
import { statedDates } from '../../../src/utils/TaskDates';
import { MovePlace } from '../helpers/movePlace';

/**
 * A move of a row with children and theirs, over a vault, by the real
 * reader and writer: each task of the subtree has, once the note it lands
 * in is read again, the values in effect it had before the move, as a task
 * inherits nothing of the task above it, only of the note and its sections.
 */

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The values a task has in effect: its dates as stated, its style, its tags and its custom properties' meaning. */
function inEffect(task: Task) {
    const props: Record<string, unknown> = {};
    for (const [key, { value }] of Object.entries(getEffectiveProperties(task))) {
        props[key] = value.type === 'null' ? null : value.type === 'list' ? value.items.map(item => item.spelling) : value.spelling;
    }
    return {
        dates: statedDates(task),
        color: getEffectiveColor(task) ?? null,
        linestyle: getEffectiveLinestyle(task) ?? null,
        mask: getEffectiveMask(task) ?? null,
        tags: [...getEffectiveTags(task)].sort(),
        props,
    };
}

/** Each task named of the note `path` holding `text`, read as the index reads it, by its name. */
function effectOf(path: string, text: string, names: readonly string[]) {
    const tasks = FileParsePipeline.parse(path, text.split('\n'), DEFAULT_SETTINGS, namesOutsideIndex(path)).tasks;
    return Object.fromEntries(names.map(name => {
        const task = tasks.find(one => one.content === name);
        return [name, task ? inEffect(task) : 'missing'];
    }));
}

async function open(files: Record<string, string[]>, row = 'Row') {
    const { contents, session } = await openLiveVault(files, s => { live = s; });
    const getSettings = () => ({ ...DEFAULT_SETTINGS });
    const ops = new NoteOps(session.app, session.ops, getSettings, {
        places: new NotePlaces(session.app, getSettings),
        getTask: (id) => session.index.getTask(id),
        timers: () => null,
    });
    const task = session.index.getTasks().find(one => one.content === row)!;
    const preview = (await ops.previewSend([task.id]))!;
    const host: MoveHost = {
        say: vi.fn(), refuse: vi.fn(), drafted: vi.fn(), placed: vi.fn(), underWay: vi.fn(), showDraft: vi.fn(),
        submit: vi.fn(), leave: vi.fn(), close: vi.fn(), putTyped: vi.fn(() => true), sourceChanged: vi.fn(), edited: vi.fn(),
    };
    const move = new RowMove(preview, 'here', { settings: DEFAULT_SETTINGS, unit: '    ', ops, host });
    const place = new MovePlace(move);
    await settle();
    return {
        move, host,
        text: (path: string) => contents.get(path)!,
        to: async (ask: Partial<DestinationAsk>) => { place.change({ ...move.initial, ...ask }); await settle(); await settle(); },
        write: async () => { move.write(); await vi.waitFor(() => expect(host.close).toHaveBeenCalled()); },
    };
}

const NAMES = ['Row', 'Kid', 'Grand', 'Own'];
const FM = (...lines: string[]) => ['---', ...lines, '---'];
/** A row with a child, a grandchild, and a child with a color of its own, under a section's color and property and a note's due and tag. */
const NOTE = [
    ...FM('tv-due: 2026-12-01', 'tags: [proj/a]'),
    '# Tasks', '- tv-color:: red', '- team:: core',
    '- [ ] Row', '    - [ ] Kid', '        - [ ] Grand', '    - [ ] Own', '        - tv-color:: blue',
    '# Other', '- [ ] x', '',
];

describe('the children and theirs keep the values they had in effect', () => {
    it('to another note', async () => {
        const m = await open({ 'note.md': NOTE, 'other.md': ['# In', '- [ ] y', ''] });
        const before = effectOf('note.md', m.text('note.md'), NAMES);
        await m.to({ note: { text: 'other', picked: 'other.md' }, heading: 'In' });
        expect(m.move.changed()).toBe(true);
        await m.write();
        expect(effectOf('other.md', m.text('other.md'), NAMES)).toEqual(before);
    });

    it('to another heading of the note', async () => {
        const m = await open({ 'note.md': NOTE });
        const before = effectOf('note.md', m.text('note.md'), NAMES);
        await m.to({ heading: 'Other' });
        await m.write();
        expect(effectOf('note.md', m.text('note.md'), NAMES)).toEqual(before);
    });

    it('to a note the views do not read', async () => {
        const m = await open({ 'note.md': NOTE, 'ign.md': [...FM('tv-ignore: true'), '# In', ''] });
        const before = effectOf('note.md', m.text('note.md'), NAMES);
        await m.to({ note: { text: 'ign', picked: 'ign.md' }, heading: 'In' });
        await m.write();
        const text = m.text('ign.md').split('\n').filter(line => line !== 'tv-ignore: true').join('\n');
        expect(effectOf('ign.md', text, NAMES)).toEqual(before);
    });

    it('to a new note: nothing written to them, the note holding what they inherit', async () => {
        const m = await open({ 'note.md': NOTE });
        const before = effectOf('note.md', m.text('note.md'), NAMES);
        await m.to({ note: { text: 'Fresh', picked: null }, heading: 'Tasks' });
        await m.write();
        const fresh = m.text('Fresh.md');
        expect(fresh.split('\n').filter(line => line.startsWith('    ') || line.startsWith('- ['))).toEqual([
            '- [ ] Row', '    - [ ] Kid', '        - [ ] Grand', '    - [ ] Own', '        - tv-color:: blue',
        ]);
        expect(effectOf('Fresh.md', fresh, NAMES)).toEqual(before);
    });

    it('a key the row has a value of its own of, which a child inherits: written to the child', async () => {
        const m = await open({
            'note.md': ['# Tasks', '- tv-color:: red', '- [ ] Row', '    - tv-color:: green', '    - [ ] Kid', ''],
            'other.md': ['# In', '- tv-color:: blue', ''],
        });
        await m.to({ note: { text: 'other', picked: 'other.md' }, heading: 'In' });
        await m.write();
        expect(m.text('other.md').split('\n')).toEqual([
            '# In', '- tv-color:: blue', '- [ ] Row', '    - tv-color:: green', '    - [ ] Kid', '        - tv-color:: red', '',
        ]);
    });
});
