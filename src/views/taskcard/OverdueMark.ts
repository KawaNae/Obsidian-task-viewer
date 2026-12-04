import type { OverdueLevel } from '../../services/display/TaskStatusQuery';
import { t } from '../../i18n';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The class of a card's overdue mark, the box its glyph fills. */
export const OVERDUE_MARK_CLASS = 'task-card__overdue-icon';

/**
 * The glyph of each overdue level, on lucide's 24-unit grid: a filled shape
 * (`fill`) and the strokes cut out of it (`cut`). Past the due, a circle with
 * a cross (lucide's `circle-x`); past the end, a triangle with an
 * exclamation mark (`triangle-alert`). Filled, the two shapes still tell
 * apart where the card is small or seen at a glance; drawn in lines only,
 * they read as one.
 *
 * The plugin holds the shapes, rather than filling the icons Obsidian ships,
 * so what is filled and what is cut does not hang on how a later lucide
 * draws them.
 */
const GLYPHS: Record<Exclude<OverdueLevel, 'none'>, { fill: [string, Record<string, string>]; cut: string[] }> = {
    'past-due': {
        fill: ['circle', { cx: '12', cy: '12', r: '10' }],
        cut: ['m15 9-6 6', 'm9 9 6 6'],
    },
    'past-end': {
        fill: ['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
        cut: ['M12 9v4', 'M12 17h.01'],
    },
};

/**
 * What a card's overdue mark says to a screen reader, and in its tooltip
 * (Obsidian shows an element's `aria-label` on hover): the mark is an icon,
 * with no text of its own.
 */
function overdueLabel(level: OverdueLevel): string {
    return level === 'past-due' ? t('aria.pastDue') : t('aria.pastEnd');
}

function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
}

/**
 * A card's overdue mark: the glyph of its level in a box named for it.
 * The stylesheet fills the shape in the mark's colour and draws the cut in
 * the card's surface (`_task-card.css`). Null for a card not overdue.
 */
export function createOverdueMark(level: OverdueLevel): HTMLElement | null {
    if (level === 'none') return null;
    const glyph = GLYPHS[level];
    const el = document.createElement('span');
    el.className = OVERDUE_MARK_CLASS;
    // A span with no role cannot be named (ARIA 1.2); the icon is an image.
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', overdueLabel(level));
    // As lucide's icons are drawn, so the theme's icon stroke holds for it too (`svg-icon`).
    const svg = svgEl('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        class: 'svg-icon',
    });
    const [tag, attrs] = glyph.fill;
    svg.appendChild(svgEl(tag, { ...attrs, class: 'task-card__overdue-fill' }));
    for (const d of glyph.cut) svg.appendChild(svgEl('path', { d, class: 'task-card__overdue-cut' }));
    el.appendChild(svg);
    return el;
}
