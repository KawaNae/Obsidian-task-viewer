import { setIcon } from 'obsidian';
import { t } from '../../i18n';

/** What the toolbar's sidebar toggle reads of its view and asks of it. */
export interface SidebarToggleCommands {
    /** Whether the sidebar shows (`ViewSidebar.isOpen`). */
    isSidebarOpen(): boolean;
    /** Open or close the sidebar, sliding. */
    toggleSidebar(open: boolean): void;
}

/**
 * Put the button that opens and closes the view's sidebar at the end of
 * `toolbar`. It stands outside the action zone, so it is shown whatever the
 * zone folds. `update` shows on it whether the sidebar is open now.
 */
export function renderSidebarToggleButton(
    toolbar: HTMLElement,
    commands: SidebarToggleCommands,
): { update: () => void } {
    const btn = toolbar.createEl('button', {
        cls: 'view-toolbar__btn--icon sidebar-toggle-button-icon',
    });
    const update = () => updateSidebarToggleButton(btn, commands.isSidebarOpen());
    update();
    btn.onclick = () => commands.toggleSidebar(!commands.isSidebarOpen());
    return { update };
}

/**
 * Updates a sidebar toggle button's icon, classes, and aria-label
 * to reflect the current open/closed state.
 */
function updateSidebarToggleButton(btn: HTMLElement, isOpen: boolean): void {
    const primaryIcon = isOpen ? 'panel-right-open' : 'panel-right-close';
    const fallbackIcon = isOpen ? 'sidebar-right' : 'sidebar-left';

    setIcon(btn, primaryIcon);
    if (!btn.querySelector('svg')) {
        setIcon(btn, fallbackIcon);
    }

    btn.classList.toggle('is-open', isOpen);
    btn.classList.toggle('is-closed', !isOpen);
    btn.classList.toggle('is-active', isOpen);

    const label = isOpen ? t('toolbar.hideSidebar') : t('toolbar.showSidebar');
    btn.setAttribute('aria-label', label);
}
