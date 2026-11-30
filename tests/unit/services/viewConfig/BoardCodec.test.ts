import { describe, it, expect } from 'vitest';
import { F } from '../../../../src/services/viewConfig';
import type { BoardConfig } from '../../../../src/types';

const field = F.board('board');

/** What `field.parse` reads of `raw`, and the issues it tells. */
function read(raw: unknown): { board: BoardConfig | undefined; issues: string[] } {
    const issues: string[] = [];
    return { board: field.parse(raw, text => issues.push(text)), issues };
}

const full: BoardConfig = {
    field: { kind: 'status' },
    columns: [
        { value: ' ' },
        { value: '/', hidden: true },
        { value: 'x', sortState: { rules: [{ property: 'due', direction: 'desc' }] } },
    ],
    other: { hidden: true, sortState: { rules: [{ property: 'content', direction: 'asc' }] } },
    showValueName: true,
};

describe('F.board', () => {
    describe('round trip', () => {
        it('reads back what it writes', () => {
            expect(field.parse(field.serialize(full))).toEqual(full);
        });

        it('reads back what it puts in a URI', () => {
            expect(field.fromUriParam!(field.toUriParam!(full)!)).toEqual(full);
        });

        it('writes a column without a look as its value alone, and a board without names as false', () => {
            const plain: BoardConfig = { field: { kind: 'status' }, columns: [{ value: ' ' }], other: {}, showValueName: false };
            expect(field.serialize(plain)).toEqual({ field: { kind: 'status' }, columns: [{ value: ' ' }], other: {}, showValueName: false });
        });

        it('writes no board for none', () => {
            expect(field.serialize(undefined)).toBeUndefined();
        });
    });

    describe('reading', () => {
        it('reads a board with no columns, no other column and no names', () => {
            expect(read({ field: { kind: 'status' } })).toEqual({
                board: { field: { kind: 'status' }, columns: [], other: {}, showValueName: false },
                issues: [],
            });
        });

        it('does not read a board whose field is of a kind not known, and says so', () => {
            expect(read({ field: { kind: 'color' }, columns: [{ value: 'red' }] })).toEqual({
                board: undefined,
                issues: ['field: kind "color" is not known'],
            });
        });

        it('does not read a board with no field, and says so', () => {
            expect(read({ columns: [{ value: ' ' }] })).toEqual({ board: undefined, issues: ['field: missing'] });
        });

        it('does not read what is no object', () => {
            expect(read([{ field: { kind: 'status' } }])).toEqual({ board: undefined, issues: [] });
            expect(read('status')).toEqual({ board: undefined, issues: [] });
        });

        it('skips a column a column before it has, and says so', () => {
            const { board, issues } = read({ field: { kind: 'status' }, columns: [{ value: ' ' }, { value: 'x' }, { value: ' ', hidden: true }] });
            expect(board?.columns).toEqual([{ value: ' ' }, { value: 'x' }]);
            expect(issues).toEqual(['columns[2]: " " is a column already']);
        });

        it('skips a column whose value is no status, and says so', () => {
            const { board, issues } = read({ field: { kind: 'status' }, columns: [{ value: '' }, { value: 'ab' }, { value: 3 }, {}, { value: '/' }] });
            expect(board?.columns).toEqual([{ value: '/' }]);
            expect(issues).toEqual([
                'columns[0]: "" is not a value of status',
                'columns[1]: "ab" is not a value of status',
                'columns[2]: 3 is not a value of status',
                'columns[3]: no value is not a value of status',
            ]);
        });

        it('reads a sort as a list reads it, and tells what it dropped', () => {
            const { board, issues } = read({
                field: { kind: 'status' },
                columns: [{ value: 'x', sortState: { rules: [{ property: 'due', direction: 'up' }, { property: 'file', direction: 'desc' }] } }],
                other: { sortState: { rules: [{ property: 'nope', direction: 'asc' }] } },
            });
            expect(board?.columns[0].sortState).toEqual({ rules: [{ property: 'file', direction: 'desc' }] });
            expect(board?.other.sortState).toEqual({ rules: [] });
            expect(issues).toEqual([
                'column "x" sort rules[0]: Invalid sort direction: up. Use asc or desc',
                expect.stringMatching(/^other column sort rules\[0\]: /),
            ]);
        });

        it('reads only true as hidden and as showing the names', () => {
            const { board } = read({ field: { kind: 'status' }, columns: [{ value: ' ', hidden: 'yes' }], other: { hidden: 1 }, showValueName: 'true' });
            expect(board).toEqual({ field: { kind: 'status' }, columns: [{ value: ' ' }], other: {}, showValueName: false });
        });
    });
});
