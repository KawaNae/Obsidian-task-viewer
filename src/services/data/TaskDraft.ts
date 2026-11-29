import type { Properties, Task, TaskViewerSettings } from '../../types';
import type { Inheritance } from './Inheritance';
import { createTempTask } from './createTempTask';
import { TagExtractor } from '../parsing/utils/TagExtractor';
import type { NewRow } from '../persistence/NewRow';
import { RowDraft } from './RowDraft';

/**
 * A task not written yet, as a `Task`: what the fields of a hub on it show
 * and change before anything is written, and the row (`NewRow`) a write
 * puts in a place from it. Pure: what it reads of the place is handed in
 * (`DraftAt`).
 *
 * Its own values are what the user gives it; what the layers above give
 * it, and from where, are what the place answers (a place in a note as
 * the place fields read it, `NotePlaces.readPlace`; under a row,
 * `CreatePlaces.facts`),
 * whatever the draft says itself, as the reading gives a row
 * (`NoteTasks.inheritance`): the draft reads as the row will once it is
 * written and read.
 *
 * What a row has only once it is a line:
 * - `id`: {@link DRAFT_ID}, which no row of the index is named
 * - `file`: the note it would be written in, there or not yet
 * - `line`: -1, no line of it
 * - `originalText`, `childIds`, `childLines`, `propertyFindings`: none
 */

/** The values a draft is made with, any of them left out. */
export interface DraftSeed {
    statusChar?: string;
    content?: string;
    startDate?: string;
    startTime?: string;
    endDate?: string;
    endTime?: string;
    due?: string;
    /** Its own tags, as `Task.tags` holds them: the content's are put in with them. */
    tags?: string[];
    color?: string | null;
    linestyle?: string | null;
    mask?: string | null;
    properties?: Properties;
}

/** Where a draft would be written: the note, and what a line put there inherits and from where. */
export interface DraftAt extends Inheritance {
    file: string;
}

/** The name of a draft, which no row of the index takes (each names its parser and note: `RowNames`). */
export const DRAFT_ID = 'draft';

const STYLE_FIELDS = ['color', 'linestyle', 'mask'] as const;

/** A draft at `at` holding `seed`'s values as its own. */
export function draftTask(at: DraftAt, seed: DraftSeed = {}): Task {
    const content = seed.content ?? '';
    const base = createTempTask({
        id: DRAFT_ID,
        file: at.file,
        line: -1,
        content,
        statusChar: seed.statusChar,
        startDate: seed.startDate,
        startTime: seed.startTime,
        endDate: seed.endDate,
        endTime: seed.endTime,
        due: seed.due,
    });
    const task: Task = {
        ...base,
        tags: TagExtractor.merge(seed.tags ?? [], TagExtractor.fromContent(content)),
        properties: seed.properties ?? {},
    };
    for (const field of STYLE_FIELDS) if (seed[field] !== undefined) task[field] = seed[field];
    return withPlace(task, at);
}

/**
 * `updates` put over the draft, as a field hands them on (`HubHost.put`).
 * A new name with no tags handed with it keeps the tags the draft declares
 * and takes the new name's in place of the old one's: the tags a name
 * holds are its own (`TagExtractor.declaredTags`), as the reading takes
 * them from the line.
 */
export function applyToDraft(task: Task, updates: Partial<Task>, at: DraftAt): Task {
    const next: Task = { ...task, ...updates };
    if ('content' in updates && !('tags' in updates)) {
        next.tags = TagExtractor.merge(TagExtractor.declaredTags(task.tags, task.content), TagExtractor.fromContent(next.content));
    }
    return withPlace(next, at);
}

/**
 * The draft at `at`: in its note, given what a line put there is. What a
 * place answering again changes.
 */
export function withPlace(task: Task, at: DraftAt): Task {
    const { cascadeContext: _was, inheritedFrom: _from, ...own } = task;
    const placed: Task = { ...own, file: at.file };
    if (Object.keys(at.inherits).length > 0) placed.cascadeContext = at.inherits;
    if (at.inheritedFrom) placed.inheritedFrom = at.inheritedFrom;
    return placed;
}

/**
 * The row a write puts in for the draft: its line, and the property lines
 * of its own values, each as a field's change writes it to a draft of a
 * row no note holds yet (`RowDraft.blank`, `RowDraft.apply`), a level of
 * `unit` under the line. A value it has none of has no line: a style left
 * empty, no tags beyond the name's, a property not there. A style or
 * property it says it has none of hides what it would inherit; one it says
 * alike to what it would inherit is written all the same, as its own. No
 * property line, no `children`.
 */
export function newRowOf(task: Task, settings: TaskViewerSettings, unit: string): NewRow {
    const own: Partial<Task> = {
        statusChar: task.statusChar,
        content: task.content,
        startDate: task.startDate,
        startTime: task.startTime,
        endDate: task.endDate,
        endTime: task.endTime,
        due: task.due,
    };
    for (const field of STYLE_FIELDS) {
        const value = task[field];
        if (value === null || (value !== undefined && value.trim() !== '')) own[field] = value;
    }
    if (TagExtractor.declaredTags(task.tags, task.content).length > 0) own.tags = task.tags;
    if (Object.keys(task.properties).length > 0) own.properties = task.properties;

    const draft = RowDraft.blank(settings, unit);
    const refused = draft.apply(own);
    // A blank row has no property line to find wrong, and each key is written once.
    if (refused) throw new Error(`a draft's own values were refused on a blank row: ${refused.kind}`);
    const row = draft.replacement()!;
    return row.children.length > 0 ? { line: row.text, children: row.children.map(child => child.text) } : { line: row.text };
}
