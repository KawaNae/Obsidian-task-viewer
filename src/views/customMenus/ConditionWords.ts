import type { StatusDefinition } from '../../types';
import type { DateFilterValue, FilterCondition, SingleDateValue } from '../../services/filter/FilterTypes';
import { getPropertyLabel, isDateRange, isListCondition, isPresetValue } from '../../services/filter/FilterTypes';
import { t } from '../../i18n';
import { getValueDisplay, presetLabel } from './FilterValueHelpers';

/**
 * A condition of a filter as one sentence, which the filter menu draws as a
 * row of controls: "Tag includes #shopping", "Status is one of Done,
 * Doing". Its words are the menu's: the property's label, a value as the
 * menu's chip shows it (a file by its name, a tag with its `#`, a status by
 * its label), a preset by its name. Each property and operator has a
 * sentence of its own (`filter.sentence.<property>.<operator>`), the words
 * around the values differing with both; a list of values has one for a
 * value and one for more. A date that equals a range open at one end is
 * said as on or after, or on or before, its end.
 *
 * A condition on the ancestors is said of them: a positive one asks that
 * some ancestor meets it ("An ancestor's Tag includes #project"), a
 * negative one that every ancestor does ("Each ancestor's Status is not
 * Done"), none meeting its positive.
 *
 * A condition whose value is not chosen yet is said with what it holds: it
 * constrains nothing, and is not asked to be said.
 */
export function conditionText(c: FilterCondition, statusDefs: StatusDefinition[]): string {
    const sentence = ownText(c, statusDefs);
    if (c.target !== 'parent') return sentence;
    return t(NEGATIVE.has(c.operator) ? 'filter.sentence.ofEveryAncestor' : 'filter.sentence.ofAncestor', { sentence });
}

/** The negative operators a condition on the ancestors may take: its negation is of them all. */
const NEGATIVE: ReadonlySet<FilterCondition['operator']> = new Set(['excludes', 'notContains', 'isNotSet']);

function ownText(c: FilterCondition, statusDefs: StatusDefinition[]): string {
    const property = getPropertyLabel(c.property);
    if (isListCondition(c)) {
        const values = c.value ?? [];
        const count = values.length > 1 ? 'many' : 'one';
        return t(`filter.sentence.${c.property}.${c.operator}.${count}`, {
            property,
            values: values.map(v => getValueDisplay(c.property, v, statusDefs)).join(t('modal.hub.fieldJoin')),
        });
    }
    const key = `filter.sentence.${c.property}.${c.operator}`;
    switch (c.property) {
        case 'content':
            return t(key, { property, value: c.value ?? '' });
        case 'startDate':
        case 'endDate':
        case 'due': {
            const open = c.operator === 'equals' && c.value !== undefined ? openEnd(c.value) : null;
            if (open !== null) return t(`filter.sentence.${c.property}.${open.operator}`, { property, value: singleText(open.end) });
            return t(key, { property, value: c.value === undefined ? '' : dateText(c.value) });
        }
        case 'period':
            return t(key, { property, value: c.value === undefined ? '' : dateText(c.value) });
        case 'length': {
            const n = c.value ?? 0;
            return t(key, { property, value: t(`filter.sentence.amount.${c.unit ?? 'hours'}.${n === 1 ? 'one' : 'many'}`, { n }) });
        }
        case 'property':
            return t(key, { property, key: c.key ?? '', value: c.value ?? '' });
        default:
            return t(key, { property });
    }
}

/** The one end chosen of a range, and the comparison a date equal to the range makes with it; null for any other value. */
function openEnd(value: DateFilterValue): { operator: 'onOrAfter' | 'onOrBefore'; end: SingleDateValue } | null {
    if (!isDateRange(value)) return null;
    const from = value.from === undefined || value.from === '' ? null : value.from;
    const to = value.to === undefined || value.to === '' ? null : value.to;
    if (from !== null && to === null) return { operator: 'onOrAfter', end: from };
    if (from === null && to !== null) return { operator: 'onOrBefore', end: to };
    return null;
}

/** A date value as the menu names it: a date, a date and a time, a preset, or a range of them. */
function dateText(value: DateFilterValue): string {
    if (!isDateRange(value)) return singleText(value);
    const from = value.from === undefined || value.from === '' ? null : singleText(value.from);
    const to = value.to === undefined || value.to === '' ? null : singleText(value.to);
    if (from !== null && to !== null) return t('filter.sentence.range.both', { from, to });
    if (from !== null) return t('filter.sentence.range.from', { from });
    return t('filter.sentence.range.to', { to: to ?? '' });
}

function singleText(value: SingleDateValue): string {
    return isPresetValue(value) ? presetLabel(value) : value.replace('T', ' ');
}
