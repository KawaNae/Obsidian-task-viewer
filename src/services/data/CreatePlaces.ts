import type { NewRow } from '../persistence/NewRow';
import { TFile, type App } from 'obsidian';
import type { Task, TaskViewerSettings } from '../../types';
import { dailyNotes, dateOfPath, notePath, templateOf } from '../../utils/PeriodicNotes';
import { Destination } from '../persistence/Destination';
import { splitLines } from '../persistence/FileLines';
import type { NoteSeed, NoteSpot } from '../persistence/Notes';
import type { Operations } from '../operations/Operations';
import type { WriteAnswer, WriteTelling } from '../operations/WriteAnswer';
import { inheritanceOf, sectionAt, type Inheritance } from './Inheritance';
import type { DestinationAsk, NoteDestination } from './NotePlaces';
import { NoteName } from './NoteName';

/**
 * The note a place to create in is in, by what it is: the daily note of
 * `date` (`YYYY-MM-DD`), made of the day's template when it is not there;
 * or the note at `path`, made when it is not there of what its path says
 * (`CreatePlaces.seedAt`). The note's path and what it is made of are both
 * read off this one value (`CreatePlaces.noteOf`, `CreatePlaces.create`),
 * so a daily note cannot be made of another day's template.
 */
export type PlaceNote =
    | { kind: 'daily'; date: string }
    | { kind: 'path'; path: string };

/**
 * Where a new line goes: in a note, where `spot` says (a section, or the
 * end of the note) — a view's empty space puts it under the settings'
 * section of the day's daily note ({@link CreatePlaces.dailyNote}), or where
 * the user chooses ({@link CreatePlaces.fromDestination});
 * or the head of a row's children (a card's menu, "Add child task").
 */
export type CreatePlace =
    | { kind: 'note'; note: PlaceNote; spot: NoteSpot }
    | { kind: 'childOf'; taskId: string };

/** A place in a note: the place the place fields of the hub on a task to make name, and are opened on. */
export type PlaceInNote = Extract<CreatePlace, { kind: 'note' }>;

/** The head of a row's children: the place a line put under a row goes, the hub on a task not written yet opened on it (Add child task). */
export type ChildPlace = Extract<CreatePlace, { kind: 'childOf' }>;

/**
 * What the head of a row's children is, for the hub on a task not written
 * yet to say before the line is written (`CreatePlaces.facts`), and what a
 * line put there inherits (`inherits`): what the read layer gives the line
 * once it is written, and nothing else, with where it comes from
 * (`inheritedFrom`). A place in a note is read as the place fields read it
 * (`NotePlaces.readPlace`).
 *
 * - `childOf`: the row the line goes under, by its text (`parent`), the
 *   note it is in (`path`), and the heading of the section it stands in
 *   (`under`: the nearest above it; null above the note's first heading).
 * - `gone`: the row is no longer in the index.
 */
export type PlaceFacts =
    | { kind: 'childOf'; parent: string; path: string; under: string | null } & Inheritance
    | { kind: 'gone' } & Inheritance;

/**
 * The places a new task line is made in, as the hub on a task not written
 * yet asks of them: the daily note's place ({@link dailyNote}), the place
 * a note and a spot chosen name ({@link fromDestination}) and the place
 * fields that name a place ({@link askOf}), what the head of a row's
 * children is and what a line there inherits ({@link facts}), what a note
 * not there is made of ({@link seedAt}) and making it before the task
 * ({@link openNote}), the note a line put
 * there is in ({@link noteOf}), and the write of the line there
 * ({@link create}). Beside `NoteOps`, which answers the same of a send's
 * destination.
 */
export class CreatePlaces {
    constructor(
        private readonly app: App,
        private readonly operations: Operations,
        private readonly getSettings: () => TaskViewerSettings,
        private readonly getTask: (taskId: string) => Task | undefined,
    ) { }

    /** The place a view's "Create task for daily note" on `date` puts a line in: the settings' section of the day's daily note. */
    dailyNote(date: string): PlaceInNote {
        return { kind: 'note', note: { kind: 'daily', date }, spot: Destination.taskSection(this.getSettings()) };
    }

    /**
     * The place a task made for the note at `path` goes (a list's "+", its
     * filter naming the note): the settings' section of the note, as the
     * hub opened on no note offers its heading first.
     */
    inNote(path: string): PlaceInNote {
        return { kind: 'note', note: { kind: 'path', path }, spot: Destination.taskSection(this.getSettings()) };
    }

    /**
     * The place the place fields' answer `to` names (`PlaceFields`): its
     * note by its path, and where in it.
     *
     * `openedOn`, the place the hub on a task not written yet opened on: an
     * answer in its note stays the note it is — a daily note is still made
     * of its day's template — and takes the answer's spot alone. That is the
     * one place a daily note comes from: the fields answer with a path, and
     * every place the hub moved to since is the note at a path, which the
     * answer's path names again on its own.
     */
    fromDestination(to: NoteDestination, openedOn?: CreatePlace): PlaceInNote {
        if (openedOn?.kind === 'note' && this.pathOf(openedOn.note) === to.note.path) return { ...openedOn, spot: to.spot };
        return { kind: 'note', note: { kind: 'path', path: to.note.path }, spot: to.spot };
    }

    /**
     * What the note at `path` is made of when it is not there, as the place
     * fields name it on the hub opened on `openedOn`: by the place
     * {@link fromDestination} makes of it ({@link seedOf}). What the place
     * fields read a note not there as, what a create there makes it of, and
     * what a note made before the task is made of ({@link openNote}), so the
     * three agree.
     */
    seedAt(path: string, openedOn?: CreatePlace): NoteSeed {
        return this.seedOf(this.fromDestination({ note: { kind: 'new', path }, spot: 'end' }, openedOn).note);
    }

    /**
     * Make the note at `path` before the task, nothing put in it, of what
     * it is made of as the place fields name it on the hub opened on
     * `openedOn` ({@link seedAt}); the note there answered as made
     * (`Operations.openNote`). Whether it is there now, and why not, its
     * refusal left to the caller to say (the place fields, under the note
     * field).
     */
    openNote(path: string, openedOn?: CreatePlace): Promise<WriteAnswer> {
        return this.operations.openNote(path, this.seedAt(path, openedOn), { tellRefusal: false });
    }

    /**
     * The place fields as they name `place`, as they open (`PlacePane`'s
     * `initial`): the note field the note's name, holding its path as
     * picked — the note the path names, there or not yet
     * (`NoteName.find`) — and the heading field the section's heading, or
     * empty for the note's end.
     */
    askOf(place: PlaceInNote): DestinationAsk {
        return { note: NoteName.askOf(this.pathOf(place.note)), heading: place.spot === 'end' ? '' : place.spot.heading };
    }

    /**
     * The path of the note a line put in `place` is in: the day's note or
     * the note at the path, there or not yet; the note of the row it goes
     * under. Null when the row is no longer in the index.
     */
    noteOf(place: CreatePlace): string | null {
        if (place.kind === 'childOf') return this.getTask(place.taskId)?.file ?? null;
        return this.pathOf(place.note);
    }

    /**
     * What the head of a row's children `place` is, read as the vault holds
     * it now (see {@link PlaceFacts}). What a line there inherits is what the
     * reading gives the row's section, which its children stand in.
     */
    async facts(place: ChildPlace): Promise<PlaceFacts> {
        const parent = this.getTask(place.taskId);
        if (!parent) return { kind: 'gone', inherits: {} };
        const section = sectionAt(await this.linesOf(parent.file) ?? [], parent.line, this.getSettings());
        return { kind: 'childOf', parent: parent.content, path: parent.file, under: section?.heading?.text ?? null, ...inheritanceOf(section) };
    }

    /**
     * Write `row`, with the lines under it, in `place`: where the spot says
     * in the note, the note made of what its place says ({@link seedOf}) when
     * it is not there (`Operations.putInNote`), or at the head of the row's children
     * (`insertLine`). Whether it was written, and why not, as the write
     * answers (`WriteAnswer`), told as `opts` says.
     */
    create(place: CreatePlace, row: NewRow, opts: WriteTelling = {}): Promise<WriteAnswer> {
        if (place.kind === 'childOf') return this.operations.insertLine(place.taskId, row, 'firstChild', undefined, opts);
        return this.operations.putInNote(this.pathOf(place.note), place.spot, row, { ...opts, seed: this.seedOf(place.note) });
    }

    /**
     * What the note `note` names is made of when it is not there: the
     * daily note of a day, its day's template; the note at a path, the
     * template of the day the path is the daily note of (`dateOfPath`, the
     * daily notes' settings now) where that template is there to make it
     * of, and nothing otherwise. A path is not taken for a daily note where
     * the note would be made empty all the same, so a note made empty is
     * said so (a warning) wherever it is not a daily note's place.
     */
    private seedOf(note: PlaceNote): NoteSeed {
        if (note.kind === 'daily') return { kind: 'daily', date: note.date };
        const desc = dailyNotes(this.app);
        const date = templateOf(this.app, desc) === null ? null : dateOfPath(desc, note.path);
        return date === null ? { kind: 'empty' } : { kind: 'daily', date };
    }

    /** The path of `note`: the day's note as the daily notes' settings name it, or the path itself. */
    private pathOf(note: PlaceNote): string {
        return note.kind === 'daily' ? notePath(dailyNotes(this.app), note.date) : note.path;
    }

    /** The lines of the note at `path` as the vault holds them; null when there is none. */
    private async linesOf(path: string): Promise<string[] | null> {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return null;
        return splitLines(await this.app.vault.read(file)).lines;
    }
}

/**
 * Whether `a` and `b` are the same place: the same note, by what it is (the
 * daily note of the same day, or the note at the same path), and the same
 * spot in it (the end, or the section of the same heading, level and side);
 * or the head of the same row's children.
 */
export function samePlace(a: CreatePlace, b: CreatePlace): boolean {
    if (a.kind === 'childOf') return b.kind === 'childOf' && a.taskId === b.taskId;
    if (b.kind === 'childOf') return false;
    const sameNote = a.note.kind === 'daily'
        ? b.note.kind === 'daily' && a.note.date === b.note.date
        : b.note.kind === 'path' && a.note.path === b.note.path;
    return sameNote && sameSpot(a.spot, b.spot);
}

/** Whether `a` and `b` are the same spot: both the end, or the section of the same heading, level and side. */
function sameSpot(a: NoteSpot, b: NoteSpot): boolean {
    if (a === 'end' || b === 'end') return a === b;
    return a.heading === b.heading && a.level === b.level && a.side === b.side;
}
