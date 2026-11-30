import { TaskApiError } from './TaskApiTypes';
import { exportableShortNames } from '../views/ViewDescriptors';
import type { NumberRange } from '../utils/values/NumberValues';
import { SETTINGS_SCHEMA } from '../settings/SettingsSchema';
import type {
    ListParams, TodayParams, GetParams, CreateParams, UpdateParams, DeleteParams,
    DuplicateParams, TasksForDateRangeParams,
    CategorizedTasksForDateRangeParams, InsertChildTaskParams,
    SimpleFilterParams, FilterSourceParams,
} from './TaskApiTypes';

/**
 * Single source of truth for the CLI/API parameter *surface* (keys, required
 * flags, CLI exposure). Consumed by:
 *   - assertParams() — strict unknown-key / required validation on the API
 *   - the CLI registrar — flag declarations and unknown-flag validation
 *   - the references (`api/Reference`) — generated parameter and flag tables
 *
 * Deliberately NOT a conversion framework: handlers keep their hand-written
 * CliData → params parsing. Only keys, required-ness, a whole number's
 * range, and one-line descriptions live here.
 *
 * The `satisfies ParamMap<XxxParams>` bindings tie each schema to its API
 * param type at compile time: a key added to or removed from the type
 * without updating the schema (or vice versa) is a compile error.
 */

export interface ParamSpec {
    required?: true;
    /**
     * 'hidden' = API-only parameter (not exposed as a CLI flag). An object
     * = the flag's placeholder or description where the CLI writes or
     * defaults it otherwise than the API (`limit`'s `all`).
     */
    cli?: 'hidden' | { readonly value?: string; readonly description?: string };
    /** CLI help placeholder, e.g. '<date|preset>'. Omit for boolean/hidden params. */
    value?: string;
    /** Boolean flag: no value on the CLI, boolean in the API. */
    boolean?: true;
    /**
     * A whole number, within this range. The API checks its number against
     * it (`IntValue.check`) and the CLI reads its flag's text against it
     * (`IntInput.read`), so both take the same numbers.
     */
    int?: NumberRange;
    description: string;
}

type ParamMap<P> = { [K in keyof Required<P>]: ParamSpec };

// ── Operation schemas ──

/**
 * The page size every listing takes: a whole number of 0 or more (0 counts
 * only), or no limit — `Infinity` in the API, `all` on the CLI, whose
 * default also hangs on the output format.
 */
export const LIMIT_PARAM = {
    value: '<number>',
    int: { min: 0 },
    description: 'Max results (default: 100; 0=count only; Infinity=no limit)',
    cli: {
        value: '<number|all>',
        description: 'Max results (default: 100 for json, all for tsv/jsonl; 0=count only; all=no limit)',
    },
} as const satisfies ParamSpec;

/**
 * The visual day boundary of one query, in the range the setting takes
 * (`SETTINGS_SCHEMA.startHour`): the setting's when absent.
 */
export const START_HOUR_PARAM = {
    value: '<0-23>',
    int: SETTINGS_SCHEMA.startHour.range,
    description: 'Visual day boundary for this call (default: the setting)',
} as const satisfies ParamSpec;

/** How a listing is sorted. */
export const SORT_PARAM = {
    value: '<prop[:dir],..>',
    description: 'Sort (e.g. startDate:asc,due:desc)',
} as const satisfies ParamSpec;

/** The simple per-field filters `list` and the date-range family share (`SimpleFilterParams`). */
export const SIMPLE_FILTER_SCHEMA = {
    file:     { value: '<path>',          description: 'Filter by file path' },
    status:   { value: '<chars>',         description: 'Filter by status char(s), comma-separated ("none" or a space for a task not done)' },
    tag:      { value: '<tags>',          description: 'Filter by tag(s), comma-separated' },
    content:  { value: '<text>',          description: 'Filter by content (contains)' },
    due:      { value: '<date|preset>',   description: 'Due date equals' },
    leaf:     { boolean: true,            description: 'Only leaf tasks (no children)' },
    property: { value: '<key:value>',     description: 'Filter by custom property: the value contains the text, as a property condition\'s contains (e.g. "優先度:高")' },
    color:    { value: '<colors>',        description: 'Filter by color(s), comma-separated' },
    type:     { value: '<types>',         description: 'Filter by task notation (taskviewer, tasks, dayplanner)' },
    root:     { boolean: true,            description: 'Only root tasks (no parent)' },
} as const satisfies ParamMap<SimpleFilterParams>;

/** A query's FilterStates (`FilterSourceParams`), taken together with the rest. */
export const FILTER_SOURCE_SCHEMA = {
    filter:     { cli: 'hidden',     description: 'FilterState object (API only), ANDed with the other params' },
    filterFile: { value: '<path>',   description: 'FilterState JSON (.json) or view template (.md), ANDed with the other flags' },
    list:       { value: '<name>',   description: 'Pinned list name (for .md templates with lists)' },
} as const satisfies ParamMap<FilterSourceParams>;

export const LIST_SCHEMA = {
    ...SIMPLE_FILTER_SCHEMA,
    date:     { value: '<date|preset>',   description: 'Tasks whose span overlaps this day (period overlaps)' },
    from:     { value: '<date|preset>',   description: 'Window start: tasks whose span overlaps from this day on' },
    to:       { value: '<date|preset>',   description: 'Window end: tasks whose span overlaps up to this day' },
    ...FILTER_SOURCE_SCHEMA,
    startHour: START_HOUR_PARAM,
    sort:     SORT_PARAM,
    limit:    LIMIT_PARAM,
} as const satisfies ParamMap<ListParams>;

/** `list`'s params but the window: `today` is `date=today`. */
export const TODAY_SCHEMA = (({ date: _date, from: _from, to: _to, ...rest }) => rest)(LIST_SCHEMA) satisfies ParamMap<TodayParams>;

export const GET_SCHEMA = {
    id: { value: '<taskId>', description: 'Task ID', required: true },
    startHour: START_HOUR_PARAM,
} as const satisfies ParamMap<GetParams>;

export const CREATE_SCHEMA = {
    file:    { value: '<path>',          description: 'Target file path', required: true },
    content: { value: '<text>',          description: 'Task content', required: true },
    start:   { value: '<date|datetime>', description: 'Start date (YYYY-MM-DD or YYYY-MM-DD HH:mm)' },
    end:     { value: '<date|datetime>', description: 'End date/datetime' },
    due:     { value: '<date|datetime>', description: 'Due date, with a time only after it' },
    status:  { value: '<char|none>',     description: 'Status character (default: space; "none" for a task not done)' },
    heading: { value: '<heading>',       description: 'Insert under heading (default: end of file)' },
} as const satisfies ParamMap<CreateParams>;

export const UPDATE_SCHEMA = {
    id:      { value: '<taskId>',             description: 'Task ID', required: true },
    content: { value: '<text>',               description: 'New content' },
    start:   { value: '<date|datetime|none>', description: 'New start date/datetime ("none" to clear)' },
    end:     { value: '<date|datetime|none>', description: 'New end date/datetime ("none" to clear)' },
    due:     { value: '<date|datetime|none>', description: 'New due date, with a time only after it ("none" to clear)' },
    status:  { value: '<char|none>',          description: 'New status character ("none" to uncheck)' },
} as const satisfies ParamMap<UpdateParams>;

export const DELETE_SCHEMA = {
    id: { value: '<taskId>', description: 'Task ID', required: true },
} as const satisfies ParamMap<DeleteParams>;

export const DUPLICATE_SCHEMA = {
    id:        { value: '<taskId>', description: 'Task ID', required: true },
    dayOffset: { value: '<number>', int: {}, description: 'Axis the copies run along: 0 (default) chains them on the clock from the task\'s end; any other whole number shifts the first copy that many days (negative: earlier) and each next one a day later' },
    count:     { value: '<number>', int: { min: 1 }, description: 'Number of copies (default: 1)' },
} as const satisfies ParamMap<DuplicateParams>;

export const TASKS_FOR_DATE_RANGE_SCHEMA = {
    from:     { value: '<date|preset>',   description: 'Window start, as list\'s from', required: true },
    to:       { value: '<date|preset>',   description: 'Window end, as list\'s to', required: true },
    ...SIMPLE_FILTER_SCHEMA,
    ...FILTER_SOURCE_SCHEMA,
    startHour: START_HOUR_PARAM,
    sort:     SORT_PARAM,
    limit:    LIMIT_PARAM,
} as const satisfies ParamMap<TasksForDateRangeParams>;

export const CATEGORIZED_TASKS_FOR_DATE_RANGE_SCHEMA = {
    from:     { value: '<date|preset>',   description: 'Window start, as list\'s from', required: true },
    to:       { value: '<date|preset>',   description: 'Window end, as list\'s to', required: true },
    ...SIMPLE_FILTER_SCHEMA,
    ...FILTER_SOURCE_SCHEMA,
    startHour: START_HOUR_PARAM,
} as const satisfies ParamMap<CategorizedTasksForDateRangeParams>;

export const INSERT_CHILD_TASK_SCHEMA = {
    parentId: { value: '<taskId>', description: 'Parent task ID', required: true },
    content:  { value: '<text>',   description: 'Child task content', required: true },
} as const satisfies ParamMap<InsertChildTaskParams>;

// ── CLI derivation ──

/**
 * CLI-only output-shaping flags. These have no API-param counterpart (the
 * API returns structured data).
 */
export const CLI_OUTPUT_SCHEMA = {
    format:       { value: 'json|tsv|jsonl',   description: 'Output format (default: json)' },
    outputFields: { value: '<key,key,...>',    description: 'Output fields (default: id only). e.g. content,status,startDate' },
} as const satisfies Record<string, ParamSpec>;

/**
 * What a command prints, which names the output flags it takes, and so
 * reads: `formatted` prints tasks in the format asked for (`format` and
 * `output-fields`); `fields` prints the API's result as JSON, the task in
 * it with the fields asked for (`output-fields` alone).
 */
export type CliOutput = 'formatted' | 'fields';

const OUTPUT_FLAGS: Record<CliOutput, readonly (keyof typeof CLI_OUTPUT_SCHEMA)[]> = {
    formatted: ['format', 'outputFields'],
    fields: ['outputFields'],
};

/** The output flags a command printing `output` takes. */
export function outputSchemaOf(output: CliOutput): Record<string, ParamSpec> {
    return Object.fromEntries(OUTPUT_FLAGS[output].map(key => [key, CLI_OUTPUT_SCHEMA[key]]));
}

export const EXPORT_IMAGE_SCHEMA: Record<string, ParamSpec> = {
    view:         { value: `<${exportableShortNames().join('|')}>`, description: 'View type to export' },
    template:     { value: '<name>',           description: 'View template name (infers view type if omitted)' },
    name:         { value: '<text>',           description: 'Custom name for the exported view' },
    anchorDate:   { value: '<YYYY-MM-DD>',     description: 'The day the view looks at, as on opening it on that day in place of today (timeline puts its past days before it; calendar draws its month grid, as Go to date does). Resolved to the view-specific field via schema' },
    width:        { value: '<px>',             description: 'Render width in pixels (default: 1200)' },
    outputFolder: { value: '<path>',           description: 'Output folder (vault-relative or absolute path)' },
    filename:     { value: '<name.png>',       description: 'Output filename (default: {type}_{date}.png)' },
    wait:         { value: '<ms>',             description: 'Settle time after rendering (default: 500)' },
    keepOpen:     { boolean: true,             description: 'Keep the temporary window open after export' },
};

/** Rule, not data: CLI flag name = kebab-case of the API key. */
export function toCliName(apiKey: string): string {
    return apiKey.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
}

export interface CliFlagDecl {
    value?: string;
    description: string;
    required?: boolean;
}

/**
 * Derive the CLI flag declarations for a command from its operation schema.
 * Hidden (API-only) params are skipped; boolean params become value-less
 * flags; multi-word keys become kebab-case.
 */
export function toCliFlags(
    schema: Record<string, ParamSpec>,
    opts: { output?: CliOutput } = {},
): Record<string, CliFlagDecl> {
    const flags: Record<string, CliFlagDecl> = {};
    const add = (source: Record<string, ParamSpec>) => {
        for (const [key, spec] of Object.entries(source)) {
            if (spec.cli === 'hidden') continue;
            const decl: CliFlagDecl = { description: spec.cli?.description ?? spec.description };
            const value = spec.cli?.value ?? spec.value;
            if (!spec.boolean && value) decl.value = value;
            if (spec.required) decl.required = true;
            flags[toCliName(key)] = decl;
        }
    };
    add(schema);
    if (opts.output) add(outputSchemaOf(opts.output));
    return flags;
}

// ── Help rendering ──

/**
 * Render a command's CLI flag table for help output (kebab-case names,
 * derived from the same schema as the flag declarations — cannot drift).
 */
export function renderFlagTable(
    schema: Record<string, ParamSpec>,
    opts: { output?: CliOutput } = {},
): string {
    const flags = toCliFlags(schema, opts);
    const rows = Object.entries(flags).map(([name, f]) => ({
        left: f.value ? `${name}=${f.value}` : name,
        right: f.description + (f.required ? ' [required]' : ''),
    }));
    const width = Math.max(...rows.map(r => r.left.length)) + 2;
    return rows.map(r => `  ${r.left.padEnd(width)}${r.right}`).join('\n');
}

/**
 * Render an operation's API parameter table for api.help() (camelCase keys,
 * including API-only params like `filter`).
 */
export function renderParamTable(schema: Record<string, ParamSpec>): string {
    const rows = Object.entries(schema).map(([key, spec]) => ({
        left: spec.boolean ? `${key} (boolean)` : `${key} ${spec.value ?? '(object)'}`,
        right: spec.description + (spec.required ? ' [required]' : ''),
    }));
    const width = Math.max(...rows.map(r => r.left.length)) + 2;
    return rows.map(r => `  ${r.left.padEnd(width)}${r.right}`).join('\n');
}

// ── Validation ──

/**
 * Suggest the closest known key for a typo, or null when nothing is close.
 * Damerau-Levenshtein distance <= 2 (<= 1 for keys of length <= 3, to avoid
 * false positives on short names like 'to'/'due'), with prefix match as a
 * tie-breaking fallback.
 */
export function suggestKey(unknown: string, candidates: readonly string[]): string | null {
    let best: string | null = null;
    let bestDist = Infinity;
    for (const c of candidates) {
        const maxDist = Math.min(unknown.length, c.length) <= 3 ? 1 : 2;
        const d = damerauLevenshtein(unknown.toLowerCase(), c.toLowerCase());
        if (d <= maxDist && d < bestDist) {
            best = c;
            bestDist = d;
        }
    }
    if (best && bestDist <= 1) return best;
    // Prefer a prefix match over a weak (distance-2) edit match: 'cont' should
    // suggest 'content', not 'root'.
    const prefix = candidates.find(c => c.toLowerCase().startsWith(unknown.toLowerCase()) && unknown.length >= 3);
    return prefix ?? best;
}

function damerauLevenshtein(a: string, b: string): number {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 2) return 3;  // early out: cannot be within threshold
    const d: number[][] = Array.from({ length: m + 1 }, (_, i) =>
        Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }
    return d[m][n];
}

/**
 * Strict parameter validation for API methods: reject unknown keys (with a
 * did-you-mean suggestion) and enforce required keys. Value parsing stays in
 * each method — this guards only the parameter surface.
 */
export function assertParams(
    params: object,
    schema: Record<string, ParamSpec>,
    operation: string,
): void {
    const known = Object.keys(schema);
    const values = params as Record<string, unknown>;
    for (const key of Object.keys(values)) {
        if (!(key in schema)) {
            const suggestion = suggestKey(key, known);
            throw new TaskApiError(
                `Unknown parameter for ${operation}: ${key}.` +
                (suggestion ? ` Did you mean: ${suggestion}?` : ` Available: ${known.join(', ')}`),
            );
        }
    }
    for (const key of known) {
        const spec = schema[key];
        if (spec.required) {
            const v = values[key];
            if (v === undefined || v === null || v === '') {
                throw new TaskApiError(name => `Missing required parameter: ${name(key)}`, key);
            }
        }
    }
}
