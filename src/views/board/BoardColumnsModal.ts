import { setIcon, type App } from 'obsidian';
import { t } from '../../i18n';
import type { BoardConfig, TaskViewerSettings } from '../../types';
import { boardFieldDef } from '../../services/board/BoardFields';
import { boardChoices, laneKey, withColumnAt, withLook, withoutColumn, withValueName, type BoardChoice, type BoardLaneId } from '../../services/board/BoardColumns';
import { OverlayShell } from '../sharedUI/OverlayShell';
import { reorderByHandle } from '../sharedUI/HandleReorder';
import type { BoardHost } from './KanbanBoard';

/**
 * The settings of a board's columns, in a dialog: a row for each value the
 * board may make a column of (`boardChoices`), named as its column is, then
 * the other column, then whether a card names its value.
 *
 * - A row's checkbox makes its value a column, put after the columns, or
 *   takes the column out, its tasks going to the other column
 * - A column's row is dragged by its handle to another place among the
 *   columns, or moved a place by Alt+Up and Alt+Down on its checkbox; a
 *   value that is no column has no order to keep, and no handle
 * - A column's eye hides it or shows it again; the other column has its eye
 *   alone
 *
 * Each change is an edit of `BoardColumns` of the board the host holds at
 * that moment, written at once through the host, as a column's ⋯ menu
 * writes; there is no button to save. Opened and closed with nothing
 * changed, it writes nothing, so a board no one changed still follows the
 * settings.
 *
 * The rows show the board the host holds and the settings as they are now:
 * the board draws them anew each time it is drawn (`redraw`), after a
 * change written here and after one made elsewhere (the settings' list of
 * statuses) alike, the focus kept on the control it was on. A control reads
 * the board the host holds when it is used, not the one it was drawn from.
 */
export class BoardColumnsModal {
    private readonly overlay = new OverlayShell();
    private bodyEl: HTMLElement | null = null;
    /** Aborts as the rows are drawn anew: their listeners, and a drag under way, end. */
    private rows: AbortController | null = null;

    constructor(
        private readonly app: App,
        private readonly settings: () => TaskViewerSettings,
        private readonly host: BoardHost,
    ) { }

    open(): void {
        if (this.overlay.isOpen()) return;
        this.overlay.open({
            mode: 'centered',
            panelClass: 'tv-overlay__panel--dialog board-columns',
            keymap: this.app.keymap,
            build: (bodyEl, frame) => {
                frame.head.createEl('h2', { text: t('kanban.columnSettings'), cls: 'tv-form__title' });
                this.bodyEl = bodyEl;
                this.render();
            },
            onClose: () => {
                this.rows?.abort();
                this.rows = null;
                this.bodyEl = null;
            },
        });
    }

    close(): void {
        this.overlay.close();
    }

    /** Draw the rows anew from the host's board and the settings, while the dialog is open. */
    redraw(): void {
        this.render();
    }

    /** Write `next` through the host, which draws the board, and the rows with it. */
    private write(next: BoardConfig): void {
        this.host.writeBoard(next);
    }

    private render(): void {
        const body = this.bodyEl;
        if (!body) return;
        const focused = body.ownerDocument.activeElement;
        const focusKey = focused instanceof HTMLElement && body.contains(focused) ? focused.dataset.focusKey : undefined;
        this.rows?.abort();
        const rows = new AbortController();
        this.rows = rows;
        body.empty();

        const board = this.host.board();
        const settings = this.settings();
        const def = boardFieldDef(board.field);
        const choices = boardChoices(board, settings);

        const columns = body.createDiv('board-columns__list');
        const others = body.createDiv('board-columns__list');
        for (const choice of choices) {
            const row = (choice.column ? columns : others).createDiv('board-columns__row');
            row.dataset.boardValue = choice.value;
            const name = def.name(choice.value, settings);
            this.drawHandle(row, columns, choice, name, rows.signal);
            const label = row.createEl('label', { cls: 'board-columns__label' });
            const check = label.createEl('input', { type: 'checkbox', cls: 'board-columns__check' });
            check.checked = !!choice.column;
            check.dataset.focusKey = `check:${laneKey({ kind: 'value', value: choice.value })}`;
            check.addEventListener('change', () => {
                const now = this.host.board();
                this.write(check.checked
                    ? withColumnAt(now, { value: choice.value }, now.columns.length)
                    : withoutColumn(now, choice.value));
            }, { signal: rows.signal });
            // Alt+Up and Alt+Down move a column a place, as the hub's list moves an item.
            if (choice.column) {
                check.addEventListener('keydown', (e: KeyboardEvent) => {
                    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                    const { columns: now } = this.host.board();
                    const to = now.findIndex(c => c.value === choice.value) + (e.key === 'ArrowUp' ? -1 : 1);
                    if (to < 0 || to >= now.length) return;
                    e.preventDefault();
                    this.move(choice.value, to);
                }, { signal: rows.signal });
            }
            label.createSpan({ cls: 'board-columns__name', text: name });
            // A value that is no column has nothing to hide.
            if (choice.column) this.drawEye(row, { kind: 'value', value: choice.value }, name, !!choice.column.hidden, rows.signal);
        }

        body.createEl('hr', { cls: 'board-columns__rule' });
        const other = body.createDiv('board-columns__row board-columns__row--other');
        other.dataset.boardOther = '';
        // The other column is always last and always on the board: no handle and no checkbox, their room kept.
        other.createSpan('board-columns__handle is-placeholder');
        const otherLabel = other.createDiv('board-columns__label');
        otherLabel.createEl('input', { type: 'checkbox', cls: 'board-columns__check is-placeholder', attr: { tabindex: '-1', 'aria-hidden': 'true' } });
        otherLabel.createSpan({ cls: 'board-columns__name', text: t('kanban.other') });
        this.drawEye(other, { kind: 'other' }, t('kanban.other'), !!board.other.hidden, rows.signal);

        const valueName = body.createEl('label', { cls: 'board-columns__value-name' });
        const show = valueName.createEl('input', { type: 'checkbox' });
        show.checked = board.showValueName;
        show.dataset.focusKey = 'value-name';
        show.addEventListener('change', () => this.write(withValueName(this.host.board(), show.checked)), { signal: rows.signal });
        valueName.createSpan({ text: t('kanban.showValueName') });

        // A control gone with its row (the column of a value the settings no
        // longer name, taken out) leaves the focus on the panel, where an
        // overlay puts it when what it names is not there.
        if (focusKey) (body.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`) ?? this.overlay.getPanel())?.focus({ preventScroll: true });
    }

    /** A column's handle, dragged among the columns' rows; a value that is no column keeps the handle's room. */
    private drawHandle(row: HTMLElement, columns: HTMLElement, choice: BoardChoice, name: string, signal: AbortSignal): void {
        const handle = row.createSpan('board-columns__handle');
        setIcon(handle, 'grip-vertical');
        const { column } = choice;
        if (!column) {
            handle.addClass('is-placeholder');
            return;
        }
        handle.setAttribute('aria-label', t('kanban.moveColumn', { name }));
        reorderByHandle(handle, row, columns, {
            from: columns.children.length - 1,
            moved: (_, to) => this.move(column.value, to),
            signal,
        });
    }

    /** Move the column of `value` to `to` among the columns, its look kept. */
    private move(value: string, to: number): void {
        const now = this.host.board();
        const column = now.columns.find(c => c.value === value);
        if (column) this.write(withColumnAt(now, column, to));
    }

    /** The eye of the column `id`, named `name`: open while it shows, struck through while it is hidden; a press turns it. */
    private drawEye(row: HTMLElement, id: BoardLaneId, name: string, hidden: boolean, signal: AbortSignal): void {
        row.toggleClass('is-hidden', hidden);
        const eye = row.createEl('button', { cls: 'tv-icon-btn board-columns__eye' });
        setIcon(eye.createSpan(), hidden ? 'eye-off' : 'eye');
        eye.setAttribute('aria-label', t(hidden ? 'kanban.showColumnNamed' : 'kanban.hideColumnNamed', { name }));
        eye.dataset.focusKey = `eye:${laneKey(id)}`;
        eye.addEventListener('click', () => {
            const now = this.host.board();
            const look = id.kind === 'other' ? now.other : now.columns.find(c => c.value === id.value);
            if (look) this.write(withLook(now, id, { hidden: look.hidden ? undefined : true }));
        }, { signal });
    }
}
