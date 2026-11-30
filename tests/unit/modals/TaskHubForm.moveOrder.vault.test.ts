import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { VaultSession } from '../helpers/vaultSession';
import { openMoveHub, stubMoveHubGlobals, settle, tick } from '../helpers/moveHub';

/**
 * The order of a moved row's custom properties: the rows of the custom
 * properties' field, the card's lines and the lines [Move] writes, as the
 * radio buttons under the fields and above [Move] are pressed, and as the
 * fields are typed in. While the row moves, the order is the row's as it
 * stands, whatever order the sides are chosen in; the keys the place gives
 * come first in the field, as they do out of a move. The host, the move and
 * the form are real (`openMoveHub`).
 */

const lives: VaultSession[] = [];
beforeAll(stubMoveHubGlobals);
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { while (lives.length) lives.pop()!.dispose(); vi.restoreAllMocks(); });

type Hub = Awaited<ReturnType<typeof openMoveHub>>;

const SOURCE = ['## Heading', '- prop-a:: a', '- prop-b:: b', '- [ ] Row', ''];
/** A note whose heading gives both keys other values, and whose end makes a heading `Tasks` that gives none. */
const AFTER = ['## Heading', '- prop-a:: A', '- prop-b:: B', '- [ ] Row2', ''];

/** A hub on the row of `source` moving to `heading` of after.md (`after`). */
async function open(heading: string, source = SOURCE, after = AFTER): Promise<Hub> {
    const h = await openMoveHub(s => { lives.push(s); }, source, { files: { 'after.md': after } });
    await h.begin();
    h.placeInputs()[0].type('after');
    await settle(); await settle();
    h.placeInputs()[1].type(heading);
    await settle(); await settle();
    return h;
}

/** The keys of the custom properties' field, as its rows stand. */
const list = (h: Hub) => h.root.find('task-hub__props')!.findAll('task-hub__prop-key').map(el => el.text);
/** The keys of the draft's own properties, in the order the draft holds them. */
const own = (h: Hub) => Object.values(h.host.task().properties).map(p => p.key);
const card = (h: Hub) => h.host.task().subtreeLines;
const press = (h: Hub, key: string, side: 'current' | 'destination') => {
    const el = [...h.root.findAll('task-hub__move-radio'), ...h.foot.findAll('task-hub__move-radio')].find(one => one.dataset.press === `move:${key}:${side}`);
    if (!el) throw new Error(`no radio ${key}:${side}`);
    el.click();
};
/** Press [Move], and let the notes be written. */
const move = async (h: Hub) => {
    h.click(h.act());
    await tick(30);
    return h.contents.get('after.md')!.split('\n');
};
const valueField = (h: Hub, key: string) => h.root.find('task-hub__props')!.findAll('tv-form__row')
    .find(row => row.find('task-hub__prop-key')?.text === key)!.find('task-hub__value')!;

describe('the order of a moved row\'s custom properties', () => {
    it('to a place that gives both keys: the card and the note in the row\'s order, whichever is put back first', async () => {
        const h = await open('Heading');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        press(h, 'prop:prop-a', 'destination');
        press(h, 'prop:prop-b', 'destination');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], []]);
        press(h, 'prop:prop-b', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-b']]);
        press(h, 'prop:prop-a', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: a', '    - prop-b:: b']);
        expect(await move(h)).toEqual(['## Heading', '- prop-a:: A', '- prop-b:: B', '- [ ] Row', '    - prop-a:: a', '    - prop-b:: b', '- [ ] Row2', '']);
    });

    it('to a place that gives none: a key left to the place keeps its row where it stood, and is put back there', async () => {
        const h = await open('Tasks');
        press(h, 'prop:prop-a', 'destination');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-b']]);
        press(h, 'prop:prop-a', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: a', '    - prop-b:: b']);
        press(h, 'all', 'destination');
        press(h, 'prop:prop-b', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-b']]);
        press(h, 'prop:prop-a', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        const written = await move(h);
        expect(written.slice(written.indexOf('## Tasks'))).toEqual(['## Tasks', '- [ ] Row', '    - prop-a:: a', '    - prop-b:: b', '']);
    });

    it('every key put back at once, and one by one after, keeps the row\'s order', async () => {
        const h = await open('Tasks');
        press(h, 'prop:prop-a', 'destination');
        press(h, 'all', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        press(h, 'all', 'destination');
        press(h, 'all', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: a', '    - prop-b:: b']);
    });

    it('to a place that gives one key of three: the field has the key it gives first, as out of a move, the card and the note the row\'s order, and neither changes as the sides are chosen', async () => {
        const source = ['## Heading', '- prop-a:: a', '- prop-b:: b', '- prop-c:: c', '- [ ] Row', ''];
        const after = ['## Heading', '- prop-b:: B', '- [ ] Row2', ''];
        const h = await open('Heading', source, after);
        const rows = ['- [ ] Row', '    - prop-a:: a', '    - prop-b:: b', '    - prop-c:: c'];
        expect([list(h), card(h)]).toEqual([['prop-b', 'prop-a', 'prop-c'], rows]);
        for (const key of ['prop-a', 'prop-c', 'prop-b']) press(h, `prop:${key}`, 'destination');
        expect([list(h), own(h)]).toEqual([['prop-b', 'prop-a', 'prop-c'], []]);
        for (const key of ['prop-c', 'prop-b', 'prop-a']) press(h, `prop:${key}`, 'current');
        expect([list(h), card(h)]).toEqual([['prop-b', 'prop-a', 'prop-c'], rows]);
        press(h, 'prop:prop-b', 'destination');
        expect([list(h), own(h)]).toEqual([['prop-b', 'prop-a', 'prop-c'], ['prop-a', 'prop-c']]);
        press(h, 'prop:prop-b', 'current');
        const written = await move(h);
        expect(written).toEqual(['## Heading', '- prop-b:: B', '- [ ] Row', ...rows.slice(1), '- [ ] Row2', '']);
    });

    it('a value typed in the field of a key left to the place puts it back where it stood', async () => {
        const h = await open('Tasks');
        press(h, 'prop:prop-a', 'destination');
        const field = valueField(h, 'prop-a');
        field.focus();
        field.type('x');
        field.enter();
        await settle();
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b'], ['prop-a', 'prop-b']]);
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: x', '    - prop-b:: b']);
    });

    it('a key the place gives, its field emptied and "current" chosen again: its line of no value back where it stood', async () => {
        const source = ['## Heading', '- prop-a:: a', '- prop-b:: b', '- prop-c:: c', '- [ ] Row', ''];
        const h = await open('Heading', source, ['## Heading', '- prop-b:: B', '- [ ] Row2', '']);
        const field = valueField(h, 'prop-b');
        field.focus();
        field.type('');
        field.enter();
        await settle();
        expect([list(h), own(h)]).toEqual([['prop-b', 'prop-a', 'prop-c'], ['prop-a', 'prop-c']]);
        press(h, 'prop:prop-b', 'current');
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: a', '    - prop-b::', '    - prop-c:: c']);
    });

    it('a property added from the add row stands after the row\'s keys as they are left to the place and put back', async () => {
        const h = await open('Tasks');
        const [keyInput, valueInput] = h.root.find('task-hub__prop-add')!.findAll('tv-ctrl__text-input');
        keyInput.focus();
        keyInput.type('prop-d');
        valueInput.focus();
        valueInput.type('d');
        valueInput.enter();
        await settle();
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b', 'prop-d'], ['prop-a', 'prop-b', 'prop-d']]);
        press(h, 'prop:prop-a', 'destination');
        expect(list(h)).toEqual(['prop-a', 'prop-b', 'prop-d']);
        press(h, 'prop:prop-a', 'current');
        expect([list(h), own(h)]).toEqual([['prop-a', 'prop-b', 'prop-d'], ['prop-a', 'prop-b', 'prop-d']]);
        expect(card(h)).toEqual(['- [ ] Row', '    - prop-a:: a', '    - prop-b:: b', '    - prop-d:: d']);
    });
});

describe('the same choices stand in the same order, whatever order the sides are chosen in, after the lines are changed', () => {
    const SOURCE3 = ['## Heading', '- prop-a:: a', '- prop-b:: b', '- prop-c:: c', '- [ ] Row', ''];
    /** Where the row goes, and the keys it makes rows of: a key the place alone gives is ranked after the row's. */
    const PLACES: [string, string, string[], string[]][] = [
        ['to a place that gives none', 'Tasks', AFTER, []],
        ['to a place that gives each key another value', 'Heading', ['## Heading', '- prop-a:: A', '- prop-b:: B', '- prop-c:: C', '- [ ] Row2', ''], []],
        ['to a place that gives a key the row has none of', 'Heading', ['## Heading', '- prop-a:: A', '- prop-b:: B', '- prop-c:: C', '- prop-d:: D', '- [ ] Row2', ''], ['prop-d']],
    ];

    /** Change the lines under the row in the source, and back to the fields. */
    const inSource = async (h: Hub, change: (lines: { text: string; was: number | null }[]) => { text: string; was: number | null }[]) => {
        await h.source.enter();
        h.editor().type({ children: change(h.editor().draft().children) });
        h.source.back();
        await settle();
    };
    const addProperty = async (h: Hub, key: string, value: string) => {
        const [keyInput, valueInput] = h.root.find('task-hub__prop-add')!.findAll('tv-ctrl__text-input');
        keyInput.focus();
        keyInput.type(key);
        valueInput.focus();
        valueInput.type(value);
        valueInput.enter();
        await settle();
    };
    const lineOf = (key: string) => (line: { text: string }) => line.text.includes(`${key}::`);
    const EDITS: [string, (h: Hub) => Promise<void>, string[]][] = [
        ['a key added from the add row', h => addProperty(h, 'prop-x', 'x'), ['prop-a', 'prop-b', 'prop-c', 'prop-x']],
        ['a key added from the add row while the last key is left to the place', async h => {
            press(h, 'prop:prop-c', 'destination');
            await addProperty(h, 'prop-x', 'x');
        }, ['prop-a', 'prop-b', 'prop-c', 'prop-x']],
        ['a value typed in the field of a key left to the place', async h => {
            press(h, 'prop:prop-b', 'destination');
            const field = valueField(h, 'prop-b');
            field.focus();
            field.type('z');
            field.enter();
            await settle();
        }, ['prop-a', 'prop-b', 'prop-c']],
        ['a line added above the others in the source', h => inSource(h, lines => [{ text: '- prop-y:: y', was: null }, ...lines]), ['prop-y', 'prop-a', 'prop-b', 'prop-c']],
        ['a line taken out in the source', h => inSource(h, lines => lines.filter(line => !lineOf('prop-b')(line))), ['prop-a', 'prop-b', 'prop-c']],
        ['two lines swapped in the source', h => inSource(h, lines => {
            const a = lines.findIndex(lineOf('prop-a'));
            const b = lines.findIndex(lineOf('prop-b'));
            const swapped = [...lines];
            [swapped[a], swapped[b]] = [lines[b], lines[a]];
            return swapped;
        }), ['prop-b', 'prop-a', 'prop-c']],
    ];
    const permutations = (keys: readonly string[]): string[][] => keys.length <= 1
        ? [[...keys]]
        : keys.flatMap((key, i) => permutations([...keys.slice(0, i), ...keys.slice(i + 1)]).map(rest => [key, ...rest]));
    const seen = (h: Hub) => JSON.stringify({ list: list(h), own: own(h), card: card(h) });

    for (const [where, heading, after, given] of PLACES) {
        for (const [edit, change, lines] of EDITS) {
            const keys = ['prop-a', 'prop-b', 'prop-c', ...given];
            const at = lines.indexOf('prop-c') + 1;
            const putBack = [...lines.slice(0, at), ...given, ...lines.slice(at)];
            it(`${where}, ${edit}: each set of keys put back stands as every other order of putting them back has it, every key put back as the lines are left`, async () => {
                const h = await open(heading, SOURCE3, after);
                await change(h);
                press(h, 'all', 'current');
                expect(own(h)).toEqual(putBack);
                const byChosen = new Map<string, string>();
                for (const order of permutations(keys)) {
                    press(h, 'all', 'destination');
                    for (let n = 0; n <= order.length; n++) {
                        if (n > 0) press(h, `prop:${order[n - 1]}`, 'current');
                        const chosen = order.slice(0, n).sort().join(',');
                        const now = seen(h);
                        // Where the place gives none, the field's rows are the card's, a key left to the place where its line would be.
                        if (heading === 'Tasks') expect(list(h)).toEqual(putBack);
                        expect(now, `${order.slice(0, n)}`).toEqual(byChosen.get(chosen) ?? now);
                        byChosen.set(chosen, now);
                    }
                }
                expect(own(h)).toEqual(putBack);
                press(h, 'all', 'destination');
                press(h, 'all', 'current');
                expect(seen(h)).toEqual(byChosen.get([...keys].sort().join(',')));
                const written = await move(h);
                const at = written.indexOf('- [ ] Row');
                expect(written.slice(at, at + 1 + putBack.length)).toEqual(card(h));
            });
        }
    }
});

describe('the order of a moved row\'s tags', () => {
    it('the tags it inherited, taken out by their × and put back by "all current", in one order whichever goes first', async () => {
        const h = await open('Tasks', ['## Heading', '- tags:: #y #x', '- [ ] Row', '']);
        const filled = card(h);
        const remove = async (tag: string) => {
            h.root.findAll('tv-icon-btn').find(one => one.dataset.press === `tags:${tag}:remove`)!.click();
            await settle();
        };
        await remove('x');
        await remove('y');
        press(h, 'all', 'current');
        expect(card(h)).toEqual(filled);
        await remove('y');
        await remove('x');
        press(h, 'all', 'current');
        expect(card(h)).toEqual(filled);
        expect(filled).toEqual(['- [ ] Row', '    - tags:: #x #y']);
    });
});
