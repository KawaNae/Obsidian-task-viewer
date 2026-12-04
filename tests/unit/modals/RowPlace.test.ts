import { describe, it, expect, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { RowPlace, type PlaceMove, type RowPlaceHost } from '../../../src/modals/hub/RowPlace';
import type { SendViewState } from '../../../src/modals/noteops/SendDialog';
import type { ShownPlace } from '../../../src/modals/place/PlaceShown';
import type { PlaceRead } from '../../../src/services/data/NotePlaces';
import type { WriteAnswer } from '../../../src/services/operations/WriteAnswer';
import { FocusDoc, asEl, type FocusEl } from '../helpers/focusDom';
import { menuSpy } from '../helpers/menuSpy';

// The icon a button shows, read back from its element.
vi.mock('obsidian', async (importOriginal) => ({
    ...await importOriginal<typeof import('obsidian')>(),
    setIcon: (el: FocusEl, icon: string) => { el.setAttribute('data-icon', icon); },
}));

/**
 * Where a row stands, as the hub on it shows it (`RowPlace`): the place shown
 * with no field, and a button at its rows' right that begins a move; in a
 * move, the destination's fields in its place, drawn as the move's send
 * says. Which of the two it is comes from the host each time it is
 * refreshed. The move is a stand-in that records what it is told, and whose
 * fields' reads the test answers.
 */

const app = { vault: { on: () => ({}), offref: () => { } }, fileManager: { getNewFileParent: () => ({ path: '/' }) }, keymap: { pushScope: () => { }, popScope: () => { } }, scope: {} } as never;

const HERE: ShownPlace = { note: 'note.md', heading: 'Tasks', parent: 'Parent' };
const UNNAMED: PlaceRead = { kind: 'unnamed', why: { ok: false, why: 'chars', chars: '|', at: 'name' } };

function setUp(movable = true, make?: (path: string) => Promise<WriteAnswer>) {
    const doc = new FocusDoc();
    const root = doc.root();
    const pane = root.createDiv();
    const before = pane.createDiv({ cls: 'dates' });
    let move: PlaceMove | null = null;
    const host = {
        shown: () => HERE,
        moving: () => move,
        beginMove: vi.fn<RowPlaceHost['beginMove']>(async () => { }),
    };
    const place = new RowPlace(app, menuSpy().presenter as never, asEl(pane), host, !movable, make);
    /** The reads the move's fields asked, each answered when the test says. */
    const reads: ((read: PlaceRead) => void)[] = [];
    const made = () => ({
        initial: { note: { text: 'note', picked: 'note.md' }, heading: 'Tasks' },
        read: vi.fn<PlaceMove['read']>(() => new Promise<PlaceRead>((resolve) => { reads.push(resolve); })),
        reading: vi.fn<PlaceMove['reading']>(),
        answered: vi.fn<PlaceMove['answered']>(),
        submit: vi.fn<PlaceMove['submit']>(),
        show: vi.fn<PlaceMove['show']>(),
    });
    return {
        doc, pane, before, place, host, made, reads,
        /** The host is in `next` now, or in no move, and the form refreshes its fields. */
        moveTo: (next: PlaceMove | null) => { move = next; place.refresh(); },
        button: () => pane.find('task-hub__move'),
        shownGroup: () => pane.find('task-hub__shown'),
    };
}

/** Every text under `el`, in order. */
function said(el: FocusEl): string[] {
    return [el.text, ...el.children.flatMap(said)].filter(text => text !== '');
}

const STATE: SendViewState = {
    phase: 'open',
    headings: ['Tasks', 'Done'],
    issues: [
        { at: 'note', tone: 'info', text: 'under the note' },
        { at: 'heading', tone: 'error', text: 'under the heading' },
        { at: 'form', tone: 'warning', text: 'of the move' },
    ],
    canSend: false,
    made: null,
};

describe('out of a move', () => {
    it('shows where the row stands with a button after the rows, named and drawn as the menu\'s item, that begins a move there', () => {
        const s = setUp();
        const button = s.button()!;
        expect(button.attrs.get('aria-label')).toBe(t('menu.sendToNote'));
        expect(button.attrs.get('data-icon')).toBe('send');
        expect(button.disabled).toBe(false);
        const rows = s.shownGroup()!.findAll('tv-form__row');
        expect(rows).toHaveLength(3);
        expect(button.parent).toBe(s.shownGroup()!.find('task-hub__shown-body'));
        expect(rows.some(row => row.find('task-hub__move') !== null)).toBe(false);
        button.dispatchEvent(new Event('click'));
        expect(s.host.beginMove).toHaveBeenCalledWith('here');
    });

    it('has the button shut on a row read only, named by why, said nowhere under the rows; it stays shut as the form opens again', () => {
        const fixed = setUp(false);
        const button = fixed.button()!;
        expect(button.disabled).toBe(true);
        expect(button.attrs.get('aria-label')).toBe(t('modal.hub.readOnlyFixed'));
        expect(button.attrs.get('data-icon')).toBe('send');
        expect(fixed.shownGroup()!.find('tv-form__says')).toBeNull();
        fixed.place.setEnabled(true);
        expect(button.disabled).toBe(true);
        button.dispatchEvent(new Event('click'));
        expect(fixed.host.beginMove).not.toHaveBeenCalled();
    });

    it('shuts the button with the form', () => {
        const s = setUp();
        s.place.setEnabled(false);
        expect(s.button()!.disabled).toBe(true);
        s.place.setEnabled(true);
        expect(s.button()!.disabled).toBe(false);
    });

    it('has no field to focus', () => {
        expect(setUp().place.focus()).toBeNull();
    });
});

describe('in a move, the note the move makes offered to be made before it', () => {
    const MADE: SendViewState = { ...STATE, issues: [{ at: 'note', tone: 'warning', text: 'a new note' }], made: 'Inbox/Idea.md' };

    it('offers it after the note field\'s first issue where the send says a note is made, and makes the note it says', () => {
        const make = vi.fn((_path: string) => new Promise<WriteAnswer>(() => { }));
        const s = setUp(true, make);
        s.moveTo(s.made());
        s.place.render(MADE);
        const button = s.pane.find('tv-form__issue-action')!;
        expect(button.text).toBe(t('modal.destination.makeNow'));
        button.dispatchEvent(new Event('click'));
        expect(make).toHaveBeenCalledWith('Inbox/Idea.md');

        s.place.render({ ...MADE, issues: [{ at: 'note', tone: 'warning', text: 'the note there' }], made: null });
        expect(s.pane.find('tv-form__issue-action')).toBeNull();
    });

    it('offers none without a way to make one', () => {
        const s = setUp();
        s.moveTo(s.made());
        s.place.render(MADE);
        expect(said(s.pane)).toContain('a new note');
        expect(s.pane.find('tv-form__issue-action')).toBeNull();
    });
});

describe('in a move', () => {
    it('puts the destination\'s fields in the shown place\'s stead, on where the move opened, the parent\'s row gone, answering the note as its focus and putting none', () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        expect(s.shownGroup()).toBeNull();
        expect(s.pane.children[0]).toBe(s.before);
        const group = s.pane.children[1];
        expect(group.classList.contains('task-hub__place')).toBe(true);
        const note = s.place.focus()!.to as unknown as FocusEl;
        expect(group.contains(note)).toBe(true);
        expect(note.value).toBe('note');
        // The host puts it once the rest of the move is drawn (`HubForm.focusPlace`).
        expect(s.doc.activeElement).not.toBe(note);
        expect(move.show).toHaveBeenCalledWith(s.place);
    });

    it('says under the note and the heading what the send says of them, and not what it says of the move as a whole', () => {
        const s = setUp();
        s.moveTo(s.made());
        s.place.render(STATE);
        const texts = said(s.pane);
        expect(texts).toContain('under the note');
        expect(texts).toContain('under the heading');
        expect(texts).not.toContain('of the move');
        // The first field an error is said under takes the focus.
        const heading = s.place.focus()!.to as unknown as FocusEl;
        expect(heading.value).toBe('Tasks');
    });

    it('reads where the fields open, and what they hold as they are typed in, telling the move', async () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        expect(move.reading).toHaveBeenCalledTimes(1);
        expect(move.read).toHaveBeenLastCalledWith(move.initial);
        (s.place.focus()!.to as unknown as FocusEl).type('Plan');
        expect(move.reading).toHaveBeenCalledTimes(2);
        expect(move.read).toHaveBeenLastCalledWith(expect.objectContaining({ note: expect.objectContaining({ text: 'Plan' }), heading: 'Tasks' }));

        s.reads[1](UNNAMED);
        await vi.waitFor(() => expect(move.answered).toHaveBeenCalledWith(UNNAMED));
        // What is said under the fields is the move's to say: the fields draw nothing of their own.
        expect(said(s.pane)).not.toContain(t('modal.destination.nameChars', { chars: '|' }));
    });

    it('reads again as the move asks', () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        s.place.readAgain();
        expect(move.reading).toHaveBeenCalledTimes(2);
        expect(move.read).toHaveBeenCalledTimes(2);
    });

    it('takes an Enter in a field as the move\'s write', () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        (s.place.focus()!.to as unknown as FocusEl).enter();
        expect(move.submit).toHaveBeenCalledTimes(1);
    });

    it('shuts its fields with the form', () => {
        const s = setUp();
        s.moveTo(s.made());
        s.place.setEnabled(false);
        expect((s.place.focus()!.to as unknown as FocusEl).disabled).toBe(true);
    });

    it('gives way to the shown place again once the host is in no move, the focus on the button, and an answer read after tells the move nothing', async () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        s.place.render(STATE);
        s.moveTo(null);
        expect(s.pane.children).toEqual([s.before, s.shownGroup()]);
        expect(said(s.pane)).not.toContain('under the note');
        expect(move.show).toHaveBeenLastCalledWith(null);
        expect(s.doc.activeElement).toBe(s.button());
        expect(s.place.focus()).toBeNull();

        s.reads[0](UNNAMED);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(move.answered).not.toHaveBeenCalled();
    });
});
