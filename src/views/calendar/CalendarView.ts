import type { WorkspaceLeaf } from 'obsidian';
import { daysWindow } from '../../utils/DayWindow';
import { t } from '../../i18n';
import type { MenuHandler } from '../../interaction/menu/MenuHandler';
import type { TaskCardRenderer } from '../taskcard/TaskCardRenderer';
import { createCardRendering } from '../sharedUI/CardRendering';
import type { DisplayTask } from '../../types';
import { attachMoonPhase } from '../sharedUI/AstronomyCellAdorner';
import { getEffectiveAstronomyDisplay } from '../../services/astronomy/AstronomyService';
import { DateUtils } from '../../utils/DateUtils';
import type { TaskReadService } from '../../services/data/TaskReadService';
import type { IndexReads } from '../../services/core/TaskIndex';
import type { Operations } from '../../services/operations/Operations';
import { dailyNotes } from '../../utils/PeriodicNotes';
import { periodicNoteLink, type PeriodicLinkContext } from '../sharedUI/PeriodicNoteLink';
import { renderWeekNumberCell } from './WeekNumberCell';
import { getColumnOffset, getGridColumnForDay } from './CalendarDateUtils';
import { gridAt, gridFollowingToday, gridRange, gridShifted, referenceMonth } from './CalendarGrid';
import { DragHandler } from '../../interaction/drag/DragHandler';
import { DateDragRouter } from '../../interaction/drag/DateDragRouter';
import type { DateDragContext } from '../../interaction/drag/DragStrategy';
import type { PluginContext } from '../../PluginContext';
import type { TimerHost } from '../../timer/TimerWidget';
import { CalendarToolbar } from './CalendarToolbar';
import { TaskViewHoverParent } from '../taskcard/TaskViewHoverParent';
import { TaskLinkInteractionManager } from '../taskcard/TaskLinkInteractionManager';
import { CalendarCodec, type CalendarConfig, type CalendarTransient } from './CalendarSchema';
import { HandleManager } from '../sharedUI/handles/HandleManager';
import { SelectionController } from '../../interaction/selection/SelectionController';
import { parseSegmentId } from '../../services/display/SegmentIds';
import { ViewSidebar } from '../sidebar/ViewSidebar';
import type { CardReconciler } from '../sharedUI/CardReconciler';
import { PixelScrollRestorer } from '../sharedUI/PixelScrollRestorer';
import { drawDateGridLane } from '../sharedUI/DateGridLane';
import { bindDaySpace } from '../sharedUI/DaySpace';
import { TaskViewerView } from '../base/TaskViewerView';
import { effectiveSetting } from '../base/ViewSettings';
import { viewedDay } from '../base/ViewedDay';




/**
 * Calendar View - six weeks of tasks on a month grid.
 *
 * Its state is CalendarSchema's config and transient fields, held in the
 * base's store. The weeks it draws are read from where it is (`date`,
 * absent while it follows today, and `weekOffset`) by `CalendarGrid`.
 */
export class CalendarView extends TaskViewerView<CalendarConfig, CalendarTransient> {
    private readonly readService: TaskReadService;
    /** The index's copies and changes (`PluginContext.getIndex`). */
    private readonly index: IndexReads;
    private readonly operations: Operations;
    private readonly taskRenderer: TaskCardRenderer;
    private readonly linkInteractionManager: TaskLinkInteractionManager;

    private menuHandler: MenuHandler;
    private dragHandler: DragHandler<DateDragContext> | null = null;
    private handleManager: HandleManager | null = null;
    private selectionController: SelectionController | null = null;
    /** The sidebar, built by the base as the view opens; its frames draw themselves. */
    private readonly viewSidebar: ViewSidebar;
    private readonly toolbar: CalendarToolbar;
    private container: HTMLElement;
    private unsubscribeDelete: (() => void) | null = null;
    private readonly scrollRestorer = new PixelScrollRestorer(
        () => this.container?.querySelector('.cal-grid__body') as HTMLElement | null,
    );
    private readonly hoverParent = new TaskViewHoverParent();

    getViewType(): string {
        return CalendarCodec.schema.viewType;
    }

    constructor(leaf: WorkspaceLeaf, plugin: PluginContext & TimerHost) {
        super(leaf, plugin, CalendarCodec);
        this.readService = plugin.getTaskReadService();
        this.index = plugin.getIndex();
        this.operations = plugin.getOperations();
        const cards = createCardRendering({
            app: this.app,
            plugin: this.plugin,
            getHoverParent: () => this.hoverParent,
            getMaskMode: () => this.state.maskMode ?? false,
            // The selection is let go once the gesture that opened the hub is
            // over (see TimelineView's constructor).
            afterHubOpen: () => setTimeout(() => this.handleManager?.selectTask(null), 0),
        });
        this.taskRenderer = cards.taskRenderer;
        this.menuHandler = cards.menuHandler;
        this.addChild(this.taskRenderer);
        this.linkInteractionManager = new TaskLinkInteractionManager(this.app, () => this.plugin.settings);
        this.toolbar = new CalendarToolbar({
            context: this.toolbarContext(),
            commands: {
                navigateWeeks: (n) => this.navigateWeeks(n),
                today: () => this.update(gridFollowingToday()),
                goTo: (date) => this.update(gridAt(date)),
                viewedDay: () => viewedDay(this.state.date, this.visualToday()),
                referenceMonth: () => referenceMonth(this.gridRange().start),
                isSidebarOpen: () => this.viewSidebar.isOpen(),
                toggleSidebar: (open) => this.viewSidebar.toggle(open),
            },
            linkInteractionManager: this.linkInteractionManager,
            hoverParent: this.hoverParent,
        });

        this.viewSidebar = new ViewSidebar({
            plugin: this.plugin,
            readService: this.readService,
            index: this.index,
            taskRenderer: this.taskRenderer,
            links: this.linkInteractionManager,
            getHoverParent: () => this.hoverParent,
        }, {
            state: () => this.state,
            subscribe: (listener) => this.store.subscribe(listener),
            write: (patch) => this.update(patch, { draw: false }),
        }, {
            syncToggleButton: () => this.toolbar?.syncSidebarToggleState(),
        });
    }

    /** The days the grid draws, read from where the view is and the week start of the settings. */
    private gridRange(): { start: string; end: string } {
        return gridRange(this.state, this.visualToday(), this.plugin.settings.weekStartDay);
    }

    /** Move the grid by `weeks` weeks: the offset moves, and a view following today fixes it. */
    private navigateWeeks(weeks: number): void {
        this.update(gridShifted(this.state, this.visualToday(), weeks));
    }

    protected frameToolbar(): CalendarToolbar {
        return this.toolbar;
    }

    protected override frameSidebar(): ViewSidebar {
        return this.viewSidebar;
    }

    protected cardRenderer(): TaskCardRenderer {
        return this.taskRenderer;
    }

    protected openView(): void {
        this.container = this.contentEl;
        this.container.addClass('calendar-view');

        this.handleManager = new HandleManager(this.container, {
            getTask: (id) => this.index.getTask(id),
            getStartHour: () => this.plugin.settings.startHour,
        });
        this.selectionController = new SelectionController(this.handleManager);
        const dragContext: DateDragContext = {
            container: this.container,
            index: this.index,
            operations: this.operations,
            plugin: this.plugin,
            onTaskClick: (taskId: string) => {
                // Store base task id so split segments all share one selection and
                // the selection survives a drag-move that regenerates segment ids.
                const baseId = parseSegmentId(taskId)?.baseId ?? taskId;
                this.handleManager?.selectTask(baseId);
            },
            getViewStartDate: () => this.gridRange().start,
            getViewEndDate: () => this.gridRange().end,
            getZoomLevel: () => this.plugin.settings.zoomLevel,
        };
        this.dragHandler = new DragHandler(dragContext, (session) => new DateDragRouter(dragContext, session));

        this.selectionController.attachBackgroundClick(this.container);

        // Clear selection when the selected task is deleted via the UI.
        this.unsubscribeDelete = this.selectionController.attachDeleteListener(this.index);
    }

    protected closeView(): void {
        this.hoverParent.dispose();

        this.dragHandler?.destroy();
        this.dragHandler = null;
        this.handleManager = null;

        if (this.unsubscribeDelete) {
            this.unsubscribeDelete();
            this.unsubscribeDelete = null;
        }
        this.scrollRestorer.dispose();
    }

    /** Keep the scroll across the draw. */
    protected override beforeEmpty(): void {
        this.scrollRestorer.save();
    }

    /**
     * Draw the grid into the sidebar's main area. The cards gathered from it
     * are re-parented and re-decorated when their key turns up in the new
     * render, and keep their inner DOM (markdown, focus, expand state).
     */
    protected draw(main: HTMLElement, reconciler: CardReconciler): void {
        const calendarHost = main.createDiv('cal-grid');

        const { start: rangeStartStr, end: rangeEndStr } = this.gridRange();
        this.menuHandler.setViewStartDate(rangeStartStr);

        const allVisibleTasks = this.getVisibleTasksInRange(rangeStartStr, rangeEndStr);
        const body = calendarHost.createDiv('cal-grid__body');
        this.renderWeekdayHeader(body);
        const month = referenceMonth(rangeStartStr);
        const showWeekNumbers = this.shouldShowWeekNumbers();
        const today = this.visualToday();

        const cursor = DateUtils.parseDate(rangeStartStr);
        const endDate = DateUtils.parseDate(rangeEndStr);
        while (cursor <= endDate) {
            const weekRow = body.createDiv('cal-week-row');
            if (showWeekNumbers) {
                weekRow.addClass('has-week-numbers');
            }

            const weekStartDate = new Date(cursor);
            const weekStartStr = DateUtils.getLocalDateString(cursor);
            weekRow.dataset.weekStart = weekStartStr;
            const weekDates: string[] = [];

            if (showWeekNumbers) {
                renderWeekNumberCell(weekRow, weekStartDate, today, this.plugin.settings, this.periodicLinks(), { mini: false });
            }

            for (let i = 0; i < 7; i++) {
                const cellDate = new Date(cursor);
                const dateKey = DateUtils.getLocalDateString(cellDate);
                weekDates.push(dateKey);
                const space = this.renderDaySpace(weekRow, dateKey, i + 1);
                const moon = this.renderDateHeader(weekRow, cellDate, i + 1, month, today);
                // A right click or a long press on the day's empty space, or on
                // its moon phase, which keeps its tooltip, offers the two ways
                // to create a task on the day, starting on the day alone; the
                // timers on the day are Timeline's.
                bindDaySpace(space, this.plugin, { date: dateKey, timers: false, covers: moon ? [moon] : [] });
                cursor.setDate(cursor.getDate() + 1);
            }

            // Add column separators (skip the outer-right edge).
            const separatorCount = showWeekNumbers ? 7 : 6;
            for (let i = 1; i <= separatorCount; i++) {
                const separator = weekRow.createDiv('cal-col-separator');
                if (showWeekNumbers) {
                    if (i === 1) {
                        separator.style.left = 'var(--calendar-wk-col-width, 32px)';
                    } else {
                        const dayBoundary = i - 1;
                        separator.style.left = `calc(var(--calendar-wk-col-width, 32px) + (${dayBoundary} / 7) * (100% - var(--calendar-wk-col-width, 32px)))`;
                    }
                } else {
                    separator.style.left = `calc(${i} / 7 * 100%)`;
                }
            }

            this.renderWeekTasks(weekRow, weekDates, allVisibleTasks, reconciler);
        }

        const toolbarRootEl = this.toolbar.getRootEl();
        if (toolbarRootEl) {
            toolbarRootEl.dataset.range = `${rangeStartStr}:${rangeEndStr}`;
        }

        // The selection is shown by HandleManager alone: `.is-selected` and the
        // handles on the selected task's cards, taken off every other card. It
        // runs on every draw, a selection or none, since a kept card may carry
        // the class from the draw before.
        this.handleManager?.reapplySelectionClass();

        this.scrollRestorer.restore();
    }

    private renderWeekdayHeader(container: HTMLElement): void {
        const header = container.createDiv('cal-weekday-header');
        const showWeekNumbers = this.shouldShowWeekNumbers();
        if (showWeekNumbers) {
            header.addClass('has-week-numbers');
            header.createEl('div', { cls: 'cal-weekday-cell', text: t('calendar.wk') });
        }

        const weekdays = this.getWeekdayNames();
        weekdays.forEach((label) => {
            header.createEl('div', { cls: 'cal-weekday-cell', text: label });
        });

        // Add column separators matching week rows (align vertical grid lines exactly)
        const separatorCount = showWeekNumbers ? 7 : 6;
        for (let i = 1; i <= separatorCount; i++) {
            const separator = header.createDiv('cal-col-separator');
            if (showWeekNumbers) {
                if (i === 1) {
                    separator.style.left = 'var(--calendar-wk-col-width, 32px)';
                } else {
                    const dayBoundary = i - 1;
                    separator.style.left = `calc(var(--calendar-wk-col-width, 32px) + (${dayBoundary} / 7) * (100% - var(--calendar-wk-col-width, 32px)))`;
                }
            } else {
                separator.style.left = `calc(${i} / 7 * 100%)`;
            }
        }
    }

    /**
     * The day's empty space: the day's column over every track of the row,
     * drawn under the day's header and the cards, so that a press on the
     * column where neither is lands on it. The header lets a press through
     * but on its link and its moon phase (CSS), and the row always has a track under it
     * for the space to reach the row's bottom (`renderWeekTasks`).
     */
    private renderDaySpace(weekRow: HTMLElement, dateKey: string, colIndex: number): HTMLElement {
        const space = weekRow.createDiv('cal-day-space');
        space.dataset.date = dateKey;
        space.style.gridColumn = `${getGridColumnForDay(colIndex, this.shouldShowWeekNumbers())}`;
        return space;
    }

    /** The day's header in the row's first track, and its moon phase where it is shown. */
    private renderDateHeader(
        weekRow: HTMLElement,
        date: Date,
        colIndex: number,
        referenceMonth: { year: number; month: number },
        todayKey: string,
    ): HTMLElement | null {
        const cell = weekRow.createDiv('cal-day-cell');
        const dateKey = DateUtils.getLocalDateString(date);
        const isFirstOfMonth = date.getDate() === 1;
        const dateLabel = isFirstOfMonth
            ? dateKey
            : `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

        cell.style.gridColumn = `${getGridColumnForDay(colIndex, this.shouldShowWeekNumbers())}`;
        cell.style.gridRow = '1';
        if (date.getFullYear() !== referenceMonth.year || date.getMonth() !== referenceMonth.month) {
            cell.addClass('is-outside-month');
        }
        if (dateKey === todayKey) {
            cell.addClass('is-today');
        }

        const headerRow = cell.createDiv('cal-day-cell__header');

        const astronomyDisplay = getEffectiveAstronomyDisplay(
            this.state.astronomyDisplay,
            this.plugin.settings.astronomy,
        );
        const moon = astronomyDisplay.moonPhase
            ? attachMoonPhase(headerRow, dateKey, { size: 14, modifier: 'moon-phase-inline--cal' })
            : null;

        periodicNoteLink(headerRow, this.periodicLinks(), dailyNotes(this.app), dateKey)
            .createSpan({ cls: 'cal-day-cell__date-label', text: dateLabel });
        return moon;
    }

    /** What the grid's links to the daily and weekly notes open and preview with. */
    private periodicLinks(): PeriodicLinkContext {
        return {
            app: this.app,
            notes: this.operations,
            links: this.linkInteractionManager,
            hoverParent: this.hoverParent,
        };
    }

    /**
     * The week's tasks on the row, under the day headers: the lane Timeline's
     * all-day row draws too. The row's tracks are the headers' and one per
     * track of cards, and one with no cards on a week with none: the auto
     * track fills the row's height under the headers, where the days' empty
     * spaces (spanning every track) reach.
     */
    private renderWeekTasks(weekRow: HTMLElement, weekDates: string[], allTasks: DisplayTask[], reconciler: CardReconciler): void {
        const tracks = drawDateGridLane(weekRow, allTasks, {
            dates: weekDates,
            colOffset: getColumnOffset(this.shouldShowWeekNumbers()),
            firstRow: 2,
            scope: 'lane',
            timeOnSingleDay: true,
        }, { taskRenderer: this.taskRenderer, settings: this.plugin.settings, reconciler });
        weekRow.style.gridTemplateRows = `var(--calendar-header-height) repeat(${Math.max(tracks, 1)}, minmax(var(--calendar-track-height), auto))`;
    }

    private getVisibleTasksInRange(rangeStart: string, rangeEnd: string): DisplayTask[] {
        const window = daysWindow(rangeStart, rangeEnd, this.plugin.settings.startHour);
        return this.readService.tasksInWindow(window, this.state.filterState);
    }

    /**
     * The days drawn, for image export: the six weeks the grid draws (not the
     * calendar month), read from the same range as the draw. The anchor is
     * the day looked at (today while the view follows it), as in Timeline.
     */
    getExportedDateRange(): { anchor: string; from: string; to: string } | null {
        const { start, end } = this.gridRange();
        return { anchor: viewedDay(this.state.date, this.visualToday()), from: start, to: end };
    }

    private getWeekdayNames(): string[] {
        const labels = t('calendar.weekdaysShort').split(',');
        if (this.plugin.settings.weekStartDay === 1) {
            return [...labels.slice(1), labels[0]];
        }
        return labels;
    }

    /** Whether the week-number column is drawn: the view's own, or the setting. */
    private shouldShowWeekNumbers(): boolean {
        return effectiveSetting(this.state, this.plugin.settings, 'calendarShowWeekNumbers');
    }
}
