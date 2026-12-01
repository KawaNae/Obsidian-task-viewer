import { describe, it, expect, vi, afterEach } from 'vitest';
import realMoment from 'moment';
import type { HubForm } from '../../../src/modals/hub/HubHost';
import { PlaceFields } from '../../../src/modals/place/PlaceFields';
import { draftHostOf } from '../../../src/modals/hub/TaskHubPanel';
import { vaultChanges } from '../../../src/modals/place/PlacePane';
import { TaskHubSource, type SourceViewState } from '../../../src/modals/hub/TaskHubSource';
import { CreatePlaces, type CreatePlace } from '../../../src/services/data/CreatePlaces';
import type { DraftGiven } from '../../../src/services/data/TaskDraft';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { t } from '../../../src/i18n';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { MoveHubEditor } from '../helpers/moveHub';

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * The source mode on a task not written yet: the real host (`DraftHost`),
 * its draft and seat (`RowDraft.blank`, `DraftSource`), the place fields and
 * the create over a vault, the real switch (`TaskHubSource`) on an editor the
 * test types in, and a form that records what it was told. The text is the
 * draft's lines: what is typed there goes into them, and the create writes
 * them, the task and the lines under it, where the place says.
 */

const FILE = 'note.md';
const NOTE = '## Tasks\n- [ ] 既存\n';
const IN_NOTE: CreatePlace = { kind: 'note', note: { kind: 'path', path: FILE }, spot: { heading: 'Tasks', level: 2, side: 'head' } };

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

/** A hub on a task not written yet at `place` (none: the user chooses) over a vault of `files`, its source built. */
async function rig(files: Record<string, string>, place: (p: CreatePlaces) => CreatePlace | null = () => IN_NOTE, seed = {}, given?: DraftGiven) {
    const { contents, session } = await openLiveVault(files, s => { live = s; });
    (session.app as unknown as { internalPlugins: unknown }).internalPlugins = { getPluginById: () => null };
    const places = new CreatePlaces(session.app, session.ops, () => DEFAULT_SETTINGS, (id) => session.index.getTask(id));
    const notePlaces = new NotePlaces(session.app, () => DEFAULT_SETTINGS);
    let source: TaskHubSource | null = null;
    const link = { redraw: () => source?.redraw(), hold: (held: boolean) => source?.hold(held) };
    const { host, fields: opens } = draftHostOf(session.app, place(places), seed, { places, notePlaces, settings: () => DEFAULT_SETTINGS, source: link }, given && { given });
    const states: SourceViewState[] = [];
    const editors: MoveHubEditor[] = [];
    source = new TaskHubSource({ seat: () => host.seat(), indentUnit: () => '\t' }, {
        openEditor: (frame, hooks) => { const editor = new MoveHubEditor(frame, hooks); editors.push(editor); return editor; },
        render: (state) => { states.push(state); },
        asked: vi.fn(),
    });
    const put: (string | null)[] = [];
    const said: (string | null)[] = [];
    const told: string[] = [];
    const form: HubForm = {
        refresh: () => { told.push('form'); },
        showShut: () => { told.push(`shut:${host.shut()?.reach ?? 'none'}`); },
        sayPut: (why) => { put.push(why); },
        sayWrite: (why) => { said.push(why); },
        sayPlace: () => { },
        sayFilter: () => { },
        meet: () => { },
        showDraft: () => { told.push('draft'); },
        write: vi.fn(() => { if (host.draft().canWrite()) host.draft().write(); }),
        putTyped: vi.fn(() => true),
        saveTyped: () => { },
        notWritten: () => { },
        edited: vi.fn(),
        focusPlace: () => { },
    };
    const closed = vi.fn();
    const fields = opens && new PlaceFields(opens.initial, opens.host, { render: () => { } }, vaultChanges(session.app.vault));
    host.bind(form);
    host.attach({ redrawPreview: () => { told.push('card'); }, close: closed });
    await settle();
    return {
        session, contents, host, form, put, said, told, closed, fields, source: source!,
        state: () => states[states.length - 1],
        editor: () => editors[editors.length - 1],
        says: () => states[states.length - 1].issues[0]?.text ?? null,
        note: () => contents.get(FILE)!.split('\n'),
        /** Open the source on the draft. */
        enter: async () => { await source!.enter(); },
        /** Create, as the form's button does, and let it be written. */
        create: async () => { form.write(); await settle(); },
    };
}

describe('the source on a task not written yet', () => {
    it('opens on the draft\'s lines once what is typed is put in, every field shut meanwhile, the place\'s among them', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議', color: 'red' });
        await r.enter();
        expect(r.form.putTyped).toHaveBeenCalled();
        expect(r.state().phase).toBe('source');
        expect(r.editor().frame.base).toEqual(['- [ ] 会議', '\t- tv-color:: red']);
        expect(r.host.shut()).toEqual({ reach: 'fields', why: t('modal.hub.source.fieldsShut') });
        expect(r.told).toContain('shut:fields');
        expect(r.host.put({ content: '後から' })).toBe(false);
        expect(r.host.task().content).toBe('会議');
    });

    it('opens while the note field is empty, a link typed in it spelt from no note; no create is offered until a note is named', async () => {
        const r = await rig({ [FILE]: NOTE }, () => null);
        await r.enter();
        expect(r.state().phase).toBe('source');
        expect(r.editor().frame.base).toEqual(['- [ ] ']);
        expect(r.editor().hooks.linkSource()).toBe('');
        expect(r.host.canCreate()).toBe(false);
    });

    it('spells a link typed in it from the note the task goes to', async () => {
        const r = await rig({ [FILE]: NOTE, 'other.md': '' });
        await r.enter();
        expect(r.editor().hooks.linkSource()).toBe(FILE);
        r.fields!.fieldsChanged({ note: { text: 'other', picked: null }, heading: 'Tasks' });
        await settle();
        expect(r.editor().hooks.linkSource()).toBe('other.md');
    });

    it('takes the text into the draft as it goes back: the card shows the lines under the task, and the fields open again', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        r.editor().type({ children: [{ text: '- [ ] 子', was: null }, { text: '- メモ', was: null }] });
        expect(r.host.changed()).toBe(true);
        r.told.length = 0;
        r.source.back();

        expect(r.state().phase).toBe('view');
        expect(r.host.shut()).toBeNull();
        expect(r.told).toEqual(['form', 'card', 'shut:none', 'draft']);
        const task = r.host.task();
        expect(task.childIds).toHaveLength(1);
        expect(r.host.cardRows()(task.childIds[0])).toMatchObject({ content: '子', file: FILE });
        expect(r.host.changed()).toBe(true);
    });

    it('takes the place\'s answer while it is open, the lines as they were: what the task inherits changes, and the text still goes back', async () => {
        const r = await rig({ [FILE]: NOTE });
        await r.enter();
        r.editor().type({ parent: '- [ ] 名前' });
        r.contents.set(FILE, '---\ntv-color: blue\n---\n## Tasks\n');
        await r.session.fireVault('modify', r.session.app.vault.getAbstractFileByPath(FILE));
        await settle();
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        expect(r.host.seat().row()?.lines).toEqual(['- [ ] ']);

        r.source.back();
        expect(r.state().phase).toBe('view');
        expect(r.host.task()).toMatchObject({ content: '名前', cascadeContext: { color: 'blue' } });
    });

    it('creates the task with the lines typed under it, the text taken in first, at the place\'s indentation', async () => {
        const r = await rig({ [FILE]: '- [ ] 親\n    - [ ] 子\n' }, (p) => ({ kind: 'childOf', taskId: r0(p) }), { content: '新' });
        await r.enter();
        r.editor().type({ children: [{ text: '- [ ] 孫', was: null }, { text: '\t- メモ', was: null }] });
        await r.create();
        expect(r.closed).toHaveBeenCalledTimes(1);
        expect(r.note()).toEqual(['- [ ] 親', '    - [ ] 新', '    \t- [ ] 孫', '    \t\t- メモ', '    - [ ] 子', '']);
    });

    it('creates nothing on a text that does not take: why said under the editor, the focus in it', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        const focused = r.editor().focused;
        r.editor().type({ parent: '会議' });
        await r.create();
        expect(r.says()).toBe(t('modal.hub.source.notTask'));
        expect(r.editor().focused).toBeGreaterThan(focused);
        expect(r.host.creating()).toBe(false);
        expect(r.closed).not.toHaveBeenCalled();
        expect(r.contents.get(FILE)).toBe(NOTE);
    });

    it('does not go back on a line that is no task once its name and the space after the checkbox are gone: why said under the editor', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        r.editor().type({ parent: '- [ ]' });
        r.source.back();
        expect(r.state().phase).toBe('source');
        expect(r.says()).toBe(t('modal.hub.source.notTask'));
        expect(r.host.task().content).toBe('会議');
    });

    it('counts a text not taken in as a change, and nothing once it is the lines the draft holds', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        expect(r.host.changed()).toBe(false);
        r.editor().type({ parent: '- [ ] 別' });
        expect(r.host.changed()).toBe(true);
        r.editor().type({ parent: '- [ ] 会議' });
        expect(r.host.changed()).toBe(false);
    });

    it('refuses a field\'s change once the source has given a style two lines: why said under the field, its line told by where it stands under the task', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        r.editor().type({ children: [{ text: '- tv-color:: red', was: null }, { text: '- tv-color:: green', was: null }] });
        r.source.back();
        expect(r.state().phase).toBe('view');

        expect(r.host.put({ color: 'blue' })).toBe('dropped');
        expect(r.put.at(-1)).toBe(t('modal.hub.source.refusedProperty', { key: 'tv-color', line: '1' }));
        expect(r.host.seat().row()?.lines).toEqual(['- [ ] 会議', '\t- tv-color:: red', '\t- tv-color:: green']);
        expect(r.host.put({ content: '電話' })).toBe(true);
        expect(r.put.at(-1)).toBeNull();
    });

    it('takes back what was said under a field once the text mended in it is taken in', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        r.editor().type({ children: [{ text: '- tv-color:: red', was: null }, { text: '- tv-color:: green', was: null }] });
        r.source.back();
        expect(r.host.put({ color: 'blue' })).toBe('dropped');
        expect(r.put.at(-1)).not.toBeNull();

        await r.enter();
        r.editor().type({ children: [{ text: '- tv-color:: red', was: 1 }] });
        r.source.back();
        expect(r.state().phase).toBe('view');
        expect(r.host.seat().row()?.lines).toEqual(['- [ ] 会議', '\t- tv-color:: red']);
        expect(r.put.at(-1)).toBeNull();
    });

    it('says nothing of a task lost or changed outside while it is open, the note the task goes to changed too: no note holds the draft', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        expect(r.state().seat).toEqual({ foot: null, busy: false, asking: false, lost: null });

        r.contents.set(FILE, '## Tasks\n- [ ] 会議\n');
        await r.session.fireVault('modify', r.session.app.vault.getAbstractFileByPath(FILE));
        await settle();
        r.editor().type({ parent: '- [ ] 電話' });
        r.source.redraw();
        expect(r.state().seat?.lost).toBeNull();
        r.source.back();
        expect(r.host.task().content).toBe('電話');
    });

    it('does not open while a create is under way, and one being opened gives up', async () => {
        const r = await rig({ [FILE]: NOTE });
        const vault = r.session.app.vault as unknown as { process: (...args: unknown[]) => Promise<string> };
        const process = vault.process.bind(vault);
        let go: () => void = () => { };
        vault.process = (...args) => new Promise<void>(resolve => { go = resolve; }).then(() => process(...args));
        r.form.write();
        expect(r.host.creating()).toBe(true);
        expect(r.state().held).toBe(true);
        await r.enter();
        expect(r.state().phase).toBe('view');
        go();
        await settle();
        expect(r.closed).toHaveBeenCalledTimes(1);
    });

    it('Mod+Enter in the editor is the form\'s create', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, { content: '会議' });
        await r.enter();
        r.editor().hooks.submit();
        await settle();
        expect(r.form.write).toHaveBeenCalledTimes(1);
        expect(r.closed).toHaveBeenCalledTimes(1);
        expect(r.contents.get(FILE)).toBe('## Tasks\n- [ ] 会議\n- [ ] 既存\n');
    });

    it('a row made numbered in it is numbered where it lands: on the ordered list it lands below, or opening one at 1', async () => {
        const atEnd = await rig({ [FILE]: '1. [ ] a\n2. [ ] b\n' }, () => ({ ...IN_NOTE, spot: 'end' }), { content: '新' });
        await atEnd.enter();
        atEnd.editor().type({ parent: '7. [ ] 新' });
        await atEnd.create();
        expect(atEnd.note()).toEqual(['1. [ ] a', '2. [ ] b', '3. [ ] 新', '']);
        live?.dispose();

        const underRow = await rig({ [FILE]: '- [ ] 親\n    1. [ ] x\n    2. [ ] y\n' }, (p) => ({ kind: 'childOf', taskId: r0(p) }), { content: '新' });
        await underRow.enter();
        underRow.editor().type({ parent: '7. [ ] 新' });
        await underRow.create();
        expect(underRow.note()).toEqual(['- [ ] 親', '    1. [ ] 新', '    1. [ ] x', '    2. [ ] y', '']);
    });

    it('given values, an answer that would fill the draft while it is open waits: no create meanwhile, and the place is asked again once it goes back', async () => {
        const r = await rig({ [FILE]: NOTE }, () => IN_NOTE, {}, { color: 'blue' });
        expect(r.host.task().color).toBe('blue');
        await r.enter();
        r.contents.set(FILE, '---\ntv-color: blue\n---\n## Tasks\n');
        await r.session.fireVault('modify', r.session.app.vault.getAbstractFileByPath(FILE));
        await settle();
        expect(r.host.seat().row()?.lines).toEqual(['- [ ] ', '\t- tv-color:: blue']);
        expect(r.host.canCreate()).toBe(false);

        r.source.back();
        await settle();
        expect(r.host.task().color).toBeUndefined();
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        expect(r.host.canCreate()).toBe(true);
    });
});

/** The name of the first row of the vault's index: the parent of a task added under it. */
function r0(_places: CreatePlaces): string {
    return live!.index.getTasks().find(task => task.content === '親')!.id;
}
