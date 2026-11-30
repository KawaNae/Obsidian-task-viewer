import { describe, it, expect, afterEach, vi } from 'vitest';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { t } from '../../../src/i18n';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { NoteOps } from '../../../src/services/data/NoteOps';
import { NotePlaces } from '../../../src/services/data/NotePlaces';
import { RowMove, type MoveHost, type MoveStart } from '../../../src/modals/hub/RowMove';
import type { FormIssue } from '../../../src/modals/form/FormIssue';
import type { SendViewState } from '../../../src/modals/noteops/SendDialog';
import { RowDraft } from '../../../src/services/data/RowDraft';
import { TaskUpdateBuilder } from '../../../src/modals/form/TaskUpdateBuilder';
import { MovePlace } from '../helpers/movePlace';
import { MovePlans, type MovePlan } from '../../../src/modals/hub/MovePlan';

/**
 * The hub moving a row (`RowMove`) over a vault: the draft is a real
 * `RowDraft`, where the row goes is a real `SendDialog` told by real place
 * fields (`MovePlace`), and the move is the real send (`NoteOps.send`). The
 * host records what it was told; the view of where the row goes records
 * what it was drawn.
 */

const FILE = 'note.md';
const NOTE = ['# Tasks', '- [ ] Parent', '    - [ ] Row @2026-11-26', '# Done', '- [ ] Other', ''];

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

/** Let the asks of where the fields name answer. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function open(lines: string[] = NOTE, start: MoveStart = 'here', files: Record<string, string[]> = {}) {
    const { contents, session } = await openLiveVault({ [FILE]: lines, ...files }, s => { live = s; });
    const getSettings = () => ({ ...DEFAULT_SETTINGS });
    const ops = new NoteOps(session.app, session.ops, getSettings, {
        places: new NotePlaces(session.app, getSettings),
        getTask: (id) => session.index.getTask(id),
        timers: () => null,
    });
    const row = session.index.getTasks().find(one => one.content === 'Row')!;
    const preview = (await ops.previewSend([row.id]))!;
    const said: (readonly FormIssue<never>[])[] = [];
    const refused: (string | null)[] = [];
    const host: MoveHost & Record<string, unknown> = {
        say: (issues) => { said.push(issues); },
        refuse: (why) => { refused.push(why); },
        drafted: vi.fn(),
        placed: vi.fn(),
        underWay: vi.fn(),
        showDraft: vi.fn(),
        submit: vi.fn(),
        leave: vi.fn(),
        close: vi.fn(),
        putTyped: vi.fn(() => true),
        sourceChanged: vi.fn(),
        edited: vi.fn(),
    };
    const move = new RowMove(preview, start, { settings: DEFAULT_SETTINGS, unit: '    ', ops, host });
    const place = new MovePlace(move);
    const drawn = place.drawn;
    await settle();
    return {
        session, move, place, host, said, refused, drawn, row, preview,
        lines: () => contents.get(FILE)!.split('\n'),
        file: (path: string) => contents.get(path)?.split('\n'),
        lastSaid: () => said[said.length - 1].map(issue => issue.text),
        noteSays: () => drawn[drawn.length - 1].issues.filter(issue => issue.at === 'note').map(issue => [issue.tone, issue.text]),
    };
}

describe('opening', () => {
    it('here: the fields name the row\'s note, picked, and the heading it stands under', async () => {
        const m = await open();
        expect(m.move.initial).toEqual({ note: { text: 'note', picked: FILE }, heading: 'Tasks' });
        expect(m.move.task()).toMatchObject({ id: m.row.id, content: 'Row', startDate: '2026-11-26' });
        expect(m.move.changed()).toBe(false);
    });

    it('here, on a row above the note\'s first heading: the heading field is empty, the note\'s end, which is in the last heading\'s section', async () => {
        const m = await open(['- [ ] Row', '# Tasks', '- [ ] Other', '']);
        expect(m.move.initial.heading).toBe('');
        expect(m.move.canWrite()).toBe(true);
        m.move.write();
        await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
        expect(m.lines()).toEqual(['# Tasks', '- [ ] Other', '- [ ] Row', '']);
    });

    it('here, on a row of a note with no heading: the note\'s end is where it stands, no move', async () => {
        const m = await open(['- [ ] Row', '- [ ] Other', '']);
        expect(m.move.initial.heading).toBe('');
        expect(m.move.canWrite()).toBe(false);
        expect(m.noteSays()).toEqual([['info', t('modal.send.samePlace')]]);
    });

    it('defaults: the fields open as a send of the row does', async () => {
        const m = await open(NOTE, 'defaults');
        expect(m.move.initial).toEqual({ note: { text: 'Row', picked: null }, heading: DEFAULT_SETTINGS.taskHeading });
    });

    it('the view drawn later is drawn what the move says now', async () => {
        const m = await open();
        const later: SendViewState[] = [];
        m.move.show({ render: (state) => { later.push(state); }, readAgain: () => { } });
        expect(later).toEqual([m.drawn[m.drawn.length - 1]]);
    });
});

describe('where the row stands', () => {
    it('is no move, even with the draft changed: said under the note, in the tone of what the move does', async () => {
        const m = await open();
        expect(m.move.put({ content: 'Renamed' })).toBe(true);
        await settle();
        expect(m.move.canWrite()).toBe(false);
        expect(m.noteSays()).toEqual([['info', t('modal.send.samePlace')]]);
    });

    it('another heading of the note is a move', async () => {
        const m = await open();
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        expect(m.move.canWrite()).toBe(true);
        expect(m.noteSays()).not.toContainEqual(['info', t('modal.send.samePlace')]);
        expect(m.move.changed()).toBe(true);
    });
});

describe('a field\'s change', () => {
    it('is taken into the draft and written to no note: the card and the fields are told, the last refusal taken back', async () => {
        const m = await open();
        const before = m.lines();
        expect(m.move.put({ content: 'Renamed' })).toBe(true);
        expect(m.move.task().content).toBe('Renamed');
        expect(m.lines()).toEqual(before);
        expect(m.host.drafted).toHaveBeenCalledTimes(1);
        expect(m.refused).toEqual([null]);
        expect(m.move.changed()).toBe(true);
    });

    it('over a property whose lines are wrong is refused as a write is, and the draft is as it was', async () => {
        const m = await open(['# Tasks', '- [ ] Row', '\t- tv-color:: red', '\t- tv-color:: green', '# Done', '']);
        expect(m.move.put({ content: 'Renamed', color: 'blue' })).toBe(false);
        expect(m.refused[0]).toContain('tv-color');
        expect(m.move.task().content).toBe('Row');
        expect(m.host.drafted).not.toHaveBeenCalled();
        expect(m.move.changed()).toBe(false);
    });
});

describe('the move', () => {
    it('writes the draft where the fields name in one send, and closes the hub', async () => {
        const m = await open();
        m.move.put({ content: 'Renamed' });
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        m.move.write();
        expect(m.move.writing()).toBe(true);
        expect(m.host.underWay).toHaveBeenCalledTimes(1);
        const made = m.move.moving();
        await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
        expect(await made).toBe(true);
        expect(m.lines()).toEqual(['# Tasks', '- [ ] Parent', '# Done', '- [ ] Renamed @2026-11-26', '- [ ] Other', '']);
    });

    it('to another note carries the draft there', async () => {
        const m = await open(NOTE, 'here', { 'Plan.md': ['# Tasks', ''] });
        m.move.put({ content: 'Renamed' });
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        await settle();
        m.move.write();
        await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
        expect(m.file('Plan.md')!.join('\n')).toContain('- [ ] Renamed @2026-11-26');
        expect(m.lines()).not.toContain('    - [ ] Row @2026-11-26');
    });

    it('not made keeps the draft, says why above the write, and may be asked again', async () => {
        const m = await open();
        m.move.put({ content: 'Renamed' });
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        // The send answers as one the operations refused.
        const send = vi.spyOn(NoteOps.prototype, 'send').mockResolvedValueOnce({ kind: 'not-done', why: 'refused here' });
        m.move.write();
        await vi.waitFor(() => expect(m.lastSaid()).toContain('refused here'));
        send.mockRestore();
        await settle();
        expect(m.host.close).not.toHaveBeenCalled();
        expect(m.move.writing()).toBe(false);
        expect(m.move.task().content).toBe('Renamed');
        expect(m.move.canWrite()).toBe(true);
    });
});

describe('the row changed outside', () => {
    it('keeps the draft and asks no move, why said above the write, as the index\'s row is compared, not the telling', async () => {
        const m = await open();
        m.move.put({ content: 'Renamed' });
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        m.move.follow(m.session.index.getTask(m.row.id));
        expect(m.move.canWrite()).toBe(true);

        m.move.follow({ ...m.row, subtreeLines: ['    - [ ] Row @2026-11-27'] });
        expect(m.move.canWrite()).toBe(false);
        expect(m.lastSaid()).toContain(t('modal.hub.move.changed'));
        expect(m.move.task().content).toBe('Renamed');
    });

    it('lost: the same, said as lost', async () => {
        const m = await open();
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        m.move.follow(undefined);
        expect(m.move.canWrite()).toBe(false);
        expect(m.lastSaid()).toContain(t('modal.hub.move.lost'));
    });
});

describe('what the row inherits while the fields name another note', () => {
    it('is what it inherits there, in that note, the row and its children alike; a value it had and the note does not give is its own', async () => {
        const lines = ['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '    - [ ] Child', ''];
        const m = await open(lines, 'here', { 'Plan.md': ['---', 'tv-color: blue', '---', '# Tasks', ''] });
        expect(m.move.task().cascadeContext).toMatchObject({ color: 'red' });
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        await settle();

        expect(m.move.canWrite()).toBe(true);
        expect(m.move.task()).toMatchObject({ file: 'Plan.md', color: 'red', cascadeContext: { color: 'blue' } });
        const rows = m.move.cardRows();
        expect(rows(m.row.id)).toEqual(m.move.task());
        expect(rows(m.move.task().childIds[0])).toMatchObject({ content: 'Child', file: 'Plan.md', cascadeContext: { color: 'blue' } });
        expect(m.host.placed).toHaveBeenCalled();
    });
});

describe('whether there is a change to lose', () => {
    it('the fields alone moved to another note: a change', async () => {
        const m = await open(NOTE, 'here', { 'Plan.md': ['# Tasks', ''] });
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        await settle();
        expect(m.move.task().content).toBe('Row');
        expect(m.move.changed()).toBe(true);
    });

    it('the draft alone changed, the fields where they opened: a change', async () => {
        const m = await open();
        m.move.put({ startDate: '2026-11-27' });
        expect(m.move.initial).toEqual({ note: { text: 'note', picked: FILE }, heading: 'Tasks' });
        expect(m.move.changed()).toBe(true);
    });

    it('both changed and put back as they opened: none', async () => {
        const m = await open(NOTE, 'here', { 'Plan.md': ['# Tasks', ''] });
        m.move.put({ content: 'Renamed' });
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Done' });
        await settle();
        expect(m.move.changed()).toBe(true);

        m.move.put({ content: 'Row' });
        m.place.change({ ...m.move.initial });
        await settle();
        expect(m.move.changed()).toBe(false);
    });
});

describe('throwing it away', () => {
    it('is the host\'s leave; a field changed back to where it opened leaves nothing to lose', async () => {
        const m = await open();
        m.place.change({ ...m.move.initial, heading: 'Done' });
        expect(m.move.changed()).toBe(true);
        m.place.change({ ...m.move.initial });
        expect(m.move.changed()).toBe(false);
        m.move.discard();
        expect(m.host.leave).toHaveBeenCalledTimes(1);
    });
});

describe('the card\'s rows', () => {
    const TREE = ['# Tasks', '- [ ] Row', '    - [x] Child', '        - [ ] Grandchild', '    - note line', '# Done', ''];

    it('are the draft\'s: the row, its children by the names its row names them, and theirs', async () => {
        const m = await open(TREE);
        const rows = m.move.cardRows();
        const row = rows(m.row.id)!;
        expect(row).toEqual(m.move.task());
        expect(row.childIds).toHaveLength(1);
        const child = rows(row.childIds[0])!;
        expect(child).toMatchObject({ content: 'Child', statusChar: 'x', parentId: m.row.id });
        expect(rows(child.childIds[0])).toMatchObject({ content: 'Grandchild', statusChar: ' ' });
        expect(row.childLines.map(line => line.text.trim())).toEqual(['- note line']);
        // Named outside the index: the index's child is none of these.
        const indexChild = m.session.index.getTasks().find(task => task.content === 'Child')!;
        expect(rows(indexChild.id)).toBeUndefined();
    });

    it('read the draft as a field\'s change left it', async () => {
        const m = await open(TREE);
        expect(m.move.put({ content: 'Renamed', color: 'blue' })).toBe(true);
        const row = m.move.cardRows()(m.row.id)!;
        expect(row.content).toBe('Renamed');
        expect(row.childLines.map(line => line.propertyKey)).toContain('tv-color');
        expect(m.move.cardRows()(row.childIds[0])).toMatchObject({ content: 'Child' });
    });
});

describe('the draft filled with the values the row has now, for where the fields name', () => {
    const PLAN = { note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' };
    const BLUE = ['---', 'tv-color: blue', '---', '# Tasks', ''];

    /** Move as [Move] does, and wait for the hub to close. */
    async function moved(m: Awaited<ReturnType<typeof open>>) {
        m.move.write();
        await vi.waitFor(() => expect(m.host.close).toHaveBeenCalled());
    }

    it('a color inherited, to a note giving another: written as the row\'s own, and the row keeps it', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': BLUE });
        m.place.change(PLAN);
        await settle();
        expect(m.move.task()).toMatchObject({ file: 'Plan.md', color: 'red', cascadeContext: { color: 'blue' } });
        await moved(m);
        expect(m.file('Plan.md')).toEqual(['---', 'tv-color: blue', '---', '# Tasks', '- [ ] Row', '    - tv-color:: red', '']);
        expect(m.session.index.getTasks().find(one => one.content === 'Row')).toMatchObject({ file: 'Plan.md', color: 'red' });
    });

    it('no color, to a note giving one: no value written, and the row has none', async () => {
        const m = await open(['# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': BLUE });
        m.place.change(PLAN);
        await settle();
        expect(m.move.task()).toMatchObject({ color: null, cascadeContext: { color: 'blue' } });
        await moved(m);
        expect(m.file('Plan.md')).toEqual(['---', 'tv-color: blue', '---', '# Tasks', '- [ ] Row', '    - tv-color::', '']);
        expect(m.session.index.getTasks().find(one => one.content === 'Row')).toMatchObject({ file: 'Plan.md', color: null });
    });

    it('to another heading of the note: what the heading it leaves gave is written, and stays', async () => {
        const m = await open(['# Tasks', '- tv-color:: red', '- [ ] Row', '# Done', ''], 'here');
        expect(m.move.task().color).toBeUndefined();
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        expect(m.move.task()).toMatchObject({ file: FILE, color: 'red' });
        expect(m.move.task().cascadeContext).toBeUndefined();
        await moved(m);
        expect(m.lines()).toEqual(['# Tasks', '- tv-color:: red', '# Done', '- [ ] Row', '    - tv-color:: red', '']);
    });

    it('a tag inherited, to a note that gives none: written to the row, which keeps it', async () => {
        const m = await open(['---', 'tags: [proj]', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': ['# Tasks', ''] });
        m.place.change(PLAN);
        await settle();
        expect(m.move.task().tags).toEqual(['proj']);
        await moved(m);
        expect(m.file('Plan.md')).toEqual(['# Tasks', '- [ ] Row', '    - tags:: #proj', '']);
    });

    it('to a note the views do not read: everything inherited is written, the note giving nothing', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': ['---', 'tv-ignore: true', '---', '# Tasks', ''] });
        m.place.change(PLAN);
        await settle();
        expect(m.move.task()).toMatchObject({ file: 'Plan.md', color: 'red' });
        expect(m.move.task().cascadeContext).toBeUndefined();
        await moved(m);
        expect(m.file('Plan.md')).toEqual(['---', 'tv-ignore: true', '---', '# Tasks', '- [ ] Row', '    - tv-color:: red', '']);
    });

    it('to a new note: nothing filled, the row shown as it inherits in the note as the move makes it, and every value it inherits written into the note', async () => {
        const m = await open(['---', 'tv-color: red', '---', '- team:: a', '# Tasks', '- [ ] Row', ''], 'here');
        m.place.change({ note: { text: 'Fresh', picked: null }, heading: 'Tasks' });
        await settle();
        expect(m.move.task()).toMatchObject({ file: 'Fresh.md', cascadeContext: { color: 'red' } });
        expect(m.move.task().color).toBeUndefined();
        await moved(m);
        expect(m.file('Fresh.md')).toEqual(['---', 'tv-color: red', '---', '- team:: a', '', '## Tasks', '- [ ] Row', '']);
        const there = m.session.index.getTasks().find(one => one.content === 'Row')!;
        expect(there).toMatchObject({ file: 'Fresh.md', color: undefined, cascadeContext: { color: 'red' } });
        expect(there.cascadeContext?.properties?.team).toBeDefined();
    });

    it('the fields back where they opened: what was filled is taken out; a value the user typed stays', async () => {
        const m = await open(['# Tasks', '- tv-color:: red', '- tv-linestyle:: dashed', '- [ ] Row', '# Done', ''], 'here');
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        expect(m.move.task()).toMatchObject({ color: 'red', linestyle: 'dashed' });
        m.move.put({ color: 'green' });
        m.place.change({ ...m.move.initial });
        await settle();
        expect(m.move.task()).toMatchObject({ color: 'green', cascadeContext: { color: 'red', linestyle: 'dashed' } });
        expect(m.move.task().linestyle).toBeUndefined();
    });

    it('while the fields name no one place, shown and filled as at the last they named', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': BLUE });
        m.place.change(PLAN);
        await settle();
        const there = m.move.task();
        m.place.change({ note: { text: '', picked: null }, heading: 'Tasks' });
        await settle();
        expect(m.move.task()).toEqual(there);
        expect(m.move.canWrite()).toBe(false);
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        await settle();
        expect(m.move.task()).toEqual(there);
    });

    it('a fill that throws: the draft shown as before, and no move asked, as for a note not read', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': BLUE });
        const before = m.move.task();
        const placed = vi.mocked(m.host.placed).mock.calls.length;
        const apply = vi.spyOn(RowDraft.prototype, 'applyRows').mockImplementation(() => { throw new Error('broken'); });
        m.place.change(PLAN);
        await settle();
        apply.mockRestore();
        expect(m.move.task()).toEqual(before);
        expect(m.move.canWrite()).toBe(false);
        expect(m.lastSaid()).toContain(t('modal.newTask.unread'));
        expect(m.host.placed).toHaveBeenCalledTimes(placed);
    });

    it('a fill the draft throws on fills the draft as the move alone has it neither: back where they opened, nothing to lose', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': BLUE });
        // The draft the fields change, apart from the one the move compares it with.
        const draft = (m.move as unknown as { draft: RowDraft }).draft;
        const apply = RowDraft.prototype.applyRows;
        const broken = vi.spyOn(RowDraft.prototype, 'applyRows').mockImplementation(function (this: RowDraft, changes) {
            if (this === draft) throw new Error('broken');
            return apply.call(this, changes);
        });
        m.place.change(PLAN);
        await settle();
        broken.mockRestore();
        m.place.change({ ...m.move.initial });
        await settle();
        expect(m.move.task().color).toBeUndefined();
        expect(m.move.changed()).toBe(false);
    });

    it('the children shown inheriting where the row goes, in that note, each written what it had and the note does not give', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', '    - [ ] Child', '        - [ ] Grandchild', ''], 'here', { 'Plan.md': BLUE });
        m.place.change(PLAN);
        await settle();
        const rows = m.move.cardRows();
        const child = rows(m.move.task().childIds[0])!;
        expect(child).toMatchObject({ content: 'Child', file: 'Plan.md', color: 'red', cascadeContext: { color: 'blue' } });
        expect(rows(child.childIds[0])).toMatchObject({ content: 'Grandchild', file: 'Plan.md', color: 'red', cascadeContext: { color: 'blue' } });
        expect(m.move.changed()).toBe(true);
        m.place.change({ ...m.move.initial });
        await settle();
        // Filled alone, and taken out again: nothing to lose.
        expect(m.move.changed()).toBe(false);
        expect(m.move.cardRows()(m.move.task().childIds[0])?.color).toBeUndefined();
        m.place.change(PLAN);
        await settle();
        await moved(m);
        expect(m.file('Plan.md')).toEqual([
            ...BLUE.slice(0, -1), '- [ ] Row', '    - tv-color:: red', '    - [ ] Child', '        - tv-color:: red', '        - [ ] Grandchild', '            - tv-color:: red', '',
        ]);
    });

    it('on a row above the note\'s first heading: filled as it opens for the note\'s end, which is in the last heading\'s section, as [Move] moves it there', async () => {
        const m = await open(['- [ ] Row', '# Tasks', '- tv-color:: blue', '- [ ] Other', ''], 'here');
        expect(m.move.task()).toMatchObject({ color: null, cascadeContext: { color: 'blue' } });
        expect(m.move.changed()).toBe(false);
        await moved(m);
        expect(m.lines()).toEqual(['# Tasks', '- tv-color:: blue', '- [ ] Other', '- [ ] Row', '    - tv-color::', '']);
    });
});

describe('a fill the draft refuses', () => {
    /** The child holds the key written twice, which a write of it to the child is refused for under Done, which gives the key otherwise. */
    const TWICE = ['# Tasks', '- tv-color:: red', '- team:: core', '- [ ] Row', '    - [ ] Kid', '        - team:: a', '        - team:: b',
        '# Done', '- tv-color:: blue', '- team:: z', '# Same', '- tv-color:: blue', '- team:: core', ''];
    const to = (heading: string) => ({ note: { text: 'note', picked: FILE }, heading });
    /** Whether what was said last above the write tells of the lines of `team`: the fill refused. */
    const saysRefused = (m: Awaited<ReturnType<typeof open>>) => m.lastSaid().some(text => text.includes('"team"'));

    it('is not placed: the card and the fields are not drawn as a draft put in the place', async () => {
        const m = await open(TWICE);
        const placed = vi.mocked(m.host.placed).mock.calls.length;
        m.place.change(to('Done'));
        await settle();
        expect(saysRefused(m)).toBe(true);
        expect(m.host.placed).toHaveBeenCalledTimes(placed);
    });

    it('is said no more once the fields name no one place', async () => {
        const m = await open(TWICE);
        m.place.change(to('Done'));
        await settle();
        expect(saysRefused(m)).toBe(true);
        m.place.change({ note: { text: '', picked: null }, heading: 'Done' });
        await settle();
        expect(saysRefused(m)).toBe(false);
        expect(m.move.canWrite()).toBe(false);
    });

    it('is said no more once a fill for another place throws, which is said as a note not read', async () => {
        const m = await open(TWICE);
        m.place.change(to('Done'));
        await settle();
        expect(saysRefused(m)).toBe(true);
        const moved = vi.spyOn(MovePlans, 'moved').mockImplementation(() => { throw new Error('broken'); });
        m.place.change(to('Same'));
        await settle();
        moved.mockRestore();
        expect(saysRefused(m)).toBe(false);
        expect(m.lastSaid()).toContain(t('modal.newTask.unread'));
        expect(m.move.canWrite()).toBe(false);
    });
});

describe('whether there is a change to lose, with the draft filled', () => {
    it('filled alone is none; a change the user made is one, until it is put back', async () => {
        const m = await open(['# Tasks', '- tv-color:: red', '- [ ] Row', '# Done', ''], 'here');
        m.move.put({ content: 'Renamed' });
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        expect(m.move.task().color).toBe('red');
        m.place.change({ ...m.move.initial });
        await settle();
        expect(m.move.changed()).toBe(true);
        m.move.put({ content: 'Row' });
        expect(m.move.changed()).toBe(false);
    });

    it('a field emptied of what the move filled it with is one', async () => {
        // Opened on where a send of it goes, the fields answer a note there: filled, with no change made.
        const m = await open(['# Here', '- tv-color:: red', '- [ ] Row', ''], 'defaults', { 'Row.md': ['# Tasks', '- tv-color:: blue', ''] });
        expect(m.move.initial).toMatchObject({ heading: 'Tasks' });
        expect(m.move.task()).toMatchObject({ color: 'red', file: 'Row.md' });
        expect(m.move.changed()).toBe(false);
        expect(m.move.put(TaskUpdateBuilder.styleField(m.move.task(), 'color', '')!)).toBe(true);
        expect(m.move.task().color).toBeUndefined();
        expect(m.move.changed()).toBe(true);
    });

    it('a fill on opening is none', async () => {
        const m = await open(['- [ ] Row', '# Tasks', '- tv-color:: blue', ''], 'here');
        expect(m.move.task().color).toBeNull();
        expect(m.move.changed()).toBe(false);
        m.move.put({ color: 'green' });
        expect(m.move.changed()).toBe(true);
    });
});

describe('thrown away', () => {
    it('takes no answer that comes after: the draft is not filled, and nothing is drawn', async () => {
        const m = await open(['---', 'tv-color: red', '---', '# Tasks', '- [ ] Row', ''], 'here', { 'Plan.md': ['---', 'tv-color: blue', '---', '# Tasks', ''] });
        const before = m.move.task();
        const placed = vi.mocked(m.host.placed).mock.calls.length;
        m.place.change({ note: { text: 'Plan', picked: 'Plan.md' }, heading: 'Tasks' });
        m.move.dispose();
        await settle();
        await settle();
        expect(m.move.task()).toEqual(before);
        expect(m.host.placed).toHaveBeenCalledTimes(placed);
    });
});

describe('the plan of the move, as a field changes the draft', () => {
    it('reads the draft again: a value typed is remembered; the field emptied where the place gives no color is no row, and one typed again is', async () => {
        const m = await open(['# Tasks', '- tv-color:: red', '- [ ] Row', '# Done', ''], 'here');
        m.place.change({ ...m.move.initial, heading: 'Done' });
        await settle();
        const inner = m.move as unknown as { plan: MovePlan; draft: RowDraft };
        const color = () => MovePlans.shown(inner.plan, inner.draft.byLine()).rows.find(row => row.key === 'color');
        expect(m.move.put({ color: 'green' })).toBe(true);
        expect(color()).toMatchObject({ choice: 'current', current: { kind: 'value', value: 'green' } });
        expect(m.move.put({ color: '' })).toBe(true);
        expect(color()).toBeUndefined();
        expect(m.move.put({ color: 'pink' })).toBe(true);
        expect(color()).toMatchObject({ choice: 'current', current: { kind: 'value', value: 'pink' } });
    });
});
