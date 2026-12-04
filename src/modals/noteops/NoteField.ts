import type { App } from 'obsidian';
import { t } from '../../i18n';
import type { NoteAsk } from '../../services/data/NoteName';
import type { FieldFocus, SelectionOnFocus } from '../../utils/FieldFocus';
import { NoteSuggest } from '../../suggest/NoteSuggest';
import { createClearableInput, type FieldEnd } from '../form/ClearableInput';
import { onFormEnter } from '../form/formEnter';
import { TextPick } from '../form/TextPick';
import { createFormRow } from '../form/formRow';

/**
 * How the text of a field that names a note or a heading is met as the
 * focus comes to it: the caret after it. Such a name has no fixed shape, and
 * is mended (a part of it changed, `Tasks` to `Tasks 2`) as often as
 * replaced; the field's × (the hub's …, Clear value) empties it for a name
 * typed anew.
 */
export const NAME_ON_FOCUS: SelectionOnFocus = 'end';

/** What a {@link NoteField} opens with, and whom it tells. */
export interface NoteFieldOptions {
    initial: NoteAsk;
    /** Whether the targets of unresolved links are offered: a name of a note the form may make. */
    offersUnresolved: boolean;
    /** The field was typed in, or a candidate picked. */
    onChange: () => void;
    /** Enter in the field, when it is not picking from its list. */
    onEnter: () => void;
    /** What stands at the field's end and empties it, built in the field's box: a × (`createClearableInput`) where none is given. */
    end?: (box: HTMLElement, input: HTMLInputElement) => FieldEnd;
}

/**
 * The field that names a note: a form row with its icon, as the hub's rows
 * are, searched by name or folder among the vault's notes and aliases, and
 * the unresolved links for a form that may make the note one names, as
 * Obsidian's `[[` lists them (`NoteSuggest`). The hub moving a row, the
 * place tab of the hub on a task to make and the sidebar's section dialog
 * name a note with it.
 *
 * It holds the text typed and the note picked (`NoteAsk`). A note picked,
 * or an alias of one, puts the note's name in the field and is held as
 * picked, so that a name other notes share still names that note; a note
 * the form opens the field on is held so too, and names its path even while
 * no note is there. The note is picked while the field holds the text the
 * pick put in, typed back or not, and the text is read on its own while it
 * differs (`TextPick`). An unresolved link picks none and puts its text in,
 * which names the note the form makes. What stands at its end (`end`: a ×,
 * the focus left in the field, or the hub's …) empties it as deleting the
 * text does (`createClearableInput`). Which note that is, and what is said of it
 * under the row ({@link says}), is the form's to find out.
 */
export class NoteField {
    readonly input: HTMLInputElement;
    /** The line under the row, where what is said of the note goes. */
    readonly says: HTMLElement;
    private readonly suggest: NoteSuggest;
    /** What empties the field, at its end: a ×, or the hub's …. */
    private readonly end: FieldEnd;
    /** The path of the note picked. */
    private readonly picked: TextPick<string>;
    /** Whom a change of the field is told to. */
    private readonly changed: () => void;

    constructor(app: App, container: HTMLElement, opts: NoteFieldOptions) {
        const { row, says } = createFormRow(container, t('modal.note'), { icon: 'file-text' });
        this.says = says;
        ({ input: this.input, end: this.end } = createClearableInput(row, t('modal.notePlaceholder'), opts.end));
        this.input.value = opts.initial.text;
        this.end.sync();
        this.picked = new TextPick(opts.initial.picked, opts.initial.text);
        this.input.addEventListener('input', () => opts.onChange());
        this.suggest = new NoteSuggest(app, this.input, {
            kinds: { attachments: false, aliases: true, unresolved: opts.offersUnresolved },
            pick: (candidate) => {
                if (candidate.kind === 'unresolved') this.put(null, candidate.linkpath);
                else this.put(candidate.file.path, candidate.file.basename);
            },
        });
        this.changed = opts.onChange;
        onFormEnter(this.input, () => opts.onEnter(), { takesEnter: () => this.suggest.listShown });
    }

    /**
     * Name the note at `path`, as one picked from the list is: its name in
     * the field, the note held as picked, whether it is there yet or not.
     */
    name(path: string): void {
        this.put(path, (path.split('/').pop() ?? path).replace(/\.md$/i, ''));
    }

    /** Put `text` in the field, `picked` the note it names (none: the text read on its own), and tell of it as a pick. */
    private put(picked: string | null, text: string): void {
        this.picked.pick(picked, text);
        this.input.value = text;
        this.end.sync();
        this.changed();
    }

    /** The focus on the field, its text met as a name's is ({@link NAME_ON_FOCUS}). */
    focus(): FieldFocus<HTMLElement> {
        return { to: this.input, selection: NAME_ON_FOCUS };
    }

    /** The field taking input or not, what stands at its end with it. */
    setEnabled(enabled: boolean): void {
        this.input.disabled = !enabled;
        this.end.sync();
    }

    /** What the field holds now. */
    ask(): NoteAsk {
        const text = this.input.value;
        return { text, picked: this.picked.of(text) };
    }
}
