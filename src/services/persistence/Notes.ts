import { type App, TFile } from 'obsidian';
import { logWarn } from '../../log/log';
import { DateUtils } from '../../utils/DateUtils';
import { normalizeTrailingNewline, processTemplate } from '../../utils/NoteTemplateProcessor';
import { dailyNotes, notePath, type PeriodicNote } from '../../utils/PeriodicNotes';
import { Outline } from '../parsing/utils/Outline';
import type { Section } from './Destination';
import {
    UnfollowableDraft, createFile, editLines, fileGone, joinContent, processLines, splitLines, writeFailed,
    type DraftEdit, type LineDraft, type RefusalReason, type WriteChannel, type WriteChannels, type WriteMade, type WriteRefused,
} from './FileLines';
import { Block, Placement, type PlacedLine, type SectionLookup, type Spot } from './utils/Placement';
import { FrontmatterLineEditor } from './utils/FrontmatterLineEditor';
import { rowBlock, type NewRow } from './NewRow';
import { putNumbered } from './Carry';
import { ListNumber } from './utils/ListNumber';

/**
 * Notes as a write takes them whole: a note made with lines put in it, and a
 * block put in a section of a note or at its end, the note made when it is
 * not there.
 */

/** Where a block goes in a note: a section, or the end of the note (`Placement.end`). */
export type NoteSpot = Section | 'end';

/**
 * What a note not there is made of when a row is put in it
 * ({@link putInNote}): nothing (`empty`), or the template of the daily note
 * of `date` (`YYYY-MM-DD`) as expanded for the day ({@link periodicNoteSeed}).
 */
export type NoteSeed =
    | { kind: 'empty' }
    | { kind: 'daily'; date: string };

/** A note made, and the note. */
export type NoteMade = WriteMade & { file: TFile };

/** A row put in a note, the line it went to, and the note. */
export type NotePut = WriteRefused | (WriteMade & { line: number; file: TFile });

/**
 * The line of the heading {@link sectionSpot} makes for `to`: what a note
 * with none by the name will hold once lines are put in the section.
 */
export function headingLine(to: Section): string {
    return '#'.repeat(to.level) + ' ' + to.heading;
}

/**
 * Where lines go in the section `to` names, at its side
 * (`Placement.into`: the heading looked up as a link to it is, at any
 * level), `head` the first of them. If the note has no heading by the name,
 * makes one at `to.level` at the end of the file — where `Placement.end`
 * says lines appended to the note go — and the lines go under it. If it has
 * more than one, the lines go nowhere: which of them is meant, no link to
 * the heading tells either. The one place a write that adds lines to a
 * section makes its heading, asked through {@link noteSpot}.
 *
 * The spot is asked again once the heading is made, so it is `Placement`'s
 * answer either way. Whether the lines read as put is the write's check.
 */
function sectionSpot(draft: LineDraft, to: Section, head: string): Spot | Extract<SectionLookup, { kind: 'many' }> {
    const found = Placement.into(draft.reading(), to, head);
    if (found.kind === 'spot') return found.spot;
    if (found.kind === 'many') return found;
    // At the end, before the empty element a terminated file splits into,
    // so the file still ends with its terminator. One blank line sets the
    // new heading off from the text above it.
    const end = Placement.end(draft.reading());
    const blank = end.at > 0 && !Outline.isBlank(draft.lines[end.at - 1]) ? [''] : [];
    draft.put(end, Block.read([...blank, headingLine(to)]));
    const made = Placement.into(draft.reading(), to, head);
    if (made.kind !== 'spot') throw new UnfollowableDraft(`the heading '${to.heading}' just made is not one to put lines under`);
    return made.spot;
}

/** Why lines go nowhere in the section a write names: more than one heading goes by its name. */
export type HeadingsRefused = Extract<RefusalReason, { kind: 'headings' }>;

/**
 * Put `block` where `where` says in the lines of `draft` ({@link noteSpot}).
 * Answers the line its first line went to, or why it went nowhere.
 */
export function putBlock(draft: LineDraft, where: NoteSpot, block: readonly PlacedLine[]): number | HeadingsRefused {
    const spot = noteSpot(draft, where, block[0].text);
    if ('kind' in spot) return spot;
    draft.put(spot, block);
    return spot.at;
}

/**
 * A value written into a note, said in a layer of the note: a key of its
 * frontmatter (`frontmatter`; `lines` the key's line and what continues
 * it), a property line of its root, above its first heading (`root`), or a
 * property line of the section lines go to, under its heading (`section`;
 * none of a note's end, which is under no heading). A property line's
 * `lines` are the line and the items of its list.
 */
export interface NoteValue {
    key: string;
    to: 'frontmatter' | 'root' | 'section';
    lines: readonly string[];
}

/**
 * Write `values` into the lines of `draft`, a note being made, and answer
 * where the first of the lines that go where `where` says, `head` the
 * first of them, is to be put ({@link noteSpot}); or why they go nowhere.
 * The one order a note is made in, whatever is put in it after: the
 * frontmatter's keys, the root's lines at the root's head
 * (`Placement.rootHead`), the heading of the section `where` names, made
 * when the note has none ({@link sectionSpot}), and the section's lines at
 * its head (`Placement.into`), so the lines put after go past them, at the
 * section's side. Each value is written as it is: `values` say a key once
 * in each layer, and a section's of a section only.
 */
export function noteWith(draft: LineDraft, values: readonly NoteValue[], where: NoteSpot, head: string): Spot | HeadingsRefused {
    const keys = values.filter(one => one.to === 'frontmatter');
    if (keys.length > 0) {
        const fmEnd = FrontmatterLineEditor.ensureBlock(draft);
        FrontmatterLineEditor.applyUpdates(draft, fmEnd, Object.fromEntries(keys.map(one => [one.key, [...one.lines]])));
    }
    const root = values.filter(one => one.to === 'root').flatMap(one => one.lines);
    if (root.length > 0) draft.put(Placement.rootHead(draft.reading(), root[0]), Block.read(root));
    const section = values.filter(one => one.to === 'section').flatMap(one => one.lines);
    if (section.length > 0) {
        if (where === 'end') throw new UnfollowableDraft('a section\'s values go to a note\'s end, which is under no heading');
        const made = noteSpot(draft, where, section[0]);
        if ('kind' in made) return made;
        const at = Placement.into(draft.reading(), { heading: where.heading, side: 'head' }, section[0]);
        if (at.kind !== 'spot') throw new UnfollowableDraft(`the heading '${where.heading}' just made is not one to put lines under`);
        draft.put(at.spot, Block.read(section));
    }
    return noteSpot(draft, where, head);
}

/**
 * Where lines go that `where` says, `head` the first of them: in the
 * section ({@link sectionSpot}), or at the end of the note
 * (`Placement.end`). The one place a write that adds lines to a note reads
 * where they go: a row put in a note ({@link putInNote}), a send's rows
 * (`SendWriter`).
 */
export function noteSpot(draft: LineDraft, where: NoteSpot, head: string): Spot | HeadingsRefused {
    if (where === 'end') return Placement.end(draft.reading());
    const spot = sectionSpot(draft, where, head);
    return 'kind' in spot ? { kind: 'headings', name: where.heading, count: spot.count } : spot;
}

/**
 * Make the note at `path` of `seed` — its content before anything is put in
 * it: `''` for an empty note, a periodic note's template as expanded — with
 * `edit` made to its lines, held to the same check as a write to a note that
 * is there (`editLines`), and created whole (`createFile`), in the folders
 * its path names. The lines are written with the seed's terminator and mark.
 * An empty note's lines are those `''` splits into, one empty line, so a
 * note made with lines put at its end ends with a terminator.
 *
 * Made, or refused and told once through `channel`: `failed` when the seed
 * could not be made (a template unreadable) or the note not created, the
 * edit's own refusal otherwise. Creations of one path run one at a time
 * ({@link putInNote}).
 */
export function createNote(
    app: App,
    path: string,
    channel: WriteChannel | undefined,
    subject: string,
    seed: () => string | Promise<string>,
    edit?: DraftEdit,
): Promise<WriteRefused | NoteMade> {
    return inCreationLineOf(path, () => makeNote(app, path, channel, subject, seed, edit));
}

/** {@link createNote}, in the path's line already. */
async function makeNote(
    app: App,
    path: string,
    channel: WriteChannel | undefined,
    subject: string,
    seed: () => string | Promise<string>,
    edit?: DraftEdit,
): Promise<WriteRefused | NoteMade> {
    let content: string;
    try {
        content = await seed();
    } catch (error) {
        return writeFailed(channel, path, subject, error);
    }
    if (edit) {
        const split = splitLines(content);
        const edited = editLines(path, split.lines, split.eol, edit, { about: subject });
        if (!edited.written) {
            channel?.refused(edited.refused);
            return edited;
        }
        content = joinContent(edited.lines, split);
    }
    const made = content;
    return createFile(app, path, channel, subject, () => made);
}

/**
 * Put `row` in the note at `path`, where `where` says: in a section
 * ({@link sectionSpot}), its heading made when the note has none by the
 * name and the row put nowhere when it has more than one (`headings`); or
 * at the end. The row goes with its children, as one block (`rowBlock`),
 * an ordered row numbered where it lands (`putNumbered`). A note there is written in
 * place (`processLines`). A note not there is made with the row in it when
 * `create` says what it holds before ({@link createNote}'s seed;
 * {@link seedOf} for a {@link NoteSeed}), in one write; without `create`, or
 * with a folder by the name, the write is refused as `gone`. Answers the
 * line the row went to, with the note.
 *
 * The writes of this and {@link createNote} to one path run one at a time,
 * each once the one before it is done, and whether the note is there is
 * asked then: of two rows put in a note not there yet, the first makes
 * the note, and the second is put in the note it made, as it would be in a
 * note that was there.
 */
export function putInNote(
    app: App,
    path: string,
    channel: WriteChannel | undefined,
    put: { where: NoteSpot; row: NewRow; create?: () => string | Promise<string> },
): Promise<NotePut> {
    return inCreationLineOf(path, async (): Promise<NotePut> => {
        const subject = put.row.line.trim();
        let at = -1;
        const block = rowBlock(put.row);
        const edit: DraftEdit = (draft, _eol, session) => {
            // Asked with the row as it can stand anywhere, and numbered where it lands, as a send's new row is.
            const spot = noteSpot(draft, put.where, ListNumber.first(block[0].text));
            if ('kind' in spot) return session.refuse(spot);
            putNumbered(draft, spot, block);
            at = spot.at;
            return true;
        };

        const file = app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
            const outcome = await processLines(app, file, channel, edit, subject);
            return outcome.written ? { ...outcome, line: at, file } : outcome;
        }
        if (file !== null || !put.create) return fileGone(channel, path, subject);
        const made = await makeNote(app, path, channel, subject, put.create, edit);
        return made.written ? { ...made, line: at } : made;
    });
}

/**
 * What a note made of `seed` holds before anything is put in it: `''`, or
 * the daily note's template as expanded for the day. The seed a write makes
 * the note of ({@link putInNote}'s `create`).
 */
export function seedOf(app: App, seed: NoteSeed): string | Promise<string> {
    return seed.kind === 'empty' ? '' : periodicNoteSeed(app, dailyNotes(app), seed.date);
}

/**
 * The note at `path`, made of `seed` when it is not there
 * ({@link createNote}, nothing put in it), or why it could not be made,
 * told once through `channel` (a folder by its path, a seed that could not
 * be made). Asked after the writes to its path already asked, so a note one
 * of them makes is the one answered, and none is made over it. The one way
 * a note is had without a row put in it: a periodic note a view opens
 * ({@link openPeriodicNote}), and a note the hub's place fields name made
 * before the task (`Operations.openNote`).
 */
export function openNote(
    app: App,
    path: string,
    channel: WriteChannel | undefined,
    seed: () => string | Promise<string>,
): Promise<WriteRefused | NoteMade> {
    return inCreationLineOf(path, async (): Promise<WriteRefused | NoteMade> => {
        const file = app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) return { written: true, refused: null, file };
        return makeNote(app, path, channel, path, seed);
    });
}

/**
 * The periodic note of `date` (`YYYY-MM-DD`), made of its template when it
 * is not there ({@link openNote}); null when it could not be made, which
 * the channel of its path has told once.
 */
export async function openPeriodicNote(app: App, desc: PeriodicNote, date: string, channelFor: WriteChannels): Promise<TFile | null> {
    const path = notePath(desc, date);
    const had = await openNote(app, path, channelFor(path), () => periodicNoteSeed(app, desc, date));
    return had.written ? had.file : null;
}

/**
 * What a new periodic note of `date` holds: its template (the path, or the
 * path with `.md`) expanded for the date, ending with a terminator; '' with
 * no template, or one that cannot be found, which is logged — a note is made
 * all the same. What a write makes the note of, and what the hub on a task
 * not written yet reads a note not there yet as (`NotePlaces.readPlace`).
 */
export async function periodicNoteSeed(app: App, desc: PeriodicNote, date: string): Promise<string> {
    if (!desc.template) return '';
    const file = app.vault.getAbstractFileByPath(desc.template) ?? app.vault.getAbstractFileByPath(`${desc.template}.md`);
    if (!(file instanceof TFile)) {
        logWarn(`[task-viewer] Template not found for ${desc.kind} note: ${desc.template}`);
        return '';
    }
    const raw = await app.vault.read(file);
    return normalizeTrailingNewline(processTemplate(raw, {
        noteType: desc.kind,
        triggerDate: DateUtils.parseDate(date),
        filenameFormat: desc.format,
        weekStartDay: desc.weekStartDay.template,
    }));
}

/**
 * Run `run` once every write already in the line of `path` through this
 * module has settled, and keep the line waiting for it in turn: a note is
 * made at a path once, and a write that finds it there writes to it.
 */
function inCreationLineOf<T>(path: string, run: () => Promise<T>): Promise<T> {
    const ahead = creationLine.get(path);
    const mine = ahead ? ahead.then(run) : run();
    const settled = mine.then(() => undefined, () => undefined);
    creationLine.set(path, settled);
    void settled.then(() => {
        if (creationLine.get(path) === settled) creationLine.delete(path);
    });
    return mine;
}

/** Each path's latest write through {@link inCreationLineOf}, settled when it is done. */
const creationLine = new Map<string, Promise<void>>();
