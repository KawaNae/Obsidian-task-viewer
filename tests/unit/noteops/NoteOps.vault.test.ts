import { describe, it, expect, afterEach, vi } from 'vitest';
import realMoment from 'moment';
import { TFolder } from 'obsidian';
import { Notice } from '../mocks/obsidian';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { NoteOps } from '../../../src/services/data/NoteOps';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { t } from '../../../src/i18n';
import { refusalClause, refusalNotice } from '../../../src/services/core/RefusalClause';
import type { DestinationFacts, SendPreview } from '../../../src/services/data/NoteOps';
import { NotePlaces, type DestinationAsk, type NoteDestination } from '../../../src/services/data/NotePlaces';

// A daily note's template is expanded for its day.
vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * The send operation as the UI asks for it (`NoteOps`): what its dialog
 * opens on, the note a send goes to, and the one notice of what came of it.
 */

const FILE = 'note.md';

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

async function open(lines: string[], others: Record<string, string[]> = {}) {
    const { contents, session } = await openLiveVault({ [FILE]: lines, ...others }, s => { live = s; });
    const getSettings = () => ({ ...DEFAULT_SETTINGS });
    const ops = new NoteOps(session.app, session.ops, getSettings, {
        places: new NotePlaces(session.app, getSettings),
        getTask: (id) => session.index.getTask(id),
        timers: () => null,
    });
    const idOf = (content: string) => session.index.getTasks().find(one => one.content === content)!.id;
    const row = (content: string) => {
        const task = session.index.getTasks().find(one => one.content === content)!;
        return { taskId: task.id, base: task.subtreeLines! };
    };
    return { contents, session, ops, idOf, row, lines: () => contents.get(FILE)!.split('\n') };
}

describe('previewSend', () => {
    it('opens on each row once, in the order they stand, with its note\'s lines, to the settings\' section', async () => {
        const note = await open(['- [ ] A', '- [ ] P', '    - [ ] c', '']);

        const preview = await note.ops.previewSend([note.idOf('c'), note.idOf('P'), note.idOf('A')]);

        expect(preview?.rows.map(row => row.task.content)).toEqual(['A', 'P']);
        expect(preview?.rows[1].task.subtreeLines).toEqual(['- [ ] P', '    - [ ] c']);
        expect(preview?.rows[0].lines).toEqual(note.lines());
        expect(preview?.defaults.section).toEqual({ heading: 'Tasks', level: 2, side: 'head' });
    });

    it('opens on nothing when a row is not the one on the disk, and the user is told', async () => {
        const note = await open(['- [ ] A', '']);
        const id = note.idOf('A');
        // Changed from outside, and the index never told.
        note.contents.set(FILE, '- [ ] A2\n');

        expect(await note.ops.previewSend([id])).toBeNull();
        expect(Notice.messages).toHaveLength(1);
    });
});

describe('previewSend: the note field by default', () => {
    /** The note field a send of the row opens with, and the note it points at. */
    const noteOf = async (row: string, others: Record<string, string[]> = {}) => {
        const note = await open([row, ''], others);
        newNotesIn(note, 'Inbox');
        const preview = (await note.ops.previewSend([note.session.index.getTasks()[0].id]))!;
        const facts = await factsOf(note.ops, preview, { note: preview.defaults.note, heading: preview.defaults.section.heading });
        return { ask: preview.defaults.note, points: facts.kind === 'unnamed' ? 'unnamed' : facts.kind === 'ambiguous' ? facts.files.map(f => f.path) : facts.path };
    };

    it('the one note the row links to, picked: its namesakes leave it the one', async () => {
        const plan = { 'Projects/Plan.md': ['# p', ''], 'Old/Plan.md': [''] };
        expect(await noteOf('- [ ] 読む [[Projects/plan]]', plan)).toEqual({ ask: { text: 'Plan', picked: 'Projects/Plan.md' }, points: 'Projects/Plan.md' });
        expect(await noteOf('- [ ] 読む [計画](Projects/Plan.md)', plan)).toEqual({ ask: { text: 'Plan', picked: 'Projects/Plan.md' }, points: 'Projects/Plan.md' });
    });

    it('a link no note answers: its text, a new note where the link spells it, or in the folder for new notes', async () => {
        expect(await noteOf('- [ ] 読む [[Ideas/Later#h|あとで]]')).toEqual({ ask: { text: 'Ideas/Later', picked: null }, points: 'Ideas/Later.md' });
        expect(await noteOf('- [ ] 読む [[Later]]')).toEqual({ ask: { text: 'Later', picked: null }, points: 'Inbox/Later.md' });
    });

    it('no link, or more than one: a name made of the row, a new note in the folder for new notes', async () => {
        expect(await noteOf('- [ ] 設計 #plan')).toEqual({ ask: { text: '設計', picked: null }, points: 'Inbox/設計.md' });
        expect(await noteOf('- [ ] [[a]] と [[b]]', { 'a.md': [''], 'b.md': [''] })).toEqual({ ask: { text: 'a と b', picked: null }, points: 'Inbox/a と b.md' });
        // A link into its own note names none.
        expect(await noteOf('- [ ] 見る [[#Done]]')).toEqual({ ask: { text: '見る', picked: null }, points: 'Inbox/見る.md' });
    });

    it('the name made of the row finds the vault\'s note by it, in any folder; of two, neither', async () => {
        expect(await noteOf('- [ ] 2026-10-08', { 'Periodic/2026-10-08.md': [''] })).toMatchObject({ points: 'Periodic/2026-10-08.md' });
        expect(await noteOf('- [ ] 本', { 'a/本.md': [''], 'b/本.md': [''] })).toMatchObject({ points: ['a/本.md', 'b/本.md'] });
    });
});

describe('previewSend: links', () => {
    it('the links to a block of the rows\' subtrees, from elsewhere and from the rest of the note', async () => {
        const note = await open(
            ['- [ ] A ^a', '    - [ ] c ^c', '- [ ] B', '    - [[#^c]]', '- see [[#^a]]', ''],
            { 'other.md': ['x [[note#^c]]', ''] },
        );

        const preview = (await note.ops.previewSend([note.idOf('A'), note.idOf('B')]))!;

        // The link on line 3 goes with B.
        expect(preview.links).toEqual([
            { anchor: 'a', from: FILE, line: 4 },
            { anchor: 'c', from: 'other.md', line: 0 },
        ]);
    });
});

describe('readDestination', () => {
    it('reads a note not there as the empty note the send makes, a daily note\'s template aside: none of its headings, nothing inherited', async () => {
        const DAY = '2031-01-15';
        const note = await open(['- [ ] A', ''], { 'Templates/Daily.md': ['# {{title}}', '## Tasks', '- tv-color:: red', ''] });
        newNotesIn(note, '');
        // The daily notes as the core plugin's options name them.
        (note.session.app as unknown as { internalPlugins: unknown }).internalPlugins = {
            getPluginById: (id: string) => (id === 'daily-notes' ? { instance: { options: { format: 'YYYY-MM-DD', folder: '', template: 'Templates/Daily' } } } : null),
        };
        const preview = (await note.ops.previewSend([note.idOf('A')]))!;
        const ask = { note: typed(DAY), heading: 'Tasks' };

        const read = await note.ops.readDestination(preview, ask);
        expect(read).toMatchObject({ kind: 'new', path: `${DAY}.md`, seed: 'empty', heading: { kind: 'none' }, headings: [], inherits: {} });
        expect(read.kind === 'new' && read.inheritedFrom).toBeUndefined();

        // The same fields read as the day's daily note made of its template: what the send does not make.
        const daily = await new NotePlaces(note.session.app, () => DEFAULT_SETTINGS).readPlace(ask, '', () => ({ kind: 'daily', date: DAY }));
        expect(daily).toMatchObject({ kind: 'new', seed: 'daily', headings: [DAY, 'Tasks'], inherits: { color: 'red' } });
    });
});

describe('destinationFacts', () => {
    const facts = async (lines: string[], ask: Partial<DestinationAsk>, others: Record<string, string[]> = {}, sent = ['A']) => {
        const note = await open(lines, others);
        const preview = (await note.ops.previewSend(sent.map(note.idOf)))!;
        return factsOf(note.ops, preview, { note: { text: 'X', picked: null }, heading: 'Tasks', ...ask });
    };

    it('a name or a path no note can be made at: why', async () => {
        expect(await facts(['- [ ] A', ''], { note: typed('a|b') })).toEqual({ kind: 'unnamed', why: { ok: false, why: 'chars', chars: '|', at: 'name' } });
        expect(await facts(['- [ ] A', ''], { note: typed(' ') })).toEqual({ kind: 'unnamed', why: { ok: false, why: 'empty', at: 'name' } });
        expect(await facts(['- [ ] A', ''], { note: typed('.x/n') })).toEqual({ kind: 'unnamed', why: { ok: false, why: 'dot', at: 'folder' } });
    });

    it('a note there is by a name of words that would be no name: that note, not why', async () => {
        expect(await facts(['- [ ] A', ''], { note: typed('C# 入門') }, { 'Books/C# 入門.md': [''] })).toMatchObject({ kind: 'existing', path: 'Books/C# 入門.md' });
    });

    it('a new note by a path: to make, the first folder it makes, the heading typed made', async () => {
        const found = await facts(['- [ ] A', ''], { note: typed('projects/web/設計') }, { 'Projects/old.md': [''] });

        expect(found).toMatchObject({
            kind: 'new',
            by: 'path',
            folderMade: 'Projects/web',
            path: 'Projects/web/設計.md',
            to: { note: { kind: 'new', path: 'Projects/web/設計.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } },
            heading: { kind: 'none' },
            headings: [],
            ignored: false,
            namesakes: [],
            shared: [],
            unresolved: [],
        });
    });

    it('a new note by a name: in the folder for new notes the row\'s note has', async () => {
        const note = await open(['- [ ] A', ''], { 'Inbox/x.md': [''] });
        newNotesIn(note, 'Inbox');
        const preview = (await note.ops.previewSend([note.idOf('A')]))!;

        expect(await factsOf(note.ops, preview, { note: typed('設計'), heading: '' }))
            .toMatchObject({ kind: 'new', by: 'name', folderMade: null, path: 'Inbox/設計.md' });
    });

    it('more than one note by the name: which, and no note to send to', async () => {
        const found = await facts(['- [ ] A', ''], { note: typed('Plan') }, { 'a/Plan.md': [''], 'b/plan.md': [''] });

        expect(found.kind === 'ambiguous' && [found.name, found.files.map(f => f.path)]).toEqual(['Plan', ['a/Plan.md', 'b/plan.md']]);
    });

    it('one of them picked: that one', async () => {
        const found = await facts(['- [ ] A', ''], { note: { text: 'Plan', picked: 'b/plan.md' } }, { 'a/Plan.md': [''], 'b/plan.md': [''] });

        expect(found).toMatchObject({ kind: 'existing', path: 'b/plan.md' });
    });

    it('a note there is, named in another case: that note, and its heading one, none or many', async () => {
        const other = { 'Plan.md': ['# Top', '## Tasks', '## Done', '## Done', ''] };

        const one = await facts(['- [ ] A', ''], { note: typed('plan') }, other);
        expect(one).toMatchObject({ kind: 'existing', path: 'Plan.md', to: { note: { kind: 'existing', path: 'Plan.md' } }, heading: { kind: 'one' } });
        expect(one.kind === 'existing' && one.headings).toEqual(['Top', 'Tasks', 'Done', 'Done']);

        expect(await facts(['- [ ] A', ''], { note: typed('Plan'), heading: ' Later ' }, other))
            .toMatchObject({ to: { spot: { heading: 'Later' } }, heading: { kind: 'none' } });
        expect(await facts(['- [ ] A', ''], { note: typed('Plan'), heading: 'done' }, other))
            .toMatchObject({ heading: { kind: 'many', count: 2 } });
    });

    it('the rows\' own note: same, and another note holding only some of them: existing', async () => {
        expect(await facts(['- [ ] A', ''], { note: typed('note') })).toMatchObject({ kind: 'same', path: FILE });
        expect(await facts(['- [ ] A', ''], { note: typed('note') }, { 'b.md': ['- [ ] B', ''] }, ['A', 'B'])).toMatchObject({ kind: 'existing' });
    });

    it('a note the index does not read', async () => {
        expect(await facts(['- [ ] A', ''], { note: typed('Plan') }, { 'Plan.md': ['---', 'tv-ignore: true', '---', ''] })).toMatchObject({ ignored: true });
        expect(await facts(['- [ ] A', ''], { note: typed('Plan') }, { 'Plan.md': [''] })).toMatchObject({ ignored: false });
    });

    it('a new note by a path: the notes by its name in other folders', async () => {
        const found = await facts(['- [ ] A', ''], { note: typed('b/Plan') }, { 'a/Plan.md': [''] });

        expect(found.kind === 'new' && found.namesakes.map(file => file.path)).toEqual(['a/Plan.md']);
    });

    it('the ^ids a row of another note shares with the note; none for rows of the note itself', async () => {
        const lines = ['- [ ] A ^a', '    - [ ] c ^c', '- [ ] B ^b', ''];

        expect(await facts(lines, { note: typed('Plan') }, { 'Plan.md': ['x ^c', 'y ^z', ''] })).toMatchObject({ shared: ['c'] });
        expect(await facts(lines, { note: typed('note') }, {}, ['A', 'B'])).toMatchObject({ shared: [] });
    });

    it('how many lines of the note carry each ^id; none for a note to make', async () => {
        const found = await facts(['- [ ] A', ''], { note: typed('Plan') }, { 'Plan.md': ['- x ^c', '- [ ] y ^c', 'z ^d', ''] });
        expect(found.kind === 'existing' && [...found.anchors]).toEqual([['c', 2], ['d', 1]]);
        const made = await facts(['- [ ] A ^a', ''], { note: typed('X') });
        expect(made.kind === 'new' && made.anchors.size).toBe(0);
    });

    it('the commands of the rows and their descendants the note does not resolve, the heading it makes counted', async () => {
        const lines = ['- [ ] A', '    - [ ] c @2026-09-28 ==> move([[#Done]])', '    - [ ] d @2026-09-28 ==> move([[#Tasks]])', ''];
        const unresolved = (found: DestinationFacts) => found.kind === 'unnamed' || found.kind === 'ambiguous' ? null : found.unresolved.map(one => one.kind === 'heading' && [one.task.content, one.name, one.found]);

        expect(unresolved(await facts(lines, { note: typed('X') }))).toEqual([['c', 'Done', 'none']]);
        expect(unresolved(await facts(lines, { note: typed('Plan') }, { 'Plan.md': ['## Done', ''] }))).toEqual([]);
        expect(unresolved(await facts(lines, { note: typed('Plan'), heading: 'Done' }, { 'Plan.md': ['# p', ''] }))).toEqual([['d', 'Tasks', 'none']]);
    });

    it('the note\'s end: the commands read against the note as it is, no heading made', async () => {
        const lines = ['- [ ] A', '    - [ ] c @2026-09-28 ==> move([[#Done]])', '    - [ ] d @2026-09-28 ==> move([[#Tasks]])', ''];
        const unresolved = (found: DestinationFacts) => found.kind === 'unnamed' || found.kind === 'ambiguous' ? null : found.unresolved.map(one => one.kind === 'heading' && [one.task.content, one.name, one.found]);

        expect(unresolved(await facts(lines, { note: typed('Plan'), heading: '' }, { 'Plan.md': ['# p', ''] }))).toEqual([['c', 'Done', 'none'], ['d', 'Tasks', 'none']]);
        expect(unresolved(await facts(lines, { note: typed('X'), heading: '' }))).toEqual([['c', 'Done', 'none'], ['d', 'Tasks', 'none']]);
    });

    it('no heading typed: the note\'s end, under no heading; one typed, at the settings\' level and side', async () => {
        const note = await open(['- [ ] A', ''], { 'Plan.md': ['# p', '### Log', '- [ ] x', ''] });
        const settings = { ...DEFAULT_SETTINGS, taskHeading: 'Log', taskHeadingLevel: 3, sectionSide: 'end' as const };
        const getSettings = () => ({ ...settings });
        const ops = new NoteOps(note.session.app, note.session.ops, getSettings, {
            places: new NotePlaces(note.session.app, getSettings),
            getTask: (id) => note.session.index.getTask(id),
            timers: () => null,
        });
        const preview = (await ops.previewSend([note.idOf('A')]))!;

        const blank = await factsOf(ops, preview, { note: typed('Plan'), heading: '  ' });
        expect(blank).toMatchObject({ kind: 'existing', to: { note: { kind: 'existing', path: 'Plan.md' }, spot: 'end' }, heading: null });
        const opened = await factsOf(ops, preview, { note: typed('Plan'), heading: preview.defaults.section.heading });
        expect(opened).toMatchObject({ to: { spot: { heading: 'Log', level: 3, side: 'end' } }, heading: { kind: 'one' } });
        const named = await factsOf(ops, preview, { note: typed('Plan'), heading: 'Done' });
        expect(named).toMatchObject({ to: { spot: { heading: 'Done', level: 3, side: 'end' } }, heading: { kind: 'none' } });
    });
});

describe('send', () => {
    it('sends to a section of the rows\' own note', async () => {
        const note = await open(['- [ ] A', '    - [ ] a', '## Tasks', '']);
        const preview = (await note.ops.previewSend([note.idOf('A')]))!;
        const facts = await factsOf(note.ops, preview, { note: typed('note'), heading: 'Tasks' });
        if (facts.kind === 'unnamed' || facts.kind === 'ambiguous') throw new Error('one note');

        const sent = await note.ops.send({
            rows: preview.rows.map(({ task }) => ({ taskId: task.id, base: task.subtreeLines! })),
            to: facts.to,
            values: [],
        });

        expect(sent.kind === 'done' && sent.note.path).toBe(FILE);
        expect(note.lines()).toEqual(['## Tasks', '- [ ] A', '    - [ ] a', '']);
    });

    /** Send the row `content` with the heading field emptied, to the note `text` names. */
    const toEnd = async (note: Awaited<ReturnType<typeof open>>, content: string, text: string) => {
        const preview = (await note.ops.previewSend([note.idOf(content)]))!;
        const facts = await factsOf(note.ops, preview, { note: typed(text), heading: '' });
        if (facts.kind === 'unnamed' || facts.kind === 'ambiguous') throw new Error('one note');
        return note.ops.send({ rows: [note.row(content)], to: facts.to, values: [] });
    };

    it('the heading field emptied: to the end of another note, under no heading', async () => {
        const note = await open(['- [ ] A', ''], { 'Plan.md': ['## Tasks', '- [ ] x', '', 'text', ''] });

        expect((await toEnd(note, 'A', 'Plan')).kind).toBe('done');
        expect(note.contents.get('Plan.md')!.split('\n')).toEqual(['## Tasks', '- [ ] x', '', 'text', '- [ ] A', '']);
    });

    it('the heading field emptied: to the end of the rows\' own note; a row there already stays as it stands', async () => {
        const moved = await open(['- [ ] A', '    - [ ] a', '## Tasks', '- [ ] B', '']);
        expect((await toEnd(moved, 'A', 'note')).kind).toBe('done');
        expect(moved.lines()).toEqual(['## Tasks', '- [ ] B', '- [ ] A', '    - [ ] a', '']);

        const stays = await open(['## Tasks', '- [ ] B', '- [ ] A', '    - [ ] a', '']);
        expect((await toEnd(stays, 'A', 'note')).kind).toBe('done');
        expect(stays.lines()).toEqual(['## Tasks', '- [ ] B', '- [ ] A', '    - [ ] a', '']);
    });

    it('within the rows\' own note: not told', async () => {
        const note = await open(['- [ ] A', '## Tasks', '']);

        await note.ops.send({ rows: [note.row('A')], to: { note: { kind: 'existing', path: FILE }, spot: SECTION }, values: [] });

        expect(Notice.messages).toEqual([]);
    });

    it('to a new note: made, and told once, with the undo it cannot take back whole', async () => {
        const note = await open(['- [ ] A', '']);

        const sent = await note.ops.send({ rows: [note.row('A')], to: NEW('Projects/設計.md'), values: [
            { key: 'tv-color', to: 'frontmatter', lines: ['tv-color: red'] },
            { key: '時給', to: 'root', lines: ['- 時給:: 1450'] },
        ] });

        expect(sent.kind === 'done' && sent.note.path).toBe('Projects/設計.md');
        expect(note.contents.get('Projects/設計.md')).toBe('---\ntv-color: red\n---\n- 時給:: 1450\n\n## Tasks\n- [ ] A\n');
        expect(Notice.messages).toEqual([t('notice.sent', { subject: 'A', note: 'Projects/設計.md' })]);
    });

    it('to a note there is: none of the values given written, its own rows\' note too', async () => {
        const note = await open(['- [ ] A', '- [ ] B', ''], { 'Plan.md': ['## Tasks', ''] });
        const values = [
            { key: 'tv-color', to: 'frontmatter' as const, lines: ['tv-color: red'] },
            { key: '時給', to: 'root' as const, lines: ['- 時給:: 1450'] },
            { key: 'area', to: 'section' as const, lines: ['- area:: lab'] },
        ];

        expect((await note.ops.send({ rows: [note.row('A')], to: { note: { kind: 'existing', path: 'Plan.md' }, spot: SECTION }, values })).kind).toBe('done');
        expect(note.contents.get('Plan.md')).toBe('## Tasks\n- [ ] A\n');
        expect((await note.ops.send({ rows: [note.row('B')], to: { note: { kind: 'existing', path: FILE }, spot: SECTION }, values })).kind).toBe('done');
        expect(note.lines()).toEqual(['- [[Plan]]', '', '## Tasks', '- [ ] B', '']);
    });

    it('to a new note by the path a note has by then, in any case: not made, nothing written, and told once as a note changed since it was read', async () => {
        const note = await open(['- [ ] A', ''], { 'Projects/Plan.md': ['# p', ''] });

        for (const path of ['Projects/Plan.md', 'projects/plan.md']) {
            Notice.messages.length = 0;
            const sent = await note.ops.send({ rows: [note.row('A')], to: NEW(path), values: [
                { key: 'tv-color', to: 'frontmatter', lines: ['tv-color: red'] },
            ] });

            const why = refusalNotice({ file: 'Projects/Plan.md', reason: { kind: 'changed' }, subject: 'A' });
            expect(sent).toEqual({ kind: 'not-done', why });
            expect(Notice.messages).toEqual([why]);
            expect(note.contents.get('Projects/Plan.md')).toBe('# p\n');
            expect(note.lines()).toEqual(['- [ ] A', '']);
        }
    });

    it('of two rows: told once for both', async () => {
        const note = await open(['- [ ] A', '- [ ] B', '']);

        await note.ops.send({ rows: [note.row('A'), note.row('B')], to: NEW('X.md'), values: [] });

        expect(Notice.messages).toEqual([t('notice.sentRows', { count: 2, note: 'X.md' })]);
    });

    it('whose note refused: not made, the note taken away, and told once why', async () => {
        const note = await open(['- [ ] A', '']);
        refuseNext(note, FILE);

        const sent = await note.ops.send({ rows: [note.row('A')], to: NEW('X.md'), values: [] });

        const why = [
            t('notice.notSent'),
            t('notice.sendRefused', { note: FILE, reason: refusalClause({ kind: 'changed' }), subject: 'A' }),
        ].join(' ');
        expect(sent).toEqual({ kind: 'not-done', why });
        expect(note.contents.has('X.md')).toBe(false);
        expect(Notice.messages).toEqual([why]);
    });

    it('one of whose notes refused: made for the others, and told once which did not go and why', async () => {
        const note = await open(['- [ ] A', ''], { 'b.md': ['- [ ] B', ''] });
        refuseNext(note, 'b.md');

        const sent = await note.ops.send({ rows: [note.row('A'), note.row('B')], to: NEW('X.md'), values: [] });

        expect(sent.kind === 'partly' && [sent.note.path, sent.refused]).toEqual(['X.md', ['b.md']]);
        expect(Notice.messages).toEqual([[
            t('notice.sentPartly', { note: 'X.md' }),
            t('notice.sendRefused', { note: 'b.md', reason: refusalClause({ kind: 'changed' }), subject: 'B' }),
        ].join(' ')]);
    });

    it('whose note refused, the note written since: the rows are in both notes, and the notice says so', async () => {
        const note = await open(['- [ ] A', '']);
        refuseNext(note, FILE, () => note.contents.set('X.md', note.contents.get('X.md') + 'typed\n'));

        const sent = await note.ops.send({ rows: [note.row('A')], to: NEW('X.md'), values: [] });

        expect(sent.kind === 'partly' && sent.refused).toEqual([FILE]);
        expect(Notice.messages).toEqual([[
            t('notice.notSent'),
            t('notice.sendRefused', { note: FILE, reason: refusalClause({ kind: 'changed' }), subject: 'A' }),
            t('notice.sendStranded', { note: 'X.md' }),
        ].join(' ')]);
    });

    it('asked wrongly — a path no note can be made at, a key given twice in a layer (in any case), a section\'s value to the note\'s end — is not made', async () => {
        const note = await open(['- [ ] A', '']);
        const key = { key: 'k', to: 'root' as const, lines: ['- k:: 1'] };

        const wrongly = { kind: 'not-done', why: t('notice.notSent') };
        expect(await note.ops.send({ rows: [note.row('A')], to: NEW('a|b.md'), values: [] })).toEqual(wrongly);
        expect(await note.ops.send({ rows: [note.row('A')], to: NEW('X.md'), values: [key, key] })).toEqual(wrongly);
        expect(await note.ops.send({ rows: [note.row('A')], to: NEW('X.md'), values: [{ ...key, key: 'Area' }, { ...key, key: 'area' }] })).toEqual(wrongly);
        expect(await note.ops.send({ rows: [note.row('A')], to: { ...NEW('X.md'), spot: 'end' }, values: [{ ...key, to: 'section' }] })).toEqual(wrongly);
        expect([...note.contents.keys()]).toEqual([FILE]);
        expect(Notice.messages).toEqual([]);
    });
});

describe('send: a refusal the caller shows (tellRefusal: false)', () => {
    const quiet = { tellRefusal: false };

    it('the note sent to turned away: not told, and why answered', async () => {
        const note = await open(['- [ ] A', ''], { 'Plan.md': ['## Tasks', '### tasks', ''] });
        const to = { note: { kind: 'existing' as const, path: 'Plan.md' }, spot: SECTION };

        const sent = await note.ops.send({ rows: [note.row('A')], to, values: [] }, quiet);

        // Said of the row sent, though the note sent to holds none of the rows.
        expect(sent).toEqual({ kind: 'not-done', why: refusalNotice({ file: 'Plan.md', reason: { kind: 'headings', name: 'Tasks', count: 2 }, subject: 'A' }) });
        expect(Notice.messages).toEqual([]);
        // Told by default, in the same words.
        expect(await note.ops.send({ rows: [note.row('A')], to, values: [] })).toEqual(sent);
        expect(Notice.messages).toEqual([sent.kind === 'not-done' && sent.why]);
    });

    it('the note a row comes from turned its write away as it was tried: not told, nothing made', async () => {
        const note = await open(['- [ ] A', '    ```', '    x', '    ```', 'para', '']);
        const row = { ...note.row('A'), draft: { text: '- [ ] A', children: [{ text: '    ```', was: 1 }, { text: '    x', was: 2 }] } };

        const sent = await note.ops.send({ rows: [row], to: NEW('X.md'), values: [] }, quiet);

        expect(sent).toMatchObject({ kind: 'not-done', why: expect.stringContaining('A') });
        expect(note.contents.has('X.md')).toBe(false);
        expect(Notice.messages).toEqual([]);
    });

    it('a row the index read otherwise than the disk holds: not told, why answered, and the note read again', async () => {
        const note = await open(['- [ ] A', '']);
        const row = note.row('A');
        // Changed from outside, and the index never told.
        note.contents.set(FILE, '- [ ] A2\n');

        const sent = await note.ops.send({ rows: [row], to: NEW('X.md'), values: [] }, quiet);

        expect(sent).toEqual({ kind: 'not-done', why: t('notice.readAgain', { subject: 'A' }) });
        expect(Notice.messages).toEqual([]);
        await note.session.settle(FILE);
        expect(note.session.index.getTasks().map(one => one.content)).toEqual(['A2']);
    });

    it('every note the rows came from refused, and what went taken back: not told, why answered', async () => {
        const note = await open(['- [ ] A', '']);
        refuseNext(note, FILE);

        const sent = await note.ops.send({ rows: [note.row('A')], to: NEW('X.md'), values: [] }, quiet);

        expect(sent).toEqual({
            kind: 'not-done',
            why: [t('notice.notSent'), t('notice.sendRefused', { note: FILE, reason: refusalClause({ kind: 'changed' }), subject: 'A' })].join(' '),
        });
        expect(note.contents.has('X.md')).toBe(false);
        expect(Notice.messages).toEqual([]);
    });

    it('some rows sent: told all the same, the note written, and why answered too', async () => {
        const note = await open(['- [ ] A', ''], { 'b.md': ['- [ ] B', ''] });
        refuseNext(note, 'b.md');

        const sent = await note.ops.send({ rows: [note.row('A'), note.row('B')], to: NEW('X.md'), values: [] }, quiet);

        expect(sent.kind === 'partly' && sent.why).toBe(Notice.messages[0]);
        expect(Notice.messages).toHaveLength(1);
    });
});

const SECTION = { heading: 'Tasks', level: 2, side: 'head' as const };

function NEW(path: string): NoteDestination {
    return { note: { kind: 'new', path }, spot: SECTION };
}

/** A note field holding `text`, nothing picked. */
/** What a send of `preview` to where `ask` names meets there, read as its fields read it (`readDestination`), then worked out of the note read. */
async function factsOf(ops: NoteOps, preview: SendPreview, ask: DestinationAsk): Promise<DestinationFacts> {
    const read = await ops.readDestination(preview, ask);
    return read.kind === 'unnamed' || read.kind === 'ambiguous' ? read : ops.destinationFacts(preview, read);
}

function typed(text: string) {
    return { text, picked: null };
}

/** Before the next write to `path`, edit it from outside — and do `also` — so the write is refused as `changed`. */
function refuseNext(note: { contents: Map<string, string>; session: VaultSession }, path: string, also?: () => void): void {
    const vault = note.session.app.vault as unknown as { process: (file: { path: string }, fn: (data: string) => string) => Promise<string> };
    const process = vault.process.bind(vault);
    let armed = true;
    vault.process = async (file, fn) => {
        if (armed && file.path === path) {
            armed = false;
            note.contents.set(path, note.contents.get(path) + '- [ ] typed\n');
            also?.();
        }
        return process(file, fn);
    };
}

/** Make Obsidian's place for new notes, as the user's settings say it, the folder `path`. */
function newNotesIn(note: { session: VaultSession }, path: string): void {
    const fileManager = note.session.app.fileManager as unknown as { getNewFileParent: (source: string) => TFolder };
    fileManager.getNewFileParent = () => Object.assign(new TFolder(), { path });
}
