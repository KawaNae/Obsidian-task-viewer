import { describe, it, expect, vi } from 'vitest';
import { TFile } from '../mocks/obsidian';
import { DEFAULT_SETTINGS } from '../../../src/types/Settings';
import { RowHost } from '../../../src/modals/hub/RowHost';
import type { HubForm, HubPanel } from '../../../src/modals/hub/HubHost';
import type { WriteAnswer } from '../../../src/services/operations/WriteAnswer';
import { bindField } from '../../../src/modals/form/bindField';
import { TaskContentInput } from '../../../src/services/parsing/tv-inline/TaskContentInput';
import { FakeEl, asEl } from '../helpers/fakeDom';
import { makeTask } from '../helpers/makeTask';
import type { Task } from '../../../src/types';

vi.mock('../../../src/modals/hub/SourceLine', () => ({ openSourceLine: vi.fn(async () => { }) }));

/**
 * Fields of a hub on a row the note has, each written as it is committed
 * (`RowHost.put`), its write answered by the test. The index tells of a change
 * as the test says: of the row, or of everything (no name), before or after a
 * write answers. The form draws each field from the host's value as it is told
 * to (`refresh`), as the hub's form does.
 */
function rig() {
    const opened = makeTask({ id: 'task-1', content: 'old', color: 'red' });
    let copy: Task | undefined = opened;
    const listeners: ((taskId?: string) => void)[] = [];
    const answers: ((a: WriteAnswer) => void)[] = [];
    const updateTask = vi.fn(() => new Promise<WriteAnswer>(r => { answers.push(r); }));
    const notes: Record<string, string> = { 'note.md': '- [ ] old\n' };
    const vault = {
        getAbstractFileByPath: (path: string) => (path in notes ? Object.assign(new TFile(), { path }) : null),
        cachedRead: vi.fn(async (f: TFile) => notes[f.path]),
    };
    const host = new RowHost(opened, {
        app: { vault } as never,
        plugin: { settings: { ...DEFAULT_SETTINGS } } as never,
        index: { getTask: (id: string) => (id === 'task-1' ? copy : undefined), onChange: (l: (t?: string) => void) => { listeners.push(l); return () => { }; } } as never,
        operations: { updateTask } as never,
        noteOps: {} as never,
        indentUnit: () => '    ',
    }, { redraw: vi.fn(), hold: vi.fn() });
    const name = new FakeEl(); name.value = 'old';
    const color = new FakeEl(); color.value = 'red';
    const boundName = bindField(asEl(name), { codec: TaskContentInput, current: () => host.task().content ?? '', commit: (v) => host.put({ content: v }), issues: () => { } });
    const plain = { read: (s: string) => ({ ok: true as const, value: s }), show: (v: string) => v } as never;
    const boundColor = bindField(asEl(color), { codec: plain, current: () => host.task().color ?? '', commit: (v: string) => host.put({ color: v }), issues: () => { } });
    const form = {
        refresh: vi.fn(() => { boundName.set(host.task().content ?? ''); boundColor.set(host.task().color ?? ''); }),
        showShut: vi.fn(), sayPut: vi.fn(), sayWrite: vi.fn(), sayPlace: vi.fn(), showDraft: vi.fn(), write: vi.fn(),
        putTyped: vi.fn(() => true), saveTyped: vi.fn(), notWritten: vi.fn(), edited: vi.fn(), focusPlace: vi.fn(),
    } as unknown as HubForm;
    host.bind(form);
    const panel: HubPanel = { redrawPreview: vi.fn(), close: vi.fn() };
    host.attach(panel);
    /** The index holds `row` for the row (undefined: none), and tells of it as `id` (none: everything). */
    const change = (row: Task | undefined, id?: string) => { copy = row; for (const l of [...listeners]) l(id); };
    return { host, name, color, answers, change, opened };
}

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('a field of a row written as it comes, the index telling of a change between its commit and its answer', () => {
    it('keeps the text committed once the write is taken, the index having told of everything as it was before the write', async () => {
        const r = rig();
        r.name.type('new');
        r.name.enter();
        expect(r.host.task().content).toBe('new');
        // A change of another row, told as everything, before the write lands: the index's copy is the row as it was.
        r.change(r.opened, undefined);
        expect(r.name.value).toBe('new');
        r.answers[0]({ written: true });
        await flush();
        expect(r.name.value).toBe('new');
    });

    it('keeps the second field\'s text once its write is taken, the first write\'s echo having come while it was under way', async () => {
        const r = rig();
        r.name.type('new');
        r.name.enter();
        r.color.type('blue');
        r.color.enter();
        r.answers[0]({ written: true });
        await flush();
        // The first write's echo: the index holds the name, not yet the colour.
        r.change({ ...r.opened, content: 'new' }, 'task-1');
        expect(r.color.value).toBe('blue');
        r.answers[1]({ written: true });
        await flush();
        expect(r.color.value).toBe('blue');
        // The second write's echo: the field shows the value as it is then.
        r.change({ ...r.opened, content: 'new', color: 'blue' }, 'task-1');
        expect([r.name.value, r.color.value]).toEqual(['new', 'blue']);
    });
});
