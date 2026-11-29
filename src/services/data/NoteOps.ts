import { Notice, TFile, type App } from 'obsidian';
import { t } from '../../i18n';
import type { Task, TaskViewerSettings } from '../../types';
import { headingLine } from '../persistence/Notes';
import { openFile } from '../../utils/NavigationUtils';
import type { RowSnapshot, SendRow, SendWrite } from '../operations/Operations';
import { refusalClause, refusalNotice } from '../core/RefusalClause';
import { outermostRows } from '../persistence/writers/SendRows';
import { unresolvedAt, type UnresolvedReference } from '../flow/FlowReferences';
import { FileParsePipeline } from '../parsing/FileParsePipeline';
import { namesOutsideIndex } from '../core/RowNames';
import { PropertyKey } from '../parsing/utils/PropertyKey';
import { Destination, type Section } from '../persistence/Destination';
import { splitLines } from '../persistence/FileLines';
import type { SubtreeReplacement } from '../persistence/TaskOps';
import { TaskLineClassifier } from '../parsing/utils/TaskLineClassifier';
import { logWarn } from '../../log/log';
import { inheritedAt, type InheritedValue } from './InheritedValues';
import type { NoteValue } from '../persistence/Notes';
import type { Operations } from '../operations/Operations';
import { NoteName, type NoteAsk } from './NoteName';
import type { NotePlaces, DestinationAsk, NoteDestination, NotePlace, NoteRead, PlaceFound, PlaceRead } from './NotePlaces';
import { anchorsIn, linksTo, type AnchorLink, type LineSpan } from './NoteRefs';

export type { SendRow } from '../operations/Operations';
export type { NoteAsk } from './NoteName';

/** A send, as its dialog asks for it (`NoteOps.send`). */
export interface SendRequest {
    /** The rows, as the dialog was opened on them, each with its draft if the user wrote one. */
    rows: readonly SendRow[];
    to: NoteDestination;
    /**
     * The values to write into the note, each where it says: a key of the
     * frontmatter, a property line above the first heading, or one under the
     * heading the rows go to, none of which a send to the note's end has
     * (`InheritedValues.valuesIn`); into a note there is, one whose key the
     * note says already there is not written (`saidIn`). A key is given at
     * most once in each of them. The send dialog asks those its host gives
     * of a note the send makes, and none of a note there is.
     */
    values: readonly NoteValue[];
}

/**
 * What the send dialog opens on (`NoteOps.previewSend`): the rows it sends,
 * each once and in the order they stand, each with its note's lines as the
 * disk holds them; where they go unless the user says otherwise; the values
 * they inherit, to write into a note the send makes; and the links that break
 * when they leave their note.
 */
export interface SendPreview {
    rows: readonly RowSnapshot[];
    /**
     * What the dialog opens with: the note field, and the settings' section
     * (`Destination.taskSection`), whose heading the heading field holds. When the first row's text links to
     * exactly one note, the note field names it: a note of the vault, by its
     * name and picked; else the link's text, a new note where the link
     * spells it. Otherwise the field holds a name made of the row's text
     * (`NoteName.fromText`), which finds the vault's note by that name, or
     * a new note in the folder for new notes (`NoteName.find`).
     */
    defaults: { note: NoteAsk; section: Section };
    /**
     * The values the rows inherit, each said as a note says it to its rows
     * (`inheritedAt`): each in the layer it came from, the frontmatter, the
     * lines above the first heading, or those under a heading. In the order the first row's
     * are: what the dialog writes into a note the send makes. Of more than one
     * row, only the values every row inherits alike, line for line.
     */
    candidates: readonly InheritedValue[];
    /**
     * The links, anywhere in the vault, to a block of a row's subtree by its
     * `^id` (`linksTo`): they break when the rows go to another note. The
     * same wherever they go; the dialog says nothing of them for the rows'
     * own note.
     */
    links: readonly AnchorLink[];
}

/**
 * What the destination the fields name is, for the dialog to say before the
 * send: what the destination alone says (`NoteRead`: a name no note can
 * have, more than one note, which a send does not choose between), and of
 * a note, what a send there meets (`NoteOps.destinationFacts`).
 */
export type DestinationFacts =
    | Extract<NoteRead, { kind: 'unnamed' | 'ambiguous' }>
    | NoteFacts;

/**
 * A note the fields name, as it stands now (`NotePlace`, its lines aside),
 * and what the rows meet there. `new` and `existing` as the read says;
 * `same`: the note every row stands in, where the rows are carried and no
 * value is written into the note.
 */
export type NoteFacts = (
    | Extract<NotePlace, { kind: 'new' }>
    | (Omit<Extract<NotePlace, { kind: 'existing' }>, 'kind' | 'lines'> & { kind: 'existing' | 'same' })
) & SendFacts;

/** What the rows sent meet in a note, beside what the note is. */
interface SendFacts {
    /**
     * The `^id`s of rows from other notes that the note carries already: once
     * sent, neither line is the anchor. None for rows of the note itself.
     */
    shared: readonly string[];
    /**
     * The references in the commands of the rows and their descendants that
     * the note does not resolve (`unresolvedAt`), read with the heading the
     * send makes when it has none.
     */
    unresolved: readonly UnresolvedReference[];
    /** How many lines of the note carry each `^id` (`TaskLineClassifier.blockIdCounts`); none for a note to make. */
    anchors: ReadonlyMap<string, number>;
}

/**
 * A note rows are sent from, as the timers are asked about a send
 * (`SendTimers`): the lines of its rows as the send was planned on them
 * (`SendRow.base`), and the lines that go of them — each row's draft, or its
 * base when it has none.
 */
export interface SendingNote {
    path: string;
    base: readonly string[];
    sent: readonly string[];
}

/** A send, as the timers are asked about it (`SendTimers`): the note sent to, the `^id`s it carries now, and the notes the rows come from. */
export interface SendingLines {
    to: string;
    /** How many lines of the note sent to carry each `^id` before the send; none for a note the send makes. */
    inNote: ReadonlyMap<string, number>;
    from: readonly SendingNote[];
}

/**
 * The open timers, as a send asks them. A timer
 * finds its lines by their `^id`s in its note; the timers are not the
 * send's to know, so they answer here.
 */
export interface SendTimers {
    /** Why the timers keep `sending` from being made, in one sentence; null when nothing keeps it. */
    refuse(sending: SendingLines): string | null;
    /**
     * The rows of the note `from` landed in the note `to`, the lines carrying
     * `anchors` with them: a timer of `from` whose `^id`s all went finds its
     * lines in `to` from now on.
     */
    follow(from: string, to: string, anchors: readonly string[]): void;
}

/** What a send asks of the rest of the plugin besides the writes: the index's copy of a row, and the open timers (none while there are none to ask). */
export interface NoteOpsDeps {
    /** What a destination is, read off the vault alone, before what the rows meet there. */
    places: NotePlaces;
    getTask(taskId: string): Task | undefined;
    timers(): SendTimers | null;
}

/**
 * A send of `rows` to the note at `to`, as the timers are asked about it:
 * each row with the note it stands in, the base it was opened on and the
 * draft the user wrote of it, if any; `inNote`, the `^id`s the note carries
 * now.
 */
export function sendingOf(
    rows: readonly { file: string; base: readonly string[]; draft?: SubtreeReplacement }[],
    to: string,
    inNote: ReadonlyMap<string, number>,
): SendingLines {
    const from: { path: string; base: string[]; sent: string[] }[] = [];
    for (const row of rows) {
        let note = from.find(one => one.path === row.file);
        if (!note) from.push(note = { path: row.file, base: [], sent: [] });
        note.base.push(...row.base);
        note.sent.push(...(row.draft ? [row.draft.text, ...row.draft.children.map(line => line.text)] : row.base));
    }
    return { to, inNote, from };
}

/**
 * What came of a send: made, with the note the rows went to; made for some
 * rows, and not for those of the notes `refused` names; or not made. The
 * user has been told, once — but of `not-done` only when the caller did not
 * ask to show it itself (`tellRefusal: false`).
 *
 * `why` is what came of it in one sentence, for the dialog to show beside the
 * draft it keeps: the notice's words. `partly` is told by a notice all the
 * same, since the note was written, and its notice links it.
 */
export type SendResult =
    | { kind: 'done'; note: TFile }
    | { kind: 'partly'; note: TFile; refused: readonly string[]; why: string }
    | { kind: 'not-done'; why: string };

/**
 * The operations on notes the UI asks for: sending rows and their subtrees
 * to a section of a note or its end. Each takes
 * what the dialog holds as its arguments; what is told the user, the
 * operation tells, and the dialog only decides from the result whether it
 * closes.
 */
export class NoteOps {
    constructor(
        private app: App,
        private operations: Operations,
        private getSettings: () => TaskViewerSettings,
        private deps: NoteOpsDeps,
    ) { }

    /**
     * What a send of `taskIds` opens on, read as the disk holds each row
     * (`Operations.rowSnapshot`): a row inside another's subtree goes with
     * that one (`outermostRows`). Null when a row is not the one on the
     * disk, and the user told why, as for a write.
     */
    async previewSend(taskIds: readonly string[]): Promise<SendPreview | null> {
        const rows: RowSnapshot[] = [];
        for (const id of taskIds) {
            const row = await this.operations.rowSnapshot(id);
            if (!row) return null;
            rows.push(row);
        }
        const sent = outermostRows(rows);
        if (sent.length === 0) return null;
        const settings = this.getSettings();
        return {
            rows: sent,
            defaults: { note: this.defaultNote(sent[0].task), section: Destination.taskSection(settings) },
            candidates: commonValues(sent.map(row => inheritedAt(row.lines, row.task.line, settings))),
            links: byNote(sent).flatMap(({ path, rows: ofNote }) => linksTo(
                this.app.metadataCache,
                path,
                anchorsIn(ofNote.flatMap(row => row.task.subtreeLines ?? [])),
                ofNote.map(row => spanOf(row.task)),
            )),
        };
    }

    /**
     * What the destination fields of a send of `preview`'s rows name, read
     * once (`NotePlaces.readPlace`): a new note's name reckoned from the
     * first row's note, and a note not there read as the empty note the send
     * makes of it (`SendWriter`). What the rows meet there is
     * {@link destinationFacts}'s, of the note read.
     */
    readDestination(preview: SendPreview, ask: DestinationAsk): Promise<PlaceRead> {
        return this.deps.places.readPlace(ask, NoteName.defaultFolder(this.app, preview.rows[0].task.file), () => ({ kind: 'empty' }));
    }

    /**
     * What `preview`'s rows meet in the note `found` names (see
     * {@link NoteFacts}), as {@link readDestination} read it: worked out of
     * the lines read, the note not read again.
     */
    destinationFacts(preview: SendPreview, found: PlaceFound): NoteFacts {
        const rows = preview.rows;
        const settings = this.getSettings();
        const read = notePlaceOf(found);
        const sentTasks = byNote(rows).flatMap(({ rows: ofNote }) => withDescendants(ofNote, settings));

        if (read.kind === 'new') {
            return {
                ...read,
                shared: [],
                unresolved: unresolvedAt(sentTasks, headingMade(read)),
                anchors: new Map(),
            };
        }

        const { lines, ...place } = read;
        const path = place.path;
        const inNote = new Set(anchorsIn(lines));
        return {
            ...place,
            kind: rows.every(row => row.task.file === path) ? 'same' : 'existing',
            shared: anchorsIn(rows.filter(row => row.task.file !== path).flatMap(row => row.task.subtreeLines ?? []))
                .filter(id => inNote.has(id)),
            unresolved: unresolvedAt(sentTasks, [...lines, ...headingMade(read)]),
            anchors: TaskLineClassifier.blockIdCounts(lines),
        };
    }

    /**
     * Why the open timers keep `sending` from being made, in one sentence
     * (`SendTimers.refuse`); null when nothing keeps it, or no timer is
     * there to ask. The dialog asks as it shows the send, and the send asks
     * again as it is made.
     */
    timersRefuse(sending: SendingLines): string | null {
        return this.deps.timers()?.refuse(sending) ?? null;
    }

    /**
     * The note field a send of `task` opens with (see `SendPreview.defaults`):
     * the note the one link of the row resolves to, picked, so that its
     * namesakes do not make it ambiguous; the link's text when it resolves
     * to none, read as a typed text is; else the name the row's text makes.
     */
    private defaultNote(task: Task): NoteAsk {
        const links = NoteName.linksIn(task.content);
        if (links.length === 1) {
            const linked = this.app.metadataCache.getFirstLinkpathDest(links[0], task.file);
            if (!linked) return { text: links[0].replace(/\.md$/i, ''), picked: null };
            // A link to an attachment names no note to send to.
            if (linked.extension === 'md') return { text: linked.basename, picked: linked.path };
        }
        return { text: NoteName.fromText(task.content), picked: null };
    }

    /**
     * Send the rows `req` names to its destination (`Operations.send`), and
     * tell the user what came of it, once.
     *
     * A new note is looked up again as the send is made (`NoteName.fileAt`):
     * a path a note has, in any case, is that note, and the rows go to it as
     * to one there is. Its name is not looked for again: the rows go where
     * the dialog said. A send its caller asked wrongly — a path no note can
     * be made at, a key given twice, a section's value to the note's end — is not made, and said in the log: the
     * dialog does not ask it.
     *
     * With `opts.tellRefusal` false, a send not made is not told: the caller
     * shows `why` itself, as the hub's source mode shows a draft it could
     * not write, and a notice would say it twice.
     *
     * The open timers are asked first ({@link timersRefuse}), the note sent
     * to read as the vault holds it: a send that would leave a timer without
     * its lines is not made. Each note the rows came from whose write lands
     * takes its timers along to the note, as it lands (`SendTimers.follow`):
     * one refused keeps them.
     */
    async send(req: SendRequest, opts: { tellRefusal?: boolean } = {}): Promise<SendResult> {
        const wrongly: SendResult = { kind: 'not-done', why: t('notice.notSent') };
        const { note, spot } = req.to;
        let path: string;
        let create = false;
        if (note.kind === 'new') {
            const name = NoteName.check(note.path);
            if (!name.ok) {
                logWarn(`[NoteOps] send: not a path a note can be made at (${name.why}): ${note.path}`);
                return wrongly;
            }
            const there = NoteName.fileAt(this.app.vault, note.path);
            path = there?.path ?? note.path;
            create = there === null;
        } else {
            path = note.path;
        }
        // A key goes to each layer once; `Area` and `area` are one key (`PropertyKey`).
        const keys = req.values.map(one => `${one.to}:${PropertyKey.fold(one.key)}`);
        if (new Set(keys).size !== keys.length) {
            logWarn(`[NoteOps] send: a key is given twice: ${req.values.map(one => `${one.to}:${one.key}`).join(', ')}`);
            return wrongly;
        }
        if (spot === 'end' && req.values.some(one => one.to === 'section')) {
            logWarn(`[NoteOps] send: a section's value is given to a note's end: ${req.values.filter(one => one.to === 'section').map(one => one.key).join(', ')}`);
            return wrongly;
        }
        const sending = await this.sendingTo(req.rows, path, create);
        const kept = this.timersRefuse(sending);
        if (kept !== null) {
            const why = [t('notice.notSent'), kept].join(' ');
            if (opts.tellRefusal !== false) new Notice(why);
            return { kind: 'not-done', why };
        }
        const went = new Map(sending.from.map(note => [note.path, [...TaskLineClassifier.blockIdCounts(note.sent).keys()]]));
        const landed = (from: string) => this.deps.timers()?.follow(from, path, went.get(from) ?? []);
        const written = await this.operations.send(req.rows, { path, create, spot, values: req.values }, { ...opts, landed });
        if (written.kind === 'not-done') return written.refused ? { kind: 'not-done', why: refusalNotice(written.refused) } : wrongly;
        return this.tell(written, req.rows.length, opts.tellRefusal !== false);
    }

    /**
     * The send of `rows` to the note at `path`, as the timers are asked about
     * it ({@link sendingOf}): each row in the note the index's copy of it
     * stands in, those in another's subtree going with that one
     * (`outermostRows`), as the send takes them; the note read as the vault
     * holds it, unless the send makes it. A row the index no longer holds is
     * left out: the send is refused for it (`planCopy`).
     */
    private async sendingTo(rows: readonly SendRow[], path: string, create: boolean): Promise<SendingLines> {
        const known = rows.flatMap(row => {
            const task = this.deps.getTask(row.taskId);
            return task ? [{ task, row }] : [];
        });
        const file = create ? null : this.app.vault.getAbstractFileByPath(path);
        const inNote = file instanceof TFile ? TaskLineClassifier.blockIdCounts(splitLines(await this.app.vault.read(file)).lines) : new Map<string, number>();
        return sendingOf(outermostRows(known).map(({ task, row }) => ({ file: task.file, base: row.base, draft: row.draft })), path, inNote);
    }

    /**
     * Tell the user what came of a send the note was written for, once, the
     * note a link that opens it (`openFile`): the rows sent, and that an
     * undo in the note they came from leaves them in both (判断 8); some sent
     * and the others not, and why; none sent. When what went of the rows
     * that were not sent could not be taken out of the note again, they are
     * in both notes, and the notice says so. A send within the rows' own
     * note is not told, and none sent is not when `tellNotDone` is false.
     */
    private tell(written: Extract<SendWrite, { kind: 'done' }>, asked: number, tellNotDone: boolean): SendResult {
        const { note, landed, refused, takenBack } = written;
        const why = refused.map(one => t('notice.sendRefused', { note: one.file, reason: refusalClause(one.reason), subject: one.subject }));
        const stranded = takenBack ? [] : [t('notice.sendStranded', { note: note.path })];
        if (refused.length === 0) {
            // Within its own note, the rows are where the user looks: one
            // write, which an undo takes back whole.
            if (landed.every(path => path === note.path)) return { kind: 'done', note };
            this.tellOf(asked === 1 ? t('notice.sent', { subject: written.subject, note: note.path }) : t('notice.sentRows', { count: asked, note: note.path }), note);
            return { kind: 'done', note };
        }
        if (landed.length === 0 && takenBack) {
            const text = [t('notice.notSent'), ...why].join(' ');
            if (tellNotDone) new Notice(text);
            return { kind: 'not-done', why: text };
        }
        const head = landed.length === 0 ? t('notice.notSent') : t('notice.sentPartly', { note: note.path });
        const text = [head, ...why, ...stranded].join(' ');
        this.tellOf(text, note);
        return { kind: 'partly', note, refused: refused.map(one => one.file), why: text };
    }

    /**
     * Tell the user `text`, the note's path in it a link that opens the note
     * as the plugin opens a note (`openFile`, by the setting
     * `reuseExistingTab`).
     */
    private tellOf(text: string, note: TFile): void {
        const notice = new Notice(text);
        // Off Obsidian (the unit tests) a notice has no element to link in.
        const el = (notice as { messageEl?: HTMLElement }).messageEl;
        const at = text.indexOf(note.path);
        if (!el || at < 0) return;
        el.empty();
        el.appendText(text.slice(0, at));
        const link = el.createEl('a', { text: note.path, href: '#', cls: 'internal-link' });
        link.addEventListener('click', (e) => {
            e.preventDefault();
            notice.hide();
            void openFile(this.app, note.path, this.getSettings().reuseExistingTab);
        });
        el.appendText(text.slice(at + note.path.length));
    }
}

/** The note `found` names as it stands, without what a line put there inherits, nor the lines a note not there is made of: what a send meets there is read off these alone. */
function notePlaceOf(found: PlaceFound): NotePlace {
    const { inherits: _inherits, inheritedFrom: _from, ...place } = found;
    if (place.kind === 'existing') return place;
    const { seed: _seed, ...made } = place;
    return made;
}

/** The line of the heading a send to `place` makes at the note's end (`Notes.headingLine`): one for a section the note has no heading of, none otherwise. */
function headingMade(place: NotePlace): string[] {
    const { spot } = place.to;
    return spot !== 'end' && place.heading?.kind === 'none' ? [headingLine(spot)] : [];
}

/** The rows grouped by the note they stand in, the notes in the order their first row stands. */
function byNote(rows: readonly RowSnapshot[]): { path: string; rows: RowSnapshot[] }[] {
    const out: { path: string; rows: RowSnapshot[] }[] = [];
    for (const row of rows) {
        const of = out.find(one => one.path === row.task.file);
        if (of) of.rows.push(row);
        else out.push({ path: row.task.file, rows: [row] });
    }
    return out;
}

/** The lines of a row and its subtree. */
function spanOf(task: Task): LineSpan {
    return { start: task.line, end: task.line + (task.subtreeLines?.length ?? 1) };
}

/**
 * The rows of one note and every task in their subtrees, read off the lines
 * the rows were read in (`RowSnapshot.lines`), as the index reads them.
 */
function withDescendants(rows: readonly RowSnapshot[], settings: TaskViewerSettings): Task[] {
    const spans = rows.map(row => spanOf(row.task));
    const path = rows[0].task.file;
    const { tasks } = FileParsePipeline.parse(path, [...rows[0].lines], settings, namesOutsideIndex(path));
    return tasks.filter(task => spans.some(span => task.line >= span.start && task.line < span.end));
}

/** The values of `each[0]` every list holds alike: the same key, said in the same place in the same lines. */
function commonValues(each: readonly (readonly InheritedValue[])[]): InheritedValue[] {
    const [first = [], ...rest] = each;
    const same = (a: InheritedValue, b: InheritedValue) =>
        a.key === b.key && a.to === b.to && a.lines.length === b.lines.length && a.lines.every((line, i) => line === b.lines[i]);
    return first.filter(one => rest.every(other => other.some(value => same(value, one))));
}
