import { describe, it, expect } from 'vitest';
import { FileParsePipeline } from '../../../src/services/parsing/FileParsePipeline';
import { namesOutsideIndex } from '../../../src/services/core/RowNames';
import { inheritanceAt } from '../../../src/services/data/Inheritance';
import { RowDraft } from '../../../src/services/data/RowDraft';
import type { PlaceAnswer, PlaceFound } from '../../../src/services/data/NotePlaces';
import { TaskUpdateBuilder } from '../../../src/modals/form/TaskUpdateBuilder';
import { withPlace } from '../../../src/services/data/TaskDraft';
import { FieldKinds, FieldStates, type DateFieldKey } from '../../../src/modals/hub/fields/FieldState';
import { PropertyRows } from '../../../src/modals/hub/fields/PropertyRows';
import { MovePlans, type MoveChoice, type MoveKey, type MovePlace, type MovePlan, type MoveRow, type MoveStep, type MoveUpdates } from '../../../src/modals/hub/MovePlan';
import { DEFAULT_SETTINGS, type Task } from '../../../src/types';

/**
 * The plan of a move: which keys are rows, what the draft is filled with,
 * and each key's choice and remembered value, as the place changes and the
 * draft is typed in. The row is read of a note as the index reads it, the
 * places are what a line put there inherits (`inheritanceAt`), and each
 * change the plan answers is taken into a real draft of the row
 * (`RowDraft`), read again as the plan's next input.
 */

const S = DEFAULT_SETTINGS;
const FILE = 'here.md';

/** Where the row stands: a note's dates, and a section's style, property and tags. */
const HERE = [
    '---',
    'tv-start: 2026-11-01T10:00',
    'tv-due: 2026-11-05',
    '---',
    '## Here',
    '- tv-color:: red',
    '- tv-linestyle:: dotted',
    '- tv-mask:: m1',
    '- team:: a',
    '- tags:: #lost #shared',
    '',
    '- [ ] Row',
    '',
    '## Bare',
    '',
    '- [ ] Plain',
    '',
];

/** Where it goes: another note's end, its section's values, and tags one of which the row had. */
const THERE = [
    '---',
    'tv-end: 2026-11-20T18:00',
    'tags: [shared, added]',
    '---',
    '## There',
    '- tv-color:: blue',
    '- tv-linestyle:: dashed',
    '- tv-mask:: m2',
    '- team:: b',
    '- area:: x',
    '',
];

function section(heading: string) {
    return { heading, level: 2, side: S.sectionSide };
}

/** What a line put under `heading` of `lines` (the end for none) inherits there. */
function placeIn(lines: readonly string[], heading?: string): MovePlace {
    return { inheritance: inheritanceAt(lines, heading ? section(heading) : 'end', S, 'there.md') };
}

/**
 * A move of the row `content` of `lines`: the plan, a draft of the row each
 * change the plan answers is taken into, and the draft read again by the
 * plan after each, which it answers nothing new of (it read the change as
 * it put it). The plan reads the rows of the subtree as the draft holds
 * them (`RowDraft.byLine`).
 */
function rig(lines: readonly string[], content: string, keys: ReadonlySet<MoveKey> | null = null) {
    const saved = FileParsePipeline.parse(FILE, [...lines], S, namesOutsideIndex(FILE)).tasks.find(task => task.content === content)!;
    const draft = RowDraft.of({ task: saved, lines }, S, '\t');
    const rows = () => draft.byLine();
    let plan: MovePlan = MovePlans.start(rows(), keys);
    const take = (step: MoveStep): MoveUpdates | null => {
        if (step.updates) expect(draft.applyRows(step.updates)).toBeNull();
        plan = step.plan;
        const read = MovePlans.drafted(plan, rows());
        expect(read.choices).toBe(plan.choices);
        expect(read.kept).toBe(plan.kept);
        plan = read;
        return step.updates;
    };
    /** The task of the subtree named `name`, as the draft reads it. */
    const named = (name: string): Task => [...rows().values()].find(task => task.content === name)!;
    return {
        draft,
        saved,
        task: () => draft.task(),
        named,
        moved: (place: MovePlace) => take(MovePlans.moved(plan, rows(), place)),
        choose: (key: MoveKey, choice: MoveChoice) => take(MovePlans.choose(plan, rows(), key, choice)),
        chooseAll: (choice: MoveChoice) => take(MovePlans.chooseAll(plan, rows(), choice)),
        /** A field's change, as the fields hand it on. */
        typed: (updates: Partial<Task> | null) => {
            expect(updates).not.toBeNull();
            expect(draft.apply(updates!)).toBeNull();
            plan = MovePlans.drafted(plan, rows());
        },
        /** A change of the task `name` of the subtree, as the source writes it there. */
        written: (name: string, updates: (task: Task) => Partial<Task> | null) => {
            const at = [...rows()].find(([, task]) => task.content === name)![0];
            const change = updates(named(name));
            expect(change).not.toBeNull();
            expect(draft.applyRows(new Map([[at, change!]]))).toBeNull();
            plan = MovePlans.drafted(plan, rows());
        },
        /** The lines under the row as the source leaves them, `change` given them as the source opens on them. */
        sourced: (change: (lines: { text: string; was: number }[]) => { text: string; was: number }[]) => {
            const mark = draft.mark();
            const [text, ...children] = draft.subtree();
            expect(draft.take({ text: text.trim(), children: change(children.map((line, i) => ({ text: line, was: i + 1 }))) }, mark)).toBeNull();
            plan = MovePlans.drafted(plan, rows());
        },
        shown: () => MovePlans.shown(plan, rows()),
        row: (key: MoveKey): MoveRow | undefined => MovePlans.shown(plan, rows()).rows.find(row => row.key === key),
        /** The row's child lines as the draft has them, dedented. */
        children: () => draft.subtree().slice(1).map(line => line.trim()),
    };
}

/** The rows as key, kind and choice; a tag's as whether the draft holds it. */
function brief(rows: readonly MoveRow[]) {
    return rows.map(row => row.type === 'tag' ? [row.key, row.kind, row.held] : [row.key, row.kind, row.choice]);
}

const DATE_KEYS = ['startDate', 'startTime', 'endDate', 'endTime', 'due'] as const;

describe('which keys are rows, and what the draft is filled with', () => {
    it('a key the row had a value of in effect, the place giving another, is a row filled with that value', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        expect(brief(m.shown().rows)).toEqual([
            ['startDate', 'choice', 'current'],
            ['startTime', 'choice', 'current'],
            ['endDate', 'fact', 'destination'],
            ['endTime', 'fact', 'destination'],
            ['due', 'choice', 'current'],
            ['color', 'choice', 'current'],
            ['linestyle', 'choice', 'current'],
            ['mask', 'choice', 'current'],
            ['prop:team', 'choice', 'current'],
            ['prop:area', 'choice', 'current'],
            ['tag:lost', 'fact', true],
        ]);
        const task = m.task();
        expect([task.startDate, task.startTime, task.endDate, task.endTime, task.due]).toEqual(['2026-11-01', '10:00', undefined, undefined, '2026-11-05']);
        expect([task.color, task.linestyle, task.mask]).toEqual(['red', 'dotted', 'm1']);
        expect(task.properties.team.value).toMatchObject({ type: 'text', text: 'a' });
        expect(task.tags).toEqual(['lost']);
        expect(m.task().content).toBe('Row');
    });

    it('a row of a key the row had a value of says it, and what the place gives', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('color')).toMatchObject({ current: { kind: 'value', value: 'red' }, destination: { kind: 'value', value: 'blue', source: 'section' } });
        expect(m.row('prop:team')).toMatchObject({ name: 'team', current: { kind: 'value', value: { text: 'a' } }, destination: { kind: 'value', value: { text: 'b' } } });
        expect(m.row('startDate')).toMatchObject({ current: { kind: 'value', value: '2026-11-01' }, destination: { kind: 'none' } });
    });

    it('a key the row had none of, the place giving a value, is a row filled with no value, written as the field\'s menu writes it, where the key may say no value', () => {
        const m = rig(HERE, 'Plain');
        m.moved(placeIn(THERE, 'There'));
        const rows = m.shown().rows;
        for (const key of ['color', 'linestyle', 'mask', 'prop:team', 'prop:area'] as const) {
            expect(rows.find(row => row.key === key)).toMatchObject({ kind: 'choice', choice: 'current', current: { kind: 'noValue' } });
        }
        const task = m.task();
        expect([task.color, task.linestyle, task.mask]).toEqual([null, null, null]);
        expect(task.properties.team.value.type).toBe('null');
        expect(m.children()).toEqual(['- tv-color::', '- tv-linestyle::', '- tv-mask::', '- team::', '- area::']);
        // The same as the menu's "no value" item writes on each.
        const menu = rig(HERE, 'Plain');
        for (const field of ['color', 'linestyle', 'mask'] as const) menu.typed(TaskUpdateBuilder.styleHidden(menu.task(), field));
        menu.typed(TaskUpdateBuilder.customProperties(menu.task(), {
            team: { key: 'team', value: { type: 'null', spelling: '' } },
            area: { key: 'area', value: { type: 'null', spelling: '' } },
        }));
        expect(m.children()).toEqual(menu.children());
    });

    it('a date, a time or a due the place gives and the row had none of is a row that says so, filled with nothing', () => {
        const m = rig(HERE, 'Plain');
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('endDate')).toMatchObject({ kind: 'fact', choice: 'destination', current: { kind: 'none' }, destination: { kind: 'value', value: '2026-11-20' } });
        expect(m.row('endTime')).toMatchObject({ kind: 'fact', current: { kind: 'none' }, destination: { kind: 'value', value: '18:00' } });
        const plain = rig(['- [ ] Lone', ''], 'Lone');
        plain.moved(placeIn(HERE, 'Here'));
        expect(brief(plain.shown().rows).filter(([key]) => (DATE_KEYS as readonly string[]).includes(key as string))).toEqual([
            ['startDate', 'fact', 'destination'],
            ['startTime', 'fact', 'destination'],
            ['due', 'fact', 'destination'],
        ]);
        expect([plain.task().startDate, plain.task().startTime, plain.task().due].filter(Boolean)).toEqual([]);
    });

    it('a key the row has a value of its own of is no row, whatever the place gives', () => {
        const lines = [...HERE.slice(0, 11), '- [ ] Own #lost @2026-11-09T09:00>>2026-11-30', '\t- tv-color:: green', '\t- tv-mask::', '\t- team:: own', '\t- area:: mine', ''];
        const m = rig(lines, 'Own #lost');
        expect([m.saved.startDate, m.saved.startTime, m.saved.due, m.saved.color, m.saved.mask]).toEqual(['2026-11-09', '09:00', '2026-11-30', 'green', null]);
        m.moved(placeIn(THERE, 'There'));
        expect(brief(m.shown().rows)).toEqual([
            ['endDate', 'fact', 'destination'],
            ['endTime', 'fact', 'destination'],
            ['linestyle', 'choice', 'current'],
        ]);
        expect(m.children()).toEqual(['- tv-color:: green', '- tv-mask::', '- team:: own', '- area:: mine', '- tv-linestyle:: dotted']);
    });

    it('a key whose value in effect is what the place gives is no row: no value and nothing count as one', () => {
        const lines = ['---', 'tv-mask: m0', '---', '## H', '- tv-mask::', '- tv-color:: red', '- area::', '- tags:: #t', '', '- [ ] Row', ''];
        const same = ['## S', '- tv-color:: red', '- tags:: #t', '', '## T', '- tv-color:: red', '- tags:: #t', '- area::', '- tv-linestyle::', ''];
        for (const heading of ['S', 'T']) {
            const m = rig(lines, 'Row');
            expect(m.moved(placeIn(same, heading))).toBeNull();
            // Neither side changes anything: either is the side of every key.
            expect(m.shown()).toEqual({ rows: [], added: [], allChosen: { current: true, destination: true }, propertyOrder: ['area'] });
        }
    });

    it('a tag the place adds is no row: it is said as added, unless the draft has it of its own', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        expect(m.shown().added).toEqual(['added']);
        expect(m.row('tag:shared')).toBeUndefined();
        m.typed(TaskUpdateBuilder.tags(m.task(), [...m.task().tags, 'added']));
        expect(m.shown().added).toEqual([]);
        expect(m.row('tag:added')).toBeUndefined();
    });

    it('a place the index does not read gives nothing: every key the row inherits is a row, and is written', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(['---', 'tv-ignore: true', 'tv-color: blue', '---', '## Tasks', ''], 'Tasks'));
        expect(brief(m.shown().rows)).toEqual([
            ['startDate', 'choice', 'current'],
            ['startTime', 'choice', 'current'],
            ['due', 'choice', 'current'],
            ['color', 'choice', 'current'],
            ['linestyle', 'choice', 'current'],
            ['mask', 'choice', 'current'],
            ['prop:team', 'choice', 'current'],
            ['tag:lost', 'fact', true],
            ['tag:shared', 'fact', true],
        ]);
        expect(m.children()).toEqual(['- tv-color:: red', '- tv-linestyle:: dotted', '- tv-mask:: m1', '- tags:: #lost #shared', '- team:: a']);
        expect(m.task().startDate).toBe('2026-11-01');
    });

    it('where the row stands, no key is a row', () => {
        const m = rig(HERE, 'Row');
        expect(m.shown().rows).toEqual([]);
        expect(m.moved(placeIn(HERE, 'Here'))).toBeNull();
        expect(m.shown().rows).toEqual([]);
    });
});

describe('the place changes', () => {
    it('a key that stops being a row loses the value it is filled with, and keeps one typed otherwise', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', 'green'));
        m.moved(placeIn(HERE, 'Here'));
        expect(m.shown().rows).toEqual([]);
        expect(m.children()).toEqual(['- tv-color:: green']);
        expect(m.task().startDate || undefined).toBeUndefined();
        expect(m.task().tags).toEqual([]);
    });

    it('a key the place gives the same of stops being a row, the others staying', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        const halfway = ['---', 'tv-start: 2026-11-01T10:00', 'tv-due: 2026-11-05', '---', '## H', '- tv-color:: red', ''];
        m.moved(placeIn(halfway, 'H'));
        expect(brief(m.shown().rows)).toEqual([
            ['linestyle', 'choice', 'current'],
            ['mask', 'choice', 'current'],
            ['prop:team', 'choice', 'current'],
            ['tag:lost', 'fact', true],
            ['tag:shared', 'fact', true],
        ]);
        expect(m.children()).toEqual(['- tv-linestyle:: dotted', '- tv-mask:: m1', '- tags:: #lost #shared', '- team:: a']);
    });

    it('a key that is a row again comes back as it was chosen', () => {
        const m = rig(HERE, 'Row');
        const there = placeIn(THERE, 'There');
        m.moved(there);
        m.choose('color', 'destination');
        m.moved(placeIn(HERE, 'Here'));
        m.moved(there);
        expect(m.row('color')).toMatchObject({ choice: 'destination', current: { kind: 'value', value: 'red' } });
        expect(m.task().color).toBeUndefined();
        expect(m.row('linestyle')).toMatchObject({ choice: 'current' });
        expect(m.task().linestyle).toBe('dotted');
    });

    it('a value typed while the key is a row comes back with it', () => {
        const m = rig(HERE, 'Row');
        const there = placeIn(THERE, 'There');
        m.moved(there);
        m.typed(TaskUpdateBuilder.customProperties(m.task(), { ...m.task().properties, team: { key: 'team', value: { type: 'text', text: 'c', spelling: 'c' } } }));
        m.choose('prop:team', 'destination');
        m.moved(placeIn(HERE, 'Here'));
        m.moved(there);
        expect(m.row('prop:team')).toMatchObject({ choice: 'destination', current: { kind: 'value', value: { text: 'c' } } });
        m.choose('prop:team', 'current');
        expect(m.task().properties.team.value).toMatchObject({ text: 'c' });
    });

    it('a key that becomes a row with a value of the draft\'s own keeps it, as current', () => {
        const m = rig(HERE, 'Plain');
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', 'green'));
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('color')).toMatchObject({ choice: 'current', current: { kind: 'value', value: 'green' } });
        expect(m.task().color).toBe('green');
    });

    it('a place that gives what the row had from above takes out what the rows were filled with', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.moved(placeIn(HERE, 'Here'));
        expect(m.draft.subtree()).toEqual(m.saved.subtreeLines);
    });
});

describe('the choice and the value remembered', () => {
    it('"destination" takes the value out, and "current" writes it back', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.choose('mask', 'destination');
        expect(m.task().mask).toBeUndefined();
        expect(m.row('mask')).toMatchObject({ choice: 'destination', current: { kind: 'value', value: 'm1' } });
        m.choose('mask', 'current');
        expect(m.task().mask).toBe('m1');
    });

    it('a no value it is filled with comes back as no value', () => {
        const m = rig(HERE, 'Plain');
        m.moved(placeIn(THERE, 'There'));
        m.choose('prop:area', 'destination');
        expect(m.task().properties.area).toBeUndefined();
        m.choose('prop:area', 'current');
        expect(m.children()).toContain('- area::');
    });

    it('a value typed is remembered; emptying the field empties what is remembered, and "current" writes no value then', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', 'pink'));
        expect(m.row('color')).toMatchObject({ choice: 'current', current: { kind: 'value', value: 'pink' } });
        m.choose('color', 'destination');
        m.choose('color', 'current');
        expect(m.task().color).toBe('pink');
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', ''));
        expect(m.row('color')).toMatchObject({ choice: 'destination', current: { kind: 'noValue' } });
        m.choose('color', 'current');
        expect(m.task().color).toBeNull();
        expect(m.children()).toContain('- tv-color::');
    });

    it('a custom property emptied as the field writes it with nothing above it is current, of no value', () => {
        const lines = ['## H', '- team:: a', '', '- [ ] Row', ''];
        const m = rig(lines, 'Row');
        m.moved(placeIn(['## T', ''], 'T'));
        expect(m.row('prop:team')).toMatchObject({ choice: 'current', current: { kind: 'value' } });
        m.typed(TaskUpdateBuilder.customProperties(m.task(), { team: { key: 'team', value: { type: 'null', spelling: '' } } }));
        expect(m.row('prop:team')).toMatchObject({ kind: 'choice', choice: 'current', current: { kind: 'noValue' } });
    });

    it('a date\'s fact row typed in is a row with a choice; left to the place it stays one, the value typed written back by "current"; emptied it is a fact again', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed({ endDate: '2026-11-25' });
        expect(m.row('endDate')).toMatchObject({ kind: 'choice', choice: 'current', current: { kind: 'value', value: '2026-11-25' } });
        m.choose('endDate', 'destination');
        expect(m.task().endDate).toBeUndefined();
        expect(m.row('endDate')).toMatchObject({ kind: 'choice', choice: 'destination', current: { kind: 'value', value: '2026-11-25' } });
        m.choose('endDate', 'current');
        expect(m.task().endDate).toBe('2026-11-25');
        m.typed({ endDate: undefined });
        expect(m.row('endDate')).toMatchObject({ kind: 'fact', choice: 'destination', current: { kind: 'none' } });
        expect(m.choose('endDate', 'current')).toBeNull();
        expect(m.task().endDate).toBeUndefined();
    });

    it('every row chosen at once', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed({ endDate: '2026-11-25' });
        m.chooseAll('destination');
        expect(m.draft.subtree()).toEqual(m.saved.subtreeLines);
        expect(m.shown().rows.every(row => row.type === 'tag' ? !row.held : row.choice === 'destination')).toBe(true);
        m.chooseAll('current');
        const task = m.task();
        expect([task.startDate, task.endDate, task.color, task.tags]).toEqual(['2026-11-01', '2026-11-25', 'red', ['lost']]);
        expect(m.row('endTime')).toMatchObject({ kind: 'fact' });
    });
});

describe('tags', () => {
    it('a tag the place does not give is written as it goes there, and taken out by its ×, it stays out as the place changes', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        expect(m.task().tags).toEqual(['lost']);
        m.typed(TaskUpdateBuilder.tags(m.task(), m.task().tags.filter(tag => tag !== 'lost')));
        expect(m.row('tag:lost')).toMatchObject({ held: false });
        m.moved(placeIn(['## Other', '- tags:: #shared', ''], 'Other'));
        expect(m.task().tags).toEqual([]);
        expect(m.row('tag:lost')).toMatchObject({ held: false });
        m.chooseAll('current');
        expect(m.task().tags).toEqual(['lost']);
        m.chooseAll('destination');
        expect(m.task().tags).toEqual([]);
    });

    it('a tag the name holds stays with it', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed({ content: 'Row #lost' });
        m.chooseAll('destination');
        expect(m.task().tags).toEqual(['lost']);
    });
});

describe('"destination" chosen and a field emptied, of each kind of key', () => {
    /**
     * Where the row stands and where it goes, a row of each kind: a date the
     * row had and the place gives another of (the start's date), or none of
     * (the start's time, the due); a date the row had none of and the place
     * gives (the end's date); a style the place gives another of (the
     * color), none of (the line style), or one the row had none of (the
     * mask); and so of a custom property (team, crew, area).
     */
    const FROM = ['---', 'tv-start: 2026-11-01T10:00', 'tv-due: 2026-11-05', '---', '## From', '- tv-color:: red', '- tv-linestyle:: dotted', '- team:: a', '- crew:: c', '', '- [ ] Row', ''];
    const TO = ['---', 'tv-start: 2026-12-01', 'tv-end: 2026-12-20', '---', '## To', '- tv-color:: blue', '- tv-mask:: m2', '- team:: b', '- area:: x', ''];
    const KEYS = ['startDate', 'startTime', 'endDate', 'due', 'color', 'linestyle', 'mask', 'prop:team', 'prop:crew', 'prop:area'] as const;
    type Key = typeof KEYS[number];
    const TYPED: Record<Key, string> = {
        startDate: '2026-11-15', startTime: '11:00', endDate: '2026-11-25', due: '2026-11-06',
        color: 'green', linestyle: 'dashed', mask: 'm9', 'prop:team': 'v1', 'prop:crew': 'v1', 'prop:area': 'v1',
    };
    /** The keys whose field holds nothing of its own once the place is answered: emptied, nothing is written. */
    const UNOWNED: readonly Key[] = ['endDate', 'mask', 'prop:area'];
    const to = placeIn(TO, 'To');

    function opened() {
        const m = rig(FROM, 'Row');
        m.moved(to);
        return m;
    }

    function side(side: { kind: string; value?: unknown }): string {
        if (side.kind !== 'value') return side.kind;
        return typeof side.value === 'string' ? side.value : (side.value as { text: string }).text;
    }

    /** What the draft holds of `key` itself, as its field reads it. */
    function own(task: Task, key: Key): string {
        if (key.startsWith('prop:')) {
            const folded = key.slice('prop:'.length);
            return side(PropertyRows.of({ task, findings: [], locked: () => false }).find(row => row.folded === folded)?.state.own ?? { kind: 'none' });
        }
        if (key === 'color' || key === 'linestyle' || key === 'mask') return side(FieldStates.ofStyle(task, key).own);
        return side(FieldStates.ofDate(task, key === 'due' ? 'dueDate' : key as DateFieldKey).own);
    }

    /** Each key as [the draft's own, the row's kind, its current side, its destination's, its choice]; [the draft's own, null] for a key that is no row. */
    function table(m: ReturnType<typeof rig>) {
        return Object.fromEntries(KEYS.map(key => {
            const row = m.row(key) as Exclude<MoveRow, { type: 'tag' }> | undefined;
            if (!row) return [key, [own(m.task(), key), null]];
            return [key, [own(m.task(), key), row.kind, side(row.current), side(row.destination), row.choice]];
        }));
    }

    /** What the field of `key` writes as `text` is typed and committed. */
    function typing(task: Task, key: Key, text: string): Partial<Task> | null {
        if (key.startsWith('prop:')) {
            const folded = key.slice('prop:'.length);
            return TaskUpdateBuilder.customProperties(task, { ...task.properties, [folded]: { key: folded, value: { type: 'text', text, spelling: text } } });
        }
        if (key === 'color' || key === 'linestyle' || key === 'mask') return TaskUpdateBuilder.styleField(task, key, text);
        return { [key]: text };
    }

    /** What emptying the field of `key` writes, the field showing the draft where the row goes (`FieldStates.emptied`). */
    function emptying(task: Task, key: Key): Partial<Task> | null {
        if (key.startsWith('prop:')) {
            const folded = key.slice('prop:'.length);
            const there = withPlace(task, { file: task.file, ...to.inheritance });
            const row = PropertyRows.of({ task: there, findings: [], locked: () => false }).find(one => one.folded === folded)!;
            const props = { ...task.properties };
            delete props[folded];
            switch (FieldStates.emptied(row.state, FieldKinds.property)) {
                case 'nothing': return null;
                case 'dropOwn': return TaskUpdateBuilder.customProperties(task, props);
                case 'noValue': return TaskUpdateBuilder.customProperties(task, { ...props, [folded]: { key: folded, value: { type: 'null', spelling: '' } } });
            }
        }
        if (key === 'color' || key === 'linestyle' || key === 'mask') return TaskUpdateBuilder.styleField(task, key, '');
        return { [key]: undefined };
    }

    function typeAll(m: ReturnType<typeof rig>, keys: readonly Key[]) {
        for (const key of keys) m.typed(typing(m.task(), key, TYPED[key]));
    }

    /** Each field emptied, those holding nothing of their own typed in first. */
    function emptyAll(m: ReturnType<typeof rig>) {
        typeAll(m, UNOWNED);
        for (const key of KEYS) m.typed(emptying(m.task(), key));
    }

    const OPENED = {
        startDate: ['2026-11-01', 'choice', '2026-11-01', '2026-12-01', 'current'],
        startTime: ['10:00', 'choice', '10:00', 'none', 'current'],
        endDate: ['none', 'fact', 'none', '2026-12-20', 'destination'],
        due: ['2026-11-05', 'choice', '2026-11-05', 'none', 'current'],
        color: ['red', 'choice', 'red', 'blue', 'current'],
        linestyle: ['dotted', 'choice', 'dotted', 'none', 'current'],
        mask: ['noValue', 'choice', 'noValue', 'm2', 'current'],
        'prop:team': ['a', 'choice', 'a', 'b', 'current'],
        'prop:crew': ['c', 'choice', 'c', 'none', 'current'],
        'prop:area': ['noValue', 'choice', 'noValue', 'x', 'current'],
    };
    const EMPTIED = {
        startDate: ['none', 'fact', 'none', '2026-12-01', 'destination'],
        // The place gives none: emptied, either side leaves the key with no value, and it is no row.
        startTime: ['none', null],
        endDate: ['none', 'fact', 'none', '2026-12-20', 'destination'],
        due: ['none', null],
        color: ['none', 'choice', 'noValue', 'blue', 'destination'],
        linestyle: ['none', null],
        mask: ['none', 'choice', 'noValue', 'm2', 'destination'],
        'prop:team': ['none', 'choice', 'noValue', 'b', 'destination'],
        // The place gives no crew: emptied, the field keeps the key with no value.
        'prop:crew': ['noValue', 'choice', 'noValue', 'none', 'current'],
        'prop:area': ['none', 'choice', 'noValue', 'x', 'destination'],
    };
    /** After emptying, "current" written: no value of each key that may say it and that the place gives a value of; nothing of a date. */
    const EMPTIED_CURRENT = {
        ...EMPTIED,
        color: ['noValue', 'choice', 'noValue', 'blue', 'current'],
        mask: ['noValue', 'choice', 'noValue', 'm2', 'current'],
        'prop:team': ['noValue', 'choice', 'noValue', 'b', 'current'],
        'prop:area': ['noValue', 'choice', 'noValue', 'x', 'current'],
    };

    it('as the place is answered', () => {
        const m = opened();
        expect(m.shown().rows.map(row => row.key)).toEqual(KEYS);
        expect(table(m)).toEqual(OPENED);
    });

    it('a value typed is "current", of that value', () => {
        const m = opened();
        typeAll(m, KEYS);
        expect(table(m)).toEqual(Object.fromEntries(KEYS.map(key => [key, [TYPED[key], 'choice', TYPED[key], OPENED[key][3], 'current']])));
    });

    it('"destination" takes the value out and keeps it on the current side, a date\'s among them', () => {
        const m = opened();
        typeAll(m, ['endDate']);
        for (const key of KEYS) m.choose(key, 'destination');
        expect(table(m)).toEqual(Object.fromEntries(KEYS.map(key => {
            const current = key === 'endDate' ? TYPED.endDate : OPENED[key][2];
            return [key, ['none', 'choice', current, OPENED[key][3], 'destination']];
        })));
    });

    it('"current" chosen again writes back what "destination" left unused', () => {
        const m = opened();
        typeAll(m, ['endDate']);
        for (const key of KEYS) m.choose(key, 'destination');
        for (const key of KEYS) m.choose(key, 'current');
        expect(table(m)).toEqual({ ...OPENED, endDate: [TYPED.endDate, 'choice', TYPED.endDate, '2026-12-20', 'current'] });
    });

    it('emptying a field empties the value now: a date is a fact, any other key no value', () => {
        const m = opened();
        emptyAll(m);
        expect(table(m)).toEqual(EMPTIED);
        expect(m.task().properties.crew.value.type).toBe('null');
    });

    it('"current" after emptying writes no value, and nothing of a date, nor of a style the place gives nothing of', () => {
        const m = opened();
        emptyAll(m);
        for (const key of KEYS) m.choose(key, 'current');
        expect(table(m)).toEqual(EMPTIED_CURRENT);
        expect([...m.children()].sort()).toEqual(['- area::', '- crew::', '- team::', '- tv-color::', '- tv-mask::']);
    });

    it('"current" for every row after emptying writes the same', () => {
        const m = opened();
        emptyAll(m);
        m.chooseAll('current');
        expect(table(m)).toEqual(EMPTIED_CURRENT);
        expect([...m.children()].sort()).toEqual(['- area::', '- crew::', '- team::', '- tv-color::', '- tv-mask::']);
    });

    it('a key that is no row once emptied is a row again with a value typed in its field', () => {
        const m = opened();
        emptyAll(m);
        typeAll(m, ['startTime', 'due', 'linestyle']);
        expect(table(m)).toMatchObject({
            startTime: ['11:00', 'choice', '11:00', 'none', 'current'],
            due: ['2026-11-06', 'choice', '2026-11-06', 'none', 'current'],
            linestyle: ['dashed', 'choice', 'dashed', 'none', 'current'],
        });
    });
});

describe('the rows below the row', () => {
    /** The row under `## Here`, with a child, a grandchild, and a child with a color of its own; and a row with a color of its own whose child inherits. */
    const TREE = [
        ...HERE.slice(0, 11),
        '- [ ] Row',
        '\t- [ ] Kid',
        '\t\t- [ ] Grand',
        '\t- [ ] Own',
        '\t\t- tv-color:: green',
        '',
    ];
    const OWNED = [...HERE.slice(0, 11), '- [ ] Row', '\t- tv-color:: green', '\t- [ ] Kid', ''];

    it('are each filled with the values they had in effect and the place does not give, a key of their own left alone', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        for (const name of ['Kid', 'Grand']) {
            const task = m.named(name);
            expect([task.startDate, task.startTime, task.due, task.color, task.linestyle, task.mask]).toEqual(['2026-11-01', '10:00', '2026-11-05', 'red', 'dotted', 'm1']);
            expect(task.properties.team.value).toMatchObject({ text: 'a' });
            expect(task.tags).toEqual(['lost']);
        }
        expect(m.named('Own').color).toBe('green');
        expect(m.draft.subtree().filter(line => line.includes('tv-color'))).toEqual(['\t- tv-color:: red', '\t\t- tv-color:: red', '\t\t\t- tv-color:: red', '\t\t- tv-color:: green']);
        // The rows shown are the row's alone.
        expect(m.row('color')).toMatchObject({ choice: 'current' });
    });

    it('are written a key the row has a value of its own of, and no row of, as "current" all along', () => {
        const m = rig(OWNED, 'Row');
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('color')).toBeUndefined();
        expect(m.named('Kid').color).toBe('red');
        m.chooseAll('destination');
        expect(m.named('Kid').color).toBe('red');
        expect(m.task().color).toBe('green');
        expect(m.choose('color', 'destination')).toBeNull();
        expect(m.named('Kid').color).toBe('red');
    });

    it('follow the row\'s choice of a key: "destination" takes what they were filled with out, "current" writes it back', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.choose('color', 'destination');
        expect([m.task().color, m.named('Kid').color, m.named('Grand').color, m.named('Own').color]).toEqual([undefined, undefined, undefined, 'green']);
        expect(m.named('Kid').linestyle).toBe('dotted');
        m.choose('color', 'current');
        expect([m.task().color, m.named('Kid').color, m.named('Grand').color]).toEqual(['red', 'red', 'red']);
        m.chooseAll('destination');
        expect(m.draft.subtree()).toEqual(m.saved.subtreeLines);
        m.chooseAll('current');
        expect([m.named('Grand').color, m.named('Grand').tags]).toEqual(['red', ['lost']]);
    });

    it('as the row goes back where it stood, lose what they were filled with, and keep a value written to them', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.written('Kid', task => TaskUpdateBuilder.styleField(task, 'color', 'pink'));
        m.moved(placeIn(TREE, 'Here'));
        expect(m.named('Kid').color).toBe('pink');
        expect(m.named('Grand').color).toBeUndefined();
        expect(m.draft.subtree().filter(line => line.includes('tv-'))).toEqual(['\t\t- tv-color:: pink', '\t\t- tv-color:: green']);
    });

    it('come back with a value written to them as the row\'s choice does', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.written('Kid', task => TaskUpdateBuilder.styleField(task, 'color', 'pink'));
        m.choose('color', 'destination');
        expect(m.named('Kid').color).toBeUndefined();
        m.choose('color', 'current');
        expect(m.named('Kid').color).toBe('pink');
    });

    it('keep following the row\'s "destination" as the key stops being a row and is one again: not filled', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.choose('color', 'destination');
        m.moved(placeIn(TREE, 'Here'));
        m.moved(placeIn(THERE, 'There'));
        expect([m.task().color, m.named('Kid').color, m.named('Grand').color, m.named('Own').color]).toEqual([undefined, undefined, undefined, 'green']);
    });

    it('are filled again as the key is a row again after a value is typed in the row\'s field away, its "destination" left for "current"', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.choose('color', 'destination');
        m.moved(placeIn(TREE, 'Here'));
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', 'pink'));
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('color')).toMatchObject({ choice: 'current', current: { kind: 'value', value: 'pink' } });
        expect([m.task().color, m.named('Kid').color, m.named('Grand').color]).toEqual(['pink', 'red', 'red']);
    });

    it('the row\'s field emptied, away and back: the row writes nothing, its key "destination", and the children follow it', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.typed(TaskUpdateBuilder.styleField(m.task(), 'color', ''));
        m.moved(placeIn(TREE, 'Here'));
        m.moved(placeIn(THERE, 'There'));
        expect(m.row('color')).toMatchObject({ choice: 'destination' });
        expect(m.task().color).toBeUndefined();
        expect(m.named('Kid').color).toBeUndefined();
    });

    it('to a place that gives what they had from above are filled with nothing, and lose what they were', () => {
        const m = rig(TREE, 'Row');
        m.moved(placeIn(THERE, 'There'));
        m.moved(placeIn(TREE, 'Here'));
        expect(m.draft.subtree()).toEqual(m.saved.subtreeLines);
    });
});

describe('a custom property spelled otherwise', () => {
    it('is no row where it means the same value: a number, a quoted text, no value', () => {
        const lines = ['## H', '- n:: 3', '- s:: "x"', '- e:: null', '', '- [ ] Row', ''];
        const m = rig(lines, 'Row');
        expect(m.moved(placeIn(['## T', '- n:: 3.0', '- s:: x', '- e:: ~', ''], 'T'))).toBeNull();
        expect(m.shown().rows).toEqual([]);
    });

    it('is a row where its type differs: the number 3 and the text "3"', () => {
        const m = rig(['## H', '- n:: 3', '', '- [ ] Row', ''], 'Row');
        m.moved(placeIn(['## T', '- n:: "3"', ''], 'T'));
        expect(brief(m.shown().rows)).toEqual([['prop:n', 'choice', 'current']]);
        expect(m.children()).toEqual(['- n:: 3']);
    });

    it('stopping being a row, is taken out where it means what the row had', () => {
        const m = rig(['## H', '- n:: 3', '', '- [ ] Row', ''], 'Row');
        m.moved(placeIn(['## T', '- n:: 4', ''], 'T'));
        m.typed(TaskUpdateBuilder.customProperties(m.task(), { n: { key: 'n', value: { type: 'number', number: 3, spelling: '3.0' } } }));
        m.moved(placeIn(['## U', ''], 'U'));
        m.moved(placeIn(['## H', '- n:: 3', ''], 'H'));
        expect(m.children()).toEqual([]);
    });
});

describe('a plan of some keys alone', () => {
    it('makes rows of the keys it compares alone, and fills nothing of any other the place gives otherwise', () => {
        const m = rig(HERE, 'Row', new Set<MoveKey>(['color', 'prop:team', 'tag:lost']));
        m.moved(placeIn(THERE, 'There'));
        expect(brief(m.shown().rows)).toEqual([['color', 'choice', 'current'], ['prop:team', 'choice', 'current'], ['tag:lost', 'fact', true]]);
        expect(m.children()).toEqual(['- tv-color:: red', '- tags:: #lost', '- team:: a']);
    });

    it('fills no value of a key it does not compare where the row had none and the place gives one', () => {
        const m = rig(HERE, 'Plain', new Set<MoveKey>(['prop:other']));
        m.moved(placeIn(THERE, 'There'));
        expect(m.shown().rows).toEqual([]);
        expect(m.children()).toEqual([]);
    });

    it('takes a key out where the place it goes to gives the same, and writes it back where the next does not', () => {
        const m = rig(HERE, 'Row', new Set<MoveKey>(['color']));
        m.moved(placeIn(THERE, 'There'));
        expect(m.children()).toEqual(['- tv-color:: red']);
        m.moved(placeIn(['## Red', '- tv-color:: red', ''], 'Red'));
        expect(m.children()).toEqual([]);
        m.moved(placeIn(['## None', ''], 'None'));
        expect(m.children()).toEqual(['- tv-color:: red']);
    });

    it('names the keys of the values a line inherits', () => {
        expect([...MovePlans.keysOf({
            startDate: '2026-12-01', due: '2026-12-02', color: 'red', mask: 'm',
            tags: ['a'], properties: { team: { key: 'Team', value: { type: 'text', text: 'x', spelling: 'x' } } },
        })]).toEqual(['startDate', 'due', 'color', 'mask', 'prop:team', 'tag:a']);
    });
});

describe('the place the fields answer', () => {
    const base = {
        path: 'there.md',
        to: { note: { kind: 'existing', path: 'there.md' }, spot: section('There') },
        heading: null,
        headings: ['There'],
        ignored: false,
        inherits: { color: 'blue' },
    } as const;
    const existing: PlaceFound = { ...base, kind: 'existing', lines: THERE };

    it('a place in a note is what a line put there inherits', () => {
        expect(MovePlans.placeOf({ kind: 'to', place: existing })).toEqual({ inheritance: { inherits: { color: 'blue' }, inheritedFrom: undefined } });
    });

    it('a note not there yet is what a line put there inherits too, as the answer says', () => {
        const made: PlaceFound = { ...base, kind: 'new', by: 'name', folderMade: null, namesakes: [], seed: 'empty' };
        expect(MovePlans.placeOf({ kind: 'to', place: made })).toEqual({ inheritance: { inherits: { color: 'blue' }, inheritedFrom: undefined } });
    });

    it('no one place is none: the plan stays where it last went', () => {
        const many: PlaceAnswer = { kind: 'to', place: { ...existing, heading: { kind: 'many', count: 2 } } };
        expect(MovePlans.placeOf(many)).toBeNull();
        expect(MovePlans.placeOf({ kind: 'unread' })).toBeNull();
        expect(MovePlans.placeOf({ kind: 'ambiguous', name: 'x', files: [] })).toBeNull();
    });
});

describe('the order of the custom properties', () => {
    const HERE = ['## Here', '- a:: 1', '- b:: 2', '', '- [ ] Row', '\t- c:: 3', '\t- [ ] Kid', ''];
    const NONE = ['## None', ''];

    it('fills the keys the row inherited above a key of its own, in the order of its rows, its child\'s too', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(NONE, 'None'));
        expect(m.children()).toEqual(['- a:: 1', '- b:: 2', '- c:: 3', '- [ ] Kid', '- a:: 1', '- b:: 2']);
        expect(m.shown().propertyOrder).toEqual(['a', 'b', 'c']);
    });

    it('puts a key back where it stood, whichever is put back first, and every key at once alike', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(NONE, 'None'));
        const filled = m.children();
        m.choose('prop:a', 'destination');
        m.choose('prop:b', 'destination');
        expect(m.children().slice(0, 1)).toEqual(['- c:: 3']);
        m.choose('prop:b', 'current');
        m.choose('prop:a', 'current');
        expect(m.children()).toEqual(filled);
        m.chooseAll('destination');
        m.chooseAll('current');
        expect(m.children()).toEqual(filled);
    });

    it('keeps the lines in the order the source left them, of the row and of its child each, as the keys are left to the place and put back', () => {
        const m = rig(HERE, 'Row');
        m.moved(placeIn(NONE, 'None'));
        // Each pair of lines `a` and `b`, the row's and the child's, swapped.
        m.sourced(lines => {
            const swapped = [...lines];
            for (let i = 0; i + 1 < lines.length; i++) {
                if (lines[i].text.trim().startsWith('- a::') && lines[i + 1].text.trim().startsWith('- b::')) [swapped[i], swapped[i + 1]] = [lines[i + 1], lines[i]];
            }
            return swapped;
        });
        const left = ['- b:: 2', '- a:: 1', '- c:: 3', '- [ ] Kid', '- b:: 2', '- a:: 1'];
        expect(m.children()).toEqual(left);
        expect(m.shown().propertyOrder).toEqual(['b', 'a', 'c']);
        m.chooseAll('destination');
        m.choose('prop:a', 'current');
        m.choose('prop:b', 'current');
        expect(m.children()).toEqual(left);
        m.chooseAll('destination');
        m.chooseAll('current');
        expect(m.children()).toEqual(left);
    });

    it('ranks the keys the place alone gives after the row\'s, in the order the place gives them', () => {
        const m = rig(['## Here', '- a:: 1', '', '- [ ] Row', ''], 'Row');
        m.moved(placeIn(['## There', '- y:: Y', '- x:: X', ''], 'There'));
        expect(m.shown().propertyOrder).toEqual(['a', 'y', 'x']);
        expect(m.children()).toEqual(['- a:: 1', '- y::', '- x::']);
        m.choose('prop:y', 'destination');
        m.choose('prop:y', 'current');
        expect(m.children()).toEqual(['- a:: 1', '- y::', '- x::']);
    });

    it('puts the keys the move fills above a key typed before it, the place\'s among them', () => {
        const m = rig(['## Here', '- a:: 1', '', '- [ ] Row', ''], 'Row');
        m.typed(TaskUpdateBuilder.customProperties(m.task(), { ...m.task().properties, z: { key: 'z', value: { type: 'text', text: 'Z', spelling: 'Z' } } }));
        m.moved(placeIn(['## There', '- y:: Y', '- x:: X', ''], 'There'));
        expect(m.children()).toEqual(['- a:: 1', '- y::', '- x::', '- z:: Z']);
        m.chooseAll('destination');
        m.choose('prop:x', 'current');
        m.choose('prop:a', 'current');
        expect(m.children()).toEqual(['- a:: 1', '- x::', '- z:: Z']);
    });
});
