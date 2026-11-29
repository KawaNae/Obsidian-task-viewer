import { t } from '../../i18n';
import type { Task, TaskViewerSettings } from '../../types';
import type { TaskLookup } from '../../services/display/DisplayTaskConverter';
import { inheritanceAt, sectionAt, type Inheritance } from '../../services/data/Inheritance';
import { inheritedAt, valuesIn, type InheritedValue } from '../../services/data/InheritedValues';
import { NoteName } from '../../services/data/NoteName';
import type { NoteOps, SendPreview, SendResult } from '../../services/data/NoteOps';
import type { DestinationAsk, PlaceAnswer, PlaceFound } from '../../services/data/NotePlaces';
import { RowDraft, type RowDraftRefusal } from '../../services/data/RowDraft';
import { withPlace, type DraftAt } from '../../services/data/TaskDraft';
import type { SubtreeReplacement } from '../../services/persistence/TaskOps';
import { splitLines } from '../../services/persistence/FileLines';
import type { NoteSpot, NoteValue } from '../../services/persistence/Notes';
import { refusalText } from '../../services/operations/WriteAnswer';
import { logWarn } from '../../log/log';
import { SubtreeFrame } from '../../services/persistence/utils/SubtreeFrame';
import type { FormIssue } from '../form/FormIssue';
import { SendDialog, initialAsk, type RowStand, type SendHost, type SendSurface, type SendViewState } from '../noteops/SendDialog';
import type { PlaceFieldsHost } from '../place/PlaceFields';
import type { HubDraft, HubShut } from './HubHost';
import { MovePlans, type MoveChoice, type MoveKey, type MovePlace, type MovePlan, type MoveShown, type MoveStep } from './MovePlan';
import { MoveSource } from './MoveSource';

/**
 * What the fields of where the row goes open with: where it stands now (its
 * note, and the heading it stands under, none above the note's first), or
 * where a send of it goes unless the user says otherwise (`initialAsk`).
 */
export type MoveStart = 'here' | 'defaults';

/** What a move asks of the notes: where its fields name and what the row meets there, the open timers, and the send. */
export type MoveOps = Pick<NoteOps, 'readDestination' | 'destinationFacts' | 'timersRefuse' | 'send'>;

/** Where the row goes, as the hub's place draws it while the move lasts (`RowPlace`): the send's state, and the place fields, read again as the send asks. */
export interface MoveView extends SendSurface {
    readAgain(): void;
}

/** What a move tells the hub it is in. */
export interface MoveHost {
    /**
     * What the move says of itself as a whole, above its write: what the
     * timers keep, what a move is asked in spite of, why the last was not
     * made, and why none can be asked once the row changed or was lost.
     */
    say(issues: readonly FormIssue<never>[]): void;
    /** Why a change of a field was not taken into the draft; null takes back what was said. */
    refuse(why: string | null): void;
    /** The draft changed: the card and the fields draw it. */
    drafted(): void;
    /**
     * The draft was put where the fields name, its values filled as they
     * are now: the fields take it again, the row of buttons is drawn, and
     * the card, as a task to make put in a place is drawn (`drawPlaced`).
     */
    placed(): void;
    /** The move started or stopped being under way: the fields are shut while it is. */
    underWay(): void;
    /** Whether a move may be asked, or is under way, may have changed: the row of buttons draws it again. */
    showDraft(): void;
    /** Write as the write button does: Enter in a field of where the row goes, and Mod+Enter in the source. */
    submit(): void;
    /** Put in what is typed in the fields, as a close saves it (`HubForm.putTyped`): whether all of it was. */
    putTyped(): boolean;
    /** The source opened on the draft, or closed: the fields are shut, or open again, as the move answers (`shut`). */
    sourceChanged(): void;
    /** The source's text changed: a question put of what the move holds is withdrawn, as typing in a field withdraws it. */
    edited(): void;
    /** The draft and where it goes are thrown away: the hub writes each change as it comes again. */
    leave(): void;
    /** The row went: the hub closes, asking nothing. */
    close(): void;
}

/** What a move of one row is made of: the row as the disk holds it, and what it asks and tells. */
export interface MoveDeps {
    settings: TaskViewerSettings;
    /** One level of indentation (`ObsidianConfig.indentUnit`). */
    unit: string;
    ops: MoveOps;
    host: MoveHost;
}

/**
 * The hub on a row while it moves the row: what the fields change is held
 * in a draft of the row (`RowDraft`) and written to no note; where the row
 * goes is the send dialog's (`SendDialog`), drawn in the hub's place
 * (`MoveView`), whose fields (`PlaceFields`) tell the move what they name
 * (`PlaceFieldsHost`: read by `NoteOps.readDestination`), which it hands
 * on to the dialog; the move writes both at once (`NoteOps.send`, the
 * draft as the row's replacement). It is the hub's write while it lasts
 * (`HubDraft`: [Move]), and the send's host (`SendHost`). The source mode
 * shows the draft as text meanwhile, on the move's seat (`seat`,
 * `MoveSource`): what is typed there goes into the draft, not a note.
 *
 * - It opens on `preview`, a row the disk holds as the index's copy reads
 *   it (`NoteOps.previewSend`): the draft opens as that row, and the send
 *   goes from it (`SendRow.base`).
 * - A move is a new task made with its fields filled with the values the
 *   row has now. The card and the fields show the draft where the fields
 *   name (`withPlace`): what it inherits there, in that note. Each place
 *   they answer fills the draft as the plan of the move says (`MovePlan`):
 *   a value the row had from where it stands and the place does not give
 *   is written as the row's own, so the row keeps it; so is one each of
 *   its children and theirs had, which inherit nothing of the row. While the fields name
 *   no one place (no note, more than one, a heading written more than
 *   once, a note not read, or being read), the draft is shown, and filled,
 *   as at the last place they named. Into a new note, the values the row
 *   inherits where it stands are written, each in its layer
 *   (`InheritedValues.valuesIn`, {@link newNoteValues}): what a line put
 *   there inherits is read of the note as the move makes it of them, so the
 *   draft is shown as it inherits it there, the same values from that
 *   note's lines, and nothing is filled.
 * - A move to where the row stands is not asked (`SendOptions.stands`): its
 *   note, under the heading it stands under.
 * - Once the index's row is no longer the one it opened on (changed from
 *   outside, or lost), the draft stays and no move is asked: the send would
 *   be refused, and the draft is the user's work. Cancel is the way out.
 *   Whether it changed is read from the index's row each time it is told
 *   ({@link follow}), not from being told.
 * - While the source is open, no field takes a change (`shut`), where the
 *   row goes among them: the source's drafts are taken in on the mark it
 *   opened on, which a field's change, or a fill for another place, would
 *   end. [Move] takes the source's text in first, and is not asked when it
 *   does not take.
 * - Throwing it away (cancel) asks of what it would lose where the draft
 *   is not what the move alone would have filled it with, or where it goes
 *   is not what it opened with, or the source holds what the draft has not
 *   taken in (`changed`); thrown away, the source closes.
 *   It is not thrown away while the move is under way: cancel then is a
 *   close, which waits for it (`HubDraft.writing`).
 * - While the source holds a text the draft has not taken in, a move is
 *   asked as where the row goes and the row say, what the timers keep of
 *   the draft's lines asked once [Move] has taken the text in
 *   (`draftsTaken`): a text typed back after a move they kept may be moved.
 * - A move made for the row closes the hub; one not made keeps the draft
 *   and says why above the write; one made in part (the row landed and its
 *   note refused to let it go) says why and offers no move again.
 */
export class RowMove implements HubDraft, SendHost, SendSurface, PlaceFieldsHost {
    readonly label = t('modal.send.send');
    readonly busyLabel = t('modal.send.sending');
    readonly discardAsk = t('modal.hub.move.discardAsk');
    readonly discard = (): void => {
        this.seat.end();
        this.deps.host.leave();
    };
    /** The fields of where the row goes as it opened. */
    readonly initial: DestinationAsk;
    /** The source's seat while the move lasts: the draft as text. */
    readonly seat: MoveSource;
    private readonly draft: RowDraft;
    /** The plan of the move: which keys the place makes a difference to, and each one's choice and value. */
    private plan: MovePlan;
    /** Where the draft is shown: the note the fields last named one place in, and what a line put there inherits. */
    private at: DraftAt;
    /**
     * The draft as the move alone would have it: the row as it opened,
     * filled for each place answered as the draft is, with nothing the user
     * changed. What {@link changed} compares the draft with.
     */
    private readonly untouched: { draft: RowDraft; plan: MovePlan };
    private readonly dialog: SendDialog;
    private readonly row: Task;
    /** The values the row inherits where it stands, each in the layer it came from: written into a new note it goes to. */
    private readonly carried: readonly InheritedValue[];
    private ask: DestinationAsk;
    /** The send's state as last drawn, for a view that comes later. */
    private shown: SendViewState | null = null;
    private view: MoveView | null = null;
    /** Why no move can be asked: the row changed outside, or was lost; null while it is the one opened on. */
    private stale: string | null = null;
    private sending = false;
    /** The move asked last, resolving to whether it was made for the row; null before any. */
    private asked: Promise<boolean> | null = null;
    /** The move was made for the row: the hub closes. */
    private made = false;
    /** Whether the send was last drawn with the source's text all taken into the draft (`draftsTaken`). */
    private judgedTaken = true;
    /** The hub closed, or the move was thrown away: an answer that comes after comes to nothing. */
    private disposed = false;
    /**
     * The draft was not filled for the last place answered: it came while
     * the source was open, or the draft refused the fill (lines the source
     * mends). No move is asked until it is read again, as the source goes
     * back, and filled for.
     */
    private unfilled = false;
    /**
     * Why the draft refused the fill for the place the fields last answered
     * (`fill`): no move is asked to it, and why is said above the write
     * until an answer comes that it is not refused for.
     */
    private fillRefused: string | null = null;

    constructor(private readonly preview: SendPreview, start: MoveStart, private readonly deps: MoveDeps) {
        const snapshot = preview.rows[0];
        this.row = snapshot.task;
        this.carried = inheritedAt(snapshot.lines, this.row.line, deps.settings);
        this.draft = RowDraft.of(snapshot, deps.settings, deps.unit);
        this.plan = MovePlans.start(this.draft.byLine());
        this.untouched = { draft: RowDraft.of(snapshot, deps.settings, deps.unit), plan: this.plan };
        this.at = { file: this.row.file, ...standing(this.row) };
        const stands: RowStand = {
            note: this.row.file,
            heading: sectionAt(snapshot.lines, this.row.line, deps.settings)?.heading?.text ?? null,
        };
        this.initial = start === 'here'
            ? { note: NoteName.askOf(stands.note), heading: stands.heading ?? '' }
            : initialAsk(preview);
        this.ask = this.initial;
        const host = deps.host;
        this.seat = new MoveSource(this.draft, {
            sending: () => this.sending,
            stale: () => this.stale !== null,
            // Where the move writes the text: a link spelt from there
            // resolves once it is moved. While the fields name no one note,
            // the row's.
            linkSource: () => this.dialog.notePath() ?? this.row.file,
            putTyped: () => host.putTyped(),
            refusal: (refused) => this.refusalOf(refused),
            drafted: () => this.drafted(),
            changed: () => {
                host.sourceChanged();
                if (this.unfilled && !this.seat.isOpen()) {
                    this.unfilled = false;
                    this.readAgain();
                }
            },
            submit: () => host.submit(),
            edited: () => {
                host.edited();
                // A text not taken in leaves what the timers keep unasked until [Move]: whether a move may be asked is drawn again.
                if (this.draftsTaken() !== this.judgedTaken) this.dialog.draftsChanged();
            },
        });
        this.dialog = new SendDialog(preview, this, this, { stands });
    }

    /** The row as the draft reads, where the fields last named one place: what the card and the fields show. */
    task(): Task {
        return withPlace(this.draft.task(), this.at);
    }

    /**
     * The rows of the draft as it reads now, by name, where the fields last
     * named one place: the row, and the rows of its subtree
     * (`RowDraft.descendants`), whose names are those the row's children
     * name, each inheriting as the row does there. The card draws its
     * children from these.
     */
    cardRows(): TaskLookup {
        const rows = new Map([this.draft.task(), ...this.draft.descendants()].map(row => [row.id, withPlace(row, this.at)]));
        return (id) => rows.get(id);
    }

    /**
     * Take a field's change into the draft: whether it was taken, why not
     * said by the host. None while the move is under way, nor while the
     * source is open: its drafts are taken in on the mark it opened on.
     */
    put(updates: Partial<Task>): boolean {
        if (this.sending || this.seat.isOpen()) return false;
        // A custom property put in stands where the move keeps it, as a choice puts it.
        const refused = this.draft.apply(MovePlans.ordered(this.plan, this.draft.byLine(), updates));
        if (refused) {
            this.deps.host.refuse(this.refusalOf(refused));
            return false;
        }
        this.drafted();
        return true;
    }

    /** The rows of the row's keys where the fields last named one place, as the draft holds them (`MovePlans.shown`). */
    rows(): MoveShown {
        return MovePlans.shown(this.plan, this.draft.byLine());
    }

    /**
     * Set the choice of `key` for the subtree, or of every key the row makes
     * a row of (`'all'`), as a field's change is taken (`put`): what the plan
     * answers is put into the draft's rows, all of it or none, and the card,
     * the fields and where the row goes draw it. One the draft refuses is
     * said, the plan as it was before it, and the fields draw the choice the
     * draft still holds. None while the move is under way, nor while the
     * source is open: its drafts are taken in on the mark it opened on.
     */
    choose(key: MoveKey | 'all', choice: MoveChoice): void {
        if (this.shut() !== null) return;
        const step = key === 'all'
            ? MovePlans.chooseAll(this.plan, this.draft.byLine(), choice)
            : MovePlans.choose(this.plan, this.draft.byLine(), key, choice);
        const taken = takeStep(this.draft, this.plan, step);
        if (taken.refused) {
            this.deps.host.refuse(this.refusalOf(taken.refused));
            this.deps.host.drafted();
            return;
        }
        this.plan = taken.plan;
        this.drafted();
    }

    /** The draft changed: the plan reads it, the last refusal is taken back, and the card, the fields and where the row goes read it. */
    private drafted(): void {
        this.plan = MovePlans.drafted(this.plan, this.draft.byLine());
        this.deps.host.refuse(null);
        this.deps.host.drafted();
        this.dialog.draftsChanged();
    }

    /**
     * Why a change was not taken into the draft, as a write refused for it
     * is said. A property's lines are told by where they stand under the
     * row: the draft's lines are on no disk, and the row's line in the note
     * is not where they would be found. They are mended in the source, or,
     * where the source does not open on the draft, in the editor once the
     * move is thrown away.
     */
    private refusalOf(refused: RowDraftRefusal): string {
        if (refused.kind === 'not-task') return t('modal.hub.source.notTask');
        if (refused.kind === 'property') {
            const opens = SubtreeFrame.open(this.draft.subtree(), this.deps.unit).open;
            return t(opens ? 'modal.hub.move.refusedProperty' : 'modal.hub.move.refusedPropertyShut', {
                key: refused.key,
                line: String(refused.line - this.row.line),
            });
        }
        return refusalText({ file: this.row.file, reason: refused, subject: this.row.content });
    }

    /**
     * How far the fields take no edit: the whole form while the move is
     * under way; every field while the source is open on the draft, where
     * the row goes among them, the move still asked of as it is thrown away;
     * none else.
     */
    shut(): HubShut | null {
        if (this.sending) return { reach: 'form', why: t('modal.hub.move.formShut') };
        if (this.seat.isOpen()) return { reach: 'fields', why: t('modal.hub.move.sourceShut') };
        return null;
    }

    // ==================== PlaceFieldsHost ====================

    /** What the fields of where the row goes name, as they hold it now: what they hold is kept, for whether there is a change to lose. */
    read(ask: DestinationAsk): ReturnType<PlaceFieldsHost['read']> {
        this.ask = { ...ask };
        return this.deps.ops.readDestination(this.preview, ask);
    }

    reading(): void {
        this.dialog.reading();
    }

    /**
     * The fields' answer: the draft is put in the place it names, filled for
     * it, before the send is told, so that what the send asks of the draft
     * is of the draft filled; then the card and the fields draw it. An
     * answer naming no one place leaves the draft where it was. No move is
     * asked to a place the draft is not filled for: a fill the draft refuses
     * is told the send as the place read, the draft held as none
     * (`drafts`), why said above the write until another answer; one that
     * throws, as a place not read. Nor is one asked to a place the draft
     * waits to be filled for until the source goes back: the send is not
     * told, and stays waiting for the answer, what the last said kept.
     */
    answered(answer: PlaceAnswer): void {
        if (this.disposed) return;
        const place = MovePlans.placeOf(answer.kind === 'to' ? { kind: 'to', place: this.madeOf(answer.place) } : answer);
        if (!place || answer.kind !== 'to') {
            this.fillRefused = null;
            this.dialog.answered(answer);
            return;
        }
        const filled = this.fill(answer.place, place);
        if (filled === 'waits') return;
        if (filled === 'failed') {
            this.dialog.answered({ kind: 'unread' });
            return;
        }
        this.dialog.answered(answer);
        if (filled === 'filled') this.deps.host.placed();
    }

    /**
     * Fill the draft for `place`, the note `found` names, and then the draft
     * as the move alone has it: whether the draft was filled, waits to be
     * until the source goes back, was refused, or failed. A fill the draft
     * refuses (a property's lines it finds wrong) keeps why
     * (`fillRefused`): the draft, the plan, where the draft is shown and the
     * draft as the move alone has it stay as they were, and the place is
     * read again once the source goes back, where the lines are mended. One
     * that throws leaves them as they were too, and is written to the log.
     */
    private fill(found: PlaceFound, place: MovePlace): 'filled' | 'waits' | 'refused' | 'failed' {
        try {
            const step = MovePlans.moved(this.plan, this.draft.byLine(), place);
            // The source's drafts are taken in on the mark it opened on, which a fill would end. The fields are
            // shut meanwhile, but a place is read again after a move not made, and may give otherwise now:
            // it is read again once the source has gone back, and filled for then.
            if (step.updates && this.seat.isOpen()) {
                this.unfilled = true;
                return 'waits';
            }
            const taken = takeStep(this.draft, this.plan, step);
            if (taken.refused) {
                this.unfilled = true;
                this.fillRefused = this.refusalOf(taken.refused);
                return 'refused';
            }
            this.plan = taken.plan;
            this.at = { file: found.path, ...place.inheritance };
            this.unfilled = false;
            this.fillRefused = null;
        } catch (e) {
            logWarn(`[RowMove] the draft could not be filled for ${found.path}: ${e instanceof Error ? e.message : String(e)}`);
            this.fillRefused = null;
            return 'failed';
        }
        this.fillUntouched(place);
        return 'filled';
    }

    /**
     * Fill the draft as the move alone has it for `place`, once the draft
     * is: filled before it, a fill the draft refuses or throws on would
     * leave this one filled for a place the draft is not. One refused or
     * thrown here leaves it as it was, the one thrown written to the log: a
     * change to lose may then be told where there is none.
     */
    private fillUntouched(place: MovePlace): void {
        const { draft, plan } = this.untouched;
        try {
            this.untouched.plan = takeStep(draft, plan, MovePlans.moved(plan, draft.byLine(), place)).plan;
        } catch (e) {
            logWarn(`[RowMove] the draft as the move alone has it could not be filled: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    /**
     * `found`, a new note read as the empty note a send makes of it
     * (`NoteOps.readDestination`), with what a line put there inherits read
     * of the note as the move makes it instead, the values of
     * {@link newNoteValues} written into it (`Inheritance.inheritanceAt`); a
     * note there is as it is.
     */
    private madeOf(found: PlaceFound): PlaceFound {
        if (found.kind !== 'new') return found;
        const { inheritedFrom: _from, ...place } = found;
        const spot = found.to.spot;
        return { ...place, ...inheritanceAt(splitLines('').lines, spot, this.deps.settings, found.path, this.newNoteValues(spot)) };
    }

    /** Enter in a field of where the row goes. */
    submit(): void {
        this.deps.host.submit();
    }

    /** Draw where the row goes in `view` from now on, what it says now first; null, in none. */
    show(view: MoveView | null): void {
        this.view = view;
        if (view && this.shown) view.render(this.shown);
    }

    /**
     * The index's row as it is now; undefined once the index lost it. A row
     * whose note or lines are no longer those the move opened on stops the
     * move, and why is said.
     */
    follow(row: Task | undefined): void {
        const stale = !row ? t('modal.hub.move.lost')
            : row.file !== this.row.file || !sameLines(row.subtreeLines, this.row.subtreeLines) ? t('modal.hub.move.changed')
                : null;
        if (stale === this.stale) return;
        this.stale = stale;
        this.dialog.draftsChanged();
    }

    // ==================== HubDraft ====================

    canWrite(): boolean {
        return this.dialog.state().canSend;
    }

    writing(): boolean {
        return this.sending;
    }

    /**
     * Move as the draft holds the row, the source's text taken in first;
     * one that does not take is not moved, why said under the editor, the
     * focus in it.
     */
    write(): void {
        if (!this.seat.take()) {
            this.seat.focusEditor();
            return;
        }
        this.asked = this.dialog.send().then(() => this.made);
    }

    /** The move under way, resolving to whether it was made for the row; null while none is. */
    moving(): Promise<boolean> | null {
        return this.sending ? this.asked : null;
    }

    changed(): boolean {
        return !sameLines(this.draft.subtree(), this.untouched.draft.subtree()) || !sameAsk(this.ask, this.initial) || this.seat.pending();
    }

    /** Kept, as asked: the source's editor takes the focus while it is open. */
    keep(): boolean {
        return this.seat.keep();
    }

    // ==================== SendHost ====================

    facts(found: PlaceFound) {
        return this.deps.ops.destinationFacts(this.preview, found);
    }

    /** Read again by the fields the hub's place holds; none while it holds none. */
    readAgain(): void {
        this.view?.readAgain();
    }

    /** The values the row inherits where it stands, as a new note it goes to at `spot` is written them (`valuesIn`). */
    newNoteValues(spot: NoteSpot): readonly NoteValue[] {
        return valuesIn(this.carried, spot, this.deps.settings);
    }

    timers(sending: Parameters<SendHost['timers']>[0]): string | null {
        return this.deps.ops.timersRefuse(sending);
    }

    /** Shown above the write; a notice would say it twice. */
    send(req: Parameters<SendHost['send']>[0]): Promise<SendResult> {
        return this.deps.ops.send(req, { tellRefusal: false });
    }

    /** The draft as the row's replacement; none while the row is not the one opened on, nor while the draft refused the fill for where the fields name. */
    drafts(): readonly (SubtreeReplacement | null)[] | null {
        return this.stale === null && this.fillRefused === null ? [this.draft.replacement()] : null;
    }

    /** Not while the source holds a text the draft has not taken in: [Move] takes it in first. */
    draftsTaken(): boolean {
        return !this.seat.pending();
    }

    close(): void {
        this.made = true;
        this.deps.host.close();
    }

    // ==================== SendSurface ====================

    /**
     * Draw the send's state: where the row goes in the view, what is of the
     * move as a whole above the write (why no move can be asked: the fill
     * refused, the row changed), the fields shut while it is under way, and
     * the row of buttons.
     */
    render(state: SendViewState): void {
        this.shown = state;
        this.judgedTaken = this.draftsTaken();
        this.view?.render(state);
        const host = this.deps.host;
        const issues: FormIssue<never>[] = state.issues
            .filter(issue => issue.at === 'form')
            .map(issue => ({ ...issue, at: 'form' as const }));
        if (this.fillRefused !== null) issues.push({ at: 'form', tone: 'error', text: this.fillRefused });
        if (this.stale !== null) issues.push({ at: 'form', tone: 'error', text: this.stale });
        host.say(issues);
        const sending = state.phase === 'sending';
        if (sending !== this.sending) {
            this.sending = sending;
            host.underWay();
        }
        host.showDraft();
    }

    /** The hub closed, or the move was thrown away: an answer that comes after comes to nothing. */
    dispose(): void {
        this.disposed = true;
        this.view = null;
        this.dialog.dispose();
    }
}

/**
 * Put `step`, a step of `plan`, into `draft`, all of it or none: the plan
 * reading the draft as the step leaves it; refused, the draft and `plan` as
 * they were. The step's plan reads the draft's rows as its changes would
 * leave them, so a draft that took none is not read against it: the
 * difference would be read as the fields emptied.
 */
function takeStep(draft: RowDraft, plan: MovePlan, step: MoveStep): { plan: MovePlan; refused: RowDraftRefusal | null } {
    const refused = step.updates ? draft.applyRows(step.updates) : null;
    return refused ? { plan, refused } : { plan: MovePlans.drafted(step.plan, draft.byLine()), refused: null };
}

/** What a line where `row` stands inherits, as it was read there. */
function standing(row: Task): Inheritance {
    return { inherits: row.cascadeContext ?? {}, ...(row.inheritedFrom && { inheritedFrom: row.inheritedFrom }) };
}

function sameLines(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
    return a !== undefined && b !== undefined && a.length === b.length && a.every((line, i) => line === b[i]);
}

function sameAsk(a: DestinationAsk, b: DestinationAsk): boolean {
    return a.heading === b.heading && a.note.text === b.note.text && a.note.picked === b.note.picked;
}
