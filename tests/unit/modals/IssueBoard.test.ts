import { describe, it, expect } from 'vitest';
import { IssueBoard, type IssueItem } from '../../../src/modals/form/FormIssue';
import { FakeEl, asEl } from '../helpers/fakeDom';

type F = 'startDate' | 'endDate' | 'propKey';

/** A form of three fields, each its input and the line under its row, and the form's own place. */
function form() {
    const fields = {
        startDate: { input: new FakeEl('tv-ctrl__text-input'), message: new FakeEl() },
        endDate: { input: new FakeEl('tv-ctrl__text-input'), message: new FakeEl() },
        propKey: { input: new FakeEl('tv-ctrl__input-wrap'), message: new FakeEl() },
    };
    let shown: Set<F> = new Set(['startDate', 'endDate', 'propKey']);
    const formEl = new FakeEl();
    const board = new IssueBoard<F>({
        field: (at) => (shown.has(at) ? { input: asEl(fields[at].input), message: asEl(fields[at].message) } : null),
        form: asEl(formEl),
    });
    return { board, fields, formEl, hide: (at: F) => { shown = new Set([...shown].filter(f => f !== at)); } };
}

describe('IssueBoard', () => {
    it('offers an issue\'s action as a button after its text', () => {
        const f = form();
        const runs: string[] = [];
        f.board.set('findings', [{ at: 'endDate', tone: 'warning', text: '読めない行', action: { label: '開く', run: () => runs.push('open') } }]);
        expect(f.fields.endDate.message.lines()).toEqual(['warning: 読めない行']);
        const button = f.fields.endDate.message.find('tv-form__issue-action');
        expect(button?.text).toBe('開く');
        button?.dispatchEvent(new Event('click'));
        expect(runs).toEqual(['open']);
    });

    it('draws an action that cannot be pressed now as a button disabled, and one that can as one that is not', () => {
        const f = form();
        f.board.set('place', [
            { at: 'endDate', tone: 'warning', text: '作ります', action: { label: '作成', disabled: true, run: () => { } } },
            { at: 'startDate', tone: 'warning', text: '開けます', action: { label: '開く', run: () => { } } },
        ]);
        expect(f.fields.endDate.message.find('tv-form__issue-action')?.disabled).toBe(true);
        expect(f.fields.startDate.message.find('tv-form__issue-action')?.disabled).toBe(false);
    });

    it('draws an action under way as a button that says so and does nothing as it is pressed', () => {
        const f = form();
        const runs: string[] = [];
        f.board.set('place', [{ at: 'endDate', tone: 'warning', text: '作ります', action: { label: '作成中', busy: true, run: () => runs.push('run') } }]);
        const button = f.fields.endDate.message.find('tv-form__issue-action')!;
        expect(button.attrs.get('aria-disabled')).toBe('true');
        button.dispatchEvent(new Event('click'));
        expect(runs).toEqual([]);
    });

    it('puts the focus on the button drawn anew for the issue whose button had it, whichever source changes, and on none else', () => {
        const f = form();
        const other = new FakeEl();
        other.focus();
        f.board.set('place', [{ at: 'endDate', tone: 'warning', text: '作ります', action: { label: '作成', run: () => { } } }]);
        expect(other.ownerDocument.activeElement).toBe(other);

        f.fields.endDate.message.find('tv-form__issue-action')!.focus();
        f.board.set('place', [{ at: 'endDate', tone: 'warning', text: '作ります', action: { label: '作成中', run: () => { } } }]);
        const drawn = f.fields.endDate.message.find('tv-form__issue-action');
        expect(other.ownerDocument.activeElement).toBe(drawn);

        // Another source speaking draws every issue anew: the focus goes with it.
        f.board.set('dates', [{ at: 'startDate', tone: 'error', text: '実在しない日付です。' }]);
        expect(other.ownerDocument.activeElement).toBe(f.fields.endDate.message.find('tv-form__issue-action'));
        expect(other.ownerDocument.activeElement).not.toBe(drawn);

        // An issue of another text has another button: the focus is not given to it.
        const before = other.ownerDocument.activeElement;
        f.board.set('place', [{ at: 'endDate', tone: 'warning', text: '別の文', action: { label: '作成', run: () => { } } }]);
        expect(other.ownerDocument.activeElement).toBe(before);
    });

    it('draws an item that can be acted on as a button of its text, told the button as it is pressed, and one that cannot be pressed now disabled', () => {
        const f = form();
        const pressed: unknown[] = [];
        f.board.set('filter', [{
            at: 'form', tone: 'warning', text: '表示されません',
            list: [
                { text: 'タグ #a を含む', press: (button) => pressed.push(button) },
                { text: '子がある' },
                { text: 'カラー が red', press: () => pressed.push('red'), disabled: true },
            ],
        }]);
        const buttons = f.formEl.findAll('tv-form__issue-press');
        expect(buttons.map(button => [button.text, button.disabled])).toEqual([['タグ #a を含む', false], ['カラー が red', true]]);
        expect(f.formEl.findAll('tv-form__issue-item').map(item => item.text)).toEqual(['', '子がある', '']);
        buttons[0].dispatchEvent(new Event('click'));
        expect(pressed).toEqual([buttons[0]]);
    });

    it('gives the focus of an item\'s button gone to the first after it drawn still, and with none to where the drawer says; the same item drawn anew keeps it', () => {
        const formEl = new FakeEl();
        const gone: string[] = [];
        const board = new IssueBoard<never>({ field: () => null, form: asEl(formEl), gone: () => gone.push('act') });
        const press = () => { };
        const say = (...texts: string[]) => board.set('filter', [{ at: 'form', tone: 'warning', text: '表示されません', list: texts.map(text => ({ text, press })) }]);
        const button = (text: string) => formEl.findAll('tv-form__issue-press').find(b => b.text === text)!;

        say('a', 'b', 'c');
        button('b').focus();
        say('a', 'b', 'c');
        expect(formEl.ownerDocument.activeElement).toBe(button('b'));

        // b met: the focus goes on to c, not back to a.
        say('a', 'c');
        expect(formEl.ownerDocument.activeElement).toBe(button('c'));
        // c met, none after it: where the drawer says.
        say('a');
        expect(gone).toEqual(['act']);
    });

    it('keys an item\'s button by its issue and its own key, or its text, not by the items it is under; two of one key apart by their order', () => {
        const f = form();
        const press = () => { };
        const keys = (list: IssueItem[]) => {
            f.board.set('filter', [{ at: 'form', tone: 'warning', text: '表示されません', list }]);
            return f.formEl.findAll('tv-form__issue-press').map(button => button.dataset.press);
        };
        expect(keys([{ text: '次のどれか', list: [{ text: '次のすべて', list: [{ text: 'a', key: '0.0.0', press }, { text: 'b', key: '0.0.1', press }] }, { text: 'c', key: '0.1', press }] }]))
            .toEqual(['issue:form:表示されません/0.0.0', 'issue:form:表示されません/0.0.1', 'issue:form:表示されません/0.1']);
        // The heading over b gone with a, b keeps its key.
        expect(keys([{ text: '次のどれか', list: [{ text: 'b', key: '0.0.1', press }, { text: 'c', key: '0.1', press }] }]))
            .toEqual(['issue:form:表示されません/0.0.1', 'issue:form:表示されません/0.1']);
        expect(keys([{ text: '次のどれか', list: [{ text: 'a', press }, { text: 'a', press }] }]))
            .toEqual(['issue:form:表示されません/a', 'issue:form:表示されません/a#2']);
    });

    it('lists what an issue is made of under its text, an item\'s own items under it', () => {
        const f = form();
        f.board.set('filter', [{
            at: 'form', tone: 'warning', text: '表示されません',
            list: [{ text: 'タグ #a を含む' }, { text: '次のどれか', list: [{ text: 'カラー が red' }, { text: 'カラー が blue' }] }],
        }]);
        expect(f.formEl.lines()).toEqual(['warning: 表示されません']);
        const outer = f.formEl.find('tv-form__issue-list')!;
        expect(outer.children.map(item => item.text)).toEqual(['タグ #a を含む', '次のどれか']);
        expect(outer.children[1].find('tv-form__issue-list')!.children.map(item => item.text)).toEqual(['カラー が red', 'カラー が blue']);
        expect(f.formEl.findAll('tv-form__issue-item').map(item => item.text)).toEqual(['タグ #a を含む', '次のどれか', 'カラー が red', 'カラー が blue']);

        f.board.set('filter', [{ at: 'form', tone: 'warning', text: '表示されません', list: [{ text: 'タグ #a を含む' }] }]);
        expect(f.formEl.findAll('tv-form__issue-item').map(item => item.text)).toEqual(['タグ #a を含む']);
        f.board.set('filter', []);
        expect(f.formEl.find('tv-form__issue-list')).toBeNull();
    });

    it('says an issue under its field and marks the field of an error', () => {
        const f = form();
        f.board.set('dates', [{ at: 'endDate', tone: 'error', text: '終了日が開始日より前です。' }]);
        expect(f.fields.endDate.message.lines()).toEqual(['error: 終了日が開始日より前です。']);
        expect(f.fields.endDate.input.classes.has('tv-ctrl__text-input--invalid')).toBe(true);
        expect(f.fields.endDate.input.attrs.get('aria-invalid')).toBe('true');
        expect(f.board.has('error', 'endDate')).toBe(true);
    });

    it('replaces only what one source said: the dates set again keep the reserved key', () => {
        const f = form();
        f.board.set('propKey', [{ at: 'propKey', tone: 'error', text: '予約されたキーです。' }]);
        f.board.set('dates', [{ at: 'startDate', tone: 'error', text: '実在しない日付です。' }]);
        f.board.set('dates', []);
        expect(f.fields.propKey.message.lines()).toEqual(['error: 予約されたキーです。']);
        expect(f.fields.propKey.input.classes.has('tv-ctrl__input-wrap--invalid')).toBe(true);
        expect(f.fields.startDate.message.lines()).toEqual([]);
        expect(f.fields.startDate.input.classes.has('tv-ctrl__text-input--invalid')).toBe(false);
        expect(f.fields.startDate.input.attrs.has('aria-invalid')).toBe(false);

        f.board.set('propKey', []);
        expect(f.fields.propKey.message.lines()).toEqual([]);
        expect(f.board.has('error')).toBe(false);
    });

    it('says the same issue of two of a row once, every issue of a source, and marks no field of a warning or an info', () => {
        const f = form();
        const shared = f.fields.endDate.message;
        f.fields.startDate.message = shared;
        f.board.set('rows', [
            { at: 'startDate', tone: 'warning', text: '同じ理由' },
            { at: 'endDate', tone: 'warning', text: '同じ理由' },
            { at: 'endDate', tone: 'info', text: '別の文' },
        ]);
        expect(shared.lines()).toEqual(['warning: 同じ理由', 'info: 別の文']);
        expect(f.fields.endDate.input.classes.has('tv-ctrl__text-input--invalid')).toBe(false);
    });

    it('says an issue of the form, and one of a field that has no place now, in the form\'s place', () => {
        const f = form();
        f.hide('propKey');
        f.board.set('shut', [{ at: 'form', tone: 'warning', text: 'ソースの編集中です。' }]);
        f.board.set('propKey', [{ at: 'propKey', tone: 'error', text: '予約されたキーです。' }]);
        expect(f.formEl.lines()).toEqual(['warning: ソースの編集中です。', 'error: 予約されたキーです。']);
    });

    it('draws again in the slots a field has now, once its row was built anew', () => {
        const f = form();
        f.board.set('propKey', [{ at: 'propKey', tone: 'error', text: '予約されたキーです。' }]);
        const old = f.fields.propKey;
        f.fields.propKey = { input: new FakeEl('tv-ctrl__input-wrap'), message: new FakeEl() };
        f.board.redraw();
        expect(f.fields.propKey.message.lines()).toEqual(['error: 予約されたキーです。']);
        expect(f.fields.propKey.input.classes.has('tv-ctrl__input-wrap--invalid')).toBe(true);
        expect(old.message.lines()).toEqual([]);
    });
});
