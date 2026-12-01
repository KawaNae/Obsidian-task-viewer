import { describe, it, expect, vi, afterEach } from 'vitest';
import realMoment from 'moment';
import type { HubForm } from '../../../src/modals/hub/HubHost';
import { PlaceFields } from '../../../src/modals/place/PlaceFields';
import { draftHostOf } from '../../../src/modals/hub/TaskHubPanel';
import { vaultChanges } from '../../../src/modals/place/PlacePane';
import { CreatePlaces, type CreatePlace } from '../../../src/services/data/CreatePlaces';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import type { DraftGiven, DraftSeed } from '../../../src/services/data/TaskDraft';
import { TaskUpdateBuilder } from '../../../src/modals/form/TaskUpdateBuilder';
import type { FormIssue } from '../../../src/modals/form/FormIssue';
import type { DraftWanted } from '../../../src/modals/hub/DraftHost';
import { unmetOf } from '../../../src/services/filter/FilterUnmet';
import { fixOf, type UnmetFix } from '../../../src/services/filter/FilterFix';
import type { FilterCondition, FilterState } from '../../../src/services/filter/FilterTypes';
import { cond, testContext } from '../helpers/filterContext';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { RowDraft } from '../../../src/services/data/RowDraft';
import { CreateLine } from '../../../src/modals/hub/CreateLine';
import { t } from '../../../src/i18n';
import { FocusDoc, asEl } from '../helpers/focusDom';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';

vi.mock('obsidian', async () => {
    const actual = await vi.importActual<typeof import('../mocks/obsidian')>('../mocks/obsidian');
    return { ...actual, moment: realMoment };
});

/**
 * The hub on a task not written yet given values a place may give already
 * (`DraftGiven`), as its entry wires it (`draftHostOf`): the draft writes
 * them as its own where nothing is named, takes out what the place named
 * gives the same of, writes back what the next does not, keeps what the
 * user typed, and creates the line as the draft holds it.
 */

const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const typed = (text: string) => ({ text, picked: null });

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

const VAULT = {
    'red.md': '## Tasks\n- tv-color:: red\n- tags:: #work\n',
    'blue.md': '## Tasks\n- tv-color:: blue\n',
    'plain.md': '## Tasks\n',
    'twice.md': '## Tasks\n## Tasks\n',
};

async function rig(given: DraftGiven, place: (p: CreatePlaces) => CreatePlace | null = () => null, seed: DraftSeed = {}, wanted?: DraftWanted) {
    const { contents, session } = await openLiveVault(VAULT, s => { live = s; });
    const places = new CreatePlaces(session.app, session.ops, () => DEFAULT_SETTINGS, (id) => session.index.getTask(id));
    const notePlaces = new NotePlaces(session.app, () => DEFAULT_SETTINGS);
    const { host, fields: opens } = draftHostOf(session.app, place(places), seed, { places, notePlaces, settings: () => DEFAULT_SETTINGS }, { given, ...(wanted && { wanted }) });
    // The line above the create the form says them in, as the hub's form does.
    const foot = new FocusDoc().root();
    const createLine = new CreateLine(asEl(foot), () => { });
    createLine.offer('Create');
    const form: HubForm & { place: (readonly FormIssue<never>[])[]; filter: (readonly FormIssue<never>[])[] } = {
        place: [],
        filter: [],
        refresh: () => { },
        showShut: () => { },
        sayPut: () => { },
        sayWrite: (refusal) => { createLine.say('write', refusal === null ? [] : [{ at: 'form', tone: 'error', text: refusal }]); },
        sayPlace(issues) { this.place.push(issues); createLine.say('place', issues); },
        sayFilter(issues) { this.filter.push(issues); createLine.say('filter', issues); },
        meet: () => { },
        showDraft: () => { },
        write: () => { host.create(); },
        putTyped: () => true,
        saveTyped: () => { },
        notWritten: () => { },
        edited: () => { },
        focusPlace: () => { },
    };
    const panel = { redrawPreview: () => { }, close: vi.fn() };
    const fields = new PlaceFields(opens!.initial, opens!.host, { render: () => { } }, vaultChanges(session.app.vault));
    host.bind(form);
    host.attach(panel);
    await settle();
    return {
        contents, host, panel, session, form,
        put: async (updates: Parameters<typeof host.put>[0]) => {
            const taken = host.put(updates);
            host.drawNow();
            return taken;
        },
        type: async (note: string) => {
            fields.fieldsChanged({ note: typed(note), heading: 'Tasks' });
            await settle();
        },
        /** The sentences above the create, in the order they stand. */
        line: () => foot.find('task-hub__create-says')!.children.map(child => child.text),
        /** The items listed under the sentences above the create. */
        items: () => foot.findAll('tv-form__issue-item').map(item => item.text),
        /** The draft's lines under its task, dedented. */
        lines: () => host.task().childLines.map(line => line.text.trim()),
    };
}

describe('the hub on a task not written yet, given values a place may give', () => {
    it('writes them all as the task\'s own while no note is named', async () => {
        const r = await rig({ color: 'red', tags: ['work'], startDate: '2026-12-01' });
        expect(r.host.task()).toMatchObject({ color: 'red', tags: ['work'], startDate: '2026-12-01' });
        expect(r.host.changed()).toBe(false);
    });

    it('takes out what the note named gives the same of, and writes back what the next does not', async () => {
        const r = await rig({ color: 'red', tags: ['work'] });
        await r.type('red');
        expect(r.host.task()).toMatchObject({ file: 'red.md', tags: [], cascadeContext: { color: 'red', tags: ['work'] } });
        expect(r.host.task().color).toBeUndefined();
        expect(r.lines()).toEqual([]);

        await r.type('blue');
        expect(r.host.task()).toMatchObject({ file: 'blue.md', color: 'red', tags: ['work'] });
        expect(r.host.changed()).toBe(true);

        await r.type('plain');
        expect(r.host.task()).toMatchObject({ color: 'red', tags: ['work'] });
    });

    it('counts no fill a change to lose: only what the user changed, the place aside', async () => {
        const r = await rig({ color: 'red' }, p => ({ kind: 'note', note: { kind: 'path', path: 'red.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } }));
        expect(r.host.task().color).toBeUndefined();
        expect(r.host.changed()).toBe(false);
        expect(r.host.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'green'))).toBe(true);
        expect(r.host.changed()).toBe(true);
    });

    it('keeps what the user typed: a value the field emptied is not written back, nor one typed taken out', async () => {
        const r = await rig({ color: 'red', linestyle: 'dashed' });
        expect(r.host.put({ color: undefined })).toBe(true);
        expect(r.host.put(TaskUpdateBuilder.styleField(r.host.task(), 'linestyle', 'dotted'))).toBe(true);
        await r.type('plain');
        expect(r.host.task().color).toBeUndefined();
        expect(r.host.task().linestyle).toBe('dotted');
    });

    it('writes nothing of what it was not given, whatever the place gives', async () => {
        const r = await rig({ tags: ['work'] });
        await r.type('blue');
        expect(r.lines()).toEqual(['- tags:: #work']);
        expect(r.host.task()).toMatchObject({ tags: ['work'], cascadeContext: { color: 'blue' } });
        expect(r.host.task().color).toBeUndefined();
    });

    it('writes the seed whatever the place gives', async () => {
        const r = await rig({ color: 'red' }, () => null, { statusChar: '/' });
        await r.type('red');
        expect(r.host.task()).toMatchObject({ statusChar: '/' });
        expect(r.host.task().color).toBeUndefined();
    });

    it('creates the line as the draft holds it where the note is named', async () => {
        const r = await rig({ color: 'red', tags: ['work'], due: '2026-12-05' });
        await r.type('red');
        r.host.create();
        await settle();
        await settle();
        expect(r.panel.close).toHaveBeenCalledTimes(1);
        expect(r.contents.get('red.md')).toBe('## Tasks\n- tv-color:: red\n- tags:: #work\n- [ ] @>>2026-12-05\n');
    });

    it('creates a task of an end date alone that the index reads with no error', async () => {
        const r = await rig({ endDate: '2026-12-03' });
        await r.type('plain');
        r.host.create();
        await settle();
        await settle();
        expect(r.contents.get('plain.md')).toBe('## Tasks\n- [ ] @>2026-12-03\n');
        await r.session.settle('plain.md');
        const made = r.session.index.getTasks().find(task => task.file === 'plain.md');
        expect(made).toMatchObject({ endDate: '2026-12-03' });
        expect(made?.validation).toBeUndefined();
    });

    it('says a fill the draft refuses after where the place answered puts the task, the note named now, and no create is offered', async () => {
        const r = await rig({ color: 'red' });
        await r.type('blue');
        expect(r.host.canCreate()).toBe(true);
        // Taking out the color red.md gives the same of is refused, as the draft refuses a property's lines it finds wrong.
        const refuse = vi.spyOn(RowDraft.prototype, 'applyRows').mockReturnValueOnce({ kind: 'not-task' });
        await r.type('red');
        refuse.mockRestore();
        expect(r.form.place.at(-1)!.map(issue => issue.text)).toEqual([
            t('modal.newTask.toHead', { note: 'red.md', heading: 'Tasks' }),
            t('modal.hub.source.notTask'),
        ]);
        expect(r.host.canCreate()).toBe(false);
        expect(r.host.task().color).toBe('red');

        // Filled for the next note: why is taken back.
        await r.type('plain');
        expect(r.form.place.at(-1)!.map(issue => issue.text)).toEqual([t('modal.newTask.toHead', { note: 'plain.md', heading: 'Tasks' })]);
        expect(r.host.canCreate()).toBe(true);
    });

    it('takes back why a fill was refused once the place answered names no one section to fill for', async () => {
        const r = await rig({ color: 'red' });
        await r.type('blue');
        const refuse = vi.spyOn(RowDraft.prototype, 'applyRows').mockReturnValueOnce({ kind: 'not-task' });
        await r.type('red');
        refuse.mockRestore();
        expect(r.form.place.at(-1)!.map(issue => issue.text)).toContain(t('modal.hub.source.notTask'));

        // The heading is written twice: where the task goes there is said, and nothing of red.md.
        await r.type('twice');
        expect(r.form.place.at(-1)!.map(issue => issue.tone)).toEqual(['error']);
        expect(r.line()).not.toContain(t('modal.hub.source.notTask'));
        expect(r.host.canCreate()).toBe(false);
    });
});

describe('the hub on a task made to meet a filter', () => {
    const WANT = and(cond('color', 'includes', ['red']), cond('tag', 'includes', ['work']));
    /** What a task made to meet `filter` is judged by, as `wantedOf` makes it, each condition said by its property. */
    const wantedBy = (filter: FilterState): DraftWanted => ({
        unmet: (task) => unmetOf(task, filter, testContext()),
        why: 'not shown',
        words: (condition) => condition.property,
        fix: () => ({ kind: 'none' }),
    });
    const BY_FILE = and(cond('file', 'includes', ['red.md']));
    const wanted = wantedBy(WANT);
    /** The warning, with the conditions of `filter` not met listed under it, each by its property, keyed by where it stands in the filter. */
    const warning = (filter: FilterState, ...unmet: string[]) => [{
        at: 'form', tone: 'warning', text: 'not shown',
        list: unmet.map(text => ({ text, key: String(filter.filters.findIndex(c => 'property' in c && c.property === text)) })),
    }];

    it('says nothing while the task meets it, as it opens and as the place answers', async () => {
        const r = await rig({ color: 'red', tags: ['work'] }, () => null, {}, wanted);
        expect(r.form.filter.length).toBeGreaterThan(0);
        expect(r.form.filter.every(issues => issues.length === 0)).toBe(true);
        await r.type('red');
        expect(r.form.filter.at(-1)).toEqual([]);
    });

    it('warns while a field\'s change leaves it not met, the condition not met under it, and takes the warning back once it is met again', async () => {
        const r = await rig({ color: 'red', tags: ['work'] }, () => null, {}, wanted);
        await r.type('plain');
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'green'));
        expect(r.form.filter.at(-1)).toEqual(warning(WANT, 'color'));
        expect(r.items()).toEqual(['color']);
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'red'));
        expect(r.form.filter.at(-1)).toEqual([]);
        expect(r.items()).toEqual([]);
    });

    it('lists each condition not met, one fewer as a field\'s change meets one', async () => {
        const r = await rig({}, () => null, {}, wanted);
        await r.type('plain');
        expect(r.form.filter.at(-1)).toEqual(warning(WANT, 'color', 'tag'));
        expect(r.items()).toEqual(['color', 'tag']);
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'red'));
        expect(r.form.filter.at(-1)).toEqual(warning(WANT, 'tag'));
        expect(r.items()).toEqual(['tag']);
    });

    it('judges the task where the place puts it: what the note gives counts', async () => {
        const r = await rig({ tags: ['work'] }, () => null, {}, wanted);
        await r.type('red');
        expect(r.form.filter.at(-1)).toEqual([]);
        await r.type('blue');
        expect(r.form.filter.at(-1)).toEqual(warning(WANT, 'color'));
        expect(r.host.canCreate()).toBe(true);
    });

    it('says nothing until a note is chosen, the task not to be judged where it goes before; judges it once one is, and says nothing again once none is', async () => {
        const r = await rig({ tags: ['work'] }, () => null, {}, wantedBy(BY_FILE));
        expect(r.form.filter.every(issues => issues.length === 0)).toBe(true);
        expect(r.line()).toEqual([t('modal.newTask.noNote')]);
        // A field's change while no note is chosen judges nothing either.
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'green'));
        expect(r.form.filter.every(issues => issues.length === 0)).toBe(true);

        await r.type('blue');
        expect(r.form.filter.at(-1)).toEqual(warning(BY_FILE, 'file'));
        await r.type('red');
        expect(r.form.filter.at(-1)).toEqual([]);
        await r.type('blue');
        expect(r.form.filter.at(-1)).toEqual(warning(BY_FILE, 'file'));
        await r.type('');
        expect(r.form.filter.at(-1)).toEqual([]);
        expect(r.line()).toEqual([t('modal.newTask.noNote')]);
    });

    it('says the warning after where the task goes, however often it comes and goes', async () => {
        const r = await rig({}, () => ({ kind: 'note', note: { kind: 'path', path: 'red.md' }, spot: { heading: 'Tasks', level: 2, side: 'head' } }), {}, wantedBy(and(cond('color', 'includes', ['blue']))));
        const there = t('modal.newTask.toHead', { note: 'red.md', heading: 'Tasks' });
        expect(r.line()).toEqual([there, 'not shown']);
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'blue'));
        expect(r.line()).toEqual([there]);
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'green'));
        expect(r.line()).toEqual([there, 'not shown']);
        expect(r.items()).toEqual(['color']);
    });
});

function and(...filters: FilterCondition[]): FilterState {
    return { filters, logic: 'and' };
}

describe('the conditions a task made to meet a filter does not meet, as buttons', () => {
    const FILTER = and(cond('color', 'excludes', ['red']), cond('status', 'includes', ['x']), cond('children', 'isSet'));
    /** What the hub's entry gives: each condition said by its property, and met as `fixOf` says. */
    const wanted: DraftWanted = {
        unmet: (task) => unmetOf(task, FILTER, testContext()),
        why: 'not shown',
        words: (condition) => condition.property,
        fix: (condition, facts) => fixOf(condition, FILTER, facts, testContext(), DEFAULT_SETTINGS.statusDefinitions),
    };

    it('makes each condition the fields can meet a button meeting it through the form, of the task as its place and its own lines have it', async () => {
        const r = await rig({}, () => null, {}, wanted);
        const met: UnmetFix[] = [];
        r.form.meet = (fix) => { met.push(fix); };
        await r.type('red');
        const list = r.form.filter.at(-1)![0].list!;
        expect(list.map(item => [item.text, item.press !== undefined, item.disabled])).toEqual([
            ['color', true, false], ['status', true, false], ['children', false, undefined],
        ]);

        // The color the note gives fails it: hidden with no value.
        list[0].press!(asEl(new FocusDoc().root()));
        expect(met.at(-1)).toEqual({ kind: 'write', writes: [{ field: 'color', to: { kind: 'noValue' } }] });
        list[1].press!(asEl(new FocusDoc().root()));
        expect(met.at(-1)).toEqual({ kind: 'write', writes: [{ field: 'status', value: 'x' }] });

        // The task's own color fails it, and so does the note's: both hidden at once with no value.
        await r.put(TaskUpdateBuilder.styleField(r.host.task(), 'color', 'red'));
        r.form.filter.at(-1)![0].list![0].press!(asEl(new FocusDoc().root()));
        expect(met.at(-1)).toEqual({ kind: 'write', writes: [{ field: 'color', to: { kind: 'noValue' } }] });

        // The task's own color alone fails it, the note's blue: taken out.
        await r.type('blue');
        r.form.filter.at(-1)![0].list![0].press!(asEl(new FocusDoc().root()));
        expect(met.at(-1)).toEqual({ kind: 'write', writes: [{ field: 'color', to: { kind: 'none' } }] });
    });

    it('draws the buttons that cannot be pressed while a create shuts the fields', async () => {
        const r = await rig({}, () => null, {}, wanted);
        await r.type('red');
        r.host.create();
        expect(r.form.filter.at(-1)![0].list!.map(item => [item.text, item.disabled])).toEqual([['color', true], ['status', true], ['children', undefined]]);
    });
});
