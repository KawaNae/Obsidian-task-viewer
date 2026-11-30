import { Notice } from 'obsidian';
import type { ViewExportOptions, ExportTargetSpec } from './ExportTypes';
import { ExportUtils } from './ExportUtils';
import { saveExportImage } from './ExportSave';
import { logError } from '../../log/log';
import { t } from '../../i18n';

export interface CaptureResult {
    blob: Blob;
    width: number;
    height: number;
    clamped: boolean;
    actualWidth: number;
    actualHeight: number;
}

/**
 * One-shot view-to-PNG export. Always captures the **full content** (the entire
 * scrollHeight), not just the visible viewport — the "visible area" mode lived
 * here historically but produced unreliable results because html-to-image
 * cannot honor scrollTop/clip through its foreignObject pipeline. Users wanting
 * a viewport-accurate image should use the OS screenshot tool instead.
 *
 * Masking is **not** applied here. It is a render-time visual mode of the live
 * view (`TaskCardRenderer.applyMaskToContent`), so the clone inherits whichever
 * masked/unmasked state the live DOM has.
 */
export class ViewExporter {
    static readonly MAX_EXPORT_ELEMENTS = 20000;

    /**
     * Clone (with the pictures of its canvases, without what the image
     * leaves out), expand scroll areas, and capture to Blob.
     * Throws on failure — caller handles UX (Notice, logging).
     */
    static async captureExpanded(container: HTMLElement, spec: ExportTargetSpec): Promise<CaptureResult> {
        const elementCount = container.querySelectorAll('*').length + 1;
        if (elementCount > ViewExporter.MAX_EXPORT_ELEMENTS) {
            throw new Error(
                `Too many DOM elements to export (${elementCount.toLocaleString()}). ` +
                `The limit is ${ViewExporter.MAX_EXPORT_ELEMENTS.toLocaleString()} elements. ` +
                `Reduce the number of visible tasks by applying a filter or narrowing the date range.`,
            );
        }

        const clone = container.cloneNode(true) as HTMLElement;
        ExportUtils.copyCanvases(container, clone);
        ExportUtils.leaveOutOfImage(clone);
        clone.style.position = 'absolute';
        clone.style.left = '-99999px';
        clone.style.top = '0';
        clone.style.width = `${container.offsetWidth}px`;
        clone.style.height = `${container.offsetHeight}px`;
        // The room left under a scroll area for the phone's navigation bar
        // is for the screen, not for the image: grown to its full height, the
        // area would bring it in as an empty band at the bottom.
        clone.style.setProperty('--tv-view-bottom-spacing', '0px');
        container.parentElement!.appendChild(clone);

        try {
            const restoreFns: (() => void)[] = [];

            for (const sel of spec.scrollAreas) {
                const matches = clone.matches(sel) ? [clone] : [];
                const descendants = Array.from(clone.querySelectorAll<HTMLElement>(sel));
                for (const area of [...matches, ...descendants]) {
                    ExportUtils.expandScrollArea(area, restoreFns);
                }
            }

            ExportUtils.expandOverflowParents(clone, spec.overflowParents, restoreFns);
            ExportUtils.expandContainer(clone, restoreFns);
            spec.extraExpand?.(clone, restoreFns);

            const width = clone.offsetWidth;
            const height = clone.offsetHeight;
            const PIXEL_RATIO = 2;
            const CANVAS_LIMIT = 16384;
            const canvasW = width * PIXEL_RATIO;
            const canvasH = height * PIXEL_RATIO;
            const clamped = canvasW > CANVAS_LIMIT || canvasH > CANVAS_LIMIT;
            let actualWidth = canvasW;
            let actualHeight = canvasH;
            if (clamped) {
                if (canvasW > CANVAS_LIMIT && canvasH > CANVAS_LIMIT) {
                    if (canvasW > canvasH) {
                        actualHeight = Math.round(canvasH * CANVAS_LIMIT / canvasW);
                        actualWidth = CANVAS_LIMIT;
                    } else {
                        actualWidth = Math.round(canvasW * CANVAS_LIMIT / canvasH);
                        actualHeight = CANVAS_LIMIT;
                    }
                } else if (canvasW > CANVAS_LIMIT) {
                    actualHeight = Math.round(canvasH * CANVAS_LIMIT / canvasW);
                    actualWidth = CANVAS_LIMIT;
                } else {
                    actualWidth = Math.round(canvasW * CANVAS_LIMIT / canvasH);
                    actualHeight = CANVAS_LIMIT;
                }
            }
            try {
                const blob = await ExportUtils.captureToBlob(clone);
                return { blob, width, height, clamped, actualWidth, actualHeight };
            } catch (err) {
                if (err instanceof Error && err.message.includes('Invalid string length')) {
                    throw new Error(
                        `Image export failed: the view content is too large to serialize ` +
                        `(${elementCount.toLocaleString()} elements). ` +
                        `Reduce the number of visible tasks by applying a filter or narrowing the date range.`,
                    );
                }
                throw err;
            }
        } finally {
            clone.remove();
        }
    }

    /** UI entry point: shows progress Notice, captures, saves, shows result. */
    static async exportAsPng(options: ViewExportOptions, spec: ExportTargetSpec): Promise<void> {
        const { app, container, filename, folder } = options;
        const progress = new Notice(t('notice.exportingImage'), 0);

        try {
            const { blob } = await ViewExporter.captureExpanded(container, spec);
            const filePath = await saveExportImage(app, blob, folder, filename);
            progress.hide();
            new Notice(t('notice.imageSaved', { path: filePath }));
        } catch (err) {
            logError(`[ViewExporter] Export failed: ${(err as Error)?.message ?? err}`);
            progress.hide();
            new Notice(t('notice.exportFailed'));
        }
    }
}
