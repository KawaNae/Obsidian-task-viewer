import { describe, it, expect, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { RowPlace, type PlaceMove, type RowPlaceHost } from '../../../src/modals/hub/RowPlace';
import type { SendViewState } from '../../../src/modals/noteops/SendDialog';
import type { ShownPlace } from '../../../src/modals/place/PlaceShown';
import type { PlaceRead } from '../../../src/services/data/NotePlaces';
import { FocusDoc, asEl, type FocusEl } from '../helpers/focusDom';

/**
 * Where a row stands, as the hub on it shows it (`RowPlace`): the place shown
 * with no field, and a button on the note's row that begins a move; in a
 * move, the destination's fields in its place, drawn as the move's send
 * says. Which of the two it is comes from the host each time it is
 * refreshed. The move is a stand-in that records what it is told, and whose
 * fields' reads the test answers.
 */

const app = { fileManager: { getNewFileParent: () => ({ path: '/' }) }, keymap: { pushScope: () => { }, popScope: () => { } }, scope: {} } as never;

const HERE: ShownPlace = { note: 'note.md', heading: 'Tasks', parent: 'Parent' };
const UNNAMED: PlaceRead = { kind: 'unnamed', why: { ok: false, why: 'chars', chars: '|', at: 'name' } };

function setUp(movable = true) {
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
    const place = new RowPlace(app, asEl(pane), host, movable);
    /** The reads the move's fields asked, each answered when the test says. */
    const reads: ((read: PlaceRead) => void)[] = [];
    const made = () => ({
        initial: { note: { text: 'note', picked: 'note.md' }, heading: 'Tasks' },
        read: vi.fn<PlaceMove['read']>(() => new Promise<PlaceRead>((resolve) => { reads.push(resolve); })),
        reading: vi.fn<PlaceMove['reading']>(),
        answered: vi.fn<PlaceMove['answered']>(),
        check: vi.fn<PlaceMove['check']>(),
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
    candidates: null,
    issues: [
        { at: 'note', tone: 'info', text: 'under the note' },
        { at: 'heading', tone: 'error', text: 'under the heading' },
        { at: 'form', tone: 'warning', text: 'of the move' },
    ],
    canSend: false,
};

describe('out of a move', () => {
    it('shows where the row stands with a button at the end of the note\'s row, named as the menu\'s item, that begins a move there', () => {
        const s = setUp();
        const button = s.button()!;
        expect(button.attrs.get('aria-label')).toBe(t('menu.sendToNote'));
        const rows = s.shownGroup()!.findAll('tv-form__row');
        expect(rows).toHaveLength(3);
        expect(rows[0].children.at(-1)).toBe(button);
        button.dispatchEvent(new Event('click'));
        expect(s.host.beginMove).toHaveBeenCalledWith('here');
    });

    it('has no button on a row read only; the button is shut with the form', () => {
        expect(setUp(false).button()).toBeNull();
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

    it('draws the values offered after the fields, a section for each place they are written in, and tells the move a check', () => {
        const s = setUp();
        const move = s.made();
        s.moveTo(move);
        s.place.render({ ...STATE, candidates: [{ key: 'tv-color', to: 'frontmatter', value: 'red', from: 'f', checked: true, shut: null }] });
        expect(s.pane.children[1].classList.contains('task-hub__place')).toBe(true);
        expect(s.pane.children[2].text).toBe(t('modal.send.frontmatter'));
        expect(s.pane.children[3].classList.contains('tv-send__candidates--frontmatter')).toBe(true);
        const box = s.pane.children[3].findAll('tv-send__candidate')[0].children[0];
        (box as unknown as { checked: boolean }).checked = false;
        box.dispatchEvent(new Event('change'));
        expect(move.check).toHaveBeenCalledWith('tv-color', false);

        s.place.render(STATE);
        expect(s.pane.children).toHaveLength(2);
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
        s.place.render({ ...STATE, candidates: [{ key: 'tv-color', to: 'frontmatter', value: 'red', from: 'f', checked: true, shut: null }] });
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
