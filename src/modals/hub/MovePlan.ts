import type { PropertyValue, Task } from '../../types';
import type { Inheritance } from '../../services/data/Inheritance';
import type { PlaceAnswer } from '../../services/data/NotePlaces';
import { withPlace } from '../../services/data/TaskDraft';
import { TagExtractor } from '../../services/parsing/utils/TagExtractor';
import { PropertyKey } from '../../services/parsing/utils/PropertyKey';
import { PropertyUpdatePlanner } from '../../services/persistence/PropertyUpdatePlanner';
import { TaskUpdateBuilder } from '../form/TaskUpdateBuilder';
import { FieldStates, type DateFieldKey, type InheritedSide, type OwnSide, type StyleField } from './fields/FieldState';
import { PropertyRows, type PropertyRow } from './fields/PropertyRows';

/**
 * A move of a row is a new task made with its fields filled with the
 * values the row has now. Where the row goes gives other values than where
 * it stands; for each key that makes a difference, the move keeps the
 * value the row has now written as the row's own ("current"), or leaves
 * the key to what the new place gives ("destination"). This is what
 * decides which keys those are, what the draft of the row is filled with,
 * and what each key's choice and remembered value are. Pure: it reads the
 * row as the disk holds it, the place, and the draft, and answers the
 * changes to put into the draft (`Partial<Task>`, as the fields hand them:
 * `TaskUpdateBuilder`).
 *
 * Which keys are rows is read of the row as the disk holds it (`saved`) and
 * what the place gives alone, never of the draft: typing in a field does
 * not take a row away. A key is a row where the saved row has no value of
 * its own of it and what it has from above (its value in effect) is not
 * what the place gives, no value and nothing counting as one:
 * - it had a value: a row with a choice, filled with that value
 * - it had none and the place gives one, of a key that may say no value
 *   (the color, the line style, the mask, a custom property): a row with a
 *   choice, filled with no value, written as the field's menu writes it
 * - it had none and the place gives a date, a time or a due: a row that
 *   says what happens (`fact`), filled with nothing. A value typed in it
 *   makes it a row with a choice, until the draft has none of it again
 * - a tag it inherited that the place does not give: a row that says what
 *   happens, the tag written as the row's own. A tag the place adds is no
 *   row: it is said above [Move] (`MoveShown.added`)
 *
 * Each key's choice and remembered value follow the draft: a draft with a
 * value of its own of a key that is a row is "current", the value
 * remembered; one with none is "destination", the value still remembered
 * for choosing "current" again. A key's choice and value are kept while it
 * is no row, for when it is one again.
 *
 * A new note (`newNote`) has no rows and fills nothing: what the row
 * inherits is sent there another way.
 */

/** Where the row goes, as the plan takes it: a place in a note there, and what a line put there inherits; or a new note. */
export type MovePlace =
    | { readonly kind: 'note'; readonly inheritance: Inheritance }
    | { readonly kind: 'newNote' };

/** The keys of a date, a time or a due, by the field of the task that holds each. */
export type MoveDate = 'startDate' | 'startTime' | 'endDate' | 'endTime' | 'due';

/** A key a move may make a row of: a date, a style, a custom property (by its key folded) or a tag. */
export type MoveKey = MoveDate | StyleField | `prop:${string}` | `tag:${string}`;

/** Whether the draft writes the value it has now as the row's own, or leaves the key to the place. */
export type MoveChoice = 'current' | 'destination';

/**
 * A key's row.
 * - `kind`: `choice` where either side may be chosen; `fact` where the row
 *   only says what happens: a date the place gives and the row had none of,
 *   while nothing is typed in it, and a tag
 * - `current`: the value the row has now: the draft's own, else the one
 *   remembered, else the one it is filled with; none for a date's fact row
 *   with nothing typed
 * - `destination`: what the place gives
 * - `choice`: "current" while the draft has a value of its own of the key
 */
interface ValueRow<F, V> {
    readonly field: F;
    readonly kind: 'choice' | 'fact';
    readonly current: OwnSide<V>;
    readonly destination: InheritedSide<V>;
    readonly choice: MoveChoice;
}

export type MoveRow =
    | ({ readonly type: 'date'; readonly key: MoveDate } & ValueRow<MoveDate, string>)
    | ({ readonly type: 'style'; readonly key: StyleField } & ValueRow<StyleField, string>)
    | ({ readonly type: 'property'; readonly key: `prop:${string}`; readonly name: string } & ValueRow<string, PropertyValue>)
    | { readonly type: 'tag'; readonly key: `tag:${string}`; readonly tag: string; readonly kind: 'fact'; readonly held: boolean };

/** What the move shows of the keys: their rows, the tags the place adds, and whether it goes to a new note (no rows). */
export interface MoveShown {
    readonly rows: readonly MoveRow[];
    readonly added: readonly string[];
    readonly newNote: boolean;
}

/** A key's choice and the value remembered for "current"; none remembered before the draft had one. */
interface KeyMemory {
    readonly choice: MoveChoice;
    readonly kept?: Held;
}

/**
 * The plan: the row as the disk holds it, the place it last went to (where
 * it stands as it opens), each key's choice and value, and the draft as the
 * plan last read it, which a change of the draft is told against.
 */
export interface MovePlan {
    readonly saved: Task;
    readonly place: MovePlace;
    readonly memory: ReadonlyMap<MoveKey, KeyMemory>;
    readonly seen: Task;
}

/** A step of the plan: the plan after it, and the change to put into the draft for it (null: none). */
export interface MoveStep {
    readonly plan: MovePlan;
    readonly updates: Partial<Task> | null;
}

type Value = string | PropertyValue;
type Held = Exclude<OwnSide<Value>, { kind: 'none' }>;

/** What makes a key a row, of the saved row and the place. */
type Outcome =
    | { type: 'date'; key: MoveDate; fills: OwnSide<string>; before: InheritedSide<string>; destination: InheritedSide<string>; fact: boolean }
    | { type: 'style'; key: StyleField; fills: OwnSide<string>; before: InheritedSide<string>; destination: InheritedSide<string> }
    | { type: 'property'; key: `prop:${string}`; folded: string; name: string; fills: OwnSide<PropertyValue>; before: InheritedSide<PropertyValue>; destination: InheritedSide<PropertyValue> }
    | { type: 'tag'; key: `tag:${string}`; tag: string };

const NONE = { kind: 'none' } as const;
const DATES: readonly MoveDate[] = ['startDate', 'startTime', 'endDate', 'endTime', 'due'];
const STYLES: readonly StyleField[] = ['color', 'linestyle', 'mask'];
/** No value of a custom property, as the field's menu writes it. */
const NO_VALUE: PropertyValue = { type: 'null', spelling: '' };

export const MovePlans = {
    /** The plan of a move of `saved`, the row as the disk holds it, which stands where it is: no key is a row. */
    start(saved: Task): MovePlan {
        return {
            saved,
            place: { kind: 'note', inheritance: { inherits: saved.cascadeContext ?? {}, inheritedFrom: saved.inheritedFrom } },
            memory: new Map(),
            seen: saved,
        };
    },

    /**
     * The place the fields' answer names as the plan takes it; null where
     * it names no one place (no note, more than one, a heading written more
     * than once, a note not read), where the plan stays at the last.
     */
    placeOf(answer: PlaceAnswer): MovePlace | null {
        if (answer.kind !== 'to') return null;
        const { place } = answer;
        if (place.to.spot !== 'end' && place.heading?.kind === 'many') return null;
        if (place.kind === 'new') return { kind: 'newNote' };
        return { kind: 'note', inheritance: { inherits: place.inherits, inheritedFrom: place.inheritedFrom } };
    },

    /** The rows of the plan's place, as the draft `draft` holds the keys. */
    shown(plan: MovePlan, draft: Task): MoveShown {
        if (plan.place.kind === 'newNote') return { rows: [], added: [], newNote: true };
        const rows = [...outcomes(plan.saved, plan.place).values()].map(out => rowOf(plan, draft, out));
        return { rows, added: addedTags(plan.saved, plan.place.inheritance, draft), newNote: false };
    },

    /**
     * The draft changed (a field, the source): each key that is a row and
     * whose own value changed is "current", its value remembered, or,
     * with none, "destination".
     */
    drafted(plan: MovePlan, draft: Task): MovePlan {
        let memory: Map<MoveKey, KeyMemory> | null = null;
        for (const out of outcomes(plan.saved, plan.place).values()) {
            const now = ownOf(draft, out);
            if (sameOwn(ownOf(plan.seen, out), now)) continue;
            memory ??= new Map(plan.memory);
            memory.set(out.key, now.kind === 'none' ? { ...memory.get(out.key), choice: 'destination' } : { choice: 'current', kept: now });
        }
        return { ...plan, memory: memory ?? plan.memory, seen: draft };
    },

    /**
     * The row goes to `place`. A key that becomes a row and has no value of
     * its own in the draft is filled, while its choice is "current", with
     * its remembered value or, the first time, with what it is filled with;
     * one with a value of its own keeps it, as "current". A key that stops
     * being a row loses its own value where that is what it had in effect
     * before the move: the place gives the same, and the value in effect
     * stays. A value typed otherwise stays.
     */
    moved(plan: MovePlan, draft: Task, place: MovePlace): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        const was = outcomes(read.saved, read.place);
        const now = outcomes(read.saved, place);
        const memory = new Map(read.memory);
        const writes: [Outcome, OwnSide<Value>][] = [];
        for (const out of now.values()) {
            if (was.has(out.key)) continue;
            const own = ownOf(draft, out);
            if (own.kind !== 'none') {
                memory.set(out.key, { choice: 'current', kept: own });
                continue;
            }
            const fill = fillOf(memory.get(out.key), out);
            if (fill) writes.push([out, fill]);
        }
        for (const out of was.values()) {
            if (now.has(out.key)) continue;
            const own = ownOf(draft, out);
            if (own.kind !== 'none' && sameAsBefore(own, out)) writes.push([out, NONE]);
        }
        return written({ ...read, place, memory }, draft, writes);
    },

    /** The key `key`, a row, set to `choice`: "current" writes its remembered value, or what it is filled with; "destination" takes its own value out. */
    choose(plan: MovePlan, draft: Task, key: MoveKey, choice: MoveChoice): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        const out = outcomes(read.saved, read.place).get(key);
        if (!out) return { plan: read, updates: null };
        return chosen(read, draft, [out], choice);
    },

    /** Every row set to `choice`: "current" writes each remembered value (the tags put back); "destination" takes each own value out (the tags written taken out). */
    chooseAll(plan: MovePlan, draft: Task, choice: MoveChoice): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        return chosen(read, draft, [...outcomes(read.saved, read.place).values()], choice);
    },
};

function chosen(plan: MovePlan, draft: Task, outs: readonly Outcome[], choice: MoveChoice): MoveStep {
    const memory = new Map(plan.memory);
    const writes: [Outcome, OwnSide<Value>][] = [];
    for (const out of outs) {
        const had = memory.get(out.key);
        memory.set(out.key, { ...had, choice });
        if (choice === 'destination') {
            writes.push([out, NONE]);
            continue;
        }
        if (ownOf(draft, out).kind !== 'none') continue;
        const fill = fillOf({ choice, kept: had?.kept }, out);
        if (fill) writes.push([out, fill]);
    }
    return written({ ...plan, memory }, draft, writes);
}

/** What a key that is a row writes as "current": its remembered value, else what it is filled with; none where that is nothing (a date's fact row). */
function fillOf(memory: KeyMemory | undefined, out: Outcome): Held | null {
    if ((memory?.choice ?? 'current') !== 'current') return null;
    const fill = memory?.kept ?? (out.type === 'tag' ? { kind: 'value', value: out.tag } as const : out.fills);
    return fill.kind === 'none' ? null : fill;
}

/** The writes put over the draft one after another, as one change; the plan reads the draft as they leave it. */
function written(plan: MovePlan, draft: Task, writes: readonly [Outcome, OwnSide<Value>][]): MoveStep {
    let next = draft;
    let updates: Partial<Task> | null = null;
    for (const [out, own] of writes) {
        const update = writeOf(next, out, own);
        if (!update) continue;
        updates = { ...(updates ?? {}), ...update };
        next = { ...next, ...update };
    }
    return { plan: { ...plan, seen: next }, updates };
}

/** The change that makes `own` the key's own value in `task`: none, a value, or no value, as the fields write each. */
function writeOf(task: Task, out: Outcome, own: OwnSide<Value>): Partial<Task> | null {
    switch (out.type) {
        case 'date': {
            const value = own.kind === 'value' ? own.value as string : undefined;
            // A row read with no date of a field holds it as empty.
            if ((task[out.key] || undefined) === value) return null;
            const update: Partial<Task> = {};
            update[out.key] = value;
            return update;
        }
        case 'style':
            if (own.kind === 'noValue') return TaskUpdateBuilder.styleHidden(task, out.key);
            return TaskUpdateBuilder.styleField(task, out.key, own.kind === 'value' ? own.value as string : '');
        case 'property': {
            const props = { ...task.properties };
            const had = PropertyKey.get(props, out.folded);
            delete props[out.folded];
            if (own.kind !== 'none') {
                props[out.folded] = { key: had?.key ?? out.name, value: own.kind === 'value' ? own.value as PropertyValue : NO_VALUE };
            }
            return TaskUpdateBuilder.customProperties(task, props);
        }
        case 'tag': {
            if (own.kind !== 'none') return TaskUpdateBuilder.tags(task, [...task.tags, out.tag]);
            // A tag the name holds is the name's: it goes with the name alone.
            if (TagExtractor.fromContent(task.content).includes(out.tag)) return null;
            return TaskUpdateBuilder.tags(task, task.tags.filter(tag => tag !== out.tag));
        }
    }
}

/** The keys that are rows where `place` is, in the order the rows stand: dates, styles, custom properties, tags. */
function outcomes(saved: Task, place: MovePlace): Map<MoveKey, Outcome> {
    const found = new Map<MoveKey, Outcome>();
    if (place.kind === 'newNote') return found;
    const there = withPlace(saved, { file: saved.file, ...place.inheritance });
    for (const key of DATES) {
        const field: DateFieldKey = key === 'due' ? 'dueDate' : key;
        const was = FieldStates.ofDate(saved, field);
        if (was.own.kind !== 'none') continue;
        const destination = FieldStates.ofDate(there, field).inherited;
        if (sameSide(was.inherited, destination, Object.is)) continue;
        const fact = was.inherited.kind !== 'value';
        found.set(key, { type: 'date', key, fills: fact ? NONE : { kind: 'value', value: was.inherited.value }, before: was.inherited, destination, fact });
    }
    for (const key of STYLES) {
        const was = FieldStates.ofStyle(saved, key);
        if (was.own.kind !== 'none') continue;
        const destination = FieldStates.ofStyle(there, key).inherited;
        if (sameSide(was.inherited, destination, Object.is)) continue;
        found.set(key, { type: 'style', key, fills: filledWith(was.inherited), before: was.inherited, destination });
    }
    const before = propertyRows(saved);
    const after = propertyRows(there);
    for (const folded of new Set([...before.keys(), ...after.keys()])) {
        const was = before.get(folded);
        if (was && was.state.own.kind !== 'none') continue;
        const wasSide = was?.state.inherited ?? NONE;
        const destination = after.get(folded)?.state.inherited ?? NONE;
        if (sameSide(wasSide, destination, PropertyUpdatePlanner.sameWritten)) continue;
        const key = `prop:${folded}` as const;
        const name = (wasSide.kind === 'value' ? was?.key : after.get(folded)?.key) ?? folded;
        found.set(key, { type: 'property', key, folded, name, fills: filledWith(wasSide), before: wasSide, destination });
    }
    const given = new Set(place.inheritance.inherits.tags ?? []);
    for (const tag of saved.cascadeContext?.tags ?? []) {
        if (saved.tags.includes(tag) || given.has(tag)) continue;
        found.set(`tag:${tag}`, { type: 'tag', key: `tag:${tag}`, tag });
    }
    return found;
}

/** What a key the saved row had nothing of its own of is filled with: the value it had in effect, else no value. */
function filledWith<V>(before: InheritedSide<V>): OwnSide<V> {
    return before.kind === 'value' ? { kind: 'value', value: before.value } : { kind: 'noValue' };
}

/** The custom property rows of `task`, by the key folded. */
function propertyRows(task: Task): Map<string, PropertyRow> {
    return new Map(PropertyRows.of({ task, findings: [], locked: () => false }).map(row => [row.folded, row]));
}

/** The tags the place adds to the row: those it gives that the row has neither inherited nor of its own in the draft. */
function addedTags(saved: Task, inheritance: Inheritance, draft: Task): string[] {
    const had = new Set([...(saved.cascadeContext?.tags ?? []), ...saved.tags, ...draft.tags]);
    return (inheritance.inherits.tags ?? []).filter(tag => !had.has(tag));
}

function rowOf(plan: MovePlan, draft: Task, out: Outcome): MoveRow {
    const own = ownOf(draft, out);
    if (out.type === 'tag') return { type: 'tag', key: out.key, tag: out.tag, kind: 'fact', held: own.kind !== 'none' };
    const choice: MoveChoice = own.kind === 'none' ? 'destination' : 'current';
    const current = own.kind !== 'none' ? own : plan.memory.get(out.key)?.kept ?? out.fills;
    switch (out.type) {
        case 'date':
            return {
                type: 'date', key: out.key, field: out.key, kind: out.fact && own.kind === 'none' ? 'fact' : 'choice',
                current: current as OwnSide<string>, destination: out.destination, choice,
            };
        case 'style':
            return { type: 'style', key: out.key, field: out.key, kind: 'choice', current: current as OwnSide<string>, destination: out.destination, choice };
        case 'property':
            return {
                type: 'property', key: out.key, field: out.folded, name: out.name, kind: 'choice',
                current: current as OwnSide<PropertyValue>, destination: out.destination, choice,
            };
    }
}

/** What `task` says of the key itself: a value, no value, or nothing. */
function ownOf(task: Task, out: Outcome): OwnSide<Value> {
    switch (out.type) {
        case 'date': return FieldStates.ofDate(task, out.key === 'due' ? 'dueDate' : out.key).own;
        case 'style': return FieldStates.ofStyle(task, out.key).own;
        case 'property': return propertyRows(task).get(out.folded)?.state.own ?? NONE;
        case 'tag': return task.tags.includes(out.tag) ? { kind: 'value', value: out.tag } : NONE;
    }
}

/** Whether two of a key's own sides say the same. */
function sameOwn(a: OwnSide<Value>, b: OwnSide<Value>): boolean {
    if (a.kind !== 'value' || b.kind !== 'value') return a.kind === b.kind;
    return sameValue(a.value, b.value);
}

/** Whether the key's own side says what the saved row had in effect: its value, or no value for none. */
function sameAsBefore(own: OwnSide<Value>, out: Outcome): boolean {
    if (out.type === 'tag') return own.kind === 'value';
    const { before } = out;
    if (own.kind === 'value') return before.kind === 'value' && sameValue(own.value, before.value);
    return before.kind !== 'value';
}

function sameValue(a: Value, b: Value): boolean {
    if (typeof a === 'string' || typeof b === 'string') return a === b;
    return PropertyUpdatePlanner.sameWritten(a, b);
}

/** Whether two values given from above are the same in effect: no value and nothing count as one. */
function sameSide<V>(a: InheritedSide<V>, b: InheritedSide<V>, same: (x: V, y: V) => boolean): boolean {
    if (a.kind !== 'value' || b.kind !== 'value') return a.kind !== 'value' && b.kind !== 'value';
    return same(a.value, b.value);
}
