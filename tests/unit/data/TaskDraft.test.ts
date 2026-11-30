import { describe, it, expect } from 'vitest';
import { seedChange, withPlace, DRAFT_ID, type DraftAt } from '../../../src/services/data/TaskDraft';
import { RowDraft } from '../../../src/services/data/RowDraft';
import type { ResolvedSources } from '../../../src/services/parsing/tree/Sections';
import { DEFAULT_SETTINGS, type PropertyScalar } from '../../../src/types';
import { statedDates } from '../../../src/utils/TaskDates';
import { getEffectiveColor } from '../../../src/services/data/EffectiveProperties';
import { byKey } from '../helpers/properties';

/**
 * A task not written yet: a draft of a row no note holds yet
 * (`RowDraft.blank`) given its seed as a field's change (`seedChange`), and
 * put in a place (`withPlace`). Its own values are the lines it holds; what
 * the place gives it, whatever it says itself, its own standing over it.
 * The lines a write is handed are a line for every value of its own and
 * none for a value it has none of.
 */

const text = (s: string): PropertyScalar => ({ type: 'text', text: s, spelling: s });
const FROM: ResolvedSources = { fields: { startDate: { kind: 'section', line: 1, heading: null } }, tags: [], properties: {} };
const AT: DraftAt = {
    file: 'n.md',
    inherits: { startDate: '2031-02-01', startTime: '10:00', color: 'ff0000', tags: ['ft'], properties: byKey({ area: text('lab') }) },
    inheritedFrom: FROM,
};

/** A blank draft given `seed`, and the lines a write is handed of it. */
function seeded(seed: Parameters<typeof seedChange>[0], unit = '\t') {
    const draft = RowDraft.blank(DEFAULT_SETTINGS, unit);
    expect(draft.apply(seedChange(seed))).toBeNull();
    const lines = draft.replacement()!;
    return { draft, lines: [lines.text, ...lines.children.map(child => child.text)] };
}

describe('seedChange', () => {
    it('is each value given, and nothing of a value left out', () => {
        expect(seedChange({})).toEqual({});
        expect(seedChange({ content: '会議', startDate: undefined, mask: null })).toEqual({ content: '会議', mask: null });
    });

    it('gives its own tags with the name\'s, as a row holds them', () => {
        expect(seedChange({ content: '会議 #work', tags: ['plan'] }).tags).toEqual(['plan', 'work']);
        expect('tags' in seedChange({ content: '会議 #work' })).toBe(false);
    });
});

describe('a draft of a task not written yet, seeded', () => {
    it('is the checkbox alone with nothing of its own, named as none of the index is', () => {
        const { draft, lines } = seeded({});
        expect(lines).toEqual(['- [ ] ']);
        expect(draft.task()).toMatchObject({ id: DRAFT_ID, content: '', statusChar: ' ', parserId: 'tv-inline', childIds: [] });
        expect(draft.task().isReadOnly).toBeFalsy();
    });

    it('holds the seed\'s values as its own, the name\'s tags among its tags', () => {
        const { draft } = seeded({ statusChar: '/', content: '会議 #work', startTime: '09:00', due: '2031-02-10', tags: ['plan'], mask: null, properties: byKey({ owner: text('me') }) });
        expect(draft.task()).toMatchObject({ statusChar: '/', content: '会議 #work', startTime: '09:00', due: '2031-02-10', tags: ['plan', 'work'], mask: null });
        expect(draft.task().properties.owner).toMatchObject({ key: 'owner', value: { type: 'text', text: 'me' } });
        expect(draft.task().color).toBeUndefined();
    });

    it('writes the line of the status, the name and the dates', () => {
        const { lines } = seeded({ statusChar: 'x', content: '会議', startDate: '2031-02-01', startTime: '10:00', endTime: '11:00', due: '2031-02-10' });
        expect(lines).toEqual(['- [x] 会議 @2031-02-01T10:00>11:00>2031-02-10']);
    });

    it('writes a line for each value of its own, a level of the unit under the line, one said to be none as its key alone', () => {
        const { lines } = seeded({
            content: '会議 #work',
            tags: ['plan'],
            color: 'ff0000',
            mask: null,
            properties: byKey({ area: text('lab'), items: { type: 'list', items: [text('a'), text('b')] }, empty: { type: 'null', spelling: '' } }),
        }, '    ');
        expect(lines).toEqual([
            '- [ ] 会議 #work',
            '    - tv-color:: ff0000',
            '    - tv-mask::',
            '    - tags:: #plan',
            '    - area:: lab',
            '    - items::',
            '        - a',
            '        - b',
            '    - empty::',
        ]);
    });

    it('writes no line for the name\'s tags alone, nor a list of nothing', () => {
        expect(seeded({ content: '#work', tags: ['work'], properties: byKey({ none: { type: 'list', items: [] } }) }).lines).toEqual(['- [ ] #work']);
    });
});

describe('withPlace', () => {
    it('is given what the place gives whatever it says itself, and says from where', () => {
        const task = withPlace(seeded({ startTime: '09:00' }).draft.task(), AT);
        expect(task.file).toBe('n.md');
        expect(task.cascadeContext).toEqual(AT.inherits);
        expect(statedDates(task)).toEqual({ startDate: '2031-02-01', startTime: '09:00' });
        expect(task.inheritedFrom).toBe(FROM);
    });

    it('keeps what the place gives as its own values change: a date it says stands over the place\'s, a style it has none of hides the place\'s', () => {
        const { draft } = seeded({});
        expect(draft.apply({ startDate: '2031-03-01' })).toBeNull();
        expect(statedDates(withPlace(draft.task(), AT)).startDate).toBe('2031-03-01');
        expect(draft.apply({ startDate: undefined, color: null })).toBeNull();
        const none = withPlace(draft.task(), AT);
        expect(statedDates(none).startDate).toBe('2031-02-01');
        expect(none.cascadeContext?.color).toBe('ff0000');
        expect(getEffectiveColor(none)).toBeUndefined();
    });

    it('puts the draft in the place answered again: its note, what it inherits and from where', () => {
        const task = withPlace(seeded({ startTime: '09:00' }).draft.task(), AT);
        const moved = withPlace(task, { file: 'm.md', inherits: { startTime: '08:00', due: '2031-04-01' } });
        expect(moved).toMatchObject({ file: 'm.md', startTime: '09:00' });
        expect(moved.cascadeContext).toEqual({ startTime: '08:00', due: '2031-04-01' });
        expect('inheritedFrom' in moved).toBe(false);
        expect(withPlace(task, { file: 'm.md', inherits: {} }).cascadeContext).toBeUndefined();
    });
});
