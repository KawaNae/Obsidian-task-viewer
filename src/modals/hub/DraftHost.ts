import { Notice } from 'obsidian';
import { t } from '../../i18n';
import type { DisplayTask, Task, TaskViewerSettings } from '../../types';
import { samePlace, type CreatePlace, type CreatePlaces, type PlaceFacts, type PlaceInNote } from '../../services/data/CreatePlaces';
import type { NoteRead, PlaceAnswer, PlaceFound, PlaceRead } from '../../services/data/NotePlaces';
import { RowDraft, type RowDraftRefusal } from '../../services/data/RowDraft';
import { seedChange, withPlace, type DraftAt, type DraftGiven, type DraftSeed } from '../../services/data/TaskDraft';
import { LineBreakInLine } from '../../services/persistence/FileLines';
import { refusalNotice } from '../../services/core/RefusalClause';
import { notWritten, refusalText, type WriteAnswer } from '../../services/operations/WriteAnswer';
import { logError, logWarn } from '../../log/log';
import type { CloseAnswer } from '../../views/sharedUI/CloseGate';
import type { FormIssue, IssueItem, Tone } from '../form/FormIssue';
import type { FilterCondition } from '../../services/filter/FilterTypes';
import type { Unmet } from '../../services/filter/FilterUnmet';
import type { FixFacts, UnmetFix } from '../../services/filter/FilterFix';
import { DestinationText } from '../noteops/DestinationText';
import type { ShownPlace } from '../place/PlaceShown';
import { toDisplayTask, type TaskLookup } from '../../services/display/DisplayTaskConverter';
import type { Written } from '../form/bindField';
import { drawPlaced, type HubDraft, type HubForm, type HubPanel, type HubShut, type PanelHost } from './HubHost';
import { DraftFill, type FillAnswer } from './DraftFill';
import { DraftSource, draftRefusal } from './DraftSource';
import { MovePlans } from './MovePlan';
import type { RowSourceLink, SourceSeat } from './TaskHubSource';

export interface DraftHostDeps {
    /** What the place under a row is, the note a line there is in, the write there, and the place the place fields' answer names. */
    places: Pick<CreatePlaces, 'facts' | 'noteOf' | 'create' | 'fromDestination'>;
    /** What a place in a note is, read as the place fields read what they name, at the place's own spot (`NotePlaces.readPlaceAt`): read again after a write refused. */
    readPlace: (place: PlaceInNote) => Promise<PlaceRead>;
    /** The settings the draft's lines are read and written with, read as the hub opens, the notations of other plugins aside ({@link draftSettings}). */
    settings: () => TaskViewerSettings;
    /** One level of indentation (`ObsidianConfig.indentUnit`): the draft's property lines go a level under its line. Read as the hub opens. */
    indentUnit: () => string;
    /** The hub's source mode, told when the host holds the draft for its create; none, the hub has none. */
    source?: RowSourceLink;
    /** What the task is made to meet; none, nothing is warned of. */
    wanted?: DraftWanted;
}

/**
 * What a task not written yet is made to meet (a list's conditions): what of
 * it the task as it would be read once written does not meet (`unmetOf`),
 * none when it meets it; what is said above the create while it does not;
 * the sentence each condition it does not meet is said in under that; and
 * how the fields meet the condition (`fixOf`).
 */
export interface DraftWanted {
    unmet(task: DisplayTask): readonly Unmet[];
    readonly why: string;
    words(condition: FilterCondition): string;
    fix(condition: FilterCondition, facts: FixFacts): UnmetFix;
}

/**
 * The host of a hub on a task not written yet, to be put in `place`, or in
 * a place the user chooses in its place fields when it opens on none. The
 * task is held as the lines a write would put in for it: a draft of a row
 * no note holds yet (`RowDraft.blank`), the seed's values given it as a
 * field's change is. What the fields hand on is written to those lines at
 * once, as a write to a row already there writes it (`RowDraft.apply`), and
 * read again: a date block or `^id` typed in the name reads as one, and a
 * property line goes where a write would put it. Nothing is written to a
 * note until a create is asked (`create`), which puts the lines in with one
 * write.
 *
 * - The draft is read by itself, in no note, as Task Viewer's own notation
 *   alone reads it ({@link draftSettings}): what is typed in the name is the
 *   name, whatever another plugin's notation would read in it. Written, the
 *   line is read as the vault's settings read it.
 * - A change the lines refuse (a property line the reading finds wrong) is
 *   not taken: why is said under the field it came from, which shows the
 *   draft's value again (`'dropped'`). So is one the lines cannot hold, a
 *   line break in a value.
 * - The card and the fields show the draft where the place puts it
 *   (`withPlace`): its note, and what a line there inherits. The card draws
 *   the draft's own rows, children among them (`cardRows`).
 * - The source mode shows the draft as text, on the draft's seat (`seat`,
 *   `DraftSource`): what is typed there goes into the draft's lines, not a
 *   note, and the task and the lines under it are written as the source
 *   left them. While it is open, no field takes a change (`shut`), the place
 *   fields among them: its drafts are taken in on the mark it opened on,
 *   which a field's change would end. An answer of the place moves nothing
 *   of the lines, so it is taken meanwhile. The create takes the source's
 *   text in first, and is not asked when it does not take. The source does
 *   not open while a create is under way (`RowSourceLink.hold`); a link
 *   typed in it is spelt from the note the task goes to, or from none while
 *   the fields name none.
 * - What a place in a note is, and what a line there inherits, is what the
 *   place fields answer: they open on it, and read it as they open, so the
 *   hub reads nothing of it as it opens. Under a row, the place is asked of
 *   the vault once the hub has opened. Either is asked again after a write
 *   refused (the note may have changed under it), as the fields read it;
 *   only the answer to the last asking is taken. Each answer puts the draft
 *   in the place anew (`withPlace`): what it inherits changes, what it was
 *   given stays. A create is not offered until the place has answered, nor
 *   where the task cannot go.
 * - The place fields tell each time they are read (`reading`) and then
 *   the answer to what they hold now (`answered`), which comes without fail.
 *   An answer naming a note is the place `fromDestination` makes of it by
 *   the place the hub opened on, so an answer in that note is that note
 *   still, a daily note made of its day's template, and what the answer
 *   read of it is taken, of the place the draft is in already too: the
 *   fields read it again as the note changes under them, and an asking of
 *   the place still under way is not taken. An answer naming no note, or
 *   saying the fields could not be read, leaves the draft in no place, says
 *   why above the create, and offers no create. Moving takes back why a
 *   create was refused: that was of the place left. A place moved to that
 *   could not be read is said so, and keeps nothing of the place left; the
 *   place asked again after a refusal that could not be read stays as it
 *   was last read.
 * - Values given that a place may give already (`DraftGiven`: what a list's
 *   filter names) are written as the draft's own while no place is known,
 *   and each place answered fills the draft as a move fills its draft
 *   (`DraftFill`): a task made is a move of a row that inherited them, from
 *   nowhere. What the place gives the same of is taken out, what it does
 *   not give is written back, and what the user changed stays. Only their
 *   keys are compared: nothing is written of a key not given. Whether
 *   anything was given is then the draft against the draft as the fill
 *   alone has it. A fill that would change the lines while the source is
 *   open waits, no create offered, and the place is asked again once the
 *   source goes back; so is one the draft refuses, why said above the
 *   create after where the task goes in the place answered, as a move says
 *   it above its write, until a fill is taken or fails, or the fields name
 *   no note, or one a heading names no one section of.
 *   With none given, nothing is filled.
 * - A task made to meet something (`DraftWanted`: a list's conditions) is
 *   warned of above the create while, as it would be read once written
 *   where the place puts it, it does not meet it: the list would not show
 *   it. Under the warning stand the conditions it does not meet, and a
 *   choice none of whose branches it meets. The create is offered all the
 *   same. It is asked as the place
 *   answers, a field's change is drawn and the source's text is taken in;
 *   while no place is read (the note field empty, a place not read yet),
 *   where the task would be read is not known, and nothing is said.
 * - While the fields or the place are being read, the create looks as it
 *   did, so it does not flicker at each key typed.
 * - A create is under way from its press until it is written or found not
 *   to be: the fields are shut (what was typed after the press would not be
 *   written, and would be lost as the hub closes), the create reads as
 *   creating, and a close asked meanwhile waits for its end. Asked while the
 *   fields or the place are being read, it waits for them; once they have
 *   answered, it is asked of the form again (`HubForm.write`), the fields
 *   open, so the dates are seen under what the place gives now (a field
 *   they break takes the focus, and nothing is written), and it ends
 *   unwritten where the task cannot go or the place could not be read, why
 *   said above the create.
 * - Written, the hub closes; refused, why is said above the create once,
 *   with no notice, and the place is asked again. A refusal that comes after
 *   the hub closed otherwise is told by a notice.
 * - A create ended unwritten is told to the form once (`notWritten`), the
 *   fields open and nothing being read, a refused create's place asked
 *   again first: the form puts the focus by whether a create may be asked
 *   then. Not where the form found a field to fix (it focused it), nor once
 *   the hub closed.
 * - Whether anything was given is whether a write now would write other
 *   lines than the draft had as it opened, or the place is another than it
 *   opened on (`samePlace`), or the source holds a text the draft has not
 *   taken in: a value given and taken back again is nothing.
 * - Under a row, where the place cannot be changed, the note, the heading
 *   and the parent the place last read names are shown with no field
 *   (`shown`), drawn again as the form is.
 * - There is no row whose lines could be opened (`openSource` null): the
 *   draft's lines are on no disk.
 */
export class DraftHost implements PanelHost {
    /** The task as the lines a write puts in for it: a row no note holds yet. */
    private readonly row: RowDraft;
    /** The draft's lines as it opened, the seed's values given: what {@link changed} compares with. */
    private readonly opened: readonly string[];
    /**
     * The draft filled for each place answered, of the values given that a
     * place may give already, and the draft as the fill alone has it, which
     * {@link changed} compares with instead; null where none were given.
     */
    private readonly filling: DraftFill | null;
    /** One level of indentation the draft's lines are written with. */
    private readonly unit: string;
    /** The place now; null while the place fields name no note. */
    private place: CreatePlace | null;
    /** The place the hub opened on: what an answer is taken by (`fromDestination`), and what {@link changed} compares with. */
    private readonly openedOn: CreatePlace | null;
    private at: DraftAt;
    /** What the place last read is, with the place it was read of: of the place left while the one moved to is read. */
    private read: { of: CreatePlace; known: PlaceKnown } | null = null;
    /** How many times the place was asked: an answer is taken only to the last. */
    private asked = 0;
    /** The asking last done with, answered or failed: one after it is still under way. */
    private settled = 0;
    /** The place fields are being read, and their answer is yet to come. */
    private fieldsReading = false;
    /** The create under way (`making`). */
    private underWay: Making | null = null;
    /**
     * A create ended unwritten, and the form is yet to be told so
     * (`HubForm.notWritten`): it is told once nothing is being read, so it
     * puts the focus by the place as it is then, a refused create's place
     * asked again first.
     */
    private unwritten = false;
    private form: HubForm | null = null;
    private panel: HubPanel | null = null;
    /** Whether what was handed on is yet to be drawn in the card and the fields. */
    private drawing = false;
    /** The hub closed: a refusal that comes after is told by a notice. */
    private closed = false;

    readonly openSource = null;
    /** The source's seat on the draft: its lines as text. */
    private readonly source: DraftSource;
    /**
     * The task not written yet, as the form sees it: always held, its write
     * the create. Throwing it away is closing the hub, which is nothing but it.
     */
    private readonly asDraft: HubDraft = {
        label: t('modal.create'),
        busyLabel: t('modal.newTask.creating'),
        discardAsk: t('modal.newTask.discardAsk'),
        canWrite: () => this.canCreate(),
        writing: () => this.creating(),
        write: () => this.create(),
        discard: null,
        changed: () => this.changed(),
        keep: () => this.source.keep(),
    };

    /**
     * @param given values the place the task is put in may give already:
     *   written as the task's own, and filled as a move fills its draft
     *   (`DraftFill`) for each place answered. None, nothing is filled.
     */
    constructor(place: CreatePlace | null, seed: DraftSeed, private readonly deps: DraftHostDeps, given: DraftGiven | null = null) {
        this.place = place;
        this.openedOn = place;
        this.at = { file: (place && deps.places.noteOf(place)) ?? '', inherits: {} };
        this.unit = deps.indentUnit();
        const settings = draftSettings(deps.settings());
        this.row = RowDraft.blank(settings, this.unit);
        const refused = this.change(seedChange(seed));
        if (refused !== null) logWarn(`[DraftHost] the seed's values were not taken: ${refused}`);
        this.filling = given && DraftFill.given(this.row, seeded(settings, this.unit, seed), given, {
            refusal: (refused) => this.refusalOf(refused),
            name: 'DraftHost',
        });
        this.opened = this.row.subtree();
        this.source = new DraftSource(this.row, {
            sending: () => this.creating(),
            // The draft is no row of a note: nothing outside changes it.
            stale: () => false,
            // Where the create writes the text: a link spelt from there resolves once it is written.
            linkSource: () => this.at.file,
            putTyped: () => this.form?.putTyped() ?? false,
            refusal: (refused) => this.refusalOf(refused),
            drafted: () => {
                this.filling?.drafted();
                this.form?.sayPut(null);
                this.form?.refresh();
                this.panel?.redrawPreview();
                this.judge();
            },
            changed: () => {
                this.showShut();
                this.form?.showDraft();
                // A fill that waited for the source, or that the draft refused, is asked again: the lines may be mended.
                if (!this.source.isOpen() && this.filling?.resumes()) void this.lookUp();
            },
            submit: () => this.form?.write(),
            edited: () => this.form?.edited(),
        });
    }

    /**
     * The create under way, from its press until it is written or found not
     * to be: told whether it was written as it ends. It waits for the fields
     * and the place while they are read, and writes once they are not. The
     * source is held meanwhile: it does not open on a draft being written.
     */
    private get making(): Making | null {
        return this.underWay;
    }

    private set making(making: Making | null) {
        this.underWay = making;
        this.deps.source?.hold(making !== null);
    }

    /** The source's seat: always the draft's. */
    seat(): SourceSeat {
        return this.source;
    }

    /** The draft as its lines read, where the place puts it. */
    task(): Task {
        return withPlace(this.row.task(), this.at);
    }

    /**
     * The draft's rows as its lines read, by name, where the place puts
     * them: the task, and the rows of its subtree, each inheriting as the
     * task does there. The index holds none of them.
     */
    cardRows(): TaskLookup {
        const rows = new Map([this.row.task(), ...this.row.descendants()].map(row => [row.id, withPlace(row, this.at)]));
        return (id) => rows.get(id);
    }

    draft(): HubDraft {
        return this.asDraft;
    }

    /** None: a task not written yet is made where it goes, and moves nothing. */
    moveRows(): null {
        return null;
    }

    chooseMove(): void { }

    /**
     * Write `updates` to the draft's lines, and draw it in the card and the
     * fields once the field handing them on is done, as a row's echo comes
     * after its write, or when asked before that ({@link drawNow}). Taken or
     * refused at once, and answered so (`HubHost.put`): refused, why is said
     * under the field (`sayPut`), and the field shows the draft's value
     * again; taken, what was said is taken back. Nothing is taken while a
     * create is under way, nor while the source is open: its drafts are
     * taken in on the mark it opened on.
     */
    put(updates: Partial<Task> | null): Written {
        if (this.making || this.source.isOpen()) return false;
        if (!updates) return true;
        // A custom property put in stands where the fill keeps it, as a move puts it.
        const refused = this.change(this.filling ? this.filling.ordered(updates) : updates);
        if (refused !== null) {
            this.form?.sayPut(refused);
            return 'dropped';
        }
        this.filling?.drafted();
        this.form?.sayPut(null);
        this.drawSoon();
        return true;
    }

    /**
     * Write `updates` to the draft's lines: null when taken, else why not,
     * and the draft is as it was. A value holding a line break, which no
     * line holds, is refused so.
     */
    private change(updates: Partial<Task>): string | null {
        try {
            const refused = this.row.apply(updates);
            return refused && this.refusalOf(refused);
        } catch (e) {
            if (!(e instanceof LineBreakInLine)) throw e;
            logWarn(`[DraftHost] a change was not taken: ${e.message}`);
            return refusalText(null);
        }
    }

    /** Why the draft did not take a change in, as the source's seat says it (`draftRefusal`), of the draft as it reads now. */
    private refusalOf(refused: RowDraftRefusal): string {
        return draftRefusal(this.row, refused, { subject: this.row.task().content, unit: this.unit });
    }

    private drawSoon(): void {
        if (this.drawing) return;
        this.drawing = true;
        queueMicrotask(() => this.drawNow());
    }

    /**
     * Say above the create whether the task, as it would be read once
     * written where the place puts it, meets what it is made to meet: a
     * warning where it does not, nothing where it does. Asked each time the
     * draft or its place changes, as they are drawn. Until a place is read,
     * how the task would be read there is not known (its note, what it
     * inherits): nothing is judged, and nothing said. Under the warning
     * stands what of it the task does not meet ({@link unmetItems}), each
     * condition the fields can meet a button that meets it as they would
     * (`HubForm.meet`), of the task as it is now: as it is read there, and
     * its own lines alone, which tell a value of its own from one its place
     * gives. The buttons cannot be pressed while the fields are shut, and
     * are drawn again as they are shut or opened.
     */
    private judge(): void {
        const wanted = this.deps.wanted;
        if (!wanted || this.closed) return;
        const { startHour } = this.deps.settings();
        const task = toDisplayTask(this.task(), startHour, this.cardRows());
        const unmet = this.read === null ? [] : wanted.unmet(task);
        if (unmet.length === 0) {
            this.form?.sayFilter([]);
            return;
        }
        const facts: FixFacts = {
            task,
            own: toDisplayTask(withPlace(this.row.task(), { file: this.at.file, inherits: {} }), startHour, this.cardRows()),
            // Under a row, the place is the row's, and no field names a note.
            noteFixed: this.openedOn?.kind === 'childOf',
        };
        const press = (condition: FilterCondition): IssueItem['press'] => {
            const fix = wanted.fix(condition, facts);
            return fix.kind === 'none' ? undefined : (button) => this.form?.meet(fix, button);
        };
        this.form?.sayFilter([{ at: 'form', tone: 'warning', text: wanted.why, list: unmetItems(unmet, wanted, press, this.shut() !== null) }]);
    }

    /** Have the form show whether its fields are shut, and the conditions' buttons drawn as they are. */
    private showShut(): void {
        this.form?.showShut();
        this.judge();
    }

    /** Draw what was put and is not drawn yet, at once: the draw put off for it then draws nothing. */
    drawNow(): void {
        if (!this.drawing) return;
        this.drawing = false;
        if (this.closed) return;
        this.panel?.redrawPreview();
        this.form?.refresh();
        this.judge();
    }

    /**
     * How far the fields take no edit: the whole form while a create is
     * under way; every field while the source is open on the draft, the
     * place's among them, the draft still asked of as the hub closes; none
     * else.
     */
    shut(): HubShut | null {
        if (this.making) return { reach: 'form', why: t('modal.newTask.formShut') };
        if (this.source.isOpen()) return { reach: 'fields', why: t('modal.hub.source.fieldsShut') };
        return null;
    }

    /**
     * Whether a create may be asked: while the fields or the place are being
     * read, as the place last read says. Not while the draft is not filled
     * for the place last answered.
     */
    canCreate(): boolean {
        return this.place !== null && this.read !== null && !placeIssues(this.read.known).some(issue => issue.tone === 'error')
            && (this.filling?.ready() ?? true) && this.making === null && !this.closed;
    }

    /** Whether the place fields or the place are being read: a create asked now waits for them. */
    private waiting(): boolean {
        return this.fieldsReading || this.settled < this.asked;
    }

    /**
     * Whether a create's write is under way. It is made once nothing is being
     * read, so no asking of the place ends during it; what the fields tell
     * then (read again as the write changes the note) is not taken.
     */
    private writing(): boolean {
        return this.making?.writing === true;
    }

    creating(): boolean {
        return this.making !== null;
    }

    /** Where the task goes as the place last read says, for a place shown with no field; null until it is read, and for a place it does not say. */
    shown(): ShownPlace | null {
        return this.read && shownOf(this.read.known);
    }

    changed(): boolean {
        const lines = this.filling ? this.filling.changed() : !sameLines(this.row.subtree(), this.opened);
        return !same(this.place, this.openedOn) || lines || this.source.pending();
    }

    /**
     * Begin a create, as the draft's lines in the place, the source's text
     * taken in first; nothing while a create may not be asked, nor on a text
     * that does not take (why said under the editor, the focus in it). It is
     * under way from now: written at once, or, while the fields or the place
     * are being read, once they answer.
     */
    create(): void {
        if (!this.canCreate()) return;
        if (!this.source.take()) {
            this.source.focusEditor();
            return;
        }
        // This create ends as it ends: the one ended before is no longer to be told.
        this.unwritten = false;
        this.making = making();
        this.form?.sayWrite(null);
        this.showShut();
        this.form?.showDraft();
        if (!this.waiting()) this.write(this.making);
    }

    /** Write the draft in the place: what the create under way waited for is read. */
    private write(making: Making): void {
        const place = this.place;
        if (!place) return;
        making.writing = true;
        // A draft of a row no note holds is all new lines: never none.
        const lines = this.row.replacement()!;
        const children = lines.children.map(child => child.text);
        void this.deps.places.create(place, children.length > 0 ? { line: lines.text, children } : { line: lines.text }, { tellRefusal: false })
            .catch((e: unknown) => {
                logError(`[DraftHost] create failed: ${e instanceof Error ? e.message : String(e)}`);
                return notWritten();
            })
            .then(answer => this.made(answer, making));
    }

    /**
     * The create's answer: written, the hub closes; refused, why is said, the
     * fields open again, and the place is asked again, the form told the
     * create ended once it has answered.
     */
    private made(answer: WriteAnswer, making: Making): void {
        this.making = null;
        making.end(answer.written);
        if (this.closed) {
            if (!answer.written && answer.refused) new Notice(refusalNotice(answer.refused));
            return;
        }
        if (answer.written) {
            this.panel?.close();
            return;
        }
        this.unwritten = true;
        this.form?.sayWrite(refusalText(answer.refused));
        this.showShut();
        this.form?.showDraft();
        // The note may have changed under the write: its headings, its sections.
        void this.lookUp();
    }

    /**
     * Nothing is being read any more. A create that waited for the fields
     * and the place is asked of the form again, the fields open, where the
     * task can go there (the form asks {@link create} once it finds nothing
     * to fix, and this create ends as that one does); it ends unwritten
     * otherwise, why said as the answer said it. Then a create ended
     * unwritten is told to the form, but where the form found a field to
     * fix: it put the focus there itself.
     */
    private readDone(): void {
        if (this.closed || this.waiting()) return;
        const waited = this.making;
        if (waited) {
            this.making = null;
            this.showShut();
            const offered = this.canCreate();
            if (offered) this.form?.write();
            const again = this.making as Making | null;
            if (again) {
                void again.done.then(waited.end);
                return;
            }
            waited.end(false);
            this.form?.showDraft();
            if (offered) return;
            this.unwritten = true;
        }
        if (!this.unwritten) return;
        this.unwritten = false;
        this.form?.notWritten();
    }

    /** End the create waiting for a read unwritten, why said above it: the read failed. */
    private dropWaiting(why: string): void {
        const waited = this.making;
        if (!waited) return;
        this.making = null;
        this.unwritten = true;
        waited.end(false);
        this.form?.sayWrite(why);
        this.showShut();
        this.form?.showDraft();
    }

    /** A create under way is waited for: written, the hub closes; not written, it stays open with why above the create. */
    closing(): CloseAnswer {
        if (!this.making) return 'close';
        return this.making.done.then(written => (written ? 'close' : 'stay'));
    }

    bind(form: HubForm): void {
        this.form = form;
    }

    /**
     * The hub has opened: under a row, the place is asked what it is; with
     * none, the user is asked for a note. A place in a note is what the
     * place fields opened on it answer.
     */
    attach(panel: HubPanel): void {
        this.panel = panel;
        if (this.place?.kind === 'childOf') void this.lookUp();
        else if (!this.place) this.form?.sayPlace(noPlaceIssues(NO_NOTE));
    }

    /** The place fields are being read: their answer is waited for. Nothing is taken while a write is under way. */
    reading(): void {
        if (this.writing() || this.closed) return;
        this.fieldsReading = true;
    }

    /**
     * The place fields' answer to what they hold now: the draft is put in
     * the place it names, as the answer read it, the place it is in already
     * too (the note may have changed under it), or in no place. Nothing is
     * taken while a write is under way (the fields are shut, but read again
     * as the write changes the note: a write refused has the place read
     * again), nor once the hub closed.
     */
    answered(answer: PlaceAnswer): void {
        if (this.writing() || this.closed) return;
        this.fieldsReading = false;
        if (answer.kind !== 'to') {
            this.moveToNone(answer);
            this.readDone();
            return;
        }
        const next = this.deps.places.fromDestination(answer.place.to, this.openedOn ?? undefined);
        const moved = this.place === null || !samePlace(next, this.place);
        this.place = next;
        // Moving takes back why a create was refused: that was of the place left.
        if (moved) this.form?.sayWrite(null);
        // No asking still under way is taken: it is of the place left, or of this one, read before the fields read it.
        this.settled = ++this.asked;
        this.take(next, answer.place);
    }

    /** The place fields name no note, or could not be read: the draft is in no place, why is said, and no create is offered. */
    private moveToNone(answer: Exclude<PlaceAnswer, { kind: 'to' }>): void {
        this.place = null;
        // Why a fill was refused is of a place no longer named.
        this.filling?.placeNone();
        this.form?.sayWrite(null);
        // No asking still under way is taken: it is of the place left.
        this.settled = ++this.asked;
        this.putNowhere(noPlaceIssues(answer));
    }

    /** The draft in no place known: it inherits nothing, its card names no note, and `issues` say why above the create. */
    private putNowhere(issues: readonly FormIssue<never>[]): void {
        this.read = null;
        this.at = { file: '', inherits: {} };
        this.form?.sayPlace(issues);
        drawPlaced(this.form, this.panel);
        this.judge();
    }

    /** The hub closed: no answer is taken any more, a create waiting for one ends unwritten (one being written ends with the write's answer), and a refusal that comes after is told by a notice. */
    dispose(): void {
        this.closed = true;
        const waited = this.making;
        if (!waited || waited.writing) return;
        this.making = null;
        waited.end(false);
    }

    /**
     * Ask what the place is; the answer is taken only if no asking came
     * after ({@link take}).
     */
    private async lookUp(): Promise<void> {
        const place = this.place;
        if (!place) return;
        const seq = ++this.asked;
        const known = await this.readOf(place);
        if (known === null) {
            if (this.closed || seq !== this.asked) return;
            this.settled = seq;
            if (same(this.read?.of ?? null, place)) {
                // Asked again after a refusal: what was read of it stands, but not for a create that waited on this asking.
                this.dropWaiting(t('modal.newTask.unread'));
                this.readDone();
                return;
            }
            // What was read of another place says nothing of this one.
            this.putNowhere(UNREAD_ISSUES);
            this.readDone();
            return;
        }
        if (this.closed || seq !== this.asked) return;
        this.settled = seq;
        this.take(place, known);
    }

    /** What `place` is, as the vault holds it now: under a row, the row's place; in a note, as the place fields read it. Null where it could not be read. */
    private async readOf(place: CreatePlace): Promise<PlaceKnown | null> {
        try {
            if (place.kind === 'childOf') return await this.deps.places.facts(place);
            const read = await this.deps.readPlace(place);
            if (read.kind !== 'unnamed' && read.kind !== 'ambiguous') return read;
            logWarn(`[DraftHost] the place names no one note: ${read.kind}`);
            return null;
        } catch (e) {
            logWarn(`[DraftHost] the place could not be read: ${String(e)}`);
            return null;
        }
    }

    /**
     * The draft put in `place` as it was read (`known`), filled for it where
     * values were given, said where it goes, and drawn again. A fill that
     * waits for the source to go back, or that the draft refuses, leaves the
     * draft where it was, and no create is offered: refused, why is said
     * above the create; failed, as a place not read.
     */
    private take(place: CreatePlace, known: PlaceKnown): void {
        const filled = this.fill(place, known);
        if (filled === 'failed') this.putNowhere(UNREAD_ISSUES);
        if (filled === 'refused') this.form?.sayPlace(this.placeSays(known));
        if (filled !== 'filled') {
            this.form?.showDraft();
            this.readDone();
            return;
        }
        this.read = { of: place, known };
        const { inherits, inheritedFrom } = known;
        this.at = { file: this.deps.places.noteOf(place) ?? this.at.file, inherits, ...(inheritedFrom && { inheritedFrom }) };
        this.form?.sayPlace(this.placeSays(known));
        drawPlaced(this.form, this.panel);
        this.judge();
        this.readDone();
    }

    /**
     * Fill the draft for `place`, read as `known`, where values were given;
     * filled where none were. A place a heading names no one section of
     * keeps the draft filled as it was (`MovePlans.placeOf`), and is put
     * there: no create is offered there. Why a fill was refused is then of
     * no place named, as when the fields name no note.
     */
    private fill(place: CreatePlace, known: PlaceKnown): FillAnswer {
        if (!this.filling) return 'filled';
        const moved = known.kind === 'existing' || known.kind === 'new' ? MovePlans.placeOf({ kind: 'to', place: known }) : { inheritance: known };
        if (!moved) {
            this.filling.placeNone();
            return 'filled';
        }
        return this.filling.fill(moved, this.source.isOpen(), this.deps.places.noteOf(place) ?? '');
    }

    /**
     * What is said above the create of the place answered, read as `known`:
     * where the task goes there (`placeIssues`), and why the draft refused
     * to be filled for it, while it did, as a move says it above its write:
     * until a fill is taken or fails, or a place names no one to fill for.
     */
    private placeSays(known: PlaceKnown): FormIssue<never>[] {
        const refused = this.filling?.refused() ?? null;
        return refused === null ? placeIssues(known) : [...placeIssues(known), { at: 'form', tone: 'error', text: refused }];
    }
}

/** A draft of a task not written yet, `seed`'s values given it as the host gives them. */
function seeded(settings: TaskViewerSettings, unit: string, seed: DraftSeed): RowDraft {
    const draft = RowDraft.blank(settings, unit);
    draft.apply(seedChange(seed));
    return draft;
}

/** A create under way: whether it was written, told once as it ends, and whether its write is made (it waits for a read until then). */
interface Making {
    readonly done: Promise<boolean>;
    end(written: boolean): void;
    writing: boolean;
}

function making(): Making {
    let end: (written: boolean) => void = () => { };
    const done = new Promise<boolean>(resolve => { end = resolve; });
    return { done, end, writing: false };
}

/**
 * What of a filter a task does not meet, as the items under the warning:
 * a condition by its sentence, a choice under "One of the following" with
 * an item each of its branches, a branch of more than one condition under
 * "All of the following". A condition `press` gives a press of is a button,
 * one each, a condition of each branch too, keyed by where it stands in the
 * filter, so its button keeps its focus as the headings and the conditions
 * before it go; `disabled`, none can be pressed now. The headings are no
 * buttons.
 */
export function unmetItems(
    unmet: readonly Unmet[], wanted: Pick<DraftWanted, 'words'>,
    press: (condition: FilterCondition) => IssueItem['press'] = () => undefined, disabled = false,
): IssueItem[] {
    const items = (of: readonly Unmet[]) => unmetItems(of, wanted, press, disabled);
    return unmet.map((one): IssueItem => {
        if (one.kind === 'anyOf') {
            return {
                text: t('modal.newTask.unmet.anyOf'),
                list: one.branches.map(branch => (branch.length === 1 ? items(branch)[0] : { text: t('modal.newTask.unmet.allOf'), list: items(branch) })),
            };
        }
        const pressed = press(one.condition);
        return { text: wanted.words(one.condition), key: one.at.join('.'), ...(pressed && { press: pressed, disabled }) };
    });
}

/** What is said above the create while what the place fields name, or the place moved to, could not be read. */
const UNREAD_ISSUES: FormIssue<never>[] = [{ at: 'form', tone: 'error', text: t('modal.newTask.unread') }];

/** The note field empty: no note named yet. */
const NO_NOTE: Extract<NoteRead, { kind: 'unnamed' }> = { kind: 'unnamed', why: { ok: false, why: 'empty', at: 'name' } };

/** Whether `a` and `b` are both no place, or the same place. */
function same(a: CreatePlace | null, b: CreatePlace | null): boolean {
    return a === null || b === null ? a === b : samePlace(a, b);
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((line, i) => line === b[i]);
}

/**
 * The settings a task not written yet is read with: the vault's, with the
 * notations of other plugins (Day Planner's, Tasks') not read. What is
 * typed in the name is a name to the hub that makes the task, and the
 * fields and the source take it all as they do any row of Task Viewer's.
 */
export function draftSettings(settings: TaskViewerSettings): TaskViewerSettings {
    return { ...settings, enableDayPlanner: false, enableTasksPlugin: false };
}

/**
 * What a form making a task line says while its place fields name no note:
 * the field empty asks for one in a warning, as the hub opened to choose it
 * does (not an error: a hub nobody has touched would open red); a name
 * no note can have and more than one note by the name are errors, said as
 * under the field, so they are seen from another tab too.
 */
export function noPlaceIssues(read: Exclude<PlaceAnswer, { kind: 'to' }>): FormIssue<never>[] {
    if (read.kind === 'unread') return UNREAD_ISSUES;
    if (read.kind === 'unnamed' && read.why.why === 'empty') return [{ at: 'form', tone: 'warning', text: t('modal.newTask.noNote') }];
    const text = read.kind === 'unnamed' ? DestinationText.unnamed(read) : DestinationText.ambiguous(read);
    return [{ at: 'form', tone: 'error', text }];
}

/**
 * What a place was read as: a note, where in it and what a line put there
 * inherits, as the place fields read it (`PlaceFound`); or the row a line
 * goes under, or that it is gone (`CreatePlaces.facts`).
 */
export type PlaceKnown = PlaceFound | PlaceFacts;

/** Where a line put in the place read as `known` goes, as a place shown with no field says it: under a row only. */
export function shownOf(known: PlaceKnown): ShownPlace | null {
    return known.kind === 'childOf' ? { note: known.path, heading: known.under, parent: known.parent } : null;
}

/**
 * What a form making a task line in a place says of the place read as
 * `known`: where the line goes (an error when it cannot go there), and a
 * warning when the note is one the views do not read.
 */
export function placeIssues(known: PlaceKnown): FormIssue<never>[] {
    const issues: FormIssue<never>[] = [{ at: 'form', ...placeText(known) }];
    if ((known.kind === 'existing' || known.kind === 'new') && known.ignored) {
        issues.push({ at: 'form', tone: 'warning', text: t('modal.newTask.ignored', { note: known.path }) });
    }
    return issues;
}

/**
 * Where a line put in the place read as `known` goes, in one sentence: an
 * info, a warning when a note is made empty for it, or an error when it
 * cannot go there (the heading names no one section, the row is gone).
 */
export function placeText(known: PlaceKnown): { text: string; tone: Tone } {
    switch (known.kind) {
        case 'gone':
            return { text: t('modal.newTask.gone'), tone: 'error' };
        case 'childOf':
            return { text: t('modal.newTask.toChild', { parent: known.parent }), tone: 'info' };
        case 'existing':
        case 'new':
            return { text: noteText(known), tone: noteTone(known) };
    }
}

/**
 * The tone of where a line put in a note goes: an error where the heading
 * names no one section; a warning where a note is made empty for it, so a
 * name mistyped in the place's fields is seen from the details' tab too;
 * an info otherwise, a daily note made of its day's template among them.
 */
function noteTone(found: PlaceFound): Tone {
    if (found.heading?.kind === 'many') return 'error';
    if (found.kind === 'new' && found.seed === 'empty') return 'warning';
    return 'info';
}

/**
 * Where a line put in a note goes: at the end of the note, or in a section
 * of it — at its head or its end, under a heading made, or nowhere when
 * more than one heading goes by the name. A note made for the line is said
 * so, as a daily note when it is made of the day's template.
 */
function noteText(found: PlaceFound): string {
    const made = found.kind === 'new' ? found.seed : null;
    const { spot } = found.to;
    if (spot === 'end') {
        const note = { note: found.path };
        if (made === 'daily') return t('modal.newTask.toNewEnd', note);
        if (made === 'empty') return t('modal.newTask.toNewNoteEnd', note);
        return t('modal.newTask.toNoteEnd', note);
    }
    const vars = { note: found.path, heading: spot.heading };
    if (found.heading?.kind === 'many') return t('modal.newTask.headings', { ...vars, count: String(found.heading.count) });
    if (made === 'daily') return t('modal.newTask.toNew', vars);
    if (made === 'empty') return t('modal.newTask.toNewNote', vars);
    if (found.heading?.kind === 'none') return t('modal.newTask.toMade', vars);
    return t(spot.side === 'end' ? 'modal.newTask.toEnd' : 'modal.newTask.toHead', vars);
}
