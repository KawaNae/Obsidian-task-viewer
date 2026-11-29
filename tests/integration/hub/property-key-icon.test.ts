/**
 * A custom property's key in the hub, marked with the icon of its value's
 * type, in the running E2E vault, on the desktop's box and on a phone's
 * sheet (`.is-phone` on the body).
 *
 * - The key's label begins with the icon the type is marked with in the
 *   row's menu and the card's (`type`, `hash`, `toggle-left`, `list`), as
 *   large, of the colour, and as far from the key's text as a built-in's
 *   label's icon (the tags' row)
 * - The icon follows the value's type: a text converted to a list by the
 *   row's menu is marked as a list
 * - A key longer than what the icon leaves of the label is cut short with
 *   an ellipsis, and its field begins where a short key's field does, as
 *   wide
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault (path in dev-paths.mjs) open
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/hub/property-key-icon.test.ts
 */
import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import { obsidianEval } from '../helpers/cli-helper';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { tr } from '../helpers/view-helper';
import { UNTIL, waitForFileDeindexed } from '../helpers/waits';
import { DIALOG_ROWS } from '../helpers/dialog-rows';
import { MENUS } from '../helpers/menus';

const TEST_FILE = 'test-int-hub-property-key-icon.md';

const LONG = 'review-before-release-deadline';
const JA = '担当者の所属部署と連絡先の一覧';

const LINES = [
    '# 見出し',
    '- [ ] 行 @2026-10-01',
    '\t- team:: a',
    '\t- estimate-hours:: 3',
    `\t- ${LONG}:: true`,
    `\t- ${JA}::`,
    '\t\t- 営業',
    '\t\t- 開発',
    '',
];

const PRELUDE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plugin = app.plugins.plugins['obsidian-task-viewer'];
${UNTIL}
${DIALOG_ROWS}
${MENUS}
const hub = () => document.querySelector('.tv-overlay:not(.is-closing) .task-hub');
const nameInput = () => hub()?.querySelector('.tv-form__name-section input') ?? null;
const propRow = key => [...hub().querySelectorAll('.tv-form__row')].find(r => r.querySelector('.task-hub__prop-key')?.textContent === key);
const tagsRow = () => hub().querySelector('.task-hub__tag-add-wrap').closest('.tv-form__row');
const iconOf = label => label.querySelector(':scope > .tv-form__label-icon');
/** What the icon of \`label\` is, and how it is drawn beside the label's text. */
const iconLook = (label, text) => {
    const icon = iconOf(label);
    const svg = icon?.querySelector('svg');
    const box = svg?.getBoundingClientRect();
    return {
        first: label.firstElementChild === icon,
        name: [...(svg?.classList ?? [])].find(c => c.startsWith('lucide-'))?.slice('lucide-'.length) ?? null,
        size: box ? [box.width, box.height] : null,
        color: icon ? getComputedStyle(icon).color : null,
        gap: icon && text ? Math.round((text.getBoundingClientRect().left - icon.getBoundingClientRect().right) * 10) / 10 : null,
    };
};
const fieldOf = row => row.querySelector('.tv-form__control');
`;

function run<T>(body: string): T {
    const result = obsidianEval(`(async () => { ${PRELUDE}\n${body}\n})()`);
    if (result && typeof result === 'object' && 'error' in (result as object)) {
        throw new Error(`eval failed: ${(result as { error: string }).error}`);
    }
    return result as T;
}

function openHub(phone: boolean): void {
    run(`
        if (${phone}) document.body.classList.add('is-phone');
        const task = plugin.getIndex().getTasks().find(t => t.file === ${JSON.stringify(TEST_FILE)} && t.content.startsWith('行'));
        if (!task) throw new Error('no row');
        plugin.openTaskHub(task.id);
        await until(() => hub() && nameInput());
        chooseHubTab(hub(), 'detail');
        await sleep(200);
        return 'ok';
    `);
}

beforeEach(async () => { await writeIndexedTestFile(TEST_FILE, LINES.join('\n')); });
afterEach(() => {
    run(`
        document.body.classList.remove('is-phone');
        closeMenus();
        document.querySelectorAll('.tv-overlay:not(.is-closing) .tv-overlay__close').forEach(b => b.click());
        await sleep(100);
        formRow(hub())?.querySelector('.tv-form__discard')?.click();
        await until(() => !document.querySelector('.tv-overlay'));
        return 'ok';
    `);
});

afterAll(async () => {
    deleteTestFile(TEST_FILE);
    await waitForFileDeindexed(TEST_FILE);
});

interface Look { first: boolean; name: string | null; size: number[] | null; color: string | null; gap: number | null }

for (const phone of [false, true]) {
    const where = phone ? "on a phone's sheet" : "on the desktop's box";

    describe(`a custom property's key ${where}`, () => {
        it('begins with the icon of its value\'s type, drawn as a built-in\'s label\'s icon', () => {
            openHub(phone);
            const seen = run<{ props: Record<string, Look>; tags: Look }>(`
                const props = {};
                for (const key of ${JSON.stringify(['team', 'estimate-hours', LONG, JA])}) {
                    const label = propRow(key).querySelector('.tv-form__label');
                    props[key] = iconLook(label, label.querySelector('.task-hub__prop-key'));
                }
                // The tags' label's text is its text node, measured by a range.
                const tagsLabel = tagsRow().querySelector('.tv-form__label');
                const range = document.createRange();
                range.selectNodeContents([...tagsLabel.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()));
                const tags = iconLook(tagsLabel, { getBoundingClientRect: () => range.getBoundingClientRect() });
                return JSON.stringify({ props, tags });
            `);
            expect(Object.fromEntries(Object.entries(seen.props).map(([key, look]) => [key, look.name]))).toEqual({
                team: 'type', 'estimate-hours': 'hash', [LONG]: 'toggle-left', [JA]: 'list',
            });
            for (const [key, look] of Object.entries(seen.props)) {
                expect(look.first, key).toBe(true);
                expect(look.size, key).toEqual(seen.tags.size);
                expect(look.color, key).toBe(seen.tags.color);
                expect(look.gap, key).toBe(seen.tags.gap);
            }
        });

        it('cuts a long key short with an ellipsis, its field beginning where a short key\'s does, as wide', () => {
            openHub(phone);
            const seen = run<Record<string, { cut: boolean; ellipsis: string; label: number; field: number[] }>>(`
                const out = {};
                for (const key of ${JSON.stringify(['team', LONG, JA])}) {
                    const row = propRow(key);
                    const text = row.querySelector('.task-hub__prop-key');
                    const field = fieldOf(row).getBoundingClientRect();
                    out[key] = {
                        cut: text.scrollWidth > text.clientWidth,
                        ellipsis: getComputedStyle(text).textOverflow,
                        label: row.querySelector('.tv-form__label').getBoundingClientRect().width,
                        field: [Math.round(field.left * 10) / 10, Math.round(field.right * 10) / 10],
                    };
                }
                return JSON.stringify(out);
            `);
            expect(seen.team.cut).toBe(false);
            for (const key of [LONG, JA]) {
                expect(seen[key].cut, key).toBe(true);
                expect(seen[key].ellipsis, key).toBe('ellipsis');
                expect(seen[key].label, key).toBe(seen.team.label);
                expect(seen[key].field, key).toEqual(seen.team.field);
            }
        });
    });
}

describe('a custom property\'s key icon follows its type', () => {
    it('marks a text converted to a list by the row\'s menu as a list', () => {
        openHub(false);
        const seen = run<string[]>(`
            const nameOf = () => iconLook(propRow('team').querySelector('.tv-form__label'), null).name;
            const before = nameOf();
            propRow('team').querySelector('button.tv-form__menu-button').click();
            menuItem(i => i.titleEl?.textContent === ${JSON.stringify(tr('modal.hub.toList'))});
            await until(() => propRow('team')?.querySelector('.task-hub__list-item'));
            await sleep(200);
            return JSON.stringify([before, nameOf()]);
        `);
        expect(seen).toEqual(['type', 'list']);
    });
});
