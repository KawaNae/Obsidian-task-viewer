import { type App, type Component, setIcon } from 'obsidian';
import { type TaskViewerSettings, isCompleteStatusChar } from '../../types';
import type { ChildRenderItem } from './types';
import type { CardRows } from './CardRows';
import type { CheckboxWiring } from './CheckboxWiring';
import { NotationUtils } from './NotationUtils';
import { touchCard } from './CardHold';
import type { CardKey, ExpandedCards } from './CardKey';
import { appendToLine, renderCardMarkdown, type LateContent } from './CardMarkdown';
import { t } from '../../i18n';

export type ChildMenuCallback = (taskId: string, x: number, y: number) => void;

function countChildCompletion(
    items: ChildRenderItem[],
    rows: Pick<CardRows, 'getTask'>,
    settings: TaskViewerSettings
): { completed: number; total: number } {
    let completed = 0;
    let total = 0;
    for (const item of items) {
        if (!item.isCheckbox || !item.handler) continue;
        total++;
        const child = rows.getTask(item.handler.taskId);
        if (child && isCompleteStatusChar(child.statusChar, settings.statusDefinitions)) {
            completed++;
        }
    }
    return { completed, total };
}

/**
 * Renders child sections from ChildRenderItem[].
 *
 * What a drawn section binds asks for names when it is used, not when it is
 * drawn: the section is kept while it shows the same items, across readings
 * that rename the tasks behind them (`CardHold`). `nameAt(i)` answers the
 * name behind `items[i]`.
 *
 * A section is drawn whole when its draw returns: the notation and the
 * checkboxes are laid on the markdown at once (`renderCardMarkdown`). What a
 * draw returns tells only when the late content is in (`LateContent`).
 *
 * The count of a collapsed section reads whether each child is done from
 * the card's rows (`CardRows`), as its items were built from them.
 *
 * On a card nothing is done on (`RenderOptions.rows`), no checkbox is wired
 * and no child's ⋯ is drawn.
 */
export class ChildSectionRenderer {
    constructor(
        private app: App,
        private checkboxWiring: CheckboxWiring,
        private readonly onChildMenuClick: ChildMenuCallback,
    ) {}

    renderCollapsed(
        contentContainer: HTMLElement,
        items: ChildRenderItem[],
        rows: Pick<CardRows, 'getTask'>,
        nameAt: (index: number) => string | undefined,
        expanded: ExpandedCards,
        keyOf: () => CardKey,
        filePath: string,
        component: Component,
        settings: TaskViewerSettings,
        inert: boolean,
        parentStartDate?: string,
    ): LateContent {
        const { completed, total } = countChildCompletion(items, rows, settings);
        const label = `${completed}/${total}`;
        const wasExpanded = expanded.has(keyOf());

        const toggle = contentContainer.createDiv('task-card__children-toggle');
        const childrenContainer = contentContainer.createDiv('task-card__children');

        if (wasExpanded) {
            toggle.innerHTML = `<span class="task-card__children-toggle-icon">▼</span> ${label}`;
            toggle.dataset.collapsed = 'false';
            childrenContainer.addClass('task-card__children--expanded');
        } else {
            toggle.innerHTML = `<span class="task-card__children-toggle-icon">▶</span> ${label}`;
            toggle.dataset.collapsed = 'true';
            childrenContainer.addClass('task-card__children--collapsed');
        }

        const late = this.renderAndPostProcess(childrenContainer, items, nameAt, filePath, component, inert, parentStartDate);
        if (!inert) this.checkboxWiring.wireChildCheckboxes(childrenContainer, items, settings, nameAt);

        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            touchCard(toggle);
            const isCollapsed = toggle.dataset.collapsed === 'true';
            if (isCollapsed) {
                toggle.dataset.collapsed = 'false';
                toggle.innerHTML = `<span class="task-card__children-toggle-icon">▼</span> ${label}`;
                childrenContainer.removeClass('task-card__children--collapsed');
                childrenContainer.addClass('task-card__children--expanded');
                expanded.set(keyOf(), true);
            } else {
                toggle.dataset.collapsed = 'true';
                toggle.innerHTML = `<span class="task-card__children-toggle-icon">▶</span> ${label}`;
                childrenContainer.removeClass('task-card__children--expanded');
                childrenContainer.addClass('task-card__children--collapsed');
                expanded.set(keyOf(), false);
            }
        });
        return late;
    }

    renderParentWithChildren(
        contentContainer: HTMLElement,
        parentLine: string,
        items: ChildRenderItem[],
        nameAt: (index: number) => string | undefined,
        filePath: string,
        component: Component,
        settings: TaskViewerSettings,
        inert: boolean,
        parentStartDate?: string
    ): LateContent {
        const childTexts = items.map((item) => item.markdown);
        const fullText = [parentLine, ...childTexts].join('\n');
        const late = renderCardMarkdown(this.app, fullText, contentContainer, filePath, component);

        // Parent checkbox occupies the first task-list-item, so child mapping starts at offset=1.
        this.decorateChildLines(contentContainer, items, nameAt, inert, parentStartDate, 1);
        if (!inert) this.checkboxWiring.wireChildCheckboxesWithOffset(contentContainer, items, settings, 1, nameAt);
        return late;
    }

    private renderAndPostProcess(
        container: HTMLElement,
        items: ChildRenderItem[],
        nameAt: (index: number) => string | undefined,
        filePath: string,
        component: Component,
        inert: boolean,
        parentStartDate?: string
    ): LateContent {
        const markdown = items.map((item) => item.markdown).join('\n');
        const late = renderCardMarkdown(this.app, markdown, container, filePath, component);
        this.decorateChildLines(container, items, nameAt, inert, parentStartDate, 0);
        this.markPropertyLines(container, items);
        return late;
    }

    /**
     * Lay on each drawn child task's line what is not in its markdown: its
     * completion (`data-completion`, `ChildRenderItem.completion`), and its
     * ⋯ button or its notation. The task lines are matched to the items in
     * order, after the first `checkboxOffset` lines of the container.
     */
    private decorateChildLines(
        container: HTMLElement,
        items: ChildRenderItem[],
        nameAt: (index: number) => string | undefined,
        inert: boolean,
        parentStartDate?: string,
        checkboxOffset: number = 0
    ): void {
        const taskListItems = container.querySelectorAll('.task-list-item');
        let checkboxIndex = 0;

        for (let i = 0; i < items.length; i++) {
            if (!items[i].isCheckbox) continue;

            const item = items[i];
            const domIndex = checkboxOffset + checkboxIndex;
            checkboxIndex++;

            if (domIndex >= taskListItems.length) continue;
            const line = taskListItems[domIndex] as HTMLElement;
            if (item.completion) line.dataset.completion = item.completion;

            const handler = item.handler;
            const isTask = handler && handler.type === 'task';

            // For tasks: show ⋯ menu button, on a card things are done on
            // For items with notation: show notation text
            let el: HTMLElement;
            if (isTask) {
                if (inert) continue;
                const index = i;
                el = this.createChildMenuButton(() => nameAt(index));
            } else if (item.notation) {
                el = document.createElement('span');
                el.className = 'task-card__child-notation';
                el.textContent = NotationUtils.formatChildNotation(item.notation, parentStartDate);
            } else {
                continue;
            }

            appendToLine(line, el);
        }
    }

    private createChildMenuButton(nameOf: () => string | undefined): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.className = 'tv-icon-btn task-card__child-menu-btn';
        btn.setAttribute('aria-label', t('aria.taskMenu'));
        btn.setAttribute('tabindex', '-1');

        const span = document.createElement('span');
        btn.appendChild(span);
        setIcon(span, 'more-horizontal');

        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const name = nameOf();
            if (name === undefined) return;
            const rect = btn.getBoundingClientRect();
            this.onChildMenuClick(name, rect.left, rect.bottom);
        });

        btn.addEventListener('mousedown', (e) => {
            e.preventDefault();
        });

        return btn;
    }

    /**
     * Add CSS class to rendered list items that represent key-value properties.
     * Non-checkbox items render as plain <li> (without .task-list-item).
     */
    private markPropertyLines(container: HTMLElement, items: ChildRenderItem[]): void {
        const allLis = container.querySelectorAll<HTMLElement>('li:not(.task-list-item)');
        let liIdx = 0;
        for (const item of items) {
            if (item.isCheckbox) continue; // checkbox items are .task-list-item, skip
            if (liIdx >= allLis.length) break;
            if (item.propertyKey) {
                allLis[liIdx].dataset.propertyKey = item.propertyKey;
            }
            liIdx++;
        }
    }
}
