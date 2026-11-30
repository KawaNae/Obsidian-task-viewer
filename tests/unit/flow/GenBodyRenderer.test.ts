import { describe, expect, it } from 'vitest';
import { type EvalContext, EvalError } from '../../../src/services/lang/ExprEvaluator';
import type { EvalHost, StaticType } from '../../../src/services/lang/functions';
import type { Value } from '../../../src/services/lang/Value';
import { parseGenBody } from '../../../src/services/parsing/gen/GenBodyParser';
import { renderGenBody } from '../../../src/services/flow/GenBodyRenderer';

const stubHost: EvalHost = {
    formatDate: (value, tokens) => `[${tokens}:${value.type === 'date' ? value.value : '?'}]`,
};

function ctx(props: EvalContext['props'] = {}): EvalContext {
    return {
        props,
        today: '2026-08-15',
        now: { date: '2026-08-15', time: '10:00' },
        weekStartDay: 1,
        host: stubHost,
    };
}

function render(lines: string[], props: EvalContext['props'] = {}) {
    return renderGenBody(parseGenBody(lines, 1), ctx(props));
}

describe('renderGenBody', () => {
    it('renders the parent line and its children', () => {
        const result = render([
            '- [ ] 週報 ${content}',
            '    - [ ] 資料集め',
            '\t- [ ] 下書き ${today}',
        ], {
            content: { type: 'string', value: '第3週' },
            today: { type: 'date', value: '2026-08-15' },
        });

        expect(result).toEqual({
            ok: true,
            parentText: '- [ ] 週報 第3週',
            children: [
                { depth: 1, body: '- [ ] 資料集め' },
                { depth: 1, body: '- [ ] 下書き 2026-08-15' },
            ],
            // 宣言されたセルが無い発火なので空。持ち帰るのはフロー行が
            // 宣言した名前だけで、ブロックが作った束縛は状態ではない。
            cells: new Map(),
        });
    });

    it('leaves the parent line exactly as the block wrote it', () => {
        // フロー節は付けない。付けてから検査すると、エンジンが書いた ==> を
        // 検査が拾って拒否する。
        const result = render(['- [ ] 週報']);
        expect(result).toMatchObject({ ok: true, parentText: '- [ ] 週報' });
    });

    it('has no parent when the block is children-only', () => {
        const result = render(['    - [ ] 子だけ']);
        expect(result).toMatchObject({ ok: true, parentText: null });
        expect(result.ok && result.children).toEqual([{ depth: 1, body: '- [ ] 子だけ' }]);
    });

    it('turns a value of several lines into several children', () => {
        // 配列は「要素が行」。前置きのテキストは 1 行目に付き、値が持ってきた
        // 行はホスト行の段数を基底に、自分のインデントを段数へ換算して並ぶ
        const result = render([
            '- [ ] 親',
            '    - ${["a", "\tb", "        c"].join("\n")}',
        ]);
        expect(result.ok && result.children).toEqual([
            { depth: 1, body: '- a' },
            { depth: 2, body: 'b' },
            { depth: 3, body: 'c' },
        ]);
    });

    it('drops the blank lines a value brings', () => {
        // 空行は子の並びを終わらせるので、残すと生成物がそこで切れる
        const result = render([
            '- [ ] 親',
            '    - ${["a", "", "b"].join("\n")}',
        ]);
        expect(result.ok && result.children).toEqual([
            { depth: 1, body: '- a' },
            { depth: 1, body: 'b' },
        ]);
    });

    it('refuses a value of several lines on the parent line', () => {
        // 1 回の発火が生む親は 1 つ。理由の分かる文言で落とす
        const result = render(['- [ ] ${["a", "b"]}']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('one line');
    });

    it('refuses a value of several lines with text after it', () => {
        // 後ろのテキストに行き場が無い。推測せずに発火しない
        const result = render(['- [ ] ${["a", "b"]} tail']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toBeInstanceOf(EvalError);
        expect(!result.ok && result.error.message).toContain('several lines');
    });

    it('reads a lone CR in a value as a line break, as Obsidian ends a line', () => {
        const parent = render(['- [ ] ${["a", "b"].join("\r")}']);
        expect(!parent.ok && parent.error.message).toContain('one line');

        const child = render(['- [ ] 親', '    - ${["a", "b"].join("\r")}']);
        expect(child.ok && child.children).toEqual([
            { depth: 1, body: '- a' },
            { depth: 1, body: 'b' },
        ]);

        const tail = render(['- [ ] 親', '    - ${["a", "b"].join("\r")} tail']);
        expect(!tail.ok && tail.error.message).toContain('several lines');
    });

    it('evaluates the lines in document order, parent line included', () => {
        // 差し込みの代入 ${n = n + 1} は値を変えるので、行は書き手の読む順で
        // 走ることが要る。
        // 観測手段はエラーの発生順: 両方の行が失敗する形で、文書で先に
        // 読む行のエラーが返ることを pin する
        const result = render([
            '${start}',
            '- [ ] 親 ${end}',
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain("'start' is not set");
    });

    it('reports a failed expression instead of writing a partial instance', () => {
        // 2 相: 1 つでも評価に失敗したら、効果を 1 つも出さない
        const result = render([
            '- [ ] 親 ${start}',
            '    - [ ] 子',
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain("'start' is not set");
    });

    it('points the failure at the expression, not the line', () => {
        // 位置は行頭からの絶対位置で、しかも失敗した式そのものを指す
        const line = '- [ ] 親 ${start}';
        const result = render([line]);
        expect(!result.ok && result.error.span).toEqual({
            start: line.indexOf('start'),
            end: line.indexOf('start') + 'start'.length,
        });
    });
});

describe('a line that is only an interpolation', () => {
    it('takes the depth its value carries, as the canonical sample writes it', () => {
        // 差し込み行はカラム 0 に置かれ、階層は文字列の中に書かれる。LLM が
        // 実際に書いた形で、差し込みの値をそのまま（verbatim）書くのはこの形の
        // ためである
        const result = render([
            '- [ ] 週次レビュー',
            '${["    - [ ] 仕事", "    - [ ] 健康"].join("\n")}',
        ]);
        expect(result).toEqual({
            ok: true,
            parentText: '- [ ] 週次レビュー',
            children: [
                { depth: 1, body: '- [ ] 仕事' },
                { depth: 1, body: '- [ ] 健康' },
            ],
            cells: new Map(),
        });
    });

    it('is not a second root, so the static rules leave it alone', () => {
        const body = parseGenBody([
            '- [ ] 親',
            '${"    - [ ] 子"}',
        ], 1);
        // 深さ 0 でも親候補にならないので multiple-roots も root-not-a-task も出ない
        expect(body.diagnostics).toEqual([]);
        expect(body.parent?.text).toBe('- [ ] 親');
        expect(body.children).toHaveLength(1);
    });

    it('can be the generated task itself when its value says so', () => {
        const result = render(['${"- [ ] 生成された親"}']);
        expect(result).toMatchObject({ ok: true, parentText: '- [ ] 生成された親' });
    });

    it('refuses two lines at the top level, whoever produced them', () => {
        const result = render(['${["- [ ] a", "- [ ] b"].join("\n")}']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('one task');
    });

    it('refuses a top-level line that is not a checkbox', () => {
        const result = render(['${"ただのテキスト"}']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('checkbox');
    });
});

describe('renderGenBody — the js section', () => {
    it('runs the section first and lets the body read what it left', () => {
        expect(render([
            '<js>',
            'const areas = ["仕事", "健康"]',
            'const rows = areas.map(a => "    - [ ] " + a).join("\\n")',
            '</js>',
            '- [ ] 週報',
            '${rows}',
        ])).toEqual({
            ok: true,
            parentText: '- [ ] 週報',
            children: [
                { depth: 1, body: '- [ ] 仕事' },
                { depth: 1, body: '- [ ] 健康' },
            ],
            cells: new Map(),
        });
    });

    // 文書順が規則そのもの。後続の差し込みは更新後の値を見る。
    it('reads the body in document order, updates included', () => {
        expect(render([
            '<js>', 'let n = 0', '</js>',
            '- [ ] 第${n += 1}回',
            '    - [ ] その次は第${n + 1}回',
        ])).toMatchObject({
            ok: true,
            parentText: '- [ ] 第1回',
            children: [{ depth: 1, body: '- [ ] その次は第2回' }],
        });
    });

    it('lets a function the section declared build a line', () => {
        expect(render([
            '<js>',
            'const title = n => "- [ ] 第" + n + "回"',
            '</js>',
            '${title("3")}',
        ])).toMatchObject({ ok: true, parentText: '- [ ] 第3回' });
    });

    // 失敗は結果であって例外ではない。2 相なので、ここで落ちれば何も書かれない。
    it('hands back the failure rather than throwing it', () => {
        const result = render(['<js>', 'const n = 1 / 0', '</js>', '- [ ] 週報']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('Division by zero');
    });

    it('stops a section that will not stop on its own', () => {
        const result = render(['<js>', 'let n = 0', 'while (true) { n = n + 1 }', '</js>', '- [ ] 週報']);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('ran past');
    });

    it('refuses more lines than a task can be', () => {
        const result = render([
            '<js>',
            'let rows = []',
            'for (let i = 0; i < 300; i += 1) { rows = rows.concat(["    - [ ] row"]) }',
            'const body = rows.join("\\n")',
            '</js>',
            '- [ ] 週報',
            '${body}',
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('more than 200 lines');
    });

    // 1 ソース行が複数行の値で複数エントリに展開されるので、深い行が最後に
    // 来るとは限らない。最後の 1 本だけを見ると素通りする。
    it('refuses a deep line even when a shallow one follows it', () => {
        const result = render([
            '<js>',
            `const rows = ["${' '.repeat(4 * 12)}- [ ] 底", "    - [ ] 浅"].join("\\n")`,
            '</js>',
            '- [ ] 週報',
            '${rows}',
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('levels deep');
    });

    it('refuses a line nested deeper than a task can hold', () => {
        const result = render([
            '<js>',
            `const deep = "${' '.repeat(4 * 11)}- [ ] 底"`,
            '</js>',
            '- [ ] 週報',
            '${deep}',
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error.message).toContain('levels deep');
    });
});

describe('renderGenBody — the cells the command carries', () => {
    const withCells = (lines: string[], cells: [string, Value][]) =>
        renderGenBody(parseGenBody(lines, 1, new Map(cells.map(([n, v]) => [n, v.type as StaticType]))),
            { ...ctx(), cells: new Map(cells) });

    it('reaches a cell with no section written at all', () => {
        // 設計が先頭に置く形（1 行のカウンタ）。セクションが無い block でも
        // セルに届かないと、この形は書けない。
        const result = withCells(['- [ ] 第${state.n = state.n + 1}回'], [['n', { type: 'number', value: 3 }]]);
        expect(result).toMatchObject({ ok: true, parentText: '- [ ] 第4回' });
        expect(result.ok && result.cells.get('n')).toEqual({ type: 'number', value: 4 });
    });

    it('carries what the section wrote, not what the line started from', () => {
        const result = withCells(
            ['<js>', 'state.n = state.n + 10', '</js>', '- [ ] 第${state.n}回'],
            [['n', { type: 'number', value: 3 }]]);
        expect(result).toMatchObject({ ok: true, parentText: '- [ ] 第13回' });
        expect(result.ok && result.cells.get('n')).toEqual({ type: 'number', value: 13 });
    });

    it('leaves a cell the block never touched as it was', () => {
        const result = withCells(['- [ ] 週報'], [['n', { type: 'number', value: 3 }]]);
        expect(result.ok && result.cells.get('n')).toEqual({ type: 'number', value: 3 });
    });

    it('hands back only what the flow line declared', () => {
        // セクションが作った束縛は状態ではない。持ち帰る名前をフロー行の
        // 宣言に限ることが、状態がどこにあるかを行の上に留める。
        const result = withCells(
            ['<js>', 'const m = 99', '</js>', '- [ ] 週報'],
            [['n', { type: 'number', value: 3 }]]);
        expect(result.ok && [...result.cells.keys()]).toEqual(['n']);
    });

    it('lets a value of another type land in a cell, for the planner to refuse', () => {
        // 実行は止めない。印字できるかどうかは書き戻しの直前で 1 回だけ見る。
        const result = withCells(
            ['<js>', 'state.n = [1, 2]', '</js>', '- [ ] 週報'],
            [['n', { type: 'number', value: 3 }]]);
        expect(result.ok && result.cells.get('n')?.type).toBe('array');
    });

    it('writes nothing into the store it was handed', () => {
        // 失敗した発火は状態を動かさない。それを守るのは、持ち帰った値を
        // ok を見てから読む呼び出し側で、渡した表が書き換わっていては守れない。
        const handed = new Map<string, Value>([['n', { type: 'number', value: 3 }]]);
        const result = renderGenBody(
            parseGenBody(['- [ ] 第${state.n = state.n + 1}回'], 1, new Map([['n', 'number' as StaticType]])),
            { ...ctx(), cells: handed });
        expect(result.ok && result.cells.get('n')).toEqual({ type: 'number', value: 4 });
        expect(handed.get('n')).toEqual({ type: 'number', value: 3 });
    });
});

describe('renderGenBody — a name in scope and a cell of the same name', () => {
    /**
     * What the editor says of the block, and what the render makes of it.
     *
     * Both read the same lines against the same cells, so a block the checker
     * passes has to render and one it refuses has to fail: the planner fires
     * on the checker's word, and a render that answered otherwise would write
     * a value the editor never warned about.
     */
    const scene = (lines: string[], cells: [string, Value][] = [['n', { type: 'number', value: 1 }]]) => {
        const body = parseGenBody(lines, 1, new Map(cells.map(([n, v]) => [n, v.type as StaticType])));
        const errors = body.diagnostics.filter(d => d.severity === 'error').map(d => d.code);
        const result = renderGenBody(body, { ...ctx(), cells: new Map(cells) });
        return {
            errors,
            line: result.ok ? result.parentText : null,
            cell: result.ok ? result.cells.get('n') : undefined,
            failed: result.ok ? null : result.error.code,
        };
    };
    const num = (value: number): Value => ({ type: 'number', value });

    it('reads the declaration as n and the cell as state.n', () => {
        expect(scene(['<js>', 'let n = 5', '</js>', '- [ ] ${n} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 5 1', cell: num(1), failed: null });
    });

    it('writes state.n to the cell beside a declaration of n', () => {
        expect(scene(['<js>', 'let n = 5', 'state.n = 9', '</js>', '- [ ] ${n} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 5 9', cell: num(9), failed: null });
    });

    it('works the same with a declaration of another name', () => {
        expect(scene(['<js>', 'let m = 5', 'state.n += 1', '</js>', '- [ ] ${m} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 5 2', cell: num(2), failed: null });
    });

    it('writes the cell beside a const of its name', () => {
        expect(scene(['<js>', 'const n = 5', 'state.n += 1', '</js>', '- [ ] ${n} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 5 2', cell: num(2), failed: null });
    });

    it('reads the cell beside a function of its name', () => {
        expect(scene(['<js>', 'const n = x => x * 10', '</js>', '- [ ] ${n(3)} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 30 1', cell: num(1), failed: null });
    });

    it('reaches the cell from inside a block that declares n', () => {
        expect(scene(['<js>', 'if (true) {', '    let n = 5', '    state.n = 7', '}', '</js>', '- [ ] ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 7', cell: num(7), failed: null });
        expect(scene(['<js>', 'let k = 0', 'if (true) {', '    let n = 5', '    k = state.n', '}', '</js>', '- [ ] ${k} ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 1 1', cell: num(1), failed: null });
    });

    it('writes the cell from a loop whose variable is n', () => {
        expect(scene(['<js>', 'for (const n of [7]) {', '    state.n = n', '}', '</js>', '- [ ] ${state.n}']))
            .toEqual({ errors: [], line: '- [ ] 7', cell: num(7), failed: null });
    });

    it('reads the cell inside a function whose parameter is n', () => {
        expect(scene(['- [ ] ${[7].map(n => n * 10 + state.n).join("")}']))
            .toEqual({ errors: [], line: '- [ ] 71', cell: num(1), failed: null });
        expect(scene(['<js>', 'const f = n => n * 10 + state.n', '</js>', '- [ ] ${f(7)}']))
            .toEqual({ errors: [], line: '- [ ] 71', cell: num(1), failed: null });
    });

    it('does not read a cell through a bare name', () => {
        expect(scene(['- [ ] ${n}']))
            .toEqual({ errors: ['expr.cell-needs-state'], line: null, cell: undefined, failed: 'eval.unbound-name' });
        expect(scene(['<js>', 'let k = n', '</js>', '- [ ] ${k}']))
            .toEqual({ errors: ['expr.cell-needs-state'], line: null, cell: undefined, failed: 'eval.unbound-name' });
    });

    it('says an assignment means nothing with neither a cell nor a section', () => {
        // 書ける scope が無い所の代入。セルの無いコマンドの本文行がこれに当たる。
        expect(scene(['- [ ] ${n = 1}'], []))
            .toEqual({ errors: ['stmt.assign-undeclared'], line: null, cell: undefined, failed: 'eval.assign-not-here' });
    });

    it('refuses a cell the command does not declare, beside a declaration of its name', () => {
        expect(scene(['- [ ] ${state.x}']))
            .toEqual({ errors: ['expr.unknown-cell'], line: null, cell: undefined, failed: 'eval.unknown-cell' });
        expect(scene(['<js>', 'let x = 0', 'state.x = 1', '</js>', '- [ ] ${x}']))
            .toEqual({ errors: ['expr.unknown-cell'], line: null, cell: undefined, failed: 'eval.unknown-cell' });
    });

    it('refuses a cell when the command declares none', () => {
        expect(scene(['- [ ] 第${state.n = state.n + 1}回'], []))
            .toEqual({
                errors: ['expr.no-cells-declared', 'expr.no-cells-declared'],
                line: null, cell: undefined, failed: 'eval.unknown-cell',
            });
    });
});
