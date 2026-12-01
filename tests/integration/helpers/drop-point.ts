/**
 * JavaScript that defines, in a snippet `obsidian eval` runs, a check of the
 * point a drag made of dispatched pointer events is let go at.
 *
 * The drags of the views read what is under the point they are let go at
 * (`elementFromPoint`), not the target the events were dispatched to. A
 * point covered by something the test did not aim at, as a floating widget
 * left on the window, is then a drop on that thing: a drop expected to
 * write fails with no word of why, and one expected to write nothing passes
 * for the wrong reason.
 *
 * - `pointIn(within, p)`: throws when what is under the point `p` is not
 *   `within` or in it, naming what is there and the outermost element it is
 *   in under `body`. Call it before the press, nothing sent yet
 */
export const DROP_POINT = `
const pointIn = (within, p) => {
    const at = document.elementFromPoint(p.x, p.y);
    if (within.contains(at)) return;
    const name = e => {
        if (!e) return 'nothing';
        const cls = typeof e.className === 'string' ? e.className : (e.getAttribute('class') ?? '');
        return e.tagName.toLowerCase() + (cls.trim() ? '.' + cls.trim().split(/\\s+/).join('.') : '');
    };
    let outer = at;
    while (outer && outer.parentElement && outer.parentElement !== document.body) outer = outer.parentElement;
    const where = outer && outer !== at ? ' (in ' + name(outer) + ')' : '';
    throw new Error('the drop point (' + Math.round(p.x) + ', ' + Math.round(p.y) + ') is on ' + name(at) + where + ', not in ' + name(within));
};
`;
