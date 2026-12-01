import { describe, it, expect, vi, afterEach } from 'vitest';
import realMoment from 'moment';
import type { TFile } from 'obsidian';
import type { HubForm } from '../../../src/modals/hub/HubHost';
import { PlaceFields, type PlaceViewState } from '../../../src/modals/place/PlaceFields';
import { draftHostOf } from '../../../src/modals/hub/TaskHubPanel';
import { vaultChanges } from '../../../src/modals/place/PlacePane';
import { CreatePlaces, type CreatePlace } from '../../../src/services/data/CreatePlaces';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import type { IndexRefusal } from '../../../src/services/core/RefusalClause';
import type { FormIssue } from '../../../src/modals/form/FormIssue';
import { refusalText, type WriteAnswer } from '../../../src/services/operations/WriteAnswer';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { t } from '../../../src/i18n';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * The hub on a task not written yet as its entry wires it (`draftHostOf`):
 * its place fields (`PlaceFields`) read the vault and tell its host (`DraftHost`), which
 * moves the draft and writes it, over one vault whose reads the test may
 * hold. What the form is told, and in which order, is what the user sees:
 * the create offered as it was while the fields are read, a create pressed
 * then waiting for them, and what is said under the fields and above the
 * create.
 */

const DAY = '2031-01-15';
const NOTE = `${DAY}.md`;
const TEMPLATE = 'Templates/Daily.md';
const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;
const REFUSED: IndexRefusal = { file: 'other.md', reason: { kind: 'changed' }, subject: 'other.md' };

const typed = (text: string) => ({ text, picked: null });
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

/**
 * A hub on `place` (none: the user chooses) over a vault of `files`, the
 * daily notes made of `template`: the fields and the host wired as the
 * entry wires them, the form and the panel recording what they are told.
 * While `hold` is on, each read of a note waits until `release`.
 */
async function rig(files: Record<string, string>, place: (p: CreatePlaces) => CreatePlace | null, template = '', format = 'YYYY-MM-DD') {
    const { contents, session } = await openLiveVault(files, s => { live = s; });
    (session.app as unknown as { internalPlugins: unknown }).internalPlugins = {
        getPluginById: (id: string) => (id === 'daily-notes' ? { instance: { options: { format, folder: '', template } } } : null),
    };
    const vault = session.app.vault as unknown as { read: (file: TFile) => Promise<string> };
    const read = vault.read.bind(vault);
    const held: (() => void)[] = [];
    let hold = false;
    let failing = 0;
    const reading = (file: TFile) => {
        if (failing === 0) return read(file);
        failing--;
        return Promise.reject(new Error('unreadable'));
    };
    let reads = 0;
    vault.read = (file) => {
        reads++;
        return hold ? new Promise<void>(go => { held.push(go); }).then(() => reading(file)) : reading(file);
    };

    const places = new CreatePlaces(session.app, session.ops, () => DEFAULT_SETTINGS, (id) => session.index.getTask(id));
    const notePlaces = new NotePlaces(session.app, () => DEFAULT_SETTINGS);
    const refusals: WriteAnswer[] = [];
    // The places, their writes refused as the test says first.
    const creates: CreatePlaces = Object.assign(Object.create(places) as CreatePlaces, {
        create: (...args: Parameters<CreatePlaces['create']>) => {
            const refused = refusals.shift();
            return refused ? Promise.resolve(refused) : places.create(...args);
        },
    });
    const { host, fields: opens } = draftHostOf(session.app, place(places), {}, { places: creates, notePlaces, settings: () => DEFAULT_SETTINGS });

    const told: string[] = [];
    const form: HubForm & { said: (string | null)[]; place: (readonly FormIssue<never>[])[] } = {
        said: [],
        place: [],
        refresh: () => { told.push('form'); },
        showShut: () => { told.push(`shut:${host.shut() !== null}`); },
        sayPut: () => { },
        sayWrite(refusal) { this.said.push(refusal); },
        sayPlace(issues) { this.place.push(issues); },
        sayFilter: () => { },
        meet: () => { },
        showDraft: () => { told.push(`draft:${host.canCreate()}:${host.creating()}`); },
        write: vi.fn(() => { told.push('form create'); host.create(); }),
        putTyped: () => true,
        saveTyped: () => { },
        notWritten: () => { told.push(`unwritten:${host.shut() === null}:${host.canCreate()}`); },
        edited: () => { },
        focusPlace: () => { },
    };
    const panel = { redrawPreview: () => { told.push('card'); }, close: vi.fn() };

    // As the panel builds the hub: the fields first, the form bound, then the host attached.
    const states: PlaceViewState[] = [];
    const fields = new PlaceFields(opens!.initial, opens!.host, { render: (state) => { states.push(state); } }, vaultChanges(session.app.vault));
    host.bind(form);
    host.attach(panel);

    /** Let every read held go, and those they start, until none waits. */
    const release = async () => {
        await settle();
        while (held.length > 0) {
            held.splice(0).forEach(go => go());
            await settle();
        }
    };
    return {
        contents, host, form, panel, told, fields, refusals, session,
        /** What the fields' button makes a note with (`PlacePaneOptions.make`). */
        make: opens!.make!,
        holdReads: () => { hold = true; },
        failReads: (count: number) => { failing = count; },
        reads: () => reads,
        release: async () => { await release(); hold = false; await release(); },
        type: (note: string, heading = 'Tasks') => fields.fieldsChanged({ note: typed(note), heading }),
        under: () => states.at(-1) ?? { headings: [], issues: [], made: null },
    };
}

const VAULT = {
    [NOTE]: '## Tasks\n- tv-color:: red\n- [ ] 既存\n',
    'other.md': '---\ntv-color: blue\n---\n## Tasks\n',
    'twice.md': '## Tasks\n## Tasks\n',
};

describe('the hub on a task not written yet, its place fields read over a vault', () => {
    it('opened on a daily note there: says where the task goes, offers the create, and inherits there', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();

        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toHead', { note: NOTE, heading: 'Tasks' }) }]);
        expect(r.host.canCreate()).toBe(true);
        expect(r.host.task()).toMatchObject({ file: NOTE, cascadeContext: { color: 'red' } });
        expect(r.under()).toEqual({ headings: ['Tasks'], issues: [], made: null });
    });

    it('typed to another note: keeps the create as it was while the fields are read, and moves the draft once they answer', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.holdReads();
        r.told.length = 0;
        r.type('other');

        expect(r.host.canCreate()).toBe(true);
        await r.release();
        expect(r.told).toEqual(['form', 'draft:true:false', 'card']);
        expect(r.host.task()).toMatchObject({ file: 'other.md', cascadeContext: { color: 'blue' } });
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toHead', { note: 'other.md', heading: 'Tasks' }) }]);
    });

    it('reads the note once as the fields open on it, and once each time they are typed in', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        expect(r.reads()).toBe(1);
        r.type('other');
        await r.release();
        expect(r.reads()).toBe(2);
    });

    it('a create pressed while the fields are read waits for them, the fields shut, and creates where they answer', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.holdReads();
        r.type('other');
        r.told.length = 0;
        r.host.create();

        expect(r.host.creating()).toBe(true);
        expect(r.told).toEqual(['shut:true', 'draft:false:true']);
        await r.release();

        expect(r.told).toEqual([
            'shut:true', 'draft:false:true',
            'form', 'draft:false:true', 'card',
            'shut:false', 'form create', 'shut:true', 'draft:false:true',
        ]);
        expect(r.contents.get('other.md')).toBe('---\ntv-color: blue\n---\n## Tasks\n- [ ] \n');
        expect(r.panel.close).toHaveBeenCalledTimes(1);
    });

    it('a create pressed while the fields are read ends unwritten where they answer a heading the note has twice, the form told once', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.holdReads();
        r.type('twice');
        r.host.create();
        r.told.length = 0;
        await r.release();

        expect(r.told).toEqual(['form', 'draft:false:true', 'card', 'shut:false', 'draft:false:false', 'unwritten:true:false']);
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'error', text: t('modal.newTask.headings', { note: 'twice.md', heading: 'Tasks', count: '2' }) }]);
        expect(r.under().issues).toEqual([{ at: 'heading', tone: 'error', text: t('modal.newTask.headings', { note: 'twice.md', heading: 'Tasks', count: '2' }) }]);
        expect(r.contents.get('twice.md')).toBe('## Tasks\n## Tasks\n');
    });

    it('a create refused: why said, the place read again, and a create pressed meanwhile waits for it', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.type('other');
        await r.release();
        r.refusals.push({ written: false, refused: REFUSED });
        r.holdReads();
        r.host.create();
        await settle();

        expect(r.form.said.at(-1)).toBe(refusalText(REFUSED));
        expect(r.host.creating()).toBe(false);
        r.host.create();
        expect(r.host.creating()).toBe(true);
        r.told.length = 0;
        await r.release();

        expect(r.told).toEqual(['form', 'draft:false:true', 'card', 'shut:false', 'form create', 'shut:true', 'draft:false:true']);
        expect(r.contents.get('other.md')).toBe('---\ntv-color: blue\n---\n## Tasks\n- [ ] \n');
        expect(r.panel.close).toHaveBeenCalledTimes(1);
    });

    it('a create refused, the place read again with nothing pressed: the form told once it is read, a create offered', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.refusals.push({ written: false, refused: REFUSED });
        r.holdReads();
        r.host.create();
        await settle();
        r.told.length = 0;
        await r.release();

        expect(r.told).toEqual(['form', 'draft:true:false', 'card', 'unwritten:true:true']);
    });

    it('typed to a note that could not be read: says so above the create, inherits nothing, and offers no create', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.failReads(1);
        r.type('other');
        await r.release();

        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'error', text: t('modal.newTask.unread') }]);
        expect(r.host.canCreate()).toBe(false);
        expect(r.host.task()).toMatchObject({ file: '' });
        expect(r.host.task().cascadeContext).toBeUndefined();
    });

    it('a create refused whose place could not be read again: the place as last read, a create offered, the form told once', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        const said = r.form.place.length;
        r.refusals.push({ written: false, refused: REFUSED });
        r.failReads(1);
        r.told.length = 0;
        r.host.create();
        await r.release();

        expect(r.form.place).toHaveLength(said);
        expect(r.host.canCreate()).toBe(true);
        expect(r.host.task()).toMatchObject({ file: NOTE, cascadeContext: { color: 'red' } });
        expect(r.told.slice(-2)).toEqual(['draft:true:false', 'unwritten:true:true']);
    });

    it('opened on none: asks for a note, and moves to the one typed once it is read', async () => {
        const r = await rig(VAULT, () => null);
        await r.release();
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'warning', text: t('modal.newTask.noNote') }]);
        expect(r.host.canCreate()).toBe(false);

        r.type('other');
        await r.release();
        expect(r.host.canCreate()).toBe(true);
        expect(r.host.task()).toMatchObject({ file: 'other.md', cascadeContext: { color: 'blue' } });
    });

    it('typed to a note not there: a note made empty, said under the field and above the create', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.type('New');
        await r.release();

        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'warning', text: t('modal.newTask.toNewNote', { note: 'New.md', heading: 'Tasks' }) }]);
        expect(r.under()).toEqual({ headings: [], issues: [{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }], made: 'New.md' });
        expect(r.host.canCreate()).toBe(true);
    });
});

describe('the hub on a daily note not there yet, made of its day\'s template', () => {
    it('inherits what the template gives, and offers none of its headings under the field', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n- tv-color:: green\n## Later\n' }, p => p.dailyNote(DAY), 'Templates/Daily');
        await r.release();

        expect(r.host.task().cascadeContext).toEqual({ color: 'green' });
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: NOTE, heading: 'Tasks' }) }]);
        expect(r.under()).toEqual({ headings: [], issues: [{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }], made: NOTE });
    });

    it('with a heading twice: no one place above the create, and no error under the heading field', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n## Tasks\n' }, p => p.dailyNote(DAY), 'Templates/Daily');
        await r.release();

        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'error', text: t('modal.newTask.headings', { note: NOTE, heading: 'Tasks', count: '2' }) }]);
        expect(r.host.canCreate()).toBe(false);
        expect(r.under()).toEqual({ headings: [], issues: [{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }], made: NOTE });
    });

    it('one the views do not read: warned of above the create, not under the field', async () => {
        const r = await rig({ [TEMPLATE]: '---\ntv-ignore: true\n---\n## Tasks\n' }, p => p.dailyNote(DAY), 'Templates/Daily');
        await r.release();

        expect(r.form.place.at(-1)).toEqual([
            { at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: NOTE, heading: 'Tasks' }) },
            { at: 'form', tone: 'warning', text: t('modal.newTask.ignored', { note: NOTE }) },
        ]);
        expect(r.under()).toEqual({ headings: [], issues: [{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }], made: NOTE });
    });

    it('typed to the day\'s path from another note: the daily note again, made of its template', async () => {
        const r = await rig({ 'other.md': VAULT['other.md'], [TEMPLATE]: '## Tasks\n- tv-color:: green\n' }, p => p.dailyNote(DAY), 'Templates/Daily');
        await r.release();
        r.type('other');
        await r.release();
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        r.type(DAY);
        await r.release();

        expect(r.host.task().cascadeContext).toEqual({ color: 'green' });
        r.host.create();
        await r.release();
        expect(r.contents.get(NOTE)).toBe('## Tasks\n- tv-color:: green\n- [ ] \n');
    });
});

describe('the hub on a daily note not there yet, in a format its path does not give the day back by', () => {
    it('with no year: read and made of the day it opened on, not the day of this year', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n- day {{date}}\n' }, p => p.dailyNote(DAY), 'Templates/Daily', 'MM-DD');
        await r.release();
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: '01-15.md', heading: 'Tasks' }) }]);
        r.host.create();
        await r.release();
        expect(r.contents.get('01-15.md')).toBe(`## Tasks\n- [ ] \n- day ${DAY}\n`);
    });

    it('with no year: the note made before the task is made of the day it opened on too', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n- day {{date}}\n' }, p => p.dailyNote(DAY), 'Templates/Daily', 'MM-DD');
        await r.release();
        expect(await r.make(r.under().made!)).toEqual({ written: true });
        expect(r.contents.get('01-15.md')).toBe(`## Tasks\n- day ${DAY}\n`);
    });

    it('of weeks: read and made of its day\'s template', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n- day {{date}}\n' }, p => p.dailyNote('2026-11-30'), 'Templates/Daily', 'YYYY-[W]ww-E');
        await r.release();
        const path = r.under().made!;
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: path, heading: 'Tasks' }) }]);
        r.host.create();
        await r.release();
        expect(r.contents.get(path)).toBe('## Tasks\n- [ ] \n- day 2026-11-30\n');
    });
});

describe('the hub opened on none, a day\'s daily note\'s name typed, the note not there', () => {
    it('with the template there: said as the daily note made, and made of its day\'s template', async () => {
        const r = await rig({ [TEMPLATE]: '## Tasks\n- tv-color:: green\n' }, () => null, 'Templates/Daily');
        await r.release();
        r.type('2031-03-04');
        await r.release();
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: '2031-03-04.md', heading: 'Tasks' }) }]);
        expect(r.host.task().cascadeContext).toEqual({ color: 'green' });
        r.host.create();
        await r.release();
        expect(r.contents.get('2031-03-04.md')).toBe('## Tasks\n- tv-color:: green\n- [ ] \n');
    });

    it.each([
        ['no template set', ''],
        ['the template not there', 'Templates/None'],
    ])('with %s: warned of as a new note made, and made empty', async (_, template) => {
        const r = await rig({}, () => null, template);
        await r.release();
        r.type('2031-03-04');
        await r.release();
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'warning', text: t('modal.newTask.toNewNote', { note: '2031-03-04.md', heading: 'Tasks' }) }]);
        r.host.create();
        await r.release();
        expect(r.contents.get('2031-03-04.md')).toBe('## Tasks\n- [ ] \n');
    });
});

describe('the place read again as the vault tells of a change', () => {
    it('a daily note not there made outside: read as the note there is, its heading\'s place and what it gives, and created under it', async () => {
        const r = await rig({}, p => p.dailyNote(DAY));
        await r.release();
        expect(r.under().issues).toEqual([{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }]);
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: NOTE, heading: 'Tasks' }) }]);

        await r.session.app.vault.create(NOTE, '');
        await r.release();
        const file = r.session.app.vault.getAbstractFileByPath(NOTE) as TFile;
        await r.session.app.vault.process(file, () => '## Tasks\n- tv-color:: green\n## Later\n');
        await r.release();

        expect(r.under()).toEqual({ headings: ['Tasks', 'Later'], issues: [], made: null });
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toHead', { note: NOTE, heading: 'Tasks' }) }]);
        expect(r.host.task().cascadeContext).toEqual({ color: 'green' });
        r.host.create();
        await r.release();
        expect(r.contents.get(NOTE)).toBe('## Tasks\n- tv-color:: green\n- [ ] \n## Later\n');
    });

    it('the note named written outside: what it gives read again, what was given kept', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        r.type('other');
        await r.release();
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });

        const file = r.session.app.vault.getAbstractFileByPath('other.md') as TFile;
        await r.session.app.vault.process(file, () => '---\ntv-color: red\n---\n## Tasks\n');
        await r.release();
        expect(r.host.task()).toMatchObject({ file: 'other.md', cascadeContext: { color: 'red' } });
    });

    it('reads nothing again for a change to another note', async () => {
        const r = await rig(VAULT, p => p.dailyNote(DAY));
        await r.release();
        const states = r.fields.state();
        r.told.length = 0;
        const file = r.session.app.vault.getAbstractFileByPath('other.md') as TFile;
        await r.session.app.vault.process(file, () => '## Tasks\n');
        await r.release();
        expect(r.told).toEqual([]);
        expect(r.fields.state()).toEqual(states);
    });
});
