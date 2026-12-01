/**
 * The right-side sidebar of Timeline, Calendar and Kanban: its layout, whether it is
 * open, and the panel of frames it holds (`SidebarFrames`).
 *
 * The layout is built once, when the view opens (`build`): the view's main
 * area (`tv-sidebar__main`), the backdrop, and the panel with its body, in
 * which the frames are made. The view draws into the main area alone, and
 * empties only that, so the panel and what it holds stand in the document
 * for the view's life. A view opened in no document is put into one later;
 * the sidebar tells the panel then, so markdown that waited for a document
 * is rendered.
 *
 * The panel lies beside the view or over it. Beside the view, the main area
 * gives the panel and the line before it their width; over it, the main
 * area keeps its width and the panel covers its right, a backdrop over the
 * rest. It lies beside the view while the main area keeps, beside the panel,
 * the width the view needs (`ViewSidebarHost.mainMinWidth`, at least
 * `MAIN_MIN_PX`), and over it once it would not: Timeline and Calendar,
 * whose columns shrink to any width, need none of their own, so the panel
 * lies over them in a container of 768px or less; Kanban needs its columns
 * side by side at their narrowest, so the panel lies over a board of more
 * columns in a wider container.
 *
 * Whether it is open is held twice, one for each. Beside the view it is the
 * view's `showSidebar`, which is saved with the view, copied into its URI
 * and templates, and written by the toggle alone. Over the view it is a
 * value of the sidebar's own, never saved: it is closed whenever the panel
 * is seen not lying over the view (beside it, or a hidden tab, which has no
 * width), so each time the panel comes to lie over the view the sidebar
 * starts closed, and the toggle, a click on the backdrop and the back open
 * and close it there without touching `showSidebar`. A sidebar closed over
 * the view on a phone thus leaves the view's saved position as it was.
 *
 * Its look (the classes of the layout) follows where the panel lies and
 * whether it is open: applied when the user opens or closes it (sliding),
 * and when either changes otherwise, without sliding: the view's width
 * changes, its state changes (a `showSidebar` handed in by the workspace or
 * a URI, which shows only beside the view; the columns of a board, which
 * change the width it needs), or settings are saved (a board stored by no
 * one takes its columns from them). It takes no key: Escape is left to the
 * rest of the app.
 *
 * While the sidebar lies open over the view, the view behind the backdrop
 * cannot be used, so the user's "back" (Android's back gesture, the desktop
 * mouse's back button: `HistoryBack`) closes it as a backdrop click does.
 * Beside the view it leaves the back alone. The back is held while both are
 * so, from the look each sync applies, and let go once either is not, or on
 * `close`. A hidden tab reports no width and so lies beside: it does not
 * take the back from the tab shown.
 */

import { holdHistoryBack } from '../sharedUI/HistoryBack';
import { SidebarFrames, type SidebarFramesDeps, type SidebarFramesState } from './SidebarFrames';

/**
 * The panel's width, and the line between it and the view's main area,
 * in px. The stylesheet draws them by the custom properties `build` sets
 * on the layout, and the main area beside the panel is what they leave.
 */
const PANEL_PX = 300;
const LINE_PX = 1;

/** The narrowest the main area of any view is let be beside the panel. */
const MAIN_MIN_PX = 468;

/** The fields of a view's state the sidebar reads and writes: whether it is open, and the panel's. */
export interface ViewSidebarState extends SidebarFramesState {
    showSidebar?: boolean;
}

/** What the sidebar is handed of its view. */
export interface ViewSidebarHost {
    state(): Readonly<ViewSidebarState>;
    subscribe(listener: (patch: Readonly<Partial<ViewSidebarState>>) => void): () => void;
    /** Change the view's state without drawing the view: the sidebar shows the change itself. */
    write(patch: Partial<ViewSidebarState>): void;
    /**
     * How wide, in px, the view's main area needs to be to show what it
     * draws without scrolling across, read from the view's state and
     * settings alone. A view whose main area fits any width says none.
     */
    mainMinWidth?(): number;
}

export interface ViewSidebarOptions {
    /** Show on the view's toolbar whether the sidebar is open. */
    syncToggleButton: () => void;
}

export class ViewSidebar {
    private containerEl: HTMLElement | null = null;
    private layoutEl: HTMLElement | null = null;
    private mainEl: HTMLElement | null = null;
    private panelEl: HTMLElement | null = null;
    private backdropEl: HTMLElement | null = null;
    /** The panel of frames, made in the panel's body by `build`. */
    private frames: SidebarFrames | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private unsubscribe: (() => void) | null = null;
    /** Lets go of the back, while the sidebar lies open over the view. */
    private releaseBack: (() => void) | null = null;
    /** Whether the sidebar is open over the view; closed whenever the panel is seen not lying over it. */
    private openOver = false;
    /** Whether the look last applied shows the sidebar open, and the panel over the view; none before the first. */
    private shown: { open: boolean; over: boolean } | null = null;
    /** Whether the container stood in a document when last seen: by `build`, then by each resize. */
    private inDocument = false;

    constructor(
        private readonly deps: SidebarFramesDeps,
        private readonly host: ViewSidebarHost,
        private readonly options: ViewSidebarOptions,
    ) {}

    // ----- Lifecycle -----

    /**
     * Build the layout in `container`, once, as the view opens, and give back
     * the main area, the one element the view draws into. The panel's frames
     * are made in the panel's body and start drawing. The sidebar starts
     * following the view's width and state.
     */
    build(container: HTMLElement): HTMLElement {
        this.containerEl = container;

        const layout = container.createDiv({ cls: 'tv-sidebar' });
        layout.setCssProps({
            '--tv-sidebar-panel-width': `${PANEL_PX}px`,
            '--tv-sidebar-line-width': `${LINE_PX}px`,
        });
        this.layoutEl = layout;
        const main = layout.createDiv({ cls: 'tv-sidebar__main' });
        this.mainEl = main;
        const backdrop = layout.createDiv({ cls: 'tv-sidebar__backdrop' });
        backdrop.addEventListener('click', () => this.closeOver());
        this.backdropEl = backdrop;
        const panel = layout.createDiv({ cls: 'tv-sidebar__panel' });
        this.panelEl = panel;
        const body = panel.createDiv({ cls: 'tv-sidebar__panel-body' });

        this.frames = new SidebarFrames(this.deps, this.host, body);

        // A view may be opened in no document (a leaf made apart from the
        // workspace) and put into one later; the container then takes a
        // size, which is the change seen here.
        this.inDocument = container.isConnected;
        this.resizeObserver = new ResizeObserver(() => {
            this.follow();
            this.followDocument();
        });
        this.resizeObserver.observe(container);

        // The toggle applies its own change, sliding, before it writes it:
        // hearing it back, the look already is what it says.
        this.unsubscribe = this.host.subscribe(() => this.follow());

        this.sync(this.isOpen(), { animate: false });
        this.frames.open();
        return main;
    }

    /** The view closes: stop the panel's frames, the width's watching and the state's, and let go of the back. */
    close(): void {
        this.frames?.close();
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.holdBack(false);
    }

    /**
     * Settings were saved: the panel answers (`SidebarFrames.settingsSaved`),
     * and the look follows the width the view needs by them.
     */
    settingsSaved(): void {
        this.frames?.settingsSaved();
        this.follow();
    }

    /** The visual day changed: the panel answers (`SidebarFrames.dayRolled`). */
    dayRolled(): void {
        this.frames?.dayRolled();
    }

    // ----- Open state -----

    /** Whether the sidebar shows: over the view, its own value; beside it, `showSidebar`. */
    isOpen(): boolean {
        if (this.liesOver()) return this.openOver;
        return this.host.state().showSidebar ?? true;
    }

    /**
     * The toolbar's toggle, sliding; the view is not drawn. Over the view it
     * opens or closes the sidebar there alone; beside it, it writes
     * `showSidebar`.
     */
    toggle(open: boolean): void {
        if (this.liesOver()) {
            this.openOver = open;
            this.sync(open, { animate: true });
            return;
        }
        this.sync(open, { animate: true });
        this.host.write({ showSidebar: open });
    }

    /**
     * Whether the panel lies over the view: beside the panel and its line,
     * the main area would be narrower than the view needs, or than
     * `MAIN_MIN_PX`. A hidden tab, which has no width, lies beside.
     */
    private liesOver(): boolean {
        const width = this.containerEl?.clientWidth ?? 0;
        if (width <= 0) return false;
        const needs = Math.max(MAIN_MIN_PX, this.host.mainMinWidth?.() ?? 0);
        return width - PANEL_PX - LINE_PX < needs;
    }

    /** The backdrop and the back: close the sidebar lying open over the view, sliding; `showSidebar` is left alone. */
    private closeOver(): void {
        if (!this.liesOver() || !this.openOver) return;
        this.openOver = false;
        this.sync(false, { animate: true });
    }

    /**
     * The view's width, its state or the settings changed: once the panel
     * lies beside the view, the sidebar's own open state over it is let go,
     * and the look is applied again, without sliding, once where the panel
     * lies or whether it is open is not what it shows.
     */
    private follow(): void {
        const over = this.liesOver();
        if (!over) this.openOver = false;
        const open = this.isOpen();
        if (this.shown?.open === open && this.shown.over === over) return;
        this.sync(open, { animate: false });
    }

    /**
     * Tell the panel when the container has come into a document since it
     * was last seen, after the look is applied at the width it has there:
     * markdown that waited for a document is rendered then, not at the next
     * draw. A change of the width alone tells it nothing.
     */
    private followDocument(): void {
        const connected = this.containerEl?.isConnected ?? false;
        const entered = connected && !this.inDocument;
        this.inDocument = connected;
        if (entered) this.frames?.placed();
    }

    // ----- The look -----

    /** Apply where the panel lies and `isOpen` to the layout's classes, hold or let go of the back, and show it on the toolbar. */
    private sync(isOpen: boolean, options: { animate: boolean }): void {
        const over = this.liesOver();
        this.layoutEl?.classList.toggle('tv-sidebar--over', over);
        this.layoutEl?.classList.toggle('tv-sidebar--animate', options.animate);
        this.panelEl?.classList.toggle('tv-sidebar__panel--hidden', !isOpen);
        this.mainEl?.classList.toggle('tv-sidebar__main--open', isOpen);
        this.backdropEl?.classList.toggle('tv-sidebar__backdrop--visible', isOpen);
        this.shown = { open: isOpen, over };
        this.holdBack(isOpen && over);
        this.options.syncToggleButton();
    }

    /** Hold the back while `held`, else let go of it; holding it twice holds it once. */
    private holdBack(held: boolean): void {
        if (held && !this.releaseBack) {
            this.releaseBack = holdHistoryBack(() => this.closeOver());
        } else if (!held && this.releaseBack) {
            this.releaseBack();
            this.releaseBack = null;
        }
    }
}
