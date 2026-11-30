import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { pressKey, showsOnly } from '../../views/sharedUI/PressCommit';
import { IssueBoard, type FormIssue } from '../form/FormIssue';
import type { MoveChoice, MoveShown } from './MovePlan';

/**
 * What the line above the create says, by where it comes from: where the
 * task goes, why a create was refused, and what the task made would not
 * meet of what it was made to meet (a list's conditions).
 */
export type CreateLineSource = 'place' | 'write' | 'filter';

/** The sources whose change shows no hidden line again: they change as the fields are typed in. */
const QUIET: ReadonlySet<string> = new Set(['move', 'filter']);

/**
 * The line above the write of a hub whose host holds something not written
 * yet (a task to create, a move), in the overlay's foot: what pressing the
 * write does, why it cannot be pressed, and why a write was refused. It
 * stands over the row of buttons, so the sentence that keeps the write from
 * being pressed is beside it however the body is scrolled. While the host
 * holds nothing to write, the line is taken out of the foot ({@link offer}),
 * keeping what it says.
 *
 * A button at the row's start ({@link drawToggle}) shows the line or hides
 * it, all of it, errors and warnings too: hidden, the foot is the row alone.
 * The button is named as showing or hiding what the write does, by the
 * write's own label ({@link offer}): "what Create does", "what Move does".
 * The line opens shown each time the hub opens; hiding it is not kept. While
 * it is hidden the button reads as what it would show: a chevron up, or the
 * warning mark in the tone of the worst it hides (an error's red, a
 * warning's colour). Shown, it is a chevron down, whatever the line says,
 * since the line is in sight. Once hidden, the line shows again when what
 * the place or the write says changes (its sentences, their order, or a
 * tone): a create refused, the place read again into an error. What is said
 * again unchanged leaves it hidden.
 *
 * While the host moves the row ({@link showMove}), the line also holds what
 * the move makes of the row's keys as a whole: a row that sets every key's
 * choice at once, "3 properties differ from the destination ○ All current
 * ○ All destination", while any key has a choice, and a sentence of the
 * tags the place adds. Neither shows a hidden line again as it changes,
 * which it does as the destination's note is typed: only the row of every
 * key coming where there was none does.
 *
 * A task made to meet conditions (a list's) is warned of above the create
 * where it would not meet them, and so not be shown there (`'filter'`), the
 * conditions it does not meet listed under the warning, each that the
 * fields can meet a button. It stands beside what the place says, and
 * changes as the fields are typed in: a hidden line does not show again as
 * it or its list changes. A button gone with the focus on it (its condition
 * met) gives the focus to the first button after it, and with none, to the
 * write.
 *
 * The sentences stand in a box of their own inside the line, where the
 * board lays them out (`IssueBoard`); the row of every key stands after the
 * box, out of it. The line itself takes no press.
 */
export class CreateLine {
    private readonly line: HTMLElement;
    /** The line's place among the foot's children, which it is put back at: nothing before it comes or goes. */
    private readonly at: number;
    private readonly says: IssueBoard<never>;
    private readonly all: AllRow;
    private toggle: HTMLButtonElement | null = null;
    private shown = true;
    /** The label of the write the host holds, which the line is of; null while it holds none. */
    private act: string | null = null;
    /** What the place and the write say, as last drawn: a change shows the line again. */
    private said = '';
    /** What each quiet source says as last drawn (the move's tags, what the task would not meet), which is no part of what a change of shows the line again. */
    private readonly quiet = new Map<string, readonly FormIssue<never>[]>();

    /**
     * @param foot the overlay's foot: the line goes there, before the row of buttons.
     * @param chooseAll the user chose `choice` of every key of the move (`HubHost.chooseMove`).
     * @param focusAct put the focus on the write: where it goes once a button of the line that had it is gone with none after it (a condition met), so it is not lost.
     */
    constructor(private readonly foot: HTMLElement, chooseAll: (choice: MoveChoice) => void, focusAct?: () => void) {
        this.at = foot.children.length;
        this.line = foot.createDiv({ cls: 'task-hub__create-line' });
        const texts = this.line.createDiv({ cls: 'tv-form__says task-hub__create-says' });
        this.says = new IssueBoard<never>({ field: () => null, form: texts, ...(focusAct && { gone: focusAct }) });
        this.all = new AllRow(this.line, chooseAll);
        // Out of the foot until the host is told to hold a write (`offer`), its place kept.
        foot.removeChild(this.line);
        this.render();
    }

    /** Put the button that shows or hides the line in `row`, the row of buttons, as its first: what the row's start holds. */
    drawToggle(row: HTMLElement): HTMLElement {
        const button = row.createEl('button', { cls: 'tv-icon-btn task-hub__create-toggle', attr: { type: 'button' } });
        button.addEventListener('click', () => {
            this.shown = !this.shown;
            this.render();
        });
        // It shows or hides the line, and changes no value.
        showsOnly(button);
        this.toggle = button;
        this.render();
        return button;
    }

    /**
     * Say `issues` as what `source` says now, in place of what it said
     * before; a change shows the line, but of a quiet source (what the task
     * would not meet), which changes as the fields are typed in.
     */
    say(source: CreateLineSource, issues: readonly FormIssue<never>[]): void {
        this.set(source, issues);
        this.render();
    }

    /** Hold `issues` as what `source` says now; a change of a source not quiet shows the line. */
    private set(source: string, issues: readonly FormIssue<never>[]): void {
        this.says.set(source, issues);
        if (QUIET.has(source)) {
            // The board keeps these very objects: what a change of shows the line again is read without them.
            this.quiet.set(source, issues);
            return;
        }
        const quiet = [...this.quiet.values()].flat();
        const now = JSON.stringify(this.says.all()
            .filter(issue => !quiet.includes(issue))
            .map(issue => [issue.tone, issue.text]));
        if (now !== this.said) this.shown = true;
        this.said = now;
    }

    /**
     * Draw what the move makes of the row's keys as a whole (`HubHost.moveRows`):
     * the row of every key while any key has a choice, its radio buttons
     * taking a choice as the fields take an edit (`enabled`), and the tags
     * the place adds. None for null (no move, a new note). A hidden line
     * shows again as the row of every key comes where there was none.
     */
    showMove(shown: MoveShown | null, enabled: boolean): void {
        const choices = (shown?.rows ?? []).filter(row => row.type !== 'tag' && row.kind === 'choice').length;
        if (choices > 0 && !this.all.present()) this.shown = true;
        this.all.show(choices, shown?.allChosen ?? { current: false, destination: false }, enabled);
        const added = shown?.added ?? [];
        this.set('move', added.length === 0 ? [] : [{
            at: 'form',
            tone: 'info',
            text: t('modal.hub.move.lineTagsAdded', { tags: added.map(tag => `#${tag}`).join(t('modal.hub.fieldJoin')) }),
        }]);
        this.render();
    }

    /**
     * The label of the write the host holds now, which names the line's
     * button; null, it holds nothing to write, and the line is out of the
     * foot, keeping what it says.
     */
    offer(act: string | null): void {
        if (act === this.act) return;
        const was = this.act;
        this.act = act;
        if (was === null) this.foot.insertBefore(this.line, this.foot.children[this.at] ?? null);
        else if (act === null) this.foot.removeChild(this.line);
        this.render();
    }

    private render(): void {
        // Hidden by its attribute, which the overlay's foot reads to show or not (`OverlayFrame`).
        this.line.hidden = !this.shown || (this.says.all().length === 0 && !this.all.present());
        const button = this.toggle;
        if (!button) return;
        const hidden = this.shown ? null
            : this.says.has('error') ? 'error'
                : this.says.has('warning') ? 'warning'
                    : 'none';
        setIcon(button, hidden === null ? 'chevron-down' : hidden === 'none' ? 'chevron-up' : 'alert-triangle');
        button.toggleClass('is-error', hidden === 'error');
        button.toggleClass('is-warning', hidden === 'warning');
        button.setAttribute('aria-expanded', String(this.shown));
        button.setAttribute('aria-label', t(
            hidden === null ? 'modal.hub.actLine.hide'
                : hidden === 'error' ? 'modal.hub.actLine.showError'
                    : hidden === 'warning' ? 'modal.hub.actLine.showWarning'
                        : 'modal.hub.actLine.show',
            { act: this.act ?? '' },
        ));
    }
}

let groups = 0;

/**
 * The row that sets the choice of every key of a move at once: how many
 * keys have a choice, then "All current" and "All destination", each a
 * radio button in a label holding its word, the two in a box of their own
 * that goes under the count as one where the row is not wide enough. A side is chosen while the
 * move says it is the side of every key (`MoveShown.allChosen`: choosing it
 * changes nothing), so a press on one not chosen always takes a change;
 * neither may be, a tag taken out by its × or keys set apart. Both words read in the
 * text's color however chosen: neither chosen, they still read as what may
 * be pressed. Its radio buttons are keyed (`pressKey`) for a press a commit
 * draws anew, and disabled while the fields are.
 */
class AllRow {
    private readonly el: HTMLElement;
    private readonly count: HTMLElement;
    private readonly radios = {} as Record<MoveChoice, HTMLInputElement>;
    /** Whether each side was last drawn chosen: a press on it chooses nothing. */
    private readonly drawn: Record<MoveChoice, boolean> = { current: false, destination: false };

    constructor(line: HTMLElement, choose: (choice: MoveChoice) => void) {
        this.el = line.createDiv({ cls: 'task-hub__create-all' });
        this.el.setAttribute('role', 'radiogroup');
        this.el.hidden = true;
        this.count = this.el.createSpan({ cls: 'task-hub__create-all-count' });
        const name = `tv-move-all-${++groups}`;
        // The two sides wrap as one, under the count where the row is not wide enough: never one apart from the other.
        const sides = this.el.createDiv({ cls: 'task-hub__create-all-sides' });
        for (const side of ['current', 'destination'] as const) {
            const box = sides.createEl('label', { cls: `task-hub__create-all-side task-hub__create-all-side--${side}` });
            const input = box.createEl('input', { type: 'radio', cls: 'task-hub__move-radio', attr: { name } });
            pressKey(input, `move:all:${side}`);
            // Its click, not its change: see `holdPresses`.
            input.addEventListener('click', () => { if (!this.drawn[side]) choose(side); });
            box.createSpan({ cls: 'task-hub__create-all-word', text: t(`modal.hub.move.all.${side}`) });
            this.radios[side] = input;
        }
    }

    /** Whether the row is drawn: any key of the move has a choice. */
    present(): boolean {
        return !this.el.hidden;
    }

    /**
     * Draw the row for `choices` keys with a choice, none for none, each
     * side chosen as `chosen` says; `enabled`, whether its radio buttons
     * take a choice.
     */
    show(choices: number, chosen: Readonly<Record<MoveChoice, boolean>>, enabled: boolean): void {
        this.el.hidden = choices === 0;
        const count = t('modal.hub.move.all.count', { count: String(choices) });
        this.count.setText(count);
        this.el.setAttribute('aria-label', count);
        for (const side of ['current', 'destination'] as const) {
            const radio = this.radios[side];
            this.drawn[side] = choices > 0 && chosen[side];
            radio.checked = this.drawn[side];
            radio.disabled = !enabled;
            radio.parentElement?.toggleClass('is-chosen', radio.checked);
        }
    }
}
