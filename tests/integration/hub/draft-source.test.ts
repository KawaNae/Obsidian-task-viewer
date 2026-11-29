/**
 * The source mode of the hub on a task not written yet, in the running E2E
 * vault: the editor shows the draft's lines, the task's and those under it,
 * and writes nothing itself. Every field is shut while it is open, the
 * place's among them, the button that makes the note first too; the switch
 * back to the card takes the text into the draft, whose card shows the
 * lines under the task, and the create writes them with the task's line,
 * where the place says. A first line that is no task does not go back, why
 * said under the editor. The notes' bytes are read back from the disk.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open,
 *     its daily notes at the vault's root as YYYY-MM-DD, with no template
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/draft-source.test.ts
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { MENUS } from '../helpers/menus';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { DRAFT_HUB } from '../helpers/draft-hub';

/** A daily note not made: the test makes it by the create, and deletes it after. */
const DAY = '2031-01-23';
const DAILY = `${DAY}.md`;
const CHILD_FILE = 'test-int-draft-source.md';
const CHILD_NOTE = ['# 見出し', '- [ ] 親', '- [ ] 次', ''].join('\n');

const PRELUDE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
${UNTIL}
${DIALOG_ROWS}
${MENUS}
${DRAFT_HUB}
const rowTask = (file, name) => plugin.getIndex().getTasks().find(t => t.file === file && t.content === name);
const viewOf = which => {
    const el = draft()?.querySelector('.tv-source-editor__' + which + ' .cm-content');
    return el ? (el.cmTile?.view ?? el.cmView?.rootView?.view ?? null) : null;
};
/** Replace the text of the editor \`which\` from \`from\` to \`to\` (its end when not given) with \`insert\`. */
const edit = (which, from, to, insert) => { const view = viewOf(which); view.dispatch({ changes: { from, to: to ?? view.state.doc.length, insert } }); };
const pencil = () => draft().querySelectorAll('.task-hub__mode-toggle button')[0];
const sourceButton = () => draft().querySelectorAll('.task-hub__mode-toggle button')[1];
const pressButton = button => { button.focus(); button.click(); };
const source = () => ({
    open: !!viewOf('children'),
    parent: viewOf('parent')?.state.doc.toString() ?? null,
    children: viewOf('children')?.state.doc.toString() ?? null,
    message: shown(draft().querySelector('.task-hub__source-message')) ? draft().querySelector('.task-hub__source-message').textContent || null : null,
    focused: ['parent', 'children'].find(which => document.activeElement === draft()?.querySelector('.tv-source-editor__' + which + ' .cm-content')) ?? null,
});
const openSource = async () => {
    pressButton(sourceButton());
    await until(() => viewOf('children'));
    await sleep(100);
};
const backToCard = async () => {
    pressButton(pencil());
    await until(() => !viewOf('children'));
    await sleep(100);
};
const shutSays = () => [...draft().querySelectorAll('.task-hub__form > .tv-form__says--form .tv-form__warning')].map(el => el.textContent);
const makeButton = () => draft()?.querySelector('.task-hub__place .tv-form__issue-action') ?? null;
`;

function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

beforeAll(() => {
    if (process.platform === 'darwin') execFileSync('open', ['-a', 'Obsidian']);
    const there = run<boolean>(`return JSON.stringify(!!app.vault.getAbstractFileByPath(${JSON.stringify(DAILY)}));`);
    if (there) throw new Error(`${DAILY} in the E2E vault: the test makes and deletes it, so it does not run over one.`);
});

afterEach(() => {
    run(`await cleanUpHubs(); return 'true';`);
});

afterAll(async () => {
    deleteTestFile(DAILY);
    deleteTestFile(CHILD_FILE);
    await waitForFileDeindexed(DAILY);
    await waitForFileDeindexed(CHILD_FILE);
});

describe('the source of the hub on a task not written yet', () => {
    it('opened on a daily note\'s day: every field shut, the note\'s button among them; the lines typed under the task show on the card once back, and the create writes them', async () => {
        const seen = run<Record<string, unknown>>(`
            plugin.openDraftHub(plugin.getCreatePlaces().dailyNote(${JSON.stringify(DAY)}), { startDate: ${JSON.stringify(DAY)} });
            await until(() => nameInput() && makeButton());
            type(nameInput(), '書く');
            await until(() => card()?.textContent.includes('書く'));
            await openSource();
            const opened = {
                ...source(),
                shut: shutSays(),
                name: nameInput().disabled,
                place: placeInputs().map(input => input.disabled),
                make: makeButton().disabled,
                sourceActions: shown(draft().querySelector('.task-hub__source-actions')),
            };
            edit('children', 0, undefined, '- [ ] 子\\n- メモ');
            await backToCard();
            const back = {
                open: source().open,
                name: nameInput().disabled,
                make: makeButton().disabled,
                card: ['書く', '子', 'メモ'].map(text => card().textContent.includes(text)),
            };
            create();
            await until(() => !draft());
            await until(() => rowTask(${JSON.stringify(DAILY)}, '書く'));
            const task = rowTask(${JSON.stringify(DAILY)}, '書く');
            return JSON.stringify({ opened, back, disk: await disk(${JSON.stringify(DAILY)}), children: task.childIds.length });
        `);
        expect(seen.opened).toEqual({
            open: true,
            parent: `- [ ] 書く @${DAY}`,
            children: '',
            message: null,
            focused: 'parent',
            shut: [tr('modal.hub.source.fieldsShut')],
            name: true,
            place: [true, true],
            make: true,
            sourceActions: false,
        });
        expect(seen.back).toEqual({ open: false, name: false, make: false, card: [true, true, true] });
        expect(seen.disk).toBe(`## Tasks\n- [ ] 書く @${DAY}\n\t- [ ] 子\n\t- メモ\n`);
        expect(seen.children).toBe(1);
    });

    it('as a row\'s child, by Mod+Enter in the editor: the lines typed stand under the new task, at the parent\'s children\'s indentation', async () => {
        await writeIndexedTestFile(CHILD_FILE, CHILD_NOTE);
        const seen = run<Record<string, unknown>>(`
            plugin.openDraftHub({ kind: 'childOf', taskId: rowTask(${JSON.stringify(CHILD_FILE)}, '親').id }, {});
            await until(() => nameInput() && lineSays().length > 0);
            type(nameInput(), '新');
            await until(() => card()?.textContent.includes('新'));
            await openSource();
            edit('children', 0, undefined, '- メモ\\n- [ ] 孫');
            const content = draft().querySelector('.tv-source-editor__children .cm-content');
            content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, ctrlKey: navigator.platform.indexOf('Mac') < 0, bubbles: true, cancelable: true }));
            await until(() => !draft());
            await until(() => rowTask(${JSON.stringify(CHILD_FILE)}, '孫'));
            return JSON.stringify({ disk: await disk(${JSON.stringify(CHILD_FILE)}) });
        `);
        expect(seen.disk).toBe(['# 見出し', '- [ ] 親', '\t- [ ] 新', '\t\t- メモ', '\t\t- [ ] 孫', '- [ ] 次', ''].join('\n'));
    });

    it('does not go back on a first line that is no task, why said under the editor, the fields shut still, and the create writes nothing', async () => {
        await writeIndexedTestFile(CHILD_FILE, CHILD_NOTE);
        const seen = run<Record<string, unknown>>(`
            plugin.openDraftHub({ kind: 'childOf', taskId: rowTask(${JSON.stringify(CHILD_FILE)}, '親').id }, { content: '消す' });
            await until(() => nameInput() && lineSays().length > 0);
            await openSource();
            edit('parent', 0, undefined, '- [ ]');
            // The focus elsewhere in the hub, so the editor is seen to take it back.
            nameInput().closest('.task-hub').querySelector('.tv-overlay__close')?.focus();
            pressButton(pencil());
            await sleep(300);
            const back = { ...source(), name: nameInput().disabled };
            pencil().focus();
            create();
            await sleep(500);
            return JSON.stringify({ back, after: { ...source(), hub: !!draft() }, disk: await disk(${JSON.stringify(CHILD_FILE)}) });
        `);
        const stays = { open: true, parent: '- [ ]', children: '', message: tr('modal.hub.source.notTask'), focused: 'parent' };
        expect(seen.back).toEqual({ ...stays, name: true });
        expect(seen.after).toEqual({ ...stays, hub: true });
        expect(seen.disk).toBe(CHILD_NOTE);
    });
});
