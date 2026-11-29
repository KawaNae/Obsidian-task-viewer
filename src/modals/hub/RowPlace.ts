import { setIcon, type App } from 'obsidian';
import { t } from '../../i18n';
import type { FieldFocus } from '../../utils/FieldFocus';
import { placeFocus } from '../../views/sharedUI/FocusPlacement';
import { takesTyped } from '../../views/sharedUI/PressCommit';
import { SendCandidates } from '../noteops/SendCandidates';
import type { SendViewState } from '../noteops/SendDialog';
import type { PlaceFieldsHost } from '../place/PlaceFields';
import { PlacePane } from '../place/PlacePane';
import { PlaceShown, type ShownPlace } from '../place/PlaceShown';
import type { HubPlace } from './HubHost';
import type { MoveStart, MoveView, RowMove } from './RowMove';

/** What the place asks of a move the hub is in: what its fields open with, whom they tell what they name, and what it draws. */
export type PlaceMove = Pick<RowMove, 'initial' | 'check' | 'submit' | 'show'> & PlaceFieldsHost;

/** What the place of a row reads, and what it asks, of the hub's host (`RowHost`). */
export interface RowPlaceHost {
    /** Where the row stands, as a place shown with no field. */
    shown(): ShownPlace | null;
    /** The move the hub is in now; null while it writes each change as it comes. */
    moving(): PlaceMove | null;
    /** Begin a move of the row, its fields opened on where it stands now. */
    beginMove(start: MoveStart): Promise<void>;
}

/**
 * Where a row stands, as a group of the hub's basic tab, and where it goes
 * while the hub moves it. Out of a move it is the place shown with no field
 * (`PlaceShown`), with a button at the end of the note's row that begins a
 * move, named as the card menu's item that moves the row; a hub on a row
 * read only has no button. In a move its group is the place's fields
 * (`PlacePane`), which tell the move what they name, and after them the
 * values offered (`SendCandidates`): drawn as the move's send says
 * (`MoveView`), what is said of the note and the heading under the fields,
 * an Enter in them the move's write. The parent's row is not there, since a
 * move takes the row from under its parent. What the send says of the move
 * as a whole is the host's to say, above the write.
 *
 * Which of the two it is, it reads from the host each time it is refreshed.
 * Coming out of a move, the focus goes to the button. Going into one, the
 * focus is not put here: the form's row of buttons and what is said above
 * [Move] are drawn after the place, and shrink the body, so the host puts
 * it once all of it is drawn (`HubForm.focusPlace`), on the field
 * {@link focus} answers.
 */
export class RowPlace implements HubPlace, MoveView {
    private readonly shown: PlaceShown;
    /** The button that begins a move; null on a row read only. */
    private readonly moveButton: HTMLButtonElement | null;
    /** The move's fields and the values it offers, while the hub is in one. */
    private editing: { move: PlaceMove; pane: PlacePane; candidates: SendCandidates } | null = null;
    private enabled = true;

    /** Build the group at the end of `parent`, the form's basic tab; with a button to move the row when it is `movable`. */
    constructor(private readonly app: App, parent: HTMLElement, private readonly host: RowPlaceHost, movable: boolean) {
        this.shown = new PlaceShown(parent, () => host.shown());
        this.moveButton = movable ? this.buildMoveButton() : null;
    }

    private buildMoveButton(): HTMLButtonElement {
        const button = this.shown.noteRow.createEl('button', {
            cls: 'tv-icon-btn task-hub__move',
            attr: { type: 'button', 'aria-label': t('menu.sendToNote') },
        });
        setIcon(button, 'pencil');
        button.addEventListener('click', () => { void this.host.beginMove('here'); });
        // The move begins by saving what is typed (`RowHost.beginMove`).
        takesTyped(button);
        return button;
    }

    /** In a move, the field the first error is said under, else the note; none out of one. */
    focus(): FieldFocus<HTMLElement> | null {
        return this.editing?.pane.focus() ?? null;
    }

    setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        if (this.moveButton) this.moveButton.disabled = !enabled;
        this.editing?.pane.setEnabled(enabled);
    }

    refresh(): void {
        const move = this.host.moving();
        if (move !== (this.editing?.move ?? null)) {
            if (this.editing) this.leave();
            if (move) this.enter(move);
        }
        if (!this.editing) this.shown.refresh();
    }

    /**
     * The move's send as it is now: the note's headings and what is said of
     * the note and the heading, under the fields, and the values offered.
     * What is of the move as a whole the host says above the write.
     */
    render(state: SendViewState): void {
        const editing = this.editing;
        if (!editing) return;
        const ofFields = state.issues.filter(issue => issue.at === 'note' || issue.at === 'heading')
            .map(issue => ({ ...issue, at: issue.at as 'note' | 'heading' }));
        editing.pane.render({ headings: state.headings, issues: ofFields });
        editing.candidates.render(state.candidates);
    }

    /** Have the move's fields read what they hold again. */
    readAgain(): void {
        this.editing?.pane.readAgain();
    }

    /** The shown place gives way to the move's fields, which read what they open on. */
    private enter(move: PlaceMove): void {
        const parent = this.shown.el.parentElement!;
        const pane = new PlacePane(this.app, parent, {
            initial: move.initial,
            host: move,
            says: 'host',
            onEnter: () => move.submit(),
        });
        this.shown.el.replaceWith(pane.el);
        const candidates = new SendCandidates(parent, pane.el, (key, checked) => move.check(key, checked));
        this.editing = { move, pane, candidates };
        pane.setEnabled(this.enabled);
        move.show(this);
    }

    /** The move's fields give way to the shown place again, the focus on the button. */
    private leave(): void {
        const editing = this.editing!;
        this.editing = null;
        editing.move.show(null);
        editing.pane.dispose();
        editing.pane.el.replaceWith(this.shown.el);
        editing.candidates.remove();
        if (this.moveButton) placeFocus({ to: this.moveButton });
    }

    dispose(): void {
        this.editing?.move.show(null);
        this.editing?.pane.dispose();
    }
}
