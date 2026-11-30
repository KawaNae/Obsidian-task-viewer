import type { ExportTargetSpec } from './ExportTypes';
import { descriptorOf, type ExportableViewType } from '../../views/ViewDescriptors';

export interface ViewExportDescriptor {
    containerSelector: string;
    spec: ExportTargetSpec;
}

/**
 * What to capture of each view that exports an image. Which views do is the
 * view table's `exportable`; keyed by the type read from it, a view marked
 * exportable without a target here is a compile error.
 */
const EXPORT_DESCRIPTORS: Record<ExportableViewType, ViewExportDescriptor> = {
    'timeline-view': {
        containerSelector: '.timeline-view',
        spec: {
            scrollAreas: ['.timeline-grid'],
            overflowParents: '.timeline-view',
        },
    },
    'calendar-view': {
        containerSelector: '.cal-grid',
        spec: {
            scrollAreas: ['.cal-grid__body'],
            overflowParents: '.calendar-view, .cal-grid',
        },
    },
    'schedule-view': {
        containerSelector: '.schedule-view',
        spec: {
            scrollAreas: ['.schedule-view__body-scroll'],
            overflowParents: '.schedule-view, .schedule-view__body-scroll',
        },
    },
    // The board alone, every card of every column: each column's body is
    // grown to its cards, and the board, which scrolls across, to its columns.
    'kanban-view': {
        containerSelector: '.kanban-board',
        spec: {
            scrollAreas: ['.kanban-board__column-body'],
            overflowParents: '.kanban-board',
            extraExpand: (container, restoreFns) => {
                const origWidth = container.style.width;
                // Its scroll is lifted by now, and a box that does not scroll
                // counts no padding past its last column in its scrollWidth.
                const endPadding = parseFloat(getComputedStyle(container).paddingRight) || 0;
                container.style.width = `${container.scrollWidth + endPadding}px`;
                restoreFns.push(() => { container.style.width = origWidth; });
            },
        },
    },
};

export function exportDescriptorFor(viewType: string): ViewExportDescriptor | undefined {
    return descriptorOf(viewType)?.exportable
        ? EXPORT_DESCRIPTORS[viewType as ExportableViewType]
        : undefined;
}

export function resolveExportContainer(
    contentEl: HTMLElement,
    descriptor: ViewExportDescriptor,
): HTMLElement | null {
    const sel = descriptor.containerSelector;
    if (contentEl.matches(sel)) return contentEl;
    return contentEl.querySelector<HTMLElement>(sel);
}
