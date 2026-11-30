import { Notice, setIcon, type App } from 'obsidian';
import { t } from '../../i18n';
import type { SubtreeFrame } from '../../services/persistence/utils/SubtreeFrame';
import { editorOn, type DraftEditor, type EditorOnHooks } from '../form/source/SourceEditor';
import { FormActions } from '../form/FormActions';
import { IssueBoard } from '../form/FormIssue';
import { bringIntoView } from '../../views/sharedUI/BodySight';
import { takesTyped } from '../../views/sharedUI/PressCommit';
import type { SourceSurface, SourceViewState } from './TaskHubSource';
import type { SourceSlots } from './TaskHubPanel';

/**
 * What the view's controls do: the switch's (`TaskHubSource`), and, where
 * the hub has a seat with a row of buttons (`SourceApply`), that seat's
 * ({@link SourceFootActions}).
 */
export interface SourceViewActions {
    enter(): void;
    /** The switch back to the card. */
    back(): void;
    /** The draft as the file's lines, to copy; null when none is open. */
    draftText(): string | null;
    /** The seat with a row of buttons; left out where no seat of the hub has one, and none is drawn. */
    foot?: SourceFootActions;
}

/**
 * What the row of buttons under the editor and the lost row's discard do,
 * of the seat that has them, shown only while the seat's answer says so
 * (`SeatView.foot`, `SeatView.lost`).
 */
export interface SourceFootActions {
    /** Cancel, apply, and the answers of the seat's question. */
    cancel(): void;
    apply(): void;
    discard(): void;
    keep(): void;
}

/**
 * The hub's source mode as it looks: the switch between the form and the
 * source on the title's line, why the source cannot open above the card,
 * and, in the source, the editor with one row of controls under it, why the
 * last apply wrote nothing, and what is left once the row is lost. It draws
 * what the switch's state and its seat's answer say (`SourceViewState`,
 * `SeatView`) and does nothing of its own.
 *
 * The switch is two icon buttons, the one shown marked active: the form by
 * the pencil and the source by the code icon, the icons Obsidian's status bar
 * tells Live Preview and the source mode by. Their names are their labels
 * and tooltips (`aria-label`). Why the source cannot open is the source
 * button's tooltip, and a line of its own above the card while there is a
 * reason: the line takes no room otherwise.
 *
 * The switch stands on the title's line, which does not scroll, so it is
 * pressed with the body scrolled wherever the user left it. Whichever of
 * the card and the source it shows is brought into the body's sight as the
 * two are swapped, and the source again when the switch back leaves it
 * open (a text that does not take, said under the editor): scrolled no
 * further than to show it whole, or, taller than the body, its top at the
 * body's top (`bringIntoView`). It is done as they are drawn, before
 * the editor takes the focus, so a keyboard rising for the editor moves
 * the body from there (`KeyboardRoom`).
 *
 * The row of controls is cancel and apply at its end (`FormActions`), which
 * asks whether to throw the draft away as every form's row does, shown while
 * the seat has a row (`SeatView.foot`). It stands in the overlay's foot
 * (`OverlayFrame`), after the form's row, which shows on a row only while it
 * asks. A hub whose seats have no row of buttons (`SourceViewActions.foot`
 * left out) has no row of controls, nor a discard on the lost row.
 */
export class TaskHubSourceView implements SourceSurface {
    private readonly viewBtn: HTMLButtonElement;
    private readonly sourceBtn: HTMLButtonElement;
    private readonly shutEl: HTMLElement;
    private readonly pane: HTMLElement;
    private readonly editorHost: HTMLElement;
    private readonly messageEl: HTMLElement;
    /** Why the last apply wrote nothing, said under the editor. */
    private readonly issues: IssueBoard<never>;
    private readonly lostEl: HTMLElement;
    private readonly lostWhy: HTMLElement;
    /** The lost row's discard; none without a seat with a row of buttons. */
    private readonly lostDiscardBtn: HTMLButtonElement | null = null;
    /** The row of controls, and where it stands, in the overlay's foot (hidden while the card shows); none without a seat with a row of buttons. */
    private readonly foot: { host: HTMLElement; actions: FormActions } | null = null;

    private readonly card: HTMLElement;
    /** The overlay's body, which scrolls: the card and the source's place stand in it. */
    private readonly body: HTMLElement;
    /** Whether the source shows in the card's place, as last drawn. */
    private sourceShown = false;

    /** Built in the panel's slots (`SourceSlots`): the switch, why it cannot open, the card, the source's place, the foot and the body. */
    constructor(
        private readonly app: App,
        slots: SourceSlots,
        actions: SourceViewActions,
    ) {
        const { toggle, card, pane: paneHost, foot } = slots;
        this.card = card;
        this.body = slots.body;
        this.shutEl = slots.shut;
        this.shutEl.addClass('task-hub__mode-shut');
        toggle.addClass('task-hub__mode-toggle', 'tv-ctrl__segments');
        this.viewBtn = modeButton(toggle, 'edit-3', t('modal.hub.source.view'));
        this.sourceBtn = modeButton(toggle, 'code-2', t('modal.hub.source.source'));
        this.viewBtn.addEventListener('click', () => {
            actions.back();
            // Not gone back, the source stays with why said under it.
            if (this.sourceShown) bringIntoView(this.body, this.pane);
        });
        this.sourceBtn.addEventListener('click', () => actions.enter());

        this.pane = paneHost;
        this.pane.addClass('task-hub__source-pane');
        this.editorHost = this.pane.createDiv({ cls: 'task-hub__source-editor' });
        this.messageEl = this.pane.createDiv({ cls: 'task-hub__source-message tv-form__says' });
        this.issues = new IssueBoard<never>({ field: () => null, form: this.messageEl });

        this.lostEl = this.pane.createDiv({ cls: 'task-hub__source-lost' });
        this.lostWhy = this.lostEl.createSpan();
        const copyBtn = this.lostEl.createEl('button', { text: t('modal.hub.source.copy'), attr: { type: 'button' } });
        copyBtn.addEventListener('click', () => {
            const text = actions.draftText();
            if (text === null) return;
            void navigator.clipboard.writeText(text).then(
                () => new Notice(t('modal.hub.source.copied')),
                () => new Notice(t('modal.hub.source.copyFailed')),
            );
        });
        const seat = actions.foot;
        if (!seat) return;
        this.lostDiscardBtn = this.lostEl.createEl('button', { cls: 'mod-warning', text: t('modal.draft.discard'), attr: { type: 'button' } });
        this.lostDiscardBtn.addEventListener('click', () => seat.discard());

        const host = foot.createDiv({ cls: 'task-hub__source-actions' });
        this.foot = {
            host,
            actions: new FormActions(host, {
                cancel: { run: () => seat.cancel() },
                actions: [{ label: t('modal.hub.source.apply'), busyLabel: t('modal.hub.source.applying'), tone: 'cta', run: () => seat.apply() }],
                ask: { discardLabel: t('modal.draft.discard'), keepLabel: t('modal.draft.keep'), discard: () => seat.discard(), keep: () => seat.keep() },
            }),
        };
    }

    openEditor(frame: SubtreeFrame, hooks: EditorOnHooks): DraftEditor {
        return editorOn(this.editorHost, frame, this.app, hooks);
    }

    render(state: SourceViewState): void {
        const seat = state.seat;
        const open = seat !== null;
        const busy = seat?.busy ?? false;
        const asking = seat?.asking ?? false;
        this.viewBtn.toggleClass('is-active', !open);
        this.sourceBtn.toggleClass('is-active', open);
        this.viewBtn.disabled = busy || asking;
        this.sourceBtn.disabled = state.phase !== 'view' || state.shut !== null || state.held;
        this.sourceBtn.title = state.shut ?? '';
        this.shutEl.setText(state.shut ?? '');
        this.shutEl.toggle(state.shut !== null);

        this.card.toggle(!open);
        this.pane.toggle(open);
        this.issues.set('apply', state.issues);
        this.messageEl.toggle(open);
        this.pane.toggleClass('tv-source-drafts--asking', asking);
        this.lostEl.toggle(seat?.lost != null);
        this.lostWhy.setText(seat?.lost?.why ?? '');
        this.lostDiscardBtn?.toggle(seat?.lost?.discard ?? false);
        this.renderFoot(state, open, busy, asking);

        if (open !== this.sourceShown) {
            this.sourceShown = open;
            bringIntoView(this.body, open ? this.pane : this.card);
        }
    }

    /** The row of controls, as the seat's answer says (`SeatView.foot`); nothing without one. */
    private renderFoot(state: SourceViewState, open: boolean, busy: boolean, asking: boolean): void {
        if (!this.foot) return;
        const { host, actions } = this.foot;
        const seat = state.seat;
        actions.render({
            busy,
            ctaEnabled: open && !busy,
            ask: asking ? t('modal.draft.discardAsk') : null,
        });
        actions.cancelButton.disabled = !asking && (!open || busy);
        // Asked, the apply stays offered: applying withdraws the question.
        actions.showAct(seat?.foot?.act ?? false);
        // Hidden by its attribute, which the overlay's foot reads to show or not (`OverlayFrame`).
        host.hidden = !seat?.foot;
    }

    /** Asked, first or again: back takes the focus, where cancel was. */
    asked(): void {
        this.foot?.actions.focusKeep();
    }
}

/** A button of the switch: its icon, and its label as its name and tooltip. */
function modeButton(toggle: HTMLElement, icon: string, label: string): HTMLButtonElement {
    const btn = toggle.createEl('button', { cls: 'task-hub__mode-button', attr: { type: 'button', 'aria-label': label } });
    setIcon(btn, icon);
    // The source opens by saving what is typed in the form (`SourceSeat.open`).
    takesTyped(btn);
    return btn;
}
