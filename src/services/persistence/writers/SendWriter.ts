import { type App, TFile } from 'obsidian';
import { indentUnit } from '../../../utils/ObsidianConfig';
import { NoteSections } from '../../parsing/tree/NoteSections';
import { Outline } from '../../parsing/utils/Outline';
import { PropertyKey } from '../../parsing/utils/PropertyKey';
import { TaskLineClassifier } from '../../parsing/utils/TaskLineClassifier';
import { carryTo, putNumbered, subtreeBlock } from '../Carry';
import {
    editLines, fileGone, readInLine, splitLines, takeBack, UnfollowableDraft, withRefused,
    type LineDraft, type MarkedLine, type Refusal, type RowRef, type RowTarget, type TakeBack, type WriteChannel, type WriteChannels, type WriteSession,
} from '../FileLines';
import { createNote, noteSpot, type NoteSpot } from '../Notes';
import { replaceSubtree } from '../ReplaceSubtree';
import { firingTrials, type CompletionFire, type FiringOutcome } from '../FiringTrials';
import type { SubtreeReplacement } from '../TaskOps';
import { FrontmatterLineEditor } from '../utils/FrontmatterLineEditor';
import { ListNumber } from '../utils/ListNumber';
import { noteLink } from '../../../utils/NoteLink';
import { Block, Placement, type PlacedLine, type Spot } from '../utils/Placement';
import type { InlineTaskWriter } from './InlineTaskWriter';

/**
 * A row a send takes: the row, named with the subtree the send was planned
 * on (`RowBasis.subtree`), and the draft of the row and its subtree the user
 * wrote before sending it, if any (`SubtreeReplacement`).
 */
export interface SentRow {
    target: RowRef;
    draft?: SubtreeReplacement;
}

/**
 * A value a send writes into its note, said in a layer of the note: a key
 * of its frontmatter (`frontmatter`; `lines` the key's line and what
 * continues it), a property line of its root, above its first heading
 * (`root`), or a property line of the section the rows go to, under its
 * heading (`section`; to the note's end, under no heading, it is the
 * root's). A property line's `lines` are the line and the items of its
 * list.
 */
export interface NoteValue {
    key: string;
    to: 'frontmatter' | 'root' | 'section';
    lines: readonly string[];
}

/** Where a send goes: a note, made by the send when `create` says so, and where in it, a section or the end. */
export interface SendTo {
    path: string;
    /** No note is at `path`, and the send makes one. */
    create: boolean;
    spot: NoteSpot;
    /** Values to write into the note, each only where the note does not say its key already ({@link saidIn}). */
    values: readonly NoteValue[];
}

/**
 * Which values the note of `lines` says already, so that one written there
 * would add nothing a row of it reads: a root's value where a property line
 * of its root has the key, and a frontmatter's where its frontmatter or a
 * property line of its root has it, since the root's value wins over the
 * frontmatter's. A section's value wins over both, and is said only by
 * the section's own property lines, which the lines alone do not name:
 * `SendWriter.placeInNote` asks them once the rows are under the heading.
 * Keys are matched their case aside (`PropertyKey`).
 */
export function saidIn(lines: readonly string[]): (value: NoteValue) => boolean {
    const root = NoteSections.read(Outline.read(lines)).properties.lines;
    return (value) => value.to !== 'section' && (root.some(line => PropertyKey.same(line.key, value.key))
        || (value.to === 'frontmatter' && FrontmatterLineEditor.hasKey(lines, value.key)));
}

/** Whether a line rewritten completes its row, and the fire of a completed row of the note at `path` (the flow layer's). */
export interface SendCompleting<F extends CompletionFire> {
    completes(before: string, after: string): boolean;
    fire(path: string): F;
}

/**
 * What came of a send (`SendWriter.send`): nothing written, and why (told as
 * any write's refusal is, or heard where the caller asked); or the note written, the rows of `landed` there
 * and gone from where they stood, and those of the notes `refused` names
 * still where they stood, their refusals told to nobody.
 */
export type SendOutcome<F extends CompletionFire> =
    | { kind: 'not-sent'; refused: Refusal }
    | {
        kind: 'sent';
        note: TFile;
        /** The notes whose rows went: each note they came from, and the note itself for its own rows. */
        landed: readonly string[];
        /** Why each note whose rows stayed kept them. */
        refused: readonly Refusal[];
        /**
         * Whether what went to the note of the rows that stayed was taken
         * out of it again (`takeBack`): true when none stayed. When false,
         * those rows are in both notes.
         */
        takenBack: boolean;
        /** Each write made that fired rows a draft completed, for the fires it did not run (`FiringOutcome`). */
        writes: readonly FiringOutcome<F>[];
    };

/**
 * What a caller of a send hears as it is made (`SendWriter.send`): a refusal
 * before anything is written, when the caller shows it in a place of its own
 * (`refused`, as `InlineTaskWriter` hears one); and each note the rows came
 * from whose write landed (`landed`), as it lands, before the send goes on.
 */
export interface SendHearing {
    refused?: (refusal: Refusal) => void;
    landed?: (path: string) => void;
}

/** A row as a send puts it in its note: one of the note's own, carried; or the lines another note's write leaves of one, put there new. */
type Item =
    | { own: RowTarget }
    | { from: string; block: readonly PlacedLine[] };

/** What a write to the note left: its lines, and where the lines each note the rows came from sent stand in them. */
interface Placed {
    left: readonly string[];
    blocks: ReadonlyArray<{ from: string; range: readonly [number, number] }>;
}

/** What the write of a note the rows come from leaves of each row, in its order: its lines, and those lines as a block to put. */
type Rehearsed = ReadonlyArray<{ lines: readonly string[]; block: readonly PlacedLine[] }>;

/**
 * The writes of a send: rows and their subtrees taken to a section of a note,
 * or to its end (the order of the writes, and what is taken back: `send`).
 */
export class SendWriter {
    constructor(
        private app: App,
        private inline: InlineTaskWriter,
        private channelOf: WriteChannels,
    ) { }

    /**
     * Send `rows` to where `to.spot` says in its note, a section or the
     * end: each row with the
     * note it stands in, in the order they are to land in — the order they
     * stand in, note by note — none in another's subtree.
     *
     * Each row is taken as the dialog says: edited, and then sent. A row with
     * a draft is written as the draft says first (`replaceSubtree`), each
     * row the draft completed fires where it stands (`completing`, as the
     * hub's source mode fires it), and what that left of the row and its
     * subtree is what is sent, `==>` lines and all, to fire at its next
     * completion where it lands. The note gets the rows in their order: the
     * first where `Notes.noteSpot` puts lines — where `Placement.into` puts
     * them in the section, the heading made when the note has none, or where
     * `Placement.end` puts lines appended to the note — each after
     * it just past the one before, as its sibling. A note with more than one
     * heading by the section's name takes none of them (`headings`).
     *
     * The rows of the note itself are carried within it (`carryTo`), in the
     * note's one write. When they are all there is, that write is the whole
     * send, and refused, nothing is written.
     *
     * A row of another note is put in the note first, and then taken away
     * from where it stood, its place left with a line that links to the note
     * (`[[Note]]`, as the user's settings spell a link: `noteLink`), under the
     * row's own marker: the link needs the note, which may be one the send
     * makes. So:
     *
     * 1. Each other note's write is tried on its lines, writing nothing: what
     *    it would leave of each row once the drafts and fires are written is
     *    what goes to the note. Refused, nothing is written, and the refusal
     *    is told.
     * 2. The note is written: made of those rows, the values and its
     *    heading (`Notes.createNote`), or written in one write, with the
     *    values it does not say ({@link saidIn}) and its own rows carried. Refused,
     *    nothing is written anywhere, and the refusal is told.
     *
     *    A refusal of 1 or 2 is told as any write's is, through the channel
     *    of its note, or handed to `opts.refused` instead when the caller
     *    shows it in a place of its own (as `InlineTaskWriter` hears one).
     *    It is in the outcome either way.
     * 3. Each other note is written in one write: the drafts, the fires, and
     *    each row's subtree replaced by the link — only where the subtree
     *    then reads as it did when it was tried, so what went to the note is
     *    what is taken away here (`changed` otherwise). A refusal here is
     *    told to nobody: it is in the outcome. A write that lands is handed
     *    to `opts.landed` there and then, before anything else is awaited:
     *    what followed the rows by their `^id`s (a timer) follows them to
     *    the note while nothing else has looked for them.
     * 4. If a note refused, the note sent to is taken back while it reads as
     *    its write left it (`takeBack`): the lines of the notes that refused
     *    taken out of it, or, when no row went, the note taken away, or
     *    written back as it was.
     */
    async send<F extends CompletionFire>(
        rows: ReadonlyArray<{ file: string; row: SentRow }>,
        to: SendTo,
        completing: SendCompleting<F>,
        opts: SendHearing = {},
    ): Promise<SendOutcome<F>> {
        const hearing = (path: string) => withRefused(this.channelOf(path), opts.refused);
        const own = rows.filter(one => one.file === to.path).map(one => one.row);
        const others: { path: string; rows: SentRow[] }[] = [];
        for (const { file, row } of rows) {
            if (file === to.path) continue;
            const from = others.find(one => one.path === file);
            if (from) from.rows.push(row);
            else others.push({ path: file, rows: [row] });
        }
        const subject = rows[0]?.row.target.subject ?? to.path;

        // 1. What each other note's write leaves of the rows it sends.
        const rehearsed = new Map<string, Rehearsed>();
        for (const from of others) {
            const tried = await this.rehearse(from.path, from.rows, completing, hearing(from.path));
            if ('refused' in tried) return { kind: 'not-sent', refused: tried.refused };
            rehearsed.set(from.path, tried.left);
        }
        const taken = new Map<string, number>();
        const items = (sentOwn: readonly RowTarget[]): Item[] => {
            let ownAt = 0;
            taken.clear();
            return rows.map(({ file }): Item => {
                if (file === to.path) return { own: sentOwn[ownAt++] };
                const k = taken.get(file) ?? 0;
                taken.set(file, k + 1);
                return { from: file, block: rehearsed.get(file)![k].block };
            });
        };

        // 2. The note.
        const written = to.create
            ? await this.makeNote(to, items([]), subject, hearing(to.path))
            : await this.writeNote(to, own, items, completing, subject, hearing(to.path));
        if ('refused' in written) return { kind: 'not-sent', refused: written.refused };
        const { note, placed, before, outcome } = written;
        const writes: FiringOutcome<F>[] = outcome ? [outcome] : [];
        const landed: string[] = own.length > 0 ? [to.path] : [];

        // 3. The notes the rows came from.
        const refused: Refusal[] = [];
        for (const from of others) {
            const left = await this.leaveLinks(from.path, from.rows, rehearsed.get(from.path)!, note, completing);
            if (left.written) {
                landed.push(from.path);
                opts.landed?.(from.path);
                writes.push(left);
            } else {
                refused.push(left.refused);
            }
        }
        if (refused.length === 0) return { kind: 'sent', note, landed, refused, takenBack: true, writes };

        // 4. What went to the note of the rows that stayed.
        const stayed = new Set(refused.map(one => one.file));
        const how: TakeBack = landed.length > 0
            ? { kind: 'remove', ranges: placed.blocks.filter(one => stayed.has(one.from)).map(one => one.range) }
            : to.create ? { kind: 'made' } : { kind: 'restore', lines: before };
        const back = await takeBack(this.app, note, this.channelOf(note.path), placed.left, how);
        return { kind: 'sent', note, landed, refused, takenBack: back.taken, writes };
    }

    /**
     * Try the write of the note at `path` that sends `rows` on its lines as
     * the disk holds them, writing nothing ({@link leaveLinks}'s drafts and
     * fires, `firingTrials`), and answer what it leaves of
     * each row, in their order; or why it is refused, the refusal told
     * through `channel`.
     */
    private async rehearse<F extends CompletionFire>(
        path: string,
        rows: readonly SentRow[],
        completing: SendCompleting<F>,
        channel: WriteChannel | undefined,
    ): Promise<{ left: Rehearsed } | { refused: Refusal }> {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return fileGone(channel, path, rows[0]?.target.subject ?? path);
        const { lines, eol } = splitLines(await readInLine(this.app, file));
        let sent: RowTarget[] = [];
        const firing = firingTrials(
            (draft, session, target, ops) => this.inline.applyOps(draft, session, target, ops),
            (draft, session) => {
                const drafted = writeDrafts(draft, session, rows, completing);
                if (drafted === false) return false;
                sent = drafted.sent;
                return drafted.completed;
            },
            () => completing.fire(path),
            (draft, session): Rehearsed | false => {
                const left: { lines: readonly string[]; block: readonly PlacedLine[] }[] = [];
                for (const target of sent) {
                    const line = session.row(target);
                    if (line === null) return false;
                    const outline = draft.reading();
                    left.push({ lines: draft.lines.slice(line, outline.subtreeEnd(line)), block: subtreeBlock(outline, line) });
                }
                return left;
            },
        );
        const follow = channel ? channel.follow.bind(channel) : undefined;
        const edited = firing.trials.settle(one => editLines(path, lines, eol, one, { follow }));
        if (!edited.written) {
            channel?.refused(edited.refused);
            return { refused: edited.refused };
        }
        // Written, so `after` answered: it gives the write up otherwise.
        return { left: firing.settled().after! };
    }

    /**
     * Make the note `to` of the rows `items` sends and the values, put in
     * an empty note (`createNote`). Or why it is not, told through
     * `channel`.
     */
    private async makeNote(
        to: SendTo,
        items: readonly Item[],
        subject: string,
        channel: WriteChannel | undefined,
    ): Promise<{ note: TFile; placed: Placed; before: readonly string[]; outcome: null } | { refused: Refusal }> {
        let placed: Placed | null = null;
        const created = await createNote(this.app, to.path, channel, subject, () => '', (draft, _eol, session) => {
            placed = this.placeInNote(draft, session, items, to);
            return placed !== null;
        });
        if (!created.written) return { refused: created.refused };
        return { note: created.file, placed: placed!, before: [], outcome: null };
    }

    /**
     * Write the note `to`, one there is, in one write: the values it does
     * not say, and the rows `items` makes of `own`, its own rows as their drafts
     * and fires leave them, carried, and every other one put. Or why it is
     * refused, told through `channel`: of the send's `subject`, the first
     * row's text, when the write refuses before it asks for a row of its own
     * — it has none when the rows come from other notes.
     */
    private async writeNote<F extends CompletionFire>(
        to: SendTo,
        own: readonly SentRow[],
        items: (sentOwn: readonly RowTarget[]) => readonly Item[],
        completing: SendCompleting<F>,
        subject: string,
        channel: WriteChannel | undefined,
    ): Promise<{ note: TFile; placed: Placed; before: readonly string[]; outcome: FiringOutcome<F> | null } | { refused: Refusal }> {
        const file = this.app.vault.getAbstractFileByPath(to.path);
        if (!(file instanceof TFile)) return fileGone(channel, to.path, subject);
        // The lines the write was handed, and where the own rows are to be
        // found once their drafts are written. Made anew on each run.
        let before: readonly string[] = [];
        let sentOwn: RowTarget[] = [];
        const outcome = await this.inline.writeFiring(file, channel, (draft, session) => {
            before = [...draft.lines];
            const drafted = writeDrafts(draft, session, own, completing);
            if (drafted === false) return false;
            sentOwn = drafted.sent;
            return drafted.completed;
        }, () => completing.fire(to.path), (draft, session) => this.placeInNote(draft, session, items(sentOwn), to) ?? false, subject);
        if (!outcome.written) return { refused: outcome.refused };
        return { note: file, placed: outcome.after!, before, outcome: own.length > 0 ? outcome : null };
    }

    /**
     * Inside the note's write: add the values it does not say
     * ({@link saidIn}), the frontmatter's keys and then the root's lines
     * at the root's head (`Placement.rootHead`: past the property lines
     * there, or below a label above them), put the rows `items` makes
     * where `to.spot` says, in their order (see {@link send}), and then the
     * section's lines at the head of the section the rows went to, past
     * its own property lines (`Placement.into`), those of keys it says
     * already left out. To the note's end, the section's lines are the
     * root's. Answers what the write leaves, or null when it is refused,
     * the reason said through the session.
     */
    private placeInNote(draft: LineDraft, session: WriteSession, items: readonly Item[], to: SendTo): Placed | null {
        const said = saidIn(draft.lines);
        const values = to.spot === 'end' ? to.values.map(one => one.to === 'section' ? { ...one, to: 'root' as const } : one) : to.values;
        const missing = values.filter(one => !said(one));
        const keys = missing.filter(one => one.to === 'frontmatter');
        if (keys.length > 0) {
            const fmEnd = FrontmatterLineEditor.ensureBlock(draft);
            FrontmatterLineEditor.applyUpdates(draft, fmEnd, Object.fromEntries(keys.map(one => [one.key, [...one.lines]])));
        }
        const root = missing.filter(one => one.to === 'root').flatMap(one => one.lines);
        if (root.length > 0) draft.put(Placement.rootHead(draft.reading(), root[0]), Block.read(root));
        // Where each row's first line is, once put: the row itself when it
        // was carried, the line marked when it was put new.
        const heads: RowTarget[] = [];
        const puts: { from: string; mark: MarkedLine; length: number }[] = [];
        for (let k = 0; k < items.length; k++) {
            const item = items[k];
            let head: string;
            if ('own' in item) {
                const line = session.row(item.own);
                if (line === null) return null;
                head = ListNumber.first(draft.lines[line]);
            } else {
                head = ListNumber.first(item.block[0].text);
            }
            let spot: Spot;
            if (k === 0) {
                const first = noteSpot(draft, to.spot, head);
                if ('kind' in first) {
                    session.refuse(first);
                    return null;
                }
                spot = first;
            } else {
                const before = session.row(heads[k - 1]);
                if (before === null) return null;
                spot = Placement.afterSubtree(draft.reading(), before, head, indentUnit(this.app));
            }
            if ('own' in item) {
                // Asked again, past the heading the first spot may have made.
                const line = session.row(item.own);
                if (line === null) return null;
                carryTo(draft, line, spot, { flow: 'carry' });
                heads.push(item.own);
            } else {
                putNumbered(draft, spot, item.block);
                const mark = session.mark(spot.at);
                heads.push(mark);
                puts.push({ from: item.from, mark, length: item.block.length });
            }
        }
        const section = missing.filter(one => one.to === 'section');
        if (section.length > 0 && to.spot !== 'end') {
            const reading = draft.reading();
            // The rows went under the heading, so the note has it, and one.
            const found = Placement.heading(reading, to.spot.heading);
            if (found.kind !== 'one') throw new UnfollowableDraft(`the heading '${to.spot.heading}' the rows went under is not one`);
            const own = NoteSections.all(NoteSections.read(reading)).find(one => one.heading?.line === found.heading.line)?.properties.lines ?? [];
            const lines = section.filter(one => !own.some(line => PropertyKey.same(line.key, one.key))).flatMap(one => one.lines);
            if (lines.length > 0) {
                const at = Placement.into(reading, { heading: to.spot.heading, side: 'head' }, lines[0]);
                if (at.kind !== 'spot') throw new UnfollowableDraft(`the heading '${to.spot.heading}' the rows went under is not one`);
                draft.put(at.spot, Block.read(lines));
            }
        }
        const blocks: { from: string; range: readonly [number, number] }[] = [];
        for (const put of puts) {
            const at = session.row(put.mark);
            if (at === null) return null;
            blocks.push({ from: put.from, range: [at, at + put.length] });
        }
        return { left: [...draft.lines], blocks };
    }

    /**
     * Write the note at `path` the rows `rows` came from, once they are in
     * `note`: each draft, each fire, and each row's subtree replaced by a
     * line that links to `note` under the row's own marker (`1. [ ] 設計`
     * leaves `1. [[設計]]`), as one write (see {@link send}, 3). Each row is
     * taken away only while its subtree reads as `rehearsed` says went to
     * the note. A refusal is told to nobody: the caller has it from the
     * outcome.
     */
    private async leaveLinks<F extends CompletionFire>(
        path: string,
        rows: readonly SentRow[],
        rehearsed: Rehearsed,
        note: TFile,
        completing: SendCompleting<F>,
    ): Promise<FiringOutcome<F>> {
        const file = this.app.vault.getAbstractFileByPath(path);
        const channel = withRefused(this.channelOf(path), 'quiet');
        if (!(file instanceof TFile)) return fileGone(channel, path, rows[0]?.target.subject ?? path);
        // The note's name shown, whether or not its path is needed (`noteLink`).
        const link = noteLink(this.app.fileManager, note, path, { display: note.basename });
        let sent: RowTarget[] = [];
        return this.inline.writeFiring(file, channel, (draft, session) => {
            const drafted = writeDrafts(draft, session, rows, completing);
            if (drafted === false) return false;
            sent = drafted.sent;
            return drafted.completed;
        }, () => completing.fire(path), (draft, session) => {
            for (let k = 0; k < sent.length; k++) {
                const line = session.row(sent[k]);
                if (line === null) return false;
                const now = draft.lines.slice(line, draft.reading().subtreeEnd(line));
                const went = rehearsed[k].lines;
                if (now.length !== went.length || now.some((text, i) => text !== went[i])) return session.refuse({ kind: 'changed' });
                const marker = TaskLineClassifier.extractMarker(draft.lines[line]);
                if (replaceSubtree(draft, session, line, { text: marker + link, children: [] }) === false) return false;
            }
            return true;
        });
    }
}

/**
 * Write each row's draft, where it has one (`replaceSubtree`), and answer
 * where each row is to be found then — the row, or the line its
 * replacement marked — and the rows the drafts completed, in the order they
 * stand; false when the write is refused, the reason said through the
 * session.
 */
function writeDrafts<F extends CompletionFire>(
    draft: LineDraft,
    session: WriteSession,
    rows: readonly SentRow[],
    completing: SendCompleting<F>,
): { sent: RowTarget[]; completed: RowTarget[] } | false {
    const sent: RowTarget[] = [];
    const completed: RowTarget[] = [];
    for (const row of rows) {
        const line = session.row(row.target);
        if (line === null) return false;
        if (!row.draft) {
            sent.push(row.target);
            continue;
        }
        const rewritten = replaceSubtree(draft, session, line, row.draft);
        if (rewritten === false) return false;
        sent.push(rewritten[0].row);
        for (const one of rewritten) {
            if (completing.completes(one.was, one.now)) completed.push(one.row);
        }
    }
    return { sent, completed };
}
