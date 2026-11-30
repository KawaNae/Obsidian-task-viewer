import type { DisplayTask } from '../../types';
import type { FilterContext } from './FilterContext';
import type { FilterCondition, FilterItem, FilterState } from './FilterTypes';
import { isFilterCondition } from './FilterTypes';
import { compileCondition } from './FilterExpr';
import { TaskFilterEngine } from './TaskFilterEngine';

/**
 * What of a filter a task does not meet: a condition it fails, with where
 * it stands in the filter (`at`, its index in each group down to it, the
 * same for it whatever else is met), or a choice (an `or` group) none of
 * whose branches it meets, each branch the conditions of it the task
 * fails, all of them to be met.
 */
export type Unmet =
    | { readonly kind: 'condition'; readonly condition: FilterCondition; readonly at: readonly number[] }
    | { readonly kind: 'anyOf'; readonly branches: readonly (readonly Unmet[])[] };

/**
 * What of `filter` the task does not meet, as the views evaluate it: none
 * when it meets it. The filter is walked as it is saved, and each condition
 * evaluated as it is compiled (`compileCondition`), so the answer is the
 * engine's on the whole filter (`compileFilter`):
 *
 * - an `and` group is unmet in each of its items unmet, `and` groups in it
 *   read as part of it;
 * - an `or` group is met by any branch met, and an empty group, of either
 *   logic, constrains nothing; unmet, it is a choice of its branches, an
 *   `or` within it read as more branches of it, and one branch alone is
 *   that branch;
 * - a condition is unmet where its compiled tree fails the task: one whose
 *   value is not chosen yet constrains nothing, and its target and its
 *   negation are its own.
 */
export function unmetOf(task: DisplayTask, filter: FilterState, ctx: FilterContext): Unmet[] {
    return unmetIn(task, filter, ctx, []);
}

function unmetIn(task: DisplayTask, item: FilterItem, ctx: FilterContext, at: readonly number[]): Unmet[] {
    if (isFilterCondition(item)) {
        return TaskFilterEngine.evaluate(task, compileCondition(item), ctx) ? [] : [{ kind: 'condition', condition: item, at }];
    }
    if (item.logic === 'and') return item.filters.flatMap((child, i) => unmetIn(task, child, ctx, [...at, i]));
    if (item.filters.length === 0) return [];
    const branches: (readonly Unmet[])[] = [];
    for (const [i, child] of item.filters.entries()) {
        const unmet = unmetIn(task, child, ctx, [...at, i]);
        if (unmet.length === 0) return [];
        if (unmet.length === 1 && unmet[0].kind === 'anyOf') branches.push(...unmet[0].branches);
        else branches.push(unmet);
    }
    return branches.length === 1 ? [...branches[0]] : [{ kind: 'anyOf', branches }];
}
