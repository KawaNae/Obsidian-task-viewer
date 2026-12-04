import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { createFormLabel } from '../form/formRow';
import type { HubPlace } from '../hub/HubHost';
import { FieldMenuButton, copyItems, type FieldMenuItem } from '../form/FieldMenuButton';
import type { MenuPresenter } from '../../interaction/menu/MenuPresenter';
import { takesTyped } from '../../views/sharedUI/PressCommit';

/**
 * Where a task stands, or goes, as a place shown with no field says it: the
 * note's path, the heading it stands under (null above the note's first
 * heading, absent while not read), and the parent task's text (null for a
 * task with no parent, absent while the task names a parent whose text is
 * not known).
 */
export interface ShownPlace {
    note: string;
    heading?: string | null;
    parent?: string | null;
}

/**
 * What the button that changes the place does: begin a move (`begin`), or,
 * where the place cannot be changed, nothing, saying why (`why`) as its
 * name, and, where nothing else in the hub says it (`said`), under the
 * rows too.
 */
export type PlaceChange = { begin: () => void } | { why: string; said: boolean };

/**
 * Where a task stands, or goes, as a group of the form's basic tab (its
 * first, above the name): the note, the heading and the parent task, each a form row
 * with no field, labelled as the place fields' rows are
 * (`DestinationField`). It shows what `read` gives, as it is built and each
 * time it is refreshed, and knows nothing of which hub it is in nor when
 * the value changes.
 *
 * The parent's row is there while the value names a parent, and not for a
 * task with none. While `read` gives nothing (the place not read yet, the
 * row or the parent gone, the read failed) the rows stay as they were with
 * no values, so the group keeps its height; a heading not read yet, and a
 * parent whose text is not known, are shown so too. A value is shown whole, wrapped where it is long: nothing else in
 * the hub says the note's path.
 *
 * Each row's … after its value copies what it shows, as the fields' …
 * do: the note's name (no `.md`) and its path in the vault; the heading
 * (none above the first heading); the parent's text.
 *
 * At the rows' right, as tall as they are, a button changes the place
 * (`change`), named and drawn as the card menu's item that moves a row.
 * Where the place cannot be changed it is there all the same, shut and
 * named by why, so the group has one shape in every hub; why is said under
 * the rows too where the hub says it nowhere else, the group's last.
 */
export class PlaceShown implements HubPlace {
    /** The group, among the form's groups. */
    readonly el: HTMLElement;
    /** The button that changes the place, shut where it cannot be changed. */
    readonly changeButton: HTMLButtonElement;
    private readonly note: ShownRow;
    private readonly heading: ShownRow;
    private readonly parent: ShownRow;
    /** What the rows show: the place as last read. */
    private place: ShownPlace | null = null;

    /** Build the group at the end of `parent`, among the form's groups, the rows' menus (…) shown by `menus`. */
    constructor(parent: HTMLElement, private readonly read: () => ShownPlace | null, menus: MenuPresenter, private readonly change: PlaceChange) {
        const group = parent.createDiv({ cls: 'tv-form__group task-hub__place task-hub__shown' });
        this.el = group;
        const body = group.createDiv({ cls: 'task-hub__shown-body' });
        const rows = body.createDiv({ cls: 'task-hub__shown-rows' });
        this.note = shownRow(rows, 'note', t('modal.note'), 'file-text', menus, () => noteCopies(this.place?.note || null));
        // A heading not read yet, and the note's end, show no heading to copy.
        this.heading = shownRow(rows, 'heading', t('modal.heading'), 'heading', menus, () => {
            const heading = this.place?.heading;
            return copyItems(typeof heading === 'string' ? heading : '');
        });
        this.parent = shownRow(rows, 'parent', t('modal.parentTask'), 'arrow-up', menus, () => copyItems(this.place?.parent ?? ''));
        this.changeButton = changeButton(body, change);
        if ('why' in change && change.said) group.createDiv({ cls: 'tv-form__says' }).createDiv({ cls: 'tv-form__info', text: change.why });
        this.refresh();
    }

    focus(): null {
        return null;
    }

    /** It has no field to shut; the button that changes the place is shut with the form, and stays shut where the place cannot be changed. */
    setEnabled(enabled: boolean): void {
        this.changeButton.disabled = !enabled || !('begin' in this.change);
    }

    refresh(): void {
        const place = this.read();
        this.place = place;
        this.note.value.setText(place?.note ?? '');
        this.heading.value.setText(place?.heading === undefined ? '' : place.heading ?? t('modal.newTask.noHeading'));
        this.parent.value.setText(place?.parent ?? '');
        if (place) this.parent.row.toggle(place.parent !== null);
        for (const row of [this.note, this.heading, this.parent]) row.menu.sync();
    }

    dispose(): void { }
}

/**
 * The button that changes the place, at the end of `body`, after the rows:
 * `change.begin` on a press, named as the card menu's item; shut, named by
 * why, where the place cannot be changed. A press begins by saving what is
 * typed, as a move begins (`RowHost.beginMove`).
 */
function changeButton(body: HTMLElement, change: PlaceChange): HTMLButtonElement {
    const button = body.createEl('button', {
        cls: 'tv-icon-btn task-hub__move',
        attr: { type: 'button', 'aria-label': 'begin' in change ? t('menu.sendToNote') : change.why },
    });
    setIcon(button, 'send');
    if ('begin' in change) {
        button.addEventListener('click', () => change.begin());
        takesTyped(button);
    } else {
        button.disabled = true;
    }
    return button;
}

/** A form row with no field, where its value is shown, and its menu (…). */
interface ShownRow {
    row: HTMLElement;
    value: HTMLElement;
    menu: FieldMenuButton;
}

/**
 * The items that copy the note at `path` (a path in the vault, as
 * `KnowledgeNotes/ゲーム.md`): its name, the file's name without `.md`,
 * then its path. None where no note is named.
 */
function noteCopies(path: string | null): FieldMenuItem[] {
    if (path === null) return [];
    const name = (path.split('/').pop() ?? path).replace(/\.md$/i, '');
    return [...copyItems(name, t('modal.hub.copyNoteName')), ...copyItems(path, t('modal.hub.copyNotePath'))];
}

/**
 * A form row of `label` with no field, keyed `at`, at the end of `rows`.
 * Its menu (…) after the value holds `items`, which copy what the row
 * shows, and is shown while there are any. It stands over no field, and takes a press whenever the
 * place is shown: copying writes nothing.
 */
function shownRow(rows: HTMLElement, at: string, label: string, icon: string, presenter: MenuPresenter, items: () => FieldMenuItem[]): ShownRow {
    const row = rows.createDiv({ cls: 'tv-form__row' });
    createFormLabel(row, label, icon);
    const value = row.createSpan({ cls: 'task-hub__shown-value' });
    const menu = new FieldMenuButton(row, {
        label: t('modal.hub.fieldMenu', { field: label }),
        key: `place:${at}:menu`,
        fields: () => [],
        menu: () => ({ heads: [], items: items() }),
        presenter,
        inline: true,
    });
    return { row, value, menu };
}
