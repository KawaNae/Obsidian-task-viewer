/**
 * A due that writes a time and no date (`@2031-01-15>>17:00`), in the running
 * E2E vault: the task carries an error and is not drawn by the views, the editor
 * underlines the due, a write-back of the row leaves `>>17:00` on the line,
 * and a `tv-due` the task inherits does not make the block read.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/editor/time-only-due.test.ts
 */
import { describe, it, expect, afterAll, afterEach } from 'vitest';
import { obsidianEval, sleep } from '../helpers/cli-helper';
import { deleteTestFile, readTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';

const FILE = 'test-int-time-only-due.md';
const INHERIT_FILE = 'test-int-time-only-due-inherit.md';

const LINE = '- [ ] 会議 @2031-01-15>>17:00';

const PRELUDE = `
const plugin = app.plugins.plugins['obsidian-task-viewer'];
${UNTIL}
const R = (window.__tvTimeOnlyDueE2E ??= {});
`;

function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

interface Held {
    validation?: { severity: string; rule: string; message: string };
    due?: string;
    startDate?: string;
    id: string;
}

/** The names of `file`'s tasks the views draw (the read service's visible ones). */
function drawn(file: string): string[] {
    return run<string[]>(`
        return plugin.getTaskReadService().getVisibleDisplayTasks()
            .filter(t => t.file === ${JSON.stringify(file)}).map(t => t.content);
    `);
}

/** The index's tasks of `file`, listed or not. */
function indexed(file: string): Held[] {
    return run<Held[]>(`
        await until(() => plugin.getIndex().getTasks().some(t => t.file === ${JSON.stringify(file)}));
        return JSON.stringify(plugin.getIndex().getTasks().filter(t => t.file === ${JSON.stringify(file)})
            .map(t => ({ id: t.id, due: t.due, startDate: t.startDate, validation: t.validation })));
    `);
}

afterEach(() => {
    run(`for (const name of Object.keys(R)) { R[name]?.detach(); delete R[name]; } return 'ok';`);
});

afterAll(async () => {
    deleteTestFile(FILE);
    deleteTestFile(INHERIT_FILE);
    await waitForFileDeindexed(FILE);
    await waitForFileDeindexed(INHERIT_FILE);
});

describe('a due of a time and no date', () => {
    it('carries an error, is not drawn by the views, is underlined in the editor, and stays on the line through a write-back', async () => {
        await writeIndexedTestFile(FILE, `${LINE}\n- [ ] 別の予定 @2031-01-16\n`);
        const task = indexed(FILE).find(t => t.validation)!;
        expect(task.validation?.severity).toBe('error');
        expect(task.validation?.rule).toBe('parse-error');
        expect(task.due).toBeUndefined();
        expect(task.startDate).toBeUndefined();
        expect(drawn(FILE)).toEqual(['別の予定']);

        const underlined = run<{ text: string; error: boolean }[]>(`
            await until(() => app.vault.getAbstractFileByPath(${JSON.stringify(FILE)}));
            const leaf = app.workspace.getLeaf('tab');
            await leaf.openFile(app.vault.getAbstractFileByPath(${JSON.stringify(FILE)}), { state: { mode: 'source', source: true } });
            R.leaf = leaf;
            await until(() => leaf.view.contentEl.querySelector('.tv-diag--error'));
            return JSON.stringify([...leaf.view.contentEl.querySelectorAll('.tv-diag')]
                .map(el => ({ text: el.textContent, error: el.classList.contains('tv-diag--error') })));
        `);
        expect(underlined).toEqual([{ text: '17:00', error: true }]);

        const written = run<boolean>(`
            const out = await plugin.getOperations().updateTask(${JSON.stringify(task.id)}, { statusChar: 'x' });
            return out.written;
        `);
        expect(written).toBe(true);
        const expected = '- [x] 会議 @2031-01-15>>17:00\n- [ ] 別の予定 @2031-01-16\n';
        for (let waited = 0; readTestFile(FILE) !== expected && waited < 5000; waited += 100) await sleep(100);
        expect(readTestFile(FILE)).toBe(expected);
    });

    it('is an error when the task inherits a tv-due, from the note or from a heading', async () => {
        await writeIndexedTestFile(INHERIT_FILE, [
            '---',
            'tv-due: 2031-01-31',
            '---',
            LINE,
            '',
            '## 2031-02-01',
            '- tv-due:: 2031-02-10',
            '',
            '- [ ] 打合せ @>>17:00',
            '- [ ] 別の予定 @2031-02-02',
            '',
        ].join('\n'));
        const tasks = indexed(INHERIT_FILE);
        const unread = tasks.filter(task => task.validation);
        expect(unread).toHaveLength(2);
        for (const task of unread) {
            expect(task.validation?.severity).toBe('error');
            expect(task.validation?.rule).toBe('parse-error');
            expect(task.due).toBeUndefined();
        }
        expect(drawn(INHERIT_FILE)).toEqual(['別の予定']);
    });
});
