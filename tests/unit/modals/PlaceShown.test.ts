import { describe, it, expect, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { PlaceShown, type PlaceChange, type ShownPlace } from '../../../src/modals/place/PlaceShown';
import { FocusDoc, type FocusEl } from '../helpers/focusDom';
import { menuSpy } from '../helpers/menuSpy';
import { Notice } from '../mocks/obsidian';

// The icon a label shows, read back from its element.
vi.mock('obsidian', async (importOriginal) => ({
    ...await importOriginal<typeof import('obsidian')>(),
    setIcon: (el: FocusEl, icon: string) => { el.setAttribute('data-icon', icon); },
}));

/**
 * A place shown with no field (`PlaceShown`), a group of the form's basic
 * tab: the note, the heading and the parent task, each a row with no field,
 * as the value it is handed says them, and, where the hub says it, why the
 * place cannot be changed. The parent's row is there while the value names a
 * parent. It reads the value as it is built and again when told to.
 */

const UNDER: ShownPlace = { note: 'f/n.md', heading: 'Work', parent: '親' };
const FIXED: PlaceChange = { why: t('modal.newTask.childFixed'), said: true };
const MOVABLE: PlaceChange = { begin: () => { } };

function rig(first: ShownPlace | null, change: PlaceChange = FIXED) {
    let now = first;
    const pane = new FocusDoc().root();
    const read = vi.fn(() => now);
    const menus = menuSpy();
    const shown = new PlaceShown(pane as unknown as HTMLElement, read, menus.presenter as never, change);
    const rows = () => pane.findAll('tv-form__row').filter(row => row.style.display !== 'none').map(row => ({
        icon: row.find('tv-form__label-icon')?.attrs.get('data-icon'),
        label: row.find('tv-form__label')!.children.map(c => c.text).join(''),
        value: row.find('task-hub__shown-value')!.text,
    }));
    /** The … of each row, the note's, the heading's and the parent's. */
    const buttons = () => pane.findAll('tv-form__menu-button');
    /** The titles of the items of the menu the … of row `at` opens. */
    const items = (at: number) => {
        buttons()[at].click();
        return menus.last()!.items;
    };
    return { pane, read, shown, rows, buttons, items, set: (to: ShownPlace | null) => { now = to; } };
}

describe('PlaceShown', () => {
    it('shows the note, the heading and the parent task, each labelled as the place fields are, and why they cannot be changed', () => {
        const r = rig(UNDER);
        expect(r.rows()).toEqual([
            { icon: 'file-text', label: t('modal.note'), value: 'f/n.md' },
            { icon: 'heading', label: t('modal.heading'), value: 'Work' },
            { icon: 'arrow-up', label: t('modal.parentTask'), value: '親' },
        ]);
        const says = r.pane.find('tv-form__says')!;
        expect(says.find('tv-form__info')!.text).toBe(t('modal.newTask.childFixed'));
    });

    it('builds them as one group at the end of what it is given: the rows and the button at their right, why they cannot be changed the group\'s last', () => {
        const r = rig(UNDER);
        expect(r.pane.children.map(child => [...child.classes].join(' '))).toEqual(['tv-form__group task-hub__place task-hub__shown']);
        const group = r.pane.children[0];
        expect(group.children.map(child => [...child.classes].join(' '))).toEqual(['task-hub__shown-body', 'tv-form__says']);
        const body = group.children[0];
        expect(body.children.map(child => [...child.classes].join(' '))).toEqual(['task-hub__shown-rows', 'tv-icon-btn task-hub__move']);
        expect(body.children[0].children.map(child => [...child.classes].join(' '))).toEqual(['tv-form__row', 'tv-form__row', 'tv-form__row']);
    });

    it('has a button that begins the change, named and drawn as the card menu\'s item that moves a row, shut with the form', () => {
        const begin = vi.fn();
        const r = rig(UNDER, { begin });
        const button = r.shown.changeButton as unknown as FocusEl;
        expect(button.attrs.get('aria-label')).toBe(t('menu.sendToNote'));
        expect(button.attrs.get('data-icon')).toBe('send');
        expect(button.disabled).toBe(false);
        button.click();
        expect(begin).toHaveBeenCalledTimes(1);
        r.shown.setEnabled(false);
        expect(button.disabled).toBe(true);
        r.shown.setEnabled(true);
        expect(button.disabled).toBe(false);
    });

    it('has the button shut where the place cannot be changed, named by why, as the form opens again too; why is said under the rows only where the hub says so', () => {
        for (const said of [true, false]) {
            const r = rig(UNDER, { why: 'fixed', said });
            const button = r.shown.changeButton as unknown as FocusEl;
            expect(button.disabled).toBe(true);
            expect(button.attrs.get('aria-label')).toBe('fixed');
            expect(button.attrs.get('data-icon')).toBe('send');
            r.shown.setEnabled(true);
            expect(button.disabled).toBe(true);
            expect(r.pane.find('tv-form__info')?.text ?? null).toBe(said ? 'fixed' : null);
        }
    });

    it('shows a parent above the note\'s first heading as under none', () => {
        const r = rig({ ...UNDER, heading: null });
        expect(r.rows()[1].value).toBe(t('modal.newTask.noHeading'));
    });

    it('keeps its rows with no values while there is nothing to show', () => {
        const r = rig(null);
        expect(r.rows().map(row => [row.label, row.value])).toEqual([[t('modal.note'), ''], [t('modal.heading'), ''], [t('modal.parentTask'), '']]);
    });

    it('reads what it shows again when refreshed, and only then', () => {
        const r = rig(null);
        r.set(UNDER);
        expect(r.rows()[0].value).toBe('');
        r.shown.refresh();
        expect(r.rows().map(row => row.value)).toEqual(['f/n.md', 'Work', '親']);
        r.set(null);
        r.shown.refresh();
        expect(r.rows().map(row => row.value)).toEqual(['', '', '']);
        expect(r.read).toHaveBeenCalledTimes(3);
    });

    it('says nothing under the rows where the hub gives no reason', () => {
        const r = rig(UNDER, MOVABLE);
        expect(r.pane.find('tv-form__says')).toBeNull();
        expect(r.pane.children[0].children.map(child => [...child.classes].join(' '))).toEqual(['task-hub__shown-body']);
    });

    it('has no row of the parent for a task with none, and has it again once there is one', () => {
        const r = rig({ ...UNDER, parent: null }, MOVABLE);
        expect(r.rows().map(row => row.label)).toEqual([t('modal.note'), t('modal.heading')]);
        r.set(UNDER);
        r.shown.refresh();
        expect(r.rows().map(row => row.value)).toEqual(['f/n.md', 'Work', '親']);
    });

    it('keeps the rows as they were, with no values, while there is nothing to show, the parent\'s row as it was', () => {
        const r = rig({ ...UNDER, parent: null }, MOVABLE);
        r.set(null);
        r.shown.refresh();
        expect(r.rows().map(row => [row.label, row.value])).toEqual([[t('modal.note'), ''], [t('modal.heading'), '']]);
    });

    it('keeps the parent\'s row with no value while the parent the task names is not known', () => {
        const r = rig({ note: 'f/n.md', heading: 'Work' }, MOVABLE);
        expect(r.rows().map(row => [row.label, row.value])).toEqual([[t('modal.note'), 'f/n.md'], [t('modal.heading'), 'Work'], [t('modal.parentTask'), '']]);
    });

    it('shows a heading not read yet with no value', () => {
        const r = rig({ note: 'f/n.md', parent: null }, MOVABLE);
        expect(r.rows().map(row => row.value)).toEqual(['f/n.md', '']);
    });

    it('has a … on each row, after its value, offering what the row shows to copy', () => {
        const r = rig({ note: 'KnowledgeNotes/ゲーム.md', heading: 'Work', parent: '親' }, MOVABLE);
        const titles = (at: number) => r.items(at).map(item => [item.title, item.icon]);
        expect(titles(0)).toEqual([[t('modal.hub.copyNoteName'), 'copy'], [t('modal.hub.copyNotePath'), 'copy']]);
        expect(titles(1)).toEqual([[t('modal.hub.copyValue'), 'copy']]);
        expect(titles(2)).toEqual([[t('modal.hub.copyValue'), 'copy']]);
        const row = r.pane.findAll('tv-form__row')[0];
        expect(row.children.indexOf(r.buttons()[0])).toBeGreaterThan(row.children.indexOf(row.find('task-hub__shown-value')!));
    });

    it('copies the note\'s name with no .md, its path in the vault, the heading with no #, and the parent\'s text', async () => {
        const written: string[] = [];
        vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { written.push(text); } } });
        try {
            const r = rig({ note: 'KnowledgeNotes/ゲーム.md', heading: 'Work', parent: '親' }, MOVABLE);
            for (const at of [0, 1, 2]) for (const item of r.items(at)) item.click!();
            await Promise.resolve();
            expect(written).toEqual(['ゲーム', 'KnowledgeNotes/ゲーム.md', 'Work', '親']);
            expect(Notice.messages).toEqual(Array(4).fill(t('notice.valueCopied')));
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('shows no … on a row with nothing to copy: above the first heading, a heading not read yet, nothing shown', () => {
        const shownOf = (r: ReturnType<typeof rig>) => r.buttons().map(button => button.style.display !== 'none');
        expect(shownOf(rig({ ...UNDER, heading: null }, MOVABLE))).toEqual([true, false, true]);
        expect(shownOf(rig({ note: 'f/n.md', parent: null }, MOVABLE))).toEqual([true, false, false]);
        const r = rig(null, MOVABLE);
        expect(shownOf(r)).toEqual([false, false, false]);
        r.set(UNDER);
        r.shown.refresh();
        expect(shownOf(r)).toEqual([true, true, true]);
    });

    it('has no field to focus', () => {
        const r = rig(UNDER);
        expect(r.shown.focus()).toBeNull();
        r.shown.setEnabled(false);
        r.shown.dispose();
        expect(r.rows()[0].value).toBe('f/n.md');
    });
});
