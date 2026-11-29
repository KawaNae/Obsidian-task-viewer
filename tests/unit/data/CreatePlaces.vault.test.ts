import { describe, it, expect, vi, afterEach } from 'vitest';
import realMoment from 'moment';
import { Notice } from '../mocks/obsidian';
import { CreatePlaces, samePlace, type CreatePlace, type PlaceInNote } from '../../../src/services/data/CreatePlaces';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import { readPlaceIn } from '../helpers/placeRead';
import type { NoteSpot } from '../../../src/services/persistence/Notes';
import { DEFAULT_SETTINGS, type TaskViewerSettings } from '../../../src/types';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * What the hub on a task not written yet is told of a place before the line
 * is written, read as it reads a place in a note (`NotePlaces.readPlaceAt`
 * as the place fields name it, `readPlaceIn`) and the head of a row's
 * children (`CreatePlaces.facts`): where the line goes, and what it inherits there —
 * what the reading gives the line once it is written, and nothing else (a
 * daily note's day is not given) — with where each value comes from, as the
 * reading says it of the line once it is written (`inheritedFrom`).
 */

const DAY = '2031-01-15';
const NOTE = `${DAY}.md`;
const TEMPLATE = 'Templates/Daily.md';

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

async function places(files: Record<string, string>, template = '', settings: Partial<TaskViewerSettings> = {}, folder = '', format = 'YYYY-MM-DD') {
    const { contents, session } = await openLiveVault(files, (s) => { live = s; });
    // The daily notes as the core plugin's options name them.
    (session.app as unknown as { internalPlugins: unknown }).internalPlugins = {
        getPluginById: (id: string) => (id === 'daily-notes' ? { instance: { options: { format, folder, template } } } : null),
    };
    const full = { ...DEFAULT_SETTINGS, ...settings };
    const createPlaces = new CreatePlaces(session.app, session.ops, () => full, (id) => session.index.getTask(id));
    const notePlaces = new NotePlaces(session.app, () => full);
    return {
        contents,
        session,
        places: createPlaces,
        notePlaces,
        /** What a place in a note is, as the hub opened on it reads it. */
        read: (place: PlaceInNote) => readPlaceIn(createPlaces, notePlaces, place),
    };
}

describe('a daily note as a place', () => {
    it('there, with its heading: the line goes under it, and inherits nothing of the note\'s name', async () => {
        const { places: p, read } = await places({ [NOTE]: '# day\n## Tasks\n- [ ] 既存\n' });
        const found = await read(p.dailyNote(DAY));
        expect(found).toMatchObject({ kind: 'existing', path: NOTE, heading: { kind: 'one' }, ignored: false });
        expect(found.inherits).toEqual({});
    });

    it('inherits what the frontmatter and the section give a line put there', async () => {
        const { places: p, read } = await places({
            [NOTE]: ['---', 'tv-start: "2031-01-15"', '---', '## Tasks', '- tv-start:: 10:00', '- tv-color:: ff0000', '- [ ] 既存', ''].join('\n'),
        });
        const found = await read(p.dailyNote(DAY));
        expect(found.inherits).toMatchObject({ startDate: '2031-01-15', startTime: '10:00', color: 'ff0000' });
    });

    it('says where each inherited value comes from, as the reading says it of the line once it is written', async () => {
        const { session, places: p, read } = await places({
            [NOTE]: ['---', 'tags: [ft]', 'tv-start: "2031-01-15"', '---', '## Tasks', '- tv-color:: ff0000', '- area:: lab', '- [ ] 既存', ''].join('\n'),
        });
        const found = await read(p.dailyNote(DAY));
        expect(found.inheritedFrom?.fields.startDate).toMatchObject({ kind: 'frontmatter' });
        expect(found.inheritedFrom?.fields.color).toMatchObject({ kind: 'section' });
        expect(Object.keys(found.inheritedFrom?.properties ?? {})).toEqual(['area']);

        await p.create(p.dailyNote(DAY), { line: '- [ ] 新しい' }, { tellRefusal: false });
        const written = session.index.getTasks().find(task => task.content === '新しい')!;
        expect(found.inheritedFrom).toEqual(written.inheritedFrom);
        expect(found.inherits).toEqual(written.cascadeContext);
    });

    it('there without the heading: the write makes it at the end, where the line inherits the frontmatter', async () => {
        const { places: p, read } = await places({ [NOTE]: ['---', 'tv-due: "2031-01-20"', '---', '# day', ''].join('\n') });
        const found = await read(p.dailyNote(DAY));
        expect(found).toMatchObject({ kind: 'existing', heading: { kind: 'none' }, inherits: { due: '2031-01-20' } });
    });

    it('inherits a value written above the first heading, and none of the frontmatter\'s custom keys', async () => {
        const { places: p, read } = await places({
            [NOTE]: ['---', 'tv-color: ff0000', '体重[kg]:', 'owner: me', '---', 'Inherit properties:', '- 時給:: 1450', '- tv-color:: 00ff00', '', '## Tasks', '- [ ] 既存', ''].join('\n'),
        });
        const found = await read(p.dailyNote(DAY));
        expect(found.inherits.color).toBe('00ff00');
        expect(Object.keys(found.inherits.properties ?? {})).toEqual(['時給']);
        expect(found.inherits.properties?.['時給']?.value).toMatchObject({ type: 'number', number: 1450 });
    });

    it('with the heading twice: no one place, and nothing inherited', async () => {
        const { places: p, read } = await places({ [NOTE]: '## Tasks\n## Tasks\n' });
        const found = await read(p.dailyNote(DAY));
        expect(found).toMatchObject({ heading: { kind: 'many', count: 2 } });
        expect(found.inherits).toEqual({});
        expect(found.inheritedFrom).toBeUndefined();
    });

    it('not there: read as its template makes it for the day', async () => {
        const { places: p, read } = await places({
            [TEMPLATE]: ['# {{title}}', '## Tasks', '- tv-start:: 09:00', ''].join('\n'),
        }, 'Templates/Daily');
        const found = await read(p.dailyNote(DAY));
        expect(found).toMatchObject({ kind: 'new', path: NOTE, seed: 'daily', heading: { kind: 'one' }, inherits: { startTime: '09:00' } });
    });

    it('a note the views do not read (tv-ignore): said as such', async () => {
        const { places: p, read } = await places({ [NOTE]: ['---', 'tv-ignore: true', '---', '## Tasks', ''].join('\n') });
        const found = await read(p.dailyNote(DAY));
        expect(found).toMatchObject({ ignored: true });
        expect(found.inherits).toEqual({});
    });

    it('the write puts the line under the heading, the note made when it is not there', async () => {
        const { contents, places: p } = await places({});
        const answer = await p.create(p.dailyNote(DAY), { line: '- [ ] 新しい @10:00' }, { tellRefusal: false });
        expect(answer.written).toBe(true);
        expect(contents.get(NOTE)).toBe('## Tasks\n- [ ] 新しい @10:00\n');
    });

    it('not there, at its end: made of its template for the day, the line put after it', async () => {
        const { contents, places: p, read } = await places({
            [TEMPLATE]: ['# {{title}}', '## Log', '- tv-color:: ff0000', ''].join('\n'),
        }, 'Templates/Daily');
        const place = { ...p.dailyNote(DAY), spot: 'end' as const };
        const found = await read(place);
        expect(found).toMatchObject({ kind: 'new', path: NOTE, to: { spot: 'end' }, seed: 'daily', heading: null, inherits: { color: 'ff0000' } });
        expect((await p.create(place, { line: '- [ ] 末尾' }, { tellRefusal: false })).written).toBe(true);
        expect(contents.get(NOTE)).toBe(['# 2031-01-15', '## Log', '- tv-color:: ff0000', '- [ ] 末尾', ''].join('\n'));
    });

    it('at the end of its section when the settings say so: the line put after the section\'s last', async () => {
        const { contents, places: p } = await places({ [NOTE]: '## Tasks\n- [ ] 既存\n## Log\n' }, '', { sectionSide: 'end' });
        expect(p.dailyNote(DAY)).toEqual({ kind: 'note', note: { kind: 'daily', date: DAY }, spot: { heading: 'Tasks', level: 2, side: 'end' } });
        await p.create(p.dailyNote(DAY), { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get(NOTE)).toBe('## Tasks\n- [ ] 既存\n- [ ] 新しい\n## Log\n');
    });

    it('a write refused is told as the caller asks: by a notice, or to the caller alone', async () => {
        const { places: p } = await places({ [NOTE]: '## Tasks\n## Tasks\n' });
        expect((await p.create(p.dailyNote(DAY), { line: '- [ ] 新しい' }, { tellRefusal: false })).written).toBe(false);
        expect(Notice.messages).toEqual([]);

        expect((await p.create(p.dailyNote(DAY), { line: '- [ ] 新しい' })).written).toBe(false);
        expect(Notice.messages).toHaveLength(1);
    });

    it('is the day\'s note by the daily notes\' settings, its path and its template read off the one day', async () => {
        const { places: p, read } = await places({});
        expect(p.dailyNote(DAY)).toEqual({ kind: 'note', note: { kind: 'daily', date: DAY }, spot: { heading: 'Tasks', level: 2, side: 'head' } });
        expect(p.noteOf(p.dailyNote(DAY))).toBe(NOTE);
    });
});

describe('a note at a path as a place', () => {
    const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;
    const at = (path: string, spot: NoteSpot): PlaceInNote => ({ kind: 'note', note: { kind: 'path', path }, spot });

    /** The found of `place`, and what the index reads of the line once the write puts it there. */
    async function foundAndWritten(files: Record<string, string>, place: PlaceInNote) {
        const { contents, session, places: p, read } = await places(files);
        const found = await read(place);
        expect((await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false })).written).toBe(true);
        const written = session.index.getTasks().find(task => task.content === '新しい')!;
        return { contents, found, written };
    }

    it('there, with the heading: the line goes at its head, or its end as the section says', async () => {
        const { read } = await places({ 'n.md': '# n\n## Tasks\n- [ ] 既存\n' });
        expect(await read(at('n.md', TASKS))).toMatchObject({ kind: 'existing', path: 'n.md', to: { spot: TASKS }, heading: { kind: 'one' }, ignored: false });
        expect(await read(at('n.md', { ...TASKS, side: 'end' }))).toMatchObject({ to: { spot: { side: 'end' } }, heading: { kind: 'one' } });
    });

    it('there without the heading, or with it twice: made by the write, or no one place', async () => {
        const { read } = await places({ 'n.md': '# n\n', 'twice.md': '## Tasks\n## Tasks\n' });
        expect(await read(at('n.md', TASKS))).toMatchObject({ kind: 'existing', heading: { kind: 'none' } });
        const twice = await read(at('twice.md', TASKS));
        expect(twice).toMatchObject({ heading: { kind: 'many', count: 2 } });
        expect(twice.inherits).toEqual({});
    });

    it('there, at its end: inherits what the last section gives, as the index reads the line once written', async () => {
        const { contents, found, written } = await foundAndWritten(
            { 'n.md': ['---', 'tv-due: "2031-01-20"', '---', '## Work', '- tv-color:: ff0000', '- [ ] 既存', ''].join('\n') },
            at('n.md', 'end'),
        );
        expect(found).toMatchObject({ kind: 'existing', to: { spot: 'end' }, heading: null, inherits: { due: '2031-01-20', color: 'ff0000' } });
        expect(found.inherits).toEqual(written.cascadeContext);
        expect(found.inheritedFrom).toEqual(written.inheritedFrom);
        expect(contents.get('n.md')).toMatch(/- \[ \] 既存\n- \[ \] 新しい\n$/);
    });

    it('there, under a heading among sections that give a line different values: what that section gives, as the index reads the line once written', async () => {
        const { found, written } = await foundAndWritten(
            { 'n.md': ['## Work', '- tv-color:: ff0000', '- [ ] 既存', '## Tasks', '- tv-color:: 00ff00', '- [ ] 既存', '## Log', '- tv-color:: 0000ff', ''].join('\n') },
            at('n.md', TASKS),
        );
        expect(found.inherits.color).toBe('00ff00');
        expect(found.inherits).toEqual(written.cascadeContext);
        expect(found.inheritedFrom).toEqual(written.inheritedFrom);
    });

    it('not there, under a heading: an empty note made with the heading, as the index reads the line once written', async () => {
        const { contents, found, written } = await foundAndWritten({}, at('new.md', TASKS));
        expect(found).toMatchObject({ kind: 'new', path: 'new.md', seed: 'empty', heading: { kind: 'none' }, ignored: false });
        expect(found.inherits).toEqual(written.cascadeContext ?? {});
        expect(contents.get('new.md')).toBe('## Tasks\n- [ ] 新しい\n');
    });

    it('not there, at its end: an empty note made with the line alone', async () => {
        const { contents, found, written } = await foundAndWritten({}, at('new.md', 'end'));
        expect(found).toMatchObject({ kind: 'new', seed: 'empty', heading: null });
        expect(found.inherits).toEqual(written.cascadeContext ?? {});
        expect(contents.get('new.md')).toBe('- [ ] 新しい\n');
    });

    it('not there, in folders not there: the note made at its path, the folders with it', async () => {
        const { contents } = await foundAndWritten({}, at('a/b/new.md', 'end'));
        expect(contents.get('a/b/new.md')).toBe('- [ ] 新しい\n');
    });

    it('a note the views do not read (tv-ignore): said as such', async () => {
        const { read } = await places({ 'n.md': ['---', 'tv-ignore: true', '---', '## Tasks', ''].join('\n') });
        const ignored = await read(at('n.md', 'end'));
        expect(ignored).toMatchObject({ ignored: true });
        expect(ignored.inherits).toEqual({});
    });

    it('a path that is the day\'s note: read and made of the day\'s template, as the daily note\'s place is', async () => {
        const { contents, places: p, read } = await places({
            [TEMPLATE]: ['# {{title}}', ''].join('\n'),
        }, 'Templates/Daily');
        expect(await read(at(NOTE, 'end'))).toMatchObject({ kind: 'new', seed: 'daily' });
        await p.create(at(NOTE, 'end'), { line: '- [ ] 日' }, { tellRefusal: false });
        expect(contents.get(NOTE)).toBe('# 2031-01-15\n- [ ] 日\n');
    });
});

describe('the place a note and a spot chosen name', () => {
    const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;

    it('a note there, under its heading: the line written there', async () => {
        const { contents, places: p } = await places({ 'n.md': '# n\n## Tasks\n- [ ] 既存\n' });
        const place = p.fromDestination({ note: { kind: 'existing', path: 'n.md' }, spot: TASKS });
        expect(place).toEqual({ kind: 'note', note: { kind: 'path', path: 'n.md' }, spot: TASKS });
        await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get('n.md')).toBe('# n\n## Tasks\n- [ ] 新しい\n- [ ] 既存\n');
    });

    it('a note there, at its end: the line written after its last', async () => {
        const { contents, places: p } = await places({ 'n.md': '## Tasks\n- [ ] 既存\n## Other\n' });
        const place = p.fromDestination({ note: { kind: 'existing', path: 'n.md' }, spot: 'end' });
        await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get('n.md')).toBe('## Tasks\n- [ ] 既存\n## Other\n- [ ] 新しい\n');
    });

    it('a note not there: made empty with the heading', async () => {
        const { contents, places: p, read } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const place = p.fromDestination({ note: { kind: 'new', path: 'other.md' }, spot: TASKS });
        expect(await read(place)).toMatchObject({ kind: 'new', seed: 'empty', heading: { kind: 'none' } });
        await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get('other.md')).toBe('## Tasks\n- [ ] 新しい\n');
    });

    it('a note not there at the path of a day\'s daily note, the hub opened on none: read and made of the day\'s template', async () => {
        const { contents, places: p, read } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const place = p.fromDestination({ note: { kind: 'new', path: NOTE }, spot: TASKS });
        expect(place).toEqual({ kind: 'note', note: { kind: 'path', path: NOTE }, spot: TASKS });
        expect(await read(place)).toMatchObject({ kind: 'new', seed: 'daily', heading: { kind: 'none' } });
        await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get(NOTE)).toBe('# 2031-01-15\n\n## Tasks\n- [ ] 新しい\n');
    });

    it('in the note of the place the hub opened on: that place, its spot alone the answer\'s, a daily note still made of its template', async () => {
        const { contents, places: p } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const daily = p.dailyNote(DAY);
        const place = p.fromDestination({ note: { kind: 'new', path: NOTE }, spot: 'end' }, daily);
        expect(place).toEqual({ kind: 'note', note: { kind: 'daily', date: DAY }, spot: 'end' });
        await p.create(place, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get(NOTE)).toBe('# 2031-01-15\n- [ ] 新しい\n');
    });

    it('in another note than the place the hub opened on: the note chosen, by its path', async () => {
        const { places: p } = await places({});
        expect(p.fromDestination({ note: { kind: 'new', path: 'other.md' }, spot: 'end' }, p.dailyNote(DAY)))
            .toEqual({ kind: 'note', note: { kind: 'path', path: 'other.md' }, spot: 'end' });
    });

    it('moved off a daily note not there and back to its name: the daily note again, made of its template', async () => {
        const { contents, places: p, notePlaces } = await places({ 'other.md': '## Tasks\n', [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const opened = p.dailyNote(DAY);
        const moved = p.fromDestination({ note: { kind: 'existing', path: 'other.md' }, spot: TASKS }, opened);
        expect(moved).toEqual({ kind: 'note', note: { kind: 'path', path: 'other.md' }, spot: TASKS });

        const read = await notePlaces.readPlace({ ...p.askOf(moved), note: { text: DAY, picked: null } }, '', path => p.seedAt(path, opened));
        if (read.kind !== 'new') throw new Error(read.kind);
        const back = p.fromDestination(read.to, opened);
        expect(back).toEqual({ kind: 'note', note: { kind: 'daily', date: DAY }, spot: TASKS });
        await p.create(back, { line: '- [ ] 新しい' }, { tellRefusal: false });
        expect(contents.get(NOTE)).toBe('# 2031-01-15\n\n## Tasks\n- [ ] 新しい\n');
    });
});

describe('what a note the place fields name is made of when it is not there', () => {
    it('the day\'s template in the note of the daily note the hub opened on; at another path, as the path says', async () => {
        const { places: p } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const daily = p.dailyNote(DAY);
        expect(p.seedAt(NOTE, daily)).toEqual({ kind: 'daily', date: DAY });
        expect(p.seedAt('other.md', daily)).toEqual({ kind: 'empty' });
        expect(p.seedAt('2031-12-31.md', daily)).toEqual({ kind: 'daily', date: '2031-12-31' });
        expect(p.seedAt(NOTE, { kind: 'note', note: { kind: 'path', path: NOTE }, spot: 'end' })).toEqual({ kind: 'daily', date: DAY });
        expect(p.seedAt(NOTE, { kind: 'childOf', taskId: 'x' })).toEqual({ kind: 'daily', date: DAY });
        expect(p.seedAt(NOTE)).toEqual({ kind: 'daily', date: DAY });
    });

    it('at a path: the day\'s template only for the path of a day\'s daily note, in the daily notes\' folder and format', async () => {
        const { places: p } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        expect(p.seedAt('other.md')).toEqual({ kind: 'empty' });
        expect(p.seedAt(`Daily/${NOTE}`)).toEqual({ kind: 'empty' });
        expect(p.seedAt('2031-1-15.md')).toEqual({ kind: 'empty' });
        expect(p.seedAt('2031-02-30.md')).toEqual({ kind: 'empty' });
        expect(p.seedAt('2031-W03.md')).toEqual({ kind: 'empty' });
        expect(p.seedAt('2031-01.md')).toEqual({ kind: 'empty' });

        const { places: inFolder } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily', {}, 'Daily');
        expect(inFolder.seedAt(`Daily/${NOTE}`)).toEqual({ kind: 'daily', date: DAY });
        expect(inFolder.seedAt(NOTE)).toEqual({ kind: 'empty' });
    });

    it('at a path, with no template set or none there: nothing, a daily note\'s place still made of its day', async () => {
        for (const template of ['', 'Templates/None']) {
            const { places: p } = await places({}, template);
            expect(p.seedAt(NOTE)).toEqual({ kind: 'empty' });
            expect(p.seedAt(NOTE, p.dailyNote(DAY))).toEqual({ kind: 'daily', date: DAY });
        }
    });

    it('the daily note the hub opened on, in a format its path does not give the day back by: still its day', async () => {
        const { places: noYear } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily', {}, '', 'MM-DD');
        expect(noYear.seedAt('01-15.md', noYear.dailyNote(DAY))).toEqual({ kind: 'daily', date: DAY });
        const { places: weekly } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily', {}, '', 'YYYY-[W]ww-E');
        const opened = weekly.dailyNote('2026-11-30');
        const path = weekly.noteOf(opened)!;
        expect(weekly.seedAt(path, opened)).toEqual({ kind: 'daily', date: '2026-11-30' });
    });
});

/**
 * What a create makes a note not there of, and what the fields read it as
 * (`seed`: `daily` is said as the daily note made, `empty` as a new note,
 * a warning), by how the hub opened, what the note field holds and the
 * daily notes' template: `before` as a create made it before a path was
 * read as a daily note's, `after` as it makes it now. Only a hub opened on
 * none, a day's daily note's name typed, with the template there, makes
 * another note than before.
 */
describe('what a create makes a note not there of, by how the hub opened, what is typed and the template', () => {
    type Made = { seed: 'daily' | 'empty'; note: string };
    interface Row {
        name: string;
        opened: 'daily' | 'none';
        /** What is typed in the note field; null, the fields as they open. */
        typed: string | null;
        template: 'there' | 'unset' | 'missing';
        format?: string;
        day?: string;
        before: Made;
        after: Made;
    }
    const ROW = '- [ ] 新\n';
    const ROWS: Row[] = [
        { name: 'opened on a daily note, the template there', opened: 'daily', typed: null, template: 'there', before: { seed: 'daily', note: `day ${DAY}\n${ROW}` }, after: { seed: 'daily', note: `day ${DAY}\n${ROW}` } },
        { name: 'opened on a daily note, no template set', opened: 'daily', typed: null, template: 'unset', before: { seed: 'daily', note: ROW }, after: { seed: 'daily', note: ROW } },
        { name: 'opened on a daily note, the template not there', opened: 'daily', typed: null, template: 'missing', before: { seed: 'daily', note: ROW }, after: { seed: 'daily', note: ROW } },
        { name: 'opened on a daily note in a format with no year, of another year', opened: 'daily', typed: null, template: 'there', format: 'MM-DD', before: { seed: 'daily', note: `day ${DAY}\n${ROW}` }, after: { seed: 'daily', note: `day ${DAY}\n${ROW}` } },
        { name: 'opened on a daily note in a format of weeks', opened: 'daily', typed: null, template: 'there', format: 'YYYY-[W]ww-E', day: '2026-11-30', before: { seed: 'daily', note: `day 2026-11-30\n${ROW}` }, after: { seed: 'daily', note: `day 2026-11-30\n${ROW}` } },
        { name: 'opened on a daily note, another note typed', opened: 'daily', typed: 'other', template: 'there', before: { seed: 'empty', note: ROW }, after: { seed: 'empty', note: ROW } },
        { name: 'opened on none, a day\'s name typed, the template there', opened: 'none', typed: DAY, template: 'there', before: { seed: 'empty', note: ROW }, after: { seed: 'daily', note: `day ${DAY}\n${ROW}` } },
        { name: 'opened on none, a day\'s name typed, no template set', opened: 'none', typed: DAY, template: 'unset', before: { seed: 'empty', note: ROW }, after: { seed: 'empty', note: ROW } },
        { name: 'opened on none, a day\'s name typed, the template not there', opened: 'none', typed: DAY, template: 'missing', before: { seed: 'empty', note: ROW }, after: { seed: 'empty', note: ROW } },
        { name: 'opened on none, another note typed', opened: 'none', typed: 'other', template: 'there', before: { seed: 'empty', note: ROW }, after: { seed: 'empty', note: ROW } },
    ];

    it.each(ROWS.map(row => [row.name, row] as const))('%s', async (_, row) => {
        const files: Record<string, string> = row.template === 'there' ? { [TEMPLATE]: 'day {{date}}\n' } : {};
        const { contents, places: p, notePlaces } = await places(files, row.template === 'unset' ? '' : 'Templates/Daily', {}, '', row.format);
        const opened = row.opened === 'daily' ? p.dailyNote(row.day ?? DAY) : undefined;
        const ask = opened ? p.askOf(opened) : { note: { text: '', picked: null }, heading: '' };
        const read = await notePlaces.readPlace({ note: row.typed === null ? ask.note : { text: row.typed, picked: null }, heading: '' }, '', path => p.seedAt(path, opened));
        if (read.kind !== 'new') throw new Error(read.kind);
        const place = p.fromDestination(read.to, opened);
        await p.create(place, { line: '- [ ] 新' }, { tellRefusal: false });
        expect({ seed: read.seed, note: contents.get(read.path) }).toEqual(row.after);
    });

    it('makes another note than before in one of them alone', () => {
        expect(ROWS.filter(row => JSON.stringify(row.before) !== JSON.stringify(row.after)).map(row => row.name))
            .toEqual(['opened on none, a day\'s name typed, the template there']);
    });
});

describe('a note the place fields name made before the task', () => {
    it('made of what its path says, nothing put in it: the day\'s template at a day\'s daily note\'s path, empty elsewhere', async () => {
        const { contents, places: p } = await places({ [TEMPLATE]: '# {{title}}\n## Tasks\n' }, 'Templates/Daily');
        expect(await p.openNote(NOTE)).toEqual({ written: true });
        expect(contents.get(NOTE)).toBe('# 2031-01-15\n## Tasks\n');
        expect(await p.openNote('Inbox/idea.md')).toEqual({ written: true });
        expect(contents.get('Inbox/idea.md')).toBe('');
    });

    it('on the hub opened on a daily note, at its path: made of its day, in a format its path does not give the day back by', async () => {
        const { contents, places: p } = await places({ [TEMPLATE]: 'day {{date}}\n' }, 'Templates/Daily', {}, '', 'MM-DD');
        expect(await p.openNote('01-15.md', p.dailyNote(DAY))).toEqual({ written: true });
        expect(contents.get('01-15.md')).toBe(`day ${DAY}\n`);
    });

    it('not made: why answered to the caller alone, with no notice', async () => {
        const { contents, session, places: p } = await places({ [TEMPLATE]: '# {{title}}\n' }, 'Templates/Daily');
        const vault = session.app.vault as unknown as { read: (file: { path: string }) => Promise<string> };
        const read = vault.read.bind(vault);
        vault.read = (file) => (file.path === TEMPLATE ? Promise.reject(new Error('unreadable')) : read(file));
        const answer = await p.openNote(NOTE);
        expect(answer).toMatchObject({ written: false, refused: { reason: { kind: 'failed' } } });
        expect(Notice.messages).toEqual([]);
        expect(contents.has(NOTE)).toBe(false);
    });

    it('a note there already: answered as made, left as it is', async () => {
        const { contents, places: p } = await places({ 'n.md': '# n\n' });
        expect(await p.openNote('n.md')).toEqual({ written: true });
        expect(contents.get('n.md')).toBe('# n\n');
    });
});

describe('the place dialog\'s fields as they name a place', () => {
    const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;

    it('a note there, under a heading: its name, its path as picked, and the heading', async () => {
        const { places: p } = await places({ 'Notes/n.md': '## Log\n' });
        const place = p.fromDestination({ note: { kind: 'existing', path: 'Notes/n.md' }, spot: { ...TASKS, heading: 'Log' } });
        expect(p.askOf(place)).toEqual({ note: { text: 'n', picked: 'Notes/n.md' }, heading: 'Log' });
    });

    it('a daily note not there: the day\'s name, its path as picked, and the settings\' heading', async () => {
        const { places: p } = await places({}, '', {}, 'Daily');
        expect(p.askOf(p.dailyNote(DAY))).toEqual({ note: { text: DAY, picked: `Daily/${NOTE}` }, heading: 'Tasks' });
    });

    it('the end of a note: no heading', async () => {
        const { places: p } = await places({});
        expect(p.askOf(p.fromDestination({ note: { kind: 'new', path: 'n.md' }, spot: 'end' })))
            .toEqual({ note: { text: 'n', picked: 'n.md' }, heading: '' });
    });

    it.each([
        ['at the root', ''],
        ['in a folder the vault does not have, new notes going elsewhere', 'Daily'],
        ['in a folder the vault spells otherwise', 'daily'],
    ])('read back and answered as they are, name a daily note not there %s as the place it was', async (_, folder) => {
        const { places: p, notePlaces } = await places({ 'Daily/old.md': '', 'Inbox/x.md': '' }, '', {}, folder);
        const opened = p.dailyNote(DAY);
        const read = await notePlaces.readPlace(p.askOf(opened), 'Inbox', path => p.seedAt(path, opened));
        if (read.kind !== 'new') throw new Error(read.kind);
        expect(p.fromDestination(read.to, opened)).toEqual(opened);
    });

    it('read back and answered as they are, name a note there, at its end, as the place it was', async () => {
        const { places: p, notePlaces } = await places({ 'Notes/n.md': '# n\n', 'Inbox/n.md': '' });
        const place: PlaceInNote = { kind: 'note', note: { kind: 'path', path: 'Notes/n.md' }, spot: 'end' };
        const read = await notePlaces.readPlace(p.askOf(place), 'Inbox', path => p.seedAt(path, place));
        if (read.kind !== 'existing') throw new Error(read.kind);
        expect(p.fromDestination(read.to)).toEqual(place);
    });
});

describe('whether two places are the same', () => {
    const TASKS = { heading: 'Tasks', level: 2, side: 'head' } as const;
    const daily = (date: string, spot: NoteSpot = TASKS): CreatePlace => ({ kind: 'note', note: { kind: 'daily', date }, spot });
    const path = (at: string, spot: NoteSpot = TASKS): CreatePlace => ({ kind: 'note', note: { kind: 'path', path: at }, spot });

    it('the same note by what it is, and the same spot', () => {
        expect(samePlace(daily(DAY), daily(DAY))).toBe(true);
        expect(samePlace(path('n.md', 'end'), path('n.md', 'end'))).toBe(true);
        expect(samePlace({ kind: 'childOf', taskId: 'a' }, { kind: 'childOf', taskId: 'a' })).toBe(true);
    });

    it('another day, another path, or the daily note and the note at its path, are not', () => {
        expect(samePlace(daily(DAY), daily('2031-01-16'))).toBe(false);
        expect(samePlace(path('n.md'), path('m.md'))).toBe(false);
        expect(samePlace(daily(DAY), path(NOTE))).toBe(false);
        expect(samePlace({ kind: 'childOf', taskId: 'a' }, { kind: 'childOf', taskId: 'b' })).toBe(false);
        expect(samePlace({ kind: 'childOf', taskId: 'a' }, path('n.md'))).toBe(false);
    });

    it('a section of another heading, level or side, or the end, is another spot', () => {
        expect(samePlace(path('n.md'), path('n.md', { ...TASKS, heading: 'Log' }))).toBe(false);
        expect(samePlace(path('n.md'), path('n.md', { ...TASKS, level: 3 }))).toBe(false);
        expect(samePlace(path('n.md'), path('n.md', { ...TASKS, side: 'end' }))).toBe(false);
        expect(samePlace(path('n.md'), path('n.md', 'end'))).toBe(false);
    });
});

describe('the head of a row\'s children as a place', () => {
    const LINES = ['## Work', '- tv-start:: 2031-02-01', '- [ ] 親', '    - [ ] 子', ''].join('\n');

    it('inherits what the parent\'s section gives, not the parent\'s own dates', async () => {
        const { session, places: p } = await places({ 'n.md': LINES.replace('親', '親 @2031-03-01') });
        const parent = session.index.getTasks().find(task => task.content === '親')!;
        const facts = await p.facts({ kind: 'childOf', taskId: parent.id });
        expect(facts).toMatchObject({ kind: 'childOf', parent: '親', inherits: { startDate: '2031-02-01' } });
        expect(Object.keys(facts.inherits)).toEqual(['startDate']);
    });

    it('says where each inherited value comes from as the reading says it of the children there', async () => {
        const { session, places: p } = await places({ 'n.md': LINES });
        const parent = session.index.getTasks().find(task => task.content === '親')!;
        const child = session.index.getTasks().find(task => task.content === '子')!;
        const facts = await p.facts({ kind: 'childOf', taskId: parent.id });
        expect(facts.inheritedFrom?.fields.startDate).toMatchObject({ kind: 'section', line: 1 });
        expect(facts.inheritedFrom).toEqual(child.inheritedFrom);
    });

    it('says the parent\'s note and the heading of the section its row stands in', async () => {
        const { session, places: p } = await places({ 'f/n.md': LINES });
        const parent = session.index.getTasks().find(task => task.content === '親')!;
        expect(await p.facts({ kind: 'childOf', taskId: parent.id })).toMatchObject({ kind: 'childOf', parent: '親', path: 'f/n.md', under: 'Work' });
    });

    it('says the nearest heading above a row under nested headings', async () => {
        const { session, places: p } = await places({ 'n.md': ['# Plan', '## Week', '- [ ] 親', '## Later', '- [ ] 別', ''].join('\n') });
        const parent = session.index.getTasks().find(task => task.content === '親')!;
        expect(await p.facts({ kind: 'childOf', taskId: parent.id })).toMatchObject({ path: 'n.md', under: 'Week' });
    });

    it('says no heading for a row above the note\'s first heading, or in a note with none', async () => {
        const { session, places: p } = await places({
            'above.md': ['- [ ] 上', '## Work', '- [ ] 下', ''].join('\n'),
            'flat.md': ['- [ ] 平ら', ''].join('\n'),
        });
        const row = (content: string) => session.index.getTasks().find(task => task.content === content)!;
        expect(await p.facts({ kind: 'childOf', taskId: row('上').id })).toMatchObject({ path: 'above.md', under: null });
        expect(await p.facts({ kind: 'childOf', taskId: row('平ら').id })).toMatchObject({ path: 'flat.md', under: null });
        expect(await p.facts({ kind: 'childOf', taskId: row('下').id })).toMatchObject({ path: 'above.md', under: 'Work' });
    });

    it('a row no longer in the index: gone', async () => {
        const { places: p } = await places({ 'n.md': LINES });
        expect(await p.facts({ kind: 'childOf', taskId: 'nothing' })).toEqual({ kind: 'gone', inherits: {} });
    });

    it('the write puts the line first among the children', async () => {
        const { contents, session, places: p } = await places({ 'n.md': LINES });
        const parent = session.index.getTasks().find(task => task.content === '親')!;
        expect((await p.create({ kind: 'childOf', taskId: parent.id }, { line: '- [ ] 先頭' })).written).toBe(true);
        expect(contents.get('n.md')).toBe(['## Work', '- tv-start:: 2031-02-01', '- [ ] 親', '    - [ ] 先頭', '    - [ ] 子', ''].join('\n'));
    });
});
