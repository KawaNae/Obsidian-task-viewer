import { describe, it, expect } from 'vitest';
import { inheritedAt, valuesIn, type InheritedValue } from '../../../src/services/data/InheritedValues';
import { FileParsePipeline } from '../../../src/services/parsing/FileParsePipeline';
import { namesOutsideIndex } from '../../../src/services/core/RowNames';
import {
    getEffectiveColor, getEffectiveLinestyle, getEffectiveMask, getEffectiveProperties, getEffectiveTags,
} from '../../../src/services/data/EffectiveProperties';
import { DEFAULT_SETTINGS, type PropertyValue, type Task } from '../../../src/types';
import { valuesOf } from '../helpers/properties';

const byKey = (values: InheritedValue[]) => Object.fromEntries(values.map(v => [v.key, v]));
const rowOf = (lines: string[], text: string) => lines.findIndex(line => line.includes(text));

describe('inheritedAt', () => {
    it('frontmatter のカスタムキーは出さず、組み込みのキーと tags を frontmatter に書く値にする', () => {
        const lines = [
            '---',
            'aliases:',
            '  - 別名',
            'owner: me',
            '体重[kg]:',
            'tv-color: red',
            'tags: [project]',
            '---',
            '- [ ] task',
        ];
        const values = inheritedAt(lines, 8, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines])).toEqual([
            ['tv-color', 'frontmatter', ['tv-color: red']],
            ['tags', 'frontmatter', ['tags:', '  - project']],
        ]);
        expect(byKey(values)['tv-color'].from).toEqual([{ kind: 'frontmatter', line: 5 }]);
    });

    it('tv-ignore、position、ファイルタスクの旧キーは出さない', () => {
        const lines = [
            '---',
            'tv-ignore: false',
            'position: 3',
            'tv-status: done',
            'tv-content: old',
            'tv-timer-target-id: abc',
            '---',
            '- tv-status:: done',
            '- kept:: yes',
            '',
            '- [ ] task',
        ];
        const keys = inheritedAt(lines, 10, DEFAULT_SETTINGS).map(v => v.key);
        expect(keys).toEqual(['kept']);
    });

    it('最初の見出しより上の行の値は、見出しの下の行にも出る。カスタムの値も組み込みのキーも根の行に書く', () => {
        const lines = [
            '---',
            'tv-color: red',
            '---',
            'Inherit properties:',
            '- 時給:: 1450',
            '- tv-color:: 00ff00',
            '',
            '## Work',
            '- [ ] task',
        ];
        const values = byKey(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS));
        expect(values['時給']).toEqual({ key: '時給', to: 'root', lines: ['- 時給:: 1450'], from: [{ kind: 'section', line: 4, heading: null }], noValue: false });
        // The root's color hides the frontmatter's, which is not written.
        expect(values['tv-color']).toEqual({ key: 'tv-color', to: 'root', lines: ['- tv-color:: 00ff00'], from: [{ kind: 'section', line: 5, heading: null }], noValue: false });
    });

    it('子タスクの行でも、その節の値が出る（行が自分の日付を持っても）', () => {
        const lines = [
            '---',
            'tv-start: "2026-09-01"',
            '---',
            '## Work',
            '- tv-color:: ff0000',
            '- [ ] parent',
            '    - [ ] child @2026-09-28',
        ];
        const child = rowOf(lines, 'child');
        // The row's own date stands over the section's, which the row is given all the same.
        const task = FileParsePipeline.parse('n.md', lines, DEFAULT_SETTINGS, namesOutsideIndex('n.md')).tasks.find(t => t.line === child)!;
        expect(task.startDate).toBe('2026-09-28');
        expect(task.cascadeContext?.startDate).toBe('2026-09-01');

        const values = byKey(inheritedAt(lines, child, DEFAULT_SETTINGS));
        expect(values['tv-start']).toMatchObject({ to: 'frontmatter', lines: ['tv-start: "2026-09-01"'] });
        expect(values['tv-color']).toMatchObject({
            to: 'section',
            lines: ['- tv-color:: ff0000'],
            from: [{ kind: 'section', line: 4, heading: { text: 'Work' } }],
        });
    });

    it('日付を frontmatter から、時刻を見出しから受け継いだ tv-start は、日付を frontmatter の行で、時刻を見出しの下の行で写す', () => {
        const lines = [
            '---',
            'tv-start: "2026-09-28"',
            '---',
            '## Morning',
            '- tv-start:: 11:00',
            '- [ ] task',
        ];
        expect(inheritedAt(lines, 5, DEFAULT_SETTINGS)).toEqual([
            { key: 'tv-start', to: 'frontmatter', lines: ['tv-start: "2026-09-28"'], from: [{ kind: 'frontmatter', line: 1 }], noValue: false },
            {
                key: 'tv-start', to: 'section', lines: ['- tv-start:: 11:00'],
                from: [{ kind: 'section', line: 4, heading: expect.objectContaining({ text: 'Morning' }) }], noValue: false,
            },
        ]);
    });

    it('tags は層ごとに写す: frontmatter はその層のタグのリストで、見出しの下はその行のまま', () => {
        const lines = [
            '---',
            'tags: [project]',
            '---',
            '## S',
            '- tags:: #出/クレカ',
            '- [ ] task',
        ];
        const values = inheritedAt(lines, 5, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines, v.from.length])).toEqual([
            ['tags', 'frontmatter', ['tags:', '  - project'], 1],
            ['tags', 'section', ['- tags:: #出/クレカ'], 1],
        ]);
    });

    it('見出しのプロパティ行の値は、カスタムの値も組み込みのキーも、見出しの下の行に `- key:: value` で、値を綴りのまま写す', () => {
        const lines = [
            '## S',
            '- priority:: 3',
            '- code:: 007',
            '- note:: a: b # c',
            '* star:: x',
            '+ plus:: y',
            '- done:: True',
            '- area:: lab, desk',
            '- link:: [[x]]',
            '- hex:: 0x1F',
            '- id:: "123"',
            "- sq:: 'abc'",
            '- nul:: null',
            '- empty::',
            '- tv-color:: 007700',
            '- [ ] task',
        ];
        const values = byKey(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS));
        const under = (key: string) => {
            expect(values[key].to, key).toBe('section');
            return values[key].lines;
        };
        expect(under('priority')).toEqual(['- priority:: 3']);
        expect(under('code')).toEqual(['- code:: 007']);
        expect(under('note')).toEqual(['- note:: a: b # c']);
        // The list marker is made `-`.
        expect(under('star')).toEqual(['- star:: x']);
        expect(under('plus')).toEqual(['- plus:: y']);
        expect(under('done')).toEqual(['- done:: True']);
        expect(under('area')).toEqual(['- area:: lab, desk']);
        expect(under('link')).toEqual(['- link:: [[x]]']);
        expect(under('hex')).toEqual(['- hex:: 0x1F']);
        expect(under('id')).toEqual(['- id:: "123"']);
        expect(under('sq')).toEqual(["- sq:: 'abc'"]);
        expect(under('nul')).toEqual(['- nul:: null']);
        // No value goes as no value, which hides the value above there too.
        expect(under('empty')).toEqual(['- empty::']);
        // A built-in goes as its line too, read there as here: as text, a color is not a number.
        expect(under('tv-color')).toEqual(['- tv-color:: 007700']);
    });

    it('見出しのプロパティ行のリストは、行と項目を字下げの差を保って写し、組み込みのキーのリストは読めない値なので送らない。最初のタスクより下の行も節の値', () => {
        const lines = [
            '## S',
            '- [ ] task',
            '- list::',
            '  - a',
            '  - 12',
            '',
            '  - "12"',
            "  - 'x y'",
            '  - "a\\b"',
            '- tabs::',
            '\t- one',
            '- tv-mask::',
            '  - x',
            '  - y',
        ];
        const values = byKey(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS));
        expect(values.list).toMatchObject({ to: 'section', lines: ['- list::', '  - a', '  - 12', '  - "12"', "  - 'x y'", '  - "a\\b"'] });
        expect(values.tabs.lines).toEqual(['- tabs::', '\t- one']);
        expect(values['tv-mask']).toBeUndefined();
    });

    it('字下げしたプロパティ行は行頭に写し、リストの項目もその分だけ左へ寄せる', () => {
        const lines = ['  - who::', '      - x', '      - y', '## S', '  * area::', '    - lab', '- [ ] task'];
        const values = byKey(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS));
        expect(values.who.lines).toEqual(['- who::', '    - x', '    - y']);
        expect(values.area.lines).toEqual(['- area::', '  - lab']);
    });

    it('frontmatter のキーの後ろの空行は写さない', () => {
        const lines = ['---', 'tv-color: red', '', 'tags:', '  - p', '', '---', '- [ ] task'];
        const values = inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.lines])).toEqual([
            ['tv-color', ['tv-color: red']],
            ['tags', ['tags:', '  - p']],
        ]);
    });

    it('値のない値は、それを言った層に値のない値として写す: frontmatter の行はそのまま、プロパティ行は値のない行', () => {
        const lines = [
            '---',
            'tv-color: red',
            'tv-start: 2026-09-01',
            'tv-linestyle:',
            'area: lab',
            '---',
            '- area::',
            '## S',
            '- tv-color::',
            '- tv-mask:: null',
            '- tv-start::',
            '- [ ] task',
        ];
        const values = byKey(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS));
        // The frontmatter's red and date the section hides are not written: nothing there is to hide.
        expect(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS).filter(v => v.key === 'tv-color' || v.key === 'tv-start')).toHaveLength(2);
        expect(values['tv-color']).toMatchObject({ to: 'section', lines: ['- tv-color::'], from: [{ kind: 'section', line: 8 }] });
        expect(values['tv-mask']).toMatchObject({ to: 'section', lines: ['- tv-mask:: null'] });
        expect(values['tv-start']).toMatchObject({ to: 'section', lines: ['- tv-start::'], from: [{ kind: 'section', line: 10 }] });
        expect(values['tv-linestyle']).toMatchObject({ to: 'frontmatter', lines: ['tv-linestyle:'], from: [{ kind: 'frontmatter', line: 3 }] });
        expect(values.area).toMatchObject({ to: 'root', lines: ['- area::'], from: [{ kind: 'section', line: 6, heading: null }] });
    });

    it('根の行の日付と期限は、根の行に写す', () => {
        const lines = ['- tv-start:: 2026-09-28', '- tv-due:: 2026-10-02', '## S', '- [ ] task'];
        expect(inheritedAt(lines, 3, DEFAULT_SETTINGS).map(v => [v.key, v.to, v.lines])).toEqual([
            ['tv-start', 'root', ['- tv-start:: 2026-09-28']],
            ['tv-due', 'root', ['- tv-due:: 2026-10-02']],
        ]);
    });

    it('見出しの下の期限は、見出しの下の行に写す', () => {
        const lines = ['---', 'tv-due: 2026-10-01', '---', '## S', '- tv-due:: 2026-10-02', '- [ ] task'];
        expect(inheritedAt(lines, 5, DEFAULT_SETTINGS).map(v => [v.key, v.to, v.lines])).toEqual([
            ['tv-due', 'section', ['- tv-due:: 2026-10-02']],
        ]);
    });

    it('入れ子の見出しの両方が言うキーは、行に届く内側の値だけを、見出しの下の行に写す', () => {
        const lines = ['# A', '- tv-color:: red', '- owner:: me', '## B', '- tv-color:: blue', '- owner:: you', '- [ ] task'];
        const values = inheritedAt(lines, 6, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines])).toEqual([
            ['tv-color', 'section', ['- tv-color:: blue']],
            ['owner', 'section', ['- owner:: you']],
        ]);
        expect(values[0].from).toEqual([{ kind: 'section', line: 4, heading: expect.objectContaining({ text: 'B' }) }]);
    });

    it('根と見出しの両方が言うカスタムの値は、勝った見出しの下の行だけを写す', () => {
        const lines = ['- owner:: me', '## S', '- owner:: you', '- [ ] task'];
        expect(inheritedAt(lines, 3, DEFAULT_SETTINGS).map(v => [v.key, v.to, v.lines])).toEqual([['owner', 'section', ['- owner:: you']]]);
    });

    it('日付を根から、時刻を見出しから受け継いだ tv-start は、根の行と見出しの下の行の 2 つ', () => {
        const lines = ['- tv-start:: 2026-09-28T09:00', '## S', '- tv-start:: 11:00', '- [ ] task'];
        expect(inheritedAt(lines, 3, DEFAULT_SETTINGS).map(v => [v.key, v.to, v.lines])).toEqual([
            ['tv-start', 'root', ['- tv-start:: 2026-09-28T09:00']],
            ['tv-start', 'section', ['- tv-start:: 11:00']],
        ]);
    });

    it('日付を外の見出しから、時刻を内の見出しから受け継いだ tv-end は、見出しの下の 1 行に組む', () => {
        const lines = ['# A', '- tv-end:: 2026-09-28T09:00', '## B', '- tv-end:: 18:00', '- [ ] task'];
        const values = inheritedAt(lines, 4, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines])).toEqual([['tv-end', 'section', ['- tv-end:: 2026-09-28 18:00']]]);
        expect(values[0].from.map(one => one.kind === 'section' && one.line)).toEqual([1, 3]);
    });

    it('外の見出しが値なしで隠した日付と、内の見出しの時刻は、1 行に値のない日付を書けず、時刻だけを写す', () => {
        const lines = ['---', 'tv-start: 2026-09-28', '---', '# A', '- tv-start::', '## B', '- tv-start:: 11:00', '- [ ] task'];
        const values = inheritedAt(lines, 7, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines])).toEqual([['tv-start', 'section', ['- tv-start:: 11:00']]]);
    });

    it('3 つの層が足すタグは、層ごとに写し、入れ子の見出しの行は 1 行にまとめる', () => {
        const lines = ['---', 'tags: [a]', '---', '- tags:: #b', '# A', '- tags:: #c', '## B', '- tags:: #d', '- [ ] task'];
        const values = inheritedAt(lines, 8, DEFAULT_SETTINGS);
        expect(values.map(v => [v.key, v.to, v.lines])).toEqual([
            ['tags', 'frontmatter', ['tags:', '  - a']],
            ['tags', 'root', ['- tags:: #b']],
            ['tags', 'section', ['- tags:: #c #d']],
        ]);
        expect(values[2].from).toHaveLength(2);
    });

    it('tv-ignore のノートは行を持たないので、何も答えない', () => {
        expect(inheritedAt(['---', 'tv-ignore: true', 'x: 1', '---', '- [ ] task'], 4, DEFAULT_SETTINGS)).toEqual([]);
    });
});

describe('inheritedAt の受け入れ: 候補をそれぞれの書く先に書いたノートで、送った行は同じ値を受け継ぐ', () => {
    /**
     * What a row inherits, as the views read it. A property is its type and
     * what that type means: an array its items, a boolean its truth, a
     * number its number.
     */
    function inherited(task: Task) {
        const cc = task.cascadeContext ?? {};
        return {
            startDate: task.startDate ?? cc.startDate,
            startTime: task.startTime ?? cc.startTime,
            endDate: task.endDate ?? cc.endDate,
            endTime: task.endTime ?? cc.endTime,
            due: task.due ?? cc.due,
            color: getEffectiveColor(task),
            linestyle: getEffectiveLinestyle(task),
            mask: getEffectiveMask(task),
            tags: getEffectiveTags(task),
            properties: Object.fromEntries(Object.values(getEffectiveProperties(task))
                .map(({ key, value }) => [key, { type: value.type, means: meaning(value) }])),
        };
    }

    function meaning(property: PropertyValue): unknown {
        switch (property.type) {
            case 'list': return property.items.map(meaning);
            case 'boolean': return property.boolean;
            case 'number': return property.number;
            case 'text': return property.text;
            case 'null': return null;
        }
    }

    function send(lines: string[], row: number): { before: Task; after: Task } {
        const before = FileParsePipeline.parse('from.md', lines, DEFAULT_SETTINGS, namesOutsideIndex('from.md')).tasks.find(t => t.line === row)!;
        const block = before.subtreeLines!;
        const indent = block[0].length - block[0].trimStart().length;
        const values = inheritedAt(lines, row, DEFAULT_SETTINGS);
        const of = (layer: InheritedValue['to']) => values.filter(v => v.to === layer).flatMap(v => v.lines);
        const head = ['---', ...of('frontmatter'), '---', ...of('root'), '## Tasks', ...of('section')];
        const note = [...head, ...block.map(line => line.slice(indent))];
        const at = head.length;
        const after = FileParsePipeline.parse('to.md', note, DEFAULT_SETTINGS, namesOutsideIndex('to.md')).tasks.find(t => t.line === at)!;
        return { before, after };
    }

    const SOURCE = [
        '---',
        'tv-start: "2026-09-28"',
        'tv-color: red',
        'tags:',
        '  - project',
        'author: me',
        '---',
        '- owner:: me',
        '- links::',
        '    - "[[a]]"',
        '    - "[[b]]"',
        '## Plan',
        '- tv-start:: 10:30',
        '- tv-mask:: ***',
        '- tags:: plan',
        '- priority:: 3',
        '- memo:: see: there',
        '- area:: lab, desk',
        '- pair:: [x, y]',
        '- quoted:: "123"',
        '- hex:: 0x1F',
        '- link:: [[x]]',
        '- refs:: [[a]], [[b|B, c]]',
        '- done:: True',
        '- off:: False',
        '- day:: 2026-09-29',
        '- word:: true',
        '- size:: 1.50',
        '### Detail',
        '- tv-linestyle:: dashed',
        '- owner:: you',
        '- tv-end:: 2026-10-01 18:00',
        '- tv-due:: 2026-10-02',
        '- [ ] parent @2026-09-29',
        '    - [ ] child',
        '    - note',
    ];

    it('入れ子の見出しの下の行', () => {
        const { before, after } = send(SOURCE, rowOf(SOURCE, 'parent'));
        expect(inherited(after)).toEqual(inherited(before));
    });

    it('カスタムの値は型も綴りもそのまま', () => {
        const { before, after } = send(SOURCE, rowOf(SOURCE, 'parent'));
        const was = valuesOf(getEffectiveProperties(before));
        expect(valuesOf(getEffectiveProperties(after))).toEqual(was);
        expect(Object.keys(was)).not.toContain('author');
        expect(was.done).toEqual({ type: 'boolean', boolean: true, spelling: 'True' });
        expect(was.links).toEqual({ type: 'list', items: [
            { type: 'text', text: '[[a]]', spelling: '"[[a]]"' },
            { type: 'text', text: '[[b]]', spelling: '"[[b]]"' },
        ] });
    });

    it('日付と時刻、タグ、値なしが層にまたがっても', () => {
        const lines = [
            '---',
            'tv-start: "2026-09-28T08:00"',
            'tv-end: "2026-09-30"',
            'tags: [a]',
            '---',
            '- tv-start:: 09:00',
            '- tags:: #b',
            '- area:: lab',
            '- tv-color:: red',
            '# A',
            '- tv-end:: 2026-10-01T10:00',
            '- tags:: #c',
            '- tv-color::',
            '## B',
            '- tv-end:: 18:00',
            '- tags:: #d',
            '- area::',
            '- [ ] task',
        ];
        const { before, after } = send(lines, rowOf(lines, 'task'));
        expect(before.cascadeContext).toMatchObject({ startDate: '2026-09-28', startTime: '09:00', endDate: '2026-10-01', endTime: '18:00', tags: ['a', 'b', 'c', 'd'] });
        expect(after.cascadeContext).toEqual(before.cascadeContext);
        expect(inherited(after)).toEqual(inherited(before));
    });

    it('子タスクの行を単独で送っても', () => {
        const { before, after } = send(SOURCE, rowOf(SOURCE, 'child'));
        expect(inherited(after)).toEqual(inherited(before));
    });
});

describe('valuesIn: 新しいノートのどの層に書くか', () => {
    const TASKS = { heading: 'Tasks', level: 2, side: 'head' as const };
    /** The values the row `task` of `lines` inherits, as a new note it goes to at `spot` is written them. */
    const written = (lines: string[], spot: typeof TASKS | 'end') =>
        valuesIn(inheritedAt(lines, rowOf(lines, 'task'), DEFAULT_SETTINGS), spot, DEFAULT_SETTINGS).map(v => [v.key, v.to, v.lines]);

    it('見出しを打てば、層ごとにそのまま', () => {
        const lines = ['- tv-start:: 2026-12-01', '- tags:: #a', '# A', '- tv-start:: 11:00', '- tags:: #b', '- [ ] task'];
        expect(written(lines, TASKS)).toEqual([
            ['tv-start', 'root', ['- tv-start:: 2026-12-01']],
            ['tv-start', 'section', ['- tv-start:: 11:00']],
            ['tags', 'root', ['- tags:: #a']],
            ['tags', 'section', ['- tags:: #b']],
        ]);
    });

    it('見出しの欄が空: 根の red に見出しの下の blue が勝っていれば、根に blue を 1 回', () => {
        const lines = ['- tv-color:: red', '# A', '- tv-color:: blue', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([['tv-color', 'root', ['- tv-color:: blue']]]);
    });

    it('見出しの欄が空: 根と見出しの下が同じキーを言えば、行に届いていた見出しの下の値が勝つ', () => {
        const lines = ['- tv-start:: 2026-12-01T09:00', '- tv-end:: 2026-12-02T18:00', '# A', '- tv-start:: 11:00', '- tv-end:: 2026-12-03', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([
            ['tv-start', 'root', ['- tv-start:: 2026-12-01 11:00']],
            ['tv-end', 'root', ['- tv-end:: 2026-12-03 18:00']],
        ]);
    });

    it('見出しの欄が空: 根の日付と見出しの下の時刻は、根の 1 行に組む', () => {
        const lines = ['- tv-start:: 2026-12-01', '# A', '- tv-start:: 11:00', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([['tv-start', 'root', ['- tv-start:: 2026-12-01 11:00']]]);
    });

    it('組み込みの値なしは、見出しを打っても空でも書かない: 隠していた上の層の値は負けて写らず、新しいノートで隠す物が無い', () => {
        const lines = ['- tv-color:: red', '# A', '- tv-color::', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([]);
        expect(written(lines, TASKS)).toEqual([]);
        const hidden = ['---', 'tv-color: red', '---', '# A', '- tv-color::', '- tv-start::', '- [ ] task'];
        expect(written(hidden, 'end')).toEqual([]);
        expect(written(hidden, TASKS)).toEqual([]);
    });

    it('組み込みの値なしは、根の行も frontmatter のキーも書かない。日付だけに勝った根の値なしも書かず、時刻は書く', () => {
        const root = ['---', 'tv-color: red', 'tv-due: 2026-12-01', 'tv-mask: m', '---', '- tv-color::', '- tv-due::', '- tv-mask:: null', '# A', '- [ ] task'];
        expect(written(root, TASKS)).toEqual([]);
        expect(written(root, 'end')).toEqual([]);
        const top = ['---', 'tv-color:', 'tv-mask: null', '---', '# A', '- [ ] task'];
        expect(written(top, TASKS)).toEqual([]);
        expect(written(top, 'end')).toEqual([]);
        const part = ['- tv-start::', '# A', '- tv-start:: 11:00', '- [ ] task'];
        expect(written(part, TASKS)).toEqual([['tv-start', 'section', ['- tv-start:: 11:00']]]);
        expect(written(part, 'end')).toEqual([['tv-start', 'root', ['- tv-start:: 11:00']]]);
    });

    it('組み込みの値なしは、設定のキーと大小の違う綴りでも書かない', () => {
        const settings = { ...DEFAULT_SETTINGS, scopeKeys: { ...DEFAULT_SETTINGS.scopeKeys, color: 'Colour' } };
        const lines = ['- Colour:: red', '# A', '- colour::', '- [ ] task'];
        const at = (spot: typeof TASKS | 'end') => valuesIn(inheritedAt(lines, rowOf(lines, 'task'), settings), spot, settings);
        expect(inheritedAt(lines, rowOf(lines, 'task'), settings)).toMatchObject([{ key: 'Colour', to: 'section', lines: ['- colour::'], noValue: true }]);
        expect(at('end')).toEqual([]);
        expect(at(TASKS)).toEqual([]);
    });

    it('見出しの欄が空: frontmatter が日付を言い、見出しの下が時刻を言えば、frontmatter と根に', () => {
        const lines = ['---', 'tv-start: "2026-12-01"', '---', '# A', '- tv-start:: 11:00', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([
            ['tv-start', 'frontmatter', ['tv-start: "2026-12-01"']],
            ['tv-start', 'root', ['- tv-start:: 11:00']],
        ]);
    });

    it('見出しの欄が空: タグは 2 層の和', () => {
        const lines = ['---', 'tags: [p]', '---', '- tags:: #a', '# A', '- tags:: #b', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([
            ['tags', 'frontmatter', ['tags:', '  - p']],
            ['tags', 'root', ['- tags:: #a #b']],
        ]);
    });

    it('見出しの欄が空: カスタムは勝った値、値なしも書く', () => {
        const lines = ['- team:: core', '- area:: lab', '# A', '- team:: web', '- area::', '- who::', '    - x', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([
            ['team', 'root', ['- team:: web']],
            ['area', 'root', ['- area::']],
            ['who', 'root', ['- who::', '    - x']],
        ]);
    });

    it('見出しの欄が空: 根だけが言う値はそのまま', () => {
        const lines = ['---', 'tv-color: red', '---', '- tv-color:: blue', '# A', '- tv-mask:: ***', '- [ ] task'];
        expect(written(lines, 'end')).toEqual([
            ['tv-color', 'root', ['- tv-color:: blue']],
            ['tv-mask', 'root', ['- tv-mask:: ***']],
        ]);
    });
});
