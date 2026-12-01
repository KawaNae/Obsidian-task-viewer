/**
 * A board: the tasks its host hands it, in columns side by side, one value
 * of a field each, and the other column last (`BoardColumns`). It is a part
 * a view draws where it wants it, as a saved list is: it holds no frame, no
 * toolbar and no state, and is handed its board and its filter by its host
 * (`BoardHost`), which writes a board it hands back and draws it again.
 *
 * Each column scrolls down by itself under its header, and the board
 * scrolls across. The board is made anew at each draw, the cards kept by
 * their key, so it reads its scroll before the host empties it
 * (`beforeEmpty`) and puts it back once drawn.
 *
 * A card is moved to another column by the handle down its right edge
 * (`placeMoveHandle`), which writes the column's value to the task
 * (`listenForDrags`). A task is made in a column by the "+" of its header,
 * as a list's "+" makes one (`createIn`).
 */

import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import type { BoardConfig, Task } from '../../types';
import type { PluginContext } from '../../PluginContext';
import type { TaskReadService } from '../../services/data/TaskReadService';
import type { FilterState } from '../../services/filter/FilterTypes';
import { createEmptySortState, hasSortRules } from '../../services/sort/SortTypes';
import { boardFieldDef } from '../../services/board/BoardFields';
import { boardLanes, boardTopRight, laneDraft, withLook, withoutColumn, type BoardLane } from '../../services/board/BoardColumns';
import { createToMeet } from '../sharedLogic/CreateToMeet';
import type { TaskCardRenderer, TopRightSpec } from '../taskcard/TaskCardRenderer';
import { SortMenuComponent } from '../customMenus/SortMenuComponent';
import { TaskPagingController } from '../sharedUI/TaskPagingController';
import { PixelScrollRestorer } from '../sharedUI/PixelScrollRestorer';
import { drawCardBatch, type CardBatchSpec } from '../sharedUI/CardBatch';
import type { CardReconciler } from '../sharedUI/CardReconciler';
import { HandleRenderer } from '../sharedUI/handles/HandleRenderer';
import { DragHandler } from '../../interaction/drag/DragHandler';
import type { BoardDragContext } from '../../interaction/drag/board/BoardDragContext';
import { BoardDragRouter } from '../../interaction/drag/board/BoardDragRouter';
import { BoardColumnsModal } from './BoardColumnsModal';
import { BOARD_COLUMN_BODY_CLASS, BOARD_COLUMN_CLASS, markColumn } from './BoardColumnMark';

/** What the board reads and draws with. */
export interface BoardDeps {
    plugin: PluginContext;
    readService: TaskReadService;
    taskRenderer: TaskCardRenderer;
}

/** Where the board is: what it shows, and where a change of it goes. */
export interface BoardHost {
    /** The board drawn (`resolveBoard`). */
    board(): BoardConfig;
    /** The tasks the board is handed: those this filter passes. */
    filter(): FilterState | undefined;
    /** Write `next`, the board changed; the host draws it again. */
    writeBoard(next: BoardConfig): void;
}

/**
 * The place of every card of a board (`CardKey.scope`). A task is in one
 * column of a board at most, so one place is enough, and a card that goes
 * to another column keeps what it had opened.
 */
export const BOARD_CARD_SCOPE = 'kb';

/** The handle a board's card is moved by to another column: a strip down its right edge. */
const MOVE_HANDLE = 'task-card__handle--move-right';

/**
 * The board's widths, in px: a column at its narrowest, which grows to
 * share the room the board has past it, the gap between two columns, and
 * the board's padding. The stylesheet lays the board out by them, set on
 * the board as custom properties at each draw, and the board says by them
 * how wide it needs to be (`minWidth`).
 */
const COLUMN_PX = 250;
const GAP_PX = 8;
const PADDING_PX = 8;

/**
 * Give `card` the handle it is moved by, always shown, or take it away for a
 * read-only task, which nothing may write. A card is kept across draws, and
 * the task it shows may have become read-only, or stopped being so, since.
 */
export function placeMoveHandle(card: HTMLElement, task: Task): void {
    const handle = card.querySelector(`:scope > .${MOVE_HANDLE}`);
    if (task.isReadOnly) handle?.remove();
    else if (!handle) HandleRenderer.createMove(card, 'right');
}

/**
 * A button of a column's header, told from the other by `role`. The icon in
 * a span: WebKit does not paint an SVG that is an immediate child of an
 * inline-flex button.
 */
function headerButton(header: HTMLElement, role: 'create' | 'more', icon: string): HTMLElement {
    const btn = header.createEl('button', { cls: `tv-icon-btn kanban-board__column-btn kanban-board__column-${role}` });
    setIcon(btn.createSpan(), icon);
    return btn;
}

export class KanbanBoard {
    private readonly paging: TaskPagingController;
    private readonly sortMenu: SortMenuComponent;
    private readonly columnSettings: BoardColumnsModal;
    /** The board's element as last drawn. */
    private root: HTMLElement | null = null;
    /** The body of each column as last drawn, by the column's key. */
    private readonly bodies = new Map<string, HTMLElement>();
    private readonly boardScroll: PixelScrollRestorer;
    /** The scroll of each column shown, by its key. */
    private readonly columnScrolls = new Map<string, PixelScrollRestorer>();
    /** The drag of a card to another column, once the board listens for it (`listenForDrags`). */
    private drags: DragHandler<BoardDragContext> | null = null;
    /** What is called once the board is drawn (`onDrawn`). */
    private readonly drawnListeners = new Set<() => void>();

    constructor(
        private readonly deps: BoardDeps,
        private readonly host: BoardHost,
    ) {
        this.paging = new TaskPagingController(() => deps.plugin.settings.pinnedListPageSize);
        this.sortMenu = new SortMenuComponent(deps.plugin.app.keymap);
        this.columnSettings = new BoardColumnsModal(deps.plugin.app, () => deps.plugin.settings, host);
        this.boardScroll = new PixelScrollRestorer(() => this.root, { axis: 'both' });
    }

    /** Read the scroll of the board and of its columns, before the element they are in is emptied. */
    beforeEmpty(): void {
        this.boardScroll.save();
        for (const scroll of this.columnScrolls.values()) scroll.save();
    }

    /** Draw the board at the end of `container`, taking the cards `reconciler` kept. */
    draw(container: HTMLElement, reconciler: CardReconciler): void {
        const board = this.host.board();
        const lanes = boardLanes(board, this.host.filter());
        const keys = new Set(lanes.map(lane => lane.key));
        this.paging.pruneRemovedLists(keys);
        this.keepScrollsOf(keys);

        const root = container.createDiv('kanban-board');
        root.setCssProps({
            '--kanban-board-column-width': `${COLUMN_PX}px`,
            '--kanban-board-gap': `${GAP_PX}px`,
            '--kanban-board-padding': `${PADDING_PX}px`,
        });
        this.root = root;
        this.bodies.clear();
        const spec: CardBatchSpec = {
            renderer: this.deps.taskRenderer,
            settings: this.deps.plugin.settings,
            scope: BOARD_CARD_SCOPE,
            topRight: this.topRightOf(board),
            decorate: placeMoveHandle,
        };
        for (const lane of lanes) {
            const tasks = this.deps.readService.getFilteredTasks(lane.query.filter, lane.query.sort);
            // The other column shows when it holds a task.
            if (lane.id.kind === 'other' && tasks.length === 0) continue;
            const body = this.drawColumn(root, board, lane, tasks.length);
            this.bodies.set(lane.key, body);
            this.paging.render(body, tasks, lane.key, reconciler, (el, batch, kept) => drawCardBatch(el, batch, spec, kept));
        }

        this.boardScroll.restore();
        for (const scroll of this.columnScrolls.values()) scroll.restore();
        // The column settings, while open, show the board as it is drawn.
        this.columnSettings.redraw();
        for (const listener of [...this.drawnListeners]) listener();
    }

    /**
     * How wide the board needs to be to show its columns side by side at
     * their narrowest, without scrolling across: each column the board shows,
     * the other column counted while it is not hidden, though it is drawn
     * only while it holds a task. The width is thus the board's columns'
     * alone, and no task moved in or out of the other column changes it.
     */
    minWidth(): number {
        const columns = boardLanes(this.host.board(), this.host.filter()).length;
        return columns * COLUMN_PX + Math.max(0, columns - 1) * GAP_PX + 2 * PADDING_PX;
    }

    /** Call `listener` each time the board is drawn, until the function given back is called. */
    onDrawn(listener: () => void): () => void {
        this.drawnListeners.add(listener);
        return () => this.drawnListeners.delete(listener);
    }

    /** Open the settings of the board's columns (`BoardColumnsModal`). */
    openColumnSettings(): void {
        this.columnSettings.open();
    }

    /**
     * Let a card of the board be dragged by its handle to another column,
     * the pointer heard on `container`, the element the board is drawn in or
     * one holding it, which outlasts the board's draws. Its drag is the
     * board's alone (`BoardDragRouter`): a card in `container` that is not
     * the board's is not grabbed.
     */
    listenForDrags(container: HTMLElement): void {
        this.drags?.destroy();
        const context: BoardDragContext = {
            container,
            index: this.deps.plugin.getIndex(),
            operations: this.deps.plugin.getOperations(),
            root: () => this.root,
            onDrawn: (listener) => this.onDrawn(listener),
            field: () => boardFieldDef(this.host.board().field),
        };
        this.drags = new DragHandler(context, (session) => new BoardDragRouter(context, session));
    }

    /** Close the popovers and the dialog the board opened, end a drag, and let go of the scroll's frames. */
    close(): void {
        this.drags?.destroy();
        this.drags = null;
        this.sortMenu.close();
        this.columnSettings.close();
        this.boardScroll.dispose();
        for (const scroll of this.columnScrolls.values()) scroll.dispose();
        this.columnScrolls.clear();
    }

    /** The column of `lane`: its header, and its body, which is given back for the cards. */
    private drawColumn(root: HTMLElement, board: BoardConfig, lane: BoardLane, count: number): HTMLElement {
        const column = root.createDiv(BOARD_COLUMN_CLASS);
        markColumn(column, lane.id);

        const header = column.createDiv('kanban-board__column-header');
        header.createSpan({ cls: 'kanban-board__column-name', text: this.nameOf(board, lane) });
        header.createSpan({ cls: 'kanban-board__column-count', text: `(${count})` });
        // The column's act on what it shows comes first, as a list's "+" does.
        const create = headerButton(header, 'create', 'plus');
        create.setAttribute('aria-label', t('kanban.createTask'));
        create.addEventListener('click', () => this.createIn(lane));
        const more = headerButton(header, 'more', 'more-horizontal');
        // The menu holds the column's sort, so its button says one is set, as a list's sort button does.
        if (lane.look.sortState && hasSortRules(lane.look.sortState)) more.addClass('is-sorted');
        more.addEventListener('click', (event) => this.showMenu(event, lane, more));

        return column.createDiv(BOARD_COLUMN_BODY_CLASS);
    }

    /**
     * Open "Create new task" on a task of the column of `lane`, as a list's
     * "+" opens one on what the list shows (`laneDraft`, `createToMeet`).
     */
    private createIn(lane: BoardLane): void {
        const { seed, wants } = laneDraft(lane, this.host.filter(), this.deps.readService.windowContext());
        createToMeet(this.deps.plugin, seed, wants);
    }

    private nameOf(board: BoardConfig, lane: BoardLane): string {
        return lane.id.kind === 'other'
            ? t('kanban.other')
            : boardFieldDef(board.field).name(lane.id.value, this.deps.plugin.settings);
    }

    private topRightOf(board: BoardConfig): TopRightSpec {
        const config = boardTopRight(board);
        return config ? { mode: 'fields', config } : { mode: 'none' };
    }

    /** A column's ⋯ menu: its sort, hide it, and for a value's column, take it out of the board. */
    private showMenu(event: MouseEvent, lane: BoardLane, anchor: HTMLElement): void {
        this.deps.plugin.menuPresenter.present((menu) => {
            menu.addItem(item => item
                .setTitle(t('kanban.sort'))
                .setIcon('arrow-up-down')
                .onClick(() => this.openSort(lane, anchor)));
            menu.addItem(item => item
                .setTitle(t('kanban.hideColumn'))
                .setIcon('eye-off')
                .onClick(() => this.host.writeBoard(withLook(this.host.board(), lane.id, { hidden: true }))));
            const { id } = lane;
            if (id.kind === 'value') {
                menu.addItem(item => item
                    .setTitle(t('kanban.removeColumn'))
                    .setIcon('trash')
                    .onClick(() => this.host.writeBoard(withoutColumn(this.host.board(), id.value))));
            }
        }, { kind: 'mouseEvent', event });
    }

    private openSort(lane: BoardLane, anchor: HTMLElement): void {
        this.sortMenu.setSortState(lane.look.sortState ?? createEmptySortState());
        this.sortMenu.showMenuAtElement(anchor, {
            onSortChange: () => {
                const sort = this.sortMenu.getSortState();
                this.host.writeBoard(withLook(this.host.board(), lane.id, { sortState: hasSortRules(sort) ? sort : undefined }));
            },
        });
    }

    /** Keep the scroll of the columns `keys` names, one for a column new to the board; let go of the others. */
    private keepScrollsOf(keys: ReadonlySet<string>): void {
        for (const [key, scroll] of this.columnScrolls) {
            if (keys.has(key)) continue;
            scroll.dispose();
            this.columnScrolls.delete(key);
        }
        for (const key of keys) {
            if (!this.columnScrolls.has(key)) {
                this.columnScrolls.set(key, new PixelScrollRestorer(() => this.bodies.get(key) ?? null));
            }
        }
    }
}
