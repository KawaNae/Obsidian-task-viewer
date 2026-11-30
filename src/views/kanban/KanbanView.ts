import type { WorkspaceLeaf } from 'obsidian';
import type { TaskCardRenderer } from '../taskcard/TaskCardRenderer';
import { createCardRendering } from '../sharedUI/CardRendering';
import type { PluginContext } from '../../PluginContext';
import type { TimerHost } from '../../timer/TimerWidget';
import { KanbanToolbar } from './KanbanToolbar';
import type { CardReconciler } from '../sharedUI/CardReconciler';
import { TaskViewHoverParent } from '../taskcard/TaskViewHoverParent';
import { resolveBoard } from '../../services/board/BoardColumns';
import { KanbanBoard } from '../board/KanbanBoard';
import { KanbanCodec, type KanbanConfig, type KanbanTransient } from './KanbanSchema';
import { TaskViewerView } from '../base/TaskViewerView';

/**
 * Kanban View: one board (`KanbanBoard`) of the tasks the toolbar's filter
 * passes.
 *
 * Its state is KanbanSchema's config, held in the base's store. The board
 * is the state's `board`; with none (a new view, a reset) it is the one the
 * settings make (`resolveBoard`), and it is written once a column is
 * changed.
 */
export class KanbanView extends TaskViewerView<KanbanConfig, KanbanTransient> {
    private readonly taskRenderer: TaskCardRenderer;
    private readonly toolbar: KanbanToolbar;
    private readonly board: KanbanBoard;
    private readonly hoverParent = new TaskViewHoverParent();

    getViewType(): string {
        return KanbanCodec.schema.viewType;
    }

    constructor(leaf: WorkspaceLeaf, plugin: PluginContext & TimerHost) {
        super(leaf, plugin, KanbanCodec);
        const cards = createCardRendering({
            app: this.app,
            plugin: this.plugin,
            getHoverParent: () => this.hoverParent,
            getMaskMode: () => this.state.maskMode ?? false,
        });
        this.taskRenderer = cards.taskRenderer;
        this.addChild(this.taskRenderer);
        this.board = new KanbanBoard({
            plugin: this.plugin,
            readService: this.plugin.getTaskReadService(),
            taskRenderer: this.taskRenderer,
        }, {
            board: () => resolveBoard(this.state.board, this.plugin.settings),
            filter: () => this.state.filterState,
            writeBoard: (board) => this.update({ board }),
        });
        this.toolbar = new KanbanToolbar({
            context: this.toolbarContext(),
            openColumnSettings: () => this.board.openColumnSettings(),
        });
    }

    protected frameToolbar(): KanbanToolbar {
        return this.toolbar;
    }

    protected cardRenderer(): TaskCardRenderer {
        return this.taskRenderer;
    }

    protected openView(): void {
        this.contentEl.addClass('kanban-view');
    }

    protected closeView(): void {
        this.hoverParent.dispose();
        this.board.close();
    }

    /** The board is made anew at each draw: its scroll, across and down each column, is read first. */
    protected override beforeEmpty(): void {
        this.board.beforeEmpty();
    }

    /** Draw the board. The cards gathered from the body are taken again as their key turns up in it. */
    protected draw(body: HTMLElement, reconciler: CardReconciler): void {
        this.board.draw(body, reconciler);
    }
}
