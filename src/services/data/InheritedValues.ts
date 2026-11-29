import { stringifyYaml } from 'obsidian';
import type { TaskViewerSettings } from '../../types';
import { FileParsePipeline } from '../parsing/FileParsePipeline';
import type { ValueSource } from '../parsing/tree/Sections';
import { NoteSections } from '../parsing/tree/NoteSections';
import { Outline } from '../parsing/utils/Outline';
import type { PropertyLine } from '../parsing/utils/PropertyLines';
import { TagExtractor } from '../parsing/utils/TagExtractor';
import { FrontmatterLineEditor } from '../persistence/utils/FrontmatterLineEditor';
import type { NoteSpot, NoteValue } from '../persistence/Notes';
import { PropertyKey } from '../parsing/utils/PropertyKey';

/**
 * A value a line of a note inherits, said in the layer it came from, as a
 * note says it to the rows of that layer (`NoteValue`): the frontmatter's
 * as a key of the frontmatter, the root's as a property line above the
 * first heading, a heading's section's as a property line under the
 * heading the rows go to.
 */
export interface InheritedValue extends NoteValue {
    /** The lines that said the value, from the top down: more than one for tags, or a date and time from two lines of one layer. */
    from: readonly ValueSource[];
}

/**
 * The values the line `row` of `lines` inherits, each said again in the
 * layer it came from: written into a note the row is sent to, each where
 * its `to` says, the row inherits there what it inherited here.
 *
 * What the row inherits is the resolution's answer for the section the row
 * stands in (`FileParsePipeline.resolveSections`, the same reading the index
 * makes), whatever the row holds itself: a child row inherits its section's
 * values as its parent does, and a row with a date of its own still has its
 * section's to hand on. Which layer won each value is the resolution's
 * record (`SectionNode.resolvedSources`); this only says it again.
 *
 * A value goes to the layer of the line that won it: the frontmatter's to
 * the frontmatter (`frontmatter`), a property line above the first heading
 * to the root (`root`), and one under a heading to the section the rows go
 * to (`section`). The headings above the row are one layer there, nested or
 * not: of a key both an outer and an inner heading say, the inner's, which
 * the row reads, is the one that goes. Only the line that won says a value
 * again: one it hides above it is not written, and has nothing to hide.
 *
 * - A key of the frontmatter goes as its lines are: the resolved value is
 *   normalized (a number's spelling, a comment), and the lines keep what it
 *   lost. Its custom keys are no row's to inherit, and never come.
 * - A property line goes as `- key:: value` (the list marker made `-`, the
 *   value as spelt), and the items its list reads under it, each as far
 *   under it as it stands here (`Outline.shiftIndent`): the line reads back
 *   there as the same value of the same type, a built-in's as a custom
 *   property's, no value as no value (`- tv-color::`), which hides the value
 *   above it there as the line does here. What else stands under the line
 *   is no part of the value, and stays.
 * - A date and its time are resolved each on its own, so each goes to the
 *   layer that won it: a date the frontmatter says and a time a heading
 *   says are two values of the key, the frontmatter's lines and the
 *   heading's line. Two lines of one layer (an outer heading's date, an
 *   inner one's time) go as one line put together of the two; a part one
 *   of them hides with no value is left out of it, since no line says no
 *   value of one part beside a value of the other.
 * - Tags are a union of layers, so each layer's go to it: the
 *   frontmatter's as a list of the tags it adds, a property line's as it
 *   is, and the lines of more than one heading as one line of all their
 *   tags.
 *
 * Keys that are no one's to inherit (`tv-ignore`, `position`, the file
 * task's old keys) never come: the resolution holds none of them. A note
 * the index does not read (`tv-ignore`) has no rows, and answers none.
 */
export function inheritedAt(lines: readonly string[], row: number, settings: TaskViewerSettings): InheritedValue[] {
    return valuesAt(lines, row, settings, layerOf);
}

/**
 * The values `values` (as {@link inheritedAt} answers them) written into a
 * note the rows go to at `spot`, each in the layer it is written to there.
 * Under a heading, each goes to its own layer. At the note's end, under no
 * heading, the root is the layer nearest the rows: the root's values and
 * the section's are written there as one layer, as the values the two
 * resolve to (`FileParsePipeline.resolveSections`), put together as the
 * lines of more than one heading are ({@link inheritedAt}): of a key both
 * say, the section's, a date of the root's and a time of the section's as
 * one line, and the tags of both. A built-in of a key the section says
 * that they resolve to no value is written only where the frontmatter's
 * values say its key, for it to hide there: with nothing to hide, no value
 * of it and none are alike. A custom
 * property's no value is written, a key there with no value not being the
 * key not there.
 */
export function valuesIn(values: readonly InheritedValue[], spot: NoteSpot, settings: TaskViewerSettings): NoteValue[] {
    const said = (one: NoteValue): NoteValue => ({ key: one.key, to: one.to, lines: one.lines });
    if (spot !== 'end' || !values.some(one => one.to === 'section')) return values.map(said);
    const top = values.filter(one => one.to === 'frontmatter');
    const of = (layer: NoteValue['to']) => values.filter(one => one.to === layer).flatMap(one => one.lines);
    const lines = [...of('root'), '# _', ...of('section'), '- [ ] _'];
    const keys = settings.scopeKeys;
    const builtIns = [keys.start, keys.end, keys.due, keys.color, keys.linestyle, keys.mask];
    const is = (key: string) => (one: NoteValue) => PropertyKey.same(one.key, key);
    // Of the keys the section says, the two put together: the root's alone go as they are.
    const hidesNothing = (one: NoteValue) => one.lines.length === 1 && one.lines[0] === `- ${one.key}::`
        && builtIns.some(key => PropertyKey.same(key, one.key))
        && values.some(other => other.to === 'section' && is(one.key)(other))
        && !top.some(is(one.key));
    const below = valuesAt(lines, lines.length - 1, settings, () => 'root').filter(one => !hidesNothing(one));
    return [...top, ...below].map(said);
}

/** {@link inheritedAt}, each value said in the layer `layerOf` puts the line that won it in. */
function valuesAt(
    lines: readonly string[],
    row: number,
    settings: TaskViewerSettings,
    layerOf: (from: ValueSource) => NoteValue['to'],
): InheritedValue[] {
    const read = FileParsePipeline.resolveSections(lines, settings);
    if (!read) return [];
    const section = NoteSections.at(read.root, row);
    if (!section) return [];

    const keys = settings.scopeKeys;
    const { fields, tags, properties } = section.resolvedSources;
    const fmEnd = FrontmatterLineEditor.findEnd(lines);
    const propertyLines = new Map<number, PropertyLine>();
    for (const node of NoteSections.all(read.root)) for (const line of node.properties.lines) propertyLines.set(line.line, line);
    const out: InheritedValue[] = [];

    /** The lines that say `key` where `from` says it: the frontmatter's key and what continues it, or the property line. */
    const said = (key: string, from: ValueSource): readonly string[] => {
        if (from.kind === 'section') return propertyLine(lines, propertyLines.get(from.line)!);
        const range = FrontmatterLineEditor.findKeyRange(lines, fmEnd, key);
        const written = range ? trimBlank(lines.slice(range[0], range[1])) : null;
        return written ?? stringifyYaml({ [key]: read.frontmatter?.[key] }).trimEnd().split('\n');
    };
    const copy = (key: string, from: ValueSource | undefined) => {
        if (from) out.push({ key, to: layerOf(from), lines: said(key, from), from: [from] });
    };

    /**
     * A date key, of its date and its time: each part to the layer that won
     * it, a layer's parts of one line as that line says them, and those of
     * two lines put together, a part with no value left out.
     */
    const when = (key: string, parts: readonly { value: string | null | undefined; from: ValueSource | undefined }[]) => {
        for (const layer of LAYERS) {
            const here = parts.filter(part => part.from && layerOf(part.from) === layer);
            const sources = distinct(here.map(part => part.from));
            if (sources.length === 0) continue;
            if (sources.length === 1) {
                copy(key, sources[0]);
                continue;
            }
            const value = here.map(part => part.value).filter((part): part is string => !!part).join(' ');
            out.push({ key, to: layer, lines: [value === '' ? `- ${key}::` : `- ${key}:: ${value}`], from: sources });
        }
    };
    when(keys.start, [
        { value: section.resolvedStartDate, from: fields.startDate },
        { value: section.resolvedStartTime, from: fields.startTime },
    ]);
    when(keys.end, [
        { value: section.resolvedEndDate, from: fields.endDate },
        { value: section.resolvedEndTime, from: fields.endTime },
    ]);
    copy(keys.due, fields.due);
    copy(keys.color, fields.color);
    copy(keys.linestyle, fields.linestyle);
    copy(keys.mask, fields.mask);

    for (const layer of LAYERS) {
        const here = tags.filter(one => layerOf(one.from) === layer);
        if (here.length === 0) continue;
        const from = here.map(one => one.from);
        let written: readonly string[];
        if (layer === 'frontmatter') {
            written = ['tags:', ...here[0].tags.map(tag => `  - ${FrontmatterLineEditor.escapeYamlScalar(tag)}`)];
        } else if (here.length === 1) {
            written = said('tags', here[0].from);
        } else {
            written = [`- tags:: ${TagExtractor.merge(...here.map(one => [...one.tags])).map(tag => `#${tag}`).join(' ')}`];
        }
        out.push({ key: 'tags', to: layer, lines: written, from });
    }

    // Each key as the line that won it writes it.
    for (const [folded, { key }] of Object.entries(section.resolvedProperties)) {
        const from = properties[folded];
        if (from?.kind === 'section') copy(key, from);
    }
    return out;
}

/** The layers of a note, from the top down. */
const LAYERS: readonly NoteValue['to'][] = ['frontmatter', 'root', 'section'];

/** The layer a value said by `from` goes to: the frontmatter, the root, or the section of a heading. */
function layerOf(from: ValueSource): NoteValue['to'] {
    if (from.kind === 'frontmatter') return 'frontmatter';
    return from.heading === null ? 'root' : 'section';
}

/**
 * The property line `line` of `lines` as a layer of a note writes it: at
 * the top, marked `-`, its key and value as spelt, and the items its list
 * reads, each as far under it as it stands here.
 */
function propertyLine(lines: readonly string[], line: PropertyLine): string[] {
    const indent = Outline.indentOf(lines[line.line]);
    const head = line.written === '' ? `- ${line.key}::` : `- ${line.key}:: ${line.written}`;
    return [head, ...line.items.map(item => Outline.shiftIndent(lines[item], indent, ''))];
}

/** The lines of a key's range, without the blank lines that end it; null for none. */
function trimBlank(range: readonly string[]): readonly string[] | null {
    let end = range.length;
    while (end > 0 && range[end - 1].trim() === '') end--;
    return end > 0 ? range.slice(0, end) : null;
}

/** The sources given, each once, in order. */
function distinct(sources: readonly (ValueSource | undefined)[]): ValueSource[] {
    const out: ValueSource[] = [];
    for (const source of sources) {
        if (source && !out.some(seen => sameSource(seen, source))) out.push(source);
    }
    return out;
}

function sameSource(a: ValueSource, b: ValueSource): boolean {
    if (a.kind === 'frontmatter' || b.kind === 'frontmatter') return a.kind === b.kind;
    return a.line === b.line;
}
