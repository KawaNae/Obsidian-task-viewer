import { describe, it, expect, vi } from 'vitest';
import { TFile } from 'obsidian';
import { t } from '../../../src/i18n';
import { PlaceFields, type PlaceFieldsHost, type PlaceViewState, type VaultChange, type VaultChanges } from '../../../src/modals/place/PlaceFields';
import type { DestinationAsk, NoteDestination, PlaceFound, PlaceRead } from '../../../src/services/data/NotePlaces';

/**
 * The place fields as logic (`PlaceFields`), apart from the DOM: the host
 * answers the destination as told and records what it is told, and the
 * surface records what it was told to show.
 */

const SECTION = { heading: 'Tasks', level: 2, side: 'head' as const };

/** A note the fields name: one there is, `Plan.md` with its section's heading found once, unless `overrides` say otherwise; a new one made empty. */
function place(overrides: Partial<Extract<PlaceFound, { kind: 'existing' }>> | ({ kind: 'new' } & Partial<Extract<PlaceFound, { kind: 'new' }>>) = {}): PlaceFound {
    if (overrides.kind === 'new') {
        const path = overrides.path ?? 'Inbox/A.md';
        const spot = overrides.to?.spot ?? SECTION;
        return {
            by: 'name',
            folderMade: null,
            namesakes: [],
            path,
            to: { note: { kind: 'new', path }, spot },
            heading: spot === 'end' ? null : { kind: 'none' },
            headings: [],
            ignored: false,
            seed: 'empty',
            inherits: {},
            ...overrides,
        };
    }
    const path = overrides.path ?? 'Plan.md';
    return {
        kind: 'existing',
        lines: [],
        path,
        to: { note: { kind: 'existing', path }, spot: SECTION },
        heading: { kind: 'one', heading: { level: 2, text: 'Tasks', line: 0 } as never },
        headings: ['Tasks', 'Done'],
        ignored: false,
        inherits: {},
        ...overrides,
    };
}

/** The existing `Plan.md` with the lines going to `spot`, the heading as looked up there. */
function at(spot: NoteDestination['spot'], heading: PlaceFound['heading']): PlaceFound {
    return place({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot }, heading });
}

const typed = (text: string) => ({ text, picked: null });
const EMPTY: PlaceRead = { kind: 'unnamed', why: { ok: false, why: 'empty', at: 'name' } };
const CHARS: PlaceRead = { kind: 'unnamed', why: { ok: false, why: 'chars', chars: '|', at: 'name' } };

/** A vault's changes the test tells of (`tell`), and whether the fields listen to them. */
function changesOf() {
    const listeners = new Set<(change: VaultChange) => void>();
    const changes: VaultChanges = {
        on: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
    return {
        changes,
        tell: (change: Omit<VaultChange, 'folder'> & { folder?: boolean }) => listeners.forEach(fn => fn({ folder: false, ...change })),
        listening: () => listeners.size,
    };
}

/** Changes of a vault that tells of none. */
const NO_CHANGES: VaultChanges = { on: () => () => { } };

/**
 * Fields on `initial`, the host's readings left to the test to answer, and
 * what the host was told in one list, in the order it was told: `reading`
 * for each time the fields were typed in, and each answer.
 */
function setUp(initial: DestinationAsk = { note: typed(''), heading: 'Tasks' }) {
    const states: PlaceViewState[] = [];
    const asks: { ask: DestinationAsk; answer(read: PlaceRead): Promise<void>; fail(e: Error): Promise<void> }[] = [];
    const told: unknown[] = [];
    const host: PlaceFieldsHost = {
        read: (ask) => new Promise<PlaceRead>((resolve, reject) => {
            const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
            asks.push({
                ask,
                answer: async (read) => { resolve(read); await settle(); },
                fail: async (e) => { reject(e); await settle(); },
            });
        }),
        reading: vi.fn(() => { told.push('reading'); }),
        answered: vi.fn((answer) => { told.push(answer); }),
    };
    const vault = changesOf();
    const fields = new PlaceFields(initial, host, { render: (state) => { states.push(state); } }, vault.changes);
    return {
        fields, asks, host, told, vault,
        state: () => states[states.length - 1],
        /** Answer the last asking of the destination. */
        answer: (read: PlaceRead) => asks[asks.length - 1].answer(read),
    };
}

/** Fields whose destination is answered `read`. */
async function answered(read: PlaceRead, initial?: DestinationAsk) {
    const h = setUp(initial);
    await h.answer(read);
    return h;
}

/** What the fields say of `at`, each text with its tone. */
function says(state: PlaceViewState, at: 'note' | 'heading'): { text: string; tone: string }[] {
    return state.issues.filter(issue => issue.at === at).map(issue => ({ text: issue.text, tone: issue.tone }));
}

describe('opening', () => {
    it('tells the host it is reading the fields it opens on, before it asks, and their answer once it comes', async () => {
        const h = setUp({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });

        expect(h.told).toEqual(['reading']);
        expect(h.asks.map(one => one.ask)).toEqual([{ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' }]);
        expect(h.fields.state()).toEqual({ headings: [], issues: [], made: null });

        await h.answer(place());
        expect(h.told).toEqual(['reading', { kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: SECTION } }) }]);
        expect(h.state().headings).toEqual(['Tasks', 'Done']);
    });

    it('opens on an empty note field saying nothing under it, and answers that it names no note', async () => {
        const h = await answered(EMPTY);

        expect(h.state()).toEqual({ headings: [], issues: [], made: null });
        expect(h.told).toEqual(['reading', EMPTY]);
    });
});

describe('answering', () => {
    it('tells the host it is reading as a field changes, before the answer, then the answer', async () => {
        const h = await answered(EMPTY);
        h.fields.fieldsChanged({ note: typed('Plan'), heading: '' });

        expect(h.told).toEqual(['reading', EMPTY, 'reading']);
        await h.answer(at('end', null));
        expect(h.told.at(-1)).toEqual({ kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' } }) });
    });

    it('read again as the host asks, what the fields hold as they hold it: told as a change is', async () => {
        const h = await answered(place());
        h.fields.fieldsChanged({ note: typed('Plan'), heading: 'Done' });
        await h.answer(place());
        h.fields.readAgain();

        expect(h.asks.map(one => one.ask)).toEqual([
            { note: typed(''), heading: 'Tasks' },
            { note: typed('Plan'), heading: 'Done' },
            { note: typed('Plan'), heading: 'Done' },
        ]);
        expect(h.told.at(-1)).toBe('reading');
        await h.answer(place({ headings: ['Done'] }));
        expect(h.state().headings).toEqual(['Done']);
    });

    it('with no surface, draws nothing and tells the host each answer all the same', async () => {
        const answered = vi.fn();
        let answer: (read: PlaceRead) => void = () => { };
        new PlaceFields({ note: typed('Plan'), heading: '' }, {
            read: () => new Promise<PlaceRead>((resolve) => { answer = resolve; }),
            reading: () => { },
            answered,
        }, null, NO_CHANGES);
        answer(CHARS);
        await vi.waitFor(() => expect(answered).toHaveBeenCalledWith(CHARS));
    });

    it('answers a note, where in it and what a line there inherits, as it was read, a note not made yet too', async () => {
        const there = place({ inherits: { color: 'red' } });
        const section = await answered(there);
        expect(section.host.answered).toHaveBeenLastCalledWith({ kind: 'to', place: there });

        const made = place({ kind: 'new', to: { note: { kind: 'new', path: 'Inbox/A.md' }, spot: 'end' }, seed: 'daily', inherits: { startTime: '09:00' } });
        const end = await answered(made);
        expect(end.host.answered).toHaveBeenLastCalledWith({ kind: 'to', place: made });
    });

    it('answers a note with more than one heading by the name as the note and its spot: the host finds no one place there', async () => {
        const h = await answered(at({ ...SECTION, heading: 'Done' }, { kind: 'many', count: 2 }));

        expect(h.host.answered).toHaveBeenLastCalledWith({ kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: { ...SECTION, heading: 'Done' } } }) });
    });

    it('answers a name no note can have, and more than one note by the name, as they were read', async () => {
        const chars = await answered(CHARS);
        expect(chars.host.answered).toHaveBeenLastCalledWith(CHARS);

        const files = [Object.assign(new TFile(), { path: 'a/本.md' }), Object.assign(new TFile(), { path: 'b/本.md' })];
        const ambiguous: PlaceRead = { kind: 'ambiguous', name: '本', files };
        const many = await answered(ambiguous);
        expect(many.host.answered).toHaveBeenLastCalledWith(ambiguous);
    });

    it('answers only to the last asking: an answer to what the fields held before is not handed on', async () => {
        const h = setUp({ note: typed('A'), heading: 'Tasks' });
        h.fields.fieldsChanged({ note: typed('Plan'), heading: '' });
        expect(h.asks.map(one => one.ask)).toEqual([{ note: typed('A'), heading: 'Tasks' }, { note: typed('Plan'), heading: '' }]);

        await h.asks[1].answer(at('end', null));
        await h.asks[0].answer(place({ kind: 'new' }));

        expect(h.told).toEqual(['reading', 'reading', { kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' } }) }]);
    });

    it('answers that the fields could not be read when the destination\'s read fails, taking back what was said under them', async () => {
        const h = await answered(CHARS);
        expect(h.state().issues).toHaveLength(1);
        h.fields.fieldsChanged({ note: typed('Plan'), heading: '' });
        await h.asks[1].fail(new Error('read'));

        expect(h.told).toEqual(['reading', CHARS, 'reading', { kind: 'unread' }]);
        expect(h.state()).toEqual({ headings: [], issues: [], made: null });
    });

    it('answers that the fields could not be read when the read throws as it is asked', async () => {
        const told: unknown[] = [];
        const host: PlaceFieldsHost = {
            read: () => { throw new Error('read'); },
            reading: () => { told.push('reading'); },
            answered: (answer) => { told.push(answer); },
        };
        new PlaceFields({ note: typed('Plan'), heading: '' }, host, { render: () => { } }, NO_CHANGES);
        await Promise.resolve();
        await Promise.resolve();

        expect(told).toEqual(['reading', { kind: 'unread' }]);
    });

    it('tells nothing of a read that fails once a later asking came: the later one answers', async () => {
        const h = setUp({ note: typed('A'), heading: 'Tasks' });
        h.fields.fieldsChanged({ note: typed('Plan'), heading: '' });
        await h.asks[0].fail(new Error('read'));
        expect(h.told).toEqual(['reading', 'reading']);

        await h.asks[1].answer(at('end', null));
        expect(h.told.at(-1)).toEqual({ kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' } }) });
    });

    it('follows each reading it tells with one answer to what the fields hold then, however their reads end', async () => {
        const h = setUp({ note: typed('A'), heading: 'Tasks' });
        h.fields.fieldsChanged({ note: typed('B'), heading: '' });
        h.fields.fieldsChanged({ note: typed('Plan'), heading: '' });
        await h.asks[2].fail(new Error('read'));
        await h.asks[1].answer(place());
        await h.asks[0].fail(new Error('read'));

        // Three readings told, the last answered once; the two overtaken tell nothing.
        expect(h.told).toEqual(['reading', 'reading', 'reading', { kind: 'unread' }]);
    });

    it('tells nothing, nor draws, once disposed', async () => {
        const h = setUp();
        const before = h.state();
        h.fields.dispose();
        await h.answer(place());

        expect(h.state()).toBe(before);
        expect(h.told).toEqual(['reading']);
    });
});

describe('read again as the vault changes', () => {
    it('reads the note it answered again as it is written, telling the host it is reading first, what the fields hold kept', async () => {
        const h = await answered(place(), { note: typed('Plan'), heading: 'Tasks' });
        h.vault.tell({ kind: 'modify', path: 'Plan.md' });

        expect(h.told).toEqual(['reading', expect.anything(), 'reading']);
        expect(h.asks.map(one => one.ask)).toEqual([{ note: typed('Plan'), heading: 'Tasks' }, { note: typed('Plan'), heading: 'Tasks' }]);
        await h.answer(place({ headings: ['Tasks', 'Done', 'Later'], inherits: { color: 'red' } }));
        expect(h.told.at(-1)).toEqual({ kind: 'to', place: expect.objectContaining({ inherits: { color: 'red' } }) });
        expect(h.state().headings).toEqual(['Tasks', 'Done', 'Later']);
    });

    it('answers the note there once one is made where it answered a note to make, the warning taken back', async () => {
        const made = place({ kind: 'new', path: 'Inbox/A.md' });
        const h = await answered(made, { note: { text: 'A', picked: 'Inbox/A.md' }, heading: 'Tasks' });
        expect(says(h.state(), 'note')).toEqual([{ text: t('modal.newTask.noteNew'), tone: 'warning' }]);

        h.vault.tell({ kind: 'create', path: 'Inbox/A.md' });
        await h.answer(place({ path: 'Inbox/A.md' }));

        expect(h.told.at(-1)).toEqual({ kind: 'to', place: expect.objectContaining({ kind: 'existing', path: 'Inbox/A.md' }) });
        expect(h.state().issues).toEqual([]);
    });

    it('reads again as a note by the name typed is made, removed or renamed in any folder, case aside: the name finds it there', async () => {
        const h = await answered(place({ kind: 'new', path: 'Plan.md' }), { note: typed('plan'), heading: 'Tasks' });
        h.vault.tell({ kind: 'create', path: 'Far/Away/Plan.md' });
        expect(h.asks).toHaveLength(2);
        await h.answer(place({ path: 'Far/Away/Plan.md' }));

        h.vault.tell({ kind: 'delete', path: 'Elsewhere/PLAN.md' });
        expect(h.asks).toHaveLength(3);
        h.vault.tell({ kind: 'rename', path: 'Other.md', oldPath: 'Far/Away/Plan.md' });
        expect(h.asks).toHaveLength(4);
    });

    it('reads again as a note by the name of a note picked, or the end of a path typed, is made', async () => {
        const picked = await answered(place(), { note: { text: 'Plan', picked: 'Work/Plan.md' }, heading: '' });
        picked.vault.tell({ kind: 'create', path: 'Home/Plan.md' });
        expect(picked.asks).toHaveLength(2);

        const byPath = await answered(place({ kind: 'new', by: 'path', path: 'Work/Plan.md' }), { note: typed('Work/Plan.md'), heading: '' });
        byPath.vault.tell({ kind: 'create', path: 'Old/Work/Plan.md' });
        expect(byPath.asks).toHaveLength(2);
    });

    it('reads again as a note by the name the last answer named is changed, the fields typed since', async () => {
        const h = await answered(place({ path: 'Plan.md' }), { note: typed('Plan'), heading: 'Tasks' });
        h.fields.fieldsChanged({ note: typed('Pla'), heading: 'Tasks' });
        h.vault.tell({ kind: 'modify', path: 'Plan.md' });

        expect(h.asks).toHaveLength(3);
        expect(h.asks[2].ask).toEqual({ note: typed('Pla'), heading: 'Tasks' });
    });

    it('reads again as a note by the name typed is written or made while it is read, the last answer naming another note', async () => {
        const h = await answered(place({ path: 'Plan.md' }), { note: typed('Plan'), heading: 'Tasks' });
        h.fields.fieldsChanged({ note: typed('Idea'), heading: 'Tasks' });
        // The read of `Idea` may have read the note before it was written: read it again.
        h.vault.tell({ kind: 'modify', path: 'Work/Idea.md' });
        expect(h.asks).toHaveLength(3);
        h.vault.tell({ kind: 'create', path: 'Idea.md' });
        expect(h.asks).toHaveLength(4);
        expect(h.asks[3].ask).toEqual({ note: typed('Idea'), heading: 'Tasks' });
    });

    it('reads again as one of the notes a name points at goes, or one more comes', async () => {
        const files = [Object.assign(new TFile(), { path: 'a/本.md' }), Object.assign(new TFile(), { path: 'b/本.md' })];
        const h = await answered({ kind: 'ambiguous', name: '本', files }, { note: typed('本'), heading: '' });
        h.vault.tell({ kind: 'delete', path: 'b/本.md' });
        expect(h.asks).toHaveLength(2);
    });

    it('reads again as a folder on the path of the note to make, or holding the note answered, is made, removed or renamed', async () => {
        const made = await answered(place({ kind: 'new', by: 'path', path: 'P/Q/A.md', folderMade: 'P' }), { note: typed('P/Q/A'), heading: '' });
        made.vault.tell({ kind: 'create', path: 'P', folder: true });
        expect(made.asks).toHaveLength(2);
        await made.answer(place({ kind: 'new', by: 'path', path: 'P/Q/A.md', folderMade: 'P/Q' }));
        made.vault.tell({ kind: 'create', path: 'p/q', folder: true });
        expect(made.asks).toHaveLength(3);

        const there = await answered(place({ path: 'Work/Plan.md' }), { note: typed('Plan'), heading: '' });
        there.vault.tell({ kind: 'rename', path: 'Archive', oldPath: 'Work', folder: true });
        expect(there.asks).toHaveLength(2);
    });

    it('reads nothing again for a change to another note, a file that is no note (by the name, with no `.md`), or a folder off the path', async () => {
        const h = await answered(place({ kind: 'new', path: 'Inbox/A.md' }), { note: typed('A'), heading: 'Tasks' });
        h.vault.tell({ kind: 'create', path: 'Inbox/B.md' });
        h.vault.tell({ kind: 'modify', path: 'Plan.md' });
        h.vault.tell({ kind: 'create', path: 'Inbox/A.png' });
        h.vault.tell({ kind: 'create', path: 'Inbox/A' });
        h.vault.tell({ kind: 'rename', path: 'Inbox/AB.md', oldPath: 'Inbox/AA.md' });
        h.vault.tell({ kind: 'create', path: 'Inbox/A', folder: true });
        h.vault.tell({ kind: 'create', path: 'Other', folder: true });

        expect(h.asks).toHaveLength(1);
        expect(h.told).toEqual(['reading', expect.anything()]);
    });

    it('hands on the answer to the last of changes that come one on another alone', async () => {
        const h = await answered(place({ kind: 'new', path: 'Inbox/A.md' }), { note: { text: 'A', picked: 'Inbox/A.md' }, heading: 'Tasks' });
        h.vault.tell({ kind: 'create', path: 'Inbox/A.md' });
        h.vault.tell({ kind: 'modify', path: 'Inbox/A.md' });
        expect(h.told.slice(2)).toEqual(['reading', 'reading']);

        await h.asks[2].answer(place({ path: 'Inbox/A.md', inherits: { color: 'red' } }));
        await h.asks[1].answer(place({ path: 'Inbox/A.md' }));

        expect(h.told.slice(2)).toEqual(['reading', 'reading', { kind: 'to', place: expect.objectContaining({ inherits: { color: 'red' } }) }]);
    });

    it('listens no more once disposed', async () => {
        const h = await answered(place(), { note: typed('Plan'), heading: 'Tasks' });
        expect(h.vault.listening()).toBe(1);
        h.fields.dispose();

        expect(h.vault.listening()).toBe(0);
        h.vault.tell({ kind: 'modify', path: 'Plan.md' });
        expect(h.asks).toHaveLength(1);
    });
});

describe('which note, said under the note field: warnings and errors alone', () => {
    it('the note there is: nothing', async () => {
        const h = await answered(place());

        expect(h.state().issues).toEqual([]);
    });

    it('a note not made yet, by a name or by a path: a warning that it is made, with no path', async () => {
        const made = { text: t('modal.newTask.noteNew'), tone: 'warning' };
        expect(says((await answered(place({ kind: 'new' }))).state(), 'note')).toEqual([made]);
        expect(says((await answered(place({ kind: 'new', by: 'path', path: 'Q/A.md' }))).state(), 'note')).toEqual([made]);
    });

    it('a note made with its folder, and notes by its name in other folders: warnings after the note made', async () => {
        const byPath = place({ kind: 'new', by: 'path', path: 'P/Q/A.md', folderMade: 'P', namesakes: [Object.assign(new TFile(), { path: 'Old/A.md' })] });

        expect(says((await answered(byPath)).state(), 'note')).toEqual([
            { text: t('modal.newTask.noteNew'), tone: 'warning' },
            { text: t('modal.destination.noteFolderMade', { folder: 'P' }), tone: 'warning' },
            { text: t('modal.destination.namesakes', { notes: 'Old/A.md' }), tone: 'warning' },
        ]);
    });

    it('a note the views do not show: a warning, as the line above the create says it', async () => {
        const h = await answered(place({ ignored: true }));

        expect(says(h.state(), 'note')).toEqual([{ text: t('modal.newTask.ignored', { note: 'Plan.md' }), tone: 'warning' }]);
    });

    it('a name no note can have, or more than one note: why, as an error', async () => {
        const chars = await answered(CHARS);
        expect(chars.state().issues).toEqual([{ at: 'note', tone: 'error', text: t('modal.destination.nameChars', { chars: '|' }) }]);

        const files = [Object.assign(new TFile(), { path: 'a/本.md' }), Object.assign(new TFile(), { path: 'b/本.md' })];
        const many = await answered({ kind: 'ambiguous', name: '本', files });
        expect(many.state().issues).toEqual([{ at: 'note', tone: 'error', text: t('modal.noteAmbiguous', { name: '本', count: '2', notes: 'a/本.md, b/本.md' }) }]);
    });

    it('the empty note field: nothing, typed empty again too', async () => {
        const h = await answered(place());
        h.fields.fieldsChanged({ note: typed(''), heading: 'Tasks' });
        await h.answer(EMPTY);

        expect(h.state().issues).toEqual([]);
    });

    it('what was said stays while the fields are read again', async () => {
        const h = await answered(CHARS);
        h.fields.fieldsChanged({ note: typed('Plan'), heading: 'Tasks' });

        expect(h.state().issues).toEqual([{ at: 'note', tone: 'error', text: t('modal.destination.nameChars', { chars: '|' }) }]);
    });
});

describe('the note to make, which the note field\'s first issue says', () => {
    it('its path for a note not there, by a name or by a path', async () => {
        expect((await answered(place({ kind: 'new', path: 'Inbox/A.md' }))).state().made).toBe('Inbox/A.md');
        expect((await answered(place({ kind: 'new', by: 'path', path: 'P/Q/A.md', folderMade: 'P' }))).state().made).toBe('P/Q/A.md');
    });

    it('none for a note there, no note named, more than one, or none read yet', async () => {
        expect((await answered(place())).state().made).toBeNull();
        expect((await answered(EMPTY)).state().made).toBeNull();
        expect((await answered(CHARS)).state().made).toBeNull();
        const files = [Object.assign(new TFile(), { path: 'a/本.md' }), Object.assign(new TFile(), { path: 'b/本.md' })];
        expect((await answered({ kind: 'ambiguous', name: '本', files })).state().made).toBeNull();
        expect(setUp().fields.state().made).toBeNull();
    });

    it('kept while the fields are read again, as what is said under them is', async () => {
        const h = await answered(place({ kind: 'new', path: 'Inbox/A.md' }));
        h.fields.fieldsChanged({ note: typed('Plan'), heading: 'Tasks' });
        expect(h.fields.state().made).toBe('Inbox/A.md');
        await h.answer(place());
        expect(h.state().made).toBeNull();
    });
});

describe('where in the note, said under the heading field: errors alone', () => {
    const heading = async (read: PlaceRead) => says((await answered(read)).state(), 'heading');

    it('a section there is, a heading made, the note\'s end, a new note: nothing', async () => {
        expect(await heading(place())).toEqual([]);
        expect(await heading(at({ ...SECTION, heading: 'Later' }, { kind: 'none' }))).toEqual([]);
        expect(await heading(at('end', null))).toEqual([]);
        expect(await heading(place({ kind: 'new' }))).toEqual([]);
    });

    it('a note not there, made of lines with headings: none offered, nor anything said of them or of whether the views read it', async () => {
        const made = place({ kind: 'new', seed: 'daily', headings: ['Tasks', 'Tasks'], heading: { kind: 'many', count: 2 }, ignored: true });
        const h = await answered(made);

        expect(h.state()).toEqual({ headings: [], issues: [{ at: 'note', tone: 'warning', text: t('modal.newTask.noteNew') }], made: 'Inbox/A.md' });
    });

    it('more than one heading by the name: why there is no one place, as the line above the create says it', async () => {
        expect(await heading(at({ ...SECTION, heading: 'Done' }, { kind: 'many', count: 2 })))
            .toEqual([{ text: t('modal.newTask.headings', { note: 'Plan.md', heading: 'Done', count: '2' }), tone: 'error' }]);
    });
});
