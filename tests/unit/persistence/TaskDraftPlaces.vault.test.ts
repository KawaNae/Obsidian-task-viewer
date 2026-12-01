import { describe, it, expect, vi, afterEach } from 'vitest';
import realMoment from 'moment';
import { openVault, type VaultSession } from '../helpers/vaultSession';
import { byKey, valuesOf } from '../helpers/properties';
import { CreatePlaces, type CreatePlace } from '../../../src/services/data/CreatePlaces';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import { readPlaceIn } from '../helpers/placeRead';
import type { DraftSeed } from '../../../src/services/data/TaskDraft';
import { DraftHost } from '../../../src/modals/hub/DraftHost';
import type { HubForm } from '../../../src/modals/hub/HubHost';
import type { NoteSpot } from '../../../src/services/persistence/Notes';
import { indentUnit } from '../../../src/utils/ObsidianConfig';
import { DEFAULT_SETTINGS, type PropertyScalar, type Task } from '../../../src/types';

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * A draft made at a place as the place answers (in a note as the hub reads
 * it, `readPlaceIn`; under a row, `CreatePlaces.facts`), its
 * lines put there by its host's create (`DraftHost`, `CreatePlaces.create`), and the task the index
 * reads back from the note: each value the draft shows is the one the row
 * reads as once written, its own and what it inherits and from where. In a
 * daily note under the settings' section, at the end of a note, in a note
 * made for it, and at the head of a row's children.
 */

const DAY = '2031-01-15';
const DAILY = `${DAY}.md`;
const FILE = 'note.md';

const text = (s: string): PropertyScalar => ({ type: 'text', text: s, spelling: s });

/** A daily note whose frontmatter and section give a line put there a start, a tag, a mask, a color and a property. */
const DAILY_NOTE = [
    '---', 'tags: [ft]', 'tv-start: "2031-01-15"', '---',
    '## Tasks', '- tv-mask:: ***', '- tv-color:: 00ff00', '- area:: lab', '- [ ] 既存', '',
].join('\n');
/** A row whose section gives its children a start, a line style and a property. */
const PARENT_NOTE = ['## Work', '- tv-start:: 2031-02-01', '- tv-linestyle:: dotted', '- area:: lab', '- [ ] 親', '    - [ ] 子', ''].join('\n');

const SEEDS: [string, DraftSeed][] = [
    ['nothing of its own', {}],
    ['every value of its own, one alike to what it inherits, and one hiding what it would', {
        statusChar: 'x',
        content: '会議 #work #仕事',
        startDate: '2031-01-16', startTime: '09:00', endTime: '10:30', due: '2031-01-20',
        tags: ['plan', 'work', '仕事'],
        color: 'ff0000', linestyle: 'dashed', mask: null,
        properties: byKey({
            area: text('lab'),
            owner: text('me'),
            count: { type: 'number', number: 3, spelling: '3' },
            done: { type: 'boolean', boolean: true, spelling: 'true' },
            items: { type: 'list', items: [text('x'), text('y')] },
            empty: { type: 'null', spelling: '' },
        }),
    }],
    ['a span over two days, a style it has none of, a custom property hidden', {
        statusChar: '/',
        content: '夜勤',
        startDate: '2031-01-16', startTime: '22:00', endDate: '2031-01-17', endTime: '06:00',
        color: null, linestyle: null,
        properties: byKey({ area: { type: 'null', spelling: '' } }),
    }],
    ['a time with no date, a tag declared with no name', {
        startTime: '08:00',
        tags: ['solo'],
    }],
];

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

async function open(files: Record<string, string>) {
    const opened = await openVault(files);
    live = opened.session;
    // The daily notes as the core plugin's options name them.
    (opened.session.app as unknown as { internalPlugins: unknown }).internalPlugins = {
        getPluginById: (id: string) => (id === 'daily-notes' ? { instance: { options: { format: 'YYYY-MM-DD', folder: '', template: '' } } } : null),
    };
    const places = new CreatePlaces(opened.session.app, opened.session.ops, () => DEFAULT_SETTINGS, (id) => opened.session.index.getTask(id));
    const notePlaces = new NotePlaces(opened.session.app, () => DEFAULT_SETTINGS);
    return { ...opened, places, notePlaces };
}

/**
 * What a draft and the row read back are compared by: every value the hub
 * shows of a task. A start date of none is spelt two ways, none and empty;
 * both say no date, as `statedDates` reads them.
 */
function shown(task: Task) {
    return {
        file: task.file,
        statusChar: task.statusChar,
        content: task.content,
        startDate: task.startDate || undefined,
        startTime: task.startTime,
        endDate: task.endDate,
        endTime: task.endTime,
        due: task.due,
        tags: task.tags,
        color: task.color,
        linestyle: task.linestyle,
        mask: task.mask,
        properties: valuesOf(task.properties),
        cascadeContext: task.cascadeContext && { ...task.cascadeContext, properties: valuesOf(task.cascadeContext.properties) },
        inheritedFrom: task.inheritedFrom,
    };
}

/** The place at `spot` in the note at `path`, made empty when it is not there. */
function atPath(path: string, spot: NoteSpot): CreatePlace {
    return { kind: 'note', note: { kind: 'path', path }, spot };
}

/** A form that takes what its host tells it and does nothing. */
const FORM: HubForm = {
    refresh: () => { }, showShut: () => { }, sayPut: () => { }, sayWrite: () => { }, sayPlace: () => { }, sayFilter: () => { }, meet: () => { }, showDraft: () => { },
    write: () => { }, putTyped: () => true, saveTyped: () => { }, notWritten: () => { }, edited: () => { }, focusPlace: () => { },
};

/**
 * The draft of `seed` at `place`, put there by the host of a hub on it
 * opened there, the place answered as the hub's fields read it; the draft
 * and the task the index reads of the row written.
 */
async function putDraft(s: Awaited<ReturnType<typeof open>>, place: CreatePlace, seed: DraftSeed, file: string) {
    const closed = vi.fn();
    const host = new DraftHost(place, seed, {
        places: s.places,
        readPlace: (at) => readPlaceIn(s.places, s.notePlaces, at),
        settings: () => DEFAULT_SETTINGS,
        indentUnit: () => indentUnit(s.session.app),
    });
    host.bind(FORM);
    if (place.kind === 'note') host.reading();
    host.attach({ redrawPreview: () => { }, close: closed });
    if (place.kind === 'note') host.answered({ kind: 'to', place: await readPlaceIn(s.places, s.notePlaces, place) });
    await vi.waitFor(() => expect(host.canCreate()).toBe(true));
    const draft = host.task();
    const before = new Set(s.session.index.getTasks().map(task => task.id));
    host.create();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    await s.session.settle(file);
    const made = s.session.index.getTasks().filter(task => task.file === file && !before.has(task.id) && task.content === draft.content);
    expect(made).toHaveLength(1);
    return { draft, read: made[0] };
}

describe('a draft put and read back', () => {
    for (const [name, seed] of SEEDS) {
        it(`in a daily note: ${name}`, async () => {
            const s = await open({ [DAILY]: DAILY_NOTE });
            const { draft, read } = await putDraft(s, s.places.dailyNote(DAY), seed, DAILY);
            expect(shown(read)).toEqual(shown(draft));
        });

        it(`at the end of a note: ${name}`, async () => {
            const s = await open({ [FILE]: DAILY_NOTE });
            const { draft, read } = await putDraft(s, atPath(FILE, 'end'), seed, FILE);
            expect(shown(read)).toEqual(shown(draft));
        });

        for (const [where, spot] of [['under a heading', { heading: 'Tasks', level: 2, side: 'head' }], ['at its end', 'end']] as [string, NoteSpot][]) {
            it(`in a note not there yet, ${where}: ${name}`, async () => {
                const s = await open({});
                const { draft, read } = await putDraft(s, atPath(FILE, spot), seed, FILE);
                expect(shown(read)).toEqual(shown(draft));
            });
        }

        it(`under a row: ${name}`, async () => {
            const s = await open({ [FILE]: PARENT_NOTE });
            const parent = s.session.index.getTasks().find(task => task.content === '親')!;
            const { draft, read } = await putDraft(s, { kind: 'childOf', taskId: parent.id }, seed, FILE);
            expect(shown(read)).toEqual(shown(draft));
            expect(read.parentId).toBe(s.session.index.getTasks().find(task => task.content === '親')!.id);
        });
    }

    it('with no date: the draft reads no start date, as the row reads back', async () => {
        const s = await open({ [DAILY]: DAILY_NOTE });
        const { draft, read } = await putDraft(s, s.places.dailyNote(DAY), { content: '日付なし' }, DAILY);
        expect(draft.startDate).toBeUndefined();
        expect(read.startDate).toBeUndefined();
    });

    it('in a daily note not there yet', async () => {
        const s = await open({});
        const { draft, read } = await putDraft(s, s.places.dailyNote(DAY), SEEDS[1][1], DAILY);
        expect(shown(read)).toEqual(shown(draft));
    });
});

describe('the lines a draft is written as', () => {
    /** The lines of `file` from the row worded `content` to the end of its subtree. */
    function rowLines(s: Awaited<ReturnType<typeof open>>, file: string, content: string): string[] {
        const row = s.session.index.getTasks().find(task => task.file === file && task.content === content)!;
        const lines = s.contents.get(file)!.split('\n');
        let end = row.line + 1;
        while (end < lines.length && lines[end].startsWith(lines[row.line].match(/^\s*/)![0] + '\t')) end++;
        return lines.slice(row.line, end);
    }

    it('has no line of a style it inherits and gives nothing of', async () => {
        const s = await open({ [DAILY]: DAILY_NOTE });
        const { read } = await putDraft(s, s.places.dailyNote(DAY), { content: '受け継ぐ' }, DAILY);
        expect(rowLines(s, DAILY, '受け継ぐ')).toEqual(['- [ ] 受け継ぐ']);
        expect(read.color).toBeUndefined();
        expect(read.cascadeContext).toMatchObject({ color: '00ff00', mask: '***' });
    });

    it('writes a value given alike to what it inherits as its own line', async () => {
        const s = await open({ [DAILY]: DAILY_NOTE });
        const { read } = await putDraft(s, s.places.dailyNote(DAY), { content: '同じ', color: '00ff00', properties: byKey({ area: text('lab') }) }, DAILY);
        expect(rowLines(s, DAILY, '同じ')).toEqual(['- [ ] 同じ', '\t- tv-color:: 00ff00', '\t- area:: lab']);
        expect(read.color).toBe('00ff00');
        expect(valuesOf(read.properties)).toMatchObject({ area: { type: 'text', spelling: 'lab' } });
    });

    it('writes a style said to be none as its key alone, which hides what it would inherit', async () => {
        const s = await open({ [DAILY]: DAILY_NOTE });
        const { read } = await putDraft(s, s.places.dailyNote(DAY), { content: '隠す', mask: null }, DAILY);
        expect(rowLines(s, DAILY, '隠す')).toEqual(['- [ ] 隠す', '\t- tv-mask::']);
        expect(read.mask).toBeNull();
        expect(read.cascadeContext).toMatchObject({ mask: '***' });
    });

    it('with no name is the checkbox alone, read back as a task', async () => {
        const s = await open({ [FILE]: '# n\n' });
        const { read } = await putDraft(s, atPath(FILE, 'end'), {}, FILE);
        expect(s.contents.get(FILE)!.split('\n')).toEqual(['# n', '- [ ] ', '']);
        expect(read.content).toBe('');
        expect(read.line).toBe(1);
    });

    it('under a row, writes its property lines a level under the row, at the row\'s children\'s indentation', async () => {
        const s = await open({ [FILE]: PARENT_NOTE });
        const parent = s.session.index.getTasks().find(task => task.content === '親')!;
        await putDraft(s, { kind: 'childOf', taskId: parent.id }, { content: '新', color: 'ff0000', properties: byKey({ owner: text('me') }) }, FILE);
        expect(s.contents.get(FILE)!.split('\n')).toEqual([
            '## Work', '- tv-start:: 2031-02-01', '- tv-linestyle:: dotted', '- area:: lab', '- [ ] 親',
            '    - [ ] 新', '    \t- tv-color:: ff0000', '    \t- owner:: me',
            '    - [ ] 子', '',
        ]);
    });
});
