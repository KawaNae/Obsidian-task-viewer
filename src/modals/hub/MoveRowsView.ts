import { t } from '../../i18n';
import type { PropertyValue } from '../../types';
import { pressKey } from '../../views/sharedUI/PressCommit';
import type { HubField } from './fields/FieldGroupContext';
import { wholeSpellOf } from './fields/DateFieldGroup';
import type { InheritedSide, OwnSide } from './fields/FieldState';
import { PropertyRows } from './fields/PropertyRows';
import { spellStyle } from './fields/StyleFieldGroup';
import type { MoveChoice, MoveKey, MoveRow, MoveShown } from './MovePlan';

/** A row of a key with a value on its sides: a date, a style or a custom property. */
type ValueRow = Exclude<MoveRow, { type: 'tag' }>;

/** Where the lines go, what their fields are named, and what a choice asks. */
export interface MoveRowsSlots {
    /**
     * The element a line of the field `at` stands before: the line under the
     * field's row where its issues are said (`IssueSlot.message`), so that a
     * line comes between the row and what is said of it. Null while the field
     * has no row (a property's row not built yet).
     */
    under(at: HubField): HTMLElement | null;
    /** The name of the field of `row`, which its two radio buttons are a group of. */
    label(row: ValueRow): string;
    /** The user chose `choice` of `key` (`HubHost.chooseMove`). */
    choose(key: MoveKey, choice: MoveChoice): void;
}

/** One side of a line: its box (a `label` holding the radio button, or a span), its radio button, its word and its value. */
interface Side {
    readonly el: HTMLElement;
    readonly radio: HTMLInputElement | null;
    readonly value: HTMLElement;
    /** The value's text as last put. */
    text: string | null;
    /** Whether the side was last drawn chosen: a press on it chooses nothing. */
    chosen: boolean;
}

/** A line as built: its element, under which field, and what it was built as (a key's row with a choice, without, or a sentence). */
interface Line {
    readonly el: HTMLElement;
    at: HubField;
    shape: 'choice' | 'fact' | 'sentence';
    sides: Record<MoveChoice, Side> | null;
    /** A sentence's text as last put. */
    text: string | null;
    /** The width the line was last fitted to: a change of its height alone is no reason to fit it again. */
    width: number;
}

const SIDES: readonly MoveChoice[] = ['current', 'destination'];
/** The line laid out with each side's word over its value, the two sides still side by side. */
const STACKED = 'task-hub__move-row--stacked';
/** The line laid out with its sides one over the other, no arrow between. */
const COLUMN = 'task-hub__move-row--column';

let views = 0;

/**
 * What a move of the row says of each key the place makes a difference to,
 * drawn under the key's field (`MovePlans.shown`), outside what the field
 * says of itself (`IssueBoard`), before it:
 *
 * - a row with a choice: "◉ Current red → ○ Destination blue", each side a
 *   radio button whose `label` holds its word and its value. Choosing one
 *   asks the host ({@link MoveRowsSlots.choose}); the line shows the choice
 *   the draft holds once it is drawn again
 * - a date's row that says what happens: the same, with no radio buttons
 * - the tags the row inherited and the place does not give, written to the
 *   row (its chips solid), and those the place adds: a sentence each under
 *   the tags' field
 *
 * The chosen side is drawn strong (`is-chosen`), the other and the arrow
 * faint. A side with no value reads "None"; a value reads as its field
 * shows one (a date and a time as written, the due's both, a list's items
 * joined).
 *
 * Each line is the same element from one drawing to the next, its radio
 * buttons keyed (`pressKey`) for a press a commit builds anew, so that the
 * focus and a radio button's state stay where they are; a line whose key is
 * no row any more is taken out. A field that builds its rows anew takes the
 * lines out with them, and they are put back under the rows built
 * ({@link redraw}). The radio buttons are disabled while the fields are.
 *
 * A line that is not wide enough for its two sides on one line has each
 * side's word over its value; not wide enough for that, its sides one over
 * the other, with no arrow; a value still too long ends in "…". Which is
 * read of the line as it is drawn: laid out each way in turn until nothing
 * in it is cut, and again as its width changes.
 */
export class MoveRowsView {
    private readonly lines = new Map<string, Line>();
    /** What was last shown, and whether the radio buttons took a choice then: what {@link redraw} draws again. */
    private last: { shown: MoveShown | null; enabled: boolean } = { shown: null, enabled: false };
    private readonly name = `tv-move-${++views}`;
    private readonly resize: ResizeObserver | null;

    constructor(private readonly slots: MoveRowsSlots) {
        this.resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
            for (const entry of entries) {
                const line = [...this.lines.values()].find(one => one.el === entry.target);
                if (line && line.width !== entry.contentRect.width) this.fit(line);
            }
        });
    }

    /**
     * Draw what `shown` says, under each field it is of; none for null (no
     * move, or a new note). `enabled`: whether the radio buttons take a
     * choice, as the fields take an edit.
     */
    show(shown: MoveShown | null, enabled: boolean): void {
        this.last = { shown, enabled };
        this.redraw();
    }

    /**
     * Draw what was last shown again where the fields' rows are now: after
     * a field built its rows anew, which took the lines under them out. A
     * line in place is not moved, so that a radio button in it keeps the
     * focus. A line whose field has no row now waits out of the document.
     */
    redraw(): void {
        const { shown, enabled } = this.last;
        const drawn: string[] = [];
        const held: string[] = [];
        for (const row of shown?.rows ?? []) {
            if (row.type === 'tag') {
                if (row.held) held.push(row.tag);
                continue;
            }
            const line = this.lineOf(row.key, fieldOf(row.key), row.kind);
            if (!line) continue;
            this.fill(line, row, enabled);
            drawn.push(row.key);
        }
        const sentences: [string, readonly string[], string][] = [
            ['tags:held', held, 'modal.hub.move.tagsKept'],
            ['tags:added', shown?.added ?? [], 'modal.hub.move.tagsAdded'],
        ];
        for (const [id, tags, words] of sentences) {
            if (tags.length === 0) continue;
            const line = this.lineOf(id, 'tags', 'sentence');
            if (!line) continue;
            const text = t(words, { tags: tags.map(tag => `#${tag}`).join(t('modal.hub.fieldJoin')) });
            if (line.text !== text) line.el.setText(text);
            line.text = text;
            drawn.push(id);
        }
        for (const [id, line] of this.lines) {
            if (drawn.includes(id)) continue;
            this.resize?.unobserve(line.el);
            line.el.detach();
            this.lines.delete(id);
        }
        this.place(drawn);
    }

    /** Put the lines `ids` where they go, in their order: before what their field says, after the lines before them under the same field. */
    private place(ids: readonly string[]): void {
        const before = new Map<HTMLElement, HTMLElement>();
        for (const id of [...ids].reverse()) {
            const line = this.lines.get(id)!;
            const under = this.slots.under(line.at);
            const parent = under?.parentElement;
            if (!under || !parent) {
                line.el.detach();
                continue;
            }
            const next = before.get(under) ?? under;
            if (line.el.parentElement !== parent || line.el.nextElementSibling !== next) {
                parent.insertBefore(line.el, next);
                this.fit(line);
            }
            before.set(under, line.el);
        }
    }

    /** The hub closed: no line is followed as it is resized. */
    dispose(): void {
        this.resize?.disconnect();
    }

    /**
     * The line of `id` under the field `at`, built as `shape`: the one drawn
     * last, built anew inside where its shape changed. None where it was
     * never built and the field has no row to build it by.
     */
    private lineOf(id: string, at: HubField, shape: Line['shape']): Line | null {
        const had = this.lines.get(id);
        if (had && had.shape === shape) {
            had.at = at;
            return had;
        }
        const parent = this.slots.under(at)?.parentElement;
        const el = had?.el ?? parent?.createDiv({ cls: 'task-hub__move-row' });
        if (!el) return null;
        el.empty();
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
        el.toggleClass('task-hub__move-row--fact', shape === 'fact');
        el.toggleClass('task-hub__move-note', shape === 'sentence');
        const line: Line = { el, at, shape, sides: null, text: null, width: -1 };
        if (shape !== 'sentence') line.sides = this.buildSides(el, id as MoveKey, shape === 'choice');
        if (!had) this.resize?.observe(el);
        this.lines.set(id, line);
        return line;
    }

    /** The two sides of the line of `key`, the arrow between: radio buttons in labels where it has a choice. */
    private buildSides(el: HTMLElement, key: MoveKey, choice: boolean): Record<MoveChoice, Side> {
        const sides = {} as Record<MoveChoice, Side>;
        for (const side of SIDES) {
            if (side === 'destination') el.createSpan({ cls: 'task-hub__move-arrow', text: '→', attr: { 'aria-hidden': 'true' } });
            const box = el.createEl(choice ? 'label' : 'span', { cls: `task-hub__move-side task-hub__move-side--${side}` });
            const radio = choice ? box.createEl('input', { type: 'radio', cls: 'task-hub__move-radio', attr: { name: `${this.name}-${key}` } }) : null;
            box.createSpan({ cls: 'task-hub__move-word', text: t(`modal.hub.move.${side}`) });
            const one: Side = { el: box, radio, value: box.createSpan({ cls: 'task-hub__move-value' }), text: null, chosen: false };
            if (radio) {
                pressKey(radio, `move:${key}:${side}`);
                // Its click, not its change: see `holdPresses`.
                radio.addEventListener('click', () => { if (!one.chosen) this.slots.choose(key, side); });
            }
            sides[side] = one;
        }
        return sides;
    }

    /** Put `row` on its line: each side's value, which is chosen, and whether its radio buttons take a choice. */
    private fill(line: Line, row: ValueRow, enabled: boolean): void {
        const sides = line.sides!;
        if (row.kind === 'choice') {
            line.el.setAttribute('role', 'radiogroup');
            line.el.setAttribute('aria-label', t('modal.hub.move.choiceOf', { field: this.slots.label(row) }));
        }
        let changed = false;
        for (const side of SIDES) {
            const one = sides[side];
            const { el, radio, value } = one;
            const text = spell(row, side === 'current' ? row.current : row.destination);
            if (one.text !== text) {
                value.setText(text);
                one.text = text;
                changed = true;
            }
            one.chosen = row.choice === side;
            el.toggleClass('is-chosen', one.chosen);
            if (radio) {
                radio.checked = row.choice === side;
                radio.disabled = !enabled;
            }
        }
        if (changed) this.fit(line);
    }

    /**
     * Lay the line out the first way in which nothing in it is cut: its two
     * sides on one line, then each side's word over its value, then the
     * sides one over the other. A line out of sight (its tab not chosen) has
     * no width, and is fitted as it comes into sight.
     */
    private fit(line: Line): void {
        if (line.shape === 'sentence') return;
        const { el } = line;
        line.width = el.clientWidth;
        el.removeClass(STACKED, COLUMN);
        if (fits(line)) return;
        el.addClass(STACKED);
        if (fits(line)) return;
        el.removeClass(STACKED);
        el.addClass(COLUMN);
    }
}

/** Whether the line holds all it has in its width: nothing past its end, no value cut. */
function fits(line: Line): boolean {
    const { el, sides } = line;
    if (el.scrollWidth > el.clientWidth) return false;
    return SIDES.every(side => {
        const value = sides![side].value;
        return !(value.scrollWidth > value.clientWidth);
    });
}

/** The field a key's line stands under: the due's date for the due, the tags' for a tag. */
function fieldOf(key: MoveKey): HubField {
    if (key === 'due') return 'dueDate';
    if (key.startsWith('tag:')) return 'tags';
    return key as HubField;
}

/** A side's value as the key's field shows it; "None" for none, and for no value. */
function spell(row: ValueRow, side: OwnSide<string | PropertyValue> | InheritedSide<string | PropertyValue>): string {
    if (side.kind !== 'value') return t('modal.hub.move.none');
    switch (row.type) {
        case 'date': return wholeSpellOf(row.key === 'due' ? 'dueDate' : row.key)(side.value as string);
        case 'style': return spellStyle(side.value as string);
        case 'property': return PropertyRows.spell(side.value as PropertyValue);
    }
}
