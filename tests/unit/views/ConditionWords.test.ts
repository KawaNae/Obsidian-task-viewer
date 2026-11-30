import { describe, it, expect, afterEach } from 'vitest';
import { cond } from '../helpers/filterContext';
import { conditionText } from '../../../src/views/customMenus/ConditionWords';
import { DEFAULT_SETTINGS } from '../../../src/types';
import type { FilterCondition } from '../../../src/services/filter/FilterTypes';
import { initI18n } from '../../../src/i18n';
import { setMockLocale } from '../mocks/obsidian';

const words = (c: FilterCondition) => conditionText(c, DEFAULT_SETTINGS.statusDefinitions);

function inLocale(name: string): void {
    setMockLocale(name);
    initI18n();
}

afterEach(() => inLocale('en'));

/** One of each kind of sentence: a value and more, a preset, a range, a date equal to a range open at one end, a length of one and more, a property, the ancestors, some and none. A status is said by its label in the settings. */
const CONDITIONS: FilterCondition[] = [
    cond('tag', 'includes', ['shopping']),
    cond('tag', 'excludes', ['a', 'b']),
    cond('tag', 'only', ['a', 'b']),
    cond('status', 'includes', ['x', '/']),
    cond('status', 'excludes', ['x']),
    cond('file', 'includes', ['notes/Plan.md']),
    cond('content', 'contains', 'milk'),
    cond('due', 'equals', { preset: 'thisWeek' }),
    cond('startDate', 'before', { preset: 'nextNDays', n: 3 }),
    cond('endDate', 'isNotSet'),
    { property: 'period', operator: 'notOverlaps', value: { from: '2026-12-01', to: '2026-12-07' } },
    cond('due', 'equals', { from: '2026-12-01T09:00' }),
    cond('startDate', 'equals', { to: '2026-12-07' }),
    cond('length', 'greaterThan', 2),
    cond('length', 'equals', 1),
    { property: 'length', operator: 'lessThan', value: 30, unit: 'minutes' },
    cond('anyDate', 'isSet'),
    cond('children', 'isSet'),
    { property: 'property', operator: 'equals', key: 'area', value: 'home' },
    cond('tag', 'includes', ['project'], 'parent'),
    cond('status', 'excludes', ['x'], 'parent'),
    cond('tag', 'excludes', ['a', 'b'], 'parent'),
    cond('content', 'notContains', 'milk', 'parent'),
];

describe('conditionText', () => {
    it('says each condition in the filter menu\'s words, in English', () => {
        expect(CONDITIONS.map(words)).toEqual([
            'Tag includes #shopping',
            'Tag includes none of #a, #b',
            'Tag has only #a, #b',
            'Status is one of Done, Doing',
            'Status is not Done',
            'File is Plan.md',
            'Content contains "milk"',
            'Due is This week',
            'Start is before Next 3 days',
            'End is not set',
            'Period does not overlap 2026-12-01 – 2026-12-07',
            'Due is on or after 2026-12-01 09:00',
            'Start is on or before 2026-12-07',
            'Length is greater than 2 hours',
            'Length is 1 hour',
            'Length is less than 30 minutes',
            'A date is set',
            'Children is set',
            'Property area is home',
            "An ancestor's Tag includes #project",
            "Each ancestor's Status is not Done",
            "Each ancestor's Tag includes none of #a, #b",
            'Each ancestor\'s Content does not contain "milk"',
        ]);
    });

    it('says each condition in the filter menu\'s words, in Japanese', () => {
        inLocale('ja');
        expect(CONDITIONS.map(words)).toEqual([
            'タグ #shopping を含む',
            'タグ #a、#b のどれも含まない',
            'タグ が #a、#b のみ',
            'ステータス が Done、Doing のどれか',
            'ステータス が Done でない',
            'ファイル Plan.md に含まれる',
            'コンテンツ に「milk」を含む',
            '期限 が 今週 と一致',
            '開始 が 次の3日間 より前',
            '終了 が設定されていない',
            '期間 が 2026-12-01〜2026-12-07 と重ならない',
            '期限 が 2026-12-01 09:00 以降',
            '開始 が 2026-12-07 以前',
            '長さ が 2 時間 より大きい',
            '長さ が 1 時間 と一致',
            '長さ が 30 分 より小さい',
            'いずれかの日付が設定されている',
            '子 がある',
            'プロパティ area が home と一致',
            '祖先のタスクの タグ #project を含む',
            'どの祖先のタスクも ステータス が Done でない',
            'どの祖先のタスクも タグ #a、#b のどれも含まない',
            'どの祖先のタスクも コンテンツ に「milk」を含まない',
        ]);
    });
});
