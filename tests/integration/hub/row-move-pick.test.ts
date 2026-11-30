/**
 * What a move says of each key under its field, and the row of every key
 * above [Move], chosen with the mouse, in the running E2E vault. The row
 * inherits a color from its note's frontmatter and a custom property from
 * its heading; the note it is sent to gives another of each, and a start
 * date the row had none of.
 *
 * - Sent there, the color's line under its field offers "current" and
 *   "destination", "current" chosen, and the row above [Move] counts the
 *   keys with a choice.
 * - A radio button pressed sets the field and the card to the side chosen;
 *   "current" pressed again puts them back.
 * - The word or the value of a side pressed, its `label`, chooses it as its
 *   radio button does, the radio button clicked once: with the focus in a
 *   text field, which keeps it, and with the focus in none.
 * - A value typed in one field, not committed, and another key's radio
 *   button pressed, or its word: the value is written first, the focus
 *   stays in its field, and the choice is made.
 * - A value typed and committed: the line stays, its current side the value.
 * - "All destination" and [Move]: the row written with none of the values
 *   of its own; "all current" again and [Move]: with them.
 * - The source open: every radio button disabled, a press doing nothing.
 * - The start date the row had none of: a line with no radio button, which
 *   one becomes once a date is typed; its "current" word where the due's
 *   line under the dates, with radio buttons, has it, on a desktop and on a
 *   phone's sheet.
 * - Custom properties left to the destination and put back in another
 *   order: the field's rows, the card's lines and the lines [Move] writes
 *   stay in the row's order.
 *
 * Every press is the mouse's, through Electron (`REAL_INPUT`), so that the
 * browser does with a press on a `label` what it does with a person's.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/row-move-pick.test.ts
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, readTestFile, writeIndexedTestFile, writeTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { REAL_INPUT } from '../helpers/real-input';

const TEST_FILE = 'test-int-row-move-pick.md';
const DEST_FILE = 'test-int-row-move-pick-dest.md';

const NOTE = [
    '---',
    'tv-color: red',
    '---',
    '# 予定',
    '- team:: a',
    '',
    '- [ ] 動かす行',
    '    - [ ] 子',
    '',
].join('\n');

const DEST = [
    '---',
    'tv-start: 2026-12-01',
    '---',
    '# 移動先',
    '- tv-color:: blue',
    '- team:: b',
    '',
].join('\n');

const PRELUDE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plugin = app.plugins.plugins['obsidian-task-viewer'];
${UNTIL}
${DIALOG_ROWS}
${REAL_INPUT}
const R = (window.__tvRowMovePickE2E ??= {});
const hub = () => document.querySelector('.tv-overlay:not(.is-closing) .task-hub');
const rowNamed = start => plugin.getIndex().getTasks().find(t => t.file === ${JSON.stringify(TEST_FILE)} && t.content.startsWith(start));
const placeInputs = () => [...hub().querySelectorAll('.task-hub__place input')];
const moveButton = () => hub().querySelector('.task-hub__move');
const act = () => formRow(hub()).querySelector('.mod-cta');
const typeIn = (input, text) => { input.focus(); input.value = text; input.setSelectionRange(text.length, text.length); input.dispatchEvent(new InputEvent('input', { bubbles: true })); };
const card = () => hub().querySelector('.task-hub__preview .task-card');
/** The color the card is drawn in. */
const cardColor = () => card().style.getPropertyValue('--file-accent').trim();
const colorInput = () => hub().querySelector('.tv-form__input-with-picker--color input.tv-ctrl__text-input');
const teamInput = () => [...hub().querySelectorAll('.tv-form__row')].find(r => r.querySelector('.task-hub__prop-key')?.textContent === 'team').querySelector('input.task-hub__value');
const startInput = () => hub().querySelector('.tv-form__row--dates .tv-form__field--date input.tv-ctrl__text-input');
/** The radio button of \`side\` of the line of \`key\` (\`all\` for the row above [Move]). */
const radio = (key, side) => hub().closest('.tv-overlay__panel').querySelector('[data-press="move:' + key + ':' + side + '"]');
/** The line of the key \`key\` under its field: the one whose radio buttons are keyed by it. */
const lineOf = key => radio(key, 'current')?.closest('.task-hub__move-row') ?? null;
/** Each side of the line \`el\` as [chosen, value]. */
const sidesOf = el => [...el.querySelectorAll('.task-hub__move-side')].map(side => [side.classList.contains('is-chosen'), side.querySelector('.task-hub__move-value').textContent]);
const sides = key => sidesOf(lineOf(key));
/** The side checked of the line of \`key\`, or null. */
const checked = key => ['current', 'destination'].find(side => radio(key, side)?.checked) ?? null;
const all = () => hub().closest('.tv-overlay__panel').querySelector('.task-hub__create-all');
/** Who has the focus: one of the fields named, or what it is. */
const focus = () => {
    const a = document.activeElement;
    if (a === colorInput()) return 'color';
    if (a === teamInput()) return 'team';
    if (a === startInput()) return 'start';
    if (a === document.body) return 'body';
    return a?.tagName + '.' + a?.className;
};
/** Count the clicks and the changes of every radio button of the hub from now on. */
const countRadio = () => {
    R.clicks = []; R.changes = [];
    R.off?.();
    const panel = hub().closest('.tv-overlay__panel');
    const onClick = e => { if (e.target.matches?.('input[type=radio]')) R.clicks.push(e.target.dataset.press); };
    const onChange = e => { if (e.target.matches?.('input[type=radio]')) R.changes.push(e.target.dataset.press); };
    panel.addEventListener('click', onClick, true);
    panel.addEventListener('change', onChange, true);
    R.off = () => { panel.removeEventListener('click', onClick, true); panel.removeEventListener('change', onChange, true); delete R.off; };
};
const counted = () => ({ clicks: R.clicks, changes: R.changes });
/** Open the hub on the row, begin a move by the button, and send it under 移動先 of the other note: the lines drawn. */
const beginMove = async () => {
    plugin.openTaskHub(rowNamed('動かす行').id);
    await until(() => hub()?.querySelector('.task-hub__shown') && moveButton());
    moveButton().click();
    await until(() => placeInputs().length === 2 && act());
    await sleep(100);
    typeIn(placeInputs()[0], ${JSON.stringify(DEST_FILE.slice(0, -3))});
    typeIn(placeInputs()[1], '移動先');
    await until(() => lineOf('color') && lineOf('prop:team'), 5000, 'no line of the color and the team');
    document.activeElement.blur();
    await until(() => !document.querySelector('.suggestion-container'));
    await sleep(100);
};
/** Choose the tab \`id\` and wait for its pane to be laid out. */
const tabTo = async id => {
    chooseHubTab(hub(), id);
    await until(() => hubTabOn(hub()) === id);
    await sleep(100);
};
/** Press \`el\` with the mouse, and wait for what it draws. */
const pressed = async el => {
    await press(el, { holdMs: 80 });
    await sleep(300);
};
`;

/** Run `body` (statements, ending in a `return`) in Obsidian after the prelude. */
function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

// The mouse is sent to the window, and the focus followed: the window has it.
beforeAll(() => { if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']); });

afterEach(() => {
    run(`
        R.off?.();
        document.querySelectorAll('.tv-overlay:not(.is-closing) .tv-overlay__close').forEach(b => b.click());
        await sleep(100);
        document.querySelectorAll('.tv-overlay:not(.is-closing) .tv-form__discard').forEach(b => b.click());
        await until(() => !document.querySelector('.tv-overlay'));
        return 'true';
    `);
});

afterAll(async () => {
    deleteTestFile(TEST_FILE);
    deleteTestFile(DEST_FILE);
    await waitForFileDeindexed(TEST_FILE);
    await waitForFileDeindexed(DEST_FILE);
});

/** The notes written: the destination first, holding no task, read once its cache has its frontmatter and no task. */
async function writeNotes(): Promise<void> {
    writeTestFile(DEST_FILE, DEST);
    run(`
        await until(() => {
            const cache = app.metadataCache.getCache(${JSON.stringify(DEST_FILE)});
            return cache?.frontmatter?.['tv-start'] && !(cache.listItems ?? []).some(item => item.task !== undefined);
        }, 8000, 'the destination not read as written');
        return 'true';
    `);
    await writeIndexedTestFile(TEST_FILE, NOTE);
}

const NONE = tr('modal.hub.move.none');

describe('the lines of a move under the fields, chosen with the mouse', () => {
    it('offers "current" and "destination" under the color sent where another is given, "current" chosen, and counts the keys with a choice above [Move]', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            return JSON.stringify({
                color: sides('color'),
                checked: checked('color'),
                field: [colorInput().value, colorInput().placeholder],
                card: cardColor(),
                all: { hidden: all().hidden, count: all().querySelector('.task-hub__create-all-count').textContent, current: radio('all', 'current').checked, destination: radio('all', 'destination').checked },
            });
        `);
        expect(seen).toEqual({
            color: [[true, 'red'], [false, 'blue']],
            checked: 'current',
            field: ['red', 'blue'],
            card: 'red',
            all: { hidden: false, count: tr('modal.hub.move.all.count', { count: '2' }), current: true, destination: false },
        });
    });

    it('sets the field and the card to "destination" by its radio button pressed, and back by "current" pressed again', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            countRadio();
            await pressed(radio('color', 'destination'));
            const destination = { sides: sides('color'), checked: checked('color'), field: [colorInput().value, colorInput().placeholder], card: cardColor(), ...counted() };
            countRadio();
            await pressed(radio('color', 'current'));
            const current = { sides: sides('color'), checked: checked('color'), field: [colorInput().value, colorInput().placeholder], card: cardColor(), ...counted() };
            return JSON.stringify({ destination, current });
        `);
        expect(seen).toEqual({
            destination: { sides: [[false, 'red'], [true, 'blue']], checked: 'destination', field: ['', 'blue'], card: 'blue', clicks: ['move:color:destination'], changes: ['move:color:destination'] },
            current: { sides: [[true, 'red'], [false, 'blue']], checked: 'current', field: ['red', 'blue'], card: 'red', clicks: ['move:color:current'], changes: ['move:color:current'] },
        });
    });

    it('chooses a side by its word or its value pressed, the radio button clicked once: with the focus in a text field, which keeps it, and in none', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            // The focus in the team's field, nothing typed: the color's line above it, out of the way of what the field lists.
            teamInput().focus();
            countRadio();
            await pressed(lineOf('color').querySelector('.task-hub__move-side--destination .task-hub__move-word'));
            const inField = { sides: sides('color'), checked: checked('color'), color: colorInput().value, card: cardColor(), focus: focus(), ...counted() };
            // The focus in none.
            document.activeElement.blur();
            countRadio();
            await pressed(lineOf('color').querySelector('.task-hub__move-side--current .task-hub__move-value'));
            const inNone = { sides: sides('color'), checked: checked('color'), color: colorInput().value, card: cardColor(), ...counted() };
            return JSON.stringify({ inField, inNone });
        `);
        expect(seen).toEqual({
            inField: { sides: [[false, 'red'], [true, 'blue']], checked: 'destination', color: '', card: 'blue', focus: 'team', clicks: ['move:color:destination'], changes: ['move:color:destination'] },
            inNone: { sides: [[true, 'red'], [false, 'blue']], checked: 'current', color: 'red', card: 'red', clicks: ['move:color:current'], changes: ['move:color:current'] },
        });
    });

    it('writes a value typed and not committed first, as another key\'s radio button is pressed, the focus left in its field, and then chooses', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            typeIn(teamInput(), 'c');
            countRadio();
            await pressed(radio('color', 'destination'));
            return JSON.stringify({
                team: sides('prop:team'),
                field: teamInput().value,
                focus: focus(),
                color: sides('color'),
                checked: checked('color'),
                card: cardColor(),
                ...counted(),
            });
        `);
        expect(seen).toEqual({
            team: [[true, 'c'], [false, 'b']],
            field: 'c',
            focus: 'team',
            color: [[false, 'red'], [true, 'blue']],
            checked: 'destination',
            card: 'blue',
            clicks: ['move:color:destination'],
            changes: ['move:color:destination'],
        });
    });

    it('writes a value typed and not committed first, as another key\'s word is pressed, the focus left in its field, and then chooses', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            typeIn(teamInput(), 'c');
            countRadio();
            await pressed(lineOf('color').querySelector('.task-hub__move-side--destination .task-hub__move-word'));
            return JSON.stringify({
                team: sides('prop:team'),
                field: teamInput().value,
                focus: focus(),
                color: sides('color'),
                checked: checked('color'),
                card: cardColor(),
                ...counted(),
            });
        `);
        expect(seen).toEqual({
            team: [[true, 'c'], [false, 'b']],
            field: 'c',
            focus: 'team',
            color: [[false, 'red'], [true, 'blue']],
            checked: 'destination',
            card: 'blue',
            clicks: ['move:color:destination'],
            changes: ['move:color:destination'],
        });
    });

    it('keeps the line of a value typed and committed, its current side the value', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            const line = lineOf('color');
            typeIn(colorInput(), 'green');
            keys('Enter');
            await until(() => sides('color')[0][1] === 'green', 3000, () => JSON.stringify(sides('color')));
            await sleep(100);
            return JSON.stringify({ same: lineOf('color') === line, color: sides('color'), checked: checked('color'), card: cardColor() });
        `);
        expect(seen).toEqual({ same: true, color: [[true, 'green'], [false, 'blue']], checked: 'current', card: 'green' });
    });

    // "Destination" chosen, a value typed in the key's own field makes it "current" once committed: the side pressed is chosen still.
    for (const by of ['radio button', 'word'] as const) {
        it(`chooses "destination" by its ${by} pressed though it was chosen, after a value typed and not committed in the key's field: the value written, kept as "current"`, async () => {
            await writeNotes();
            const seen = run<Record<string, unknown>>(`
                await beginMove();
                await tabTo('detail');
                await pressed(radio('color', 'destination'));
                // A value no suggestion lists: no list over the line.
                typeIn(colorInput(), '#00ff00');
                await sleep(300);
                countRadio();
                await pressed(${by === 'word' ? `lineOf('color').querySelector('.task-hub__move-side--destination .task-hub__move-word')` : `radio('color', 'destination')`});
                return JSON.stringify({
                    color: sides('color'),
                    checked: checked('color'),
                    field: [colorInput().value, colorInput().placeholder],
                    card: cardColor(),
                    focus: focus(),
                    clicks: R.clicks,
                });
            `);
            expect(seen).toEqual({
                color: [[false, '00ff00'], [true, 'blue']],
                checked: 'destination',
                field: ['', 'blue'],
                card: 'blue',
                focus: 'color',
                clicks: ['move:color:destination'],
            });
        });
    }
});

describe('the row of every key above [Move], chosen with the mouse', () => {
    /** The destination with the row moved to it, the row's lines and its child's as given. */
    const MOVED_TO_DEST = (own: string[], child: string[]) => ['---', 'tv-start: 2026-12-01', '---', '# 移動先', '- tv-color:: blue', '- team:: b', '- [ ] 動かす行', ...own, '    - [ ] 子', ...child, ''].join('\n');

    it('"all destination": every line set to the destination, and [Move] writes the row with none of the values of its own', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            await pressed(radio('all', 'destination'));
            const chosen = { color: checked('color'), team: checked('prop:team'), all: [radio('all', 'current').checked, radio('all', 'destination').checked], card: cardColor() };
            await pressed(act());
            await until(() => !hub(), 5000);
            return JSON.stringify({ chosen, open: !!hub() });
        `);
        expect(seen).toEqual({ chosen: { color: 'destination', team: 'destination', all: [false, true], card: 'blue' }, open: false });
        expect(readTestFile(DEST_FILE)).toBe(MOVED_TO_DEST([], []));
        // A link to where the row went left in its place.
        expect(readTestFile(TEST_FILE)).toBe(['---', 'tv-color: red', '---', '# 予定', '- team:: a', '', `- [[${DEST_FILE.slice(0, -3)}]]`, ''].join('\n'));
    });

    it('"all current" after "all destination": every line back, and [Move] writes the row with the values it had', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            await pressed(radio('all', 'destination'));
            await pressed(radio('all', 'current'));
            const chosen = { color: checked('color'), team: checked('prop:team'), all: [radio('all', 'current').checked, radio('all', 'destination').checked], card: cardColor() };
            await pressed(act());
            await until(() => !hub(), 5000);
            return JSON.stringify({ chosen, open: !!hub() });
        `);
        expect(seen).toEqual({ chosen: { color: 'current', team: 'current', all: [true, false], card: 'red' }, open: false });
        // The child inherits nothing of the row there, and is written the same values.
        expect(readTestFile(DEST_FILE)).toBe(MOVED_TO_DEST(['    - tv-color:: red', '    - team:: a'], ['        - tv-color:: red', '        - team:: a']));
    });

    for (const by of ['radio button', 'word'] as const) {
        it(`"all destination" pressed by its ${by} though it was chosen, after a value typed and not committed in a key's field: the value written, every line "destination"`, async () => {
            await writeNotes();
            const seen = run<Record<string, unknown>>(`
                await beginMove();
                await tabTo('detail');
                await pressed(radio('all', 'destination'));
                typeIn(colorInput(), '#00ff00');
                await sleep(300);
                countRadio();
                await pressed(${by === 'word' ? `all().querySelector('.task-hub__create-all-side--destination .task-hub__create-all-word')` : `radio('all', 'destination')`});
                return JSON.stringify({
                    color: sides('color'),
                    chosen: { color: checked('color'), team: checked('prop:team'), all: [radio('all', 'current').checked, radio('all', 'destination').checked] },
                    card: cardColor(),
                    focus: focus(),
                    clicks: R.clicks,
                });
            `);
            expect(seen).toEqual({
                color: [[false, '00ff00'], [true, 'blue']],
                chosen: { color: 'destination', team: 'destination', all: [false, true] },
                card: 'blue',
                focus: 'color',
                clicks: ['move:all:destination'],
            });
        });
    }
});

describe('the radio buttons of a move while the source is open', () => {
    it('are disabled, under the fields and above [Move], and a press does nothing', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            const toggle = hub().querySelectorAll('.task-hub__mode-toggle button');
            toggle[1].focus(); toggle[1].click();
            await until(() => hub().querySelector('.tv-source-editor__children .cm-content'));
            await sleep(200);
            const keyed = ['color', 'prop:team', 'all'];
            const disabled = keyed.flatMap(key => ['current', 'destination'].map(side => radio(key, side).disabled));
            countRadio();
            await pressed(radio('all', 'destination'));
            const after = { color: checked('color'), team: checked('prop:team'), all: [radio('all', 'current').checked, radio('all', 'destination').checked], ...counted() };
            toggle[0].focus(); toggle[0].click();
            await until(() => !hub().querySelector('.tv-source-editor__children .cm-content') && !radio('color', 'current').disabled);
            const back = keyed.flatMap(key => ['current', 'destination'].map(side => radio(key, side).disabled));
            return JSON.stringify({ disabled, after, back });
        `);
        expect(seen).toEqual({
            disabled: [true, true, true, true, true, true],
            after: { color: 'current', team: 'current', all: [true, false], clicks: [], changes: [] },
            back: [false, false, false, false, false, false],
        });
    });
});

describe('a date the row had none of and the destination gives', () => {
    it('is a line with no radio button, and one with them once a date is typed', async () => {
        await writeNotes();
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            const fact = () => startInput().closest('.tv-form__row').parentElement.querySelector('.task-hub__move-row--fact');
            const before = { fact: !!fact() && sidesOf(fact()), radios: fact()?.querySelectorAll('input').length ?? null, line: !!lineOf('startDate') };
            typeIn(startInput(), '2026-11-30');
            keys('Enter');
            await until(() => lineOf('startDate'), 3000, 'no line of the start date with a choice');
            await sleep(100);
            return JSON.stringify({ before, after: { sides: sides('startDate'), checked: checked('startDate'), fact: !!fact() } });
        `);
        expect(seen).toEqual({
            before: { fact: [[false, NONE], [true, '2026-12-01']], radios: 0, line: false },
            after: { sides: [[true, '2026-11-30'], [false, '2026-12-01']], checked: 'current', fact: false },
        });
    });

    /** The row has a due the destination gives another of: its line under the dates has radio buttons, the start's none. */
    const NOTE_DUE = NOTE.replace('tv-color: red', 'tv-color: red\ntv-due: 2026-11-25');
    const DEST_DUE = DEST.replace('tv-start: 2026-12-01', 'tv-start: 2026-12-01\ntv-due: 2026-12-10');

    for (const layout of ['desktop', 'phone'] as const) {
        it(`has its "current" word where the line with radio buttons under the dates has it, on ${layout === 'phone' ? "a phone's sheet" : 'a desktop'}`, async () => {
            writeTestFile(DEST_FILE, DEST_DUE);
            run(`
                await until(() => app.metadataCache.getCache(${JSON.stringify(DEST_FILE)})?.frontmatter?.['tv-due'], 8000, 'the destination not read as written');
                return 'true';
            `);
            await writeIndexedTestFile(TEST_FILE, NOTE_DUE);
            const seen = run<{ fact: number; choice: number; radios: number; words: string[] }>(`
                const phone = ${layout === 'phone'};
                if (phone) document.body.classList.add('is-phone', 'is-mobile');
                try {
                    await beginMove();
                    await until(() => lineOf('due'), 3000, 'no line of the due with a choice');
                    const fact = startInput().closest('.tv-form__row').parentElement.querySelector('.task-hub__move-row--fact');
                    const wordOf = line => line.querySelector('.task-hub__move-side--current .task-hub__move-word');
                    const leftOf = word => {
                        const first = document.createRange();
                        first.setStart(word.firstChild, 0);
                        first.setEnd(word.firstChild, 1);
                        return first.getBoundingClientRect().left;
                    };
                    return JSON.stringify({
                        fact: leftOf(wordOf(fact)),
                        choice: leftOf(wordOf(lineOf('due'))),
                        radios: fact.querySelectorAll('input, [role=radio]').length,
                        words: [wordOf(fact).textContent, wordOf(lineOf('due')).textContent],
                    });
                } finally {
                    if (phone) document.body.classList.remove('is-phone', 'is-mobile');
                }
            `);
            expect(seen.words).toEqual([tr('modal.hub.move.current'), tr('modal.hub.move.current')]);
            expect(seen.radios).toBe(0);
            expect(Math.abs(seen.fact - seen.choice)).toBeLessThanOrEqual(0.5);
        });
    }
});

describe('the order of the custom properties as their radio buttons are pressed', () => {
    /** The row inherits three keys; the destination gives the first alone, another value. */
    const NOTE_ORDER = ['---', 'tv-color: red', '---', '# 予定', '- team:: a', '- area:: x', '- size:: s', '', '- [ ] 動かす行', ''].join('\n');
    const KEYS = ['team', 'area', 'size'];

    it('keeps the field\'s rows, the card\'s lines and the note written in the row\'s order, whichever key is put back first', async () => {
        writeTestFile(DEST_FILE, DEST);
        run(`
            await until(() => app.metadataCache.getCache(${JSON.stringify(DEST_FILE)})?.frontmatter?.['tv-start'], 8000, 'the destination not read as written');
            return 'true';
        `);
        await writeIndexedTestFile(TEST_FILE, NOTE_ORDER);
        const seen = run<Record<string, unknown>>(`
            await beginMove();
            await tabTo('detail');
            const propKeys = ${JSON.stringify(KEYS)};
            const listed = () => [...hub().querySelectorAll('.task-hub__props .task-hub__prop-key')].map(el => el.textContent);
            /** The keys the card's lines say, in the order they stand. */
            const carded = () => {
                const text = card().textContent;
                return propKeys.filter(key => text.includes(key + '::')).sort((a, b) => text.indexOf(a + '::') - text.indexOf(b + '::'));
            };
            const at = () => ({ list: listed(), card: carded() });
            const filled = at();
            await pressed(radio('prop:area', 'destination'));
            const areaLeft = at();
            await pressed(radio('prop:team', 'destination'));
            await pressed(radio('prop:team', 'current'));
            await pressed(radio('prop:area', 'current'));
            const back = at();
            await pressed(act());
            await until(() => !hub(), 5000);
            return JSON.stringify({ filled, areaLeft, back });
        `);
        expect(seen).toEqual({
            filled: { list: KEYS, card: KEYS },
            areaLeft: { list: KEYS, card: ['team', 'size'] },
            back: { list: KEYS, card: KEYS },
        });
        expect(readTestFile(DEST_FILE)).toBe(['---', 'tv-start: 2026-12-01', '---', '# 移動先', '- tv-color:: blue', '- team:: b',
            '- [ ] 動かす行', '\t- tv-color:: red', '\t- team:: a', '\t- area:: x', '\t- size:: s', ''].join('\n'));
    });
});
