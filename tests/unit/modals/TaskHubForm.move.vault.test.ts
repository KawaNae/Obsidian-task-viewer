import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { VaultSession } from '../helpers/vaultSession';
import { MOVE_HUB_NOTE, openMoveHub, stubMoveHubGlobals, settle, tick } from '../helpers/moveHub';
import { t } from '../../../src/i18n';
import type { SendResult } from '../../../src/services/data/NoteOps';
import type { FocusEl } from '../helpers/focusDom';
import { valuesOf } from '../helpers/properties';

/**
 * The hub's form on a row the hub moves, with the source open on the move's
 * draft or not: what cancel and a close do while the move is under way,
 * when [Move] may be pressed while the source holds a text not taken in,
 * what the fields show of a value the draft did not take, and what of the
 * source's text is taken into the draft, and asked of. The host, the
 * move, the source mode and the form are real (`openMoveHub`).
 */

const lives: VaultSession[] = [];
beforeAll(stubMoveHubGlobals);
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { while (lives.length) lives.pop()!.dispose(); vi.restoreAllMocks(); });
const open = (...args: Parameters<typeof openMoveHub> extends [unknown, ...infer R] ? R : never) => openMoveHub(s => { lives.push(s); }, ...args);

/** The send held until the test answers it. */
function holdSend(h: Awaited<ReturnType<typeof open>>) {
    let answer!: (result: SendResult | 'send') => void;
    const send = h.noteOps.send.bind(h.noteOps);
    vi.spyOn(h.noteOps, 'send').mockImplementationOnce((req, opts) => new Promise<SendResult | 'send'>(resolve => { answer = resolve; })
        .then(result => (result === 'send' ? send(req, opts) : result)));
    return { answer: (result: SendResult | 'send') => answer(result) };
}

describe('cancel and a close while the move is under way', () => {
    it('cancel throws nothing away: the move not made keeps the draft, where the row goes and the source\'s text, no question put', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] a2', was: 1 }, { text: '- [ ] b', was: 2 }] });
        const send = holdSend(h);
        h.click(h.act());
        await settle();
        expect(h.host.draft()!.writing()).toBe(true);
        h.click(h.cancelButton());
        await settle();
        expect(h.move()).not.toBeNull();
        expect(h.ask()).toBeNull();
        send.answer({ kind: 'not-done', why: 'not moved' });
        await tick(20);
        expect(h.closed()).toBe(false);
        expect(h.move()).not.toBeNull();
        expect(h.state().phase).toBe('source');
        expect(h.editor().draft().children[0].text).toBe('- [ ] a2');
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row @2026-11-26', '    - [ ] a2', '    - [ ] b']);
        expect(h.move()!.changed()).toBe(true);
        expect(h.lines()[1]).toBe('- [ ] Row @2026-11-26');
    });

    it('cancel asked while it is under way, the move made closes the hub, as a close asked then', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        const send = holdSend(h);
        h.click(h.act());
        await settle();
        h.click(h.cancelButton());
        await settle();
        send.answer('send');
        await tick(20);
        expect(h.closed()).toBe(true);
        expect(h.lines()).toEqual(['# Tasks', '# Done', '- [ ] Row @2026-11-26', '    - [ ] a', '    - [ ] b', '- [ ] Other', '']);
    });

    it('a close asked while it is under way and the move not made stays, the move kept', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        const send = holdSend(h);
        h.click(h.act());
        await settle();
        h.form.beforeClose();
        send.answer({ kind: 'not-done', why: 'not moved' });
        await tick(20);
        expect(h.closed()).toBe(false);
        expect(h.move()).not.toBeNull();
    });
});

describe('[Move] while the source holds a text not taken in', () => {
    /** The timers keep a send whose row has no child `a` from being made. */
    const keepsA = (h: Awaited<ReturnType<typeof open>>) => h.setTimers(sending => (
        sending.from.some(note => !note.sent.some(line => line.trim() === '- [ ] a')) ? 'a timer keeps a' : null));

    it('refused by the timers on the text taken in, may be pressed again once the text is typed back, and moves it', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        keepsA(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] b', was: 2 }] });
        expect(h.act().disabled).toBe(false);
        h.click(h.act());
        await tick(20);
        expect(h.closed()).toBe(false);
        expect(h.host.draft()!.canWrite()).toBe(false);
        expect(h.act().disabled).toBe(true);
        h.editor().type({ children: [{ text: '- [ ] a', was: 1 }, { text: '- [ ] b', was: 2 }] });
        expect(h.act().disabled).toBe(false);
        h.click(h.act());
        await tick(20);
        expect(h.closed()).toBe(true);
        expect(h.lines()).toEqual(['# Tasks', '# Done', '- [ ] Row @2026-11-26', '    - [ ] a', '    - [ ] b', '- [ ] Other', '']);
    });

    it('says why the timers keep the text taken in where it says it out of the source, and not while a text is not taken in', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        keepsA(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] b', was: 2 }] });
        h.click(h.act());
        await tick(20);
        const said = () => h.move()!['shown']!.issues.filter(issue => issue.at === 'form').map(issue => issue.text);
        expect(said()).toContain('a timer keeps a');
        h.editor().type({ children: [{ text: '- [ ] b2', was: 2 }] });
        expect(said()).not.toContain('a timer keeps a');
    });

    it('with nothing not taken in, is as the draft says: refused by the timers, not pressed', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        keepsA(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] b', was: 2 }] });
        h.source.back();
        expect(h.act().disabled).toBe(true);
    });

    it('drawn again as a text not taken in is typed back to what the draft holds: not pressed again, as the timers refuse the draft', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        keepsA(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] b', was: 2 }] });
        h.source.back();
        expect(h.act().disabled).toBe(true);
        await h.source.enter();
        const taken = h.editor().draft();
        h.editor().type({ children: [{ text: '- [ ] b2', was: 1 }] });
        expect(h.act().disabled).toBe(false);
        h.editor().type({ children: taken.children });
        expect(h.act().disabled).toBe(true);
    });
});

/** A row with a property written twice: the draft refuses a change of it. */
const TWICE = ['# Tasks', '- [ ] Row', '    - area:: a', '    - area:: b', '# Done', ''];
/** {@link TWICE} with a property the draft takes changes of. */
const TWICE_X = ['# Tasks', '- [ ] Row', '    - area:: a', '    - area:: b', '    - x:: 1', '# Done', ''];

type Hub = Awaited<ReturnType<typeof open>>;

/** The add row's key and value fields. */
const addRow = (h: Hub) => h.root.find('task-hub__prop-add')!.findAll('tv-ctrl__text-input') as FocusEl[];

/** What is said under the fields, the form's own place left out. */
const rowSays = (h: Hub) => h.root.findAll('tv-form__says')
    .filter(says => !says.classes.has('tv-form__says--form'))
    .flatMap(says => says.children.map(child => child.text));

/** Why the add row refuses `area`: its key written twice stands as a row of its own. */
const AREA_HAS_ROW = t('issue.keyHasRow', { key: 'area' });

/** Whether the add row says it refuses `area`, under its key. */
const saysArea = (h: Hub) => rowSays(h).includes(AREA_HAS_ROW);

/** The property row labelled `key`. */
const rowOf = (h: Hub, key: string) => h.root.findAll('tv-form__row').find(row => row.find('tv-form__label')?.children.some(c => c.text === key));

/** The element the focus is on. */
const focused = (h: Hub) => (h.root as unknown as { ownerDocument: { activeElement: unknown } }).ownerDocument.activeElement;

/** Type `key` and `value` in the add row, and leave it for the name: the add row refuses `area`, which has a row. */
async function addRefused(h: Hub, key = 'area', value = 'zz') {
    const [keyInput, valueInput] = addRow(h);
    keyInput.focus();
    keyInput.type(key);
    valueInput.focus();
    valueInput.type(value);
    h.field('name').focus();
    await settle();
}

/** Type a name over the row's and leave it for the start: the draft refuses it, as {@link refuseName} has it do. */
async function typeRefused(h: Hub) {
    const name = h.field('name');
    name.focus();
    name.type('Typed');
    h.field('start').focus();
    await settle();
}

/** The draft refuses every change of the name, saying `why`. */
function refuseName(h: Hub, why = 'the name is refused') {
    const move = h.move()!;
    const put = move.put.bind(move);
    vi.spyOn(move, 'put').mockImplementation((updates) => {
        if (updates.content !== undefined) {
            move['deps'].host.refuse(why);
            return false;
        }
        return put(updates);
    });
}

describe('the add row while the row moves, on a key the draft\'s lines write twice', () => {
    it('refuses the key as it is read: the draft is not asked, what was typed stays, and why is said under the key, the focus where it went', async () => {
        const h = await open(TWICE);
        await h.begin();
        const put = vi.spyOn(h.move()!, 'put');
        await addRefused(h);
        const [keyInput, valueInput] = addRow(h);
        expect(put).not.toHaveBeenCalled();
        expect([keyInput.value, valueInput.value]).toEqual(['area', 'zz']);
        expect(saysArea(h)).toBe(true);
        expect(h.formSays()).toEqual([]);
        expect(focused(h)).toBe(h.field('name'));
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - area:: a', '    - area:: b']);
    });

    it('committed by Enter, leaves the add row as typed with the focus in it', async () => {
        const h = await open(TWICE);
        await h.begin();
        const [keyInput, valueInput] = addRow(h);
        keyInput.focus();
        keyInput.type('area');
        valueInput.focus();
        valueInput.type('zz');
        valueInput.enter();
        await settle();
        expect(addRow(h)).toEqual([keyInput, valueInput]);
        expect([keyInput.value, valueInput.value]).toEqual(['area', 'zz']);
        expect(focused(h)).toBe(valueInput);
        expect(saysArea(h)).toBe(true);
    });


    it('is asked of by [Cancel], as a text that does not read, and thrown away with the move', async () => {
        const h = await open(TWICE);
        await h.begin();
        await addRefused(h);
        h.click(h.cancelButton());
        await settle();
        expect(h.ask()).toBe(t('modal.hub.move.discardAsk'));
        h.click(h.foot.find('tv-form__discard'));
        await settle();
        expect(h.move()).toBeNull();
        expect(addRow(h).map(input => input.value)).toEqual(['', '']);
        expect(saysArea(h)).toBe(false);
        expect(h.lines()).toEqual(TWICE);
    });

    it('keeps [Move] from moving the row, as a text that does not read', async () => {
        const h = await open(TWICE);
        await h.begin();
        await h.toDone();
        await addRefused(h);
        h.click(h.act());
        await tick(30);
        expect(h.closed()).toBe(false);
        expect(saysArea(h)).toBe(true);
        expect(h.lines()).toEqual(TWICE);
    });
});

describe('a change the draft refuses while the row moves', () => {
    it('shows the draft\'s value in a field it refused, the field keeping the focus Enter left in it', async () => {
        const h = await open();
        await h.begin();
        refuseName(h);
        const name = h.field('name');
        name.focus();
        name.type('Typed');
        name.enter();
        await settle();
        expect(name.value).toBe('Row');
        expect(focused(h)).toBe(name);
        expect(rowSays(h)).toContain('the name is refused');
    });

    it('says why under the field it refused, until the draft changes', async () => {
        const h = await open();
        await h.begin();
        refuseName(h);
        await typeRefused(h);
        const name = h.field('name');
        expect(name.value).toBe('Row');
        expect(rowSays(h)).toContain('the name is refused');
        const start = h.field('start');
        start.focus();
        start.type('2026-11-28');
        h.field('end').focus();
        await settle();
        expect(h.host.task().startDate).toBe('2026-11-28');
        expect(rowSays(h)).not.toContain('the name is refused');
    });

    it('leaves another field\'s change, taken by Enter after a refusal, with the focus in its field', async () => {
        const h = await open(TWICE_X);
        await h.begin();
        refuseName(h);
        await typeRefused(h);
        const x = h.field('property:x');
        x.focus();
        x.type('2');
        x.enter();
        await settle();
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - area:: a', '    - area:: b', '    - x:: 2']);
        expect(focused(h)).toBe(x);
        expect(h.field('property:x')).toBe(x);
    });

    it('puts in no text another field holds typed when a change is taken', async () => {
        const h = await open();
        await h.begin();
        const name = h.field('name');
        name.focus();
        name.type('Typed');
        await h.host.put({ startDate: '2026-11-27' });
        await settle();
        expect(h.host.task().content).toBe('Row');
        expect(name.value).toBe('Typed');
        expect(focused(h)).toBe(name);
    });

    it('is not put in by [Move] once the source takes a text in: the move writes the draft as it holds it', async () => {
        const h = await open(TWICE);
        await h.begin();
        await h.toDone();
        refuseName(h);
        await typeRefused(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- area:: a', was: 1 }] });
        h.click(h.act());
        await tick(30);
        expect(h.closed()).toBe(true);
        expect(h.lines()).toEqual(['# Tasks', '# Done', '- [ ] Row', '    - area:: a', '']);
    });

    it('is no loss that cancel asks of: cancel throws the move away at once, and a blur writes nothing after', async () => {
        const h = await open();
        await h.begin();
        refuseName(h);
        await typeRefused(h);
        h.click(h.cancelButton());
        await settle();
        expect(h.ask()).toBeNull();
        expect(h.move()).toBeNull();
        expect(rowSays(h)).not.toContain('the name is refused');
        expect(h.formSays()).toEqual([]);
        const name = h.field('name');
        name.focus();
        h.field('start').focus();
        await tick(60);
        expect(h.lines()).toEqual(MOVE_HUB_NOTE);
    });

    it('is said no more once the source takes a text in, the fields showing the draft', async () => {
        const h = await open();
        await h.begin();
        refuseName(h);
        await typeRefused(h);
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] a', was: 1 }, { text: '- [ ] b', was: 2 }, { text: '- [ ] c', was: null }] });
        h.root.focus();
        h.source.back();
        await settle();
        expect(h.field('name').value).toBe('Row');
        expect(rowSays(h)).not.toContain('the name is refused');
    });
});

describe('the source\'s text and the draft', () => {
    it('a child changed in place, as many lines as before, is a text not taken in: cancel asks of it', async () => {
        const h = await open();
        await h.begin();
        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] a changed', was: 1 }, { text: '- [ ] b', was: 2 }] });
        h.click(h.cancelButton());
        await settle();
        expect(h.ask()).toBe(t('modal.hub.move.discardAsk'));
        expect(h.move()).not.toBeNull();
    });

    it('opens on the draft once what is typed in a field is put in, and takes its text in on that', async () => {
        const h = await open();
        await h.begin();
        const name = h.field('name');
        name.focus();
        name.type('Typed');
        await h.source.enter();
        expect(h.editor().frame.parent).toBe('- [ ] Typed @2026-11-26');
        h.editor().type({ children: [{ text: '- [ ] a', was: 1 }] });
        expect(() => h.source.back()).not.toThrow();
        expect(h.state().phase).toBe('view');
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Typed @2026-11-26', '    - [ ] a']);
    });

    it('a text typed back to what it opened on, after another was taken in, is not taken in yet: cancel asks of it', async () => {
        const h = await open();
        await h.begin();
        await h.host.put({ content: 'X' });
        await h.source.enter();
        const opened = h.editor().draft();
        h.editor().type({ parent: opened.parent.replace('X', 'Row') });
        expect(h.move()!.seat.take()).toBe(true);
        h.editor().type({ parent: opened.parent });
        h.click(h.cancelButton());
        await settle();
        expect(h.ask()).toBe(t('modal.hub.move.discardAsk'));
    });

    it('says nothing under the editor once a text that did not take is mended and taken in, the move not made', async () => {
        const h = await open();
        await h.begin();
        await h.toDone();
        await h.source.enter();
        h.editor().type({ parent: 'just text' });
        h.click(h.act());
        await settle();
        expect(h.sourceSays()).toBe(t('modal.hub.source.notTask'));
        h.editor().type({ parent: '- [ ] Row @2026-11-26' });
        vi.spyOn(h.noteOps, 'send').mockResolvedValueOnce({ kind: 'not-done', why: 'not moved' });
        h.click(h.act());
        await tick(20);
        expect(h.state().phase).toBe('source');
        expect(h.sourceSays()).toBeNull();
    });

    it('thrown away on a row lost meanwhile, the switch says the row is gone', async () => {
        const h = await open();
        await h.begin();
        await h.source.enter();
        await h.writeOutside(['# Tasks', '# Done', '- [ ] Other', '']);
        h.click(h.cancelButton());
        await settle();
        h.click(h.foot.find('tv-form__discard'));
        await settle();
        expect(h.move()).toBeNull();
        expect(h.state().shut).toBe(t('modal.hub.taskMissing'));
    });
});

describe('a key the note writes twice, typed in the add row out of a move', () => {
    it('committed by Enter, is refused as it is read and written nowhere; a close asks of it, and closes once it is thrown away', async () => {
        const h = await open(TWICE);
        const [keyInput, valueInput] = addRow(h);
        keyInput.focus();
        keyInput.type('area');
        valueInput.focus();
        valueInput.type('zz');
        valueInput.enter();
        await tick(60);
        expect(h.lines()).toEqual(TWICE);
        expect(saysArea(h)).toBe(true);
        expect(h.formSays()).toEqual([]);
        expect(rowOf(h, 'area')!.find('tv-form__control')!.value).toBe('');
        expect(addRow(h)).toEqual([keyInput, valueInput]);
        expect([keyInput.value, valueInput.value]).toEqual(['area', 'zz']);
        expect(await h.form.beforeClose()).toBe('stay');
        expect(h.ask()).toBe(t('modal.hub.unsavedAsk', { fields: t('modal.hub.propertyKeyField') }));
        h.click(h.foot.find('tv-form__discard'));
        await tick(60);
        expect(h.closed()).toBe(true);
        expect(h.lines()).toEqual(TWICE);
    });
});

describe('the move thrown away', () => {
    /** A row with a list of its own, in a section whose list it inherits. */
    const LISTS = ['# Tasks', '- area::', '    - lab', '    - desk', '- [ ] Row @2026-11-26', '    - l::', '        - p', '# Done', ''];


    it('shows the index\'s row in every field that held a text it could not save, and says nothing of them', async () => {
        const h = await open(LISTS, { rowName: 'Row' });
        await h.begin();
        const typeIn = (el: FocusEl, text: string) => { el.focus(); el.type(text); };
        typeIn(h.field('start'), '明日');
        typeIn(h.field('linestyle'), 'wavy');
        typeIn(h.field('tags'), 'a#b');
        const listAdd = h.field('property:l');
        typeIn(listAdd, 'a:: b');
        h.click(h.cancelButton());
        await settle();
        expect(h.ask()).toBe(t('modal.hub.move.discardAsk'));
        h.click(h.foot.find('tv-form__discard'));
        await settle();
        expect(h.move()).toBeNull();
        expect(h.field('start').value).toBe('2026-11-26');
        expect(h.field('linestyle').value).toBe('');
        expect(h.field('tags').value).toBe('');
        expect(h.field('property:l').value).toBe('');
        expect(rowSays(h)).toEqual([]);
    });

    it('on a row lost meanwhile, throws away the text of a field the lost row shuts', async () => {
        const h = await open();
        await h.begin();
        const start = h.field('start');
        start.focus();
        start.type('明日');
        await h.writeOutside(['# Tasks', '# Done', '- [ ] Other', '']);
        h.click(h.cancelButton());
        await settle();
        h.click(h.foot.find('tv-form__discard'));
        await settle();
        expect(h.move()).toBeNull();
        expect(h.state().shut).toBe(t('modal.hub.taskMissing'));
        expect(start.value).toBe('2026-11-26');
    });

    it('writes an inherited list as the row\'s own into the draft from its menu, not the note, and lets it go with the move: the inherited list shows again', async () => {
        const h = await open(LISTS, { rowName: 'Row' });
        await h.begin();
        h.click(rowOf(h, 'area')!.find('tv-form__menu-button')!);
        h.menus.last()!.items.find(item => item.title === t('modal.hub.writeInherited'))!.click!();
        await settle();
        expect(rowOf(h, 'area')!.find('task-hub__list-chip--cascade')).toBeNull();
        expect(h.lines()).toEqual(LISTS);
        h.click(h.cancelButton());
        await settle();
        h.click(h.foot.find('tv-form__discard'));
        await settle();
        expect(h.move()).toBeNull();
        expect(rowOf(h, 'area')!.find('task-hub__list-chip--cascade')).not.toBeNull();
    });
});

describe('a move\'s property converted from its row\'s menu', () => {
    const LISTS = ['# Tasks', '- [ ] Row @2026-11-26', '    - l::', '        - p', '    - m:: q', '# Done', ''];
    const pickOf = (h: Hub, key: string, title: string) => {
        h.click(rowOf(h, key)!.find('tv-form__menu-button')!);
        h.menus.last()!.items.find(item => item.title === title)!.click!();
    };

    it('writes the conversions into the draft, not the note: a list of one item to its text, and a text to a list of it', async () => {
        const h = await open(LISTS, { rowName: 'Row' });
        await h.begin();
        pickOf(h, 'l', t('modal.hub.toSingleValue'));
        await settle();
        pickOf(h, 'm', t('modal.hub.toList'));
        await settle();
        const props = h.host.task().properties ?? {};
        expect([props.l?.value, props.m?.value]).toEqual([
            { type: 'text', text: 'p', spelling: 'p' },
            { type: 'list', items: [{ type: 'text', text: 'q', spelling: 'q' }] },
        ]);
        expect(h.lines()).toEqual(LISTS);
        expect(focused(h)).not.toBe(h.field('property:l'));
    });
});

describe('the fields, the card and the source of a move, filled for where the fields name', () => {
    const RED = ['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '    - [ ] a', '# Done', ''];
    const BLUE = ['---', 'tv-color: blue', '---', '# Tasks', ''];
    /** Type the note `Plan` in the note field, and let where it names answer. */
    const toPlan = async (h: Hub) => {
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
    };
    /** The value field of the custom property `key`. */
    const valueOf = (h: Hub, key: string) => rowOf(h, key)!.find('task-hub__value')!;

    it('shows the row where it goes: a value it had and the note does not give as its own, its child\'s too, in the card and the source', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        expect(h.field('color').value).toBe('');
        expect(h.field('color').placeholder).toBe('red');
        await toPlan(h);
        expect(h.field('color').value).toBe('red');
        expect(h.host.task()).toMatchObject({ file: 'Plan.md', color: 'red', cascadeContext: { color: 'blue' } });
        await h.source.enter();
        // The child inherits nothing of the row: what it had is written to it.
        expect(h.editor().children.map(line => line.text)).toEqual(['- tv-color:: red', '- [ ] a', '    - tv-color:: red']);
    });

    it('draws the place answered as a task to make does: the fields take the row, the row of buttons, then the card', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        const order: string[] = [];
        vi.spyOn(h.form, 'refresh').mockImplementation(function (this: unknown) { order.push('refresh'); });
        const showDraft = h.form.showDraft.bind(h.form);
        vi.spyOn(h.form, 'showDraft').mockImplementation(() => { order.push('draft'); showDraft(); });
        h.panel.redrawPreview.mockImplementation(() => { order.push('card'); });
        await toPlan(h);
        expect(order.slice(-3)).toEqual(['refresh', 'draft', 'card']);
    });

    it('shuts where the row goes while the source is open, and opens it as the source goes back', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        expect(h.placeInputs().map(input => input.disabled)).toEqual([false, false]);
        await h.source.enter();
        expect(h.placeInputs().map(input => input.disabled)).toEqual([true, true]);
        h.source.back();
        expect(h.placeInputs().map(input => input.disabled)).toEqual([false, false]);
    });

    it('a property filled emptied where the place gives another value: its own line taken out, the place\'s value shown inherited', async () => {
        const h = await open(['# Tasks', '- team:: b', '- [ ] Row', '# Done', '- team:: a', ''], {});
        await h.begin();
        await h.toDone();
        expect(valuesOf(h.host.task().properties)).toEqual({ team: { type: 'text', text: 'b', spelling: 'b' } });
        const field = valueOf(h, 'team');
        field.focus();
        field.type('');
        field.enter();
        await settle();
        expect(valuesOf(h.host.task().properties)).toEqual({});
        expect([valueOf(h, 'team').value, valueOf(h, 'team').placeholder]).toEqual(['', 'a']);
        expect(h.host.task().cascadeContext?.properties).toBeDefined();
    });

    it('a property filled emptied where the place gives none: written as no value, the field saying so', async () => {
        const h = await open(['# Tasks', '- team:: b', '- [ ] Row', '# Done', ''], {});
        await h.begin();
        await h.toDone();
        const field = valueOf(h, 'team');
        field.focus();
        field.type('');
        field.enter();
        await settle();
        expect(valuesOf(h.host.task().properties)).toEqual({ team: { type: 'null', spelling: '' } });
        expect(valueOf(h, 'team').placeholder).toBe(t('modal.hub.noValue'));
        h.click(h.act());
        await tick(20);
        expect(h.lines()).toEqual(['# Tasks', '- team:: b', '# Done', '- [ ] Row', '    - team::', '']);
    });
});

describe('a place answered while the source is open', () => {
    it('fills nothing while it is open, the source\'s mark kept, and is read again and filled for as the source goes back', async () => {
        const h = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '# Done', ''], { files: { 'Plan.md': ['---', 'tv-color: blue', '---', '# Tasks', ''] } });
        await h.begin();
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
        expect(h.host.task()).toMatchObject({ file: 'Plan.md', color: 'red' });
        await h.source.enter();
        // The note changed under the move, and is read again as after a move not made: it gives red now.
        h.contents.set('Plan.md', ['---', 'tv-color: red', '---', '# Tasks', ''].join('\n'));
        const move = h.move()!;
        move.readAgain();
        await settle();
        await settle();
        expect(h.host.task().color).toBe('red');
        expect(h.editor().children.map(line => line.text)).toEqual(['- tv-color:: red']);
        h.editor().type({ children: [{ text: '- tv-color:: red', was: 1 }, { text: '- [ ] a', was: null }] });
        h.source.back();
        await settle();
        await settle();
        expect(h.state().phase).not.toBe('source');
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - [ ] a']);
        expect(h.host.task().color).toBeUndefined();
        expect(h.host.task().cascadeContext).toMatchObject({ color: 'red' });
    });

    it('not filled for, asks no move until the source goes back and the place is read again and filled for', async () => {
        const RED_NOTE = ['---', 'tv-color: red', '---', '# Tasks', ''];
        const h = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '# Done', ''], { files: { 'Plan.md': RED_NOTE } });
        await h.begin();
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
        expect(h.host.task()).toMatchObject({ file: 'Plan.md', subtreeLines: ['- [ ] Row'] });
        await h.source.enter();
        // The note changes under the move, the vault not telling of it yet: it gives blue now, which a move not made reads again.
        h.contents.set('Plan.md', ['---', 'tv-color: blue', '---', '# Tasks', ''].join('\n'));
        await tick(50);
        const send = vi.spyOn(h.noteOps, 'send').mockResolvedValueOnce({ kind: 'not-done', why: 'not moved' });
        const reading = vi.spyOn(h.move()!, 'reading');
        h.click(h.act());
        await tick(20);
        expect(send).toHaveBeenCalledTimes(1);
        expect(reading).toHaveBeenCalled();
        expect(h.state().phase).toBe('source');
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row']);
        expect(h.host.draft()!.canWrite()).toBe(false);
        expect(h.act().disabled).toBe(true);
        h.click(h.act());
        h.host.draft()!.write();
        await tick(20);
        expect(send).toHaveBeenCalledTimes(1);
        expect(h.closed()).toBe(false);
        expect(h.contents.get('Plan.md')!.split('\n')).toEqual(['---', 'tv-color: blue', '---', '# Tasks', '']);

        h.source.back();
        await settle();
        await settle();
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - tv-color:: red']);
        expect(h.act().disabled).toBe(false);
        h.click(h.act());
        await tick(20);
        expect(h.closed()).toBe(true);
        expect(h.contents.get('Plan.md')!.split('\n')).toEqual(['---', 'tv-color: blue', '---', '# Tasks', '- [ ] Row', '    - tv-color:: red', '']);
    });
});

describe('the place read again as the vault tells of a change', () => {
    it('a change to the note moved to while the source is open, to be filled for: no move asked until the source goes back, then filled and moved', async () => {
        const RED_NOTE = ['---', 'tv-color: red', '---', '# Tasks', ''];
        const h = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '# Done', ''], { files: { 'Plan.md': RED_NOTE } });
        await h.begin();
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
        await h.source.enter();
        expect(h.act().disabled).toBe(false);

        h.contents.set('Plan.md', ['---', 'tv-color: blue', '---', '# Tasks', ''].join('\n'));
        await h.session.fireVault('modify', h.session.app.vault.getAbstractFileByPath('Plan.md'));
        await tick(20);
        expect(h.act().disabled).toBe(true);
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row']);

        h.source.back();
        await settle();
        await settle();
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - tv-color:: red']);
        expect(h.act().disabled).toBe(false);
        h.click(h.act());
        await tick(20);
        expect(h.closed()).toBe(true);
        expect(h.contents.get('Plan.md')!.split('\n')).toEqual(['---', 'tv-color: blue', '---', '# Tasks', '- [ ] Row', '    - tv-color:: red', '']);
    });
});

describe('the rows of a move under the fields', () => {
    const RED = ['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '    - [ ] a', '# Done', ''];
    const BLUE = ['---', 'tv-color: blue', '---', '# Tasks', ''];
    const toPlan = async (h: Hub) => {
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
    };
    /** The line of the key `key` under its field: the one whose radio buttons are keyed by it. */
    const lineOf = (h: Hub, key: string) => h.root.findAll('task-hub__move-row')
        .find(line => line.findAll('task-hub__move-radio').some(radio => radio.dataset.press === `move:${key}:current`));
    const radio = (h: Hub, key: string, side: 'current' | 'destination') => lineOf(h, key)!.findAll('task-hub__move-radio')
        .find(one => one.dataset.press === `move:${key}:${side}`)!;
    /** Each side of the line of `key` as [chosen, value]. */
    const sides = (h: Hub, key: string) => lineOf(h, key)!.findAll('task-hub__move-side')
        .map(side => [side.classes.has('is-chosen'), side.find('task-hub__move-value')!.text]);

    it('none while the row stands where it is, nor out of a move; the place answered, a line under the field of each key it makes a difference to', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        expect(h.root.findAll('task-hub__move-row')).toEqual([]);
        await h.begin();
        expect(h.root.findAll('task-hub__move-row')).toEqual([]);
        await toPlan(h);
        expect(sides(h, 'color')).toEqual([[true, 'red'], [false, 'blue']]);
        // Under the color's row, before what the field says.
        const line = lineOf(h, 'color')!;
        const siblings = line.parent!.children;
        const row = siblings[siblings.indexOf(line) - 1];
        expect(row.find('tv-form__control')?.contains(h.field('color'))).toBe(true);
        expect(line.nextElementSibling?.classes.has('tv-form__says--row')).toBe(true);
    });

    it('a radio button reached by an arrow key chooses its side, the focus on it, and back by the arrow key the other way', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        await toPlan(h);
        // The arrow key moves the focus and the check to the next radio button, and clicks it; its change follows.
        const arrowTo = (side: 'current' | 'destination') => {
            const one = radio(h, 'color', side);
            one.focus();
            one.click();
            return one;
        };
        radio(h, 'color', 'current').focus();
        const destination = arrowTo('destination');
        expect(h.host.task()).toMatchObject({ color: undefined, cascadeContext: { color: 'blue' } });
        expect(sides(h, 'color')).toEqual([[false, 'red'], [true, 'blue']]);
        expect(destination.ownerDocument.activeElement).toBe(destination);
        arrowTo('current');
        expect(h.host.task().color).toBe('red');
        expect(sides(h, 'color')).toEqual([[true, 'red'], [false, 'blue']]);
        expect([radio(h, 'color', 'current').checked, radio(h, 'color', 'destination').checked]).toEqual([true, false]);
    });

    it('a radio button chosen writes the choice into the draft, its children\'s too, the card, the fields and the source drawn from it', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        await toPlan(h);
        const line = lineOf(h, 'color');
        h.panel.redrawPreview.mockClear();
        radio(h, 'color', 'destination').click();
        expect(h.host.task()).toMatchObject({ color: undefined, cascadeContext: { color: 'blue' } });
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - [ ] a']);
        expect(h.panel.redrawPreview).toHaveBeenCalled();
        expect(h.field('color').value).toBe('');
        expect(h.field('color').placeholder).toBe('blue');
        expect(lineOf(h, 'color')).toBe(line);
        expect(sides(h, 'color')).toEqual([[false, 'red'], [true, 'blue']]);
        expect([radio(h, 'color', 'current').checked, radio(h, 'color', 'destination').checked]).toEqual([false, true]);
        await h.source.enter();
        expect(h.editor().children.map(one => one.text)).toEqual(['- [ ] a']);
        h.source.back();
        radio(h, 'color', 'current').click();
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - tv-color:: red', '    - [ ] a', '        - tv-color:: red']);
        expect(sides(h, 'color')).toEqual([[true, 'red'], [false, 'blue']]);
    });

    it('a value typed in the field is the current side, chosen, the line kept; "current" chosen again after "destination" writes it back', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        await toPlan(h);
        const field = h.field('color');
        field.focus();
        field.type('green');
        field.enter();
        await settle();
        expect(h.host.task().color).toBe('green');
        expect(sides(h, 'color')).toEqual([[true, 'green'], [false, 'blue']]);
        radio(h, 'color', 'destination').click();
        expect(h.host.task().color).toBeUndefined();
        expect(sides(h, 'color')).toEqual([[false, 'green'], [true, 'blue']]);
        radio(h, 'color', 'current').click();
        expect(h.host.task().color).toBe('green');
        expect(sides(h, 'color')).toEqual([[true, 'green'], [false, 'blue']]);
    });

    // "Destination" chosen, a value typed in the key's own field makes it "current" once committed: the side pressed is chosen still.
    for (const by of ['radio button', 'word'] as const) {
        it(`"destination" pressed by its ${by} though it was chosen, a value typed in the field and not committed: the value written and kept as "current", "destination" chosen, the field showing the destination's value`, async () => {
            const h = await open(RED, { files: { 'Plan.md': BLUE } });
            await h.begin();
            await toPlan(h);
            radio(h, 'color', 'destination').click();
            const field = h.field('color');
            field.focus();
            field.type('green');
            const pressed = radio(h, 'color', 'destination');
            (by === 'word' ? pressed.parent!.find('task-hub__move-word')! : pressed).press();
            await settle();
            expect(h.host.task().color).toBeUndefined();
            expect(sides(h, 'color')).toEqual([[false, 'green'], [true, 'blue']]);
            expect([radio(h, 'color', 'current').checked, radio(h, 'color', 'destination').checked]).toEqual([false, true]);
            expect([field.value, field.placeholder]).toEqual(['', 'blue']);
            expect(field.ownerDocument.activeElement).toBe(field);
        });
    }

    it('takes no choice while the source is open: its radio buttons disabled, and enabled as it goes back', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        await toPlan(h);
        await h.source.enter();
        expect([radio(h, 'color', 'current').disabled, radio(h, 'color', 'destination').disabled]).toEqual([true, true]);
        radio(h, 'color', 'destination').click();
        expect(h.host.task().color).toBe('red');
        h.source.back();
        expect([radio(h, 'color', 'current').disabled, radio(h, 'color', 'destination').disabled]).toEqual([false, false]);
    });

    it('takes no choice asked of the move while the source is open, nor while the move is under way', async () => {
        const h = await open(RED, { files: { 'Plan.md': BLUE } });
        await h.begin();
        await toPlan(h);
        const lines = h.host.task().subtreeLines;
        await h.source.enter();
        h.move()!.choose('color', 'destination');
        h.move()!.choose('all', 'destination');
        expect(h.host.task().subtreeLines).toEqual(lines);
        h.source.back();
        const send = holdSend(h);
        h.click(h.act());
        await settle();
        expect(h.host.draft()!.writing()).toBe(true);
        h.move()!.choose('color', 'destination');
        h.move()!.choose('all', 'destination');
        expect(h.host.task().subtreeLines).toEqual(lines);
        send.answer({ kind: 'not-done', why: 'not moved' });
        await tick(20);
        expect(h.move()!.rows().rows.find(row => row.key === 'color')).toMatchObject({ choice: 'current' });
    });

    it('a property the place gives none of, left to the place, keeps its row, an empty field the line stands under', async () => {
        const h = await open(['# Tasks', '- team:: a', '- [ ] Row', '# Done', ''], {});
        await h.begin();
        await h.toDone();
        expect(sides(h, 'prop:team')).toEqual([[true, 'a'], [false, t('modal.hub.move.none')]]);
        radio(h, 'prop:team', 'destination').click();
        expect(valuesOf(h.host.task().properties)).toEqual({});
        expect(rowOf(h, 'team')!.find('task-hub__value')!.value).toBe('');
        expect(rowOf(h, 'team')!.find('task-hub__value')!.disabled).toBe(false);
        expect(sides(h, 'prop:team')).toEqual([[false, 'a'], [true, t('modal.hub.move.none')]]);
        radio(h, 'prop:team', 'current').click();
        expect(valuesOf(h.host.task().properties)).toEqual({ team: { type: 'text', text: 'a', spelling: 'a' } });
    });
});

describe('the row of every key of a move, above [Move]', () => {
    const ROW = ['---', 'tv-color: red', 'tags: [x]', '---', '# Tasks', '- team:: a', '- [ ] Row', '    - [ ] a', '# Done', ''];
    const PLAN = ['---', 'tv-color: blue', '---', '# Tasks', ''];
    const toPlan = async (h: Hub) => {
        h.placeInputs()[0].type('Plan');
        await settle();
        await settle();
    };
    const all = (h: Hub) => h.foot.find('task-hub__create-all')!;
    const allRadio = (h: Hub, side: 'current' | 'destination') => all(h).findAll('task-hub__move-radio')
        .find(one => one.dataset.press === `move:all:${side}`)!;
    /** Whether each of the row of every key's radio buttons is checked: current, destination. */
    const allChecked = (h: Hub) => [allRadio(h, 'current').checked, allRadio(h, 'destination').checked];
    /** The keys under the fields with a choice, each with the side chosen. */
    const chosen = (h: Hub) => h.root.findAll('task-hub__move-row')
        .filter(line => line.getAttribute('role') === 'radiogroup')
        .map(line => {
            const radio = line.findAll('task-hub__move-radio').find(one => one.checked);
            return radio?.dataset.press?.replace(/^move:/, '') ?? null;
        });

    it('counts the keys under the fields with a choice, and none of what only says what happens', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        expect(all(h).hidden).toBe(true);
        await toPlan(h);
        expect(chosen(h)).toEqual(['color:current', 'prop:team:current']);
        // The tag the row inherited is a line under the tags' field with no choice.
        expect(h.root.findAll('task-hub__move-row').some(line => line.getAttribute('role') !== 'radiogroup')).toBe(true);
        expect(all(h).hidden).toBe(false);
        expect(all(h).find('task-hub__create-all-count')!.text).toBe(t('modal.hub.move.all.count', { count: '2' }));
        expect(allChecked(h)).toEqual([true, false]);
    });

    it('chosen, sets every line under the fields and the draft, the source drawn from it; again, writes each back', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        expect(h.host.task().tags).toEqual(['x']);
        allRadio(h, 'destination').click();
        expect(chosen(h)).toEqual(['color:destination', 'prop:team:destination']);
        // The tag kept is taken out with the rest.
        expect(h.host.task().tags).toEqual([]);
        expect(allChecked(h)).toEqual([false, true]);
        expect(h.host.task().color).toBeUndefined();
        expect(valuesOf(h.host.task().properties)).toEqual({});
        await h.source.enter();
        expect(h.editor().children.map(one => one.text)).toEqual(['- [ ] a']);
        h.source.back();
        allRadio(h, 'current').click();
        expect(chosen(h)).toEqual(['color:current', 'prop:team:current']);
        expect(allChecked(h)).toEqual([true, false]);
        expect(h.host.task().color).toBe('red');
        expect(valuesOf(h.host.task().properties)).toEqual({ team: { type: 'text', text: 'a', spelling: 'a' } });
    });

    it('chooses neither once a line under a field is set otherwise, and "current" again once it is set back', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        h.root.findAll('task-hub__move-radio').find(one => one.dataset.press === 'move:color:destination')!.click();
        expect(allChecked(h)).toEqual([false, false]);
        h.root.findAll('task-hub__move-radio').find(one => one.dataset.press === 'move:color:current')!.click();
        expect(allChecked(h)).toEqual([true, false]);
    });

    it('"all current" is chosen only while choosing it changes nothing: a tag taken out by its × is put back by it', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        expect(allChecked(h)).toEqual([true, false]);
        h.root.findAll('tv-icon-btn').find(one => one.dataset.press === 'tags:x:remove')!.click();
        await settle();
        expect(h.host.task().tags).toEqual([]);
        expect(chosen(h)).toEqual(['color:current', 'prop:team:current']);
        expect(allChecked(h)).toEqual([false, false]);
        allRadio(h, 'current').click();
        expect(h.host.task().tags).toEqual(['x']);
        expect(allChecked(h)).toEqual([true, false]);
    });

    it('"all current" stays chosen where a child keeps a value its row\'s field was emptied of: choosing it changes nothing, a child\'s own value kept', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        const field = rowOf(h, 'team')!.find('task-hub__value')!;
        field.focus();
        field.type('');
        field.enter();
        await settle();
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - tv-color:: red', '    - tags:: #x', '    - team::', '    - [ ] a', '        - tv-color:: red', '        - tags:: #x', '        - team:: a']);
        expect(allChecked(h)).toEqual([true, false]);
    });

    it('"all destination" is chosen only while choosing it changes nothing: every key "destination" one by one, a tag kept is taken out by it', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        h.root.findAll('task-hub__move-radio').find(one => one.dataset.press === 'move:color:destination')!.click();
        h.root.findAll('task-hub__move-radio').find(one => one.dataset.press === 'move:prop:team:destination')!.click();
        expect(chosen(h)).toEqual(['color:destination', 'prop:team:destination']);
        expect(h.host.task().tags).toEqual(['x']);
        expect(allChecked(h)).toEqual([false, false]);
        allRadio(h, 'destination').click();
        expect(h.host.task().tags).toEqual([]);
        expect(allChecked(h)).toEqual([false, true]);
    });

    for (const by of ['radio button', 'word'] as const) {
        it(`"all destination" pressed by its ${by} though it was chosen, a value typed in a key's field and not committed: the value written and kept as "current", every line "destination"`, async () => {
            const h = await open(ROW, { files: { 'Plan.md': PLAN } });
            await h.begin();
            await toPlan(h);
            allRadio(h, 'destination').click();
            const field = h.field('color');
            field.focus();
            field.type('green');
            const pressed = allRadio(h, 'destination');
            (by === 'word' ? pressed.parent!.find('task-hub__create-all-word')! : pressed).press();
            await settle();
            expect(h.host.task().color).toBeUndefined();
            expect(chosen(h)).toEqual(['color:destination', 'prop:team:destination']);
            expect(allChecked(h)).toEqual([false, true]);
            expect(h.root.findAll('task-hub__move-row').find(line => line.findAll('task-hub__move-radio').some(one => one.dataset.press === 'move:color:current'))!
                .findAll('task-hub__move-value').map(one => one.text)).toEqual(['green', 'blue']);
            expect([field.value, field.placeholder]).toEqual(['', 'blue']);
            expect(field.ownerDocument.activeElement).toBe(field);
        });
    }

    it('takes no choice while the source is open: its radio buttons disabled, and enabled as it goes back', async () => {
        const h = await open(ROW, { files: { 'Plan.md': PLAN } });
        await h.begin();
        await toPlan(h);
        await h.source.enter();
        expect([allRadio(h, 'current').disabled, allRadio(h, 'destination').disabled]).toEqual([true, true]);
        allRadio(h, 'destination').click();
        expect(h.host.task().color).toBe('red');
        h.source.back();
        expect([allRadio(h, 'current').disabled, allRadio(h, 'destination').disabled]).toEqual([false, false]);
    });
});

describe('a fill or a choice the draft refuses', () => {
    const sides = (h: Hub, key: string) => h.root.findAll('task-hub__move-row')
        .find(line => line.findAll('task-hub__move-radio').some(radio => radio.dataset.press === `move:${key}:current`))!
        .findAll('task-hub__move-side').map(side => [side.classes.has('is-chosen'), side.find('task-hub__move-value')!.text]);
    const radio = (h: Hub, key: string, side: 'current' | 'destination') => h.root.findAll('task-hub__move-radio')
        .find(one => one.dataset.press === `move:${key}:${side}`)!;
    /** Whether what is said above the tabs tells of the lines of the property `key`: a change of the draft refused. */
    const refusedOf = (h: Hub, key: string) => h.formSays().some(text => text.includes(`"${key}"`));
    /** Whether what is said above [Move] tells of the lines of the property `key`: a fill refused, which keeps a move from being asked. */
    const fillRefusedOf = (h: Hub, key: string) => h.writeSays().some(text => text.includes(`"${key}"`));
    /** The child holds the key written twice, which a write of it to the child is refused for: under Done, which gives the key; under Same, which gives it as the row has it, it is not written. */
    const TWICE = ['# Tasks', '- tv-color:: red', '- team:: core', '- [ ] Row', '    - [ ] Kid', '        - team:: a', '        - team:: b',
        '# Done', '- tv-color:: blue', '- team:: z', '# Same', '- tv-color:: blue', '- team:: core', ''];
    const heading = async (h: Hub, name: string) => {
        const inputs = h.placeInputs();
        inputs[inputs.length - 1].type(name);
        await settle();
        await settle();
    };
    const UNREAD = t('modal.newTask.unread');

    it('a fill refused says why above [Move] while no move can be asked, and not that the note was not read; filled for another place, takes it back; refused there again, says it again', async () => {
        const h = await open(TWICE);
        await h.begin();
        await heading(h, 'Done');
        expect(fillRefusedOf(h, 'team')).toBe(true);
        expect(h.writeSays()).not.toContain(UNREAD);
        expect(refusedOf(h, 'team')).toBe(false);
        expect(h.act().disabled).toBe(true);

        await heading(h, 'Same');
        expect(h.act().disabled).toBe(false);
        expect(fillRefusedOf(h, 'team')).toBe(false);
        expect(h.writeSays()).not.toContain(UNREAD);

        await heading(h, 'Done');
        expect(fillRefusedOf(h, 'team')).toBe(true);
        expect(h.act().disabled).toBe(true);
    });

    it('a fill refused keeps saying why above [Move] as a field\'s change is taken after it, no move asked still', async () => {
        const h = await open(TWICE);
        await h.begin();
        await heading(h, 'Done');
        const field = h.field('color');
        field.focus();
        field.type('green');
        field.enter();
        await settle();
        expect(h.host.task().color).toBe('green');
        expect(fillRefusedOf(h, 'team')).toBe(true);
        expect(h.writeSays()).not.toContain(UNREAD);
        expect(h.act().disabled).toBe(true);
    });


    it('a fill refused leaves the draft, its rows and where it is shown as they were, and asks no move; mended in the source, the place is read again and filled for', async () => {
        // The child holds the key written twice, which a write of it to the child is refused for.
        const h = await open(['# Tasks', '- tv-color:: red', '- team:: core', '- [ ] Row', '    - [ ] Kid', '        - team:: a', '        - team:: b', '# Done', '- tv-color:: blue', '- team:: z', '']);
        await h.begin();
        const before = h.host.task();
        await h.toDone();
        expect(fillRefusedOf(h, 'team')).toBe(true);
        expect(h.host.task()).toEqual(before);
        expect(h.root.findAll('task-hub__move-row')).toEqual([]);
        expect(h.host.draft()!.canWrite()).toBe(false);
        expect(h.act().disabled).toBe(true);

        await h.source.enter();
        h.editor().type({ children: [{ text: '- [ ] Kid', was: 1 }, { text: '    - team:: a', was: 2 }] });
        h.source.back();
        await settle();
        await settle();
        expect(sides(h, 'color')).toEqual([[true, 'red'], [false, 'blue']]);
        expect(sides(h, 'prop:team')).toEqual([[true, 'core'], [false, 'z']]);
        expect(h.host.task()).toMatchObject({ color: 'red', cascadeContext: { color: 'blue' } });
        expect(h.act().disabled).toBe(false);
        h.click(h.act());
        await tick(20);
        expect(h.closed()).toBe(true);
        expect(h.lines()).toEqual([
            '# Tasks', '- tv-color:: red', '- team:: core', '# Done', '- tv-color:: blue', '- team:: z',
            '- [ ] Row', '    - tv-color:: red', '    - team:: core', '    - [ ] Kid', '        - team:: a', '        - tv-color:: red', '',
        ]);
    });

    it('a choice refused leaves the plan as it was before it, the radio buttons drawn back to what the draft holds', async () => {
        const h = await open(['# Tasks', '- tv-color:: red', '- team:: core', '- [ ] Row', '    - [ ] Kid', '# Done', '- tv-color:: blue', '- team:: z', '']);
        await h.begin();
        await h.toDone();
        radio(h, 'prop:team', 'destination').click();
        expect(sides(h, 'prop:team')).toEqual([[false, 'core'], [true, 'z']]);
        // The child is given the key twice in the source: "current" writing it there is refused.
        await h.source.enter();
        const kidLines = [{ text: '- tv-color:: red', was: 1 }, { text: '- [ ] Kid', was: 2 }, { text: '    - tv-color:: red', was: 3 }];
        h.editor().type({ children: [...kidLines, { text: '    - team:: p', was: null }, { text: '    - team:: q', was: null }] });
        h.source.back();
        await settle();
        const lines = h.host.task().subtreeLines;
        radio(h, 'prop:team', 'current').click();
        expect(refusedOf(h, 'team')).toBe(true);
        expect(h.host.task().subtreeLines).toEqual(lines);
        expect(sides(h, 'prop:team')).toEqual([[false, 'core'], [true, 'z']]);
        expect([radio(h, 'prop:team', 'current').checked, radio(h, 'prop:team', 'destination').checked]).toEqual([false, true]);

        await h.source.enter();
        h.editor().type({ children: [...kidLines, { text: '    - team:: p', was: 4 }] });
        h.source.back();
        await settle();
        radio(h, 'prop:team', 'current').click();
        expect(refusedOf(h, 'team')).toBe(false);
        expect(sides(h, 'prop:team')).toEqual([[true, 'core'], [false, 'z']]);
        expect(h.host.task().subtreeLines).toEqual(['- [ ] Row', '    - tv-color:: red', '    - team:: core', '    - [ ] Kid', '        - tv-color:: red', '        - team:: p']);
    });

    it('a choice taken after one refused takes back why that one was refused, and the send is drawn again', async () => {
        const h = await open(['# Tasks', '- tv-color:: red', '- team:: core', '- [ ] Row', '    - [ ] Kid', '# Done', '- tv-color:: blue', '- team:: z', '']);
        await h.begin();
        await h.toDone();
        radio(h, 'prop:team', 'destination').click();
        await h.source.enter();
        h.editor().type({ children: [{ text: '- tv-color:: red', was: 1 }, { text: '- [ ] Kid', was: 2 }, { text: '    - tv-color:: red', was: 3 }, { text: '    - team:: p', was: null }, { text: '    - team:: q', was: null }] });
        h.source.back();
        await settle();
        // The send keeps a move whose row holds no color of its own from being asked.
        h.setTimers(sending => (sending.from.some(note => note.sent.some(line => line.startsWith('    - tv-color::'))) ? null : 'kept by a timer'));
        radio(h, 'prop:team', 'current').click();
        expect(refusedOf(h, 'team')).toBe(true);
        expect(h.act().disabled).toBe(false);
        radio(h, 'color', 'destination').click();
        expect(refusedOf(h, 'team')).toBe(false);
        expect(h.host.task().color).toBeUndefined();
        expect(h.act().disabled).toBe(true);
    });
});
