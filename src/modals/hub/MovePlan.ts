import type { Properties, PropertyValue, Task } from '../../types';
import type { Inheritance } from '../../services/data/Inheritance';
import type { PlaceAnswer } from '../../services/data/NotePlaces';
import { withPlace } from '../../services/data/TaskDraft';
import { TagExtractor } from '../../services/parsing/utils/TagExtractor';
import { PropertyKey } from '../../services/parsing/utils/PropertyKey';
import { PropertyValues } from '../../services/parsing/utils/PropertyValues';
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
 * rows of the subtree as the disk holds them, the place, and the draft's
 * rows, and answers the changes to put into each (`Partial<Task>`, as the
 * fields hand them: `TaskUpdateBuilder`).
 *
 * A task inherits nothing of the task above it: the row's children and
 * theirs inherit from the note and its sections as the row does, and lose
 * what the row would lose. So the same is done for each row of the subtree
 * (`MoveRows`, by where it stands in the subtree as the disk holds it, 0
 * the row): which of its keys make a difference is read of that row, and
 * it is filled with its own value in effect. Only the row has choices: a
 * key the row makes a row of is chosen for the whole subtree; one it does
 * not (the row has a value of its own of it) keeps, in each child, the
 * value it had.
 *
 * Which keys are rows is read of the rows as the disk holds them (`saved`)
 * and what the place gives alone, never of the draft: typing in a field
 * does not take a row away. A key is a row of a row where the saved row
 * has no value of its own of it and what it has from above (its value in
 * effect) is not what the place gives, no value and nothing counting as
 * one:
 * - it had a value: a row with a choice, filled with that value
 * - it had none and the place gives one, of a key that may say no value
 *   (the color, the line style, the mask, a custom property): a row with a
 *   choice, filled with no value, written as the field's menu writes it
 * - it had none and the place gives a date, a time or a due: a row that
 *   says what happens (`fact`), filled with nothing. A value typed in it
 *   makes it a row with a choice
 * - a tag it inherited that the place does not give: a row that says what
 *   happens, the tag written as the row's own. A tag the place adds is no
 *   row: it is said under the tags' field (`MoveShown.added`)
 *
 * Choosing "destination" leaves the value the row has now unused, not
 * changed: it is remembered still, the row's current side shows it, and
 * choosing "current" writes it back, of a date as of any key. Emptying a
 * field changes it: the row's value now is none, and so is the one
 * remembered. A date has no way of saying no value, so "current" writes
 * nothing of it then, and the row only says what happens where the place
 * gives one; any other key writes no value, as the field's menu does.
 * No value is written to hide what the place gives: of a date, a color, a
 * line style or a mask the place gives nothing of, a field emptied writes
 * nothing, and is no row, neither side having a value. A custom property
 * is a row still, and "current" keeps its key with no value: a key there
 * with no value is not the key not there.
 *
 * Each key's choice follows the row's draft: a draft with a value of its
 * own (no value among them) of a key that is a row is "current"; one with
 * none is "destination". The row's own values of its keys are remembered
 * as the draft changes them, emptied ones as none; a child's are those the
 * source writes in it, emptying one remembering nothing of it. A tag taken
 * out is as "destination". A key's choice and values are kept while it is
 * no row, for when it is one again.
 *
 * While the row moves, the draft's lines of its custom properties hold
 * their order: a line stays where it is, wherever the draft has it, the
 * source's order as the fields'. A key the draft has no line of goes back
 * where its line last stood among the others (`MovePlan.lines`, read of
 * the draft each time the plan reads it); one it never had a line of
 * stands as the row has it where it stands, its keys in the order of their
 * values in effect there, then those the place alone gives, in the order
 * it gives them (`placeOrder`). Each row of the subtree holds its own.
 * That order (`propertyOrder`) puts a key in, of a choice or a field alike
 * (`ordered`): just above the first key it ranks after; a key it does not
 * rank, one added in a field, goes past the last, and ranks after every
 * other once the plan reads it. Which keys have lines is the choices, so
 * the same choices stand in the same order, whatever order the sides are
 * chosen in. The field's rows of the keys a move keeps read the same order
 * (`MoveShown.propertyOrder`).
 *
 * A new note is a place as any other: what a line put there inherits is
 * read of the note as the move makes it, the values the row inherits where
 * it stands written into it (`InheritedValues.valuesIn`), so the place
 * gives what the row had from above, and no key is a row.
 */

/** Where the row goes, as the plan takes it: what a line put there inherits. */
export interface MovePlace {
    readonly inheritance: Inheritance;
}

/**
 * The rows of the subtree moved, by where each stands in the subtree as the
 * disk holds it (its line less the row's): 0 the row, then its children and
 * theirs (`RowDraft.byLine`).
 */
export type MoveRows = ReadonlyMap<number, Task>;

/** Changes to put into the rows of the subtree, by where each stands in it (`RowDraft.applyRows`). */
export type MoveUpdates = ReadonlyMap<number, Partial<Task>>;

/** The keys of a date, a time or a due, by the field of the task that holds each. */
export type MoveDate = 'startDate' | 'startTime' | 'endDate' | 'endTime' | 'due';

/** A key a move may make a row of: a date, a style, a custom property (by its key folded) or a tag. */
export type MoveKey = MoveDate | StyleField | `prop:${string}` | `tag:${string}`;

/** Whether the draft writes the value it has now as the row's own, or leaves the key to the place. */
export type MoveChoice = 'current' | 'destination';

/**
 * A key's row.
 * - `kind`: `choice` where either side may be chosen; `fact` where the row
 *   only says what happens: a date whose current side is none (the row had
 *   none and nothing is typed, or its field was emptied) and the place
 *   gives one, and a tag
 * - `current`: the value the row has now: the draft's own, else the one
 *   remembered, else the one it is filled with; none for a date the row
 *   had none of with nothing typed, or one emptied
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

/**
 * What the move shows of the row's keys: their rows, the tags the place
 * adds, and, for each side, whether
 * it is the side of every key: choosing it of every key (`chooseAll`)
 * changes nothing in the draft. Neither may be: a tag taken out by its ×
 * is put back by "current", a key set otherwise by "destination".
 */
export interface MoveShown {
    readonly rows: readonly MoveRow[];
    readonly added: readonly string[];
    readonly allChosen: Readonly<Record<MoveChoice, boolean>>;
    /** The row's custom property keys folded, in the order the move puts the row's own ones in. */
    readonly propertyOrder: readonly string[];
}

type Value = string | PropertyValue;
/** A value remembered of a key: a value, no value, or none, of a row's date emptied. */
type Held = OwnSide<Value>;
type Written = Exclude<OwnSide<Value>, { kind: 'none' }>;

/**
 * The plan: the rows of the subtree as the disk holds them, the place it
 * last went to (where it stands as it opens), each of the row's keys'
 * choice, each row's values remembered, and the draft's rows as the plan
 * last read them, which a change of the draft is told against.
 */
export interface MovePlan {
    readonly saved: MoveRows;
    /**
     * The keys the plan compares: no other key is a row, whatever the place
     * gives, and the draft is filled with nothing of it. Null, every key.
     */
    readonly keys: ReadonlySet<MoveKey> | null;
    readonly place: MovePlace;
    /** The choice of each key the row made a row of; "current" before any. */
    readonly choices: ReadonlyMap<MoveKey, MoveChoice>;
    /** For each row of the subtree, the value of its own of each of its keys last held, the row's emptied as what emptying leaves; nothing before it held one. */
    readonly kept: ReadonlyMap<number, ReadonlyMap<MoveKey, Held>>;
    /**
     * For each row of the subtree, its custom property keys folded in the
     * order of its lines as the plan last read the draft, a key with no
     * line then where its line last stood; nothing before the plan read it.
     */
    readonly lines: ReadonlyMap<number, readonly string[]>;
    readonly seen: MoveRows;
}

/** A step of the plan: the plan after it, and the changes to put into the draft's rows for it (null: none). */
export interface MoveStep {
    readonly plan: MovePlan;
    readonly updates: MoveUpdates | null;
}

/** What makes a key a row, of a saved row and the place. */
type Outcome =
    | { type: 'date'; key: MoveDate; fills: OwnSide<string>; before: InheritedSide<string>; destination: InheritedSide<string>; fact: boolean }
    | { type: 'style'; key: StyleField; fills: OwnSide<string>; before: InheritedSide<string>; destination: InheritedSide<string> }
    | { type: 'property'; key: `prop:${string}`; folded: string; name: string; fills: OwnSide<PropertyValue>; before: InheritedSide<PropertyValue>; destination: InheritedSide<PropertyValue> }
    | { type: 'tag'; key: `tag:${string}`; tag: string };

/** The keys that are rows of each row of the subtree, by where it stands in it. */
type Outcomes = Map<number, Map<MoveKey, Outcome>>;

/** A write: the row of the subtree, its key, and what its own value of it is to be. */
type Write = readonly [number, Outcome, OwnSide<Value>];

const ROW = 0;
const NONE = { kind: 'none' } as const;
const DATES: readonly MoveDate[] = ['startDate', 'startTime', 'endDate', 'endTime', 'due'];
const STYLES: readonly StyleField[] = ['color', 'linestyle', 'mask'];
/** No value of a custom property, as the field's menu writes it. */
const NO_VALUE: PropertyValue = { type: 'null', spelling: '' };
const NOTHING_KEPT: ReadonlyMap<MoveKey, Held> = new Map();

export const MovePlans = {
    /**
     * The plan of a move of `saved`, the rows of the subtree as the disk
     * holds them, which stands where it is: no key is a row. Of `keys`
     * alone, where they are named (`keysOf`); of every key, where not.
     */
    start(saved: MoveRows, keys: ReadonlySet<MoveKey> | null = null): MovePlan {
        const row = rowOf(saved);
        return {
            saved,
            keys,
            place: { inheritance: { inherits: row.cascadeContext ?? {}, inheritedFrom: row.inheritedFrom } },
            choices: new Map(),
            kept: new Map(),
            lines: new Map(),
            seen: saved,
        };
    },

    /** The keys of the values `inherits` holds: those a plan compares where it is to keep no other (`start`). */
    keysOf(inherits: Inheritance['inherits']): ReadonlySet<MoveKey> {
        const keys = new Set<MoveKey>();
        for (const key of [...DATES, ...STYLES]) if (inherits[key] !== undefined) keys.add(key);
        for (const folded of Object.keys(inherits.properties ?? {})) keys.add(`prop:${folded}`);
        for (const tag of inherits.tags ?? []) keys.add(`tag:${tag}`);
        return keys;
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
        return { inheritance: { inherits: place.inherits, inheritedFrom: place.inheritedFrom } };
    },

    /** The row's rows at the plan's place, as the draft's rows `draft` hold the keys. */
    shown(plan: MovePlan, draft: MoveRows): MoveShown {
        const row = rowOf(draft);
        const rows = [...outcomes(rowOf(plan.saved), plan.place, plan.keys).values()].flatMap(out => shownOf(plan, row, out) ?? []);
        const allChosen = {
            current: MovePlans.chooseAll(plan, draft, 'current').updates === null,
            destination: MovePlans.chooseAll(plan, draft, 'destination').updates === null,
        };
        return { rows, added: addedTags(rowOf(plan.saved), plan.place.inheritance, row), allChosen, propertyOrder: propertyOrder(plan, ROW, row) };
    },

    /**
     * `updates`, a change of the row in the draft `draft`, with the custom
     * properties it puts in that the row has none of in the order the move
     * keeps (`propertyOrder`), as the plan's own changes are.
     */
    ordered(plan: MovePlan, draft: MoveRows, updates: Partial<Task>): Partial<Task> {
        if (!updates.properties) return updates;
        const row = rowOf(draft);
        return { ...updates, properties: ordered(row, updates.properties, propertyOrder(plan, ROW, row)) };
    },

    /**
     * The draft changed (a field, the source): each key that is a row of a
     * row and whose own value there changed has the value remembered; of
     * the row, it is "current" with a value or no value, and "destination"
     * with none, the field emptied: what is remembered of the row is then
     * what emptying leaves (none of a date, else no value). A child's
     * emptied, and a tag taken out, remember nothing. Each row's custom
     * property lines are remembered in the order the draft has them.
     */
    drafted(plan: MovePlan, draft: MoveRows): MovePlan {
        let choices: Map<MoveKey, MoveChoice> | null = null;
        let kept: Map<number, ReadonlyMap<MoveKey, Held>> | null = null;
        const lines = new Map(plan.lines);
        for (const [at, outs] of subtreeOutcomes(plan, plan.place)) {
            const now = draft.get(at);
            const was = plan.seen.get(at) ?? plan.saved.get(at);
            if (!now || !was) continue;
            lines.set(at, linesOf(plan, at, now));
            for (const out of outs.values()) {
                const own = ownOf(now, out);
                if (sameOwn(ownOf(was, out), own)) continue;
                if (at === ROW) {
                    choices ??= new Map(plan.choices);
                    choices.set(out.key, own.kind === 'none' ? 'destination' : 'current');
                }
                const held = own.kind !== 'none' ? own : at === ROW ? emptiedOf(out) : null;
                if (!held) continue;
                kept ??= new Map(plan.kept);
                kept.set(at, new Map(kept.get(at) ?? NOTHING_KEPT).set(out.key, held));
            }
        }
        return { ...plan, choices: choices ?? plan.choices, kept: kept ?? plan.kept, lines, seen: draft };
    },

    /**
     * The subtree goes to `place`. A key that becomes a row of a row and
     * has no value of its own there in the draft is filled, while its
     * choice is "current", with its remembered value or, the first time,
     * with what it is filled with; one with a value of its own keeps it,
     * remembered (of the row, as "current"). A key that stops being a row
     * of a row loses its own value there where that is what it had in
     * effect before the move: the place gives the same, and the value in
     * effect stays. A value typed otherwise stays.
     */
    moved(plan: MovePlan, draft: MoveRows, place: MovePlace): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        const was = subtreeOutcomes(read, read.place);
        const now = subtreeOutcomes(read, place);
        const choices = new Map(read.choices);
        const kept = new Map(read.kept);
        const chosen = now.get(ROW) ?? new Map<MoveKey, Outcome>();
        const writes: Write[] = [];
        for (const [at, outs] of now) {
            const task = draft.get(at);
            if (!task) continue;
            for (const out of outs.values()) {
                if (was.get(at)?.has(out.key)) continue;
                const own = ownOf(task, out);
                if (own.kind !== 'none') {
                    if (at === ROW) choices.set(out.key, 'current');
                    kept.set(at, new Map(kept.get(at) ?? NOTHING_KEPT).set(out.key, own));
                    continue;
                }
                const choice = chosen.has(out.key) ? choices.get(out.key) ?? 'current' : 'current';
                const fill = fillOf(choice, kept.get(at)?.get(out.key), out);
                if (fill) writes.push([at, out, fill]);
            }
        }
        for (const [at, outs] of was) {
            const task = draft.get(at);
            if (!task) continue;
            for (const out of outs.values()) {
                if (now.get(at)?.has(out.key)) continue;
                const own = ownOf(task, out);
                if (own.kind !== 'none' && sameAsBefore(own, out)) writes.push([at, out, NONE]);
            }
        }
        return written({ ...read, place, choices, kept }, draft, writes);
    },

    /**
     * The key `key`, a row of the row, set to `choice` for the subtree:
     * "current" writes each row's remembered value, or what it is filled
     * with; "destination" takes each row's own value out.
     */
    choose(plan: MovePlan, draft: MoveRows, key: MoveKey, choice: MoveChoice): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        const outs = subtreeOutcomes(read, read.place);
        if (!outs.get(ROW)?.has(key)) return { plan: read, updates: null };
        return chosen(read, draft, outs, [key], choice);
    },

    /** Every row of the row set to `choice` for the subtree: "current" writes each remembered value (the tags put back); "destination" takes each own value out (the tags written taken out). */
    chooseAll(plan: MovePlan, draft: MoveRows, choice: MoveChoice): MoveStep {
        const read = MovePlans.drafted(plan, draft);
        const outs = subtreeOutcomes(read, read.place);
        return chosen(read, draft, outs, [...(outs.get(ROW)?.keys() ?? [])], choice);
    },
};

function chosen(plan: MovePlan, draft: MoveRows, outs: Outcomes, keys: readonly MoveKey[], choice: MoveChoice): MoveStep {
    const choices = new Map(plan.choices);
    for (const key of keys) choices.set(key, choice);
    const writes: Write[] = [];
    for (const [at, of] of outs) {
        const task = draft.get(at);
        if (!task) continue;
        for (const key of keys) {
            const out = of.get(key);
            if (!out) continue;
            if (choice === 'destination') {
                writes.push([at, out, NONE]);
                continue;
            }
            if (ownOf(task, out).kind !== 'none') continue;
            const fill = fillOf(choice, plan.kept.get(at)?.get(key), out);
            if (fill) writes.push([at, out, fill]);
        }
    }
    return written({ ...plan, choices }, draft, writes);
}

/**
 * What a key that is a row writes as "current": its remembered value, else
 * what it is filled with; none where that is nothing (a date the row had
 * none of, or one emptied), where it is no value of a style the place gives
 * no value of (nothing for it to hide), or where the choice is "destination".
 */
function fillOf(choice: MoveChoice, kept: Held | undefined, out: Outcome): Written | null {
    if (choice !== 'current') return null;
    const fill = kept ?? (out.type === 'tag' ? { kind: 'value', value: out.tag } as const : out.fills);
    if (fill.kind === 'none') return null;
    if (fill.kind === 'noValue' && out.type === 'style' && out.destination.kind !== 'value') return null;
    return fill;
}

/** What emptying the row's field of a key leaves remembered: none of a date, which has no way of saying no value; no value of any other; nothing of a tag. */
function emptiedOf(out: Outcome): Held | null {
    switch (out.type) {
        case 'date': return NONE;
        case 'tag': return null;
        default: return { kind: 'noValue' };
    }
}

/** The writes put over the draft's rows one after another, as one change of each row; the plan reads the rows as they leave them. */
function written(plan: MovePlan, draft: MoveRows, writes: readonly Write[]): MoveStep {
    const next = new Map(draft);
    let updates: Map<number, Partial<Task>> | null = null;
    for (const [at, out, own] of writes) {
        const task = next.get(at)!;
        const update = writeOf(task, out, own, propertyOrder(plan, at, task));
        if (!update) continue;
        updates ??= new Map();
        updates.set(at, { ...updates.get(at), ...update });
        next.set(at, { ...task, ...update });
    }
    return { plan: { ...plan, seen: next }, updates };
}

/**
 * The change that makes `own` the key's own value in `task`: none, a value,
 * or no value, as the fields write each; a custom property `task` has none
 * of put in as `order` ranks it.
 */
function writeOf(task: Task, out: Outcome, own: OwnSide<Value>, order: readonly string[]): Partial<Task> | null {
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
            if (own.kind === 'none') delete props[out.folded];
            else props[out.folded] = { key: had?.key ?? out.name, value: own.kind === 'value' ? own.value as PropertyValue : NO_VALUE };
            return TaskUpdateBuilder.customProperties(task, ordered(task, props, order));
        }
        case 'tag': {
            if (own.kind !== 'none') return TaskUpdateBuilder.tags(task, [...task.tags, out.tag]);
            // A tag the name holds is the name's: it goes with the name alone.
            if (TagExtractor.fromContent(task.content).includes(out.tag)) return null;
            return TaskUpdateBuilder.tags(task, task.tags.filter(tag => tag !== out.tag));
        }
    }
}

/** The row of the subtree: the one every other is below. */
function rowOf(rows: MoveRows): Task {
    const row = rows.get(ROW);
    if (!row) throw new RangeError('the rows of a move hold no row at 0');
    return row;
}

/** The keys that are rows of each saved row of the plan's subtree where `place` is, of the keys it compares. */
function subtreeOutcomes(plan: Pick<MovePlan, 'saved' | 'keys'>, place: MovePlace): Outcomes {
    const found: Outcomes = new Map();
    for (const [at, task] of plan.saved) found.set(at, outcomes(task, place, plan.keys));
    return found;
}

/**
 * The keys that are rows of `saved` where `place` is, in the order the rows
 * stand: dates, styles, custom properties, tags. Of `keys` alone, where
 * they are named.
 */
function outcomes(saved: Task, place: MovePlace, keys: ReadonlySet<MoveKey> | null): Map<MoveKey, Outcome> {
    const found = new Map<MoveKey, Outcome>();
    for (const [key, out] of allOutcomes(saved, place)) if (!keys || keys.has(key)) found.set(key, out);
    return found;
}

/** The keys that are rows of `saved` where `place` is, whichever the plan compares. */
function allOutcomes(saved: Task, place: MovePlace): Map<MoveKey, Outcome> {
    const found = new Map<MoveKey, Outcome>();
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
    for (const folded of propertyOrderOf(before, after)) {
        const was = before.get(folded);
        if (was && was.state.own.kind !== 'none') continue;
        const wasSide = was?.state.inherited ?? NONE;
        const destination = after.get(folded)?.state.inherited ?? NONE;
        if (sameSide(wasSide, destination, PropertyValues.same)) continue;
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

/**
 * The order the move puts the custom properties of the row of the subtree
 * at `at` in, by the key folded, `task` that row in the draft: the keys it
 * has lines of in the order of their lines, then each key it has none of
 * where its line last stood (`linesOf`), then each it never had a line of
 * as the row ranks it where the plan's place is (`placeOrder`).
 */
function propertyOrder(plan: MovePlan, at: number, task: Task): string[] {
    return merged(linesOf(plan, at, task), placeOrder(plan.saved.get(at)!, plan.place));
}

/** The keys of `task`'s lines in their order, with those the plan remembers of the row at `at` that `task` has no line of where they last stood among them. */
function linesOf(plan: MovePlan, at: number, task: Task): string[] {
    return merged(Object.keys(task.properties), plan.lines.get(at) ?? []);
}

/**
 * The order the custom properties of `saved` stand in where `place` is,
 * by the key folded: its keys as it stands, in the order of its rows there
 * (`PropertyRows.of`: of the values in effect), then the keys the place
 * alone gives, in the order of their rows there.
 */
function placeOrder(saved: Task, place: MovePlace): string[] {
    return propertyOrderOf(propertyRows(saved), propertyRows(withPlace(saved, { file: saved.file, ...place.inheritance })));
}

/** `first`, with each key of `then` it has not put among them as `then` ranks them (`PropertyRows.placed`). */
function merged(first: readonly string[], then: readonly string[]): string[] {
    let keys = [...first];
    for (const key of then) if (!keys.includes(key)) keys = PropertyRows.placed(keys, key, then);
    return keys;
}

function propertyOrderOf(before: ReadonlyMap<string, PropertyRow>, after: ReadonlyMap<string, PropertyRow>): string[] {
    return [...new Set([...before.keys(), ...after.keys()])];
}

/**
 * `props`, the custom properties wanted of `task`, with those `task` has
 * none of put among the others as `order` ranks them (`PropertyRows.placed`),
 * in the order they come; those it has stay in the order they come.
 */
function ordered(task: Task, props: Properties, order: readonly string[]): Properties {
    const has = (folded: string) => Object.prototype.hasOwnProperty.call(task.properties, folded);
    let keys = Object.keys(props).filter(has);
    for (const folded of Object.keys(props)) if (!has(folded)) keys = PropertyRows.placed(keys, folded, order);
    return Object.fromEntries(keys.map(folded => [folded, props[folded]]));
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

/**
 * The row of a key as the draft holds it; none for a date or a style with a
 * value on neither side (a field emptied where the place gives nothing):
 * what either side writes leaves the key with no value in effect.
 */
function shownOf(plan: MovePlan, draft: Task, out: Outcome): MoveRow | null {
    const own = ownOf(draft, out);
    if (out.type === 'tag') return { type: 'tag', key: out.key, tag: out.tag, kind: 'fact', held: own.kind !== 'none' };
    const choice: MoveChoice = own.kind === 'none' ? 'destination' : 'current';
    const current = own.kind !== 'none' ? own : plan.kept.get(ROW)?.get(out.key) ?? out.fills;
    if (out.type !== 'property' && current.kind !== 'value' && out.destination.kind !== 'value') return null;
    switch (out.type) {
        case 'date':
            return {
                type: 'date', key: out.key, field: out.key, kind: current.kind === 'none' ? 'fact' : 'choice',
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

/** Whether two of a key's own sides are written alike: a change of the spelling alone is a change the draft holds. */
function sameOwn(a: OwnSide<Value>, b: OwnSide<Value>): boolean {
    if (a.kind !== 'value' || b.kind !== 'value') return a.kind === b.kind;
    if (typeof a.value === 'string' || typeof b.value === 'string') return a.value === b.value;
    return PropertyUpdatePlanner.sameWritten(a.value, b.value);
}

/** Whether the key's own side says, as a value, what the saved row had in effect: its value, or no value for none. */
function sameAsBefore(own: OwnSide<Value>, out: Outcome): boolean {
    if (out.type === 'tag') return own.kind === 'value';
    const { before } = out;
    if (own.kind !== 'value') return before.kind !== 'value';
    if (before.kind !== 'value') return false;
    const a = own.value;
    const b = before.value;
    if (typeof a === 'string' || typeof b === 'string') return a === b;
    return PropertyValues.same(a, b);
}

/** Whether two values given from above are the same in effect: no value and nothing count as one. */
function sameSide<V>(a: InheritedSide<V>, b: InheritedSide<V>, same: (x: V, y: V) => boolean): boolean {
    if (a.kind !== 'value' || b.kind !== 'value') return a.kind !== 'value' && b.kind !== 'value';
    return same(a.value, b.value);
}
