import { describe, it, expect, afterEach, vi } from 'vitest';
import realMoment from 'moment';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { CreatePlaces, type CreatePlace } from '../../../src/services/data/CreatePlaces';
import { NotePlaces, type DestinationAsk, type PlaceFound } from '../../../src/services/data/NotePlaces';
import type { NoteAsk } from '../../../src/services/data/NoteName';
import type { NoteSeed, NoteSpot } from '../../../src/services/persistence/Notes';
import { DEFAULT_SETTINGS } from '../../../src/types';

// A daily note's template is expanded for its day.
vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * What a destination is, read off the vault alone (`NotePlaces.read`): the
 * note the field names, there or to make, and where in it the lines would go.
 */

const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

async function open(files: Record<string, string[]>) {
    const { session } = await openLiveVault(files, s => { live = s; });
    const places = new NotePlaces(session.app, () => DEFAULT_SETTINGS);
    return (note: NoteAsk, spot: NoteSpot = TASKS, folder = 'Inbox') => places.read({ note, spot }, folder);
}

const typed = (text: string): NoteAsk => ({ text, picked: null });

describe('a destination read off the vault', () => {
    it('a note there: its lines, its headings, and the heading of the section one, none or many', async () => {
        const read = await open({ 'Plan.md': ['# Top', '## Tasks', '## Done', '## Done', ''] });

        const one = await read(typed('plan'));
        expect(one).toMatchObject({
            kind: 'existing',
            path: 'Plan.md',
            to: { note: { kind: 'existing', path: 'Plan.md' }, spot: TASKS },
            heading: { kind: 'one' },
            headings: ['Top', 'Tasks', 'Done', 'Done'],
            ignored: false,
        });
        expect(one.kind === 'existing' && one.lines).toEqual(['# Top', '## Tasks', '## Done', '## Done', '']);
        expect(await read(typed('Plan'), { ...TASKS, heading: 'Later' })).toMatchObject({ heading: { kind: 'none' } });
        expect(await read(typed('Plan'), { ...TASKS, heading: 'done' })).toMatchObject({ heading: { kind: 'many', count: 2 } });
    });

    it('the end of a note there: no heading to look up, its headings all the same', async () => {
        const read = await open({ 'Plan.md': ['# Top', '## Tasks', ''] });

        expect(await read(typed('Plan'), 'end')).toMatchObject({
            kind: 'existing',
            to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' },
            heading: null,
            headings: ['Top', 'Tasks'],
        });
    });

    it('a note the index does not read', async () => {
        const read = await open({ 'Plan.md': ['---', 'tv-ignore: true', '---', ''], 'Open.md': [''] });

        expect(await read(typed('Plan'))).toMatchObject({ ignored: true });
        expect(await read(typed('Open'))).toMatchObject({ ignored: false });
    });

    it('a new note by a name: in the folder given, its heading to make, or none at the end', async () => {
        const read = await open({ 'Inbox/x.md': [''] });

        expect(await read(typed('設計'))).toMatchObject({
            kind: 'new',
            by: 'name',
            folderMade: null,
            namesakes: [],
            path: 'Inbox/設計.md',
            to: { note: { kind: 'new', path: 'Inbox/設計.md' }, spot: TASKS },
            heading: { kind: 'none' },
            headings: [],
            ignored: false,
        });
        expect(await read(typed('設計'), 'end')).toMatchObject({ kind: 'new', to: { spot: 'end' }, heading: null });
    });

    it('a new note by a path: the first folder it makes, and the notes by its name in other folders', async () => {
        const read = await open({ 'Projects/old.md': [''], 'a/Plan.md': [''] });

        expect(await read(typed('projects/web/設計'))).toMatchObject({ kind: 'new', by: 'path', folderMade: 'Projects/web', path: 'Projects/web/設計.md' });
        const namesake = await read(typed('b/Plan'));
        expect(namesake.kind === 'new' && namesake.namesakes.map(file => file.path)).toEqual(['a/Plan.md']);
    });

    it('more than one note by the name: which, until one is picked', async () => {
        const read = await open({ 'a/Plan.md': [''], 'b/plan.md': [''] });

        const many = await read(typed('Plan'));
        expect(many.kind === 'ambiguous' && [many.name, many.files.map(f => f.path)]).toEqual(['Plan', ['a/Plan.md', 'b/plan.md']]);
        expect(await read({ text: 'Plan', picked: 'b/plan.md' })).toMatchObject({ kind: 'existing', path: 'b/plan.md' });
    });

    it('a note held as picked that is not there: the new note at its path, not the one its name would make', async () => {
        const read = await open({ 'Daily/old.md': [''], 'Inbox/2031-01-15.md': [''] });

        expect(await read({ text: '2031-01-15', picked: '2031-01-15.md' })).toMatchObject({
            kind: 'new', by: 'path', path: '2031-01-15.md', to: { note: { kind: 'new', path: '2031-01-15.md' } },
        });
        expect(await read({ text: '2031-01-15', picked: 'daily/2031-01-15.md' })).toMatchObject({
            kind: 'new', path: 'daily/2031-01-15.md', to: { note: { kind: 'new', path: 'daily/2031-01-15.md' } },
        });
    });

    it('a name no note can have: why', async () => {
        const read = await open({ 'x.md': [''] });

        expect(await read(typed('a:b'))).toMatchObject({ kind: 'unnamed', why: { ok: false, why: 'chars' } });
        expect(await read(typed('   '))).toMatchObject({ kind: 'unnamed' });
    });
});

describe('a destination read off its fields', () => {
    it('a heading typed names its section at the settings\' level and side; none typed, the note\'s end', async () => {
        const { session } = await openLiveVault({ 'Plan.md': ['## Tasks', ''] }, s => { live = s; });
        const settings = { ...DEFAULT_SETTINGS, taskHeadingLevel: 3, sectionSide: 'end' as const };
        const places = new NotePlaces(session.app, () => settings);

        const empty = (): NoteSeed => ({ kind: 'empty' });
        expect(await places.readPlace({ note: typed('Plan'), heading: ' Log ' }, '', empty))
            .toMatchObject({ to: { spot: { heading: 'Log', level: 3, side: 'end' } }, heading: { kind: 'none' } });
        expect(await places.readPlace({ note: typed('Plan'), heading: '  ' }, '', empty))
            .toMatchObject({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' }, heading: null });
    });
});

describe('a destination read once with what a line put there inherits', () => {
    const DAY = '2031-01-15';
    const EMPTY_SEED = (): NoteSeed => ({ kind: 'empty' });
    /** The daily note of `DAY` made of its template, any other note made empty. */
    const DAILY_SEED = (path: string): NoteSeed => (path === `${DAY}.md` ? { kind: 'daily', date: DAY } : { kind: 'empty' });

    /** The destination read off the fields, and the place to create in it names, over one vault. */
    async function rig(files: Record<string, string[]>, template = '') {
        const { session } = await openLiveVault(files, s => { live = s; });
        // The daily notes as the core plugin's options name them.
        (session.app as unknown as { internalPlugins: unknown }).internalPlugins = {
            getPluginById: (id: string) => (id === 'daily-notes' ? { instance: { options: { format: 'YYYY-MM-DD', folder: '', template } } } : null),
        };
        const places = new NotePlaces(session.app, () => DEFAULT_SETTINGS);
        const create = new CreatePlaces(session.app, session.ops, () => DEFAULT_SETTINGS, (id) => session.index.getTask(id));
        return { session, places, create };
    }

    /** What `ask` reads as, read as a note. */
    async function found(r: Awaited<ReturnType<typeof rig>>, ask: DestinationAsk, seedFor: (path: string) => NoteSeed = EMPTY_SEED): Promise<PlaceFound> {
        const read = await r.places.readPlace(ask, '', seedFor);
        if (read.kind === 'unnamed' || read.kind === 'ambiguous') throw new Error(read.kind);
        return read;
    }

    /**
     * What `read` says a line put where it reads inherits, and from where,
     * checked against what the index reads of a line the write puts in
     * `place` there, the same place to create in.
     */
    async function asWritten(r: Awaited<ReturnType<typeof rig>>, read: PlaceFound, place: (spot: NoteSpot) => CreatePlace): Promise<void> {
        expect((await r.create.create(place(read.to.spot), { line: '- [ ] 書いた' }, { tellRefusal: false })).written).toBe(true);
        const written = r.session.index.getTasks().find(task => task.content === '書いた')!;
        expect(read.inherits).toEqual(written.cascadeContext ?? {});
        expect(read.inheritedFrom).toEqual(written.inheritedFrom);
    }

    const at = (path: string) => (spot: NoteSpot): CreatePlace => ({ kind: 'note', note: { kind: 'path', path }, spot });
    const PLAN = ['---', 'tv-due: "2031-01-20"', '---', '## Work', '- tv-color:: ff0000', '- [ ] 既存', '## Tasks', '- tv-color:: 00ff00', '- [ ] 既存', ''];

    it('under a heading of a note there: what its section gives', async () => {
        const r = await rig({ 'Plan.md': PLAN });
        const read = await found(r, { note: typed('Plan'), heading: 'Tasks' });
        expect(read).toMatchObject({ kind: 'existing', heading: { kind: 'one' }, inherits: { due: '2031-01-20', color: '00ff00' } });
        expect(read.inheritedFrom?.fields.color).toMatchObject({ kind: 'section' });
        await asWritten(r, read, at('Plan.md'));
    });

    it('under a heading the note has not: the frontmatter, in the section the write makes', async () => {
        const r = await rig({ 'Plan.md': PLAN });
        const read = await found(r, { note: typed('Plan'), heading: 'Later' });
        expect(read).toMatchObject({ heading: { kind: 'none' }, inherits: { due: '2031-01-20' } });
        expect(read.inherits.color).toBeUndefined();
        await asWritten(r, read, at('Plan.md'));
    });

    it('at the note\'s end: what the last section gives', async () => {
        const r = await rig({ 'Plan.md': PLAN });
        const read = await found(r, { note: typed('Plan'), heading: '' });
        expect(read).toMatchObject({ heading: null, inherits: { due: '2031-01-20', color: '00ff00' } });
        await asWritten(r, read, at('Plan.md'));
    });

    it('a note not there, made empty: nothing', async () => {
        const r = await rig({ 'Plan.md': PLAN });
        const read = await found(r, { note: typed('New'), heading: 'Tasks' });
        expect(read).toMatchObject({ kind: 'new', seed: 'empty', heading: { kind: 'none' }, headings: [] });
        await asWritten(r, read, at('New.md'));
    });

    it('a note not there, made of the day\'s template: what the template gives, its headings read off it', async () => {
        const r = await rig({ 'Templates/Daily.md': ['# {{title}}', '## Tasks', '- tv-start:: 09:00', ''] }, 'Templates/Daily');
        const daily = (spot: NoteSpot): CreatePlace => ({ kind: 'note', note: { kind: 'daily', date: DAY }, spot });
        const read = await found(r, { note: typed(DAY), heading: 'Tasks' }, DAILY_SEED);
        expect(read).toMatchObject({ kind: 'new', seed: 'daily', heading: { kind: 'one' }, headings: [DAY, 'Tasks'], inherits: { startTime: '09:00' } });

        // The same note read as made empty: nothing of the template.
        const empty = await found(r, { note: typed(DAY), heading: 'Tasks' });
        expect(empty).toMatchObject({ seed: 'empty', heading: { kind: 'none' } });
        expect(empty.inherits).toEqual({});
        expect(empty.inheritedFrom).toBeUndefined();

        // Written as the daily note: what the template gives the line.
        await asWritten(r, read, daily);
    });

    it('a note the index does not read (tv-ignore): nothing', async () => {
        const r = await rig({ 'Plan.md': ['---', 'tv-ignore: true', 'tv-color: ff0000', '---', '## Tasks', ''] });
        const read = await found(r, { note: typed('Plan'), heading: 'Tasks' });
        expect(read).toMatchObject({ kind: 'existing', heading: { kind: 'one' }, ignored: true });
        expect(read.inherits).toEqual({});
        expect(read.inheritedFrom).toBeUndefined();
    });

    it('a heading the note has twice: no one place, and nothing', async () => {
        const r = await rig({ 'Plan.md': ['---', 'tv-color: ff0000', '---', '## Tasks', '## Tasks', ''] });
        const read = await found(r, { note: typed('Plan'), heading: 'Tasks' });
        expect(read).toMatchObject({ kind: 'existing', heading: { kind: 'many', count: 2 }, ignored: false });
        expect(read.inherits).toEqual({});
        expect(read.inheritedFrom).toBeUndefined();
    });

    it('names no note where the fields name none: a name no note can have, or more than one note', async () => {
        const r = await rig({ 'a/Plan.md': [''], 'b/Plan.md': [''] });
        expect(await r.places.readPlace({ note: typed('a:b'), heading: '' }, '', EMPTY_SEED)).toMatchObject({ kind: 'unnamed' });
        expect(await r.places.readPlace({ note: typed('Plan'), heading: '' }, '', EMPTY_SEED)).toMatchObject({ kind: 'ambiguous' });
    });

    it('read at a spot as it is, not as the settings make one of a heading: a note by its path, at another level and side', async () => {
        const r = await rig({ 'Plan.md': ['### Tasks', '- tv-color:: 00ff00', ''] });
        const spot = { heading: 'Tasks', level: 3, side: 'end' } as const;
        const read = await r.places.readPlaceAt({ note: { text: 'Plan', picked: 'Plan.md' }, spot }, '', EMPTY_SEED);
        expect(read).toMatchObject({ kind: 'existing', to: { note: { kind: 'existing', path: 'Plan.md' }, spot }, heading: { kind: 'one' }, inherits: { color: '00ff00' } });
    });
});
