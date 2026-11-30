import type { Properties, Task } from '../../types';
import type { FilterState } from '../filter/FilterTypes';
import type { Inheritance } from './Inheritance';
import { TagExtractor } from '../parsing/utils/TagExtractor';

/**
 * What a task not written yet is made with and put in a place by: the
 * values it opens with (`DraftSeed`), the name it goes by (`DRAFT_ID`),
 * and where it would be written (`DraftAt`, `withPlace`). The task itself
 * is held as lines (`RowDraft.blank`), by the hub that makes it
 * (`DraftHost`); a move's draft is put in the place it goes the same way
 * (`RowMove`). Pure: what it reads of the place is handed in.
 *
 * What a draft inherits, and from where, is what the place answers (a
 * place in a note as the place fields read it, `NotePlaces.readPlace`;
 * under a row, `CreatePlaces.facts`), whatever the draft says itself, as
 * the reading gives a row (`NoteTasks.inheritance`): the draft reads as the
 * row will once it is written and read.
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

/**
 * Values a draft is made to have that the place it is put in may give
 * already: what a line there inherits has the same shape
 * (`Task.cascadeContext`). Where the place gives a value, the draft needs
 * not write it.
 */
export type DraftGiven = NonNullable<Task['cascadeContext']>;

/** What a draft is opened with besides its seed and its place. */
export interface DraftOptions {
    /** Values the place the draft is put in may give already: written where it does not. */
    given?: DraftGiven;
    /** What the task is made to meet: warned of while it does not. */
    wants?: DraftWants;
}

/**
 * The filter a task is made to meet, and what it is made from, which the
 * warning names while the task does not meet it: a list's conditions, or
 * the Kanban board's filter.
 */
export interface DraftWants {
    readonly filter: FilterState;
    readonly from: 'list' | 'kanban';
}

/**
 * The seed's values as a field's change of a task that has none
 * (`RowDraft.apply` of a blank draft): each value given, and its own tags
 * with the name's, as `Task.tags` holds them.
 */
export function seedChange(seed: DraftSeed): Partial<Task> {
    const { tags, ...values } = seed;
    const change: Partial<Task> = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
    if (tags !== undefined) change.tags = TagExtractor.merge(tags, TagExtractor.fromContent(seed.content ?? ''));
    return change;
}

/** Where a draft would be written: the note, and what a line put there inherits and from where. */
export interface DraftAt extends Inheritance {
    file: string;
}

/** The name of a draft, which no row of the index takes (each names its parser and note: `RowNames`). */
export const DRAFT_ID = 'draft';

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
