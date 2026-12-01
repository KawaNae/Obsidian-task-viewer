import { describe, it, expect } from 'vitest';
import { t } from '../../../src/i18n';
import { CreateLine } from '../../../src/modals/hub/CreateLine';
import type { MoveChoice, MoveRow, MoveShown } from '../../../src/modals/hub/MovePlan';
import { FocusDoc, asEl, type FocusEl } from '../helpers/focusDom';

/**
 * The line above the write: what a move makes of the row's keys as a whole
 * there, the row that sets every key's choice at once and the sentence of
 * the tags the place adds; when the line is hidden for having nothing to
 * say; and when a line the user hid shows again.
 */

function line() {
    const doc = new FocusDoc();
    const foot = doc.root();
    const chosen: MoveChoice[] = [];
    const created = new CreateLine(asEl(foot), (choice) => chosen.push(choice));
    const row = foot.createDiv({ cls: 'buttons' });
    const toggle = created.drawToggle(asEl(row)) as unknown as FocusEl;
    created.offer('Move');
    const el = foot.find('task-hub__create-line')!;
    const all = () => el.find('task-hub__create-all')!;
    const radio = (side: MoveChoice) => all().findAll('task-hub__move-radio').find(one => one.dataset.press === `move:all:${side}`)!;
    /** Each side of the row of every key as [checked, chosen, word]. */
    const sides = () => all().findAll('task-hub__create-all-side').map(side => [
        side.find('task-hub__move-radio')!.checked,
        side.classes.has('is-chosen'),
        side.find('task-hub__create-all-word')!.text,
    ]);
    const says = () => el.find('task-hub__create-says')!.children.map(child => child.text);
    return { created, el, all, radio, sides, says, toggle, chosen };
}

const style = (key: 'color' | 'linestyle' | 'mask', choice: MoveChoice): MoveRow => ({
    type: 'style', key, field: key, kind: 'choice',
    current: { kind: 'value', value: 'red' }, destination: { kind: 'value', value: 'blue', source: 'section' }, choice,
});
const FACT_DATE: MoveRow = {
    type: 'date', key: 'startDate', field: 'startDate', kind: 'fact',
    current: { kind: 'none' }, destination: { kind: 'value', value: '2026-12-01', source: 'section' }, choice: 'destination',
};
const TAG: MoveRow = { type: 'tag', key: 'tag:a', tag: 'a', kind: 'fact', held: true };

const NEITHER = { current: false, destination: false };

function shown(rows: MoveRow[], added: string[] = [], allChosen: MoveShown['allChosen'] = NEITHER): MoveShown {
    return { rows, added, allChosen, propertyOrder: [] };
}

describe('CreateLine: the row of every key of a move', () => {
    it('counts the keys with a choice, and stands after the box of sentences, out of it, each side a radio button in a label with its word, the two sides in a box', () => {
        const l = line();
        l.created.showMove(shown([style('color', 'current'), FACT_DATE, TAG, style('mask', 'current')]), true);
        expect(l.el.children.map(child => [...child.classes][0])).toEqual(['tv-form__says', 'task-hub__create-all']);
        expect(l.all().hidden).toBe(false);
        expect(l.all().find('task-hub__create-all-count')!.text).toBe(t('modal.hub.move.all.count', { count: '2' }));
        expect(l.all().getAttribute('role')).toBe('radiogroup');
        // The two sides in a box of their own, which wraps under the count as one.
        expect(l.all().children.map(child => [child.tagName, [...child.classes][0]])).toEqual([['SPAN', 'task-hub__create-all-count'], ['DIV', 'task-hub__create-all-sides']]);
        expect(l.all().find('task-hub__create-all-sides')!.children.map(child => child.tagName)).toEqual(['LABEL', 'LABEL']);
        const radios = l.all().findAll('task-hub__move-radio');
        expect(radios.map(one => [one.getAttribute('type'), one.dataset.press])).toEqual([['radio', 'move:all:current'], ['radio', 'move:all:destination']]);
        expect(radios[0].getAttribute('name')).toBe(radios[1].getAttribute('name'));
    });

    it('chooses the side the move says is every key\'s, and neither where it says none is, whatever the keys\' choices', () => {
        const l = line();
        const words = [t('modal.hub.move.all.current'), t('modal.hub.move.all.destination')];
        const both = [style('color', 'current'), style('mask', 'current')];
        l.created.showMove(shown(both, [], { current: true, destination: false }), true);
        expect(l.sides()).toEqual([[true, true, words[0]], [false, false, words[1]]]);
        l.created.showMove(shown([style('color', 'destination'), style('mask', 'destination')], [], { current: false, destination: true }), true);
        expect(l.sides()).toEqual([[false, false, words[0]], [true, true, words[1]]]);
        // Every key "current", and a tag taken out that "all current" puts back.
        l.created.showMove(shown(both), true);
        expect(l.sides()).toEqual([[false, false, words[0]], [false, false, words[1]]]);
    });

    it('asks the side chosen of every key, and takes no choice while the fields take no edit', () => {
        const l = line();
        l.created.showMove(shown([style('color', 'current'), style('mask', 'destination')]), true);
        l.radio('destination').click();
        expect(l.chosen).toEqual(['destination']);
        l.created.showMove(shown([style('color', 'current'), style('mask', 'destination')]), false);
        expect([l.radio('current').disabled, l.radio('destination').disabled]).toEqual([true, true]);
        l.radio('current').click();
        expect(l.chosen).toEqual(['destination']);
    });

    it('asks once of the side an arrow key reaches: the browser checks it and sends its click, then its change', () => {
        const l = line();
        l.created.showMove(shown([style('color', 'current')], [], { current: true, destination: false }), true);
        let changes = 0;
        l.radio('destination').addEventListener('change', () => { changes++; });
        l.radio('current').focus();
        // The arrow key moves the focus and the check to the next radio button, and clicks it.
        l.radio('destination').focus();
        l.radio('destination').click();
        expect(changes).toBe(1);
        expect(l.chosen).toEqual(['destination']);
    });

    it('asks nothing of a press on the side drawn chosen: choosing it changes nothing', () => {
        const l = line();
        l.created.showMove(shown([style('color', 'current')], [], { current: true, destination: false }), true);
        l.radio('current').click();
        expect(l.chosen).toEqual([]);
        l.radio('destination').click();
        expect(l.chosen).toEqual(['destination']);
    });

    it('is not drawn with no key that has a choice: facts alone, a new note, no move', () => {
        const l = line();
        l.created.showMove(shown([FACT_DATE, TAG]), true);
        expect(l.all().hidden).toBe(true);
        l.created.showMove(shown([style('color', 'current')]), true);
        l.created.showMove({ rows: [], added: [], allChosen: NEITHER, propertyOrder: [] }, true);
        expect(l.all().hidden).toBe(true);
        l.created.showMove(shown([style('color', 'current')]), true);
        l.created.showMove(null, true);
        expect(l.all().hidden).toBe(true);
    });
});

describe('CreateLine: the tags a move\'s place adds', () => {
    it('one sentence in the box of sentences, after what the place says, the tags joined', () => {
        const l = line();
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        l.created.showMove(shown([], ['b', 'c']), true);
        expect(l.says()).toEqual(['a link', t('modal.hub.move.lineTagsAdded', { tags: `#b${t('modal.hub.fieldJoin')}#c` })]);
        l.created.showMove(shown([]), true);
        expect(l.says()).toEqual(['a link']);
    });

    it('none for a new note, nor out of a move', () => {
        const l = line();
        l.created.showMove({ rows: [], added: [], allChosen: NEITHER, propertyOrder: [] }, true);
        expect(l.says()).toEqual([]);
        l.created.showMove(shown([], ['b']), true);
        l.created.showMove(null, true);
        expect(l.says()).toEqual([]);
    });
});

describe('CreateLine: hidden for having nothing to say', () => {
    it('is hidden with no sentence and no row of every key, and shown with either', () => {
        const l = line();
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown([style('color', 'current')]), true);
        expect(l.el.hidden).toBe(false);
        l.created.showMove(shown([FACT_DATE]), true);
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown([FACT_DATE], ['b']), true);
        expect(l.el.hidden).toBe(false);
        l.created.showMove(shown([FACT_DATE]), true);
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        expect(l.el.hidden).toBe(false);
    });
});

describe('CreateLine: a line the user hid shows again', () => {
    /** A line saying a warning of the place, the row of every key drawn, hidden by its button. */
    function hidden() {
        const l = line();
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        l.created.showMove(shown([style('color', 'current'), style('mask', 'current')]), true);
        l.toggle.click();
        expect(l.el.hidden).toBe(true);
        return l;
    }

    it('not as the count of keys with a choice changes', () => {
        const l = hidden();
        l.created.showMove(shown([style('color', 'current')]), true);
        expect(l.el.hidden).toBe(true);
    });

    it('not as a choice changes', () => {
        const l = hidden();
        l.created.showMove(shown([style('color', 'destination'), style('mask', 'current')]), true);
        expect(l.el.hidden).toBe(true);
    });

    it('not as the sentence of the tags comes, changes or goes', () => {
        const l = hidden();
        const rows = [style('color', 'current'), style('mask', 'current')];
        l.created.showMove(shown(rows, ['b']), true);
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown(rows, ['b', 'c']), true);
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown(rows), true);
        expect(l.el.hidden).toBe(true);
        // What the place says again unchanged, the sentence of the tags gone meanwhile, is no change.
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        expect(l.el.hidden).toBe(true);
    });

    it('not as what the place says is said again unchanged while the sentence of the tags stands, changed since', () => {
        const l = hidden();
        const rows = [style('color', 'current'), style('mask', 'current')];
        l.created.showMove(shown(rows, ['b']), true);
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown(rows, ['c']), true);
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        expect(l.el.hidden).toBe(true);
    });

    it('not as the row of every key goes', () => {
        const l = hidden();
        l.created.showMove(shown([FACT_DATE]), true);
        expect(l.el.hidden).toBe(true);
    });

    it('as the row of every key comes where there was none', () => {
        const l = hidden();
        l.created.showMove({ rows: [], added: [], allChosen: NEITHER, propertyOrder: [] }, true);
        expect(l.el.hidden).toBe(true);
        l.created.showMove(shown([style('color', 'current')]), true);
        expect(l.el.hidden).toBe(false);
    });

    it('not as the warning of what the task would not meet comes, changes or goes, said beside the place\'s; and as what the place says changes meanwhile', () => {
        const l = hidden();
        const unmet = [{ at: 'form' as const, tone: 'warning' as const, text: 'not shown' }];
        l.created.say('filter', unmet);
        expect(l.el.hidden).toBe(true);
        expect(l.toggle.getAttribute('aria-label')).toBe(t('modal.hub.actLine.showWarning', { act: 'Move' }));
        l.created.say('filter', []);
        l.created.say('filter', unmet);
        l.created.say('place', [{ at: 'form', tone: 'warning', text: 'a link' }]);
        expect(l.el.hidden).toBe(true);
        l.toggle.click();
        expect(l.says()).toEqual(['a link', 'not shown']);
        l.toggle.click();
        l.created.say('place', [{ at: 'form', tone: 'info', text: 'elsewhere' }]);
        expect(l.el.hidden).toBe(false);
    });

    it('not as the conditions listed under the warning change, the warning the same', () => {
        const l = hidden();
        const unmet = (...list: string[]) => [{ at: 'form' as const, tone: 'warning' as const, text: 'not shown', list: list.map(text => ({ text })) }];
        l.created.say('filter', unmet('Tag includes #a', 'Color is red'));
        l.created.say('filter', unmet('Tag includes #a'));
        expect(l.el.hidden).toBe(true);
        l.toggle.click();
        expect(l.el.findAll('tv-form__issue-item').map(item => item.text)).toEqual(['Tag includes #a']);
    });

    it('as what the place says changes, and as a write is refused, the row of every key there all along', () => {
        const l = hidden();
        l.created.say('place', [{ at: 'form', tone: 'error', text: 'not read' }]);
        expect(l.el.hidden).toBe(false);
        l.toggle.click();
        l.created.say('write', [{ at: 'form', tone: 'error', text: 'refused' }]);
        expect(l.el.hidden).toBe(false);
        l.toggle.click();
        l.created.say('write', [{ at: 'form', tone: 'error', text: 'refused' }]);
        expect(l.el.hidden).toBe(true);
    });
});
