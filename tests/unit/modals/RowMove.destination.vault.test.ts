import { describe, it, expect, afterEach, vi } from 'vitest';
import { TFolder, type TFile } from 'obsidian';
import { openLiveVault, type VaultSession } from '../helpers/vaultSession';
import { t } from '../../../src/i18n';
import { DEFAULT_SETTINGS } from '../../../src/types';
import { NoteOps } from '../../../src/services/data/NoteOps';
import { NotePlaces, type DestinationAsk } from '../../../src/services/data/NotePlaces';
import { RowMove, type MoveHost } from '../../../src/modals/hub/RowMove';
import type { FormIssue } from '../../../src/modals/form/FormIssue';
import { MovePlace } from '../helpers/movePlace';
import { vaultChanges } from '../../../src/modals/place/PlacePane';
import type { SendResult } from '../../../src/services/data/NoteOps';

/**
 * Where the row goes, as the hub moving it says it over a vault: for each
 * kind of destination the fields name, what is said under the note and
 * under the heading, what is said above [Move], and whether [Move] may be
 * pressed. The vault's reads may be held, and made to fail: while what the
 * fields hold now is read, what the last answer said stays and [Move] is
 * not pressed. With `listen`, the fields read again as the vault tells
 * of a change, as the hub's do.
 */

const FILE = 'Projects/note.md';
const NOTE = ['# Tasks', '- [ ] Row', '# Done', '- [ ] Other', ''];
const SIDE = DEFAULT_SETTINGS.sectionSide === 'end' ? 'modal.send.toEnd' : 'modal.send.toHead';

let live: VaultSession | undefined;
afterEach(() => { live?.dispose(); live = undefined; });

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
const typed = (text: string, heading = 'Tasks'): DestinationAsk => ({ note: { text, picked: null }, heading });

/**
 * A move of `Row` in `Projects/note.md`, opened where it stands, over a
 * vault of `files` besides; a new note by a name goes to the folder of the
 * note it is reckoned from. While `hold` is on, each read of a note waits
 * until `release`; `failReads` makes the next reads fail.
 */
async function open(files: Record<string, string[]> = {}, opts: { listen?: boolean } = {}) {
    const { session, contents } = await openLiveVault({ [FILE]: NOTE, ...files }, s => { live = s; });
    (session.app.fileManager as unknown as { getNewFileParent: (from: string) => TFolder }).getNewFileParent = (from) => {
        const path = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '/';
        return Object.assign(new TFolder(), { path, name: path });
    };
    const getSettings = () => ({ ...DEFAULT_SETTINGS });
    const ops = new NoteOps(session.app, session.ops, getSettings, {
        places: new NotePlaces(session.app, getSettings),
        getTask: (id) => session.index.getTask(id),
        timers: () => null,
    });
    const row = session.index.getTasks().find(one => one.content === 'Row')!;
    const preview = (await ops.previewSend([row.id]))!;

    const vault = session.app.vault as unknown as { read: (file: TFile) => Promise<string> };
    const read = vault.read.bind(vault);
    const held: (() => void)[] = [];
    let hold = false;
    let failing = 0;
    vault.read = (file) => {
        const reading = () => {
            if (failing === 0) return read(file);
            failing--;
            return Promise.reject(new Error('unreadable'));
        };
        return hold ? new Promise<void>(go => { held.push(go); }).then(reading) : reading();
    };

    const said: (readonly FormIssue<never>[])[] = [];
    const host: MoveHost = {
        say: (issues) => { said.push(issues); },
        refuse: () => { },
        drafted: vi.fn(),
        placed: vi.fn(),
        underWay: vi.fn(),
        showDraft: vi.fn(),
        submit: vi.fn(),
        leave: vi.fn(),
        close: vi.fn(),
        putTyped: () => true,
        sourceChanged: vi.fn(),
        edited: vi.fn(),
    };
    const move = new RowMove(preview, 'here', { settings: DEFAULT_SETTINGS, unit: '    ', ops, host });
    const place = opts.listen ? new MovePlace(move, vaultChanges(session.app.vault)) : new MovePlace(move);
    const drawn = place.drawn;
    await settle();

    const last = () => drawn[drawn.length - 1];
    const of = (at: 'note' | 'heading') => last().issues.filter(issue => issue.at === at).map(issue => [issue.tone, issue.text]);
    return {
        move, ops, host, session, contents,
        phase: () => last().phase,
        /** How many times what the move says was drawn. */
        draws: () => drawn.length,
        /** The fields hold `ask` now, as typed in. */
        change: async (ask: DestinationAsk) => { place.change(ask); await settle(); },
        /** The fields hold `ask` now, the read of it not answered yet. */
        changeNow: (ask: DestinationAsk) => { place.change(ask); },
        holdReads: () => { hold = true; },
        release: async () => { hold = false; held.splice(0).forEach(go => go()); await settle(); },
        failReads: (count: number) => { failing = count; },
        note: () => of('note'),
        heading: () => of('heading'),
        headings: () => last().headings,
        form: () => said[said.length - 1].map(issue => [issue.tone, issue.text]),
    };
}

describe('what is said of where the row goes', () => {
    it('a note there is: a warning under the note, and under the heading where in it the row goes', async () => {
        const m = await open({ 'Plan.md': ['# Tasks', '- [ ] One', '# Later', ''] });
        await m.change(typed('Plan'));
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Plan.md' })]]);
        expect(m.heading()).toEqual([['warning', t(SIDE, { heading: 'Tasks' })]]);
        expect(m.headings()).toEqual(['Tasks', 'Later']);
        expect(m.form()).toEqual([]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('a heading a note there does not have: made at the note\'s end, a warning', async () => {
        const m = await open({ 'Plan.md': ['# Later', ''] });
        await m.change(typed('Plan'));
        expect(m.heading()).toEqual([['warning', t('modal.send.toMade', { heading: 'Tasks' })]]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('the note\'s end of a note there is', async () => {
        const m = await open({ 'Plan.md': ['# Later', ''] });
        await m.change(typed('Plan', ''));
        expect(m.heading()).toEqual([['warning', t('modal.send.toNoteEnd')]]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('a new note by a name: in the folder of the row\'s note, with its heading made, no heading offered', async () => {
        const m = await open();
        await m.change(typed('Fresh'));
        expect(m.note()).toEqual([['warning', t('modal.destination.noteNewByName', { note: 'Projects/Fresh.md' })]]);
        expect(m.heading()).toEqual([['info', t('modal.send.toNew', { heading: 'Tasks' })]]);
        expect(m.headings()).toEqual([]);
        expect(m.form()).toEqual([]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('a new note at a path, in a folder made with it, its namesakes said', async () => {
        const m = await open({ 'Old/Fresh.md': ['# Tasks', ''] });
        await m.change(typed('Box/Fresh', ''));
        expect(m.note()).toEqual([
            ['warning', t('modal.destination.noteNew', { note: 'Box/Fresh.md' })],
            ['warning', t('modal.destination.noteFolderMade', { folder: 'Box' })],
            ['warning', t('modal.destination.namesakes', { notes: 'Old/Fresh.md' })],
        ]);
        expect(m.heading()).toEqual([['info', t('modal.send.toNewEnd')]]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('more than one heading by the name: an error under the heading, no move', async () => {
        const m = await open({ 'Plan.md': ['# Tasks', '# Tasks', ''] });
        await m.change(typed('Plan'));
        expect(m.heading()).toEqual([['error', t('modal.send.headings', { note: 'Plan.md', heading: 'Tasks', count: '2' })]]);
        expect(m.move.canWrite()).toBe(false);
    });

    it('a note the views do not read: said above [Move], which may be pressed', async () => {
        const m = await open({ 'Plan.md': ['---', 'tv-ignore: true', '---', '# Tasks', ''] });
        await m.change(typed('Plan'));
        expect(m.form()).toEqual([['warning', t('modal.send.ignored', { note: 'Plan.md' })]]);
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Plan.md' })]]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('the note field empty: an error under the note, no move', async () => {
        const m = await open();
        await m.change(typed(''));
        expect(m.note()).toEqual([['error', t('modal.destination.nameEmpty')]]);
        expect(m.heading()).toEqual([]);
        expect(m.move.canWrite()).toBe(false);
    });

    it('a name no note can have: an error under the note, no move', async () => {
        const m = await open();
        await m.change(typed('a?b'));
        expect(m.note()).toEqual([['error', t('modal.destination.nameChars', { chars: '?' })]]);
        expect(m.move.canWrite()).toBe(false);
    });

    it('more than one note by the name: an error under the note, no move', async () => {
        const m = await open({ 'A/Plan.md': ['# Tasks', ''], 'B/Plan.md': ['# Tasks', ''] });
        await m.change(typed('Plan'));
        expect(m.note()).toHaveLength(1);
        expect(m.note()[0][0]).toBe('error');
        expect(m.note()[0][1]).toContain('A/Plan.md');
        expect(m.move.canWrite()).toBe(false);
    });

    it('another heading of the row\'s own note: info, under the note and the heading', async () => {
        const m = await open();
        await m.change({ note: { text: 'note', picked: FILE }, heading: 'Done' });
        expect(m.note()).toEqual([['info', t('modal.send.noteSame', { note: FILE })]]);
        expect(m.heading()).toEqual([['info', t(SIDE === 'modal.send.toEnd' ? 'modal.send.withinEnd' : 'modal.send.withinHead', { heading: 'Done' })]]);
        expect(m.move.canWrite()).toBe(true);
    });

    it('where the row stands: said under the note, no move', async () => {
        const m = await open();
        expect(m.note()).toEqual([['info', t('modal.send.samePlace')]]);
        expect(m.heading()).toEqual([]);
        expect(m.move.canWrite()).toBe(false);
    });
});

describe('while what the fields hold is read', () => {
    it('what the last answer said stays, and [Move] is not pressed until the answer comes', async () => {
        const m = await open({ 'Plan.md': ['# Tasks', ''], 'Other.md': ['# Later', ''] });
        await m.change(typed('Plan'));
        expect(m.move.canWrite()).toBe(true);

        m.holdReads();
        m.changeNow(typed('Other'));
        await settle();
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Plan.md' })]]);
        expect(m.headings()).toEqual(['Tasks']);
        expect(m.move.canWrite()).toBe(false);

        await m.release();
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Other.md' })]]);
        expect(m.headings()).toEqual(['Later']);
        expect(m.move.canWrite()).toBe(true);
    });

    it('an answer to fields changed since is not taken: only the last one is', async () => {
        const m = await open({ 'Plan.md': ['# Tasks', ''], 'Other.md': ['# Later', ''] });
        m.holdReads();
        m.changeNow(typed('Plan'));
        m.changeNow(typed('Other'));
        await m.release();
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Other.md' })]]);
        expect(m.move.canWrite()).toBe(true);
    });
});

describe('a note that could not be read', () => {
    it('is said above [Move], what the last answer said under the fields and its headings kept, and no move is asked', async () => {
        const m = await open({ 'Plan.md': ['# Tasks', ''], 'Other.md': ['# Later', ''] });
        await m.change(typed('Plan'));
        m.failReads(1);
        await m.change(typed('Other'));
        expect(m.form()).toEqual([['error', t('modal.newTask.unread')]]);
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Plan.md' })]]);
        expect(m.headings()).toEqual(['Tasks']);
        expect(m.move.canWrite()).toBe(false);

        await m.change(typed('Other'));
        expect(m.form()).toEqual([]);
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Other.md' })]]);
        expect(m.move.canWrite()).toBe(true);
    });
});

describe('read again as the vault tells of a change', () => {
    it('a new note made outside: read again as the note there is', async () => {
        const m = await open({}, { listen: true });
        await m.change(typed('Fresh'));
        expect(m.note()).toEqual([['warning', t('modal.destination.noteNewByName', { note: 'Projects/Fresh.md' })]]);

        await m.session.app.vault.create('Projects/Fresh.md', '# Later\n# Tasks\n');
        await settle();
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Projects/Fresh.md' })]]);
        expect(m.heading()).toEqual([['warning', t(SIDE, { heading: 'Tasks' })]]);
        expect(m.headings()).toEqual(['Later', 'Tasks']);
        expect(m.move.canWrite()).toBe(true);
    });

    it('takes no answer while the move is under way, its own write read again meanwhile; a move not made reads the note again', async () => {
        const m = await open({}, { listen: true });
        await m.change(typed('Fresh'));
        let finish: (result: SendResult) => void = () => { };
        const placed = vi.mocked(m.host.placed).mock.calls.length;
        vi.spyOn(m.ops, 'send').mockImplementationOnce(async () => {
            await m.session.app.vault.create('Projects/Fresh.md', '# Tasks\n');
            return new Promise<SendResult>(resolve => { finish = resolve; });
        });
        const draws = m.draws();
        m.move.write();
        await settle();

        expect(m.phase()).toBe('sending');
        expect(m.note()).toEqual([['warning', t('modal.destination.noteNewByName', { note: 'Projects/Fresh.md' })]]);
        expect(vi.mocked(m.host.placed).mock.calls.length).toBe(placed);
        // Drawn once, as sending: the fields read as the write changes the note are not told the send.
        expect(m.draws()).toBe(draws + 1);

        finish({ kind: 'not-done', why: 'not moved' });
        await settle();
        expect(m.phase()).toBe('open');
        expect(m.note()).toEqual([['warning', t('modal.destination.noteExisting', { note: 'Projects/Fresh.md' })]]);
        expect(vi.mocked(m.host.placed).mock.calls.length).toBe(placed + 1);
        expect(m.move.canWrite()).toBe(true);
    });
});
