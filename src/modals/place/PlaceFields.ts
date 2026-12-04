import { t } from '../../i18n';
import { logWarn } from '../../log/log';
import type { DestinationAsk, PlaceAnswer, PlaceFound, PlaceRead } from '../../services/data/NotePlaces';
import type { FormIssue } from '../form/FormIssue';
import { LastAnswer } from '../form/LastAnswer';
import { DestinationText } from '../noteops/DestinationText';

/**
 * The place fields of a hub: a note and where in it (a heading's section,
 * or the note's end) the task is made, or a row moved to. This is their
 * logic, apart from the DOM: what they name, told to the hub's host, and
 * what is said under them. What they look like is the place's group of the
 * form's basic tab (`PlacePane`). The hub on a task not written yet holds
 * them, and the hub on a row while it moves the row.
 *
 * - What the destination is, is asked of the vault whenever a field
 *   changes, as they open, when the host asks it again, and when the vault
 *   tells of a change to a note they may name (`VaultChanges`), and at no
 *   other time (`PlaceFieldsHost.read`, the fields read once with what a
 *   line put there inherits: `NotePlaces.readPlace`). A change from
 *   outside (a note made, written, removed or renamed, by the editor, a
 *   sync or another plugin) is read as typing what the fields hold again
 *   is: what is typed in them stays. The changes listened to are those
 *   that may change the answer ({@link concerns}): a note or a folder by
 *   a name the fields or their last answer name. The host is told the fields are being read at once, before the answer
 *   (`reading`), so a create asked meanwhile waits for it; and then the
 *   answer to what they hold now (`answered`): the note, where in it and
 *   what a line there inherits, why they name no note, or that it could
 *   not be read (a read that fails or throws). Each `reading` is followed
 *   by one answer to what the fields hold then, unless a later `reading`
 *   came first: an asking a later one came after hands on nothing, its
 *   read answered or failed, and the later one answers. The host waits on
 *   this.
 * - The note and the heading go as they are named, a heading by the name
 *   more than once too: whether the task has one place there is the host's
 *   to find, as it reads the place.
 * - What is said under the fields is theirs ({@link PlaceFields.state}),
 *   unless the host says it, of the answers it is told (the move does, as
 *   its send says it). Of their own, only what is wrong or to be warned of
 *   is said: a name no note can have, more than one note by the name, more
 *   than one heading by the name; a note made, the folder made with it,
 *   notes by its name in other folders, a note the views do not show.
 *   Which note and where in it the task goes is said by the line above the
 *   create, which is in sight from either tab; the empty note field is
 *   asked for there too.
 * - A note not there yet has no headings to choose from, and nothing is said
 *   under the fields of its headings or of whether the views read it,
 *   whatever lines it is to be made of (a daily note's template): what those
 *   lines say of where the task goes is said by the line above the create.
 * - An Enter in a field is not theirs: the hub that holds them says what it
 *   does (`PlacePaneOptions.onEnter`).
 */

/** What the fields' issues are said of: the note field, or the heading field. */
export type PlaceField = 'note' | 'heading';

/** What the surface shows. */
export interface PlaceViewState {
    /** The headings of the note the fields name, for the heading field to offer. */
    headings: readonly string[];
    /**
     * What is said under the fields: the note made first of the note
     * field's, where they name a note to make (`noteIssues`, the move's
     * send alike).
     */
    issues: readonly FormIssue<PlaceField>[];
    /** The path of the note the fields name to make, which the note field's first issue says is made; null where they name a note there, or none. */
    made: string | null;
}

export interface PlaceSurface {
    render(state: PlaceViewState): void;
}

/**
 * A change the vault tells of (`create`, `modify`, `delete`, `rename`): the
 * path of the note or the folder now, and before a rename.
 */
export interface VaultChange {
    kind: 'create' | 'modify' | 'delete' | 'rename';
    path: string;
    /** The path before a rename. */
    oldPath?: string;
    folder: boolean;
}

/** What tells the fields of the vault's changes: listened to until the returned function is called. */
export interface VaultChanges {
    on(listener: (change: VaultChange) => void): () => void;
}

export interface PlaceFieldsHost {
    /** What the destination the fields name is, and what a line put there inherits (`NotePlaces.readPlace`). */
    read(ask: DestinationAsk): Promise<PlaceRead>;
    /** The fields changed, or opened: their answer is to come, without fail. */
    reading(): void;
    /** The answer to what the fields hold now, `unread` where it could not be read; only the answer to the last asking. */
    answered(answer: PlaceAnswer): void;
}

export class PlaceFields {
    private ask: DestinationAsk;
    /** What the destination is, as last answered, null where it could not be read: an answer is taken only to the last asking. */
    private readonly answer = new LastAnswer<PlaceRead | null>();
    private disposed = false;
    /** Stop listening to the vault's changes. */
    private readonly unlisten: () => void;

    /**
     * @param surface what draws what is said under the fields; null where the host says it, of the answers it is told (`PlacePaneOptions.says`)
     * @param changes what tells of the vault's changes, listened to until {@link dispose}
     */
    constructor(
        initial: DestinationAsk,
        private readonly host: PlaceFieldsHost,
        private readonly surface: PlaceSurface | null,
        changes: VaultChanges,
    ) {
        this.ask = { ...initial };
        this.unlisten = changes.on((change) => {
            if (this.concerns(change)) this.lookUp();
        });
        this.lookUp();
    }

    /** The fields changed: the host is told so, and the destination is asked again. */
    fieldsChanged(ask: DestinationAsk): void {
        this.ask = { ...ask };
        this.lookUp();
    }

    /** The host asks what the fields hold to be read again, the note having changed under it: told as a change is. */
    readAgain(): void {
        this.lookUp();
    }

    state(): PlaceViewState {
        const read = this.answer.value;
        if (!read) return { headings: [], issues: [], made: null };
        if (read.kind === 'unnamed') {
            return { headings: [], issues: read.why.why === 'empty' ? [] : [{ at: 'note', tone: 'error', text: DestinationText.unnamed(read) }], made: null };
        }
        if (read.kind === 'ambiguous') {
            return { headings: [], issues: [{ at: 'note', tone: 'error', text: DestinationText.ambiguous(read) }], made: null };
        }
        if (read.kind === 'new') return { headings: [], issues: noteIssues(read), made: read.path };
        return { headings: read.headings, issues: [...noteIssues(read), ...headingIssues(read)], made: null };
    }

    /** The path of the note the fields name, as last answered: there, or to be made; null where they name none, or it could not be read. */
    path(): string | null {
        const read = this.answer.value;
        return read && (read.kind === 'new' || read.kind === 'existing') ? read.path : null;
    }

    dispose(): void {
        this.disposed = true;
        this.unlisten();
    }

    /**
     * Whether `change` may change what the fields' answer is: a note, there
     * or not, by the name the fields hold or the last answer named (the
     * note, its namesakes, the notes the name points at), whose being there,
     * lines or path the answer is read of, the notes by its name elsewhere
     * among them; or a folder holding one of the notes the last answer named,
     * or on the path of the note it makes. A note is told by its name alone,
     * case and normalization aside, as the note field finds a note by it.
     */
    private concerns(change: VaultChange): boolean {
        const paths = change.oldPath === undefined ? [change.path] : [change.path, change.oldPath];
        const read = this.answer.value;
        if (change.folder) {
            const notes = pathsOf(read).map(folded);
            return paths.some(folder => notes.some(note => note.startsWith(`${folded(folder)}/`)));
        }
        const names = new Set([nameOf(this.ask.note.picked ?? this.ask.note.text), ...pathsOf(read).map(nameOf)]);
        return paths.some(path => /\.md$/i.test(path) && names.has(nameOf(path)));
    }

    /** Tell the host the fields are being read, and ask what they name; the answer is taken only if no asking came after. */
    private lookUp(): void {
        if (this.disposed) return;
        this.host.reading();
        void this.take({ ...this.ask });
    }

    private async take(ask: DestinationAsk): Promise<void> {
        if (!(await this.answer.ask(() => this.read(ask)))) return;
        if (this.disposed) return;
        this.surface?.render(this.state());
        this.host.answered(answerOf(this.answer.value));
    }

    /** What the destination `ask` names is; null where the read fails or throws. */
    private async read(ask: DestinationAsk): Promise<PlaceRead | null> {
        try {
            return await this.host.read(ask);
        } catch (e) {
            logWarn(`[PlaceFields] the destination could not be read: ${String(e)}`);
            return null;
        }
    }
}

/** The paths of the notes `read` names: the note, there or to be made, and its namesakes; the notes a name points at. */
function pathsOf(read: PlaceRead | null): string[] {
    if (read === null || read.kind === 'unnamed') return [];
    if (read.kind === 'ambiguous') return read.files.map(file => file.path);
    return read.kind === 'new' ? [read.path, ...read.namesakes.map(file => file.path)] : [read.path];
}

/** The name of the note a path, or a note field's text, names: its last part, without `.md`, case and normalization aside. */
function nameOf(text: string): string {
    const name = text.trim().replace(/\.md$/i, '').trim();
    return folded(name.slice(name.lastIndexOf('/') + 1));
}

/** A name or a path as compared with another: case and normalization aside, as the note field compares them. */
function folded(text: string): string {
    return text.normalize('NFC').toLowerCase();
}

/** What the host is told of `read`: the note, where in it and what a line there inherits, why the fields name no note, or that it could not be read. */
function answerOf(read: PlaceRead | null): PlaceAnswer {
    if (read === null) return { kind: 'unread' };
    return read.kind === 'unnamed' || read.kind === 'ambiguous' ? read : { kind: 'to', place: read };
}

/**
 * What is said under the note field of the note `place` names: a note made
 * (by its name or at a path typed, the path left to the line above the
 * create), the folder made with it and its namesakes, and a note there the
 * views do not show, all warnings; nothing else of a note there is.
 */
function noteIssues(place: PlaceFound): FormIssue<PlaceField>[] {
    const warn = (text: string): FormIssue<PlaceField> => ({ at: 'note', tone: 'warning', text });
    const out: FormIssue<PlaceField>[] = [];
    if (place.kind === 'new') {
        out.push(warn(t('modal.newTask.noteNew')));
        if (place.folderMade !== null) out.push(warn(t('modal.destination.noteFolderMade', { folder: place.folderMade })));
        const namesakes = DestinationText.namesakes(place);
        if (namesakes !== null) out.push(warn(namesakes));
    } else if (place.ignored) out.push(warn(t('modal.newTask.ignored', { note: place.path })));
    return out;
}

/** What is said under the heading field: why there is no one place, of more than one heading by the name; nothing otherwise. */
function headingIssues(place: PlaceFound): FormIssue<PlaceField>[] {
    const spot = place.to.spot;
    if (spot === 'end' || place.heading?.kind !== 'many') return [];
    const text = t('modal.newTask.headings', { note: place.path, heading: spot.heading, count: String(place.heading.count) });
    return [{ at: 'heading', tone: 'error', text }];
}
