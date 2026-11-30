/**
 * A stand-in DOM, built in node, that keeps a focus and takes elements out
 * in the order Chromium (Obsidian's Electron) does, for a form that builds
 * its rows anew while one of its inputs holds the focus:
 *
 * - Taking out an element that holds the focus moves the focus to the body
 *   and sends `blur` to the element that had it, at once, before the
 *   element is taken out; a listener that runs then may change the parent.
 *   An element no longer the parent's child by the time it would be taken
 *   out throws `NotFoundError`, as `removeChild` does.
 * - `empty()` takes the children out from the last, as Obsidian's does
 *   (`Node.prototype.empty` in its `app.js`).
 * - `focus()` sends `blur` to the element that had the focus, with the
 *   element focused now as its `relatedTarget`. It leaves the text's
 *   selection where it was, at the start of a field never focused.
 * - A press (`press`) is a `mousedown`, whose default, unless prevented,
 *   focuses the element, then a `click`, as Chromium's pointer press is;
 *   an element taken out of the document meanwhile is under the pointer no
 *   more, and has no click. `blur()` takes the focus to the body.
 * - A field's text is selected (`select`, `setSelectionRange`), and the
 *   field scrolled in itself (`scrollLeft`, `scrollTop`), as an input's.
 * - An event is heard by the listeners put on in the capture phase of the
 *   target's ancestors, from the top, then by the target's own; one that
 *   bubbles (`bubbles`, as an input and a keydown do) is heard after by the
 *   ancestors' other listeners, from the nearest, and one that does not (a
 *   blur) is not. A listener put on with a `signal` is taken off once the
 *   signal aborts; one taken off while the event is on its way is not
 *   called, as a browser does not call it. The event's `target` is the
 *   element it is sent to. `stopPropagation` lets the element it is at
 *   finish and goes no further; `stopImmediatePropagation` stops at once.
 * - `click()` sends a `click` that bubbles, as a script's click does, and
 *   none to a disabled element.
 * - A click is cancelable, and does what Chromium's does by default: a
 *   radio button (`input` of the type `radio`) not disabled is checked
 *   before the click is sent; where its default is prevented, the radio
 *   button of its group checked before is checked again once the click is
 *   heard (it alone unchecked where none was, and none checked where that
 *   one left the group), and where it is not, it is sent a `change` if it
 *   is checked otherwise now than before the click (a listener may have
 *   set it back). A click on a label around one, its default not
 *   prevented, focuses the radio button and clicks it, unless the click was
 *   on it, or it is disabled.
 * - A radio button checked unchecks the others of its group: those of the
 *   same `name` under the same root.
 * - An element has the tag `createEl` made it with (`tagName`); an input's
 *   type is its `type` attribute.
 */
type Listener = (e: Event) => void;
interface Entry { fn: Listener; capture: boolean }
type ListenerOptions = boolean | { capture?: boolean; signal?: AbortSignal };

export class FocusDoc {
    readonly body: FocusEl;
    activeElement: FocusEl;

    constructor() {
        this.body = new FocusEl(this);
        this.activeElement = this.body;
    }

    /** A root element, under the body, to build in. */
    root(): FocusEl {
        return this.body.createDiv();
    }
}

export class FocusEl {
    readonly children: FocusEl[] = [];
    parent: FocusEl | null = null;
    readonly classes = new Set<string>();
    readonly attrs = new Map<string, string>();
    readonly dataset: Record<string, string> = {};
    private readonly listeners = new Map<string, Entry[]>();
    text = '';
    value = '';
    disabled = false;
    placeholder = '';
    readonly style: Record<string, string> = {};
    selectionStart: number | null = 0;
    selectionEnd: number | null = 0;
    scrollLeft = 0;
    scrollTop = 0;
    scrollWidth = 0;
    scrollHeight = 0;
    /** Hidden by its attribute, as the overlay's foot reads its rows. */
    hidden = false;
    /** The element's tag, as `createEl` was given it, upper-cased as an HTML element's is. */
    tagName = 'DIV';

    constructor(readonly ownerDocument: FocusDoc, cls = '') {
        cls.split(/\s+/).filter(Boolean).forEach(c => this.classes.add(c));
    }

    get lastChild(): FocusEl | null {
        return this.children[this.children.length - 1] ?? null;
    }

    createDiv(o: { cls?: string; text?: string } = {}): FocusEl {
        const el = new FocusEl(this.ownerDocument, o.cls);
        el.text = o.text ?? '';
        el.parent = this;
        this.children.push(el);
        return el;
    }
    createEl(tag: string, o: { cls?: string; text?: string; type?: string; placeholder?: string; attr?: Record<string, string> } = {}): FocusEl {
        const el = this.createDiv(o);
        el.tagName = tag.toUpperCase();
        if (o.type !== undefined) el.setAttribute('type', o.type);
        if (o.placeholder !== undefined) el.placeholder = o.placeholder;
        for (const [k, v] of Object.entries(o.attr ?? {})) el.setAttribute(k, v);
        return el;
    }
    createSpan(o: { cls?: string; text?: string; attr?: Record<string, string> } = {}): FocusEl {
        return this.createEl('span', o);
    }
    /** Move `child` to the end of this element's children, from wherever it was. */
    appendChild(child: FocusEl): FocusEl {
        if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
        child.parent = this;
        this.children.push(child);
        return child;
    }
    /** Put `child` before `before` among this element's children, from wherever it was. */
    insertBefore(child: FocusEl, before: FocusEl | null): FocusEl {
        this.appendChild(child);
        if (before) {
            this.children.pop();
            this.children.splice(this.children.indexOf(before), 0, child);
        }
        return child;
    }
    /** The element after this one among its parent's children; null for the last, or one with no parent. */
    get nextElementSibling(): FocusEl | null {
        const siblings = this.parent?.children;
        return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    get parentElement(): FocusEl | null {
        return this.parent;
    }
    /** Taken out of its parent, as Obsidian's `detach` does; nothing when it has none. */
    detach(): void {
        this.parent?.removeChild(this);
    }
    /** Put `nodes` after this element, in their order, from wherever they were. */
    after(...nodes: FocusEl[]): void {
        const parent = this.parent!;
        let next = parent.children[parent.children.indexOf(this) + 1] ?? null;
        for (const node of nodes) {
            if (node === next) next = parent.children[parent.children.indexOf(node) + 1] ?? null;
            else parent.insertBefore(node, next);
        }
    }
    /** Put `node` in this element's place, this one taken out. */
    replaceWith(node: FocusEl): void {
        const parent = this.parent!;
        parent.insertBefore(node, this);
        parent.removeChild(this);
    }
    getBoundingClientRect(): { left: number; right: number; top: number; bottom: number } {
        return { left: 0, right: 0, top: 0, bottom: 0 };
    }
    appendText(text: string): void {
        this.createDiv().text = text;
    }
    setText(text: string): void { this.text = text; }
    addClass(...cls: string[]): void { cls.forEach(c => this.classes.add(c)); }
    removeClass(...cls: string[]): void { cls.forEach(c => this.classes.delete(c)); }
    toggleClass(cls: string, on: boolean): void {
        if (on) this.classes.add(cls);
        else this.classes.delete(cls);
    }
    get classList(): { contains(c: string): boolean; add(c: string): void; remove(c: string): void; toggle(c: string, on: boolean): void } {
        return {
            contains: (c) => this.classes.has(c),
            add: (c) => this.addClass(c),
            remove: (c) => this.removeClass(c),
            toggle: (c, on) => this.toggleClass(c, on),
        };
    }
    /** Shown or hidden, as Obsidian's `toggle` does by the display. */
    toggle(show: boolean): void { this.style.display = show ? '' : 'none'; }
    setAttribute(k: string, v: string): void { this.attrs.set(k, v); }
    removeAttribute(k: string): void { this.attrs.delete(k); }

    /** Whether the element is under the document's body. */
    get isConnected(): boolean {
        return this.ownerDocument.body.contains(this);
    }

    contains(el: FocusEl | null): boolean {
        for (let at = el; at; at = at.parent) if (at === this) return true;
        return false;
    }

    removeChild(child: FocusEl): FocusEl {
        const doc = this.ownerDocument;
        const had = doc.activeElement;
        if (had !== doc.body && child.contains(had)) {
            doc.activeElement = doc.body;
            had.dispatchEvent(focusEvent('blur', null));
        }
        const at = this.children.indexOf(child);
        if (at === -1) throw new DOMException('The node to be removed is not a child of this node.', 'NotFoundError');
        this.children.splice(at, 1);
        child.parent = null;
        return child;
    }

    empty(): void {
        while (this.lastChild) this.removeChild(this.lastChild);
    }

    focus(): void {
        const doc = this.ownerDocument;
        const had = doc.activeElement;
        if (had === this) return;
        doc.activeElement = this;
        if (had !== doc.body) had.dispatchEvent(focusEvent('blur', this));
    }

    /** The focus taken out of the element, to the body, as `blur()` does; nothing when it does not hold it. */
    blur(): void {
        const doc = this.ownerDocument;
        if (doc.activeElement !== this) return;
        doc.activeElement = doc.body;
        this.dispatchEvent(focusEvent('blur', null));
    }

    /**
     * Pressed as a pointer presses a button: a `mousedown`, whose default,
     * unless a listener prevents it, focuses the element, then a `click`,
     * unless the element was taken out of the document meanwhile.
     */
    press(): void {
        const down = new Event('mousedown', { bubbles: true, cancelable: true });
        this.dispatchEvent(down);
        if (!down.defaultPrevented) this.focus();
        if (this.isConnected) this.sendClick();
    }

    private isChecked = false;

    /** Whether the element is a radio button checked. */
    get checked(): boolean {
        return this.isChecked;
    }
    /** Checked, a radio button unchecks the others of its group. */
    set checked(on: boolean) {
        this.isChecked = on;
        if (on) for (const other of groupOf(this)) if (other !== this) other.isChecked = false;
    }

    /** Send a `click` to the element, and do what its default does: a radio button checked, a label's radio button clicked. */
    private sendClick(): void {
        const radio = isRadio(this) && !this.disabled;
        const was = this.checked;
        const before = radio ? [this, ...groupOf(this)].find(one => one.checked) ?? null : null;
        if (radio) this.checked = true;
        const click = new Event('click', { bubbles: true, cancelable: true });
        this.dispatchEvent(click);
        if (click.defaultPrevented) {
            if (!radio) return;
            if (!before) this.checked = false;
            else if (before === this || groupOf(this).includes(before)) before.checked = true;
            return;
        }
        if (radio && this.checked !== was) this.dispatchEvent(new Event('change', { bubbles: true }));
        let label: FocusEl | null = this;
        while (label && label.tagName !== 'LABEL') label = label.parent;
        const control = label ? radioIn(label) : null;
        if (!control || control === this || control.disabled) return;
        control.focus();
        control.sendClick();
    }

    addEventListener(type: string, fn: Listener, opts?: ListenerOptions): void {
        const capture = typeof opts === 'boolean' ? opts : opts?.capture ?? false;
        const signal = typeof opts === 'object' ? opts.signal : undefined;
        if (signal?.aborted) return;
        const entry: Entry = { fn, capture };
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), entry]);
        signal?.addEventListener('abort', () => {
            this.listeners.set(type, (this.listeners.get(type) ?? []).filter(e => e !== entry));
        });
    }
    removeEventListener(type: string, fn: Listener): void {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter(e => e.fn !== fn));
    }
    dispatchEvent(e: Event): boolean {
        if (e.target === null) Object.defineProperty(e, 'target', { value: this });
        const path: FocusEl[] = [];
        for (let at = this.parent; at; at = at.parent) path.unshift(at);
        let stopped: 'here' | 'now' | null = null;
        e.stopPropagation = () => { stopped ??= 'here'; };
        e.stopImmediatePropagation = () => { stopped = 'now'; };
        /** Call `el`'s listeners of the phase, those it still has as each is reached, till the event is stopped. */
        const hear = (el: FocusEl, capture: boolean | null) => {
            if (stopped) return;
            for (const entry of el.listeners.get(e.type) ?? []) {
                if (stopped === 'now') return;
                if ((capture === null || entry.capture === capture) && (el.listeners.get(e.type) ?? []).includes(entry)) entry.fn(e);
            }
        };
        for (const el of path) hear(el, true);
        hear(this, null);
        if (e.bubbles) for (const el of [...path].reverse()) hear(el, false);
        return true;
    }

    /** Clicked by script, as `HTMLElement.click()` is: a `click` that bubbles, and none on a disabled element. */
    click(): void {
        if (this.disabled) return;
        this.sendClick();
    }

    getAttribute(k: string): string | null {
        return this.attrs.get(k) ?? null;
    }

    /** The descendants with the class `cls`, in order. */
    findAll(cls: string): FocusEl[] {
        return this.children.flatMap(child => [...(child.classes.has(cls) ? [child] : []), ...child.findAll(cls)]);
    }
    /** The first descendant with the class `cls`. */
    find(cls: string): FocusEl | null {
        return this.findAll(cls)[0] ?? null;
    }

    /** The first descendant a selector of one class (`.name`) names; other selectors are not kept. */
    querySelector(selector: string): FocusEl | null {
        const m = /^\.([\w-]+)$/.exec(selector);
        if (!m) throw new Error(`focusDom keeps no selector but one class: ${selector}`);
        return this.find(m[1]);
    }

    select(): void { this.setSelectionRange(0, this.value.length); }
    setSelectionRange(start: number, end: number): void {
        this.selectionStart = start;
        this.selectionEnd = end;
    }

    /** Type `text` as a person does: the value, then an `input` event. */
    type(text: string): void {
        this.value = text;
        this.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { isComposing: false }));
    }
    enter(): void {
        this.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Enter', keyCode: 13, isComposing: false }));
    }
}

function isRadio(el: FocusEl): boolean {
    return el.tagName === 'INPUT' && el.getAttribute('type') === 'radio';
}

/** The other radio buttons of `radio`'s group: of its `name`, under its root; none for one with no name, or no radio button. */
function groupOf(radio: FocusEl): FocusEl[] {
    const name = radio.getAttribute('name');
    if (!isRadio(radio) || !name) return [];
    let root = radio;
    while (root.parent) root = root.parent;
    const found: FocusEl[] = [];
    const visit = (el: FocusEl) => {
        for (const child of el.children) {
            if (child !== radio && isRadio(child) && child.getAttribute('name') === name) found.push(child);
            visit(child);
        }
    };
    visit(root);
    return found;
}

/** The first radio button under `el`, in the order of the document. */
function radioIn(el: FocusEl): FocusEl | null {
    for (const child of el.children) {
        if (isRadio(child)) return child;
        const found = radioIn(child);
        if (found) return found;
    }
    return null;
}

function focusEvent(type: string, relatedTarget: FocusEl | null): Event {
    return Object.assign(new Event(type), { relatedTarget });
}

export function asEl(el: FocusEl): HTMLElement & HTMLInputElement {
    return el as unknown as HTMLElement & HTMLInputElement;
}
