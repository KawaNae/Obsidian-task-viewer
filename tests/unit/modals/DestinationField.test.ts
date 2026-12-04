import { describe, it, expect, vi, afterEach } from 'vitest';
import { Notice } from '../mocks/obsidian';
import { t } from '../../../src/i18n';
import { DestinationField } from '../../../src/modals/noteops/DestinationField';
import { FakeEl, asEl } from '../helpers/fakeDom';
import { menuSpy } from '../helpers/menuSpy';

/**
 * The destination fields (`DestinationField`): the heading
 * field as it opens, what it says while empty, and what it holds as typed;
 * each field's …, which copies what it names and empties it.
 */

function fieldOf(heading: string, notePath: string | null = 'Projects/Plan.md') {
    const container = new FakeEl();
    let changes = 0;
    const menus = menuSpy();
    const field = new DestinationField({ scope: {}, keymap: { pushScope() { }, popScope() { } } } as never, asEl(container), {
        initial: { note: { text: 'Plan', picked: null }, heading },
        onChange: () => { changes++; },
        onEnter: () => { },
        menus: menus.presenter as never,
        notePath: () => notePath,
    });
    const input = field.focus('heading').to as unknown as FakeEl;
    const note = field.focus('note').to as unknown as FakeEl;
    const [noteMenu, headingMenu] = container.findAll('tv-form__menu-button');
    /** The items of the menu `button` opens, by title. */
    const open = (button: FakeEl) => {
        button.press();
        return menus.last()!.items;
    };
    /** Pick the item titled `title` of the menu `button` opens. */
    const pick = (button: FakeEl, title: string) => open(button).find(item => item.title === title)!.click!();
    return { field, input, note, noteMenu, headingMenu, open, pick, changes: () => changes };
}

const written: string[] = [];
function standInClipboard(): void {
    written.length = 0;
    vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { written.push(text); } } });
}

afterEach(() => vi.unstubAllGlobals());

describe('DestinationField', () => {
    it('opens the heading field on the heading it is given, and says in its place what it stands for empty', () => {
        const f = fieldOf('Tasks');

        expect(f.input.value).toBe('Tasks');
        expect(f.input.attrs.get('placeholder')).toBe(t('modal.destination.headingEmpty'));
        expect(f.field.ask()).toEqual({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
    });

    it('focuses either field with the caret after its text', () => {
        const f = fieldOf('Tasks');

        expect(f.field.focus('heading')).toEqual({ to: f.input, selection: 'end' });
        expect(f.field.focus('note').selection).toBe('end');
    });

    it('has a … at each field\'s end and no ×', () => {
        const f = fieldOf('Tasks');

        expect(f.noteMenu).toBeDefined();
        expect(f.headingMenu).toBeDefined();
        expect(f.note.attrs.get('placeholder')).toBe(t('modal.notePlaceholder'));
    });

    it('offers on the note field the note\'s name and its path to copy, then Clear value', () => {
        const f = fieldOf('Tasks', 'KnowledgeNotes/ゲーム.md');

        expect(f.open(f.noteMenu).map(item => [item.title, item.icon])).toEqual([
            [t('modal.hub.copyNoteName'), 'copy'],
            [t('modal.hub.copyNotePath'), 'copy'],
            [t('modal.hub.clearValue'), 'eraser'],
        ]);
    });

    it('offers on the heading field its heading to copy, then Clear value', () => {
        const f = fieldOf('Tasks');

        expect(f.open(f.headingMenu).map(item => item.title)).toEqual([t('modal.hub.copyValue'), t('modal.hub.clearValue')]);
    });

    it('copies the note\'s name with no .md, its path in the vault, and the heading with no #, saying so', async () => {
        standInClipboard();
        const f = fieldOf('Tasks', 'KnowledgeNotes/ゲーム.md');
        f.pick(f.noteMenu, t('modal.hub.copyNoteName'));
        f.pick(f.noteMenu, t('modal.hub.copyNotePath'));
        f.pick(f.headingMenu, t('modal.hub.copyValue'));
        await Promise.resolve();

        expect(written).toEqual(['ゲーム', 'KnowledgeNotes/ゲーム.md', 'Tasks']);
        expect(Notice.messages).toEqual(Array(3).fill(t('notice.valueCopied')));
        // Copying writes nothing to the fields, and tells no change.
        expect(f.field.ask()).toEqual({ note: { text: 'Plan', picked: null }, heading: 'Tasks' });
        expect(f.changes()).toBe(0);
    });

    it('says the value could not be copied where the clipboard refuses it', async () => {
        vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
        const f = fieldOf('Tasks');
        f.pick(f.headingMenu, t('modal.hub.copyValue'));
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(Notice.messages).toEqual([t('notice.valueCopyFailed')]);
    });

    it('offers no copy of a note it names none of, Clear value left', () => {
        const f = fieldOf('Tasks', null);

        expect(f.open(f.noteMenu).map(item => item.title)).toEqual([t('modal.hub.clearValue')]);
    });

    it('shows no … on a field with no text', () => {
        const f = fieldOf('');

        expect(f.headingMenu.style.display).toBe('none');
        expect(f.noteMenu.style.display).toBe('');
    });

    it('empties the heading field by Clear value, as deleting the text does: the note\'s end, told once', () => {
        const cleared = fieldOf('Tasks');
        const deleted = fieldOf('Tasks');
        cleared.pick(cleared.headingMenu, t('modal.hub.clearValue'));
        deleted.input.type('');

        expect(cleared.field.ask()).toEqual({ note: { text: 'Plan', picked: null }, heading: '' });
        expect(cleared.field.ask()).toEqual(deleted.field.ask());
        expect(cleared.changes()).toBe(1);
    });

    it('empties the note field by Clear value, the heading kept', () => {
        const f = fieldOf('Tasks');
        f.pick(f.noteMenu, t('modal.hub.clearValue'));

        expect(f.field.ask()).toEqual({ note: { text: '', picked: null }, heading: 'Tasks' });
        expect(f.changes()).toBe(1);
    });

    it('holds the heading field emptied as empty, and tells of it', () => {
        const f = fieldOf('Tasks');
        f.input.type('');

        expect(f.field.ask().heading).toBe('');
        expect(f.changes()).toBe(1);
    });
});
