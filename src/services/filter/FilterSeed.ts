import type { Properties, Property, PropertyValue } from '../../types';
import type { DraftGiven, DraftSeed } from '../data/TaskDraft';
import { DateUtils } from '../../utils/DateUtils';
import { daysOfValue, type WindowContext } from '../../utils/DayWindow';
import { PropertyKey } from '../parsing/utils/PropertyKey';
import { TagRule } from '../parsing/utils/TagRule';
import { PropertyMatch } from './PropertyMatch';
import { compileFilter, type FilterAtom, type FilterExpr } from './FilterExpr';
import { isDateRange, isDateTimeText, isPresetValue, type DateFilterValue, type FilterState } from './FilterTypes';

/**
 * The values a field of a task the filter shows may hold: one of `values`
 * (`in`), or any but them (`notIn`). A field the filter does not ask of is
 * `notIn` none; one two conditions ask what no task holds of is `in` none.
 */
export interface Possible<T> {
    readonly kind: 'in' | 'notIn';
    readonly values: readonly T[];
}

/** A day, and a time of it where one is named. */
export interface Moment {
    readonly date: string;
    readonly time?: string;
}

/**
 * A tag a task has (`yes`) or has not: the tag itself (`under` false), or it
 * or one below it (`a/b` is under `a`), its case aside (`TagRule`).
 */
export interface TagLiteral {
    readonly tag: string;
    readonly under: boolean;
    readonly yes: boolean;
}

/**
 * The tags of a task the filter shows, a task holding more than one.
 *
 * - `clauses`: what the tags meet, each clause where one of its literals
 *   is. None is any tags; an empty clause is none, as two conditions ask
 *   what no task has
 * - `exactly`: the tags it has and no other (`only`), its case aside; null
 *   where the filter does not say. Where it does, the clauses are each met
 *   by them
 * - `required`: the tags it has each of (or one below it); where `exactly`
 *   says, those
 * - `offered`: every tag a clause asks it to have one of, those required
 *   too
 *
 * A tag a clause of one keeps the task from having as written is in neither
 * list, nor a word that is no tag; where it is a required one, both are
 * empty.
 */
export interface PossibleTags {
    readonly clauses: readonly (readonly TagLiteral[])[];
    readonly exactly: readonly string[] | null;
    readonly required: readonly string[];
    readonly offered: readonly string[];
}

/**
 * What each field of a task the filter shows may hold, worked out of the
 * filter alone (see {@link seedOfFilter}). A date's `null` is none set.
 * `properties` is by key folded (`PropertyKey.fold`), the key as the first
 * condition naming it writes it; a key the filter asks no value of is not
 * in it.
 */
export interface FilterSeed {
    readonly status: Possible<string>;
    readonly color: Possible<string>;
    readonly linestyle: Possible<string>;
    readonly note: Possible<string>;
    readonly start: Possible<Moment | null>;
    readonly end: Possible<Moment | null>;
    readonly due: Possible<Moment | null>;
    readonly properties: ReadonlyMap<string, Possible<Property>>;
    readonly tags: PossibleTags;
}

/**
 * What a task made to meet a filter opens with: the values its fields may
 * hold one of alone (see {@link decidedSeed}).
 *
 * - `seed`: the values written as the task's own whatever the place gives.
 *   The status, which nothing inherits
 * - `given`: the values the place the task is put in may give already
 *   (`Task.cascadeContext`'s shape): the color, the line style, the tags,
 *   the custom properties and the dates. Where the place gives the same, the
 *   task needs not write it
 * - `notePath`: the note the filter shows tasks of one of; null where it
 *   names none, or more than one
 */
export interface DecidedSeed {
    readonly seed: DraftSeed;
    readonly given: DraftGiven;
    readonly notePath: string | null;
}

/**
 * What each field of a task `filter` shows may hold (see {@link FilterSeed}).
 * Read by whatever makes a task for what a filter shows (a list's "+"), so
 * it knows nothing of where the filter comes from.
 *
 * It reads the tree the filter is evaluated by (`compileFilter`), each field
 * on its own: a condition is the values it lets its field hold, every other
 * field any; "and" holds the values each item lets a field hold (the
 * intersection), "or" those one of them lets it (the union), so an item
 * that does not ask of a field lets it hold any. A negation is read through
 * by De Morgan's laws. A value is told apart from another as the filter
 * tells it: a text field's as it is (a color normalized), a custom
 * property's as `PropertyMatch.equals` compares it, a tag as `TagRule`
 * reads it.
 *
 * - the status, the color, the line style and the note: `includes`, and
 *   `excludes` as any value but those; a task without one holds `''`
 * - a tag: the tags it has one of (`includes`, one below too; `equals`),
 *   those it has and no other (`only`), and those it has none of, nor one
 *   below (`excludes`)
 * - a custom property: `equals`, read as one value as a line writes one; a
 *   number or a boolean the condition gives unquoted, which finds the text
 *   of its spelling too, is counted as the number or the boolean alone
 * - the start, the end and the due: `equals` a date, a date and a time, or
 *   a preset that names one day as `ctx` counts it (none without `ctx`), and
 *   whether one is set at all. A range, a comparison and a preset of more
 *   days let any be held
 * - a condition on a parent asks nothing of the task itself
 *
 * A field's values are each other field's whatever they are: of
 * `(note a and red) or (note b and blue)`, the note may be a or b and the
 * color red or blue, a and blue together too.
 */
export function seedOfFilter(filter: FilterState | undefined, ctx?: WindowContext): FilterSeed {
    return seedOfShape(filter ? shapeOf(compileFilter(filter), true, ctx) : ANY);
}

/**
 * What each field of a task `expr` shows may hold, as {@link seedOfFilter}
 * reads a filter's tree: for a part of one too, a condition compiled alone
 * or an item of a group.
 */
export function seedOfExpr(expr: FilterExpr, ctx?: WindowContext): FilterSeed {
    return seedOfShape(shapeOf(expr, true, ctx));
}

/**
 * What each field may hold of a task both `a` and `b` let hold it: the
 * values of a task two filters show, as "and" reads its items.
 */
export function meetSeeds(a: FilterSeed, b: FilterSeed): FilterSeed {
    return seedOfShape(meetShapes(shapeOfSeed(a), shapeOfSeed(b)));
}

const TEXT_SLOTS = ['status', 'color', 'linestyle', 'note'] as const;
const DATE_SLOTS = ['start', 'end', 'due'] as const;

function seedOfShape(shape: Shape): FilterSeed {
    const at = <T>(slot: string): Possible<T> => {
        if (shape === null) return { kind: 'in', values: [] };
        const c = shape.get(slot);
        return c instanceof ValueSet ? { kind: c.kind, values: c.values as T[] } : { kind: 'notIn', values: [] };
    };
    const properties = new Map<string, Possible<Property>>();
    for (const slot of shape?.keys() ?? []) {
        if (slot.startsWith(PROPERTY)) properties.set(slot.slice(PROPERTY.length), at<Property>(slot));
    }
    const tags = shape === null ? Clauses.NONE : shape.get('tags') ?? Clauses.ANY;
    return {
        status: at('status'),
        color: at('color'),
        linestyle: at('linestyle'),
        note: at('note'),
        start: at('start'),
        end: at('end'),
        due: at('due'),
        properties,
        tags: (tags instanceof Clauses ? tags : Clauses.ANY).tags(),
    };
}

/** The shape `seed` was read from, a field that may hold any left out. */
function shapeOfSeed(seed: FilterSeed): Shape {
    const out = new Map<string, Constraint>();
    const put = <T>(slot: string, p: Possible<T>, meets: (value: T, named: T) => boolean): void => {
        if (p.kind === 'in' || p.values.length > 0) out.set(slot, ValueSet.of(p.kind === 'in', p.values, meets) as ValueSet<unknown>);
    };
    for (const slot of TEXT_SLOTS) put(slot, seed[slot], sameText);
    for (const slot of DATE_SLOTS) put(slot, seed[slot], sameMoment);
    for (const [folded, p] of seed.properties) put(PROPERTY + folded, p, meetsProperty);
    if (seed.tags.clauses.length > 0 || seed.tags.exactly) out.set('tags', new Clauses(seed.tags.clauses, seed.tags.exactly));
    return out;
}

/**
 * The values each field of `seed` may hold one of alone, as a task is made
 * with them (see {@link DecidedSeed}): a field that may hold more, or none,
 * gives nothing, nor one whose one value is no value (no status, no color,
 * no date, a custom property's value that reads as none or a key a line
 * cannot hold). The tags given are the required ones. An end with a time is
 * given only with a start with a time, which a line writing an end's time
 * needs.
 */
export function decidedSeed(seed: FilterSeed): DecidedSeed {
    const out: DraftSeed = {};
    const status = oneOf(seed.status);
    if (status) out.statusChar = status;

    const given: DraftGiven = {};
    const color = oneOf(seed.color);
    if (color) given.color = color;
    const linestyle = oneOf(seed.linestyle);
    if (linestyle) given.linestyle = linestyle;
    if (seed.tags.required.length > 0) given.tags = [...seed.tags.required];
    const start = oneOf(seed.start);
    if (start) {
        given.startDate = start.date;
        if (start.time) given.startTime = start.time;
    }
    const end = oneOf(seed.end);
    if (end && (!end.time || start?.time)) {
        given.endDate = end.date;
        if (end.time) given.endTime = end.time;
    }
    const due = oneOf(seed.due);
    if (due) given.due = DateUtils.joinDateTime(due.date, due.time) ?? due.date;
    const properties: Properties = {};
    for (const [folded, possible] of seed.properties) {
        const property = oneOf(possible);
        if (property && property.value.type !== 'null' && PropertyKey.charsNotIn(property.key).length === 0) properties[folded] = property;
    }
    if (Object.keys(properties).length > 0) given.properties = properties;

    return { seed: out, given, notePath: oneOf(seed.note) || null };
}

/** The one value `possible` holds, where it holds one alone. */
function oneOf<T>(possible: Possible<T>): T | undefined {
    return possible.kind === 'in' && possible.values.length === 1 ? possible.values[0] : undefined;
}

const PROPERTY = 'prop:';

/**
 * What a field may hold, as the tree is read: one of some values or any but
 * them ({@link ValueSet}), or the tags ({@link Clauses}).
 */
type Constraint = ValueSet<unknown> | Clauses;

/**
 * What each field of a task an item shows may hold, by field: a field not in
 * it may hold any. Null where no task is shown (an "or" of nothing).
 */
type Shape = ReadonlyMap<string, Constraint> | null;

const ANY: Shape = new Map();

/** What `expr` lets each field hold where `yes`, or where its negation is asked. */
function shapeOf(expr: FilterExpr, yes: boolean, ctx: WindowContext | undefined): Shape {
    switch (expr.kind) {
        case 'all':
        case 'any': {
            const shapes = expr.items.map(item => shapeOf(item, yes, ctx));
            // Not all is any of the nots; not any is all of them.
            return (expr.kind === 'all') === yes ? shapes.reduce(meetShapes, ANY) : shapes.reduce(joinShapes, null);
        }
        case 'not':
            return shapeOf(expr.item, !yes, ctx);
        case 'ancestors':
            return ANY;
        default:
            return shapeOfAtom(expr, yes, ctx);
    }
}

function meetShapes(a: Shape, b: Shape): Shape {
    if (a === null || b === null) return null;
    const out = new Map(a);
    for (const [slot, c] of b) {
        const had = out.get(slot);
        out.set(slot, had ? meet(had, c) : c);
    }
    return out;
}

function joinShapes(a: Shape, b: Shape): Shape {
    if (a === null) return b;
    if (b === null) return a;
    const out = new Map<string, Constraint>();
    for (const [slot, c] of a) {
        const other = b.get(slot);
        if (other) out.set(slot, join(c, other));
    }
    return out;
}

function meet(a: Constraint, b: Constraint): Constraint {
    return a instanceof Clauses ? a.meet(b as Clauses) : a.meet(b as ValueSet<unknown>);
}

function join(a: Constraint, b: Constraint): Constraint {
    return a instanceof Clauses ? a.join(b as Clauses) : a.join(b as ValueSet<unknown>);
}

/** What `atom` lets its field hold where `yes`, or where its negation is asked. */
function shapeOfAtom(atom: FilterAtom, yes: boolean, ctx: WindowContext | undefined): Shape {
    switch (atom.kind) {
        case 'textIn':
            if (atom.property === 'notation') return ANY;
            return only(atom.property === 'file' ? 'note' : atom.property, ValueSet.of(yes, atom.values, sameText));
        case 'tagUnder':
        case 'tagIs': {
            const literals = atom.tags.map((tag): TagLiteral => ({ tag, under: atom.kind === 'tagUnder', yes: true }));
            return only('tags', yes ? new Clauses([literals]) : new Clauses(literals.map(l => [{ ...l, yes: false }])));
        }
        case 'tagsExactly':
            return yes ? only('tags', new Clauses([], atom.tags)) : ANY;
        case 'date': {
            const moment = atom.op === 'equals' ? momentOf(atom.value, ctx) : null;
            return moment ? only(slotOfDate(atom.property), ValueSet.of<Moment | null>(yes, [moment], sameMoment)) : ANY;
        }
        case 'has':
            if (atom.property !== 'startDate' && atom.property !== 'endDate' && atom.property !== 'due') return ANY;
            return only(slotOfDate(atom.property), ValueSet.of<Moment | null>(!yes, [null], sameMoment));
        case 'propertyEquals':
            return only(PROPERTY + PropertyKey.fold(atom.key), ValueSet.of<Property>(yes, [{ key: atom.key, value: atom.value }], meetsProperty));
        default:
            return ANY;
    }
}

function only(slot: string, c: Constraint): Shape {
    return new Map([[slot, c]]);
}

function slotOfDate(property: 'startDate' | 'endDate' | 'due'): string {
    return property === 'startDate' ? 'start' : property === 'endDate' ? 'end' : 'due';
}

/**
 * Some of `values`, or any but them, as a field holds one value. `meets`
 * says whether a field holding `value` meets a condition naming `named`:
 * the filter's own comparison, so a value kept is one the field may hold.
 */
class ValueSet<T> {
    private constructor(
        readonly kind: 'in' | 'notIn',
        readonly values: readonly T[],
        private readonly meets: (value: T, named: T) => boolean,
    ) {}

    /** One of `values` where `yes`, any but them where not. */
    static of<T>(yes: boolean, values: readonly T[], meets: (value: T, named: T) => boolean): ValueSet<T> {
        return new ValueSet(yes ? 'in' : 'notIn', values, meets);
    }

    meet(other: ValueSet<T>): ValueSet<T> {
        const { kind, values } = other;
        if (this.kind === 'in' && kind === 'in') {
            const kept = this.values.filter(v => values.some(w => this.meets(v, w)));
            return this.with('in', this.union(kept, values.filter(w => this.values.some(v => this.meets(w, v)))));
        }
        if (this.kind === 'in') return this.with('in', this.values.filter(v => !values.some(w => this.meets(v, w))));
        if (kind === 'in') return this.with('in', values.filter(w => !this.values.some(v => this.meets(w, v))));
        return this.with('notIn', this.union(this.values, values));
    }

    join(other: ValueSet<T>): ValueSet<T> {
        const { kind, values } = other;
        if (this.kind === 'in' && kind === 'in') return this.with('in', this.union(this.values, values));
        // A value either lets the field hold is no longer one it may not.
        if (this.kind === 'in') return this.with('notIn', values.filter(w => !this.values.some(v => this.meets(v, w))));
        if (kind === 'in') return this.with('notIn', this.values.filter(v => !values.some(w => this.meets(w, v))));
        return this.with('notIn', this.values.filter(v => values.some(w => this.same(v, w))));
    }

    private with(kind: 'in' | 'notIn', values: readonly T[]): ValueSet<T> {
        return new ValueSet(kind, values, this.meets);
    }

    /** `a`, then each of `b` that is none of them. */
    private union(a: readonly T[], b: readonly T[]): T[] {
        const out = [...a];
        for (const w of b) if (!out.some(v => this.same(v, w))) out.push(w);
        return out;
    }

    /** Two values the filter does not tell apart: each meets a condition naming the other. */
    private same(a: T, b: T): boolean {
        return this.meets(a, b) && this.meets(b, a);
    }
}

function sameText(a: string, b: string): boolean {
    return a === b;
}

function sameMoment(a: Moment | null, b: Moment | null): boolean {
    return a === null || b === null ? a === b : a.date === b.date && a.time === b.time;
}

/**
 * Whether a property holding `value` meets a condition that it equals
 * `named` (`PropertyMatch.equals`). A condition's value that reads as no
 * value names the text of its spelling, and is held so.
 */
function meetsProperty(value: Property, named: Property): boolean {
    const held: PropertyValue = value.value.type === 'null'
        ? { type: 'text', text: value.value.spelling, spelling: value.value.spelling }
        : value.value;
    return PropertyMatch.equals(held, named.value as Parameters<typeof PropertyMatch.equals>[1]);
}

/**
 * The most clauses an "or" of tags is read into. Each clause is compared
 * with each other one, so the clauses of an "or" whose items each name
 * several tags, as many as each item's times each other's, take seconds by
 * the thousands; a filter written by hand rarely comes near this many.
 */
const MAX_CLAUSES = 256;

/**
 * The tags of a task, which holds more than one: clauses each of which it
 * meets, a clause met where one of its literals is (see {@link PossibleTags}).
 */
class Clauses {
    static readonly ANY = new Clauses([]);
    static readonly NONE = new Clauses([[]]);

    readonly clauses: readonly (readonly TagLiteral[])[];
    /** The tags the task has and no other, where a condition says so. */
    readonly exactly: readonly string[] | null;

    /**
     * Where `exactly` names the tags, each clause is met by them or by none
     * at all: a clause they do not meet leaves no task. Those that are met
     * stand beside a clause of each tag, which an "or" keeps of them.
     */
    constructor(clauses: readonly (readonly TagLiteral[])[], exactly: readonly string[] | null = null) {
        if (exactly && !clauses.every(c => c.some(l => metBy(exactly, l)))) {
            this.clauses = [[]];
            this.exactly = null;
            return;
        }
        const out: TagLiteral[][] = [];
        for (const clause of [...clauses, ...(exactly ?? []).map(tag => [written(tag)])].map(dedupe)) {
            // A clause that holds another adds nothing to it.
            if (out.some(had => holds(clause, had))) continue;
            for (let i = out.length - 1; i >= 0; i--) if (holds(out[i], clause)) out.splice(i, 1);
            out.push(clause);
        }
        this.clauses = out;
        this.exactly = exactly && keysOnce(exactly);
    }

    /** Both's clauses; two sets of tags each the only ones, where they differ, leave none. */
    meet(other: Clauses): Clauses {
        const [a, b] = [this.exactly, other.exactly];
        if (a && b && !sameTags(a, b)) return Clauses.NONE;
        return new Clauses([...this.clauses, ...other.clauses], a ?? b);
    }

    /**
     * Either's clauses: each clause of one with each of the other; the only
     * tags where both name them alike. Where they would be more than
     * {@link MAX_CLAUSES}, none: any tags, which holds what either lets the
     * task have, and leaves the clauses as few as reading them stays quick.
     */
    join(other: Clauses): Clauses {
        const [a, b] = [this.exactly, other.exactly];
        const many = this.clauses.length * other.clauses.length > MAX_CLAUSES;
        return new Clauses(many ? [] : this.clauses.flatMap(c => other.clauses.map(d => [...c, ...d])), a && b && sameTags(a, b) ? a : null);
    }

    /**
     * The tags required (a clause of one tag the task has) and offered (one
     * of any clause), but none a clause of one tag it has not keeps it from
     * having as written. A required tag the task cannot have at all leaves
     * none: no task is shown. Where the only tags are named, they are both.
     */
    tags(): PossibleTags {
        const { clauses, exactly } = this;
        if (clauses.some(c => c.length === 0)) return { clauses, exactly, required: [], offered: [] };
        if (exactly) {
            const words = exactly.filter(TagRule.isWord);
            return { clauses, exactly, required: words, offered: words };
        }
        const units = clauses.filter(c => c.length === 1).map(c => c[0]);
        const forbidden = units.filter(l => !l.yes).map(l => ({ ...l, yes: true }));
        const asked = units.filter(l => l.yes);
        if (asked.some(l => forbidden.some(n => implies(l, n)))) return { clauses, exactly, required: [], offered: [] };
        const writable = (tag: string): boolean => TagRule.isWord(tag) && !forbidden.some(n => implies(written(tag), n));
        const required = keysOnce(asked.map(l => l.tag)).filter(writable);
        const offered = keysOnce(clauses.flatMap(c => c.filter(l => l.yes).map(l => l.tag))).filter(writable);
        return { clauses, exactly, required, offered };
    }
}

/** The literal of having `tag` itself. */
function written(tag: string): TagLiteral {
    return { tag, under: false, yes: true };
}

/** Whether a task having `tags` and no other meets `l`. */
function metBy(tags: readonly string[], l: TagLiteral): boolean {
    return tags.some(tag => implies(written(tag), { ...l, yes: true })) === l.yes;
}

/** Whether two sets of tags are one, their case aside. */
function sameTags(a: readonly string[], b: readonly string[]): boolean {
    const keys = new Set(a.map(TagRule.key));
    return keysOnce(b).length === keys.size && b.every(tag => keys.has(TagRule.key(tag)));
}

function sameLiteral(a: TagLiteral, b: TagLiteral): boolean {
    return a.yes === b.yes && a.under === b.under && TagRule.key(a.tag) === TagRule.key(b.tag);
}

/**
 * Whether a task meeting `a` meets `b`, of one sign: having `a/b` it has
 * one under `a`; having `a` itself it has one under `a`. Of two literals one
 * of which a clause needs, the one that meets the other is no more than it.
 */
function implies(a: TagLiteral, b: TagLiteral): boolean {
    if (a.yes !== b.yes) return false;
    const [from, to] = a.yes ? [a, b] : [b, a];
    return to.under ? TagRule.isUnder(from.tag, to.tag) : !from.under && TagRule.key(from.tag) === TagRule.key(to.tag);
}

/** The literals of `clause`, each that another of it is met by left out. */
function dedupe(clause: readonly TagLiteral[]): TagLiteral[] {
    const out: TagLiteral[] = [];
    for (const l of clause) {
        if (out.some(had => implies(l, had))) continue;
        for (let i = out.length - 1; i >= 0; i--) if (implies(out[i], l)) out.splice(i, 1);
        out.push(l);
    }
    return out;
}

/** Whether `clause` holds each literal of `part`. */
function holds(clause: readonly TagLiteral[], part: readonly TagLiteral[]): boolean {
    return part.every(l => clause.some(m => sameLiteral(l, m)));
}

/** Each tag once, its case aside, as it first comes. */
function keysOnce(tags: readonly string[]): string[] {
    const out: string[] = [];
    for (const tag of tags) if (!out.some(had => TagRule.key(had) === TagRule.key(tag))) out.push(tag);
    return out;
}

/** The moment `value` names one of: a date, a date and a time, or a preset of one day as `ctx` counts it; none for a range or a preset of more days. */
function momentOf(value: DateFilterValue, ctx: WindowContext | undefined): Moment | null {
    if (isDateRange(value)) return null;
    if (isPresetValue(value)) {
        if (!ctx) return null;
        const { from, to } = daysOfValue(value, ctx);
        return from !== undefined && from === to ? { date: from } : null;
    }
    if (isDateTimeText(value)) return { date: value.slice(0, 10), time: value.slice(11) };
    return DateUtils.isValidDateString(value) ? { date: value } : null;
}
