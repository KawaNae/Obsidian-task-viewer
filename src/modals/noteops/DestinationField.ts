import type { App } from 'obsidian';
import { t } from '../../i18n';
import type { DestinationAsk } from '../../services/data/NotePlaces';
import { ShownSuggest } from '../../suggest/ShownSuggest';
import { createClearableInput, emptyField, type FieldEnd } from '../form/ClearButton';
import { FieldMenuButton, copyItems, type FieldMenuItem } from '../form/FieldMenuButton';
import { FieldMenus } from '../hub/fields/FieldMenus';
import type { MenuPresenter } from '../../interaction/menu/MenuPresenter';
import { onFormEnter } from '../form/formEnter';
import { createFormRow } from '../form/formRow';
import type { IssueSlot } from '../form/FormIssue';
import type { FieldFocus } from '../../utils/FieldFocus';
import { NAME_ON_FOCUS, NoteField } from './NoteField';

/** What a {@link DestinationField} opens with, and whom it tells. */
export interface DestinationFieldOptions {
    /** The fields as they open: the note, and the heading. */
    initial: DestinationAsk;
    /** A field was typed in, or a note or a heading was picked. */
    onChange: () => void;
    /** Enter in a field, when it is not picking from a list. */
    onEnter: () => void;
    /** Where the fields' menus (…) are shown. */
    menus: MenuPresenter;
    /** The path of the note the fields name, as last read: there, or to be made; null where they name none. */
    notePath: () => string | null;
}

/**
 * Where lines go: a note (`NoteField`), and a heading in it, the note's
 * headings suggested: two form rows, each with its icon, as the hub's rows
 * are. The place's fields of a hub hold it (`PlacePane`): on a task to
 * make, and on a row while the hub moves it.
 * The heading field left empty stands for the note's end, under no
 * heading, for every form (`NotePlaces.readPlace` reads it so); the field
 * says so in its place. Each field's … (`FieldMenuButton`, as the hub's
 * other fields have) copies what it names and empties it as deleting its
 * text does (`createClearableInput`): the note field copies the note's
 * name and its path, as last read; the heading field, the heading as typed,
 * with no `#`. Neither moves the focus. It is shown while the field holds
 * a text.
 *
 * It holds what the user typed and nothing of the operation it is for:
 * what the note is, which headings it has and whether a field is wrong are
 * the form's to find out ({@link offerHeadings}) and to say, under the
 * field's row ({@link slot}).
 */
export class DestinationField {
    private readonly note: NoteField;
    private readonly headingInput: HTMLInputElement;
    private readonly headingClear: FieldEnd;
    private readonly headingSays: HTMLElement;
    private readonly headingSuggest: HeadingSuggest;

    constructor(app: App, container: HTMLElement, opts: DestinationFieldOptions) {
        /** The field's …: what `copies` copies of its text, then Clear value; none while it holds no text. */
        const menuEnd = (at: 'note' | 'heading', copies: (text: string) => FieldMenuItem[]) => (box: HTMLElement, input: HTMLInputElement): FieldEnd =>
            new FieldMenuButton(box, {
                label: t('modal.hub.fieldMenu', { field: t(at === 'note' ? 'modal.note' : 'modal.heading') }),
                key: `place:${at}:menu`,
                fields: () => [input],
                menu: () => {
                    const text = input.value.trim();
                    return { heads: [], items: text === '' ? [] : [...copies(text), FieldMenus.clear(() => emptyField(input))] };
                },
                presenter: opts.menus,
                disabled: () => input.disabled,
            });
        this.note = new NoteField(app, container, {
            initial: opts.initial.note,
            // A send makes the note an unresolved link names.
            offersUnresolved: true,
            onChange: opts.onChange,
            onEnter: opts.onEnter,
            end: menuEnd('note', () => FieldMenus.noteCopies(opts.notePath())),
        });

        const { row, says } = createFormRow(container, t('modal.heading'), { icon: 'heading' });
        this.headingSays = says;
        const heading = createClearableInput(row, t('modal.destination.headingEmpty'), menuEnd('heading', text => copyItems(text)));
        this.headingInput = heading.input;
        this.headingClear = heading.end;
        this.headingInput.value = opts.initial.heading;
        this.headingClear.sync();
        this.headingInput.addEventListener('input', () => opts.onChange());
        this.headingSuggest = new HeadingSuggest(app, this.headingInput);
        onFormEnter(this.headingInput, () => opts.onEnter(), { takesEnter: () => this.headingSuggest.listShown });
    }

    /** What the fields hold now. */
    ask(): DestinationAsk {
        return { note: this.note.ask(), heading: this.headingInput.value };
    }

    /** Name the note at `path` in the note field, as one picked from its list (`NoteField.name`), the heading left as it is. */
    nameNote(path: string): void {
        this.note.name(path);
    }

    /** Both fields taking input or not, their … with them. */
    setEnabled(enabled: boolean): void {
        this.note.setEnabled(enabled);
        this.headingInput.disabled = !enabled;
        this.headingClear.sync();
    }

    /** The headings the heading field suggests: the note's, as the form found them. */
    offerHeadings(headings: readonly string[]): void {
        this.headingSuggest.headings = headings;
    }

    /** Where what is said of the note, or of the heading, goes: its input and the line under its row. */
    slot(at: 'note' | 'heading'): IssueSlot {
        return at === 'note'
            ? { input: this.note.input, message: this.note.says }
            : { input: this.headingInput, message: this.headingSays };
    }

    /** The focus on the note field, or on the heading, its text met as a name's is. */
    focus(at: 'note' | 'heading'): FieldFocus<HTMLElement> {
        return at === 'note' ? this.note.focus() : { to: this.headingInput, selection: NAME_ON_FOCUS };
    }
}

/** The headings of a note, those that hold what is typed, each once, in the order they stand. */
class HeadingSuggest extends ShownSuggest<string> {
    headings: readonly string[] = [];

    constructor(app: App, private readonly field: HTMLInputElement) {
        super(app, field);
    }

    protected getSuggestions(query: string): string[] {
        const lower = query.trim().toLowerCase();
        return [...new Set(this.headings)].filter(name => name.toLowerCase().includes(lower));
    }

    renderSuggestion(name: string, el: HTMLElement): void {
        el.setText(name);
    }

    protected pick(name: string): void {
        this.field.value = name;
        this.field.trigger('input');
        this.close();
    }
}
