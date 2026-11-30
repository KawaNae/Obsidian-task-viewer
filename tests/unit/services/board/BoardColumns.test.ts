import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, type BoardConfig, type StatusDefinition, type TaskViewerSettings } from '../../../../src/types';
import { boardLanes, boardTopRight, laneKey, resolveBoard, withLook, withoutColumn } from '../../../../src/services/board/BoardColumns';
import { composeTopRight, topRightText } from '../../../../src/views/taskcard/TopRightFieldResolver';
import { NO_TASK_LOOKUP, toDisplayTask } from '../../../../src/services/display/DisplayTaskConverter';
import { boardFieldDef } from '../../../../src/services/board/BoardFields';
import type { FilterState } from '../../../../src/services/filter/FilterTypes';
import { cond, evaluateFilter } from '../../helpers/filterContext';
import { makeTask } from '../../helpers/makeTask';

function settingsWith(statusDefinitions: StatusDefinition[]): TaskViewerSettings {
    return { ...DEFAULT_SETTINGS, statusDefinitions };
}

const def = (char: string, label = char): StatusDefinition => ({ char, label, isComplete: false });

function board(values: string[], patch: Partial<BoardConfig> = {}): BoardConfig {
    return { field: { kind: 'status' }, columns: values.map(value => ({ value })), other: {}, showValueName: false, ...patch };
}

describe('resolveBoard', () => {
    it('with none stored, makes a column of each of the first three statuses the settings name', () => {
        expect(resolveBoard(undefined, DEFAULT_SETTINGS)).toEqual(board([' ', '/', 'x']));
    });

    it('with fewer than three statuses, makes a column of each', () => {
        expect(resolveBoard(undefined, settingsWith([def(' '), def('x')])).columns).toEqual([{ value: ' ' }, { value: 'x' }]);
    });

    it('skips a status with no character, and one named twice', () => {
        const settings = settingsWith([def(''), def(' '), def(' ', 'Again'), def('/'), def('x'), def('-')]);
        expect(resolveBoard(undefined, settings).columns.map(c => c.value)).toEqual([' ', '/', 'x']);
    });

    it('follows the settings while none is stored', () => {
        expect(resolveBoard(undefined, settingsWith([def('?'), def('>')])).columns.map(c => c.value)).toEqual(['?', '>']);
    });

    it('gives a stored board as it is, a value the settings no longer name kept', () => {
        const stored = board(['/', '~'], { other: { hidden: true }, showValueName: true });
        expect(resolveBoard(stored, settingsWith([def(' ')]))).toBe(stored);
    });
});

describe('the name of a status', () => {
    const status = boardFieldDef({ kind: 'status' });

    it('is its label in the settings', () => {
        expect(status.name('/', DEFAULT_SETTINGS)).toBe('Doing');
    });

    it('is its character in brackets when the settings name it no more', () => {
        expect(status.name('~', DEFAULT_SETTINGS)).toBe('[~]');
    });
});

describe('boardLanes', () => {
    const tasks = {
        todo: makeTask({ id: 'todo', statusChar: ' ' }),
        doing: makeTask({ id: 'doing', statusChar: '/' }),
        done: makeTask({ id: 'done', statusChar: 'x' }),
        asked: makeTask({ id: 'asked', statusChar: '?', tags: ['work'] }),
    };
    const all = Object.values(tasks);

    /** The tasks of each lane shown, by its key. */
    function split(b: BoardConfig, filter?: FilterState): Record<string, string[]> {
        return Object.fromEntries(boardLanes(b, filter).map(lane =>
            [lane.key, all.filter(t => evaluateFilter(t, lane.query.filter)).map(t => t.id)]));
    }

    it('puts a task in the column of its status, and one of a status no column has in the other column, last', () => {
        expect(split(board([' ', '/', 'x']))).toEqual({
            'value: ': ['todo'], 'value:/': ['doing'], 'value:x': ['done'], other: ['asked'],
        });
    });

    it("leaves a hidden column out, and its tasks out of the other column too", () => {
        const b = withLook(board([' ', '/', 'x']), { kind: 'value', value: '/' }, { hidden: true });
        expect(split(b)).toEqual({ 'value: ': ['todo'], 'value:x': ['done'], other: ['asked'] });
    });

    it('leaves the other column out when it is hidden', () => {
        const b = withLook(board([' ']), { kind: 'other' }, { hidden: true });
        expect(boardLanes(b, undefined).map(l => l.key)).toEqual(['value: ']);
    });

    it('puts every task in the other column when there is no column', () => {
        expect(split(board([]))).toEqual({ other: ['todo', 'doing', 'done', 'asked'] });
    });

    it("narrows each column by the board's filter", () => {
        const filter: FilterState = { filters: [cond('tag', 'includes', ['work'])], logic: 'and' };
        expect(split(board([' ', '?']), filter)).toEqual({ 'value: ': [], 'value:?': ['asked'], other: [] });
    });

    it("asks a column's tasks in the column's order", () => {
        const sortState = { rules: [{ property: 'content', direction: 'desc' }] } as const;
        const b = withLook(board([' ']), { kind: 'value', value: ' ' }, { sortState });
        expect(boardLanes(b, undefined)[0].query.sort).toBe(sortState);
        expect(boardLanes(b, undefined)[1].query.sort).toBeUndefined();
    });

    it('a column taken out sends its tasks to the other column', () => {
        expect(split(withoutColumn(board([' ', '/']), '/'))).toEqual({ 'value: ': ['todo'], other: ['doing', 'done', 'asked'] });
    });
});

describe("a card's top right on a board", () => {
    const doing = toDisplayTask(makeTask({ statusChar: '/' }), 0, NO_TASK_LOOKUP);

    it("says the task's status when the board names its values", () => {
        const config = boardTopRight(board([' ', '/'], { showValueName: true }));
        expect(config && topRightText(composeTopRight(doing, config, DEFAULT_SETTINGS))).toBe('Doing');
    });

    it('says nothing when the board does not', () => {
        expect(boardTopRight(board([' ', '/']))).toBeUndefined();
    });
});

describe('withLook', () => {
    it('takes a key set to undefined out', () => {
        const b = withLook(board([' ']), { kind: 'value', value: ' ' }, { hidden: true });
        expect(withLook(b, { kind: 'value', value: ' ' }, { hidden: undefined }).columns[0]).toEqual({ value: ' ' });
    });

    it('changes nothing of the board it is handed', () => {
        const b = board([' ']);
        withLook(b, { kind: 'other' }, { hidden: true });
        expect(b.other).toEqual({});
    });
});

describe('laneKey', () => {
    it('tells the other column from a column of the value "other"', () => {
        expect(laneKey({ kind: 'other' })).not.toBe(laneKey({ kind: 'value', value: 'other' }));
    });
});
