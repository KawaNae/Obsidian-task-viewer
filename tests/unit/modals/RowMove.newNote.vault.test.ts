import { describe, it, expect, afterEach, vi } from 'vitest';
import { TFile } from 'obsidian';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { DEFAULT_SETTINGS, type PropertyValue, type Task } from '../../../src/types';
import { NoteOps } from '../../../src/services/data/NoteOps';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import { RowMove, type MoveHost } from '../../../src/modals/hub/RowMove';
import {
    getEffectiveColor, getEffectiveLinestyle, getEffectiveMask, getEffectiveProperties, getEffectiveTags,
} from '../../../src/services/data/EffectiveProperties';
import { MovePlace } from '../helpers/movePlace';
import { refusalNotice } from '../../../src/services/core/RefusalClause';

/**
 * A row moved by the hub (`RowMove`) to a note the move makes, over a vault:
 * the real send writes the note, and the index reads it. Every value the
 * row and its subtree had in effect where they stood, they have in the new
 * note: the values they inherited are written into it, each in its layer,
 * and nothing is written to the rows. While the move lasts, no key is a row
 * and the draft shows what it will inherit there.
 */

const FILE = 'note.md';
const NEW = 'Fresh.md';

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * What a row has in effect, as the views read it. A built-in with no value
 * and one not given are alike (no color, no date); a custom property is its
 * type and what that type means, no value among them.
 */
function inEffect(task: Task) {
    const cc = task.cascadeContext ?? {};
    return {
        startDate: (task.startDate || cc.startDate) ?? undefined,
        startTime: (task.startTime || cc.startTime) ?? undefined,
        endDate: (task.endDate || cc.endDate) ?? undefined,
        endTime: (task.endTime || cc.endTime) ?? undefined,
        due: (task.due || cc.due) ?? undefined,
        color: getEffectiveColor(task) ?? undefined,
        linestyle: getEffectiveLinestyle(task) ?? undefined,
        mask: getEffectiveMask(task) ?? undefined,
        tags: [...getEffectiveTags(task)].sort(),
        properties: Object.fromEntries(Object.values(getEffectiveProperties(task))
            .map(({ key, value }) => [key, { type: value.type, means: meaning(value) }])),
    };
}

function meaning(property: PropertyValue): unknown {
    switch (property.type) {
        case 'list': return property.items.map(meaning);
        case 'boolean': return property.boolean;
        case 'number': return property.number;
        case 'text': return property.text;
        case 'null': return null;
    }
}

async function open(lines: string[], others: Record<string, string[]> = {}) {
    const { contents, session } = await openLiveVault({ [FILE]: lines, ...others }, s => { live = s; });
    const getSettings = () => ({ ...DEFAULT_SETTINGS });
    const ops = new NoteOps(session.app, session.ops, getSettings, {
        places: new NotePlaces(session.app, getSettings),
        getTask: (id) => session.index.getTask(id),
        timers: () => null,
    });
    const named = (name: string) => session.index.getTasks().find(one => one.content === name);
    const row = named('Row')!;
    const preview = (await ops.previewSend([row.id]))!;
    const host: MoveHost = {
        say: vi.fn(), refuse: vi.fn(), drafted: vi.fn(), placed: vi.fn(), underWay: vi.fn(), showDraft: vi.fn(),
        submit: vi.fn(), leave: vi.fn(), close: vi.fn(), putTyped: vi.fn(() => true), sourceChanged: vi.fn(), edited: vi.fn(),
    };
    const move = new RowMove(preview, 'here', { settings: DEFAULT_SETTINGS, unit: '    ', ops, host });
    const place = new MovePlace(move);
    await settle();
    return { session, move, place, host, named, file: (path: string) => contents.get(path)?.split('\n') };
}

/** Move the row `Row` of `lines` to the new note, under `heading` (empty: the note's end); each of `names` in effect before and after. */
async function toNewNote(lines: string[], heading: string, names: readonly string[] = ['Row']) {
    const m = await open(lines);
    const before = names.map(name => inEffect(m.named(name)!));
    m.place.change({ note: { text: 'Fresh', picked: null }, heading });
    await settle();
    const shown = { rows: m.move.rows().rows, task: m.move.task() };
    const draft = m.move['draft'].subtree();
    m.move.write();
    await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
    const after = names.map(name => {
        const there = m.named(name);
        expect(there?.file).toBe(NEW);
        return inEffect(there!);
    });
    return { m, before, after, shown, draft, note: m.file(NEW)! };
}

const FM = (...lines: string[]) => ['---', ...lines, '---'];

/** Each key kind, in each layer it can come from: the frontmatter, the root, a heading, nested headings, a key over two layers. */
const LAYERS: Record<string, string[]> = {
    'the frontmatter': [
        ...FM('tv-start: "2026-12-01T09:00"', 'tv-end: 2026-12-02', 'tv-due: 2026-12-05', 'tv-color: red', 'tv-linestyle: dashed', 'tv-mask: "***"', 'tags: [p]', 'owner: me'),
        '# Tasks', '- [ ] Row', '',
    ],
    'the root': [
        '- tv-start:: 2026-12-01T09:00', '- tv-end:: 2026-12-02', '- tv-due:: 2026-12-05', '- tv-color:: red', '- tv-linestyle:: dashed',
        '- tv-mask:: ***', '- tags:: #a', '- team:: core', '- who::', '    - x', '    - y',
        '# Tasks', '- [ ] Row', '',
    ],
    'a heading': [
        '# Tasks', '- tv-start:: 2026-12-01T09:00', '- tv-end:: 2026-12-02', '- tv-due:: 2026-12-05', '- tv-color:: red', '- tv-linestyle:: dashed',
        '- tv-mask:: ***', '- tags:: #b', '- team:: web', '- n:: 3', '- area::', '- [ ] Row', '',
    ],
    'nested headings': [
        '# Plan', '- tv-start:: 2026-12-01T09:00', '- tv-color:: red', '- tags:: #b', '- team:: core', '- area:: lab',
        '## Detail', '- tv-start:: 11:00', '- tv-end:: 18:00', '- tv-color:: blue', '- tags:: #c', '- team:: web', '- area::', '- [ ] Row', '',
    ],
    'two layers': [
        ...FM('tv-start: "2026-12-01"', 'tags: [p]', 'tv-color: red'),
        '- tv-end:: 2026-12-02', '- tags:: #a', '- tv-color:: green', '- team:: core',
        '# Tasks', '- tv-start:: 11:00', '- tv-end:: 18:00', '- tags:: #b', '- tv-color::', '- team:: web', '- [ ] Row', '',
    ],
    'the root and a heading, the date of one and the time of the other': [
        '- tv-start:: 2026-12-01', '- tv-due:: 2026-12-05', '- tags:: #a', '- tv-mask:: ***',
        '# Tasks', '- tv-start:: 11:00', '- tv-mask::', '- tags:: #b', '- [ ] Row', '',
    ],
};

describe('moved to a new note, each key keeps its value in effect', () => {
    for (const [layer, lines] of Object.entries(LAYERS)) {
        for (const heading of ['Tasks', '']) {
            it(`from ${layer}, ${heading ? 'under the heading typed' : 'to the note\'s end'}`, async () => {
                const r = await toNewNote(lines, heading);
                expect(r.after).toEqual(r.before);
                // No key is a row while the move lasts: the note gives what the row had.
                expect(r.shown.rows).toEqual([]);
                expect(inEffect(r.shown.task)).toEqual(r.before[0]);
                // Nothing written to the row: what it had, it inherits there.
                expect(r.draft).toEqual(['- [ ] Row']);
                expect(r.note).toContain('- [ ] Row');
            });
        }
    }

    it('the values it inherited are written into the note, each in its layer, a built-in with no value none; to the note\'s end, the root and the heading as one', async () => {
        const lines = LAYERS['the root and a heading, the date of one and the time of the other'];
        expect((await toNewNote(lines, 'Tasks')).note).toEqual([
            '- tv-start:: 2026-12-01', '- tv-due:: 2026-12-05', '- tags:: #a', '', '## Tasks', '- tv-start:: 11:00', '- tags:: #b', '- [ ] Row', '',
        ]);
        expect((await toNewNote(lines, '')).note).toEqual([
            '- tv-start:: 2026-12-01 11:00', '- tv-due:: 2026-12-05', '- tags:: #a #b', '- [ ] Row', '',
        ]);
    });
});

describe('moved to a new note with its subtree', () => {
    const TREE = [
        ...FM('tv-due: 2026-12-05', 'tags: [p]'),
        '- team:: core',
        '# Tasks', '- tv-color:: red', '- tv-start:: 09:00', '- area::',
        '- [ ] Row', '    - [ ] Kid', '        - [ ] Grand', '    - [ ] Own', '        - tv-color:: blue', '        - team:: mine', '',
    ];

    for (const heading of ['Tasks', '']) {
        it(`each child has what it had in effect, ${heading ? 'under the heading typed' : 'to the note\'s end'}`, async () => {
            const names = ['Row', 'Kid', 'Grand', 'Own'];
            const r = await toNewNote(TREE, heading, names);
            expect(r.after).toEqual(r.before);
            expect(r.shown.rows).toEqual([]);
            expect(r.draft).toEqual(TREE.slice(TREE.indexOf('- [ ] Row'), -1));
        });
    }
});

describe('a new note read, made elsewhere before the move', () => {
    const SRC = ['# Plan', '- tv-color:: red', '- tags:: #a', '- [ ] Row', '    - [ ] Kid', ''];

    it('is not moved to, nothing written; read again as the note there is, the keys are rows, and moved then, the rows keep their values', async () => {
        const m = await open(SRC);
        const before = ['Row', 'Kid'].map(name => inEffect(m.named(name)!));
        m.place.change({ note: { text: 'Fresh', picked: null }, heading: 'Tasks' });
        await settle();
        expect(m.move.rows().rows).toEqual([]);
        await m.session.app.vault.create(NEW, 'made by someone\n');
        await settle();

        m.move.write();
        await vi.waitFor(() => expect(m.move.canWrite()).toBe(true));
        expect(m.host.close).not.toHaveBeenCalled();
        expect(m.file(NEW)).toEqual(['made by someone', '']);
        expect(m.named('Row')?.file).toBe(FILE);
        expect(m.place.drawn.at(-1)?.issues).toContainEqual({
            at: 'form', tone: 'error',
            text: refusalNotice({ file: NEW, reason: { kind: 'changed' }, subject: 'Row' }),
        });
        // Read again as the note there is: the values the row had from where it stood are rows to choose.
        expect(m.move.rows().rows.map(row => row.key)).toEqual(expect.arrayContaining(['color', 'tag:a']));

        m.move.write();
        await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
        expect(['Row', 'Kid'].map(name => {
            expect(m.named(name)?.file).toBe(NEW);
            return inEffect(m.named(name)!);
        })).toEqual(before);
    });

    it('a note there is read, taken away before the move: not moved to, nothing written, and read again as a new note', async () => {
        const m = await open(SRC, { 'Other.md': ['# Tasks', ''] });
        m.place.change({ note: { text: 'Other', picked: null }, heading: 'Tasks' });
        await settle();
        expect(m.move.rows().rows).not.toEqual([]);
        await m.session.app.fileManager.trashFile(m.session.app.vault.getAbstractFileByPath('Other.md') as TFile);
        await settle();

        m.move.write();
        await vi.waitFor(() => expect(m.move.rows().rows).toEqual([]));
        expect(m.host.close).not.toHaveBeenCalled();
        expect(m.file('Other.md')).toBeUndefined();
        expect(m.file(FILE)).toEqual(SRC);
        expect(m.place.drawn.at(-1)?.issues).toContainEqual({
            at: 'form', tone: 'error',
            text: refusalNotice({ file: 'Other.md', reason: { kind: 'gone' }, subject: 'Row' }),
        });
    });
});

describe('while the move lasts, to a new note', () => {
    it('no key is a row, and the row shows the values it had from above as inherited there, from the note\'s lines', async () => {
        const lines = LAYERS['two layers'];
        const m = await open(lines);
        const here = m.move.task();
        m.place.change({ note: { text: 'Fresh', picked: null }, heading: '' });
        await settle();
        expect(m.move.rows().rows).toEqual([]);
        const there = m.move.task();
        expect(there.file).toBe(NEW);
        expect(inEffect(there)).toEqual(inEffect(here));
        // Inherited, not the row's own.
        expect(there.color).toBeUndefined();
        expect(there.cascadeContext).toMatchObject({ startDate: '2026-12-01', startTime: '11:00', endDate: '2026-12-02', endTime: '18:00' });
        // The heading's no value hid the root's color, and hides nothing in the new note: none is written.
        expect(there.cascadeContext?.color).toBeUndefined();
        expect(there.inheritedFrom?.fields.endTime).toMatchObject({ kind: 'section', heading: null });
        expect(there.inheritedFrom?.fields.startDate).toMatchObject({ kind: 'frontmatter' });
    });
});
