import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { ViewSettingsMenu, MaskToggleButton, ViewToolbarBase, editViewFilter } from '../sharedUI/ViewToolbar';
import { FilterMenuComponent } from '../customMenus/FilterMenuComponent';
import { hasConditions } from '../../services/filter/FilterTypes';
import { renderSidebarToggleButton, type SidebarToggleCommands } from '../sidebar/SidebarToggleButton';
import type { ViewToolbarContext } from '../base/TaskViewerView';
import type { KanbanState } from './KanbanSchema';

/** What Kanban does that is not a change of its state, or reads from more than it. */
export interface KanbanCommands extends SidebarToggleCommands {
    /** Open the settings of the board's columns. */
    openColumnSettings(): void;
}

export interface KanbanToolbarDeps {
    context: ViewToolbarContext<KanbanState>;
    commands: KanbanCommands;
}

/**
 * Persistent toolbar for KanbanView. It reads and writes the view's store
 * and mends itself when the store changes.
 */
export class KanbanToolbar extends ViewToolbarBase {
    private filterBtn: HTMLButtonElement | null = null;
    private maskHandle: { update: () => void } | null = null;
    private sidebarToggle: { update: () => void } | null = null;
    private readonly filterMenu: FilterMenuComponent;

    constructor(private deps: KanbanToolbarDeps) {
        super();
        this.filterMenu = new FilterMenuComponent(deps.context.app, () => deps.context.plugin.settings);
        deps.context.store.subscribe(() => this.update());
    }

    private get store() {
        return this.deps.context.store;
    }

    /** Close the popovers the toolbar opened. */
    override close(): void {
        this.filterMenu.close();
        super.close();
    }

    /** Synchronizes the sidebar toggle button with the view's sidebar state. */
    syncSidebarToggleState(): void {
        this.sidebarToggle?.update();
    }

    protected override buildDom(toolbar: HTMLElement): void {
        const { context, commands } = this.deps;

        toolbar.createDiv('view-toolbar__spacer');

        const filterBtn = toolbar.createEl('button', { cls: 'view-toolbar__btn--icon' });
        setIcon(filterBtn, 'filter');
        filterBtn.setAttribute('aria-label', t('toolbar.filter'));
        filterBtn.onclick = (event) => {
            editViewFilter(this.filterMenu, { event }, this.store, () => context.plugin.getIndex().getTasks());
        };
        this.filterBtn = filterBtn;

        this.maskHandle = MaskToggleButton.render(toolbar, {
            getMaskMode: () => this.store.get().maskMode ?? false,
            setMaskMode: (next) => this.store.update({ maskMode: next }),
        });

        ViewSettingsMenu.renderButton(toolbar, context.settingsOptions((menu) => {
            menu.addItem(item => item
                .setTitle(t('kanban.columnSettings'))
                .setIcon('columns-3')
                .onClick(() => commands.openColumnSettings()));
        }));

        this.sidebarToggle = renderSidebarToggleButton(toolbar, commands);
    }

    override update(): void {
        if (this.filterBtn) {
            const filterState = this.store.get().filterState;
            this.filterBtn.classList.toggle('is-filtered', !!filterState && hasConditions(filterState));
        }
        this.maskHandle?.update();
        this.syncSidebarToggleState();
    }
}
