/**
 * Whether a card's task lines are drawn done, in the running E2E vault. A
 * task counts as complete when it and every task below it are done
 * (`isTaskCompleted`), so a done line with a task not done below it, however
 * deep, is open: the card is overdue past its end, its cause the child, and
 * the line carries `data-completion="partial"` and is drawn without the
 * strike and the faint colour Obsidian gives a done line. A line not done
 * then has no struck line around it, so no strike runs into it. A line done
 * with everything below it keeps them.
 *
 * The tasks are on a day long past, in a note of the test's own, and the
 * view shows them alone (a filter on the note's tag). A card and a line are
 * found by the name their text starts with.
 *
 * Prerequisites:
 *   - Obsidian is running with the E2E vault open, with the current build
 *     loaded (the preflight builds it into the vault)
 *
 * Run:  npx vitest run --config vitest.config.e2e.ts tests/integration/views/card-completion.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { deleteTestFile, writeIndexedTestFile } from '../helpers/test-file-manager';
import { PRELUDE, SETTLE_MS, addDays, closeViews, ev, openView, overrideSettings, readSettings, type HeldSettings } from '../helpers/view-helper';
import { waitForFileDeindexed } from '../helpers/waits';

const FILE = 'test-int-card-completion.md';
const DAY = '2026-01-21';
const NEXT = addDays(DAY, 1);
const TAG = 'tvcardcompletion';

const NOTE = [
    `- [x] cp-partial #${TAG} @${DAY}T10:00>12:00`,
    `    - [x] cp-step`,
    `        - [ ] cp-open`,
    `- [x] cp-folded #${TAG} @${DAY}T13:00>15:00`,
    `    - [x] cp-fstep`,
    `        - [ ] cp-fopen`,
    `    - [x] cp-fdone`,
    `- [x] cp-low #${TAG} @${DAY}T16:00>16:30`,
    `    - [x] cp-lstep`,
    `        - [ ] cp-lopen`,
    `- [-] cp-cancel #${TAG} @${DAY}T18:00>20:00`,
    `    - [ ] cp-copen`,
    `- [x] cp-done #${TAG} @${NEXT}T10:00>12:00`,
    `    - [x] cp-dstep`,
    `        - [x] cp-dleaf`,
    '',
].join('\n');

/** One task line a card draws. */
interface Line {
    name: string;
    completion: string | null;
    decoration: string;
    color: string;
    /** Whether a list item around it, in its card, is struck. */
    struckAround: boolean;
    /** Whether it is in the card's collapsed section of children. */
    inSection: boolean;
}

/** What one card shows of whether it is done. */
interface Card {
    overdue: string | null;
    cause: string | null;
    height: number;
    /** The count of its collapsed section of children, `n/m`, or null. */
    count: string | null;
    lines: Record<string, Line>;
}

/** The test's cards in `view`, by the name of each. */
function cards(view: string): Record<string, Card> {
    return ev(`(async () => {
        ${PRELUDE}
        await wait(${SETTLE_MS});
        const out = {};
        for (const card of V(${JSON.stringify(view)}).contentEl.querySelectorAll('.task-card')) {
            const content = card.querySelector('.task-card__content');
            const name = content?.textContent.match(/cp-[a-z]+/)?.[0];
            if (!name) continue;
            const lines = {};
            for (const li of content.querySelectorAll('li.task-list-item')) {
                const own = [...li.childNodes].filter(n => !(n instanceof Element && n.matches('ul, ol'))).map(n => n.textContent).join('');
                const line = own.match(/cp-[a-z]+/)?.[0];
                if (!line) continue;
                let struckAround = false;
                for (let up = li.parentElement?.closest('li'); up && content.contains(up); up = up.parentElement?.closest('li')) {
                    if (getComputedStyle(up).textDecorationLine.includes('line-through')) struckAround = true;
                }
                lines[line] = {
                    name: line,
                    completion: li.dataset.completion ?? null,
                    decoration: getComputedStyle(li).textDecorationLine,
                    color: getComputedStyle(li).color,
                    struckAround,
                    inSection: !!li.closest('.task-card__children'),
                };
            }
            out[name] = {
                overdue: card.dataset.overdue ?? null,
                cause: card.dataset.overdueCause ?? null,
                height: card.getBoundingClientRect().height,
                count: card.querySelector('.task-card__children-toggle')?.textContent.match(/\\d+\\/\\d+/)?.[0] ?? null,
                lines,
            };
        }
        return JSON.stringify(out);
    })()`);
}

const FILTER = { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: [TAG] }] };

let r: Record<string, Card>;
let heads: { dates: string[]; overdue: string[] };
let held: HeldSettings<'childCollapseThreshold'>;

beforeAll(async () => {
    // cp-folded has three lines below it: collapsed from three on.
    held = overrideSettings({ childCollapseThreshold: 3 });
    await writeIndexedTestFile(FILE, NOTE);
    // Viewed from a day, the window starts pastDaysToShow days before it.
    const past = readSettings(['pastDaysToShow']).pastDaysToShow as number;
    openView('cp-tl', 'timeline-view', { date: addDays(DAY, past), daysToShow: 2, zoomLevel: 1, showSidebar: false, filterState: FILTER });
    r = cards('cp-tl');
    heads = ev(`(async () => {
        ${PRELUDE}
        const cells = [...V('cp-tl').contentEl.querySelectorAll('.date-header .date-header__cell')].filter(c => c.dataset.date);
        return JSON.stringify({
            dates: cells.map(c => c.dataset.date),
            overdue: cells.filter(c => c.classList.contains('has-overdue')).map(c => c.dataset.date),
        });
    })()`);
});

afterAll(async () => {
    held?.restore();
    await closeViews();
    deleteTestFile(FILE);
    await waitForFileDeindexed(FILE);
});

describe('a done parent and child with a grandchild not done', () => {
    it('is overdue past its end, kept open by what is below it, and its day is marked overdue', () => {
        expect(r['cp-partial']).toMatchObject({ overdue: 'past-end', cause: 'child' });
        expect(heads.dates).toEqual([DAY, NEXT]);
        expect(heads.overdue).toEqual([DAY]);
    });

    it('draws the parent and the child partial, not struck, and the grandchild with nothing struck around it', () => {
        const { lines } = r['cp-partial'];
        expect(lines['cp-partial']).toMatchObject({ completion: 'partial', decoration: 'none' });
        expect(lines['cp-step']).toMatchObject({ completion: 'partial', decoration: 'none', struckAround: false });
        expect(lines['cp-open']).toMatchObject({ completion: 'open', decoration: 'none', struckAround: false });
    });

    it('draws a partial line in the colour of an open one, not the faint one of a done line', () => {
        const { lines } = r['cp-partial'];
        expect(lines['cp-partial'].color).toBe(lines['cp-open'].color);
        expect(lines['cp-partial'].color).not.toBe(r['cp-done'].lines['cp-done'].color);
    });

    it('counts every task below it in its collapsed section, and as done only those done with all below them', () => {
        // cp-fstep is done above cp-fopen, not done: of the three, cp-fdone alone counts as done.
        expect(r['cp-folded'].count).toBe('1/3');
    });

    it('draws its lines the same with its children collapsed', () => {
        const { lines } = r['cp-folded'];
        expect(lines['cp-folded']).toMatchObject({ completion: 'partial', decoration: 'none', inSection: false });
        expect(lines['cp-fstep']).toMatchObject({ completion: 'partial', decoration: 'none', inSection: true });
        expect(lines['cp-fopen']).toMatchObject({ completion: 'open', struckAround: false, inSection: true });
        expect(lines['cp-fdone']).toMatchObject({ completion: 'done', decoration: 'line-through' });
    });

    it('draws the parent of a card too low for its time partial', () => {
        expect(r['cp-low'].height).toBeLessThanOrEqual(32);
        expect(r['cp-low'].lines['cp-low']).toMatchObject({ completion: 'partial', decoration: 'none' });
    });
});

describe('a line of another status that counts as done', () => {
    it('is partial above a task not done, and not struck', () => {
        expect(r['cp-cancel']).toMatchObject({ overdue: 'past-end', cause: 'child' });
        expect(r['cp-cancel'].lines['cp-cancel']).toMatchObject({ completion: 'partial', decoration: 'none' });
    });
});

describe('a done parent with everything below it done', () => {
    it('is not overdue, and every line is done and struck', () => {
        const card = r['cp-done'];
        expect(card.overdue).toBeNull();
        for (const name of ['cp-done', 'cp-dstep', 'cp-dleaf']) {
            expect(card.lines[name]).toMatchObject({ completion: 'done', decoration: 'line-through' });
        }
    });
});
