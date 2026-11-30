import type { Task } from '../../types';
import { RowDraft, type RowDraftRefusal } from '../../services/data/RowDraft';
import type { DraftGiven } from '../../services/data/TaskDraft';
import { logWarn } from '../../log/log';
import { MovePlans, type MoveChoice, type MoveKey, type MovePlace, type MovePlan, type MoveShown, type MoveStep } from './MovePlan';

/** What a fill for a place did: filled the draft, waits until the source goes back, was refused by the draft, or failed. */
export type FillAnswer = 'filled' | 'waits' | 'refused' | 'failed';

/** What a fill says of itself. */
export interface DraftFillDeps {
    /** Why the draft refused a change, as its host says it. */
    refusal(refused: RowDraftRefusal): string;
    /** Who fills, as the log names it. */
    readonly name: string;
}

/**
 * A draft of a row filled for each place it is put in as a plan of a move
 * says (`MovePlan`), and the same draft as the plan alone fills it, with
 * nothing the user changed: what a change to lose is told by. A move of a
 * row fills its draft so (`RowMove`), and so does the hub on a task not
 * written yet that was given values a place may give already (`DraftHost`):
 * a task made is a move of a row with those values from above to where it
 * is made.
 *
 * - The plan reads the draft each time the draft changes (`drafted`): what
 *   the user wrote is kept, and the plan fills nothing over it.
 * - A fill that would change the draft while the source is open on it does
 *   not (`'waits'`): the source's text is taken in on the mark it opened on,
 *   which a fill would end. The place is read again, and filled for, once
 *   the source goes back (`resumes`).
 * - A fill the draft refuses (a property's lines it finds wrong) leaves the
 *   draft and the plan as they were, and keeps why (`refused`) until a fill
 *   is taken or the place named is none; the place is read again once the
 *   source, where the lines are mended, goes back.
 * - A fill that throws leaves them as they were, and is written to the log.
 */
export class DraftFill {
    private plan: MovePlan;
    /** The draft as the plan alone fills it: the draft as it opened, filled for each place the draft is. */
    private readonly untouched: { draft: RowDraft; plan: MovePlan };
    /** The draft was not filled for the last place: the place is to be read again once the source goes back. */
    private unfilled = false;
    /** Why the draft refused the fill for the last place; null while none was refused. */
    private why: string | null = null;

    /**
     * @param draft the draft the plan fills.
     * @param untouched a draft as `draft` is now, which nothing but the plan changes.
     * @param plan the plan of the move, started of the rows as they stand.
     */
    constructor(private readonly draft: RowDraft, untouched: RowDraft, plan: MovePlan, private readonly deps: DraftFillDeps) {
        this.plan = plan;
        this.untouched = { draft: untouched, plan };
    }

    /**
     * The fill of `draft`, a task not written yet, given `given` as values
     * a place may give already: a move of a row that inherited them, the
     * plan comparing their keys alone, put first where nothing is given
     * (the hub not yet told where the task goes), so the draft writes them
     * all as its own. Each place it is put in from then on takes out what
     * the place gives the same of, and writes back what it does not.
     * `untouched` is a draft as `draft` is now.
     */
    static given(draft: RowDraft, untouched: RowDraft, given: DraftGiven, deps: DraftFillDeps): DraftFill {
        const saved = new Map([...draft.byLine()].map(([at, task]): [number, Task] => [at, at === 0 ? { ...task, cascadeContext: given } : task]));
        const fill = new DraftFill(draft, untouched, MovePlans.start(saved, MovePlans.keysOf(given)), deps);
        const answer = fill.fill({ inheritance: { inherits: {} } }, false, 'no place');
        if (answer !== 'filled') logWarn(`[${deps.name}] the given values were not written: ${answer}`);
        return fill;
    }

    /** `updates`, a change of the row, with the custom properties it puts in in the order the plan keeps (`MovePlans.ordered`). */
    ordered(updates: Partial<Task>): Partial<Task> {
        return MovePlans.ordered(this.plan, this.draft.byLine(), updates);
    }

    /** The draft changed (a field, the source): the plan reads it. */
    drafted(): void {
        this.plan = MovePlans.drafted(this.plan, this.draft.byLine());
    }

    /** The rows of the row's keys at the plan's place, as the draft holds them (`MovePlans.shown`). */
    rows(): MoveShown {
        return MovePlans.shown(this.plan, this.draft.byLine());
    }

    /**
     * Set the choice of `key`, or of every key that is a row (`'all'`),
     * putting what the plan answers into the draft, all of it or none: the
     * draft's refusal, the plan as it was; null where it was taken.
     */
    choose(key: MoveKey | 'all', choice: MoveChoice): RowDraftRefusal | null {
        const step = key === 'all'
            ? MovePlans.chooseAll(this.plan, this.draft.byLine(), choice)
            : MovePlans.choose(this.plan, this.draft.byLine(), key, choice);
        const taken = takeStep(this.draft, this.plan, step);
        if (taken.refused) return taken.refused;
        this.plan = taken.plan;
        return null;
    }

    /**
     * Fill the draft for `place`, and then the draft as the plan alone has
     * it; `sourceOpen`, whether the source is open on the draft, and
     * `where`, the place as the log names it. See {@link FillAnswer}.
     */
    fill(place: MovePlace, sourceOpen: boolean, where: string): FillAnswer {
        try {
            const step = MovePlans.moved(this.plan, this.draft.byLine(), place);
            if (step.updates && sourceOpen) {
                this.unfilled = true;
                return 'waits';
            }
            const taken = takeStep(this.draft, this.plan, step);
            if (taken.refused) {
                this.unfilled = true;
                this.why = this.deps.refusal(taken.refused);
                return 'refused';
            }
            this.plan = taken.plan;
            this.unfilled = false;
            this.why = null;
        } catch (e) {
            logWarn(`[${this.deps.name}] the draft could not be filled for ${where}: ${e instanceof Error ? e.message : String(e)}`);
            this.why = null;
            return 'failed';
        }
        this.fillUntouched(place);
        return 'filled';
    }

    /**
     * Fill the draft as the plan alone has it for `place`, once the draft
     * is: filled before it, a fill the draft refuses or throws on would
     * leave this one filled for a place the draft is not. One refused or
     * thrown here leaves it as it was, the one thrown written to the log: a
     * change to lose may then be told where there is none.
     */
    private fillUntouched(place: MovePlace): void {
        const { draft, plan } = this.untouched;
        try {
            this.untouched.plan = takeStep(draft, plan, MovePlans.moved(plan, draft.byLine(), place)).plan;
        } catch (e) {
            logWarn(`[${this.deps.name}] the draft as the move alone has it could not be filled: ${e instanceof Error ? e.message : String(e)}`);
        }
    }

    /** The place answered names none: why a fill was refused is of a place no longer named. */
    placeNone(): void {
        this.why = null;
    }

    /** Why the draft refused the fill for the last place; null while it took it. */
    refused(): string | null {
        return this.why;
    }

    /** Whether the draft is filled for the last place answered: not while a fill waits for the source, nor where the draft refused it. */
    ready(): boolean {
        return !this.unfilled && this.why === null;
    }

    /** The source went back: whether the place is to be read again, a fill having waited or been refused. */
    resumes(): boolean {
        if (!this.unfilled) return false;
        this.unfilled = false;
        return true;
    }

    /** Whether the draft is other than the plan alone has filled it: the user changed it. */
    changed(): boolean {
        return !sameLines(this.draft.subtree(), this.untouched.draft.subtree());
    }
}

/**
 * Put `step`, a step of `plan`, into `draft`, all of it or none: the plan
 * reading the draft as the step leaves it; refused, the draft and `plan` as
 * they were. The step's plan reads the draft's rows as its changes would
 * leave them, so a draft that took none is not read against it: the
 * difference would be read as the fields emptied.
 */
function takeStep(draft: RowDraft, plan: MovePlan, step: MoveStep): { plan: MovePlan; refused: RowDraftRefusal | null } {
    const refused = step.updates ? draft.applyRows(step.updates) : null;
    return refused ? { plan, refused } : { plan: MovePlans.drafted(step.plan, draft.byLine()), refused: null };
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((line, i) => line === b[i]);
}
