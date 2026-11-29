import { Outline } from '../parsing/utils/Outline';
import { Block, type PlacedLine } from './utils/Placement';

/**
 * A row a write puts in a note: its line, and the lines under it, its
 * property lines among them. What every write that adds a row is handed
 * (`Operations.putInNote`, `insertLine`, `putInDailyNote`, the `insert`
 * op); a row with no `children` is its line alone.
 *
 * The line is read with no indentation. The children stand as they would
 * under it there: one level of the note's indentation under it
 * (`ObsidianConfig.indentUnit`), as a draft of the row writes them
 * (`RowDraft.replacement`).
 */
export interface NewRow {
    line: string;
    children?: readonly string[];
}

/**
 * The lines `row` puts in, as one block: its line, and its children under
 * it, each read as it reads under the line (`Block.read`). Put as one
 * block, the row and its children are written together, and each reads as
 * the row's: a line put by itself below a row put in the same write would
 * be one the row takes in from past its block, which the write's check
 * refuses (`checkWrite`). The put writes the block at the spot's
 * indentation (`Block.at`), the children as far past the row as they stand.
 */
export function rowBlock(row: NewRow): PlacedLine[] {
    return Block.read([Outline.dedent(row.line), ...(row.children ?? [])]);
}
