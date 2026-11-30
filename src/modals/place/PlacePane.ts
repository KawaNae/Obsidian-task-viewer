import { TFolder, type App, type TAbstractFile } from 'obsidian';
import { t } from '../../i18n';
import { logError } from '../../log/log';
import type { DestinationAsk } from '../../services/data/NotePlaces';
import { notWritten, refusalText, type WriteAnswer } from '../../services/operations/WriteAnswer';
import type { FieldFocus } from '../../utils/FieldFocus';
import { placeFocus } from '../../views/sharedUI/FocusPlacement';
import { keyOf } from '../../views/sharedUI/PressCommit';
import { IssueBoard, type FormIssue } from '../form/FormIssue';
import { DestinationField } from '../noteops/DestinationField';
import type { HubPlace } from '../hub/HubHost';
import { PlaceFields, type PlaceField, type PlaceFieldsHost, type PlaceSurface, type PlaceViewState, type VaultChange, type VaultChanges } from './PlaceFields';

/** The fields in the order they stand. */
const PLACE_FIELDS: readonly PlaceField[] = ['note', 'heading'];

/** What the place's fields open with, and whom they tell. */
export interface PlacePaneOptions {
    /** The fields as they open: the note, and the heading (empty for the note's end). */
    initial: DestinationAsk;
    /** Whom the fields tell what they name (the hub's host), and who reads it. */
    host: PlaceFieldsHost;
    /**
     * Who says what is under the fields: the fields, of what they read
     * (`PlaceFields.state`), or the host, of the answers it is told, drawn
     * by {@link PlacePane.render}. The fields, when none is said.
     */
    says?: 'fields' | 'host';
    /** Enter in a field, when it is not picking from a list; none, it does nothing, what the fields name told as it is typed. */
    onEnter?(): void;
    /**
     * Make the note at `path`, with nothing put in it, of what its path
     * says (`CreatePlaces.openNote`): whether it is there now, and why not,
     * the refusal said here rather than in a notice. None, no note is
     * offered to be made before the task.
     */
    make?(path: string): Promise<WriteAnswer>;
}

/**
 * The place's fields of a hub, as they look: a group of the form's basic
 * tab (`tv-form__group`, its first, above the name) holding the note and the heading
 * (`DestinationField`), and what is said of each under it (`IssueBoard`).
 * The hub on a task not written yet holds it, and the hub on a row while it
 * moves the row, in the place of where the row stands (`RowPlace`). It
 * draws what it is told (`PlaceViewState`) and does nothing of its own; the
 * logic is `PlaceFields`, and what is said under the fields is theirs or
 * the host's (`PlacePaneOptions.says`). It is built of the form's shared
 * pieces (`_form.css`), as the form's other groups are; the title and the
 * buttons are the hub's.
 *
 * Where its focus goes is the first field an error is said under, the
 * note's and then the heading's, else the note's: the field to mend first.
 * The caret goes after its text, a note's name and a heading having no
 * fixed shape and being mended as often as replaced. Its fields are shut
 * with the form's while a create or a move is under way.
 *
 * Where the fields name a note to make (`PlaceViewState.made`), the note
 * field's first issue, which says the note is made, offers to make it now
 * (`PlacePaneOptions.make`), before the task: a button after the text, as
 * a press of the hub's that commits what is typed first. It is the note
 * that issue says, the one in sight as it is pressed. Pressed, it reads as
 * creating and cannot be pressed until the fields answer otherwise: made,
 * they read the note there as the vault tells of it (`PlaceFields`), and
 * the issue and the button go; not made, it can be pressed again, and why
 * is said under the note field, an error, until the field is typed in, the
 * button pressed again, or the fields name another note or a note there
 * (no notice: the hub says its writes' refusals inside). A press answers
 * only while it is the one under way: once the fields name another note,
 * or it is pressed again, an earlier press's answer is not taken. It is
 * shut with the fields. Gone with the focus on it, the
 * focus goes where the pane's goes ({@link focus}); drawn anew with it, it
 * keeps it.
 */
export class PlacePane implements HubPlace, PlaceSurface {
    /** The group, the one element it puts in the form. */
    readonly el: HTMLElement;
    private readonly field: DestinationField;
    private readonly issues: IssueBoard<PlaceField>;
    private readonly fields: PlaceFields;
    private readonly make: ((path: string) => Promise<WriteAnswer>) | null;
    /** What was last told to be drawn. */
    private state: PlaceViewState = { headings: [], issues: [], made: null };
    /**
     * The press under way, of the note pressed to be made: from the press
     * until the fields name another, or it was not made. Its answer is
     * taken only while it is this press, so a press the fields named
     * another note since, or a later press came after, hands on nothing.
     */
    private making: { path: string } | null = null;
    /** Why the note pressed to be made was not, said until the field is typed in, the button pressed again, or the fields name another note or a note there. */
    private notMade: { path: string; why: string } | null = null;
    private enabled = true;
    private disposed = false;

    /** Build the group at the end of `parent`, among the form's groups. */
    constructor(app: App, parent: HTMLElement, opts: PlacePaneOptions) {
        const group = parent.createDiv({ cls: 'tv-form__group task-hub__place' });
        this.el = group;
        this.make = opts.make ?? null;
        this.field = new DestinationField(app, group, {
            initial: opts.initial,
            onChange: () => {
                if (this.notMade !== null) {
                    this.notMade = null;
                    this.draw();
                }
                this.fields.fieldsChanged(this.field.ask());
            },
            onEnter: () => opts.onEnter?.(),
        });
        // Every issue is of a field, said under its row; the group stands for any with no row.
        this.issues = new IssueBoard<PlaceField>({ field: (at) => this.field.slot(at), form: group });

        // What the fields show as they open, not the options they were built
        // from: the logic asks of what the user sees, by construction.
        this.fields = new PlaceFields(this.field.ask(), opts.host, opts.says === 'host' ? null : this, vaultChanges(app.vault));
    }

    focus(): FieldFocus<HTMLElement> {
        const wrong = PLACE_FIELDS.find(at => this.issues.has('error', at));
        return this.field.focus(wrong ?? 'note');
    }

    setEnabled(enabled: boolean): void {
        this.field.setEnabled(enabled);
        if (enabled === this.enabled) return;
        this.enabled = enabled;
        this.draw();
    }

    /** Name the note at `path`, as one picked from the note field's list: the fields are read again, as when typed in. Nothing while they are shut. */
    nameNote(path: string): void {
        if (this.enabled) this.field.nameNote(path);
    }

    /** Nothing to draw again: its fields hold what the user typed, and the host follows them, not they the host. */
    refresh(): void { }

    /** Have the fields read what they hold again, as the host asks (`PlaceFields.readAgain`). */
    readAgain(): void {
        this.fields.readAgain();
    }

    dispose(): void {
        this.disposed = true;
        this.fields.dispose();
    }

    /** The note's headings for the heading field to offer, and what is said under the fields. */
    render(state: PlaceViewState): void {
        this.state = state;
        if (this.making !== null && state.made !== this.making.path) this.making = null;
        if (this.notMade !== null && state.made !== this.notMade.path) this.notMade = null;
        this.field.offerHeadings(state.headings);
        this.draw();
    }

    /** What is said under the fields: what was told, the button to make the note after the issue saying it is made, and why it was not. */
    private draw(): void {
        const { issues, made } = this.state;
        const first = made !== null && this.make ? issues.findIndex(issue => issue.at === 'note') : -1;
        const had = this.active();
        const drawn: FormIssue<'note' | 'heading'>[] = issues.map((issue, i) => (i !== first ? issue : {
            ...issue,
            action: {
                label: t(this.making?.path === made ? 'modal.destination.making' : 'modal.destination.makeNow'),
                disabled: !this.enabled,
                busy: this.making !== null,
                run: () => { void this.makeNote(made!); },
            },
        }));
        if (this.notMade !== null) drawn.push({ at: 'note', tone: 'error', text: this.notMade.why });
        this.issues.set('place', drawn);
        // The board puts the focus on the button drawn anew; the button gone
        // with the focus on it (the note made), the focus would fall to the page.
        const now = this.active();
        if (isMakeButton(had) && !(now !== had && isMakeButton(now))) placeFocus(this.focus());
    }

    private active(): HTMLElement | null {
        return (this.el.ownerDocument?.activeElement as HTMLElement | null | undefined) ?? null;
    }

    /** Make the note at `path`, as its button was pressed: drawn as creating until the fields name another, or it was not made. */
    private async makeNote(path: string): Promise<void> {
        if (!this.make || this.making !== null || !this.enabled) return;
        const press = { path };
        this.making = press;
        this.notMade = null;
        this.draw();
        const answer = await this.make(path).catch((e: unknown) => {
            logError(`[PlacePane] the note could not be made: ${e instanceof Error ? e.message : String(e)}`);
            return notWritten();
        });
        if (this.disposed || this.making !== press) return;
        // Made, the fields read it as the vault tells of it; asked here too, should the vault tell of nothing (a note there already).
        if (answer.written) {
            this.fields.readAgain();
            return;
        }
        this.making = null;
        this.notMade = { path, why: `${t('modal.destination.notMade')} ${refusalText(answer.refused)}` };
        this.draw();
    }
}

/** The vault's changes to its notes and folders, as the place fields listen to them. */
export function vaultChanges(vault: App['vault']): VaultChanges {
    return {
        on(listener) {
            const tell = (kind: VaultChange['kind'], file: TAbstractFile, oldPath?: string) => {
                listener({ kind, path: file.path, ...(oldPath !== undefined && { oldPath }), folder: file instanceof TFolder });
            };
            const refs = [
                vault.on('create', (file) => tell('create', file)),
                vault.on('modify', (file) => tell('modify', file)),
                vault.on('delete', (file) => tell('delete', file)),
                vault.on('rename', (file, oldPath) => tell('rename', file, oldPath)),
            ];
            return () => refs.forEach(ref => vault.offref(ref));
        },
    };
}

/** Whether `el` is the button that makes the note (its issue said of the note field). */
function isMakeButton(el: HTMLElement | null): boolean {
    return !!el && keyOf(el)?.startsWith('issue:note:') === true && el.classList?.contains('tv-form__issue-action') === true;
}
