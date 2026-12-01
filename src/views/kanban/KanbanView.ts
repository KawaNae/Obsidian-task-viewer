import type { WorkspaceLeaf } from 'obsidian';
import type { TaskCardRenderer } from '../taskcard/TaskCardRenderer';
import { createCardRendering } from '../sharedUI/CardRendering';
import type { PluginContext } from '../../PluginContext';
import type { TimerHost } from '../../timer/TimerWidget';
import { KanbanToolbar } from './KanbanToolbar';
import type { CardReconciler } from '../sharedUI/CardReconciler';
import { TaskViewHoverParent } from '../taskcard/TaskViewHoverParent';
import { TaskLinkInteractionManager } from '../taskcard/TaskLinkInteractionManager';
import { ViewSidebar } from '../sidebar/ViewSidebar';
import { resolveBoard } from '../../services/board/BoardColumns';
import { KanbanBoard } from '../board/KanbanBoard';
import { KanbanCodec, type KanbanConfig, type KanbanTransient } from './KanbanSchema';
import { TaskViewerView } from '../base/TaskViewerView';

/**
 * Kanban View: one board (`KanbanBoard`) of the tasks the toolbar's filter
 * passes, and the sidebar of frames Timeline and Calendar have.
 *
 * Its state is KanbanSchema's config and transient fields, held in the
 * base's store. The board is the state's `board`; with none (a new view, a
 * reset) it is the one the settings make (`resolveBoard`), and it is
 * written once a column is changed.
 */
export class KanbanView extends TaskViewerView<KanbanConfig, KanbanTransient> {
    private readonly taskRenderer: TaskCardRenderer;
    private readonly toolbar: KanbanToolbar;
    private readonly board: KanbanBoard;
    /** The sidebar, built by the base as the view opens; its frames draw themselves. */
    private readonly viewSidebar: ViewSidebar;
    private readonly hoverParent = new TaskViewHoverParent();

    getViewType(): string {
        return KanbanCodec.schema.viewType;
    }

    constructor(leaf: WorkspaceLeaf, plugin: PluginContext & TimerHost) {
        super(leaf, plugin, KanbanCodec);
        const readService = plugin.getTaskReadService();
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
            readService,
            taskRenderer: this.taskRenderer,
        }, {
            board: () => resolveBoard(this.state.board, this.plugin.settings),
            filter: () => this.state.filterState,
            writeBoard: (board) => this.update({ board }),
        });
        this.toolbar = new KanbanToolbar({
            context: this.toolbarContext(),
            commands: {
                openColumnSettings: () => this.board.openColumnSettings(),
                isSidebarOpen: () => this.viewSidebar.isOpen(),
                toggleSidebar: (open) => this.viewSidebar.toggle(open),
            },
        });
        this.viewSidebar = new ViewSidebar({
            plugin: this.plugin,
            readService,
            index: plugin.getIndex(),
            taskRenderer: this.taskRenderer,
            links: new TaskLinkInteractionManager(this.app, () => this.plugin.settings),
            getHoverParent: () => this.hoverParent,
        }, {
            state: () => this.state,
            subscribe: (listener) => this.store.subscribe(listener),
            write: (patch) => this.update(patch, { draw: false }),
            // Beside the panel, the board keeps its columns side by side at their narrowest, or the panel lies over it.
            mainMinWidth: () => this.board.minWidth(),
        }, {
            syncToggleButton: () => this.toolbar.syncSidebarToggleState(),
        });
    }

    protected frameToolbar(): KanbanToolbar {
        return this.toolbar;
    }

    protected override frameSidebar(): ViewSidebar {
        return this.viewSidebar;
    }

    protected cardRenderer(): TaskCardRenderer {
        return this.taskRenderer;
    }

    protected openView(): void {
        this.contentEl.addClass('kanban-view');
        this.board.listenForDrags(this.contentEl);
    }

    protected closeView(): void {
        this.hoverParent.dispose();
        this.board.close();
    }

    /** The board is made anew at each draw: its scroll, across and down each column, is read first. */
    protected override beforeEmpty(): void {
        this.board.beforeEmpty();
    }

    /** Draw the board into the sidebar's main area. The cards gathered from it are taken again as their key turns up in it. */
    protected draw(main: HTMLElement, reconciler: CardReconciler): void {
        this.board.draw(main, reconciler);
    }
}
