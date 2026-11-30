import { describe, it, expect, vi, afterEach } from 'vitest';
import { t } from '../../../src/i18n';
import { MoveRowsView } from '../../../src/modals/hub/MoveRowsView';
import type { MoveChoice, MoveKey, MoveRow, MoveShown } from '../../../src/modals/hub/MovePlan';
import type { HubField } from '../../../src/modals/hub/fields/FieldGroupContext';
import { FocusDoc, asEl, type FocusEl } from '../helpers/focusDom';

/**
 * The lines a move draws under the fields of the keys it makes a difference
 * to: what each kind of row is drawn as, which side reads as chosen, the
 * same element drawn again, a choice asked of the host, and none while the
 * fields take no edit.
 */

const text = (s: string) => ({ type: 'text' as const, text: s, spelling: s });

/** A form of fields, each its row and what is said under it, the move's lines put between. */
function form(fields: readonly HubField[] = ['startDate', 'dueDate', 'color', 'tags', 'prop:team']) {
    const doc = new FocusDoc();
    const root = doc.root();
    const says = new Map<HubField, FocusEl>();
    const build = () => {
        root.empty();
        for (const at of fields) {
            root.createDiv({ cls: `row row--${at}` });
            says.set(at, root.createDiv({ cls: 'says' }));
        }
    };
    build();
    const chosen: [MoveKey, MoveChoice][] = [];
    const view = new MoveRowsView({
        // The start's date and time say what they say under one row, as the form's dates do.
        under: (at) => {
            const el = says.get(at === 'startTime' ? 'startDate' : at);
            return el ? asEl(el) : null;
        },
        label: (row) => row.key,
        choose: (key, choice) => chosen.push([key, choice]),
    });
    /** The classes of the children of the form, in order: where the lines stand. */
    const order = () => root.children.map(child => [...child.classes].find(c => c.startsWith('row--') || c === 'says' || c === 'task-hub__move-row'));
    return { root, view, chosen, order, build, says };
}

function shown(rows: MoveRow[], added: string[] = []): MoveShown {
    return { rows, added, allChosen: { current: false, destination: false }, propertyOrder: [] };
}

const COLOR: MoveRow = {
    type: 'style', key: 'color', field: 'color', kind: 'choice',
    current: { kind: 'value', value: 'red' }, destination: { kind: 'value', value: 'blue', source: 'section' }, choice: 'current',
};

/** Each side of a line as [chosen, word, value]. */
function sides(line: FocusEl) {
    return line.findAll('task-hub__move-side').map(side => [
        side.classes.has('is-chosen'),
        side.find('task-hub__move-word')!.text,
        side.find('task-hub__move-value')!.text,
    ]);
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('MoveRowsView', () => {
    it('a row with a choice: two radio buttons in labels, each with its word and value, the arrow between, the chosen side marked', () => {
        const f = form();
        f.view.show(shown([COLOR]), true);
        const line = f.root.find('task-hub__move-row')!;
        expect(sides(line)).toEqual([[true, t('modal.hub.move.current'), 'red'], [false, t('modal.hub.move.destination'), 'blue']]);
        expect(line.children.map(child => child.tagName)).toEqual(['LABEL', 'SPAN', 'LABEL']);
        expect(line.find('task-hub__move-arrow')!.text).toBe('→');
        const radios = line.findAll('task-hub__move-radio');
        expect(radios.map(r => [r.getAttribute('type'), r.checked, r.dataset.press])).toEqual([['radio', true, 'move:color:current'], ['radio', false, 'move:color:destination']]);
        expect(radios[0].getAttribute('name')).toBe(radios[1].getAttribute('name'));
        expect(line.getAttribute('role')).toBe('radiogroup');
    });

    it('stands under its field\'s row, before what the field says; two of one field in the order shown', () => {
        const f = form();
        const time: MoveRow = { type: 'date', key: 'startTime', field: 'startTime', kind: 'choice', current: { kind: 'value', value: '10:00' }, destination: { kind: 'none' }, choice: 'current' };
        const date: MoveRow = { ...time, key: 'startDate', field: 'startDate', current: { kind: 'value', value: '2026-11-01' } } as MoveRow;
        f.view.show(shown([date, time, COLOR]), true);
        expect(f.order()).toEqual(['row--startDate', 'task-hub__move-row', 'task-hub__move-row', 'says', 'row--dueDate', 'says', 'row--color', 'task-hub__move-row', 'says', 'row--tags', 'says', 'row--prop:team', 'says']);
        expect(sides(f.root.findAll('task-hub__move-row')[0])[0][2]).toBe('2026-11-01');
        expect(sides(f.root.findAll('task-hub__move-row')[1])[0][2]).toBe('10:00');
    });

    it('a value reads as its field shows it: the due\'s date and time, a list\'s items joined, none for no value', () => {
        const f = form();
        f.view.show(shown([
            { type: 'date', key: 'due', field: 'due', kind: 'choice', current: { kind: 'value', value: '2026-11-05T09:30' }, destination: { kind: 'none' }, choice: 'current' },
            { type: 'property', key: 'prop:team', field: 'team', name: 'team', kind: 'choice', current: { kind: 'value', value: { type: 'list', items: [text('a'), text('b')] } }, destination: { kind: 'noValue', source: 'section' }, choice: 'destination' },
        ]), true);
        const [due, team] = f.root.findAll('task-hub__move-row');
        expect(sides(due).map(side => side[2])).toEqual(['2026-11-05 09:30', t('modal.hub.move.none')]);
        expect(sides(team)).toEqual([[false, t('modal.hub.move.current'), `a${t('modal.hub.itemJoin')}b`], [true, t('modal.hub.move.destination'), t('modal.hub.move.none')]]);
        expect(f.order().indexOf('task-hub__move-row')).toBe(3);
    });

    it('a date\'s row that says what happens: no radio button, the place\'s side marked', () => {
        const f = form();
        f.view.show(shown([{ type: 'date', key: 'startDate', field: 'startDate', kind: 'fact', current: { kind: 'none' }, destination: { kind: 'value', value: '2026-12-01', source: 'file' }, choice: 'destination' }]), true);
        const line = f.root.find('task-hub__move-row')!;
        expect(line.findAll('task-hub__move-radio')).toEqual([]);
        expect(line.classes.has('task-hub__move-row--fact')).toBe(true);
        expect(line.children.map(child => child.tagName)).toEqual(['SPAN', 'SPAN', 'SPAN']);
        expect(sides(line)).toEqual([[false, t('modal.hub.move.current'), t('modal.hub.move.none')], [true, t('modal.hub.move.destination'), '2026-12-01']]);
    });

    it('the tags: a sentence of those written to the task and kept, held alone, and one of those the place adds, under the tags\' field', () => {
        const f = form();
        f.view.show(shown([
            { type: 'tag', key: 'tag:a', tag: 'a', kind: 'fact', held: true },
            { type: 'tag', key: 'tag:c', tag: 'c', kind: 'fact', held: true },
            { type: 'tag', key: 'tag:x', tag: 'x', kind: 'fact', held: false },
        ], ['b']), true);
        const notes = f.root.findAll('task-hub__move-note');
        const join = t('modal.hub.fieldJoin');
        expect(notes.map(note => note.text)).toEqual([t('modal.hub.move.tagsKept', { tags: `#a${join}#c` }), t('modal.hub.move.tagsAdded', { tags: '#b' })]);
        expect(f.order().slice(6, 10)).toEqual(['row--tags', 'task-hub__move-row', 'task-hub__move-row', 'says']);
    });

    it('a radio button chosen asks the host, the one drawn chosen nothing; drawn again, the same elements show the choice the host holds', () => {
        const f = form();
        f.view.show(shown([COLOR]), true);
        const line = f.root.find('task-hub__move-row')!;
        const [current, destination] = line.findAll('task-hub__move-radio');
        // The side drawn chosen asks nothing.
        current.click();
        expect(f.chosen).toEqual([]);
        destination.click();
        expect(f.chosen).toEqual([['color', 'destination']]);
        f.view.show(shown([{ ...COLOR, choice: 'destination' } as MoveRow]), true);
        expect(f.root.find('task-hub__move-row')).toBe(line);
        expect(line.findAll('task-hub__move-radio')).toEqual([current, destination]);
        expect([current.checked, destination.checked]).toEqual([false, true]);
        expect(sides(line).map(side => side[0])).toEqual([false, true]);
        // A value typed in the field: the current side reads it, chosen again.
        f.view.show(shown([{ ...COLOR, current: { kind: 'value', value: 'green' } } as MoveRow]), true);
        expect(f.root.find('task-hub__move-row')).toBe(line);
        expect(sides(line)).toEqual([[true, t('modal.hub.move.current'), 'green'], [false, t('modal.hub.move.destination'), 'blue']]);
        expect([current.checked, destination.checked]).toEqual([true, false]);
    });

    it('a radio button reached by an arrow key asks the host once: the browser checks it and sends its click, then its change', () => {
        const f = form();
        f.view.show(shown([COLOR]), true);
        const [current, destination] = f.root.find('task-hub__move-row')!.findAll('task-hub__move-radio');
        let changes = 0;
        destination.addEventListener('change', () => { changes++; });
        current.focus();
        // The arrow key moves the focus and the check to the next radio button, and clicks it.
        destination.focus();
        destination.click();
        expect(changes).toBe(1);
        expect(f.chosen).toEqual([['color', 'destination']]);
    });

    it('disabled, its radio buttons take no press, and ask nothing', () => {
        const f = form();
        f.view.show(shown([COLOR]), false);
        const radios = f.root.findAll('task-hub__move-radio');
        expect(radios.map(r => r.disabled)).toEqual([true, true]);
        radios[1].click();
        expect(f.chosen).toEqual([]);
        f.view.show(shown([COLOR]), true);
        expect(radios.map(r => r.disabled)).toEqual([false, false]);
    });

    it('a row gone is taken out; a row of another kind is built anew in the same element', () => {
        const f = form();
        const date: MoveRow = { type: 'date', key: 'startDate', field: 'startDate', kind: 'choice', current: { kind: 'value', value: '2026-11-01' }, destination: { kind: 'value', value: '2026-12-01', source: 'file' }, choice: 'current' };
        f.view.show(shown([date, COLOR]), true);
        const line = f.root.findAll('task-hub__move-row')[0];
        f.view.show(shown([{ ...date, kind: 'fact', current: { kind: 'none' }, choice: 'destination' } as MoveRow]), true);
        expect(f.root.findAll('task-hub__move-row')).toEqual([line]);
        expect(line.findAll('task-hub__move-radio')).toEqual([]);
        expect(line.getAttribute('role')).toBeNull();
        f.view.show(null, true);
        expect(f.root.findAll('task-hub__move-row')).toEqual([]);
    });

    it('drawn again once the fields\' rows are built anew, under the rows built; a field with no row keeps its line out until it has one', () => {
        const f = form(['color']);
        const team: MoveRow = { type: 'property', key: 'prop:team', field: 'team', name: 'team', kind: 'choice', current: { kind: 'value', value: text('a') }, destination: { kind: 'none' }, choice: 'current' };
        f.view.show(shown([COLOR, team]), true);
        const line = f.root.find('task-hub__move-row')!;
        expect(f.root.findAll('task-hub__move-row')).toHaveLength(1);
        f.build();
        expect(f.root.findAll('task-hub__move-row')).toEqual([]);
        f.view.redraw();
        expect(f.root.findAll('task-hub__move-row')).toEqual([line]);
        expect(f.order()).toEqual(['row--color', 'task-hub__move-row', 'says']);
    });

    it('a field\'s row gone from where it was, with nothing built in its place, takes its line out', () => {
        const f = form(['color', 'tags']);
        f.view.show(shown([COLOR]), true);
        expect(f.root.findAll('task-hub__move-row')).toHaveLength(1);
        // The color's row is not where the form says what it says now, its old elements left standing.
        f.says.delete('color');
        f.view.redraw();
        expect(f.root.findAll('task-hub__move-row')).toEqual([]);
    });

    it('follows a line\'s width while it is drawn, and no more once it is taken out', () => {
        const observed = new Set<unknown>();
        vi.stubGlobal('ResizeObserver', class {
            observe(el: unknown) { observed.add(el); }
            unobserve(el: unknown) { observed.delete(el); }
            disconnect() { observed.clear(); }
        });
        const f = form();
        f.view.show(shown([COLOR]), true);
        const line = f.root.find('task-hub__move-row')!;
        expect([...observed]).toEqual([line]);
        f.view.show(null, true);
        expect(observed.size).toBe(0);
    });

    it('a line in place is not moved as it is drawn again: a radio button in it keeps the focus', () => {
        const f = form();
        f.view.show(shown([COLOR]), true);
        const radio = f.root.findAll('task-hub__move-radio')[0];
        radio.focus();
        f.view.show(shown([{ ...COLOR, current: { kind: 'value', value: 'pink' } } as MoveRow]), true);
        f.view.redraw();
        expect(radio.ownerDocument.activeElement).toBe(radio);
    });
});
