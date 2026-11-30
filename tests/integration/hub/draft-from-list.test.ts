/**
 * A task created from a list of the sidebar, in the running E2E vault, as a
 * user does it: the "+" of a list's header, right after its count, opens the
 * hub on a task not written yet with what the list's filter names one value
 * of. A note the filter names is where the task goes, under the settings'
 * heading; where it names none, the note field opens empty. A value the note
 * chosen gives the same of is not written on the task's line, and choosing
 * another note compares again. A task that would not meet the filter is
 * warned of above the create, the conditions it does not meet listed under
 * the warning, and is created all the same. A condition the fields can meet
 * is a button that meets it, a value written at once or chosen from a menu,
 * and the focus goes on to the next condition's button, then the create.
 *
 * The notes' bytes are read back from the disk.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open,
 *     the settings' task heading "Tasks"
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/draft-from-list.test.ts
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, readTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { MENUS } from '../helpers/menus';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { DRAFT_HUB } from '../helpers/draft-hub';

const DAY = '2031-01-22';
const RED_NAME = 'test-int-draft-list-red';
const RED = `${RED_NAME}.md`;
const PLAIN_NAME = 'test-int-draft-list-plain';
const PLAIN = `${PLAIN_NAME}.md`;
const TAG = 'e2e-from-list';

/** A section that gives the color red; and one that gives nothing. */
const RED_NOTE = ['## Tasks', '- tv-color:: red', '', '## Other', '- [ ] 既存', ''].join('\n');
const PLAIN_NOTE = ['## Tasks', '', '## Other', '- [ ] 既存', ''].join('\n');

const INFO = 'tv-form__info';
const WARNING = 'tv-form__warning';

const PRELUDE = `
${UNTIL}
${DIALOG_ROWS}
${MENUS}
${DRAFT_HUB}
/** A Timeline on the day, its sidebar showing the one list \`filter\` names, its leaf kept to be closed after. */
const withList = async filter => {
    const leaf = app.workspace.getLeaf('tab');
    const list = { id: 'e2e-from-list', name: 'From list', filterState: filter, applyViewFilter: false };
    await leaf.setViewState({ type: 'timeline-view', state: { date: ${JSON.stringify(DAY)}, showSidebar: true, sidebar: [list] }, active: true });
    R.leaves.tl = leaf;
    let plus = null;
    await until(() => (plus = leaf.view.contentEl.querySelector('.sidebar-frame__header button[aria-label=' + JSON.stringify(${JSON.stringify(tr('pinnedList.createTask'))}) + ']')));
    return plus;
};
/** The list's "+" pressed: the hub's place fields, the line above the create, and where the "+" stands in its header. */
const openFrom = async filter => {
    const plus = await withList(filter);
    const header = plus.closest('.sidebar-frame__header');
    const after = plus.previousElementSibling?.className ?? '';
    plus.click();
    await until(() => draft() && noteInput());
    await until(() => lineSays().length > 0);
    await new Promise(r => setTimeout(r, 300));
    return { after, buttons: [...header.querySelectorAll('button')].length, note: noteInput().value, heading: headingInput().value, line: lineSays() };
};
/** The buttons of the conditions listed under the warning, in the order they stand. */
const conditionButtons = () => [...(draft()?.querySelectorAll('.task-hub__create-line .tv-form__issue-press') ?? [])];
/** Press \`button\` with the focus on it, as a click on it puts it there. */
const pressFocused = button => { button.focus(); button.click(); };
const createNamed = async name => {
    typeIn(nameInput(), name);
    nameInput().dispatchEvent(new FocusEvent('blur'));
    create();
    await until(() => !draft(), 5000, () => lineSays().join('|'));
};
`;

function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

interface Opened {
    after: string;
    buttons: number;
    note: string;
    heading: string;
    line: string[];
}

const filter = (...filters: unknown[]) => JSON.stringify({ filters, logic: 'and' });
const RED_IN = { property: 'color', operator: 'includes', value: ['red'] };
const TAGGED = { property: 'tag', operator: 'includes', value: [TAG] };
const DOING = { property: 'status', operator: 'includes', value: ['/'] };
const MEETING = { property: 'content', operator: 'contains', value: '会議' };
const READY = { property: 'content', operator: 'contains', value: '準備' };
const DOING_OR_DONE = { property: 'status', operator: 'includes', value: ['/', 'x'] };
const NOT_RED = { property: 'color', operator: 'excludes', value: ['red'] };
const or = (...filters: unknown[]) => ({ filters, logic: 'or' });

/** The task's line named `name` in `file`, and the lines under it, trimmed. */
function written(file: string, name: string): string[] {
    const lines = readTestFile(file).split('\n');
    const at = lines.findIndex(l => l.includes(name));
    expect(at).toBeGreaterThan(-1);
    const under = [];
    for (let i = at + 1; i < lines.length && /^\s+- /.test(lines[i]); i++) under.push(lines[i].trim());
    return [lines[at], ...under];
}

beforeAll(async () => {
    if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']);
    expect(run<string>(`return JSON.stringify(plugin.settings.taskHeading);`)).toBe('Tasks');
});

afterEach(async () => {
    run(`await cleanUpHubs(); return 'ok';`);
    for (const file of [RED, PLAIN]) {
        deleteTestFile(file);
        await waitForFileDeindexed(file);
    }
});

afterAll(() => {
    run(`await cleanUpHubs(); return 'ok';`);
});

describe('a task created from a list of the sidebar', () => {
    it('the filter naming a note: opens on it under the settings\' heading, writes the status and the tag, and not the color the section gives', async () => {
        await writeIndexedTestFile(RED, RED_NOTE);
        const steps = run<{ opened: Opened; unmet: string[] }>(`
            const opened = await openFrom(${filter(DOING, RED_IN, TAGGED, { property: 'file', operator: 'includes', value: [RED] })});
            const unmet = lineSays();
            await createNamed('ノートの決まるリストから');
            return JSON.stringify({ opened, unmet });
        `);
        expect(steps.opened).toEqual({
            after: 'pinned-list__count',
            buttons: 4,
            note: RED_NAME,
            heading: 'Tasks',
            line: [`${INFO}: ${tr('modal.newTask.toHead', { note: RED, heading: 'Tasks' })}`],
        });
        expect(steps.unmet).toEqual(steps.opened.line);
        expect(written(RED, 'ノートの決まるリストから')).toEqual([
            '- [/] ノートの決まるリストから',
            `- tags:: #${TAG}`,
        ]);
    });

    it('the filter naming no note: opens with the note field empty; the color is written where the note chosen does not give it, compared again as the note is chosen again', async () => {
        await writeIndexedTestFile(RED, RED_NOTE);
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ opened: Opened; red: string[]; plain: string[] }>(`
            const opened = await openFrom(${filter(RED_IN, TAGGED)});
            const red = await retyped(noteInput(), ${JSON.stringify(RED_NAME)});
            const plain = await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            await createNamed('ノートを選ぶリストから');
            return JSON.stringify({ opened, red, plain });
        `);
        expect(steps.opened).toMatchObject({ note: '', heading: 'Tasks', line: [`${INFO}: ${tr('modal.newTask.noNote')}`] });
        expect(steps.red).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: RED, heading: 'Tasks' })}`]);
        expect(written(PLAIN, 'ノートを選ぶリストから')).toEqual([
            '- [ ] ノートを選ぶリストから',
            `- tags:: #${TAG}`,
            '- tv-color:: red',
        ]);
    });

    it('chosen again into the note that gives the color: the color is taken out of the line', async () => {
        await writeIndexedTestFile(RED, RED_NOTE);
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        run(`
            await openFrom(${filter(RED_IN, TAGGED)});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            await retyped(noteInput(), ${JSON.stringify(RED_NAME)});
            await createNamed('選び直したリストから');
            return JSON.stringify(true);
        `);
        expect(written(RED, '選び直したリストから')).toEqual([
            '- [ ] 選び直したリストから',
            `- tags:: #${TAG}`,
        ]);
    });

    it('the filter naming more than one note: no warning while no note is chosen; one once a note the filter does not name is, taken back once it names it', async () => {
        await writeIndexedTestFile(RED, RED_NOTE);
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ opened: Opened; plain: string[]; red: string[] }>(`
            const opened = await openFrom(${filter(TAGGED, { property: 'file', operator: 'includes', value: [RED, 'test-int-draft-list-none.md'] })});
            const plain = await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const red = await retyped(noteInput(), ${JSON.stringify(RED_NAME)});
            return JSON.stringify({ opened, plain, red });
        `);
        expect(steps.opened).toMatchObject({ note: '', line: [`${INFO}: ${tr('modal.newTask.noNote')}`] });
        expect(steps.plain).toEqual([
            `${INFO}: ${tr('modal.newTask.toHead', { note: PLAIN, heading: 'Tasks' })}`,
            `${WARNING}: ${tr('modal.newTask.unmet.list')}`,
        ]);
        expect(steps.red).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: RED, heading: 'Tasks' })}`]);
    });

    it('warns above the create while the task would not meet the filter, takes it back once it does, and creates either way', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ unmet: string[]; met: string[] }>(`
            await openFrom(${filter(TAGGED, { property: 'content', operator: 'contains', value: '会議' })});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const unmet = lineSays();
            typeIn(nameInput(), '会議の準備');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => lineSays().length === 1);
            const met = lineSays();
            typeIn(nameInput(), '別の名前');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => lineSays().length === 2);
            create();
            await until(() => !draft(), 5000, () => lineSays().join('|'));
            return JSON.stringify({ unmet, met });
        `);
        const place = `${INFO}: ${tr('modal.newTask.toHead', { note: PLAIN, heading: 'Tasks' })}`;
        expect(steps.unmet).toEqual([place, `${WARNING}: ${tr('modal.newTask.unmet.list')}`]);
        expect(steps.met).toEqual([place]);
        expect(written(PLAIN, '別の名前')).toEqual(['- [ ] 別の名前', `- tags:: #${TAG}`]);
    });

    it('lists under the warning each condition the task does not meet, one fewer as the name meets one, and none with the warning once it meets them all', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ two: string[][]; one: string[][]; none: string[][]; line: string[] }>(`
            await openFrom(${filter(TAGGED, MEETING, READY)});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const two = lineList();
            typeIn(nameInput(), '会議');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => JSON.stringify(lineList()) !== JSON.stringify(two));
            const one = lineList();
            typeIn(nameInput(), '会議の準備');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => lineSays().length === 1);
            return JSON.stringify({ two, one, none: lineList(), line: lineSays() });
        `);
        expect(steps.two).toEqual([[contains('会議'), contains('準備')]]);
        expect(steps.one).toEqual([[contains('準備')]]);
        expect(steps.none).toEqual([]);
        expect(steps.line).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: PLAIN, heading: 'Tasks' })}`]);
    });

    it('lists a choice none of whose branches the task meets under "One of the following", and nothing of it once one branch is met', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ unmet: unknown[]; met: unknown[] }>(`
            await openFrom(${filter(TAGGED, { filters: [MEETING, READY], logic: 'or' })});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const unmet = lineList();
            typeIn(nameInput(), '準備');
            nameInput().dispatchEvent(new FocusEvent('blur'));
            await until(() => lineSays().length === 1);
            return JSON.stringify({ unmet, met: lineList() });
        `);
        expect(steps.unmet).toEqual([[{ text: tr('modal.newTask.unmet.anyOf'), list: [contains('会議'), contains('準備')] }]]);
        expect(steps.met).toEqual([]);
    });

    it('meets a condition by its button, one value written at once: the focus goes on to the next condition\'s button, the one of the same choice gone with it, and to the create once none is left', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ before: string[]; next: string; last: boolean; line: string[] }>(`
            await openFrom(${filter(or(DOING, MEETING), or(TAGGED, READY))});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const before = conditionButtons().map(b => b.textContent);
            pressFocused(conditionButtons()[0]);
            await until(() => conditionButtons().length === 2);
            const next = document.activeElement?.textContent ?? '';
            pressFocused(conditionButtons()[0]);
            await until(() => lineSays().length === 1);
            const last = document.activeElement === createButton();
            const line = lineSays();
            await createNamed('ボタンで直した');
            return JSON.stringify({ before, next, last, line });
        `);
        expect(steps.before).toHaveLength(4);
        expect(steps.next).toBe(steps.before[2]);
        expect(steps.last).toBe(true);
        expect(steps.line).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: PLAIN, heading: 'Tasks' })}`]);
        expect(written(PLAIN, 'ボタンで直した')).toEqual(['- [/] ボタンで直した', `- tags:: #${TAG}`]);
    });

    it('offers the values of a condition naming more than one in a menu under its button, and writes the one picked', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const done = run<string>(`return JSON.stringify(plugin.settings.statusDefinitions.find(d => d.char === 'x').label);`);
        const doing = run<string>(`return JSON.stringify(plugin.settings.statusDefinitions.find(d => d.char === '/').label);`);
        const steps = run<{ titles: string[]; line: string[]; focused: boolean }>(`
            await openFrom(${filter(DOING_OR_DONE)});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            pressFocused(conditionButtons()[0]);
            await until(() => menuTitles().length > 0);
            const titles = menuTitles();
            menuItem(i => i.titleEl?.textContent === ${JSON.stringify(done)});
            await until(() => lineSays().length === 1);
            const focused = document.activeElement === createButton();
            const line = lineSays();
            await createNamed('メニューで選んだ');
            return JSON.stringify({ titles, line, focused });
        `);
        expect([...steps.titles].sort()).toEqual([done, doing].sort());
        expect(steps.focused).toBe(true);
        expect(written(PLAIN, 'メニューで選んだ')).toEqual(['- [x] メニューで選んだ']);
    });

    it('hides with no value a color the note gives that the filter keeps the task from', async () => {
        await writeIndexedTestFile(RED, RED_NOTE);
        const steps = run<{ before: string[]; line: string[] }>(`
            await openFrom(${filter(NOT_RED)});
            await retyped(noteInput(), ${JSON.stringify(RED_NAME)});
            const before = conditionButtons().map(b => b.textContent);
            pressFocused(conditionButtons()[0]);
            await until(() => lineSays().length === 1);
            const line = lineSays();
            await createNamed('継承を隠した');
            return JSON.stringify({ before, line });
        `);
        expect(steps.before).toHaveLength(1);
        expect(steps.line).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: RED, heading: 'Tasks' })}`]);
        expect(written(RED, '継承を隠した')).toEqual(['- [ ] 継承を隠した', '- tv-color::']);
    });

    it('writes what is typed in a field first as a condition\'s button is pressed: the name typed meets its condition, and the button\'s meets the other', async () => {
        await writeIndexedTestFile(PLAIN, PLAIN_NOTE);
        const steps = run<{ before: number; line: string[]; name: string }>(`
            await openFrom(${filter(MEETING, or(DOING, READY))});
            await retyped(noteInput(), ${JSON.stringify(PLAIN_NAME)});
            const before = conditionButtons().length;
            typeIn(nameInput(), '会議');
            // The status's button, the choice's first: the name is written as the press is taken, and then the status.
            conditionButtons()[1].click();
            await until(() => lineSays().length === 1);
            const line = lineSays();
            const name = nameInput().value;
            create();
            await until(() => !draft(), 5000, () => lineSays().join('|'));
            return JSON.stringify({ before, line, name });
        `);
        expect(steps.before).toBe(3);
        expect(steps.line).toEqual([`${INFO}: ${tr('modal.newTask.toHead', { note: PLAIN, heading: 'Tasks' })}`]);
        expect(steps.name).toBe('会議');
        expect(written(PLAIN, '会議')).toEqual(['- [/] 会議']);
    });
});

/** The sentence of a condition that the content contains `text`, as the list under the warning says it. */
function contains(text: string): string {
    return tr('filter.sentence.content.contains', { property: tr('filter.property.content'), value: text });
}
