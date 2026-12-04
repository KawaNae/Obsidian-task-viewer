import { type App, Component, setIcon } from 'obsidian';
import { type Task, type DisplayTask, type TaskViewerSettings, type DoubleTapAction, type StatusDefinition, type TopRightConfig } from '../../types';
import { datesOverdueLevel, exceedsDue, taskCompletion, type OverdueLevel, type TaskCompletion } from '../../services/display/TaskStatusQuery';
import { composeTopRight, topRightText, TIME_TOP_RIGHT, type TopRightPiece } from './TopRightFieldResolver';

/**
 * What a card's top right shows: nothing, or the fields of a config
 * (`TopRightFieldResolver`). A saved list passes its own config; Timeline,
 * Calendar and Schedule pass `TIME_TOP_RIGHT`.
 */
export type TopRightSpec =
    | { mode: 'none' }
    | { mode: 'fields'; config: TopRightConfig };

/**
 * How one card is drawn. Every policy is its own field, so a caller that
 * draws cards apart from the views (the hub's preview) says what it wants
 * of each, and the renderer has no branch for that caller.
 */
export interface RenderOptions {
    /** Which card this is in its view; an opened card is kept by it. */
    key: CardKey;
    topRight?: TopRightSpec;
    compact?: boolean;
    /** Show every child, however many: no collapsed section. Default false. */
    expandChildren?: boolean;
    /** Links in the card can be clicked whatever `enableCardFileLink` says. Default false. */
    alwaysLinks?: boolean;
    /** A double tap on the card does the setting's action. Default true. */
    doubleTap?: boolean;
    /** The view's mask mode applies to the card. Default true. */
    mask?: boolean;
    /**
     * The rows the card reads in place of the index: the task's row, its
     * children and theirs, and whether each is done (`CardRows`), all of
     * them from these. For a task the index does not hold as the card shows
     * it: one not written yet, or a row's draft. The index has no row of
     * theirs to write to, so nothing is done on such a card: no menu, no
     * double tap, no checkbox, no child's ⋯, and its links are not followed,
     * whatever the policies above say. Its checkboxes and links take no
     * press, drawn as they are (not faded as a read-only card's). Default:
     * the index, and the card is acted on as its policies say.
     */
    rows?: TaskLookup;
    hooks?: {
        /** A link in the card was followed. */
        onNavigate?: () => void;
        /** What the card's context menu does in place of its defaults. */
        menu?: TaskMenuHooks;
    };
}

/**
 * What a card does when the user acts on it, given once to the renderer.
 * Every handler is handed the task the card shows when it is used
 * (`CardHold`), or the child's name now.
 */
export interface CardActions {
    /** Open the task's details (the hub). */
    openDetail(task: Task): void;
    /** Open the task's context menu at a point. */
    showMenu(task: Task, x: number, y: number): void;
    /** Open a child's context menu, from its ⋯ button. */
    showChildMenu: ChildMenuCallback;
    /** Open the task's line in the editor. */
    openInEditor(task: Task): void;
    /** What a double tap on a card does, read when it happens. */
    doubleTapAction(): DoubleTapAction;
    /** Give the card its context menu (a right click, a long press). */
    bindMenu(card: HTMLElement, hooks?: TaskMenuHooks): void;
}

/** What a renderer draws with, given once. */
export interface TaskCardRendererDeps {
    app: App;
    readService: TaskReadService;
    index: IndexReads;
    operations: Operations;
    menuPresenter: MenuPresenter;
    linkRuntime: TaskCardLinkRuntime;
    getSettings: () => TaskViewerSettings;
    /**
     * The owning view's mask-mode toggle, read on every draw. When it is on,
     * a card that takes the mask (`RenderOptions.mask`) shows its task's
     * `tv-mask` value in place of its text (see `applyMaskToContent`).
     */
    getMaskMode: () => boolean;
    actions: CardActions;
}

/** The policies of `options`, with their defaults filled in. */
function policiesOf(options: RenderOptions) {
    return {
        expandChildren: options.expandChildren ?? false,
        alwaysLinks: options.alwaysLinks ?? false,
        doubleTap: options.doubleTap ?? true,
        mask: options.mask ?? true,
        // A card of rows the index does not hold has nothing to act on (`RenderOptions.rows`).
        inert: options.rows !== undefined,
    };
}

/**
 * render() が直下に作る要素のクラス一覧。冪等再描画のため render() 冒頭で
 * `:scope >` 修飾でこの set のみを除去する。view 層が post-inject する
 * `task-card__handle*` は対象外なので保護される。`__content` 内部の
 * `__children` 等は子孫なので `:scope >` で誤爆しない。
 *
 * `task-card__shape` は装飾オーバーレイ（CSS で split-continues を表現する
 * 純表示要素）であり、view 側で重複生成されやすい温床だったため renderer に
 * 取り込んだ。delete + recreate ではなく「無ければ作る」運用で安定させる。
 */
const RENDERER_OWNED_CHILD_CLASSES = [
    'task-card__time',
    'task-card__content',
    'task-card__child-count',
] as const;

const SHAPE_CLASS = 'task-card__shape';

/**
 * The stripes an overdue card draws left of its name, from its accent bar to
 * its checkbox's right edge: a box in `__shape`, shown by the stylesheet
 * only on a card with `data-overdue`, so it is cut with the shape's sawtooth
 * and lies under its selection frame.
 */
const OVERDUE_STRIPES_CLASS = 'task-card__overdue-stripes';

/** The link to the task's note at the end of the parent's line, with its separator (`appendFileLink`). */
const FILE_LINK_CLASS = 'task-card__file-link';

/**
 * The parent's list item in a card's content: the first line Obsidian drew,
 * however the card is drawn (compact, with its children under the line, with
 * them collapsed, or alone).
 */
const PARENT_ITEM = ':scope > ul > li';
import type { TaskReadService } from '../../services/data/TaskReadService';
import type { Operations } from '../../services/operations/Operations';
import type { IndexReads } from '../../services/core/TaskIndex';
import { getFileBaseName, hasTaskContent } from '../../services/display/TaskContent';
import { ChildItemBuilder, countChildTasks } from './ChildItemBuilder';
import { ChildSectionRenderer, type ChildMenuCallback } from './ChildSectionRenderer';
import { CheckboxWiring } from './CheckboxWiring';
import type { MenuPresenter } from '../../interaction/menu/MenuPresenter';
import { TaskLinkInteractionManager } from './TaskLinkInteractionManager';
import { bindTapIntents } from '../../interaction/tap/TapIntent';
import type { ChildRenderItem, TaskCardLinkRuntime } from './types';
import { getEffectiveColor, getEffectiveLinestyle, getEffectiveMask } from '../../services/data/EffectiveProperties';
import { TaskStyling } from '../sharedUI/TaskStyling';
import type { TaskMenuHooks } from '../../interaction/menu/MenuHandler';
import { ExpandedCards, stampCardKey, type CardKey } from './CardKey';
import { holdCard, type CardHold } from './CardHold';
import { withoutEmbeds } from '../../services/parsing/utils/InlineNotation';
import { appendToLine, prependToLine, renderCardMarkdown, type LateContent } from './CardMarkdown';
import { cardRowsOf, type CardRows } from './CardRows';
import type { TaskLookup } from '../../services/display/DisplayTaskConverter';
import { t } from '../../i18n';

/**
 * Draws a card's top right (`composeTopRight`), each piece with the class of
 * its role (`task-card__time-start`, `-end`, `-sep`, `-seg`), in units
 * (`topRightUnits`, each a `task-card__time-unit`). Nothing when there are
 * no pieces.
 *
 * `beforeStart`, when given, goes right before the start time, in its unit,
 * so it shows exactly when the start does; it is left out where the top
 * right has no start time.
 *
 * The box is one line high and wraps between units (`_task-card.css`): a unit
 * after the first that does not fit on the line goes whole to the next, out
 * of sight, with what follows it. So the end shows whenever it fits, and
 * never cut. The first stays: where it does not fit either, the text of
 * its other fields (`seg`) gives way to the start time and `beforeStart`,
 * so the overdue mark shows whatever fields come before the times.
 */
export function renderTopRight(container: HTMLElement, pieces: readonly TopRightPiece[], beforeStart?: HTMLElement): void {
    if (pieces.length === 0) return;
    const el = container.createDiv('task-card__time');
    for (const unit of topRightUnits(pieces)) {
        const unitEl = el.createSpan('task-card__time-unit');
        for (const piece of unit) {
            if (piece.role === 'start' && beforeStart) unitEl.appendChild(beforeStart);
            unitEl.createSpan(`task-card__time-${piece.role}`).textContent = piece.text;
        }
    }
}

/**
 * The pieces in the units a narrow card drops whole: the end (`>11:00`, its
 * separator in it) on its own, after what comes before it and before what
 * follows it. One unit when there is no end.
 */
export function topRightUnits(pieces: readonly TopRightPiece[]): TopRightPiece[][] {
    const units: TopRightPiece[][] = [];
    let current: TopRightPiece[] = [];
    for (const piece of pieces) {
        if (piece.role === 'end') {
            if (current.length > 0) units.push(current);
            units.push([piece]);
            current = [];
        } else {
            current.push(piece);
        }
    }
    if (current.length > 0) units.push(current);
    return units;
}

/**
 * What a card shows, to tell whether a kept card can stay as it is drawn.
 *
 * Everything the card shows is in it, and nothing else: not the task's name,
 * which changes with every reading of its file while the card shows the same
 * thing. What the card acts on is held apart and put in on every draw
 * (`CardHold`), so a card kept across a reading acts on the task it shows.
 *
 * @param children the card's child items, as `ChildItemBuilder` builds them
 *   (the drawn lines of the children and their children, with their notation
 *   and whether each is done). Whether the parent's line is done is read from
 *   its status and its children's (`taskCompletion`), so it is in them.
 */
export function computeContentSignature(
    task: DisplayTask,
    settings: TaskViewerSettings,
    options: RenderOptions,
    topRightResolved: string,
    overdueLevel: OverdueLevel,
    maskMode: boolean,
    isExpanded: boolean,
    children: readonly ChildRenderItem[],
): string {
    const policies = policiesOf(options);
    const childSig = children.map(item => [
        item.isCheckbox ? 1 : 0,
        item.markdown,
        item.notation ?? '',
        item.propertyKey ?? '',
        item.completion ?? '',
    ]);

    // JSON.stringify: field values are escaped, so no separator can collide
    // with content, and the result never contains raw control characters.
    // The signature is stored in a data-* attribute; XMLSerializer consumers
    // (html-to-image's SVG foreignObject export) reject XML-invalid chars
    // like \x00, so the serialized form must stay XML-safe.
    return JSON.stringify([
        task.statusChar,
        task.content,
        task.file,
        task.parserId,
        // A child's time-only notation is shown with the parent's own date.
        task.startDate ?? '',
        task.span?.startMs ?? '',
        task.span?.endMs ?? '',
        task.drawn?.startMs ?? '',
        task.drawn?.endMs ?? '',
        task.dueMs ?? '',
        task.isReadOnly ? '1' : '0',
        topRightResolved,
        // Overdue is judged against the clock, not against task fields, so
        // nothing else here moves when a card crosses its end or due. Without
        // it the signature matches and the card keeps its pre-overdue content
        // for as long as the task is not edited.
        overdueLevel,
        options.compact ? '1' : '0',
        policies.expandChildren ? '1' : '0',
        policies.alwaysLinks ? '1' : '0',
        policies.doubleTap ? '1' : '0',
        policies.mask ? '1' : '0',
        policies.inert ? '1' : '0',
        maskMode ? '1' : '0',
        maskMode ? (getEffectiveMask(task) ?? '') : '',
        isExpanded ? '1' : '0',
        settings.startHour,
        settings.childCollapseThreshold,
        settings.enableCardFileLink ? '1' : '0',
        settings.statusDefinitions.map(d => `${d.char}:${d.label}:${d.isComplete ? 1 : 0}`).join(','),
        childSig,
    ]);
}

/**
 * The overdue mark a card shows of a task whose line reads `completion`
 * (`taskCompletion`): none when it counts as complete, else what its dates
 * say (`datesOverdueLevel`), as the overdue counts read it (`getOverdueLevel`),
 * and `past-due` as well when its span runs past its due (`exceedsDue`),
 * before the due too. The one place a card reads `exceedsDue`; the overdue
 * counts do not. The card has its completion already, so nothing below the
 * task is walked again here.
 */
export function cardOverdueLevel(
    task: DisplayTask,
    completion: TaskCompletion,
    now: number = Date.now(),
): OverdueLevel {
    if (completion === 'done') return 'none';
    const level = datesOverdueLevel(task, now);
    if (level === 'past-due') return level;
    return exceedsDue(task) ? 'past-due' : level;
}

/** The lucide icon of an overdue level: a crossed calendar past the due, a clock with a mark past the end. */
export function overdueIconName(level: OverdueLevel): string | null {
    return level === 'past-due' ? 'calendar-x'
        : level === 'past-end' ? 'clock-alert'
        : null;
}

/** The class of a card's overdue mark (`placeOverdueMark`). */
const OVERDUE_ICON_CLASS = 'task-card__overdue-icon';

/**
 * The overdue mark of the name's line where the card has its mark at the
 * start time too: shown only where the time is not (a low timed card,
 * `_task-card.css`).
 */
const OVERDUE_ICON_FALLBACK_CLASS = 'task-card__overdue-icon--fallback';

/**
 * What a card's overdue mark says to a screen reader, and in its tooltip
 * (Obsidian shows an element's `aria-label` on hover): the mark is an icon,
 * with no text of its own.
 */
function overdueLabel(level: OverdueLevel): string {
    return level === 'past-due' ? t('aria.pastDue') : t('aria.pastEnd');
}

function createOverdueIcon(level: OverdueLevel, iconName: string): HTMLElement {
    const el = document.createElement('span');
    el.className = OVERDUE_ICON_CLASS;
    el.setAttribute('aria-label', overdueLabel(level));
    setIcon(el, iconName);
    return el;
}

export class TaskCardRenderer extends Component {
    private expanded = new ExpandedCards();
    private childItemBuilder: ChildItemBuilder;
    private childSectionRenderer: ChildSectionRenderer;
    private checkboxWiring: CheckboxWiring;
    private linkInteractionManager: TaskLinkInteractionManager;
    private readonly app: App;
    private readonly index: IndexReads;
    /** The reads of a card drawn from the index, the default. */
    private readonly indexRows: CardRows;
    private readonly linkRuntime: TaskCardLinkRuntime;
    private readonly getMaskMode: () => boolean;
    private readonly actions: CardActions;
    private cardComponents: WeakMap<HTMLElement, Component> = new WeakMap();
    private unsubscribeTaskDeleted: (() => void) | null = null;

    constructor(deps: TaskCardRendererDeps) {
        super();
        const { app, readService, index } = deps;
        this.app = app;
        this.index = index;
        this.indexRows = {
            getTask: (id) => index.getTask(id),
            getChildEntries: (task) => readService.getChildEntries(task),
            getDisplayTask: (id) => readService.getDisplayTask(id),
        };
        this.linkRuntime = deps.linkRuntime;
        this.getMaskMode = deps.getMaskMode;
        this.actions = deps.actions;
        this.checkboxWiring = new CheckboxWiring(deps.operations, deps.menuPresenter);
        this.childItemBuilder = new ChildItemBuilder();
        this.childSectionRenderer = new ChildSectionRenderer(app, this.checkboxWiring, deps.actions.showChildMenu);
        this.linkInteractionManager = new TaskLinkInteractionManager(app, deps.getSettings);
        // Forget the opened cards of rows whose names ended (the index's
        // delete notification), segments included, in every place, so the
        // set does not grow over the renderer's lifetime.
        this.unsubscribeTaskDeleted = index.onTaskDeleted((taskId) => {
            this.expanded.forgetRow(taskId);
        });
    }

    onunload(): void {
        if (this.unsubscribeTaskDeleted) {
            this.unsubscribeTaskDeleted();
            this.unsubscribeTaskDeleted = null;
        }
        super.onunload();
    }

    /**
     * Draw `task` into `container`. The card is drawn whole when this
     * returns: its body, its children, their notation, its links and the
     * mask. Only content that is truly asynchronous (`LateContent`) comes in
     * later, and the mask is laid again once it has.
     */
    render(
        container: HTMLElement,
        task: DisplayTask,
        settings: TaskViewerSettings,
        options: RenderOptions
    ): void {
        const key = options.key;
        const topRight: TopRightSpec = options.topRight ?? { mode: 'fields', config: TIME_TOP_RIGHT };
        const compact = options.compact ?? false;
        const policies = policiesOf(options);
        const enableLinks = !policies.inert && (policies.alwaysLinks || settings.enableCardFileLink);
        const masked = policies.mask && this.getMaskMode();
        const onNavigate = options.hooks?.onNavigate;
        // The one source of every read below: its children, their counts and the overdue mark.
        const rows = options.rows ? cardRowsOf(options.rows, settings.startHour) : this.indexRows;

        // What the card shows of its children, and the names behind them. A
        // compact card shows only their count, which the items still decide.
        const children = task.childEntries.length > 0
            ? this.childItemBuilder.buildChildItems(task, rows, settings.statusDefinitions)
            : [];
        // Every draw puts the task it draws in the hold, whether or not the
        // card is drawn anew: a kept card acts on the task it shows.
        const hold = holdCard(container, task, key, children.map(item => item.handler?.taskId ?? null));
        stampCardKey(container, key);

        // The card's look outside its content, and its menu, on every draw:
        // a kept card is drawn for a task whose color may have gone.
        TaskStyling.applyTaskColor(container, getEffectiveColor(task) ?? null);
        TaskStyling.applyTaskLinestyle(container, getEffectiveLinestyle(task) ?? null);
        TaskStyling.applyReadOnly(container, task);
        TaskStyling.applyInert(container, policies.inert);
        if (!policies.inert) this.actions.bindMenu(container, options.hooks?.menu);

        // Compute content signature for render skip
        const topRightPieces = topRight.mode === 'fields'
            ? composeTopRight(task, topRight.config, settings)
            : [];
        const topRightResolved = topRightText(topRightPieces);
        const isExpanded = this.expanded.isOpen(key, row => this.index.getTask(row)?.id);
        const completion = taskCompletion(task, settings.statusDefinitions, rows);
        const overdueLevel = cardOverdueLevel(task, completion);
        const sig = computeContentSignature(
            task, settings, options, topRightResolved, overdueLevel,
            masked, isExpanded, children,
        );

        if (container.dataset.contentSig === sig) {
            return;
        }
        container.dataset.contentSig = sig;
        this.applyOverdueAttributes(container, completion, overdueLevel);

        const ownedSelector = RENDERER_OWNED_CHILD_CLASSES
            .map(c => `:scope > .${c}`).join(', ');
        container.querySelectorAll(ownedSelector).forEach(el => el.remove());

        // `__shape` is renderer-owned but persistent (not torn down between
        // renders) — purely decorative, no per-render state to refresh: what
        // it shows follows the card's attributes (the overdue stripes,
        // `data-overdue`). Ensure exactly one exists at the head of the card.
        if (!container.querySelector(`:scope > .${SHAPE_CLASS}`)) {
            const shape = container.createDiv(SHAPE_CLASS);
            shape.createDiv(OVERDUE_STRIPES_CLASS);
            container.insertBefore(shape, container.firstChild);
        }

        const prev = this.cardComponents.get(container);
        if (prev) this.removeChild(prev);
        const cardComp = new Component();
        this.addChild(cardComp);
        this.cardComponents.set(container, cardComp);

        // The overdue mark goes before the start time when the top right
        // shows one, else before the name (`placeOverdueMark`).
        const iconName = overdueIconName(overdueLevel);
        const markAtTime = iconName !== null && topRightPieces.some(p => p.role === 'start');
        renderTopRight(container, topRightPieces, markAtTime ? createOverdueIcon(overdueLevel, iconName) : undefined);
        if (policies.doubleTap && !policies.inert) {
            bindTapIntents(container, {
                onDoubleTap: (x, y) => {
                    const action = this.actions.doubleTapAction();
                    if (action === 'menu') {
                        this.actions.showMenu(hold.task, x, y);
                    } else if (action === 'open') {
                        this.actions.openInEditor(hold.task);
                    } else {
                        this.actions.openDetail(hold.task);
                    }
                },
            }, {
                // Skip dbltap on handles / checkboxes — these have their own
                // activation. Links are intentionally included: capture-phase
                // registration lets the counter see link clicks before the
                // link handler's stopPropagation, and on double-tap the
                // capture stopPropagation prevents the link from navigating.
                targetFilter: (t) =>
                    !t.closest('.task-card__handle') &&
                    !t.closest('input[type="checkbox"]'),
                capture: true,
                component: cardComp,
            });
        }

        // Timeline reads where a name is laid out off a frame of this body
        // (`measureLegibleCardPx`), which builds the body as this does.
        const contentContainer = container.createDiv('task-card__content');
        const parentMarkdown = this.buildParentMarkdown(task);

        let late: LateContent;
        if (compact) {
            late = renderCardMarkdown(this.app, withoutEmbeds(parentMarkdown), contentContainer, task.file, cardComp);
            // The bar is there with or without children, so compact cards
            // of one lane keep one height.
            const countLabelSpan = container.createDiv('task-card__child-count').createSpan();
            const { completed, total } = countChildTasks(children);
            if (total > 0) {
                countLabelSpan.setText(`${completed}/${total}`);
            }
        } else if (task.childEntries.length > 0) {
            late = this.renderInlineChildren(contentContainer, task, children, hold, cardComp, settings, parentMarkdown, policies.expandChildren, policies.inert);
        } else {
            late = renderCardMarkdown(this.app, parentMarkdown, contentContainer, task.file, cardComp);
        }

        // The parent's line carries whether it is done, as each child's does
        // (`ChildRenderItem.completion`): the stylesheet draws a partial line as an open one.
        contentContainer.querySelector<HTMLElement>(PARENT_ITEM)?.setAttribute('data-completion', completion);
        if (iconName !== null) this.placeOverdueMark(contentContainer, overdueLevel, iconName, markAtTime);
        this.appendFileLink(contentContainer, task);
        this.bindInternalLinks(contentContainer, task.file, enableLinks, onNavigate);
        if (!policies.inert) this.bindParentCheckbox(contentContainer, hold, settings, task.isReadOnly);

        // Apply mask last so it overlays whatever child/inline renderer produced.
        const mask = getEffectiveMask(task);
        if (masked && mask) {
            TaskCardRenderer.applyMaskToContent(contentContainer, mask);
            // Text a post-processor puts in later would show unmasked: lay the
            // mask again once it is in, while the card still shows this draw.
            void late.then(() => {
                if (container.dataset.contentSig !== sig) return;
                if (this.cardComponents.get(container) !== cardComp) return;
                TaskCardRenderer.applyMaskToContent(contentContainer, mask);
            });
        }
    }

    dispose(container: HTMLElement): void {
        const comp = this.cardComponents.get(container);
        if (comp) {
            this.removeChild(comp);
            this.cardComponents.delete(container);
        }
    }

    disposeInside(root: HTMLElement): void {
        const cards = root.querySelectorAll<HTMLElement>('.task-card');
        cards.forEach(card => this.dispose(card));
    }

    /**
     * Publish the card's overdue state as attributes, so styling can reach it
     * without re-deriving the judgement.
     *
     * `data-overdue` carries the level and is absent when the card is not
     * overdue. `data-overdue-cause` says where the overdue comes from:
     * `child` when the task's line is `partial` (`taskCompletion`), its own
     * status complete and a task not done below it what keeps it open,
     * `self` otherwise. The stylesheet colours the card's overdue mark
     * (`placeOverdueMark`) by the level.
     */
    private applyOverdueAttributes(
        container: HTMLElement,
        completion: TaskCompletion,
        level: OverdueLevel,
    ): void {
        if (level === 'none') {
            delete container.dataset.overdue;
            delete container.dataset.overdueCause;
            return;
        }
        container.dataset.overdue = level;
        container.dataset.overdueCause = completion === 'partial' ? 'child' : 'self';
    }

    /**
     * Put the card's overdue mark, the icon of its level (`overdueIconName`),
     * before the name: right after the parent's checkbox (`prependToLine`).
     * Whether the task's own status or a task not done below it keeps it open, the
     * mark is the same and in the same place.
     *
     * A card that has the mark before its start time (`renderTopRight`)
     * gets this one as a fallback, which the stylesheet shows only where the
     * time is not: a timed card too low for its time row, whose name may be
     * in its band.
     */
    private placeOverdueMark(contentContainer: HTMLElement, level: OverdueLevel, iconName: string, markAtTime: boolean): void {
        const item = contentContainer.querySelector<HTMLElement>(PARENT_ITEM);
        if (!item) return;
        const icon = createOverdueIcon(level, iconName);
        if (markAtTime) icon.classList.add(OVERDUE_ICON_FALLBACK_CLASS);
        prependToLine(item, icon);
    }

    /**
     * The parent's line for Obsidian to draw: its status and its name, the
     * user's markdown. The overdue mark and the link to its note are put in
     * after the draw (`placeOverdueMark`, `appendFileLink`).
     */
    private buildParentMarkdown(task: DisplayTask): string {
        const statusChar = task.statusChar || ' ';
        // The space after the box stays with no name: Obsidian draws `- [ ] `
        // as a task item, `- [ ]` as a list item that reads `[ ]`.
        return `- [${statusChar}] ${hasTaskContent(task) ? task.content : ''}`;
    }

    /**
     * Put the link to the task's note at the end of the parent's line
     * (`appendToLine`): ` : ` and the link after a name, the link alone when
     * the task has none. The link is the `a.internal-link` Obsidian draws for
     * `[[path|basename]]`, so the links bound next (`bindInternalLinks`) take
     * it with the user's.
     */
    private appendFileLink(contentContainer: HTMLElement, task: DisplayTask): void {
        const item = contentContainer.querySelector<HTMLElement>(PARENT_ITEM);
        if (!item) return;

        const target = task.file.replace(/\.md$/, '');
        const span = document.createElement('span');
        span.className = FILE_LINK_CLASS;
        if (hasTaskContent(task)) span.appendText(' : ');
        span.createEl('a', {
            cls: 'internal-link',
            text: getFileBaseName(task.file) || target,
            attr: {
                'data-href': target,
                href: target,
                'aria-label': target,
                'data-tooltip-position': 'top',
                target: '_blank',
                rel: 'noopener nofollow',
            },
        });
        appendToLine(item, span);
    }

    /**
     * The `task.startDate` passed down as parentStartDate is deliberately
     * RAW (not effective): child notation labels are built from raw Tasks
     * (see NotationUtils contract), so the parent date substituted into
     * time-only child notations must live in the same raw coordinate system.
     */
    private renderInlineChildren(
        contentContainer: HTMLElement,
        task: DisplayTask,
        items: ChildRenderItem[],
        hold: CardHold,
        component: Component,
        settings: TaskViewerSettings,
        parentMarkdown: string,
        expandChildren: boolean,
        inert: boolean,
    ): LateContent {
        const nameAt = (index: number) => hold.childAt(index);
        if (!expandChildren && items.length >= settings.childCollapseThreshold) {
            const parentLate = renderCardMarkdown(this.app, parentMarkdown, contentContainer, task.file, component);
            const childrenLate = this.childSectionRenderer.renderCollapsed(
                contentContainer,
                items,
                nameAt,
                this.expanded,
                () => hold.key,
                task.file,
                component,
                settings,
                inert,
                task.startDate,
            );
            return Promise.all([parentLate, childrenLate]).then(() => undefined);
        }

        // Under the parent's line, each item goes one level in.
        const indentedItems = items.map(item => ({ ...item, markdown: '    ' + item.markdown }));
        return this.childSectionRenderer.renderParentWithChildren(
            contentContainer,
            parentMarkdown,
            indentedItems,
            nameAt,
            task.file,
            component,
            settings,
            inert,
            task.startDate
        );
    }

    private bindInternalLinks(contentContainer: HTMLElement, sourcePath: string, enableClick: boolean, onNavigate?: () => void): void {
        this.linkInteractionManager.bind(contentContainer, {
            sourcePath,
            hoverSource: this.linkRuntime.hoverSource,
            hoverParent: this.linkRuntime.getHoverParent(),
        }, { bindClick: enableClick, onNavigate });
    }

    private bindParentCheckbox(
        contentContainer: HTMLElement,
        hold: CardHold,
        settings: TaskViewerSettings,
        readOnly?: boolean
    ): void {
        const mainCheckbox = contentContainer.querySelector(`${PARENT_ITEM} > input[type="checkbox"]`);
        if (mainCheckbox) {
            this.checkboxWiring.wireParentCheckbox(mainCheckbox, () => hold.name, settings, readOnly);
        }
    }

    /**
     * Replace card-visible text with the mask string and hide the links, so
     * no note's name shows: the link to the task's note with its separator,
     * and every internal link the user wrote. Operates on the
     * `.task-card__content` subtree only (other card chrome — time, child
     * count, checkbox — stays legible). Every draw starts from a freshly
     * built content subtree, so no restore is necessary. Laying it again on
     * the same subtree changes only text that came in since: the first run
     * already holds the mask, the rest are empty and the links hidden. That
     * is what the draw relies on to mask late content (`render`).
     *
     * Mirrors the old ExportUtils.applyMasking logic but as a forward-only
     * render-time transform — masking is now a live visual mode, not an
     * export-time DOM walk-and-restore.
     */
    private static applyMaskToContent(contentEl: HTMLElement, maskText: string): void {
        const listItem = contentEl.querySelector('.task-list-item');
        if (!listItem) return;

        // Walk the visible text nodes: replace the first run with the mask,
        // strip the rest. Skip time / child-notation / checkbox / link texts
        // so the structural cues stay readable.
        let replaced = false;
        const walker = document.createTreeWalker(listItem, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        let n: Text | null;
        while ((n = walker.nextNode() as Text | null)) textNodes.push(n);

        for (const textNode of textNodes) {
            const parent = textNode.parentElement;
            if (parent?.closest(`.task-card__time, .task-card__child-notation, input, .${FILE_LINK_CLASS}, .internal-link`)) continue;
            if (!textNode.textContent?.trim()) continue;

            if (!replaced) {
                textNode.textContent = maskText;
                replaced = true;
            } else {
                textNode.textContent = '';
            }
        }

        for (const el of Array.from(listItem.querySelectorAll<HTMLElement>(`.${FILE_LINK_CLASS}, .internal-link`))) {
            el.style.display = 'none';
        }
    }
}
