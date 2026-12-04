import { t } from '../../i18n';
import { createFormLabel } from '../form/formRow';
import type { HubPlace } from '../hub/HubHost';
import { FieldMenuButton, copyItems, type FieldMenuItem } from '../form/FieldMenuButton';
import { FieldMenus } from '../hub/fields/FieldMenus';
import type { MenuPresenter } from '../../interaction/menu/MenuPresenter';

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

/** What a place shown with no field says besides the place: why it cannot be changed, under the rows; none, nothing. */
export interface PlaceShownOptions {
    why?: string;
}

/**
 * Where a task stands, or goes, as a group of the form's basic tab (its
 * first, above the name): the note, the heading and the parent task, each a form row
 * with no field, labelled as the place fields' rows are
 * (`DestinationField`), and, where the hub says it (`PlaceShownOptions.why`),
 * why the place cannot be changed under them, the group's last. It shows
 * what `read` gives, as it is built and each time it is refreshed, and knows
 * nothing of which hub it is in nor when the value changes.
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
 */
export class PlaceShown implements HubPlace {
    /** The group, among the form's groups. */
    readonly el: HTMLElement;
    /** The note's row: what the hub offers to do with the place goes at its end. */
    readonly noteRow: HTMLElement;
    private readonly note: ShownRow;
    private readonly heading: ShownRow;
    private readonly parent: ShownRow;
    /** What the rows show: the place as last read. */
    private place: ShownPlace | null = null;

    /** Build the group at the end of `parent`, among the form's groups, the rows' menus (…) shown by `menus`. */
    constructor(parent: HTMLElement, private readonly read: () => ShownPlace | null, menus: MenuPresenter, options: PlaceShownOptions = {}) {
        const group = parent.createDiv({ cls: 'tv-form__group task-hub__place task-hub__shown' });
        this.el = group;
        this.note = shownRow(group, 'note', t('modal.note'), 'file-text', menus, () => FieldMenus.noteCopies(this.place?.note || null));
        this.noteRow = this.note.row;
        // A heading not read yet, and the note's end, show no heading to copy.
        this.heading = shownRow(group, 'heading', t('modal.heading'), 'heading', menus, () => {
            const heading = this.place?.heading;
            return copyItems(typeof heading === 'string' ? heading : '');
        });
        this.parent = shownRow(group, 'parent', t('modal.parentTask'), 'arrow-up', menus, () => copyItems(this.place?.parent ?? ''));
        if (options.why !== undefined) group.createDiv({ cls: 'tv-form__says' }).createDiv({ cls: 'tv-form__info', text: options.why });
        this.refresh();
    }

    focus(): null {
        return null;
    }

    /** It has no field to shut. */
    setEnabled(_enabled: boolean): void { }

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

/** A form row with no field, where its value is shown, and its menu (…). */
interface ShownRow {
    row: HTMLElement;
    value: HTMLElement;
    menu: FieldMenuButton;
}

/**
 * A form row of `label` with no field, keyed `at`. Its menu (…) after the
 * value holds `items`, which copy what the row shows, and is shown while
 * there are any. It stands over no field, and takes a press whenever the
 * place is shown: copying writes nothing.
 */
function shownRow(group: HTMLElement, at: string, label: string, icon: string, presenter: MenuPresenter, items: () => FieldMenuItem[]): ShownRow {
    const row = group.createDiv({ cls: 'tv-form__row' });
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
