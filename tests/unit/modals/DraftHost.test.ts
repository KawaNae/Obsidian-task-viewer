import { describe, it, expect, vi, beforeEach } from 'vitest';
import realMoment from 'moment';
import { Notice } from '../mocks/obsidian';
import { DraftHost, noPlaceIssues, placeIssues, placeText, unmetItems } from '../../../src/modals/hub/DraftHost';
import type { FilterCondition, FilterGroup, FilterItem, FilterState } from '../../../src/services/filter/FilterTypes';
import { unmetOf } from '../../../src/services/filter/FilterUnmet';
import { toDisplayTask } from '../../../src/services/display/DisplayTaskConverter';
import { IssueBoard } from '../../../src/modals/form/FormIssue';
import { FakeEl, asEl } from '../helpers/fakeDom';
import { makeTask } from '../helpers/makeTask';
import { testContext } from '../helpers/filterContext';
import type { HubForm } from '../../../src/modals/hub/HubHost';
import { CreatePlaces, type CreatePlace, type PlaceFacts } from '../../../src/services/data/CreatePlaces';
import type { NoteDestination, NoteRead, PlaceAnswer, PlaceFound, PlaceRead } from '../../../src/services/data/NotePlaces';
import type { NoteSpot } from '../../../src/services/persistence/Notes';
import type { HeadingLookup } from '../../../src/services/persistence/utils/Placement';
import { inheritanceAt, type Inheritance } from '../../../src/services/data/Inheritance';
import { DestinationText } from '../../../src/modals/noteops/DestinationText';
import type { IndexRefusal } from '../../../src/services/core/RefusalClause';
import { refusalNotice } from '../../../src/services/core/RefusalClause';
import type { NewRow } from '../../../src/services/persistence/NewRow';
import { refusalText, type WriteAnswer } from '../../../src/services/operations/WriteAnswer';
import type { FormIssue } from '../../../src/modals/form/FormIssue';
import { DEFAULT_SETTINGS } from '../../../src/types/Settings';
import { t } from '../../../src/i18n';
import { byKey } from '../helpers/properties';

// A daily note's path is its day as the daily notes' format names it.
vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * The host of a hub on a task not written yet. It opens on a place, or on
 * none for the user to choose, and the place fields move it: each answer
 * naming a note is a place by the place it opened on (`fromDestination`),
 * put where the answer read it unless it is the place already, and a place
 * in a note it opens on is the fields' first answer; an answer naming none leaves it
 * on no place, saying why, with no create, as an answer that they could not
 * be read does. A create is under way from the press until it is written
 * or not: asked while the fields or the place are being read, the fields
 * are shut, it reads as creating, and it is asked of the form again once
 * they answer where it can go, or ends unwritten, why said, where it
 * cannot. What the fields hand on is
 * put over the draft at once and written nowhere; the card and the fields
 * are drawn again once the field handing it on is done. A place under a row
 * is asked once the hub has opened, any place again after a write refused,
 * and only the last answer is taken. A create is offered once the place has answered
 * and the task can go there; it writes the draft's row once, with no notice,
 * shuts the fields while it is under way, closes the hub once written, and
 * says why above the create and asks the place again once refused. A close
 * asked for meanwhile waits for it; a refusal after the hub closed otherwise
 * is told by a notice.
 */

const PLACE: CreatePlace = { kind: 'note', note: { kind: 'daily', date: '2031-01-15' }, spot: { heading: 'Tasks', level: 2, side: 'head' } };
const SECTION = { heading: 'Tasks', level: 2, side: 'head' as const };

/** What a read finds of a note and where in it: what the place fields answer, and what the place is read again as. */
type Found = Partial<{ path: string; spot: NoteSpot; note: 'existing' | 'new'; seed: 'daily' | 'empty'; heading: HeadingLookup | null; ignored: boolean } & Inheritance>;

/** The daily note there as a read finds it under its heading, a line there inheriting nothing, unless `over` says otherwise; `note: 'new'` one not there, made of `seed`. */
function daily({ path = '2031-01-15.md', spot = SECTION, note = 'existing', seed = 'daily', ...rest }: Found = {}): PlaceFound {
    const read = { path, to: { note: { kind: note, path }, spot }, heading: { kind: 'none' } as HeadingLookup | null, headings: [], ignored: false, inherits: {}, ...rest };
    return note === 'new'
        ? { kind: 'new', by: 'path', folderMade: null, namesakes: [], seed, ...read }
        : { kind: 'existing', lines: [], ...read };
}

/** What a line under Tasks inherits of a note whose frontmatter gives `fields`, as the reader says it. */
const fromFrontmatter = (fields: string[]): Inheritance =>
    inheritanceAt(['---', ...fields, '---', '## Tasks', ''], SECTION, DEFAULT_SETTINGS, '2031-01-15.md');

const REFUSED: IndexRefusal = { file: '2031-01-15.md', reason: { kind: 'changed' }, subject: '2031-01-15.md' };

/** A few microtasks: an answer handed in is taken, and what it starts has run. */
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

/** The places' own reckoning of a note's path and of an answer's place: the daily notes as their settings default. */
const REAL = new CreatePlaces({ internalPlugins: { getPluginById: () => null } } as never, {} as never, () => DEFAULT_SETTINGS, () => undefined);

/**
 * A host on a place (none: the user chooses) whose answers the test gives, a
 * form and a panel that record what they are told. Opened on a place in a
 * note, the place fields are reading it, and the first answer is theirs;
 * every other answer is to the last asking of the place the host made: under
 * a row (`facts`), or read again after a refusal (`readPlace`).
 */
function rig(seed: ConstructorParameters<typeof DraftHost>[1] = {}, place: CreatePlace | null = PLACE, { settings = DEFAULT_SETTINGS, unit = '\t' } = {}) {
    const answers: ((read: PlaceFacts | PlaceRead) => void)[] = [];
    const writes: ((answer: WriteAnswer) => void)[] = [];
    const rows: NewRow[] = [];
    const told: string[] = [];
    const places = {
        noteOf: vi.fn((at: CreatePlace) => REAL.noteOf(at)),
        fromDestination: vi.fn((to: NoteDestination, openedOn?: CreatePlace) => REAL.fromDestination(to, openedOn)),
        facts: vi.fn((_at: CreatePlace) => new Promise<PlaceFacts>(resolve => { answers.push(resolve as (read: PlaceFacts | PlaceRead) => void); })),
        create: vi.fn((_place: CreatePlace, row: NewRow, _opts: unknown) => {
            rows.push(row);
            return new Promise<WriteAnswer>(resolve => { writes.push(resolve); });
        }),
    };
    const readPlace = vi.fn((_at: CreatePlace) => new Promise<PlaceRead>(resolve => { answers.push(resolve as (read: PlaceFacts | PlaceRead) => void); }));
    const host = new DraftHost(place, seed, { places, readPlace, settings: () => settings, indentUnit: () => unit });
    const form: HubForm & { said: (string | null)[]; place: (readonly FormIssue<never>[])[]; put: (string | null)[] } = {
        said: [],
        place: [],
        put: [],
        refresh: vi.fn(() => { told.push('form'); }),
        showShut: vi.fn(() => { told.push(`shut:${host.shut() !== null}`); }),
        sayPut(refusal) { this.put.push(refusal); },
        sayWrite(refusal) { this.said.push(refusal); },
        sayPlace(issues) { this.place.push(issues); },
        sayFilter: () => { },
        meet: () => { },
        showDraft: vi.fn(() => { told.push(`draft:${host.canCreate()}:${host.creating()}`); }),
        // The form's create, its fields all saved: it asks the host's.
        write: vi.fn(() => { host.create(); }),
        putTyped: vi.fn(() => true),
        saveTyped: vi.fn(),
        // Told with whether the fields are open and whether a create may be asked then.
        notWritten: vi.fn(() => { told.push(`unwritten:${host.shut() === null}:${host.canCreate()}`); }),
        edited: vi.fn(),
        focusPlace: vi.fn(),
    };
    const panel = { redrawPreview: vi.fn(() => { told.push('card'); }), close: vi.fn() };
    // As the panel builds the hub: the place fields are built, and reading, before the host is attached.
    let opening = false;
    host.bind(form);
    return {
        host, form, panel, places, readPlace, rows, told,
        open: () => {
            opening = place?.kind === 'note';
            if (opening) host.reading();
            host.attach(panel);
        },
        answer: async (read: PlaceFacts | PlaceRead = daily()) => {
            if (opening) {
                opening = false;
                host.answered({ kind: 'to', place: read as PlaceFound });
            } else {
                answers.at(-1)!(read);
            }
            await settle();
        },
        answerAt: async (at: number, read: PlaceFacts | PlaceRead) => { answers[at](read); await settle(); },
        write: async (answer: WriteAnswer) => { writes.at(-1)!(answer); await settle(); },
    };
}

/** The place fields' answer naming a note: the daily note there, unless `over` says otherwise. */
const to = (over: Found = {}): PlaceAnswer => ({ kind: 'to', place: daily(over) });
const EMPTY: PlaceAnswer = { kind: 'unnamed', why: { ok: false, why: 'empty', at: 'name' } };
const CHARS: Extract<NoteRead, { kind: 'unnamed' }> = { kind: 'unnamed', why: { ok: false, why: 'chars', chars: '?', at: 'name' } };
const AMBIGUOUS: Extract<NoteRead, { kind: 'ambiguous' }> = { kind: 'ambiguous', name: 'n', files: [{ path: 'a/n.md' }, { path: 'b/n.md' }] as never };
const OTHER: CreatePlace = { kind: 'note', note: { kind: 'path', path: 'other.md' }, spot: SECTION };
const UNREAD: PlaceAnswer = { kind: 'unread' };
const CHILD: CreatePlace = { kind: 'childOf', taskId: 'parent' };
const UNDER: PlaceFacts = { kind: 'childOf', parent: '親', path: 'f/n.md', under: 'Work', inherits: {} };
/** What is said above the create while the place could not be read. */
const UNREAD_SAID = [{ at: 'form', tone: 'error', text: t('modal.newTask.unread') }];

beforeEach(() => { Notice.messages.length = 0; });

describe('DraftHost', () => {
    it('reads nothing of a place in a note as it opens: the place fields\' first answer is the place', async () => {
        const r = rig();
        r.open();
        await r.answer();
        expect(r.places.facts).not.toHaveBeenCalled();
        expect(r.readPlace).not.toHaveBeenCalled();
        expect(r.host.canCreate()).toBe(true);
    });

    it('asks a place under a row once the hub has opened, and once only', async () => {
        const r = rig({}, CHILD);
        expect(r.places.facts).not.toHaveBeenCalled();
        r.open();
        expect(r.places.facts).toHaveBeenCalledTimes(1);
        expect(r.places.facts).toHaveBeenLastCalledWith(CHILD);
        await r.answer(UNDER);
        expect(r.places.facts).toHaveBeenCalledTimes(1);
        expect(r.host.canCreate()).toBe(true);
    });

    it('offers no create until the place has answered, and then says where the task goes', async () => {
        const r = rig();
        r.open();
        expect(r.host.canCreate()).toBe(false);
        r.host.create();
        expect(r.places.create).not.toHaveBeenCalled();

        await r.answer();
        expect(r.host.canCreate()).toBe(true);
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toMade', { note: '2031-01-15.md', heading: 'Tasks' }) }]);
        expect(r.told).toContain('draft:true:false');
    });

    it('offers no create where the task has no one place: the heading twice, the row gone', async () => {
        for (const [place, read] of [[PLACE, daily({ heading: { kind: 'many', count: 2 } })], [CHILD, { kind: 'gone', inherits: {} }]] as const) {
            const r = rig({}, place);
            r.open();
            await r.answer(read);
            expect(r.host.canCreate()).toBe(false);
            expect(r.form.place.at(-1)?.[0].tone).toBe('error');
            r.host.create();
            expect(r.places.create).not.toHaveBeenCalled();
        }
    });

    it('warns of a note the views do not read, and creates there all the same', async () => {
        const r = rig();
        r.open();
        await r.answer(daily({ ignored: true }));
        expect(r.form.place.at(-1)).toContainEqual({ at: 'form', tone: 'warning', text: t('modal.newTask.ignored', { note: '2031-01-15.md' }) });
        expect(r.host.canCreate()).toBe(true);
    });

    it('puts the draft in the place as it answers: what it inherits, and from where, its own values kept', async () => {
        const r = rig({ startTime: '10:00' });
        r.open();
        void r.host.put({ content: '打った名前' });
        await settle();
        const inheritance = fromFrontmatter(['tv-start: 2031-01-10', 'tv-color: red']);
        await r.answer(daily(inheritance));

        expect(r.host.task()).toMatchObject({ content: '打った名前', startTime: '10:00', file: '2031-01-15.md' });
        expect(r.host.task().cascadeContext).toEqual({ startDate: '2031-01-10', color: 'red' });
        expect(r.host.task().inheritedFrom).toEqual(inheritance.inheritedFrom);
        expect(r.host.task().inheritedFrom?.fields.color).toMatchObject({ kind: 'frontmatter' });
        expect(r.told.slice(-3)).toEqual(['form', 'draft:true:false', 'card']);
    });

    it('takes only the answer to the last asking', async () => {
        const r = rig();
        r.open();
        await r.answer();
        // Refused, and moved before the place answers again: the fields' answer is taken at once.
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        expect(r.readPlace).toHaveBeenCalledTimes(1);
        r.host.answered(to({ path: 'other.md', inherits: { color: 'blue' } }));
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });

        // The asking again after the refusal answers late: not taken over the fields' answer.
        await r.answerAt(0, daily({ inherits: { color: 'red' } }));
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        expect(r.host.task().file).toBe('other.md');
    });

    it('puts what is handed on over the draft at once, writes nothing, and draws it once the field is done', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.told.length = 0;

        const taken = r.host.put({ content: '電話 #仕事' });
        expect(r.host.task().content).toBe('電話 #仕事');
        expect(r.host.task().tags).toEqual(['仕事']);
        expect(r.told).toEqual([]);
        expect(await taken).toBe(true);
        await settle();
        expect(r.told).toEqual(['card', 'form']);
        expect(r.places.create).not.toHaveBeenCalled();
    });

    it('draws what is put at once when asked, and the draw put off for it then draws nothing; with nothing put, draws nothing', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.told.length = 0;

        r.host.drawNow();
        expect(r.told).toEqual([]);
        void r.host.put({ content: '電話' });
        void r.host.put({ content: '電話 #仕事' });
        r.host.drawNow();
        expect(r.told).toEqual(['card', 'form']);
        await settle();
        expect(r.told).toEqual(['card', 'form']);
    });

    it('writes the draft\'s line and property lines once, with no notice, and closes once it is written', async () => {
        const r = rig({ startDate: '2031-01-15', startTime: '10:00' });
        r.open();
        await r.answer();
        void r.host.put({ content: '電話', color: 'red' });
        r.host.create();
        r.host.create();

        expect(r.places.create).toHaveBeenCalledTimes(1);
        expect(r.places.create.mock.calls[0][0]).toEqual(PLACE);
        expect(r.places.create.mock.calls[0][2]).toEqual({ tellRefusal: false });
        expect(r.rows[0].line).toBe('- [ ] 電話 @2031-01-15T10:00');
        expect(r.rows[0].children).toEqual(['\t- tv-color:: red']);

        await r.write({ written: true });
        expect(r.panel.close).toHaveBeenCalledTimes(1);
        expect(Notice.messages).toEqual([]);
    });

    it('shuts the fields while a create is under way, takes nothing handed on then, and waits a close for it', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.told.length = 0;
        r.host.create();

        expect(r.host.shut()).toEqual({ reach: 'form', why: t('modal.newTask.formShut') });
        expect(r.host.creating()).toBe(true);
        expect(r.host.canCreate()).toBe(false);
        expect(r.told).toEqual(['shut:true', 'draft:false:true']);
        expect(await r.host.put({ content: '後から' })).toBe(false);
        expect(r.host.task().content).toBe('');

        const closing = r.host.closing();
        expect(closing).toBeInstanceOf(Promise);
        await r.write({ written: true });
        expect(await closing).toBe('close');
    });

    it('stays open over a write refused, says why at the form\'s end once, opens the fields, and asks the place again', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        const closing = r.host.closing();
        await r.write({ written: false, refused: REFUSED });

        expect(await closing).toBe('stay');
        expect(r.panel.close).not.toHaveBeenCalled();
        expect(r.form.said).toEqual([null, refusalText(REFUSED)]);
        expect(Notice.messages).toEqual([]);
        expect(r.host.shut()).toBeNull();
        expect(r.readPlace).toHaveBeenCalledTimes(1);
        expect(r.readPlace).toHaveBeenLastCalledWith(PLACE);
        await r.answer();
        expect(r.host.canCreate()).toBe(true);

        // Asked again, the last refusal is taken back.
        r.host.create();
        expect(r.form.said.at(-1)).toBeNull();
    });

    it('waits a create asked while the place is asked again after a refusal for its answer', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        r.host.create();
        expect(r.places.create).toHaveBeenCalledTimes(1);
        await r.answer();
        expect(r.places.create).toHaveBeenCalledTimes(2);
    });

    it('tells a refusal that comes after the hub closed by a notice', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        r.host.dispose();
        await r.write({ written: false, refused: REFUSED });

        expect(Notice.messages).toEqual([refusalNotice(REFUSED)]);
        expect(r.form.said).toEqual([null]);
        expect(r.panel.close).not.toHaveBeenCalled();
    });

    it('says it was given something only while a write would write other than the task as it opened', async () => {
        const r = rig({ startDate: '2031-01-15' });
        r.open();
        await r.answer();
        expect(r.host.changed()).toBe(false);

        void r.host.put({ content: '打った' });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ content: '' });
        expect(r.host.changed()).toBe(false);

        void r.host.put({ color: 'red' });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ color: undefined });
        expect(r.host.changed()).toBe(false);

        // What the place answers it inherits is not anything given.
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        await r.answer(daily({ inherits: { color: 'blue' } }));
        expect(r.host.changed()).toBe(false);
    });

    it('says it was given nothing once a style given is taken back, one said to be none among them', async () => {
        const r = rig();
        r.open();
        await r.answer();
        void r.host.put({ linestyle: 'dashed', mask: null });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ linestyle: undefined, mask: undefined });
        expect(r.host.changed()).toBe(false);
    });

    it('says it was given nothing once a property given is taken back', async () => {
        const r = rig({ content: '会議' });
        r.open();
        await r.answer();
        void r.host.put({ properties: byKey({ owner: { type: 'text', text: 'me', spelling: 'me' } }) });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ properties: {} });
        expect(r.host.changed()).toBe(false);
    });

    it('says it was given nothing once a tag given is taken back, the name\'s own tags aside', async () => {
        const r = rig({ content: '会議 #work' });
        r.open();
        await r.answer();
        void r.host.put({ tags: ['work', 'plan'] });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ tags: ['work'] });
        expect(r.host.changed()).toBe(false);
    });

    it('says it was given something while a child line says other than it opened with, as many lines as before', async () => {
        const r = rig({ content: '会議', color: 'red' });
        r.open();
        await r.answer();
        expect(r.host.changed()).toBe(false);
        void r.host.put({ color: 'blue' });
        expect(r.host.changed()).toBe(true);
        void r.host.put({ color: 'red' });
        expect(r.host.changed()).toBe(false);
    });

    it('has no row to open', () => {
        expect(rig().host.openSource).toBeNull();
    });
});

describe('DraftHost holding the task as its lines', () => {
    it('reads a date block typed in the name as the start, gone from the name, as a written line reads it', async () => {
        const r = rig();
        r.open();
        await r.answer();
        expect(r.host.put({ content: '会議 @2031-01-20T10:00' })).toBe(true);
        expect(r.host.task()).toMatchObject({ content: '会議', startDate: '2031-01-20', startTime: '10:00' });
        r.host.create();
        expect(r.rows[0]).toEqual({ line: '- [ ] 会議 @2031-01-20T10:00' });
    });

    it('writes the property lines in the order the fields gave them', async () => {
        const r = rig({ content: '順' });
        r.open();
        await r.answer();
        void r.host.put({ properties: byKey({ area: { type: 'text', text: 'lab', spelling: 'lab' } }) });
        void r.host.put({ tags: ['plan'] });
        void r.host.put({ color: 'red' });
        r.host.create();
        expect(r.rows[0]).toEqual({ line: '- [ ] 順', children: ['\t- area:: lab', '\t- tags:: #plan', '\t- tv-color:: red'] });
    });

    it('writes the property lines a level of the vault\'s unit under the line: spaces where it indents with spaces', async () => {
        const r = rig({ content: '空白', color: 'red' }, PLACE, { unit: '    ' });
        r.open();
        await r.answer();
        r.host.create();
        expect(r.rows[0]).toEqual({ line: '- [ ] 空白', children: ['    - tv-color:: red'] });
    });

    it('reads the name as a name where the settings read Day Planner\'s and Tasks\' notations: the name and the date fields take', async () => {
        const settings = { ...DEFAULT_SETTINGS, enableDayPlanner: true, enableTasksPlugin: true };
        const r = rig({}, PLACE, { settings });
        r.open();
        await r.answer();
        expect(r.host.put({ content: '10:00 - 11:00 会議' })).toBe(true);
        expect(r.host.task()).toMatchObject({ content: '10:00 - 11:00 会議', parserId: 'tv-inline' });
        expect(r.host.task().isReadOnly).toBeFalsy();
        expect(r.host.put({ startDate: '2031-01-20' })).toBe(true);
        expect(r.host.put({ content: '会議 📅 2031-01-21' })).toBe(true);
        expect(r.host.task()).toMatchObject({ content: '会議 📅 2031-01-21', startDate: '2031-01-20', parserId: 'tv-inline' });
        expect(r.host.task().due).toBeUndefined();
        r.host.create();
        expect(r.rows[0]).toEqual({ line: '- [ ] 会議 📅 2031-01-21 @2031-01-20' });
    });

    it('keeps its lines as the place moves and as the place is read again: what it inherits alone changes', async () => {
        const r = rig({ content: '会議', color: 'red' });
        r.open();
        await r.answer();
        const own = r.host.task();
        r.host.answered(to({ path: 'other.md', inherits: { startDate: '2031-02-01' } }));
        expect(r.host.task()).toMatchObject({ content: own.content, color: 'red', file: 'other.md', cascadeContext: { startDate: '2031-02-01' } });
        r.host.reading();
        r.host.answered(to({ path: 'other.md', inherits: { startDate: '2031-02-02', color: 'blue' } }));
        expect(r.host.task()).toMatchObject({ content: own.content, color: 'red', cascadeContext: { startDate: '2031-02-02', color: 'blue' } });
        expect(r.host.changed()).toBe(true);
        r.host.create();
        expect(r.rows[0]).toEqual({ line: '- [ ] 会議', children: ['\t- tv-color:: red'] });
    });

    it('refuses a value holding a line break, which no line holds: why said under the field, the field shows the draft\'s value again, the draft as it was', async () => {
        const r = rig({ content: '会議' });
        r.open();
        await r.answer();
        for (const updates of [{ content: '会議\n次' }, { properties: byKey({ memo: { type: 'text', text: 'a\rb', spelling: 'a\rb' } }) }]) {
            expect(r.host.put(updates)).toBe('dropped');
            expect(r.form.put.at(-1)).toBe(refusalText(null));
            expect(r.host.task().content).toBe('会議');
            expect(r.host.changed()).toBe(false);
        }
        expect(r.host.put({ content: '電話' })).toBe(true);
        expect(r.form.put.at(-1)).toBeNull();
    });

    it('draws the card from its own rows: the task, by its name, where the place puts it', async () => {
        const r = rig({ content: '会議' });
        r.open();
        await r.answer(daily({ inherits: { color: 'red' } }));
        const rows = r.host.cardRows();
        expect(rows(r.host.task().id)).toMatchObject({ content: '会議', file: '2031-01-15.md', cascadeContext: { color: 'red' } });
        expect(rows('other')).toBeUndefined();
    });
});

describe('DraftHost moved by the place fields', () => {
    it('opened on no place asks nothing, says to choose a note, and offers no create', async () => {
        const r = rig({}, null);
        r.open();
        await settle();

        expect(r.places.facts).not.toHaveBeenCalled();
        expect(r.readPlace).not.toHaveBeenCalled();
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'warning', text: t('modal.newTask.noNote') }]);
        expect(r.host.canCreate()).toBe(false);
        expect(r.host.task().file).toBe('');
        r.host.create();
        expect(r.places.create).not.toHaveBeenCalled();
    });

    it('moves the draft to the note an answer names, as the answer read it, reading nothing more, and creates there', async () => {
        const r = rig({ startTime: '10:00' });
        r.open();
        await r.answer();
        r.told.length = 0;

        r.host.answered(to({ path: 'other.md', inherits: { color: 'red' } }));
        expect(r.places.fromDestination).toHaveBeenLastCalledWith({ note: { kind: 'existing', path: 'other.md' }, spot: SECTION }, PLACE);
        expect(r.readPlace).not.toHaveBeenCalled();

        expect(r.host.task()).toMatchObject({ file: 'other.md', startTime: '10:00', cascadeContext: { color: 'red' } });
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toMade', { note: 'other.md', heading: 'Tasks' }) }]);
        expect(r.told).toEqual(['form', 'draft:true:false', 'card']);
        r.host.create();
        expect(r.places.create.mock.calls[0][0]).toEqual(OTHER);
    });

    it('takes each answer by the place it opened on: the daily note\'s path, after another note, is the daily note again', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.answered(to({ path: 'other.md' }));
        r.host.answered(to({ spot: 'end', heading: null }));

        expect(r.places.fromDestination.mock.calls.map(([, openedOn]) => openedOn)).toEqual([PLACE, PLACE, PLACE]);
        r.host.create();
        expect(r.places.create.mock.calls[0][0]).toEqual({ ...PLACE, spot: 'end' });
    });

    it('takes an answer naming the place it is in, read already, as the note read again: what it inherits and what is said above the create change', async () => {
        const r = rig();
        r.open();
        await r.answer(daily({ note: 'new', inherits: { color: 'red' } }));
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toNew', { note: '2031-01-15.md', heading: 'Tasks' }) }]);
        r.told.length = 0;
        r.host.reading();
        r.host.answered(to({ inherits: { color: 'blue' } }));

        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        expect(r.form.place.at(-1)).toEqual([{ at: 'form', tone: 'info', text: t('modal.newTask.toMade', { note: '2031-01-15.md', heading: 'Tasks' }) }]);
        expect(r.told).toEqual(['form', 'draft:true:false', 'card']);
        expect(r.readPlace).not.toHaveBeenCalled();
        r.host.create();
        expect(r.places.create.mock.calls[0][0]).toEqual(PLACE);
    });

    it('keeps why a create was refused as an answer naming the place it is in comes: that was of this place', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        await r.answer(daily());
        const said = r.form.said.length;
        r.host.reading();
        r.host.answered(to({ inherits: { color: 'blue' } }));

        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
        expect(r.form.said).toHaveLength(said);
        expect(r.form.said.at(-1)).toBe(refusalText(REFUSED));
    });

    it('takes the fields\' answer naming the place it is in while the place is read again, the asking under way taken no more', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        r.host.reading();
        r.host.answered(to({ inherits: { color: 'blue' } }));
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });

        await r.answer(daily({ inherits: { color: 'red' } }));
        expect(r.host.task().cascadeContext).toEqual({ color: 'blue' });
    });

    it('takes back why a create was refused once it moves', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        expect(r.form.said.at(-1)).toBe(refusalText(REFUSED));

        r.host.answered(to({ path: 'other.md' }));
        expect(r.form.said.at(-1)).toBeNull();
    });

    it('is on no place once an answer names no note, saying why, with no create', async () => {
        for (const [answer, issues] of [
            [EMPTY, [{ at: 'form', tone: 'warning', text: t('modal.newTask.noNote') }]],
            [CHARS, [{ at: 'form', tone: 'error', text: DestinationText.unnamed(CHARS) }]],
            [AMBIGUOUS, [{ at: 'form', tone: 'error', text: DestinationText.ambiguous(AMBIGUOUS) }]],
        ] as const) {
            const r = rig();
            r.open();
            await r.answer();
            r.told.length = 0;
            r.host.answered(answer);

            expect(r.form.place.at(-1)).toEqual(issues);
            expect(r.host.canCreate()).toBe(false);
            expect(r.host.task().file).toBe('');
            expect(r.told).toEqual(['form', 'draft:false:false', 'card']);
        }
    });

    it('inherits nothing once an answer names no note or the fields could not be read, its own values kept', async () => {
        for (const answer of [EMPTY, CHARS, AMBIGUOUS, UNREAD]) {
            const r = rig({ startTime: '10:00' });
            r.open();
            await r.answer(daily(fromFrontmatter(['tv-color: red'])));
            expect(r.host.task().cascadeContext).toEqual({ color: 'red' });
            r.host.answered(answer);

            expect(r.host.task()).toMatchObject({ file: '', startTime: '10:00' });
            expect(r.host.task().cascadeContext).toBeUndefined();
            expect(r.host.task().inheritedFrom).toBeUndefined();
        }
    });

    it('takes no answer to an asking made before it moved to no place', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        r.host.answered(EMPTY);
        await r.answer();
        expect(r.host.canCreate()).toBe(false);
        expect(r.host.task().file).toBe('');
    });

    it('offers no create where a place under a row could not be read, saying so', async () => {
        const r = rig({}, CHILD);
        r.places.facts.mockImplementationOnce(() => Promise.reject(new Error('unreadable')));
        r.open();
        await settle();

        expect(r.host.canCreate()).toBe(false);
        expect(r.form.place.at(-1)).toEqual(UNREAD_SAID);
        expect(r.told.slice(-3)).toEqual(['form', 'draft:false:false', 'card']);
        r.host.create();
        expect(r.places.create).not.toHaveBeenCalled();
    });

    it('keeps the create offered while the fields are read, and a create asked then is under way from the press: the fields shut, read as creating', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        expect(r.host.canCreate()).toBe(true);
        r.told.length = 0;
        r.host.create();

        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.host.creating()).toBe(true);
        expect(r.host.canCreate()).toBe(false);
        expect(r.host.shut()).toEqual({ reach: 'form', why: t('modal.newTask.formShut') });
        expect(r.told).toEqual(['shut:true', 'draft:false:true']);
        expect(await r.host.put({ content: '後から' })).toBe(false);
        r.host.create();

        r.host.answered(to({ path: 'other.md' }));
        expect(r.form.write).toHaveBeenCalledTimes(1);
        expect(r.places.create).toHaveBeenCalledTimes(1);
        expect(r.places.create.mock.calls[0][0]).toEqual(OTHER);
        expect(r.rows[0].line.trimEnd()).toBe('- [ ]');
        expect(r.host.creating()).toBe(true);
    });

    it('waits a close asked while a create waits for a read for that create: written, it closes', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        const closing = r.host.closing();
        expect(closing).toBeInstanceOf(Promise);

        r.host.answered(to());
        await r.write({ written: true });
        expect(await closing).toBe('close');
    });

    it('waits a close asked while a create waits for a read for that create: not written, it stays', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        const closing = r.host.closing();

        r.host.answered(EMPTY);
        expect(await closing).toBe('stay');
    });

    it('ends a create that waited unwritten, the fields open, where the form finds a field it cannot create with under the place now', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        // The form's second look finds a date the place's inherits now break: it asks no create.
        vi.mocked(r.form.write).mockImplementationOnce(() => { r.told.push(`form create:${r.host.shut() !== null}`); });
        r.told.length = 0;
        r.host.answered(to());

        expect(r.form.write).toHaveBeenCalledTimes(1);
        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.host.creating()).toBe(false);
        expect(r.host.shut()).toBeNull();
        // The place as answered is drawn first; the fields open before the form looks, so its focus can go to the field.
        expect(r.told).toEqual(['form', 'draft:false:true', 'card', 'shut:false', 'form create:false', 'draft:true:false']);
    });

    it('makes a create that waited once the fields answer the place it is in', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.answered(to());
        expect(r.places.create).toHaveBeenCalledTimes(1);
        expect(r.places.create.mock.calls[0][0]).toEqual(PLACE);
    });

    it('ends a create that waited unwritten, the fields open, where the answer says the task cannot go, why said above it', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.answered(to({ path: 'other.md', heading: { kind: 'many', count: 2 } }));

        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.form.write).not.toHaveBeenCalled();
        expect(r.host.creating()).toBe(false);
        expect(r.host.shut()).toBeNull();
        expect(r.told.slice(-2)).toEqual(['draft:false:false', 'unwritten:true:false']);
        expect(r.form.place.at(-1)?.[0].tone).toBe('error');
    });

    it('ends a create that waited unwritten once an answer names no note, why said above it', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.answered(EMPTY);

        expect(r.host.creating()).toBe(false);
        expect(r.host.shut()).toBeNull();
        expect(r.form.place.at(-1)).toEqual(noPlaceIssues(EMPTY as Extract<PlaceAnswer, { kind: 'unnamed' }>));
        r.host.reading();
        r.host.answered(to({ path: 'other.md' }));
        expect(r.host.canCreate()).toBe(true);
        expect(r.places.create).not.toHaveBeenCalled();
    });

    it('is on no place once the fields could not be read, saying so, and ends a create that waited for them unwritten', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.answered(UNREAD);

        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.host.creating()).toBe(false);
        expect(r.host.shut()).toBeNull();
        expect(r.host.canCreate()).toBe(false);
        expect(r.form.place.at(-1)).toEqual(UNREAD_SAID);
        expect(r.host.task().file).toBe('');

        // Typed again, the place they answer is taken.
        r.host.reading();
        r.host.answered(to());
        expect(r.host.canCreate()).toBe(true);
        expect(r.host.task().file).toBe('2031-01-15.md');
    });

    it('keeps the place as last read, the create offered, where asking it again after a refusal fails', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        r.readPlace.mockImplementationOnce(() => Promise.reject(new Error('unreadable')));
        const said = r.form.place.length;
        await r.write({ written: false, refused: REFUSED });

        expect(r.host.canCreate()).toBe(true);
        expect(r.form.place).toHaveLength(said);
        expect(r.host.task().file).toBe('2031-01-15.md');
        // The create was drawn offered as the refusal opened the fields, and stays so.
        expect(r.told.slice(-2)).toEqual(['draft:true:false', 'unwritten:true:true']);
    });

    it('keeps the place as last read, the create offered, where asking it again after a refusal names no one note', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        const said = r.form.place.length;
        await r.write({ written: false, refused: REFUSED });
        await r.answer(AMBIGUOUS);

        expect(r.host.canCreate()).toBe(true);
        expect(r.form.place).toHaveLength(said);
        expect(r.host.task().file).toBe('2031-01-15.md');
    });

    it('ends a create that waited for the place asked again after a refusal unwritten once that asking fails, saying so above it', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        let fail = (_e: Error) => { };
        r.readPlace.mockImplementationOnce(() => new Promise<PlaceRead>((_resolve, reject) => { fail = reject; }));
        await r.write({ written: false, refused: REFUSED });
        r.host.create();
        expect(r.host.creating()).toBe(true);
        const said = r.form.place.length;
        r.told.length = 0;
        fail(new Error('unreadable'));
        await settle();

        expect(r.places.create).toHaveBeenCalledTimes(1);
        expect(r.host.creating()).toBe(false);
        expect(r.form.said.at(-1)).toBe(t('modal.newTask.unread'));
        expect(r.host.canCreate()).toBe(true);
        // The fields open, the create is drawn offered, and what is said of the place stays as last read.
        expect(r.told).toEqual(['shut:false', 'draft:true:false', 'unwritten:true:true']);
        expect(r.form.place).toHaveLength(said);
    });

    it('offers the create at once where it comes back from no place to a place the answer read', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.answered(EMPTY);
        expect(r.host.canCreate()).toBe(false);
        r.host.answered(to({ inherits: { color: 'red' } }));

        expect(r.host.canCreate()).toBe(true);
        expect(r.host.task().cascadeContext).toEqual({ color: 'red' });
    });

    it('writes nothing for a create that waited once the hub has closed', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.dispose();
        r.host.answered(to());
        expect(r.places.create).not.toHaveBeenCalled();
        expect(r.host.creating()).toBe(false);
    });

    it('takes no reading nor answer while a create is under way, nor once the hub has closed', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        r.host.reading();
        r.host.answered(to({ path: 'other.md' }));
        expect(r.places.fromDestination).toHaveBeenCalledTimes(1);
        await r.write({ written: false, refused: REFUSED });
        await r.answer();
        r.host.create();
        expect(r.places.create).toHaveBeenCalledTimes(2);
        expect(r.places.create.mock.calls[1][0]).toEqual(PLACE);

        const closed = rig();
        closed.open();
        await closed.answer();
        closed.host.dispose();
        closed.host.answered(to({ path: 'other.md' }));
        expect(closed.places.fromDestination).toHaveBeenCalledTimes(1);
        expect(closed.host.task().file).toBe('2031-01-15.md');
    });

    it('says it was given something while it is moved from the place it opened on, and not once moved back', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.answered(to({ path: 'other.md' }));
        expect(r.host.changed()).toBe(true);
        r.host.answered(EMPTY);
        expect(r.host.changed()).toBe(true);
        r.host.answered(to());
        expect(r.host.changed()).toBe(false);

        const none = rig({}, null);
        none.open();
        none.host.answered(EMPTY);
        expect(none.host.changed()).toBe(false);
        none.host.answered(to({ path: 'other.md' }));
        expect(none.host.changed()).toBe(true);
        none.host.answered(CHARS);
        expect(none.host.changed()).toBe(false);
    });
});

describe('DraftHost under a row', () => {
    it('shows nothing of the place until it is read, and then the parent\'s note, the heading it stands under, and the parent', async () => {
        const r = rig({}, CHILD);
        r.open();
        expect(r.host.shown()).toBeNull();
        await r.answer(UNDER);
        expect(r.host.shown()).toEqual({ note: 'f/n.md', heading: 'Work', parent: '親' });
    });

    it('shows a parent above the note\'s first heading as under none', async () => {
        const r = rig({}, CHILD);
        r.open();
        await r.answer({ ...UNDER, under: null });
        expect(r.host.shown()).toEqual({ note: 'f/n.md', heading: null, parent: '親' });
    });

    it('shows nothing once the parent is gone, nor where the place could not be read', async () => {
        const gone = rig({}, CHILD);
        gone.open();
        await gone.answer({ kind: 'gone', inherits: {} });
        expect(gone.host.shown()).toBeNull();

        const unread = rig({}, CHILD);
        unread.places.facts.mockImplementationOnce(() => Promise.reject(new Error('unreadable')));
        unread.open();
        await settle();
        expect(unread.host.shown()).toBeNull();
    });

    it('shows nothing of a place in a note', async () => {
        const r = rig();
        r.open();
        await r.answer();
        expect(r.host.shown()).toBeNull();
    });
});

describe('DraftHost, a create ending unwritten', () => {
    /** What the form was told of a create ended unwritten, as it was told: whether the fields were open, and whether a create could be asked. */
    const ends = (r: ReturnType<typeof rig>) => r.told.filter(one => one.startsWith('unwritten:'));

    it('tells the form once, the fields open and the place read, where a create that waited cannot go: the heading twice', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        r.host.answered(to({ path: 'other.md', heading: { kind: 'many', count: 2 } }));

        expect(ends(r)).toEqual(['unwritten:true:false']);
        // Told last: after the fields opened and the create was drawn.
        expect(r.told.slice(-3)).toEqual(['shut:false', 'draft:false:false', 'unwritten:true:false']);
    });

    it('tells the form once where a create that waited ends on an answer naming no note, a name no note can have, more than one note, or fields that could not be read', async () => {
        for (const answer of [EMPTY, CHARS, AMBIGUOUS, UNREAD]) {
            const r = rig();
            r.open();
            await r.answer();
            r.host.reading();
            r.host.create();
            r.host.answered(answer);

            expect(ends(r)).toEqual(['unwritten:true:false']);
        }
    });

    it('tells the form nothing where a create that waited is asked of the form again and the form finds a field to fix', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.reading();
        r.host.create();
        vi.mocked(r.form.write).mockImplementationOnce(() => { });
        r.host.answered(to());

        expect(r.host.creating()).toBe(false);
        expect(r.form.notWritten).not.toHaveBeenCalled();
    });

    it('tells the form once a refused create\'s place has been asked again, not before, a create offered still', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        expect(ends(r)).toEqual([]);

        await r.answer();
        expect(ends(r)).toEqual(['unwritten:true:true']);
        expect(r.told.at(-1)).toBe('unwritten:true:true');
    });

    it('tells the form once a refused create\'s place, asked again, says the task cannot go there now', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        await r.answer(daily({ heading: { kind: 'many', count: 2 } }));

        expect(ends(r)).toEqual(['unwritten:true:false']);
    });

    it('tells the form once a refused create\'s place could not be asked again, a create offered still', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        r.readPlace.mockImplementationOnce(() => Promise.reject(new Error('unreadable')));
        await r.write({ written: false, refused: REFUSED });

        expect(ends(r)).toEqual(['unwritten:true:true']);
    });

    it('tells the form once a refused create\'s place has been asked again and the fields typed meanwhile have answered', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        r.host.reading();
        await r.answer();
        expect(ends(r)).toEqual([]);

        r.host.answered(to());
        expect(ends(r)).toEqual(['unwritten:true:true']);
    });

    it('under a row, tells the form once the parent is found gone as a refused create\'s place is asked again', async () => {
        const r = rig({}, CHILD);
        r.open();
        await r.answer(UNDER);
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        expect(ends(r)).toEqual([]);
        await r.answer({ kind: 'gone', inherits: {} });

        expect(ends(r)).toEqual(['unwritten:true:false']);
    });

    it('tells the form only of the create pressed again while a refused create\'s place is asked again', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.create();
        await r.write({ written: false, refused: REFUSED });
        r.host.create();
        await r.answer();
        expect(r.places.create).toHaveBeenCalledTimes(2);
        expect(ends(r)).toEqual([]);

        await r.write({ written: false, refused: REFUSED });
        await r.answer();
        expect(ends(r)).toEqual(['unwritten:true:true']);
    });

    it('tells the form nothing of a create written, nor of one ended once the hub has closed', async () => {
        const written = rig();
        written.open();
        await written.answer();
        written.host.create();
        await written.write({ written: true });
        expect(written.form.notWritten).not.toHaveBeenCalled();

        const closedAsked = rig();
        closedAsked.open();
        await closedAsked.answer();
        closedAsked.host.create();
        await closedAsked.write({ written: false, refused: REFUSED });
        closedAsked.host.dispose();
        await closedAsked.answer();
        expect(closedAsked.form.notWritten).not.toHaveBeenCalled();

        const closedWaiting = rig();
        closedWaiting.open();
        await closedWaiting.answer();
        closedWaiting.host.reading();
        closedWaiting.host.create();
        closedWaiting.host.dispose();
        closedWaiting.host.answered(EMPTY);
        expect(closedWaiting.form.notWritten).not.toHaveBeenCalled();
    });

    it('tells the form nothing of a place read with no create ended', async () => {
        const r = rig();
        r.open();
        await r.answer();
        r.host.answered(to({ path: 'other.md', heading: { kind: 'many', count: 2 } }));
        r.host.answered(EMPTY);

        expect(r.form.notWritten).not.toHaveBeenCalled();
    });
});

describe('noPlaceIssues', () => {
    it('asks for a note while the field is empty, and says why one cannot be named otherwise', () => {
        expect(noPlaceIssues(EMPTY as Extract<PlaceAnswer, { kind: 'unnamed' }>)).toEqual([{ at: 'form', tone: 'warning', text: t('modal.newTask.noNote') }]);
        expect(noPlaceIssues(CHARS)).toEqual([{ at: 'form', tone: 'error', text: DestinationText.unnamed(CHARS) }]);
        expect(noPlaceIssues(AMBIGUOUS)).toEqual([{ at: 'form', tone: 'error', text: DestinationText.ambiguous(AMBIGUOUS) }]);
        expect(noPlaceIssues({ kind: 'unread' })).toEqual(UNREAD_SAID);
    });
});

describe('placeIssues', () => {
    it('says where the line goes, and warns of a note the views do not read', () => {
        expect(placeIssues(daily({ ignored: true }))).toEqual([
            { at: 'form', tone: 'info', text: t('modal.newTask.toMade', { note: '2031-01-15.md', heading: 'Tasks' }) },
            { at: 'form', tone: 'warning', text: t('modal.newTask.ignored', { note: '2031-01-15.md' }) },
        ]);
    });
});

describe('placeText', () => {
    it('says each place by where the line goes', () => {
        const vars = { note: '2031-01-15.md', heading: 'Tasks' };
        expect(placeText(daily({ note: 'new', heading: { kind: 'one', heading: {} as never } }))).toEqual({ text: t('modal.newTask.toNew', vars), tone: 'info' });
        expect(placeText(daily({ heading: { kind: 'one', heading: {} as never } }))).toEqual({ text: t('modal.newTask.toHead', vars), tone: 'info' });
        expect(placeText(daily({ heading: { kind: 'one', heading: {} as never }, spot: { ...SECTION, side: 'end' } }))).toEqual({ text: t('modal.newTask.toEnd', vars), tone: 'info' });
        expect(placeText(daily())).toEqual({ text: t('modal.newTask.toMade', vars), tone: 'info' });
        expect(placeText(daily({ heading: { kind: 'many', count: 2 } }))).toEqual({ text: t('modal.newTask.headings', { ...vars, count: '2' }), tone: 'error' });
        expect(placeText({ kind: 'childOf', parent: '親', path: 'n.md', under: null, inherits: {} })).toEqual({ text: t('modal.newTask.toChild', { parent: '親' }), tone: 'info' });
        expect(placeText({ kind: 'gone', inherits: {} })).toEqual({ text: t('modal.newTask.gone'), tone: 'error' });
    });

    it('says the end of a note, and a note made for the line: empty as a warning, as the day\'s daily note as any place', () => {
        const note = { note: 'n.md' };
        const at = (over: Found) => placeText(daily({ path: 'n.md', seed: 'empty', ...over }));
        expect(at({ spot: 'end', heading: null })).toEqual({ text: t('modal.newTask.toNoteEnd', note), tone: 'info' });
        expect(at({ spot: 'end', heading: null, note: 'new' })).toEqual({ text: t('modal.newTask.toNewNoteEnd', note), tone: 'warning' });
        expect(at({ spot: 'end', heading: null, note: 'new', seed: 'daily' })).toEqual({ text: t('modal.newTask.toNewEnd', note), tone: 'info' });
        expect(at({ note: 'new' })).toEqual({ text: t('modal.newTask.toNewNote', { ...note, heading: 'Tasks' }), tone: 'warning' });
    });
});

describe('unmetItems', () => {
    const c = (tag: string): FilterCondition => ({ property: 'tag', operator: 'includes', value: [tag] });
    const words = { words: (condition: FilterCondition) => (condition.property === 'tag' ? (condition.value ?? []).join() : '') };
    it('lists a condition by its sentence, keyed by where it stands, a choice under "One of the following", a branch of more than one condition under "All of the following"', () => {
        expect(unmetItems([
            { kind: 'condition', condition: c('a'), at: [0] },
            { kind: 'anyOf', branches: [[{ kind: 'condition', condition: c('b'), at: [1, 0] }], [{ kind: 'condition', condition: c('c'), at: [1, 1, 0] }, { kind: 'condition', condition: c('d'), at: [1, 1, 1] }]] },
        ], words)).toEqual([
            { text: 'a', key: '0' },
            {
                text: t('modal.newTask.unmet.anyOf'),
                list: [{ text: 'b', key: '1.0' }, { text: t('modal.newTask.unmet.allOf'), list: [{ text: 'c', key: '1.1.0' }, { text: 'd', key: '1.1.1' }] }],
            },
        ]);
    });

    describe('keeps the focus of a button gone on the next condition\'s, as the headings and the conditions before it go', () => {
        const or = (...filters: FilterItem[]): FilterGroup => ({ filters, logic: 'or' });
        const and = (...filters: FilterItem[]): FilterGroup => ({ filters, logic: 'and' });
        /** The items of what a task of `tags` does not meet of `filter`, drawn by a board whose drawer puts the focus on the create once none is after it. */
        function board(filter: FilterState) {
            const formEl = new FakeEl();
            const gone: string[] = [];
            const issues = new IssueBoard<never>({ field: () => null, form: asEl(formEl), gone: () => gone.push('create') });
            const press = () => () => { };
            const say = (...tags: string[]) => issues.set('filter', [{
                at: 'form', tone: 'warning', text: 'not shown',
                list: unmetItems(unmetOf(toDisplayTask(makeTask({ id: 't', tags }), 0, () => undefined), filter, testContext()), words, press),
            }]);
            const button = (text: string) => formEl.findAll('tv-form__issue-press').find(b => b.text === text)!;
            const focused = () => (formEl.ownerDocument.activeElement as unknown as FakeEl | null)?.text;
            return { say, button, focused, gone };
        }

        it('of two choices, the first met: the second choice\'s first condition', () => {
            const b = board(and(or(c('a'), c('b')), or(c('c'), c('d'))));
            b.say();
            b.button('a').focus();
            b.say('a');
            expect(b.focused()).toBe('c');
            expect(b.gone).toEqual([]);
        });

        it('of a branch of two conditions, the first met: the other of the branch, not the next branch', () => {
            const b = board(or(and(c('a'), c('b')), c('c')));
            b.say();
            b.button('a').focus();
            b.say('a');
            expect(b.focused()).toBe('b');
            expect(b.gone).toEqual([]);
        });
    });
});
