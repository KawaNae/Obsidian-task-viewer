# Public API (Experimental)

> [!WARNING]
> Public API は試験的機能です。メソッドのシグネチャや返却型は今後変更される可能性があります。

他のプラグインや DataviewJS から本プラグインの機能にアクセスできます。

## アクセス方法

```javascript
const api = app.plugins.plugins['obsidian-task-viewer'].api;
```

## パラメータの規則

- 問い合わせの引数は、どれも FilterState の条件を1つ足す略記です。`date` は `period overlaps <date>`、`from`/`to` は `period overlaps { from, to }`、単純フィルタ（`tag`、`status` ほか）はそれぞれの条件です。`filter`、`filterFile` とあわせて全て「かつ」で重なり、全てを満たすタスクを返します
- `status`、`tag`、`color`、`type` は、配列のほかにカンマ区切りの文字列も受けます（`status: 'x,-'` は `['x', '-']` と同じ）
- `start`/`end`/`due` は作成と更新ではタスク自身のフィールドです。問い合わせの `due` は `due equals <date>` で、窓ではありません
- 未知のパラメータキーはエラーになります（近いキー名の候補を提示します）。サイレントに無視されることはありません
- 必須のパラメータが無いか空文字列なら、`Missing required parameter: id` のエラーになります
- `filter` / `filterFile` で渡す FilterState も境界で検証されます（[FilterState](#filterstate) の「読めない条件」）

### 日付と時刻

`start`、`end`、`due` と、`date`、`from`、`to`、単純フィルタの `due`、FilterState の日付の値は、次のように読みます。

| 形 | 例 | 使える所 |
|----|----|----------|
| `YYYY-MM-DD` | `2026-03-15` | すべて |
| `YYYY-MM-DD HH:mm`、`YYYY-MM-DDTHH:mm` | `2026-03-15 14:00` | すべて。`date`、`from`、`to`、単純フィルタの `due`、FilterState では日の窓でなく、その瞬間を指します |
| `HH:mm` | `14:00` | `start`、`end`。`due` は日付が要ります |
| プリセット | `today`、`thisWeek`、`next7days` | `date`、`from`、`to`、単純フィルタの `due`、FilterState（`{ preset, n? }`） |

- 日付は実在する日でなければなりません。`2026-02-30` や `2026-13-01` はエラーです（`start must be a day that exists, got: "2026-02-30"`）
- 時刻は `9:40` を `09:40` と読みます。`25:00` はエラーです
- 全角の数字と記号は半角として読みます（`２０２６ー０３ー１５` は `2026-03-15`）。日付の中のハイフンに似た字（`ー`、`−`、`‐`、`–`、`—`）は `-` と読みます。値の前後の空白は落とします
- `create` も `update` も、時刻だけの `due`（`due: '17:00'`）は `due must include a date` で拒みます
- プリセットは大文字小文字を問いません: `today`、`thisWeek`、`nextWeek`、`pastWeek`、`thisMonth`、`thisYear`、`next<N>days`（例: `next7days`）

### 数

`limit`、`dayOffset`、`count` は整数でなければなりません。`1.5` や `NaN` はエラーです（`limit must be a whole number, got: "1.5"`）。範囲は `limit` が 0 以上、`count` が 1 以上です。`limit: Infinity` は無制限です。

### エラー

メソッドは `TaskApiError` を投げます。このクラスは外から import できないので、`e.name === 'TaskApiError'` で見分けます。

- `message` は理由の文に `— See api.help() for reference` を付けたものです。`rawMessage` はその前の文だけです
- 値の読み（日付、時刻、数）、必須のパラメータ、窓（`date`、`from`、`to`）、`list`、`sort` のエラーは、`param` にそのキーを持ちます（例: `{ param: 'dayOffset' }`）
- 未知のキー、`filter` と `filterFile` の中身、`property` の形、`status` の文字、改行、見つからないファイルのエラーは、`param` を持ちません
- 文は英語で、値を引用します: `dayOffset must be a whole number, got: "1.5"`、`Invalid filter: filters[0]: Unknown filter property: priority. Available: ...`

## タスク ID

`id`、`parentId`、`childIds` の ID は、行ごとに次のどちらかの形をとります。

| 形 | 付く行 | 使える間 |
|----|--------|----------|
| `パス#^id`（例: `DailyNotes/2026-03-15.md#^review`） | 行末に `^id` があり、同じ `^id` の行がそのファイルに他に無い行 | その `^id` がファイルでその行だけにある間。外での編集や再起動をまたいで使えます |
| 読みの名前（例: `tv-inline:DailyNotes/2026-03-15.md:n:…:4`） | それ以外の行 | ファイルがプラグインの外で変わるか、プラグインが読み込み直されるまで |

- 読みの名前は、一覧を取ったときの一時的な受け取り証です。保存して後で使わないでください。使う前に `list` などで取り直してください
- 読みの名前は、ファイルの内容が元に戻っても使えるようになりません。外での編集で内容を戻したときも、プラグインを読み込み直したとき（Obsidian の再起動を含む）も、前の名前は見つからない ID になります
- ID を長く保ちたいタスクには、行末に `^id` を付けてください（例: `- [ ] Weekly review ^review`）
- `update` は書いたあとのタスクを返します。読みの名前の行では、返った `id` が次に使う ID です
- `パス#^id` で書き込むと、ファイルが外で変わっていても、プラグインがノートを読み直してから、その `^id` の行に書きます
- 読みの名前で書き込むと、ファイルが外で変わっていれば書かずにエラーになります。`list` などで ID を取り直してから、やり直してください
- 見つからない ID は `TaskApiError` になります。`パス#^id` では `no line of <パス> carries ^<id> alone`、読みの名前では `an ID without a ^id lasts only until its file changes or the plugin reloads; list the tasks again` と理由を添えます

## メソッド一覧

| メソッド | 説明 | 同期/非同期 |
|---------|------|-----------|
| `api.list(params?)` | タスク一覧 | async |
| `api.today(params?)` | 本日のタスク（`list` に `date: 'today'`） | async |
| `api.get({ id })` | 単一タスク取得 | sync |
| `api.create({ file, content, ... })` | インラインタスク作成 | async |
| `api.update({ id, ... })` | タスク更新 | async |
| `api.delete({ id })` | タスク削除 | async |
| `api.duplicate({ id, ... })` | タスク複製 | async |
| `api.tasksForDateRange({ from, to, ... })` | 日付範囲のタスク取得 | async |
| `api.categorizedTasksForDateRange({ from, to, ... })` | 日付範囲のタスク（分類済み） | async |
| `api.insertChildTask({ parentId, content })` | 子タスク挿入 | async |
| `api.getStartHour()` | startHour設定値取得（問い合わせの `startHour` で変わらない） | sync |
| `api.onChange(callback)` | タスク変更の購読 | sync |
| `api.help()` | API リファレンス表示 | sync |

`update`、`delete`、`duplicate`、`insertChildTask` は、読み取り専用のタスクを拒みます。読み取り専用のタスクは、Tasks と Day Planner の書き方の行（`parserId` が `tasks-plugin` か `day-planner`）です。エラーの文は `Task <ID> is read-only (parserId=tasks-plugin)` です。

## list / today

```javascript
// 全タスク（デフォルト100件）
const result = await api.list();

// フィルタ付き
const result = await api.list({
  tag: 'work',           // string または string[]
  status: ['x', '-'],    // string または string[]
  date: 'today',         // YYYY-MM-DD またはプリセット
  sort: [{ property: 'startDate', direction: 'asc' }],
  limit: 50,
});

// FilterState JSON ファイルでフィルタ
const result = await api.list({ filterFile: 'filters/exact-tag.json' });

// ビューテンプレート + ピン留めリスト指定
const result = await api.list({ filterFile: 'templates/work.md', list: 'urgent' });

// 本日のタスク
const result = await api.today({
  leaf: true,
  sort: [{ property: 'startDate' }],
});

// 本日の work のタスク
const result = await api.today({ tag: 'work' });

// FilterState と窓を重ねる（今週の work のタスク）
const result = await api.list({
  filter: { logic: 'and', filters: [{ property: 'tag', operator: 'includes', value: ['work'] }] },
  date: 'thisWeek',
});

// 暦日で問う（この呼び出しだけ日の境目を 0 時に）
const result = await api.list({ date: '2026-03-15', startHour: 0 });
```

`filterFile`、`filter`、単純フィルタ、窓（`date`、`from`、`to`）は全て「かつ」で重なります。どれも読んで検査するので、読めない値は、ほかに何を渡してもエラーです。`list` は `filterFile`（`.md` のテンプレート）と一緒でなければならず、`filterFile` なしで渡すと `'list' requires 'filterFile' (a .md view template)` のエラーです。テンプレートは、そのビューが読むのと同じ形で読みます。ピン留めリストは、テンプレートのビューのサイドバーにあるリストの枠です。Timeline、Calendar、Kanban のテンプレートが持ちます。Kanban の列はリストではないので、`list` で指せません。ピン留めリストは、`sort` が無ければリストに保存された並べ替えで並びます（ビューと同じ並び）。ほかの引数を重ねても同じです。

`filterFile` は、次のときにエラーです。

- ファイルが無い（`Filter file not found: <パス>`）
- 拡張子が `.json` でも `.md` でもない
- `.json` が JSON として読めないか、条件を1つも持たない（`no conditions found`）
- `.md` のテンプレートがフィルタを持たない
- テンプレートにピン留めリストがあるのに `list` を省いた。文はリストの名前を並べます（`Template has pinned lists. Name one with 'list': urgent`）

`date` は期間の条件 `period overlaps <date>`、`from` と `to` は `period overlaps { from, to }` の略記です。片方だけなら、その側だけの開いた範囲です。`date` と `from`/`to` を一緒に渡すとエラーで、`from` が `to` より後の範囲もエラーです（`from 2026-10-10 is after to 2026-10-01`）。日時の値（`2026-10-04 10:00`）は、その瞬間に期間がかかるタスクに当たります。

`list`、`today`、`tasksForDateRange` 系の窓は、タスクの期間が startHour を考慮した visual な日（ビューと同じ基準）と重なるかで判定します。時刻の無い終了日はその日を含みます（`@2026-10-01>2026-10-04` は 10/04 に当たる）。締切だけのタスクは締切を終了とみなした期間（締切の日、時刻付きの締切なら締切の前の1時間）で当たります。

`leaf` は子タスクを持たないタスクです。チェックボックスの無い子の行やリンクは子タスクに数えません。`today` の `leaf` も同じです。

`filterFile` を使う問い合わせは、ビューと同じく検証エラーのあるタスク（例: 終了が開始より前、実在しない日付）を外します。`filterFile` を使わない `list` と `tasksForDateRange` 系は、検証エラーのあるタスクも返します。

**ListParams:**

| パラメータ | 型 | 説明 |
|-----------|-----|------|
| `file` | `string` | ファイルパスで絞り込み（`.md` は補われる） |
| `status` | `string \| string[]` | ステータス文字。未完了は `' '` か `'none'` |
| `tag` | `string \| string[]` | タグ名（下位のタグも含む） |
| `content` | `string` | コンテンツ部分一致 |
| `date` | `string` | 期間がこの日と重なるタスク（`period overlaps`） |
| `from` | `string` | 窓の始めの日。期間がこの日以降と重なるタスク |
| `to` | `string` | 窓の終わりの日。期間がこの日以前と重なるタスク |
| `due` | `string` | 締切日 = 指定値 |
| `leaf` | `boolean` | 子なしタスクのみ |
| `property` | `string` | カスタムプロパティ（`key:value`）。値が `value` を含むタスク（条件の `contains`）。`key` は大文字と小文字を区別しない（下の「プロパティの値の比べ方」） |
| `color` | `string \| string[]` | カード色 |
| `type` | `string \| string[]` | タスク notation（`taskviewer`, `tasks`, `dayplanner`） |
| `root` | `boolean` | 親タスクを持たないタスクのみ |
| `filter` | `FilterState` | 完全なフィルタ定義（ほかの引数と「かつ」） |
| `filterFile` | `string` | vault 内フィルタファイルパス（`.json` / `.md` テンプレート。ほかの引数と「かつ」） |
| `list` | `string` | ピン留めリスト名（`filterFile` が `.md` テンプレートの場合）。テンプレートのビューのサイドバーにあるリストの名前で、Kanban の列は指せない。テンプレートのビューのフィルタは、そのリストの「ビューフィルターを適用」がオンのときだけ重ねる（ビューの表示と同じ） |
| `startHour` | `number` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |
| `sort` | `ApiSortRule[]` | ソートルール |
| `limit` | `number` | 最大件数（デフォルト: 100, 0=件数のみ, Infinity=無制限） |

**TodayParams:** `ListParams` から `date`、`from`、`to` を除いたものです。`today` は `list` に `date: 'today'` を渡すのと同じで、ほかの引数も `list` と同じに読みます。`date`、`from`、`to` を渡すと、窓が2つになるのでエラーです（`Cannot use 'date' with today, which is date=today; use list date=2026-10-10`）。

| パラメータ | 型 | 説明 |
|-----------|-----|------|
| `file` | `string` | ファイルパスで絞り込み（`.md` は補われる） |
| `status` | `string \| string[]` | ステータス文字。未完了は `' '` か `'none'` |
| `tag` | `string \| string[]` | タグ名（下位のタグも含む） |
| `content` | `string` | コンテンツ部分一致 |
| `due` | `string` | 締切日 = 指定値 |
| `leaf` | `boolean` | 子なしタスクのみ |
| `property` | `string` | カスタムプロパティ（`key:value`）。値が `value` を含むタスク（条件の `contains`）。`key` は大文字と小文字を区別しない（下の「プロパティの値の比べ方」） |
| `color` | `string \| string[]` | カード色 |
| `type` | `string \| string[]` | タスク notation（`taskviewer`, `tasks`, `dayplanner`） |
| `root` | `boolean` | 親タスクを持たないタスクのみ |
| `filter` | `FilterState` | 完全なフィルタ定義（ほかの引数と「かつ」） |
| `filterFile` | `string` | vault 内フィルタファイルパス（`.json` / `.md` テンプレート。ほかの引数と「かつ」） |
| `list` | `string` | ピン留めリスト名（`filterFile` が `.md` テンプレートの場合） |
| `startHour` | `number` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |
| `sort` | `ApiSortRule[]` | ソートルール |
| `limit` | `number` | 最大件数（デフォルト: 100, 0=件数のみ, Infinity=無制限） |

`today` の「本日」は、startHour を考慮した今の visual な日付です。期間が本日の visual な日と重なるタスクを返します。締切だけのタスクは、締切を終了とみなした期間で当たります。

**ApiSortRule:** `{ property, direction? }`。`property` は次のいずれかで、`direction` は `'asc'`（既定）か `'desc'` です。値の無いタスクは `asc` で先に来ます。`sort` を渡さないときは `due`、`startDate`、`content` の順です。知らない `property` はエラーです（`Invalid sort: rules[0]: Unknown sort property: ...`）。

| property | 比べる値 |
|----------|----------|
| `content` | タスクの内容 |
| `due` | 実効の締切（見出しやノートから受け継いだものを含む）。時刻があれば時刻も比べ、日付だけの締切はその日の最後 |
| `startDate` | 期間の開始の瞬間。時刻まで比べ、日付だけの開始はその日の先頭 |
| `endDate` | 期間の終了の瞬間。時刻まで比べ、日付だけの終了はその日の最後 |
| `file` | ファイルパス |
| `status` | ステータス文字 |
| `tag` | タグ（受け継いだものを含む）の先頭 |

**戻り値: `TaskListResult`**

```typescript
{
  total: number;       // フィルタ後・limit適用前の総件数
  count: number;       // 返却件数 (= tasks.length)
  truncated: boolean;  // count < total
  limit: number | null; // 適用された limit (null = unlimited)
  tasks: NormalizedTask[];
}
```

## get

```javascript
const task = api.get({ id: 'DailyNotes/2026-03-15.md#^review' });
// => NormalizedTask
```

**GetParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `id` | ○ | `string` | タスクID |
| `startHour` | | `number` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |

ID が見つからない場合は `TaskApiError` をスローします。`startHour` を渡すと、その日の境目で `effective*` と `durationMinutes` を読みます。`@2026-10-04` は `startHour: 0` で `effectiveStartTime` `00:00`、`effectiveEndDate` `2026-10-05`、`effectiveEndTime` `00:00` です。

## create

```javascript
const result = await api.create({
  file: 'DailyNotes/2026-03-15.md',
  content: 'Weekly review',
  start: '2026-03-15T14:00',
  end: '15:00',
  due: '2026-03-20',
  heading: 'Tasks',
});
// => { task: NormalizedTask }
```

**CreateParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `file` | ○ | `string` | 対象ファイル |
| `content` | ○ | `string` | タスクの内容 |
| `start` | | `string` | 開始日時（`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`, `HH:mm`） |
| `end` | | `string` | 終了日時 |
| `due` | | `string` | 締切（`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`）。時刻は日付の後にだけ付けられます。時刻だけはエラーです |
| `status` | | `string` | ステータス文字（デフォルト: ` `）。`'none'` で未完了（` `） |
| `heading` | | `string` | 挿入先見出し。レベルを問わず、Obsidian のリンク `[[#見出し]]` と同じ比べ方で探します。見出しの下の先頭か末尾かは設定「見出しの下に行を足す位置」に従います。見出しが無ければ、ノートの末尾に設定のレベルで作ります。同じ名前の見出しが 2 つ以上あれば書き込みません |

`file` のノートが無いと `File not found: <パス>` のエラーです。`status` は1文字か `'none'` で、2文字以上はエラーです。`content` と `heading` に改行（`\r`、`\n`）があるとエラーです。

## update

```javascript
const result = await api.update({
  id: 'DailyNotes/2026-03-15.md#^review',
  status: 'x',
  content: 'Updated content',
});
// => { task: NormalizedTask }
```

**UpdateParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `id` | ○ | `string` | タスクID |
| `content` | | `string` | 新しい内容。`'none'` も文字列としてそのまま書きます |
| `start` | | `string` | 新しい開始日時。`'none'` で消します |
| `end` | | `string` | 新しい終了日時。`'none'` で消します |
| `due` | | `string` | 新しい締切。時刻は日付の後にだけ付けられます。`'none'` で消します |
| `status` | | `string` | 新しいステータス文字。`'none'` で未完了（` `）に戻します |

値の形と、`status` と `content` の検査は create と同じです。`start` と `end` に `HH:mm` だけを渡すと、日付はそのままで時刻だけを変えます（`@2026-08-18T09:00>10:00` に `start: '14:00', end: '15:30'` で `@2026-08-18T14:00>15:30`）。

`status` を完了扱いの文字にすると、その行の `==>` のコマンドが同じ書き込みで発火します（[コマンド](commands.md)）。

## delete

```javascript
const result = await api.delete({ id: 'DailyNotes/2026-03-15.md#^review' });
// => { deleted: 'DailyNotes/2026-03-15.md#^review' }
```

タスクの行を、その子の行ごと消します。`==>` のコマンドは発火しません。

**DeleteParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `id` | ○ | `string` | タスクID |

## duplicate

`dayOffset` が複写を並べる軸を決め、`count` が本数を決めます。

```javascript
// 元の続きに1つ。元が 10:00>11:30 なら複写は 11:30>13:00
const result = await api.duplicate({ id: 'DailyNotes/2026-03-15.md#^review' });
// => { duplicated: 'DailyNotes/2026-03-15.md#^review' }

// 元の続きに3つ、時刻を連ねる（11:30>13:00、13:00>14:30、14:30>16:00）
const result = await api.duplicate({ id: 'DailyNotes/2026-03-15.md#^review', count: 3 });

// 日付を1日ずらして3つコピー（元の直前、新しい日付が上）
const result = await api.duplicate({ id: 'DailyNotes/2026-03-15.md#^review', dayOffset: 1, count: 3 });
```

`dayOffset` を指定しない複写は、元タスクの続きに置かれます。**実効 end から始まり、長さを保ちます**。end を書いていないタスクの実効 end は開始の1時間後です。複写は元タスクとその子行の後ろに入り、`count` が2以上ならその長さぶんずつ連なります。

時刻を持たないタスク（終日、日数の範囲、日付なし）はずらす先が無いので、複写は同じ行がそのまま増えます。位置は同じく元タスクの続きです。

子の行は日付や時刻を含めてそのまま写されます。日をずらす複写は、start と end と同じ日数だけ due もずらします。新しいタスクとして毎回の締め切りが要るからです。時刻の軸の複写は due をずらしません。

**DuplicateParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `id` | ○ | `string` | タスクID |
| `dayOffset` | | `number` | 日付シフト日数（整数。デフォルト: 0。0 なら時刻の軸で連ねる。それ以外は最初の複写をその日数ずらし、次からは1日ずつ後へ。負なら前の日へ） |
| `count` | | `number` | コピー数（1 以上の整数。デフォルト: 1） |

## tasksForDateRange

```javascript
const result = await api.tasksForDateRange({
  from: '2026-03-01',
  to: '2026-03-31',
  tag: 'work',
  sort: [{ property: 'startDate', direction: 'asc' }],
});
// => TaskListResult（list と同じ { total, count, truncated, limit, tasks }）
```

`list` に `from` と `to` を渡すのと同じで、`from` と `to` が必須なことだけが違います。visual な期間が窓と重なるタスクを返します。締切だけのタスクは、締切を終了とみなした期間で当たります。プリセットは期間の全体をとります（`from: 'thisWeek', to: 'thisWeek'` はその週）。単純フィルタ、`filter`、`filterFile` は窓と「かつ」で重なります。

**TasksForDateRangeParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `from` | ○ | `string` | 窓の始めの日（`list` の `from` と同じ） |
| `to` | ○ | `string` | 窓の終わりの日（`list` の `to` と同じ） |
| `file` | | `string` | ファイルパス（`.md` は補われる） |
| `status` | | `string \| string[]` | ステータス文字。未完了は `' '` か `'none'` |
| `tag` | | `string \| string[]` | タグ名（下位のタグも含む） |
| `content` | | `string` | コンテンツ部分一致 |
| `due` | | `string` | 締切日 = 指定値 |
| `leaf` | | `boolean` | 子タスクを持たないタスクのみ |
| `property` | | `string` | カスタムプロパティ（`key:value`。`list` の `property` と同じ） |
| `color` | | `string \| string[]` | カード色 |
| `type` | | `string \| string[]` | タスク notation |
| `root` | | `boolean` | 親タスクを持たないタスクのみ |
| `filter` | | `FilterState` | フィルタ定義（ほかの引数と「かつ」） |
| `filterFile` | | `string` | フィルタファイル（`.json` / `.md` テンプレート。ほかの引数と「かつ」） |
| `list` | | `string` | ピン留めリスト名（`filterFile` が `.md` テンプレートの場合） |
| `startHour` | | `number` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |
| `sort` | | `ApiSortRule[]` | ソートルール |
| `limit` | | `number` | 最大件数（デフォルト: 100, 0=件数のみ, Infinity=無制限） |

## categorizedTasksForDateRange

```javascript
const result = await api.categorizedTasksForDateRange({
  from: '2026-03-01',
  to: '2026-03-31',
});
// => { "2026-03-01": { allDay: [...], timed: [...] }, ... }
```

日付範囲のタスクを日付ごとに allDay（終日）/ timed（時刻あり）に分類して返します。

日付への所属は、startHour を考慮した visual な日付（タイムラインのカード表示と同じ基準）で判定されます。締切だけのタスクは締切を終了とみなした期間を持ち、日付の締切は allDay、時刻付きの締切は timed に入ります。タスクは tasksForDateRange と同じ条件で集め、窓の visual な日ごとに並べます。`startHour` を渡すと、日の境目もその値で分けます。

**CategorizedTasksForDateRangeParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `from` | ○ | `string` | 窓の始めの日（`list` の `from` と同じ） |
| `to` | ○ | `string` | 窓の終わりの日（`list` の `to` と同じ） |
| `file` | | `string` | ファイルパス（`.md` は補われる） |
| `status` | | `string \| string[]` | ステータス文字。未完了は `' '` か `'none'` |
| `tag` | | `string \| string[]` | タグ名（下位のタグも含む） |
| `content` | | `string` | コンテンツ部分一致 |
| `due` | | `string` | 締切日 = 指定値 |
| `leaf` | | `boolean` | 子タスクを持たないタスクのみ |
| `property` | | `string` | カスタムプロパティ（`key:value`。`list` の `property` と同じ） |
| `color` | | `string \| string[]` | カード色 |
| `type` | | `string \| string[]` | タスク notation |
| `root` | | `boolean` | 親タスクを持たないタスクのみ |
| `filter` | | `FilterState` | フィルタ定義（ほかの引数と「かつ」） |
| `filterFile` | | `string` | フィルタファイル（`.json` / `.md` テンプレート。ほかの引数と「かつ」） |
| `list` | | `string` | ピン留めリスト名（`filterFile` が `.md` テンプレートの場合） |
| `startHour` | | `number` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |

## insertChildTask

```javascript
const result = await api.insertChildTask({
  parentId: 'DailyNotes/2026-03-15.md#^review',
  content: 'サブタスク',
});
// => { parentId: 'DailyNotes/2026-03-15.md#^review' }
```

親の最初の子として `- [ ] サブタスク` を挿入します。`content` に改行があるとエラーです。

**InsertChildTaskParams:**

| パラメータ | 必須 | 型 | 説明 |
|-----------|------|-----|------|
| `parentId` | ○ | `string` | 親タスクID |
| `content` | ○ | `string` | 子タスクの内容 |

## getStartHour

```javascript
const result = api.getStartHour();
// => { startHour: 5 }
```

設定の値を返します。問い合わせごとの上書きは、各メソッドの `startHour` で行い、この値は変わりません。

## onChange

```javascript
const unsubscribe = api.onChange(() => {
  console.log('Tasks changed');
});
// 購読解除
unsubscribe();
```

タスク変更を購読します。戻り値は購読解除関数です。

callback は、タスクが変わったことだけを知らせます。引数は渡りません。どのタスクが変わったかは、`list` などで読み直してください。

## help

API の詳細リファレンスを表示します。パラメータ、フィールド、フィルタの演算子、並べ替えの性質の一覧は、プラグインが使う表から作られます。

**エディタ（DataviewJS）で表示:**

```dataviewjs
const api = app.plugins.plugins['obsidian-task-viewer'].api;
dv.paragraph("```\n" + api.help() + "\n```");
```

**コンソール（DevTools: Windows と Linux は Ctrl+Shift+I、Mac は Cmd+Option+I）で表示:**

```javascript
console.log(app.plugins.plugins['obsidian-task-viewer'].api.help())
```

## FilterState

`filter` と `.json` のフィルタファイルが受け取る形です。ビューのフィルタメニューが保存する形と同じです。

```json
{
  "logic": "and",
  "filters": [
    { "property": "tag", "operator": "includes", "value": ["work"] },
    { "logic": "or", "filters": [
      { "property": "due", "operator": "onOrBefore", "value": { "preset": "today" } },
      { "property": "status", "operator": "includes", "value": ["!"] }
    ] }
  ]
}
```

- 条件は `{ property, operator, value?, target? }` です。`filters` にはグループ（`{ logic, filters }`）も入れられます
- 条件1つだけをそのまま渡すこともできます（`{ property: 'tag', operator: 'includes', value: ['work'] }`）

| property | 演算子 | 値 |
|----------|--------|-----|
| `file` | `includes`, `excludes` | `string[]`。ファイルパス全体 |
| `tag` | `includes`, `excludes`, `equals`, `only` | `string[]`。`includes` と `excludes` は下位のタグも含む（`work` は `work/x` にも当たる）。`equals` はそのタグちょうど、`only` はタスクのタグがこの集合だけ |
| `status` | `includes`, `excludes` | `string[]`。ステータス文字 |
| `content` | `contains`, `notContains` | `string`。大文字小文字を問わない部分一致 |
| `startDate` | `isSet`, `isNotSet`, `equals`, `before`, `after`, `onOrBefore`, `onOrAfter` | 日付 `'YYYY-MM-DD'`、日時 `'YYYY-MM-DDTHH:mm'`、`{ preset, n? }`、範囲 `{ from?, to? }`（`equals` だけ）。タスクの開始の瞬間を、値の視覚日の窓と比べる（下の「日付の値の比べ方」） |
| `endDate` | `isSet`, `isNotSet`, `equals`, `before`, `after`, `onOrBefore`, `onOrAfter` | startDate と同じ。終了の瞬間を区間の終わりとして比べる |
| `due` | `isSet`, `isNotSet`, `equals`, `before`, `after`, `onOrBefore`, `onOrAfter` | startDate と同じ。締切の瞬間（受け継いだ締切を含む）を区間の終わりとして比べる |
| `period` | `overlaps`, `within`, `notOverlaps`, `notWithin` | 日付、日時、プリセット、範囲。開始から終了までの期間が、値の窓と重なるか、窓に含まれるか（とその否定）。期限は見ない。期間の無いタスクはどれにも当たらない。`target: parent` は受けない |
| `anyDate` | `isSet`, `isNotSet` | なし。開始、終了、締切のどれかがあれば set |
| `color` | `includes`, `excludes` | `string[]` |
| `linestyle` | `includes`, `excludes` | `string[]` |
| `length` | `lessThan`, `lessThanOrEqual`, `greaterThan`, `greaterThanOrEqual`, `equals`, `isSet`, `isNotSet` | `number` と `unit`（`'hours'` が既定、`'minutes'`）。実効の開始から終了まで |
| `notation` | `includes`, `excludes` | `string[]`。`taskviewer`、`tasks`、`dayplanner` |
| `parent` | `isSet`, `isNotSet` | なし |
| `children` | `isSet`, `isNotSet` | なし。子タスクだけを数える |
| `property` | `isSet`, `isNotSet`, `equals`, `contains`, `notContains` | `key` と `value`（`string`）。値の型に合わせて比べる（下の「プロパティの値の比べ方」） |

日付のプリセットは `today`、`thisWeek`、`nextWeek`、`pastWeek`、`nextNDays`（`n` で日数）、`thisMonth`、`thisYear` です。

### 日付の値の比べ方

- 日付とプリセットは視覚日（設定の startHour で始まる日）の窓です。`2026-10-04` は `[10/04 05:00, 10/05 05:00)`（startHour 5）
- 範囲 `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }` は、`from` の日の始まりから `to` の日の終わりまでの窓で、両端の日を含みます。端は日付、日時、プリセットのどれでもよく、片方を省くとその側は開いた窓になります。`{}` と、`from` が `to` より後の範囲はエラーです。開始、終了、締切の条件では `equals` だけが範囲を受けます（`'due' takes a range only with equals`）
- 開始は窓の中にあれば窓に属し、終了と締切は窓を閉じる側として比べます。`@2026-10-04` は「開始 = 10/04」「終了 = 10/04」に当たり、ちょうど `2026-10-05T05:00` の締切は 10/04 に属します
- 日時 `2026-10-04T10:00` は瞬間で、開始か終了かを問わず数で比べます。`@2026-10-04T09:00>10:00` は「終了 `before` 10:00」に当たらず、「`onOrBefore`」と「`equals`」に当たります。`@2026-10-04` は「開始 `before` `2026-10-04T10:00`」に当たります
- `period` に日時を1つ書くと、その瞬間に期間がかかっているタスク（開始 ≤ 瞬間 < 終了）に当たります
- 読み込んだ `YYYY-MM-DD HH:mm` は `YYYY-MM-DDTHH:mm` に直して保存します

### プロパティの値の比べ方

`property` の条件は、カスタムプロパティ（`key:: value`）を値の型に合わせて比べます。値は、見出しや、ノートの最初の見出しより上の行から受け継いだものを含みます。frontmatter のカスタムキーはタスクに受け継がれないので、当たりません。値の型の決まり方は [記法リファレンス](notation.md#値の型) にあります。

- `key` は大文字と小文字を区別しません。`area` は `Area:: lab` にも `AREA:: lab` にも当たります。文字の幅は揃えないので、全角の `ａｒｅａ` は別のキーです
- `value` も、行の値と同じ規則で型が決まります。`123` は数、`true` は真偽値、`"123"` のように値全体を引用符で囲んだ値はテキストです
- 数どうし、真偽値どうしは値で比べます。`equals 1` は `1` にも `1.0` にも当たり、`equals true` は `True` にも当たります
- テキストは、引用符を外し、大文字と小文字を区別せずに比べます。`equals lab` は `Lab` に当たり、`contains AB` も `Lab` に当たります
- 引用符なしの数や真偽値は、その綴りのテキストにも当たります。`equals 123` は数の `123` とテキストの `"123"` の両方に当たり、`equals "123"` はテキストの `"123"` だけに当たります
- `contains` は、数と真偽値を書かれた綴りで探します。`contains 1` は `10` にも `0x1F` にも当たります。引用符で囲んだ `value` はテキストだけを探します
- リストは項目ごとに比べます。`equals` と `contains` は、どれかの項目が当たれば当たります。`notContains` は、どの項目にも含まれないときに当たります。`contains a, b` は、項目 `a` と `b` のリストには当たりません
- `isSet` は、プロパティに値があるタスクに当たります。空のテキスト（`""`）と空のリスト（`[]`）は値があるものとして扱います
- `isNotSet` は、値のないプロパティ（`- key::`、`null`、`~`）のタスクと、どの層にもキーが無いタスクに当たります。値のないプロパティは `equals` にも `contains` にも当たりません
- `value` の空、`null`、`~` は、その綴りのテキストとして比べます。`equals ""` は空のテキストに当たり、値のないプロパティには当たりません。値のないプロパティは `isNotSet` で探します

### 否定と `target: parent`

- 否定の演算子（`excludes`、`notContains`、`isNotSet`）は、肯定の演算子（`includes`、`contains`、`isSet`）が当たらないタスクを通します。`period` の否定（`notOverlaps`、`notWithin`）は例外で、期間の無いタスクを通しません
- `period` の条件は `target` を受けません（`'period' asks about the task itself: it takes no target parent`）
- `"target": "parent"` は、条件をタスクの祖先（親、その親、…）に問います。肯定の演算子は、祖先のどれかが当たれば通ります。否定の演算子は、どの祖先も肯定に当たらないときに通ります。したがって、親の無いタスクは否定の条件を通り、肯定の条件を通りません
- 例: `{ property: 'tag', operator: 'excludes', value: ['archive'], target: 'parent' }` は、親か祖父のどちらかが `#archive` を持つタスクを外します

### 値を選んでいない条件

値を選んでいない条件（空の配列、日付の無い日付の条件、両端とも選んでいない範囲、数の無い `length`、`key` の無い `property`）は、すべてのタスクを通します。フィルタメニューで行を足したばかりの状態です。

### 読めない条件

次のような条件は読めません: 知らない `property`、その `property` が取らない演算子、形の合わない値（集合に文字列、実在しない日 `2026-02-30`、知らないプリセット、数でない `length`、`self` と `parent` 以外の `target`）。

- `filter` と `filterFile` では、エラーになります。文は場所を付けて、読めない所をすべて並べます（`Invalid filter: filters[1].filters[0]: ...; filters[2]: ...`）。`filter: {}` も `not a filter group` でエラーです
- 保存されたビュー、テンプレート、URI では、その条件を外して読み、通知します

## NormalizedTask フィールド

API が返すタスクオブジェクトのフィールド一覧です。CLI の `output-fields` でも同じ名前を使用します。

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `id` | `string` | タスクID |
| `file` | `string` | ファイルパス |
| `line` | `number` | 行番号 |
| `content` | `string` | タスクの内容 |
| `status` | `string` | ステータス文字 |
| `startDate` | `string \| null` | 生の開始日（YYYY-MM-DD） |
| `startTime` | `string \| null` | 生の開始時刻（HH:mm） |
| `endDate` | `string \| null` | 生の終了日 |
| `endTime` | `string \| null` | 生の終了時刻 |
| `due` | `string \| null` | 生の締切（`YYYY-MM-DD` か `YYYY-MM-DDTHH:mm`） |
| `tags` | `string[]` | タグ一覧（`#` なし。見出しやノートから受け継いだものを含む） |
| `parserId` | `string` | パーサー種別（`tv-inline`、`tasks-plugin`、`day-planner` のいずれか） |
| `parentId` | `string \| null` | 親タスクID |
| `childIds` | `string[]` | 子タスクID一覧 |
| `color` | `string \| null` | カードの色 |
| `linestyle` | `string \| null` | 線スタイル |
| `effectiveStartDate` | `string \| null` | 期間の開始の瞬間の暦の日付（`@2026-10-04` は `2026-10-04`） |
| `effectiveStartTime` | `string \| null` | 期間の開始の瞬間の時刻（`@2026-10-04` は startHour の `05:00`） |
| `effectiveEndDate` | `string \| null` | 期間の終了の瞬間の暦の日付（`@2026-10-04` は `2026-10-05`） |
| `effectiveEndTime` | `string \| null` | 期間の終了の瞬間の時刻（`@2026-10-04` は `05:00`。期間は終了の瞬間を含まない） |
| `effectiveDue` | `string \| null` | 受け継ぎを含む締切。行に無ければ見出しやノートの締切（フィルタと並べ替えの `due` はこの値） |
| `durationMinutes` | `number \| null` | 所要時間（分）。期間の開始から終了まで（フィルタの `length` と同じ。`@2026-10-04` と `@>>2026-10-04` は 1440）。日付も締切も無いタスクは `null` |
| `properties` | `Record<string, unknown>` | カスタムプロパティ。見出しや、ノートの最初の見出しより上の行から受け継いだ値を含む。frontmatter のカスタムキーは含まない。値は型に従う。型は、引用符のない YAML と同じ綴りで決まる。数は `number`（`0x1F` は 31）、真偽値（`true` `True` `TRUE` と、その false の3つ）は `boolean`、値なし（`- key::`、`null`、`~`）は `null`、リスト（行の下の入れ子の項目）は項目ごとに同じ型の配列、ほかは `string`。`"123"` のように値全体を引用符で囲んだ値は、引用符を外した `string`。キーは大文字と小文字を区別しないので、`Area` と `area` は1つのプロパティとして1つのキーで出る。キーの綴りは、効いている値を書いた層の綴り（見出しの下の `- Area:: desk` をタスクの `- AREA:: lab` が上書きすれば `AREA`）。タスクごとに綴りが違いうるので、キーは小文字にして照合するとよい。値の型の決まり方は [記法リファレンス](notation.md#値の型) |
| `flow` | `string \| null` | `==>` に続くフローのコマンドを正規の形で1行にしたもの（例: `every tue,fri`、[コマンド](commands.md)）。子の `- ==>` 行も含む。無ければ `null` |

## DataviewJS 使用例

```dataviewjs
const api = app.plugins.plugins['obsidian-task-viewer'].api;

// 本日のタスクをテーブル表示
const result = await api.today({ sort: [{ property: 'startDate' }] });
dv.table(
  ['Status', 'Time', 'Content'],
  result.tasks.map(t => [
    t.status === ' ' ? '⬜' : '✅',
    [t.effectiveStartTime, t.effectiveEndTime].filter(Boolean).join('–') || '—',
    t.content,
  ])
);
```

```dataviewjs
const api = app.plugins.plugins['obsidian-task-viewer'].api;

// 特定タグのタスクを一覧
const result = await api.list({ tag: 'reading', status: ' ' });
dv.list(result.tasks.map(t => `${t.content} (${t.due ?? 'no due'})`));
```

### 描き直しでのちらつき

Dataview は、保管庫のどのノートが変わっても、しばらくあとに（設定の `refreshEnabled` と `refreshInterval`。既定では約 2.5 秒後）dataviewjs のブロックを描き直します。描き直しの最初にブロックを空にし、そのあとでスクリプトが終わるのを待ちます。スクリプトの中に、ファイルの読み込みのような本当に待つ処理があると、空のブロックが数コマ描かれ、ブロックが縮んでまた戻ります（ちらつき）。本当に待たないスクリプトは、1 コマの中で描き終わるので、空の状態は描かれません。ちらつきは、ノートの中のブロックにも、サイドバーの markdown の枠に置いたブロックにも起きます。

空にする処理と待つ処理は Dataview のものなので、プラグインの側では直せません。ブロックのスクリプトが本当に待たないように書きます。

API の呼び出しは、次のとおりです。

- `list`、`today`、`tasksForDateRange`、`categorizedTasksForDateRange`: `filterFile` を渡さなければ、ファイルを読みません。`filterFile`（`list` を添えた場合も）を渡すと、フィルタのファイルを読むので、描き直しのたびに待つ処理が入ります。フィルタは `filter` や `tag` などのパラメータで渡すと、読まずに済みます
- `get`、`getStartHour`、`onChange`、`help`: 同期の関数で、待ちません
- `create`、`update`、`delete`、`duplicate`、`insertChildTask`: ノートを読み書きします。描き直しのたびに走る場所には置かず、ボタンなどの操作から呼びます

共有のスクリプトを `app.vault.adapter.read` で毎回読むと、ブロックのたびに待つ処理が入ります。ファイルの更新時刻が変わるまで、読んだ中身を覚えておくと、待たずに済みます。

```dataviewjs
const f = app.vault.getAbstractFileByPath('Scripts/shared.js');
const c = window.__sharedScript;
const src = c?.mtime === f.stat.mtime ? c.src
  : (window.__sharedScript = { mtime: f.stat.mtime, src: await app.vault.cachedRead(f) }).src;
const _m = { exports: {} };
new Function('module', 'exports', src)(_m, _m.exports);
```

更新時刻が前と同じなら、覚えた中身を使い、`await` が実行されません。変わったときだけ `cachedRead` で読みます。Dataview の版による違いは確かめていません。
