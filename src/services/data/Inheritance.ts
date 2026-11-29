import type { Task, TaskViewerSettings } from '../../types';
import { logWarn } from '../../log/log';
import { FileParsePipeline } from '../parsing/FileParsePipeline';
import { NoteSections } from '../parsing/tree/NoteSections';
import { NoteTasks } from '../parsing/tree/NoteTasks';
import type { ResolvedSources, SectionNode } from '../parsing/tree/Sections';
import { draftOver } from '../persistence/FileLines';
import { noteWith, type NoteSpot, type NoteValue } from '../persistence/Notes';
import { Block } from '../persistence/utils/Placement';

/** What a line put in a place inherits there: the values its section resolves to, as a row's `cascadeContext` holds them. */
export type Inherits = NonNullable<Task['cascadeContext']>;

/**
 * What a line put in a place inherits there (`inherits`), and where each of
 * those values comes from (`inheritedFrom`, as a row's holds it; absent when
 * no layer above says anything).
 */
export interface Inheritance {
    inherits: Inherits;
    inheritedFrom?: ResolvedSources;
}

/** A task line as the reading takes it, put where a new line goes to find the section it lands in. */
const PROBE = '- [ ] _';

/**
 * What a line put where `spot` says in the note whose lines are `lines`
 * inherits there: the resolution's answer (`FileParsePipeline.resolveSections`,
 * the reading the index makes) for the section the line lands in, the line
 * put where a write puts it (`Notes.noteWith`, the heading made when there
 * is none). `lines` are the note's, or those a note not there yet is made
 * of; `values`, those a note being made is written as it is made
 * (`noteWith`), before the line. Nothing where the line has no one place
 * (more than one heading by the name), nor in a note the index does not
 * read; `path` names the note in the log when where the line goes could
 * not be read.
 */
export function inheritanceAt(
    lines: readonly string[],
    spot: NoteSpot,
    settings: TaskViewerSettings,
    path: string,
    values: readonly NoteValue[] = [],
): Inheritance {
    const working = [...lines];
    let at: number;
    try {
        const { draft } = draftOver(working);
        const placed = noteWith(draft, values, spot, PROBE);
        if ('kind' in placed) return { inherits: {} };
        draft.put(placed, Block.line(PROBE));
        at = placed.at;
    } catch (e) {
        logWarn(`[Inheritance] where a line goes in ${path} could not be read: ${String(e)}`);
        return { inherits: {} };
    }
    return inheritanceOf(sectionAt(working, at, settings));
}

/** The section a line standing at `row` of `lines` is in, its values resolved; none in a note the index does not read. */
export function sectionAt(lines: readonly string[], row: number, settings: TaskViewerSettings): SectionNode | undefined {
    const read = FileParsePipeline.resolveSections(lines, settings);
    return read ? NoteSections.at(read.root, row) : undefined;
}

/** What a line standing in `section` inherits, and from where, as the reading gives a row there (`NoteTasks`); none with no section. */
export function inheritanceOf(section: SectionNode | undefined): Inheritance {
    if (!section) return { inherits: {} };
    const inheritedFrom = NoteTasks.sourcesOf(section);
    return inheritedFrom ? { inherits: NoteTasks.inheritance(section), inheritedFrom } : { inherits: NoteTasks.inheritance(section) };
}
