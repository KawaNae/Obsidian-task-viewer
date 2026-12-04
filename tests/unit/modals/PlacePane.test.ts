import { describe, it, expect, vi, afterEach } from 'vitest';
import { t } from '../../../src/i18n';
import { TFolder } from 'obsidian';
import { PlacePane, vaultChanges, type PlacePaneOptions } from '../../../src/modals/place/PlacePane';
import type { PlaceFieldsHost, VaultChange } from '../../../src/modals/place/PlaceFields';
import { DestinationField } from '../../../src/modals/noteops/DestinationField';
import type { DestinationAsk, PlaceRead } from '../../../src/services/data/NotePlaces';
import { refusalText, type WriteAnswer } from '../../../src/services/operations/WriteAnswer';
import type { IndexRefusal } from '../../../src/services/core/RefusalClause';
import { FakeEl, asEl } from '../helpers/fakeDom';
import { menuSpy } from '../helpers/menuSpy';

const { noteSuggests } = vi.hoisted(() => ({ noteSuggests: [] as { selectSuggestion(value: unknown, evt: Event): void }[] }));
// The note field's list of candidates, each kept to pick from as Obsidian's list does.
vi.mock('../../../src/suggest/NoteSuggest', async (importOriginal) => {
    const mod = await importOriginal<typeof import('../../../src/suggest/NoteSuggest')>();
    return {
        ...mod,
        NoteSuggest: class extends mod.NoteSuggest {
            constructor(...args: ConstructorParameters<typeof mod.NoteSuggest>) {
                super(...args);
                noteSuggests.push(this);
            }
        },
    };
});

/**
 * The place's fields of a hub on a task not written yet (`PlacePane`), a
 * group of the form's basic tab:
 * its fields as they open, what is typed in them and an Enter reaching its
 * logic (`PlaceFields`), what the logic says drawn under them, the focus it
 * answers (the first field an error is said under, else the note field),
 * and its fields shut and opened with the form's. The host answers at once, as the vault does in `vault`.
 */

const app = { vault: { on: () => ({}), offref: () => { } }, fileManager: { getNewFileParent: () => ({ path: '/' }) }, keymap: { pushScope: () => { }, popScope: () => { } }, scope: {} } as never;

const PLAN: Extract<PlaceRead, { kind: 'existing' }> = {
    kind: 'existing',
    lines: [],
    path: 'Plan.md',
    to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' },
    heading: null,
    headings: [],
    ignored: false,
    inherits: {},
};

const EMPTY: PlaceRead = { kind: 'unnamed', why: { ok: false, why: 'empty', at: 'name' } };

/**
 * The vault as the fields name it: nothing in an empty note field, `Plan.md`
 * for `Plan`, at the end of it or under the heading named, its headings
 * `Tasks` and `Done` (and `Twice`, twice), no note for a name with a `?`,
 * and a note not made yet for any other name.
 */
function vault(ask: DestinationAsk): PlaceRead {
    if (ask.note.text === '') return EMPTY;
    if (ask.note.text.includes('?')) return { kind: 'unnamed', why: { ok: false, why: 'chars', chars: '?', at: 'name' } };
    const spot = ask.heading === '' ? 'end' as const : { heading: ask.heading, level: 2, side: 'head' as const };
    if (ask.note.text !== 'Plan') {
        const path = `${ask.note.text}.md`;
        return { kind: 'new', by: 'name', folderMade: null, namesakes: [], path, to: { note: { kind: 'new', path }, spot }, heading: spot === 'end' ? null : { kind: 'none' }, headings: [], ignored: false, seed: 'empty', inherits: {} };
    }
    const heading = spot === 'end' ? null
        : spot.heading === 'Twice' ? { kind: 'many' as const, count: 2 }
        : { kind: 'one' as const, heading: { level: 2, text: spot.heading, line: 0 } as never };
    return { ...PLAN, to: { note: { kind: 'existing', path: 'Plan.md' }, spot }, heading, headings: ['Tasks', 'Done'] };
}

function setUp(initial: DestinationAsk = { note: { text: '', picked: null }, heading: 'Tasks' }, opts: Pick<PlacePaneOptions, 'says' | 'onEnter' | 'make'> = {}) {
    const el = new FakeEl('tv-tabs__pane');
    const told: unknown[] = [];
    const asked: DestinationAsk[] = [];
    const host: PlaceFieldsHost = {
        read: async (ask) => { asked.push(ask); return vault(ask); },
        reading: () => { told.push('reading'); },
        answered: (answer) => { told.push(answer); },
    };
    const menus = menuSpy();
    const pane = new PlacePane(app, asEl(el), { initial, host, menus: menus.presenter as never, ...opts });
    const placeholder = (text: string) => withAttr(el, 'placeholder', text)!;
    return {
        el, pane, told, asked,
        note: () => placeholder(t('modal.notePlaceholder')),
        heading: () => placeholder(t('modal.destination.headingEmpty')),
        /** The fields' …, the note's and the heading's. */
        menuButtons: () => el.findAll('tv-form__menu-button'),
        /** Pick the item titled `title` of the menu the … `at` opens. */
        pick: (at: number, title: string) => {
            el.findAll('tv-form__menu-button')[at].press();
            menus.last()!.items.find(item => item.title === title)!.click!();
        },
        menus,
        /** What is said under the note field's row, and under the heading's. */
        says: () => el.findAll('tv-form__says--row').map(row => row.lines()),
    };
}

/** The first element under `el` whose attribute `name` is `value`. */
function withAttr(el: FakeEl, name: string, value: string): FakeEl | null {
    for (const child of el.children) {
        if (child.attrs.get(name) === value) return child;
        const deeper = withAttr(child, name, value);
        if (deeper) return deeper;
    }
    return null;
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

afterEach(() => {
    vi.restoreAllMocks();
    noteSuggests.length = 0;
});

describe('PlacePane', () => {
    it('builds the note and heading fields as one group at the end of what it is given, on the form\'s shared pieces, with no title nor buttons', () => {
        const h = setUp();

        expect(h.el.children.map(child => [...child.classes].join(' '))).toEqual(['tv-form__group task-hub__place']);
        expect(h.el.children[0].findAll('tv-form__row')).toHaveLength(2);
        expect(h.el.find('tv-form__title')).toBeNull();
        expect(h.el.find('tv-form__buttons')).toBeNull();
    });

    it('opens its fields on the values given, and reads what they show', async () => {
        const h = setUp({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        await settle();

        expect([h.note().value, h.heading().value]).toEqual(['Plan', 'Tasks']);
        expect(h.asked).toEqual([{ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' }]);
        expect(h.told).toEqual(['reading', { kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } } }) }]);
    });

    it('reads again as a field is typed in, telling the host it is reading before the answer', async () => {
        const h = setUp();
        await settle();
        h.note().type('Plan');
        expect(h.told.at(-1)).toBe('reading');
        await settle();
        h.heading().type('');
        await settle();

        expect(h.asked).toEqual([
            { note: { text: '', picked: null }, heading: 'Tasks' },
            { note: { text: 'Plan', picked: null }, heading: 'Tasks' },
            { note: { text: 'Plan', picked: null }, heading: '' },
        ]);
        expect(h.told.at(-1)).toEqual({ kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' } }) });
    });

    it('reads again as a field\'s Clear value empties it, telling the host it is reading first', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        await settle();
        h.told.length = 0;
        h.pick(0, t('modal.hub.clearValue'));

        expect(h.told).toEqual(['reading']);
        await settle();
        expect(h.told).toEqual(['reading', EMPTY]);
    });

    it('reads again as a note is picked from the note field\'s list, telling the host it is reading first', async () => {
        const h = setUp();
        await settle();
        h.told.length = 0;
        noteSuggests[0].selectSuggestion({ kind: 'unresolved', linkpath: 'Plan' }, new Event('click'));

        expect(h.told).toEqual(['reading']);
        await settle();
        expect(h.asked.at(-1)).toEqual({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        expect(h.told).toEqual(['reading', { kind: 'to', place: expect.objectContaining({ to: { note: { kind: 'existing', path: 'Plan.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } } }) }]);
    });

    it('does nothing on Enter in a field: what they name is told as it is typed', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: '' });
        await settle();
        const before = [...h.told];
        h.note().enter();
        h.heading().enter();
        await settle();

        expect(h.told).toEqual(before);
        expect(h.says()).toEqual([[], []]);
    });

    it('says under each field what the logic says, nothing for a note there is', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        await settle();
        expect(h.says()).toEqual([[], []]);

        h.note().type('Idea');
        await settle();
        expect(h.says()).toEqual([[`warning: ${t('modal.newTask.noteNew')}`], []]);
    });

    it('offers the heading field the headings of the note named', async () => {
        const offered = vi.spyOn(DestinationField.prototype, 'offerHeadings');
        setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        await settle();

        expect(offered).toHaveBeenLastCalledWith(['Tasks', 'Done']);
    });

    it('answers the focus for its first field on the note field, the caret after its text', () => {
        const h = setUp();
        const focus = h.pane.focus();

        expect(focus?.selection).toBe('end');
        expect(focus?.to as unknown).toBe(h.note());
    });

    it('answers the focus on the first field an error is said under: the note\'s, then the heading\'s', async () => {
        const h = setUp({ note: { text: 'a?b', picked: null }, heading: 'Twice' });
        await settle();
        expect(h.pane.focus()?.to as unknown).toBe(h.note());

        h.note().type('Plan');
        await settle();
        expect(h.says()[1]).toHaveLength(1);
        const focus = h.pane.focus();
        expect(focus?.to as unknown).toBe(h.heading());
        expect(focus?.selection).toBe('end');
    });

    it('answers the focus on the note field where nothing said under the fields is an error', async () => {
        const h = setUp({ note: { text: 'Idea', picked: null }, heading: 'Tasks' });
        await settle();
        expect(h.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`]);
        expect(h.pane.focus()?.to as unknown).toBe(h.note());
    });

    it('shuts its fields and their … with the form\'s, and opens them again', () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        h.pane.setEnabled(false);
        expect([h.note().disabled, h.heading().disabled]).toEqual([true, true]);
        expect(h.menuButtons().map(button => button.disabled)).toEqual([true, true]);

        h.pane.setEnabled(true);
        expect([h.note().disabled, h.heading().disabled]).toEqual([false, false]);
        expect(h.menuButtons().map(button => button.disabled)).toEqual([false, false]);
    });

    it('offers on the note field the same items however the note it names is read, and copies its text', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        const titles = () => {
            h.menuButtons()[0].press();
            return h.menus.last()!.items.map(item => item.title);
        };
        const items = [t('modal.hub.copyValue'), t('modal.hub.clearValue')];
        expect(titles()).toEqual(items);
        await settle();
        expect(titles()).toEqual(items);
        const written: string[] = [];
        vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { written.push(text); } } });
        try {
            h.pick(0, t('modal.hub.copyValue'));
            // A note to be made, and one being read.
            h.note().type('Ideas');
            expect(titles()).toEqual(items);
            h.pick(0, t('modal.hub.copyValue'));
            await settle();
            expect(titles()).toEqual(items);
            expect(written).toEqual(['Plan', 'Ideas']);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('tells nothing once disposed', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: '' });
        h.pane.dispose();
        await settle();

        expect(h.told).toEqual(['reading']);
    });
});

describe('PlacePane offering to make the note it names before the task', () => {
    /** A pane whose fields name `Idea.md`, not there, and whose makes the test answers. */
    async function making() {
        const answers: ((answer: WriteAnswer) => void)[] = [];
        const make = vi.fn((_path: string) => new Promise<WriteAnswer>(resolve => { answers.push(resolve); }));
        const h = setUp({ note: { text: 'Idea', picked: null }, heading: 'Tasks' }, { make });
        await settle();
        const button = () => h.el.find('tv-form__issue-action');
        return { ...h, make, button, answer: async (answer: WriteAnswer) => { answers.at(-1)!(answer); await settle(); } };
    }
    const REFUSED: IndexRefusal = { file: 'Idea.md', reason: { kind: 'failed' }, subject: 'Idea.md' };

    it('offers it after the note field\'s first issue, which says the note is made, and nowhere else', async () => {
        const h = await making();
        expect(h.says()).toEqual([[`warning: ${t('modal.newTask.noteNew')}`], []]);
        expect(h.el.findAll('tv-form__issue-action')).toHaveLength(1);
        expect(h.button()?.text).toBe(t('modal.destination.makeNow'));
        expect(h.button()?.disabled).toBe(false);
    });

    it('offers none for a note there, nor without a way to make one', async () => {
        const there = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { make: vi.fn() });
        await settle();
        expect(there.el.find('tv-form__issue-action')).toBeNull();

        const none = setUp({ note: { text: 'Idea', picked: null }, heading: 'Tasks' });
        await settle();
        expect(none.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`]);
        expect(none.el.find('tv-form__issue-action')).toBeNull();
    });

    it('pressed, makes the note it says once, creating and not pressed again until the fields name another', async () => {
        const h = await making();
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.make).toHaveBeenCalledTimes(1);
        expect(h.make).toHaveBeenLastCalledWith('Idea.md');
        expect(h.button()?.text).toBe(t('modal.destination.making'));
        expect(h.button()?.attrs.get('aria-disabled')).toBe('true');
        expect(h.button()?.disabled).toBe(false);
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.make).toHaveBeenCalledTimes(1);

        const asked = h.asked.length;
        await h.answer({ written: true });
        // Made: read again, should the vault tell of nothing; still creating until the fields answer otherwise.
        expect(h.asked.length).toBe(asked + 1);
        expect(h.button()?.text).toBe(t('modal.destination.making'));
    });

    it('not made: why under the note field, an error, the button to press again; taken back as the field is typed in', async () => {
        const h = await making();
        h.button()!.dispatchEvent(new Event('click'));
        await h.answer({ written: false, refused: REFUSED });

        expect(h.says()[0]).toEqual([
            `warning: ${t('modal.newTask.noteNew')}`,
            `error: ${t('modal.destination.notMade')} ${refusalText(REFUSED)}`,
        ]);
        expect(h.button()?.text).toBe(t('modal.destination.makeNow'));
        expect(h.button()?.disabled).toBe(false);
        expect(h.button()?.attrs.has('aria-disabled')).toBe(false);

        h.note().type('Idea2');
        await settle();
        expect(h.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`]);
    });

    it('not made, why taken back as it is pressed again', async () => {
        const h = await making();
        h.button()!.dispatchEvent(new Event('click'));
        await h.answer({ written: false, refused: null });
        expect(h.says()[0]).toHaveLength(2);
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`]);
        expect(h.make).toHaveBeenCalledTimes(2);
    });

    it('cannot be pressed while the fields are shut', async () => {
        const h = await making();
        h.pane.setEnabled(false);
        expect(h.button()?.disabled).toBe(true);
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.make).not.toHaveBeenCalled();
        h.pane.setEnabled(true);
        expect(h.button()?.disabled).toBe(false);
    });

    it('keeps the focus on the button as it is drawn anew while the note is made', async () => {
        const h = await making();
        h.button()!.focus();
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.button()!.ownerDocument.activeElement).toBe(h.button());
    });

    it('held by a host that says what is under the fields: offered where the host says a note is made', () => {
        const make = vi.fn(() => new Promise<WriteAnswer>(() => { }));
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { says: 'host', make });
        h.pane.render({ headings: [], issues: [{ at: 'note', tone: 'warning', text: 'a new note' }, { at: 'note', tone: 'warning', text: 'its folder' }], made: 'P/Idea.md' });
        expect(h.el.findAll('tv-form__issue-action')).toHaveLength(1);
        h.el.find('tv-form__issue-action')!.dispatchEvent(new Event('click'));
        expect(make).toHaveBeenLastCalledWith('P/Idea.md');
        h.pane.render({ headings: [], issues: [{ at: 'note', tone: 'warning', text: 'the note there' }], made: null });
        expect(h.el.find('tv-form__issue-action')).toBeNull();
    });

    it('gone with the focus on it, puts the focus on the note field; gone with the focus elsewhere, leaves it', () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { says: 'host', make: () => new Promise<WriteAnswer>(() => { }) });
        const made = { headings: [], issues: [{ at: 'note' as const, tone: 'warning' as const, text: 'a new note' }], made: 'Idea.md' };
        h.pane.render(made);
        const button = h.el.find('tv-form__issue-action')!;
        button.focus();
        button.dispatchEvent(new Event('click'));
        h.pane.render({ headings: [], issues: [{ at: 'note', tone: 'warning', text: 'the note there' }], made: null });
        expect(h.note().ownerDocument.activeElement).toBe(h.note());

        h.pane.render(made);
        h.heading().focus();
        h.pane.render({ headings: [], issues: [], made: null });
        expect(h.note().ownerDocument.activeElement).toBe(h.heading());
    });

    it('not made, why taken back once the fields name another note, or the note there', async () => {
        const answers: ((answer: WriteAnswer) => void)[] = [];
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { says: 'host', make: () => new Promise<WriteAnswer>(r => { answers.push(r); }) });
        const made = (path: string) => ({ headings: [], issues: [{ at: 'note' as const, tone: 'warning' as const, text: 'a new note' }], made: path });
        const notMade = `error: ${t('modal.destination.notMade')} ${refusalText(REFUSED)}`;
        const refuse = async () => {
            h.el.find('tv-form__issue-action')!.dispatchEvent(new Event('click'));
            answers.at(-1)!({ written: false, refused: REFUSED });
            await settle();
        };

        h.pane.render(made('Idea.md'));
        await refuse();
        expect(h.says()[0]).toEqual(['warning: a new note', notMade]);
        // Read again as the same note not there: still said.
        h.pane.render(made('Idea.md'));
        expect(h.says()[0]).toEqual(['warning: a new note', notMade]);

        h.pane.render({ headings: ['Tasks'], issues: [], made: null });
        expect(h.says()[0]).toEqual([]);

        h.pane.render(made('Idea.md'));
        await refuse();
        h.pane.render(made('Other.md'));
        expect(h.says()[0]).toEqual(['warning: a new note']);
        h.pane.render(made('Idea.md'));
        expect(h.says()[0]).toEqual(['warning: a new note']);
    });

    it('pressed, then the fields name another note: no longer creating, the other offered to be made', () => {
        const make = vi.fn((_path: string) => new Promise<WriteAnswer>(() => { }));
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { says: 'host', make });
        const made = (path: string) => ({ headings: [], issues: [{ at: 'note' as const, tone: 'warning' as const, text: 'a new note' }], made: path });
        h.pane.render(made('Idea.md'));
        h.el.find('tv-form__issue-action')!.dispatchEvent(new Event('click'));
        expect(h.el.find('tv-form__issue-action')?.text).toBe(t('modal.destination.making'));

        h.pane.render(made('Other.md'));
        const button = h.el.find('tv-form__issue-action')!;
        expect(button.text).toBe(t('modal.destination.makeNow'));
        expect(button.attrs.has('aria-disabled')).toBe(false);
        button.dispatchEvent(new Event('click'));
        expect(make.mock.calls).toEqual([['Idea.md'], ['Other.md']]);
    });

    it('pressed, typed away and back, and pressed again: the first press\'s answer is not taken, the second\'s is', async () => {
        const h = await making();
        const answers: ((answer: WriteAnswer) => void)[] = [];
        h.make.mockImplementation(() => new Promise<WriteAnswer>(r => { answers.push(r); }));
        h.button()!.dispatchEvent(new Event('click'));
        h.note().type('Idea2');
        await settle();
        h.note().type('Idea');
        await settle();
        expect(h.button()?.text).toBe(t('modal.destination.makeNow'));
        h.button()!.dispatchEvent(new Event('click'));
        expect(h.make.mock.calls).toEqual([['Idea.md'], ['Idea.md']]);

        answers[0]({ written: false, refused: REFUSED });
        await settle();
        expect(h.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`]);
        expect(h.button()?.text).toBe(t('modal.destination.making'));
        expect(h.button()?.attrs.get('aria-disabled')).toBe('true');

        answers[1]({ written: false, refused: REFUSED });
        await settle();
        expect(h.says()[0]).toEqual([`warning: ${t('modal.newTask.noteNew')}`, `error: ${t('modal.destination.notMade')} ${refusalText(REFUSED)}`]);
        expect(h.button()?.text).toBe(t('modal.destination.makeNow'));
    });
});

describe('PlacePane held by a host that says what is under its fields', () => {
    it('draws what the host tells it, and nothing of the logic\'s own', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: 'Tasks' }, { says: 'host' });
        h.note().type('Idea');
        await settle();
        expect(h.says()).toEqual([[], []]);
        expect(h.told.at(-1)).toMatchObject({ kind: 'to' });

        h.pane.render({ headings: ['Later'], issues: [{ at: 'heading', tone: 'info', text: 'under the heading' }], made: null });
        expect(h.says()).toEqual([[], ['info: under the heading']]);
    });

    it('gives an Enter in a field to the hub that holds it', async () => {
        const onEnter = vi.fn();
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: '' }, { says: 'host', onEnter });
        h.note().enter();
        h.heading().enter();
        expect(onEnter).toHaveBeenCalledTimes(2);
    });

    it('reads what its fields hold again as the host asks, telling it it is reading first', async () => {
        const h = setUp({ note: { text: 'Plan', picked: null }, heading: '' }, { says: 'host' });
        await settle();
        h.pane.readAgain();
        expect(h.told.at(-1)).toBe('reading');
        await settle();
        expect(h.asked).toEqual([{ note: { text: 'Plan', picked: null }, heading: '' }, { note: { text: 'Plan', picked: null }, heading: '' }]);
    });
});

describe('the vault\'s changes as the place fields listen to them', () => {
    it('tells of a note\'s and a folder\'s create, modify, delete and rename, until it is stopped', () => {
        const listeners = new Map<string, (file: unknown, oldPath?: string) => void>();
        const offs: unknown[] = [];
        const vault = {
            on: (name: string, listener: (file: unknown, oldPath?: string) => void) => { listeners.set(name, listener); return { name }; },
            offref: (ref: unknown) => { offs.push(ref); },
        };
        const told: VaultChange[] = [];
        const stop = vaultChanges(vault as never).on(change => { told.push(change); });
        listeners.get('create')!({ path: 'a.md' });
        listeners.get('modify')!({ path: 'a.md' });
        listeners.get('delete')!({ path: 'a.md' });
        listeners.get('rename')!(Object.assign(new TFolder(), { path: 'F' }), 'E');
        expect(told).toEqual([
            { kind: 'create', path: 'a.md', folder: false },
            { kind: 'modify', path: 'a.md', folder: false },
            { kind: 'delete', path: 'a.md', folder: false },
            { kind: 'rename', path: 'F', oldPath: 'E', folder: true },
        ]);

        stop();
        expect(offs).toEqual([{ name: 'create' }, { name: 'modify' }, { name: 'delete' }, { name: 'rename' }]);
    });

    it('stopped as the pane is disposed', () => {
        const refs: unknown[] = [];
        const offs: unknown[] = [];
        const changes = { on: () => { const ref = {}; refs.push(ref); return ref; }, offref: (ref: unknown) => { offs.push(ref); } };
        const pane = new PlacePane({ ...(app as object), vault: changes } as never, asEl(new FakeEl('tv-tabs__pane')), {
            initial: { note: { text: 'Plan', picked: null }, heading: '' },
            host: { read: async (ask) => vault(ask), reading: () => { }, answered: () => { } },
            menus: menuSpy().presenter as never,
        });
        expect(refs).toHaveLength(4);
        expect(offs).toEqual([]);
        pane.dispose();
        expect(offs).toEqual(refs);
    });
});
