/**
 * "Create new task" opened on a task made to be shown by what a part of a
 * view shows: a list's "+", and a board's column's. Each reads what the
 * fields of a task it shows may hold (`FilterSeed`) as it reads its tasks,
 * and hands it here with the filter the task is warned of while it does
 * not meet it.
 */

import type { PluginContext } from '../../PluginContext';
import type { DraftWants } from '../../services/data/TaskDraft';
import { decidedSeed, type FilterSeed } from '../../services/filter/FilterSeed';

/**
 * Open "Create new task" on a task whose fields may hold what `seed` lets
 * them: the values it lets a field hold one of alone as the task's, those a
 * note may give compared with what the note gives as the task is put in it
 * (`decidedSeed`), and the note it names one of, under the settings'
 * heading, else none, for the user to choose. A task that would not meet
 * `wants` is warned of; with none, nothing is.
 */
export function createToMeet(plugin: PluginContext, seed: FilterSeed, wants: DraftWants | undefined): void {
    const { seed: own, given, notePath } = decidedSeed(seed);
    const place = notePath === null ? null : plugin.getCreatePlaces().inNote(notePath);
    plugin.openDraftHub(place, own, { given, ...(wants && { wants }) });
}
