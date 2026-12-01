import type { Issue } from '../../utils/values/Read';
import { issueWords } from './issueWords';
import { keyOf, pressKey } from '../../views/sharedUI/PressCommit';

/**
 * What a form says of what it holds, and where: an error keeps the
 * form from doing what it is for, a warning is what it can be done in spite
 * of, and an info is what it will do.
 */
export type Tone = 'error' | 'warning' | 'info';

/**
 * One thing a form says: of a field (`F`, the form's names for its fields,
 * such as the hub's `'startDate'`), or of the form as a whole (`'form'`).
 */
export interface FormIssue<F extends string> {
    readonly at: F | 'form';
    readonly tone: Tone;
    readonly text: string;
    /** What the user can do about it, offered as a button after the text (open the line it is on). */
    readonly action?: IssueAction;
    /** What it is made of, listed under its text (the conditions a task does not meet). */
    readonly list?: readonly IssueItem[];
}

/**
 * One item listed under an issue: its text, and the items under it. An
 * item that can be acted on is a button of its text (`press`, told the
 * button pressed, to show a menu under it); `disabled`, it cannot be
 * pressed now (the form shut).
 */
export interface IssueItem {
    readonly text: string;
    /**
     * What the item is, the same for it drawn anew whatever else is drawn
     * with it (a condition's place in its filter), which keeps its button's
     * focus; none, its text is.
     */
    readonly key?: string;
    readonly list?: readonly IssueItem[];
    readonly press?: (button: HTMLElement) => void;
    readonly disabled?: boolean;
}

/** A button an issue offers: its label, and what a click does. */
export interface IssueAction {
    readonly label: string;
    run(): void;
    /** It cannot be pressed now (the form shut); none, it can. */
    readonly disabled?: boolean;
    /**
     * What it does is under way: a press does nothing, and it says so
     * (`aria-disabled`), but it keeps the focus it has, as a disabled
     * button cannot.
     */
    readonly busy?: boolean;
}

/** Where a field's issues go: its control, marked when one is an error, and the line under its row. */
export interface IssueSlot {
    /** The control an error marks (`aria-invalid`, the red border); null when there is none to mark. */
    readonly input: HTMLElement | null;
    readonly message: HTMLElement;
}

/** An issue of a reading (`utils/values`), as the error a form says of the field it was read from. */
export function readIssue<F extends string>(at: F, issue: Issue | null): FormIssue<F>[] {
    return issue ? [{ at, tone: 'error', text: issueWords(issue) }] : [];
}

/**
 * The issues a form holds and where they are shown: the one place a form's
 * errors, warnings and infos are put, each next to what it is of.
 *
 * Issues come from sources (the dates' rules, a field's reading, a write's
 * answer), and each source replaces only its own ({@link set}): a source
 * does not take back what another said, so the hub's date rules no longer
 * clear a reserved key's error, and the other way round.
 *
 * An issue of a field is said under the field's row and, an error, marks
 * its control; one of the form is said where the form puts it (above its
 * buttons, above its tabs, or at its end). A field that has no slot now (a row that is
 * gone) has its issues said with the form's, so none is lost. Whether a
 * field is wrong is read from the errors held ({@link has}), not kept apart.
 *
 * Every issue is drawn anew as any source changes. A button of an issue
 * that had the focus gives it to the button drawn for the same issue
 * (`pressKey`, {@link issueKey}), so the focus is not lost to the page as
 * another source speaks. A button gone with the focus (what it was pressed
 * for done, a condition met) gives it to the first button after it that is
 * drawn still, and with none, to where the one who drew them says
 * (`gone`), so it is not lost either.
 *
 * What an issue is made of (`list`) is listed under its text, in its line,
 * an item that can be acted on a button of its text.
 */
export class IssueBoard<F extends string> {
    private readonly bySource = new Map<string, readonly FormIssue<F>[]>();
    /** What the last drawing touched, to undo before the next. */
    private drawnMessages = new Set<HTMLElement>();
    private drawnInputs = new Set<HTMLElement>();
    /** The buttons the last drawing drew, in order, which a focus on is carried to the next. */
    private drawnButtons: HTMLElement[] = [];

    constructor(private readonly slots: {
        /** Where the field `at` says its issues now; null when it has no place. */
        field(at: F): IssueSlot | null;
        form: HTMLElement;
        /** Put the focus where it goes once the button that had it is gone, and none after it is drawn; none, it is left to fall. */
        gone?(): void;
    }) { }

    /** Put `issues` as what `source` says now, in place of what it said before. */
    set(source: string, issues: readonly FormIssue<F>[]): void {
        const before = this.bySource.get(source) ?? [];
        if (issues.length === 0 && before.length === 0) return;
        if (issues.length === 0) this.bySource.delete(source);
        else this.bySource.set(source, [...issues]);
        this.redraw();
    }

    /** Whether an issue of `tone` is held, of the field `at` or of any. */
    has(tone: Tone, at?: F | 'form'): boolean {
        return this.all().some(issue => issue.tone === tone && (at === undefined || issue.at === at));
    }

    /** Every issue held, in the order their sources first spoke. */
    all(): FormIssue<F>[] {
        return [...this.bySource.values()].flat();
    }

    /**
     * Draw the issues again where their slots are now: after a part of the
     * form was built anew (the hub's properties after a write), so that its
     * new elements show what is still held.
     */
    redraw(): void {
        const active = this.slots.form.ownerDocument?.activeElement as HTMLElement | null | undefined;
        const at = active ? this.drawnButtons.indexOf(active) : -1;
        // The focused button's key, then those after it: where the focus goes, the first drawn again.
        const carried = at < 0 ? [] : this.drawnButtons.slice(at).map(keyOf);
        for (const el of this.drawnMessages) el.empty();
        for (const el of this.drawnInputs) mark(el, false);
        const messages = new Map<HTMLElement, FormIssue<F>[]>();
        const inputs = new Set<HTMLElement>();

        for (const issue of this.all()) {
            const slot = issue.at === 'form' ? null : this.slots.field(issue.at);
            const message = slot?.message ?? this.slots.form;
            const said = messages.get(message) ?? [];
            // The same sentence once in one place (two fields of one row may say it).
            if (!said.some(one => one.tone === issue.tone && one.text === issue.text)) said.push(issue);
            messages.set(message, said);
            if (issue.tone === 'error' && slot?.input) inputs.add(slot.input);
        }

        const buttons: HTMLElement[] = [];
        for (const [el, issues] of messages) {
            for (const issue of issues) {
                const line = el.createDiv({ cls: `tv-form__${issue.tone}`, text: issue.text });
                const key = issueKey(issue);
                if (issue.action) buttons.push(drawAction(line, issue.action, key));
                if (issue.list && issue.list.length > 0) drawList(line, issue.list, key, buttons, new Set());
            }
        }
        for (const el of inputs) mark(el, true);
        this.drawnMessages = new Set(messages.keys());
        this.drawnInputs = inputs;
        this.drawnButtons = buttons;
        if (carried.length === 0) return;
        const to = carried.map(key => buttons.find(button => keyOf(button) === key)).find(button => button !== undefined);
        if (to) to.focus();
        else this.slots.gone?.();
    }
}

/** An issue's button, after its text, keyed by the issue (`pressKey`, {@link issueKey}): the issues are drawn anew as any of them changes. */
function drawAction(line: HTMLElement, action: IssueAction, key: string): HTMLElement {
    const button = line.createEl('button', { cls: 'tv-form__issue-action', text: action.label, attr: { type: 'button' } });
    pressKey(button, key);
    button.disabled = action.disabled === true;
    if (action.busy) button.setAttribute('aria-disabled', 'true');
    button.addEventListener('click', () => {
        if (!action.busy) action.run();
    });
    return button;
}

/**
 * The items under an issue's text, a list in its line, an item's own items a
 * list in it. An item pressed is a button of its text, put in `buttons` in
 * the order drawn, keyed by the issue (`issue`) and the item's own key, or
 * its text, the same for the same item drawn anew: not by the items it is
 * under, which come and go as others are met. Two of one key are told apart
 * by their order (`keys`, those drawn already).
 */
function drawList(line: HTMLElement, items: readonly IssueItem[], issue: string, buttons: HTMLElement[], keys: Set<string>): void {
    const list = line.createEl('ul', { cls: 'tv-form__issue-list' });
    for (const item of items) {
        const li = list.createEl('li', { cls: 'tv-form__issue-item', ...(!item.press && { text: item.text }) });
        if (item.press) {
            const own = `${issue}/${item.key ?? item.text}`;
            let key = own;
            for (let n = 2; keys.has(key); n++) key = `${own}#${n}`;
            keys.add(key);
            buttons.push(drawPress(li, item, key));
        }
        if (item.list && item.list.length > 0) drawList(li, item.list, issue, buttons, keys);
    }
}

/** An item's text as a button that acts on it: pressed, it is told the button. */
function drawPress(li: HTMLElement, item: IssueItem, key: string): HTMLElement {
    const button = li.createEl('button', { cls: 'tv-form__issue-press', text: item.text, attr: { type: 'button' } });
    pressKey(button, key);
    button.disabled = item.disabled === true;
    button.addEventListener('click', () => item.press?.(button));
    return button;
}

/** The key of the button `issue` offers (`pressKey`): the same for the same issue drawn anew. */
export function issueKey(issue: FormIssue<string>): string {
    return `issue:${String(issue.at)}:${issue.text}`;
}

/** An error's mark on a control: the red border of a text input, or of a box that holds one. */
function mark(el: HTMLElement, wrong: boolean): void {
    const cls = el.classList.contains('tv-ctrl__input-wrap') ? 'tv-ctrl__input-wrap--invalid' : 'tv-ctrl__text-input--invalid';
    el.classList.toggle(cls, wrong);
    if (wrong) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
}
