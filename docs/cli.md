# CLI (Experimental)

> [!WARNING]
> CLI サポートは試験的機能です。Obsidian v1.12.2+ の CLI API を使用しています。コマンド名やパラメータは今後変更される可能性があります。

Obsidian CLI から本プラグインのタスクデータにアクセスできます。Obsidian が起動中である必要があります。

## CLI の使い方

- ヘルプの表示: `obsidian help obsidian-task-viewer:list`
- `vault` は Obsidian フレームワークが管理するフラグです（本プラグインでは管理しません）
- ブーリアンフラグ（`leaf`, `root`）: フラグ名のみで有効化（例: `leaf` または `leaf=true`）
- 未知のフラグはエラーになります（近いフラグ名の候補を提示します）。ブーリアンフラグに値を付けた場合（`leaf=1` 等）もエラーです
- export-image だけは、フラグの扱いが違います。未知のフラグのエラーは候補を出さず、受けるフラグを全部並べます。`keep-open` は名前だけか `keep-open=true` で有効になり、ほかの値（`keep-open=1` など）はエラーにならず、付けないときと同じになります
- 値を空にしたフラグ（`limit=`、`due=` など）は、どのコマンドでも `<フラグ> must not be empty`（例: `limit must not be empty`）のエラーです。既定の値を使うときはフラグごと省きます
- 語彙の規則: 問い合わせのフラグは、どれも FilterState の条件を1つ足す略記で、全て「かつ」で重なります。`date` は `period overlaps <date>`、`from`/`to` は `period overlaps { from, to }` です。`start`/`end`/`due` は作成と更新ではタスク自身のフィールドで、問い合わせの `due` は `due equals <date>` です
- 値の検査（必須か、整数か、実在する日か）は Public API が1回だけ行います。CLI はフラグを API の型に直して渡すだけなので、文も API と同じです。ただしフラグの名前は CLI の綴りで出ます（`Missing required parameter: parent-id`）

## エラー

エラーは次の JSON で返ります。

```json
{ "error": "count must be at least 1, got: \"0\"", "help": "obsidian obsidian-task-viewer:help" }
```

## 値の書き方

- 日付は `YYYY-MM-DD` で、実在する日でなければなりません（`2026-02-30` はエラー）。日時は `YYYY-MM-DD HH:mm` か `YYYY-MM-DDTHH:mm`、時刻は `HH:mm` です。`9:40` は `09:40` と読みます
- 全角の数字と記号は半角として読みます。日付の中のハイフンに似た字（`ー`、`−` など）は `-` と読みます。値の前後の空白は落とします
- 整数のフラグ（`limit`、`count`、`day-offset`、export-image の `width`、`wait` など）は数字だけです。`3days` や `1.5` はエラーです

## 共通フラグ

| フラグ | 説明 | デフォルト | 受けるコマンド |
|-------|------|-----------|---------------|
| `format` | 出力形式: `json`, `tsv`, `jsonl` | `json` | `list`、`today`、`get`、`tasks-for-date-range` |
| `output-fields` | 出力フィールド（カンマ区切り。[出力フィールド](#出力フィールド)） | `id` | `list`、`today`、`get`、`tasks-for-date-range`、`create`、`update` |

`create` と `update` は書いたタスクを `{ "task": { … } }` の JSON で返すので、`format` を受けません。表に無いコマンドに渡したフラグは、ほかの知らないフラグと同じくエラーになります。

## タスク ID

`id` と `parent-id` に渡す ID、出力の `id`、`parentId`、`childIds` は、Public API と同じ形です（[api.md の「タスク ID」](api.md#タスク-id)）。

- 行末の `^id` がそのファイルでその行だけにある行は `パス#^id`（例: `DailyNotes/2026-03-15.md#^review`）で、外での編集や再起動をまたいで使えます
- それ以外の行は読みの名前で、ファイルがプラグインの外で変わるか、プラグインが読み込み直されるまでしか使えません。内容が元に戻っても使えるようにはなりません。保存して後で使わず、使う前に `list` などで取り直してください
- ID を長く保ちたいタスクには、行末に `^id` を付けてください
- `update` は書いたあとのタスクを返します。読みの名前の行では、返った `id` が次に使う ID です

## コマンド一覧

### list — タスク一覧

フィルタ・ソート・ページネーション付きでタスクを取得します。

```bash
obsidian obsidian-task-viewer:list tag=work format=json output-fields=content,status,startDate
```

**フィルタフラグ:**

| フラグ | 説明 | 例 |
|-------|------|-----|
| `file` | ファイルパスで絞り込み（`.md` は自動補完） | `file=DailyNotes/2026-03-15` |
| `status` | ステータス文字（カンマ区切り）。未完了は `none` か空白1文字 | `status=x,-`、`status=none`、`status=" "` |
| `tag` | タグ名（カンマ区切り、`#` は自動除去。下位のタグも含む） | `tag=work,reading` |
| `content` | コンテンツの部分一致 | `content=会議` |
| `date` | 期間がこの日と重なるタスク（`period overlaps`） | `date=today` |
| `from` | 窓の始めの日。期間がこの日以降と重なるタスク | `from=2026-03-01` |
| `to` | 窓の終わりの日。期間がこの日以前と重なるタスク | `to=2026-03-31` |
| `due` | 締切日 = 指定値 | `due=today` |
| `leaf` | 子タスクを持たないタスクのみ | `leaf` |
| `property` | カスタムプロパティ（`key:value` 形式）。値が `value` を含むタスク。キーは大文字と小文字を区別しない（比べ方は [api.md のプロパティの値の比べ方](api.md#プロパティの値の比べ方)） | `property=priority:high` |
| `color` | カード色で絞り込み（カンマ区切り） | `color=red,blue` |
| `type` | タスク notation で絞り込み | `type=taskviewer` |
| `root` | 親タスクを持たないタスクのみ | `root` |
| `filter-file` | FilterState JSON (.json) またはビューテンプレート (.md) | `filter-file=filters/tag.json` |
| `list` | ピン留めリスト名（`.md` テンプレート用）。テンプレートのビュー（Timeline、Calendar、Kanban）のサイドバーにあるリストの名前で、Kanban の列は指せない。ビューのフィルタは、リストの「ビューフィルターを適用」がオンのときだけ重ねる（ビューの表示と同じ） | `list=urgent` |
| `start-hour` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） | `start-hour=0` |

> `date` は期間の条件 `period overlaps <date>`、`from`/`to` は `period overlaps { from, to }` の略記です。窓と期間が重なるタスクが対象になります（例: 6/28〜7/2 のタスクは `from=2026-07-01` に含まれます）。片方だけなら、その側だけの開いた範囲です。`date` と `from`/`to` の同時指定と、`from` が `to` より後の範囲はエラーです。日時の値（`date="2026-10-04 10:00"`）は、その瞬間に期間がかかるタスクに当たります。
>
> list、today、tasks-for-date-range 系の窓は、期間が visual な日（タイムライン表示と同じ基準）と重なるかで判定します。時刻の無い終了日はその日を含みます。締切のみのタスクは締切を終了とみなした期間で当たります。
>
> `filter-file` は Public API にそのまま渡し、ファイルは API が読みます（[api.md の list](api.md#list--today)）。`filter-file`、単純フィルタフラグ、`date`/`from`/`to` は全て「かつ」で重なります。どれも読んで検査するので、読めない値はエラーです。`list` は `filter-file`（`.md` テンプレート）と一緒でなければならず、`list` だけを渡すと `'list' requires 'filter-file' (a .md view template)` のエラーです。ピン留めリストは、`sort` が無ければリストに保存された並べ替えで並びます（ビューと同じ並び）。ほかのフラグを重ねても同じです。`filter-file` を使うと、ビューと同じく検証エラーのあるタスクを外します。`filter-file` を使わなければ、検証エラーのあるタスクも返します。
>
> FilterState JSON の形、演算子、否定と `target: parent` の意味、読めない条件の扱いは [api.md の FilterState](api.md#filterstate) を参照してください。読めない条件を含むファイルはエラーです。

**ソート・ページネーション:**

| フラグ | 説明 | 例 |
|-------|------|-----|
| `sort` | ソートルール（`property[:direction]` カンマ区切り） | `sort=startDate:asc,due:desc` |
| `limit` | 最大件数（デフォルト: json は 100、tsv と jsonl は all。0=件数のみ, all=無制限） | `limit=50` / `limit=all` |

**ソート可能プロパティ:** `content`, `due`, `startDate`, `endDate`, `file`, `status`, `tag`（比べる値は [api.md の ApiSortRule](api.md#list--today)。`due` は受け継いだ締切で時刻も比べ、`startDate` と `endDate` は期間の開始と終了の瞬間を比べます）

### today — 本日のタスク

visual-date を考慮し、本日アクティブなタスク（日をまたぐタスクを含む）を取得します。`list date=today` と同じで、`list` のフラグを `date`、`from`、`to` のほかは全て受けます。`date`、`from`、`to` を渡すと、窓が2つになるのでエラーです。

```bash
obsidian obsidian-task-viewer:today output-fields=content,effectiveStartTime,effectiveEndTime
obsidian obsidian-task-viewer:today tag=work
```

| フラグ | 説明 |
|-------|------|
| `file` | ファイルパスで絞り込み |
| `status` | ステータス文字（カンマ区切り）。未完了は `none` か空白1文字 |
| `tag` | タグ名（カンマ区切り。下位のタグも含む） |
| `content` | コンテンツの部分一致 |
| `due` | 締切日 = 指定値 |
| `leaf` | 子タスクを持たないタスクのみ |
| `property` | カスタムプロパティ（`key:value` 形式。`list` の `property` と同じ） |
| `color` | カード色で絞り込み（カンマ区切り） |
| `type` | タスク notation で絞り込み |
| `root` | 親タスクを持たないタスクのみ |
| `filter-file` | FilterState JSON (.json) またはビューテンプレート (.md) |
| `list` | ピン留めリスト名（`.md` テンプレート用） |
| `start-hour` | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |
| `sort` | ソートルール |
| `limit` | 最大件数（デフォルト: json は 100、tsv と jsonl は all。0=件数のみ, all=無制限） |

### get — 単一タスク取得

```bash
obsidian obsidian-task-viewer:get id="DailyNotes/2026-03-15.md#^review" output-fields=content,status,startDate,due
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `id` | ○ | タスクID |
| `start-hour` | | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |

`start-hour` を渡すと、その日の境目で `effective*` を出します。`@2026-10-04` は `start-hour=0` で `effectiveStartTime` `00:00`、`effectiveEndDate` `2026-10-05`、`effectiveEndTime` `00:00` です。

### create — タスク作成

```bash
obsidian obsidian-task-viewer:create file=DailyNotes/2026-03-15.md content="Meeting" start="2026-03-15T14:00" end="15:00"
```

| フラグ | 必須 | 説明 | 例 |
|-------|------|------|-----|
| `file` | ○ | 対象ファイルパス | `file=DailyNotes/daily.md` |
| `content` | ○ | タスクの内容 | `content="Weekly review"` |
| `start` | | 開始日時 | `start=2026-03-15T14:00` |
| `end` | | 終了日時 | `end=15:00` |
| `due` | | 締切（時刻は日付の後にだけ付けられる） | `due=2026-03-20T17:00` |
| `status` | | ステータス文字（デフォルト: ` `。`none` で未完了） | `status=!` |
| `heading` | | 挿入先の見出し（探し方と置き場所は [API の create](api.md#create) と同じ） | `heading=Tasks` |

**日時の形式:** `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`, `YYYY-MM-DD HH:mm`, `HH:mm`（[値の書き方](#値の書き方)）。`due=17:00` のような時刻だけの締切は `due must include a date` のエラーです

**戻り値:** `{ "task": { "id": "DailyNotes/2026-03-15.md#^review", ... } }`（`output-fields` で選んだフィールド）

### update — タスク更新

```bash
obsidian obsidian-task-viewer:update id="DailyNotes/2026-03-15.md#^review" status=x
obsidian obsidian-task-viewer:update id="DailyNotes/2026-03-15.md#^review" start=none  # フィールドをクリア
```

**日時の形式:** create と同じです。

| フラグ | 必須 | 説明 |
|-------|------|------|
| `id` | ○ | タスクID |
| `content` | | 新しい内容（`none` も文字列として書く） |
| `start` | | 新しい開始日時（`none` でクリア） |
| `end` | | 新しい終了日時（`none` でクリア） |
| `due` | | 新しい締切（時刻は日付の後にだけ付けられる。`none` でクリア） |
| `status` | | 新しいステータス（`none` で未完了に戻す） |

**戻り値:** create と同じです。

### delete — タスク削除

```bash
obsidian obsidian-task-viewer:delete id="DailyNotes/2026-03-15.md#^review"
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `id` | ○ | タスクID |

**戻り値:** `{ "deleted": "DailyNotes/2026-03-15.md#^review" }`

### duplicate — タスク複製

`day-offset` が複写を並べる軸を決め、`count` が本数を決めます。

```bash
# 元の続きに1つ。元が 10:00>11:30 なら複写は 11:30>13:00
obsidian obsidian-task-viewer:duplicate id="DailyNotes/2026-03-15.md#^review"

# 元の続きに3つ、時刻を連ねる
obsidian obsidian-task-viewer:duplicate id="DailyNotes/2026-03-15.md#^review" count=3

# 日付を1日ずらして3つ（元の直前、新しい日付が上）
obsidian obsidian-task-viewer:duplicate id="DailyNotes/2026-03-15.md#^review" day-offset=1 count=3
```

`day-offset` を指定しない複写は、元タスクの続きに置かれます。**実効 end から始まり、長さを保ちます**。end を書いていないタスクの実効 end は開始の1時間後です。複写は元タスクとその子行の後ろに入り、`count` が2以上ならその長さぶんずつ連なります。

時刻を持たないタスク（終日、日数の範囲、日付なし）はずらす先が無いので、複写は同じ行がそのまま増えます。位置は同じく元タスクの続きです。

子の行は日付や時刻を含めてそのまま写されます。日をずらす複写は、start と end と同じ日数だけ due もずらします。新しいタスクとして毎回の締め切りが要るからです。時刻の軸の複写は due をずらしません。

| フラグ | 必須 | 説明 |
|-------|------|------|
| `id` | ○ | タスクID |
| `day-offset` | | 日付をシフトする日数（整数。デフォルト: 0。0 なら時刻の軸で連ねる。それ以外は最初の複写をその日数ずらし、次からは1日ずつ後へ。負なら前の日へ） |
| `count` | | コピー数（1 以上の整数。デフォルト: 1） |

**戻り値:** `{ "duplicated": "DailyNotes/2026-03-15.md#^review" }`

### tasks-for-date-range — 日付範囲のタスク取得

`list` に `from` と `to` を渡すのと同じで、`from` と `to` が必須なことだけが違います。単純フィルタフラグと `filter-file` は、窓と「かつ」で重なります。

```bash
obsidian obsidian-task-viewer:tasks-for-date-range from=2026-03-01 to=2026-03-31 output-fields=content,startDate

# 単純フィルタを重ねる（窓と status、tag の「かつ」）
obsidian obsidian-task-viewer:tasks-for-date-range from=2026-03-01 to=2026-03-31 status=x tag=work
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `from` | ○ | 窓の始めの日（list の `from` と同じ） |
| `to` | ○ | 窓の終わりの日（list の `to` と同じ） |
| `file` | | ファイルパスで絞り込み（`.md` は自動補完） |
| `status` | | ステータス文字（カンマ区切り）。未完了は `none` か空白1文字 |
| `tag` | | タグ名（カンマ区切り、`#` は自動除去。下位のタグも含む） |
| `content` | | コンテンツの部分一致 |
| `due` | | 締切日 = 指定値 |
| `leaf` | | 子タスクを持たないタスクのみ |
| `property` | | カスタムプロパティ（`key:value` 形式。`list` の `property` と同じ） |
| `color` | | カード色で絞り込み（カンマ区切り） |
| `type` | | タスク notation で絞り込み |
| `root` | | 親タスクを持たないタスクのみ |
| `filter-file` | | FilterState JSON (.json) またはビューテンプレート (.md)。ほかのフラグと「かつ」（list と同じ） |
| `list` | | ピン留めリスト名（`.md` テンプレート用） |
| `start-hour` | | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |
| `sort` | | ソートルール |
| `limit` | | 最大件数（デフォルト: json は 100、tsv と jsonl は all。0=件数のみ, all=無制限） |

### categorized-tasks-for-date-range — 日付範囲のタスク（分類済み）

日付範囲のタスクを日付ごとに allDay / timed に分類して返します。日付への所属は、startHour を考慮した visual な日付（タイムラインの表示と同じ基準）で判定されます。締切のみのタスクは締切を終了とみなした期間を持ち、日付の締切は allDay、時刻付きの締切は timed に入ります。タスクは tasks-for-date-range と同じ条件で集め、窓の visual な日ごとに並べます。`start-hour` を渡すと、日の境目もその値で分けます。

```bash
obsidian obsidian-task-viewer:categorized-tasks-for-date-range from=2026-03-01 to=2026-03-31 status=x
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `from` | ○ | 窓の始めの日（list の `from` と同じ） |
| `to` | ○ | 窓の終わりの日（list の `to` と同じ） |
| `file` | | ファイルパスで絞り込み（`.md` は自動補完） |
| `status` | | ステータス文字（カンマ区切り）。未完了は `none` か空白1文字 |
| `tag` | | タグ名（カンマ区切り、`#` は自動除去。下位のタグも含む） |
| `content` | | コンテンツの部分一致 |
| `due` | | 締切日 = 指定値 |
| `leaf` | | 子タスクを持たないタスクのみ |
| `property` | | カスタムプロパティ（`key:value` 形式。`list` の `property` と同じ） |
| `color` | | カード色で絞り込み（カンマ区切り） |
| `type` | | タスク notation で絞り込み |
| `root` | | 親タスクを持たないタスクのみ |
| `filter-file` | | FilterState JSON (.json) またはビューテンプレート (.md)。ほかのフラグと「かつ」（list と同じ） |
| `list` | | ピン留めリスト名（`.md` テンプレート用） |
| `start-hour` | | この呼び出しだけの日の境目（0〜23 の整数。省くと設定の値。`0` で暦日） |

**戻り値:** `{ "2026-03-01": { "allDay": [...], "timed": [...] }, ... }`

### export-image — ビューを画像として保存

Timeline / Calendar / Schedule / Kanban ビューを PNG として書き出します。`view=` は既に開いているビューをそのまま書き出し、`template=` またはビュー設定フラグ（`days-to-show` など）を1つでも渡すと一時的なビューを作って書き出します。

```bash
# 既に開いている timeline ビューをそのまま書き出す
obsidian obsidian-task-viewer:export-image view=timeline

# 一時ビューを作って書き出す（daysToShow=5、見る日=2026-03-01）
obsidian obsidian-task-viewer:export-image view=timeline days-to-show=5 anchor-date=2026-03-01

# 保存済みテンプレートから書き出す
obsidian obsidian-task-viewer:export-image template="My Timeline"
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `view` | ※ | `timeline` \| `calendar` \| `schedule` \| `kanban`（`template=` 未指定なら必須） |
| `template` | ※ | 保存済みビューテンプレート名（ビュー種別を推論。`view=` 未指定なら必須） |
| `name` | | 書き出したビューの表示名 |
| `anchor-date` | | ビューが見る日（`YYYY-MM-DD`）。今日の代わりにその日を見て開く。Timeline はその前に過去の表示日数を置き、Schedule はその日を描き、Calendar はその日の月の格子を描く（ツールバーの「日付へ移動」と同じ画面）。ビューごとのスキーマの日付フィールド（Timeline、Schedule、Calendar とも `date`）に解決される。Calendar の週送り（`weekOffset`）は 0 になる。テンプレートや開いているビューに残る旧い鍵 `startDate`、`currentDate`、`windowStart` は読まない |
| `width` | | 一時ビューの描画幅（px、1 以上の整数。デフォルト: 1200） |
| `output-folder` | | 出力先フォルダ（vault 相対か絶対パス。デフォルト: 設定の書き出し先、未設定なら `task-viewer-export`） |
| `filename` | | 出力ファイル名（デフォルト: `{name か template かビュー種別}_{書き出した日}.png`）。`\ / : * ? " < > \|` は使えない |
| `wait` | | 一時ビューの描画後の待機時間（ms、0 以上の整数。デフォルト: 500） |
| `keep-open` | | 書き出し後も一時ウィンドウを開いたままにする |

`width`、`wait`、`keep-open` は一時ビューにだけ効きます。開いているビューの書き出しは、ビューの今の幅で写します。既定のファイル名は書き出した日で決まるので、同じ日に同じビューを書き出すと、前のファイルを上書きします。

対象ビュー自身の設定フラグもそのまま渡せます（例: timeline の `days-to-show`、1以上30以下の整数。calendar の `week-offset` は `anchor-date` の月の格子から送る週の数）。これを1つでも渡すと一時ビューでの書き出しになります。値が JSON の設定フラグ（`sidebar`、Kanban の `board`、`astronomy-display`、`filter-state`）は、UTF-8 の JSON を base64 にして渡します。素の JSON を渡すと、`filter-state` はエラーになり、ほかのフラグは黙って無視されます。

vault 相対のフォルダは vault を通して書くので、ファイルシステムでない vault でも書けます。絶対パスのフォルダはデスクトップ版でだけ書けます。テンプレートやフラグのフィルタに読めない条件があると、書き出さずにエラーを返します。

画像には、ビューが描いたものを写します。サイドバーを写すのは Timeline だけで、Calendar は格子だけを、Kanban は列の並びだけを写します。サイドバーの markdown の枠の中の表や、プラグインが canvas に描いたグラフも写ります。次のものは空で写ることがあります。書き出しはそのまま続きます。

- 別のオリジンの画像を描いた canvas
- WebGL で描いた canvas
- iframe の中身

**戻り値:** `{ "path": "...", "width": 1200, "height": 2096, "captureDurationMs": 771, "totalDurationMs": 1527, "resolvedAnchor": "2026-03-01", "renderedRange": { "from": "2026-02-26", "to": "2026-03-02" } }`（上の2つめの例で、過去の表示日数が3のとき）

`width` と `height` は、写した中身の CSS の px です。PNG の画素はその 2 倍です。PNG の幅か高さが 16384 px を超えると、比を保って縮め、`"clamped": true` と、縮めた後の PNG の画素の `actualWidth`、`actualHeight` が付きます。

`resolvedAnchor` はビューが見た日（追従していれば今日）、`renderedRange` は描いた範囲です。どちらも、書き出したビューが自分で報告できる場合だけ含まれます（Timeline/Calendar/Schedule。Kanban には日付レンジの概念が無いため含まれません）。値は実際に描画された範囲そのものです。Calendar の `renderedRange` は暦月ではなく、実際のグリッドが描く週開始揃えの42日ぶんです。`anchor-date` 等を渡さず既に開いているビューをそのまま書き出す場合も、開いているビューが実際に表示している範囲がそのまま返ります。

### insert-child-task — 子タスク挿入

親タスクの最初の子として `- [ ] <content>` を挿入します。

```bash
obsidian obsidian-task-viewer:insert-child-task parent-id="DailyNotes/2026-03-15.md#^review" content="サブタスク"
```

| フラグ | 必須 | 説明 |
|-------|------|------|
| `parent-id` | ○ | 親タスクID |
| `content` | ○ | 子タスクの内容 |

**戻り値:** `{ "parentId": "DailyNotes/2026-03-15.md#^review" }`

### get-start-hour — startHour設定値取得

```bash
obsidian obsidian-task-viewer:get-start-hour
```

**戻り値:** `{ "startHour": 5 }`

設定の値を返します。問い合わせごとの上書きは、各コマンドの `start-hour` で行い、この値は変わりません。

### help — CLI リファレンス

```bash
obsidian obsidian-task-viewer:help
```

全コマンドの詳細リファレンス（コマンドごとのフラグ、出力フィールド、日付形式、ソート、FilterState JSON 構造）を表示します。コマンド、フラグ、フィールド、演算子の一覧は、プラグインが使う表から作られます。

## 日付プリセット

`date`, `from`, `to`, `due` フラグ（tasks-for-date-range 系の `from`/`to` を含む）で使用可能な日付プリセット（大文字小文字不問）:

| プリセット | 説明 |
|-----------|------|
| `today` | 本日 |
| `thisWeek` | 今週 |
| `pastWeek` | 先週 |
| `nextWeek` | 来週 |
| `thisMonth` | 今月 |
| `thisYear` | 今年 |
| `next<N>days` | 今後 N 日間（例: `next7days`、`next30days`） |
| `YYYY-MM-DD` | 絶対日付 |
| `YYYY-MM-DD HH:mm`、`YYYY-MM-DDTHH:mm` | 日時。日の窓でなく、その瞬間 |

## 出力フィールド

`output-fields` で指定可能なフィールド:

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `id` | `string` | タスクID（常に含まれる） |
| `file` | `string` | ファイルパス |
| `line` | `number` | 行番号 |
| `content` | `string` | タスクの内容 |
| `status` | `string` | ステータス文字（` `, `x`, `-` 等） |
| `startDate` | `string \| null` | 生の開始日（YYYY-MM-DD） |
| `startTime` | `string \| null` | 生の開始時刻（HH:mm） |
| `endDate` | `string \| null` | 生の終了日 |
| `endTime` | `string \| null` | 生の終了時刻 |
| `due` | `string \| null` | 生の締切日 |
| `tags` | `string[]` | タグ一覧 |
| `parserId` | `string` | パーサー種別（`tv-inline`、`tasks-plugin`、`day-planner` のいずれか） |
| `parentId` | `string \| null` | 親タスクID |
| `childIds` | `string[]` | 子タスクID一覧 |
| `color` | `string \| null` | カードの色 |
| `linestyle` | `string \| null` | 線スタイル |
| `effectiveStartDate` | `string \| null` | 期間の開始の瞬間の暦の日付（`@2026-10-04` は `2026-10-04`） |
| `effectiveStartTime` | `string \| null` | 期間の開始の瞬間の時刻（`@2026-10-04` は startHour の `05:00`） |
| `effectiveEndDate` | `string \| null` | 期間の終了の瞬間の暦の日付（`@2026-10-04` は `2026-10-05`） |
| `effectiveEndTime` | `string \| null` | 期間の終了の瞬間の時刻（`@2026-10-04` は `05:00`。期間は終了の瞬間を含まない） |
| `effectiveDue` | `string \| null` | 受け継ぎを含む締切 |
| `durationMinutes` | `number \| null` | 所要時間（分）。期間の開始から終了まで（`@2026-10-04` と `@>>2026-10-04` は 1440） |
| `properties` | `Record<string, unknown>` | カスタムプロパティ。値は型どおり（数、真偽値、引用符を外したテキスト、配列、値なしは `null`）で、キーは効いている値を書いた層の綴り（[api.md の NormalizedTask](api.md#normalizedtask-フィールド)） |
| `flow` | `string \| null` | `==>` に続くフローのコマンド |

## 出力形式の例

**json**（デフォルト）:
```json
{ "total": 2, "truncated": false, "limit": 100, "count": 2, "tasks": [{ "id": "abc", "content": "Meeting", ... }] }
```

`total` は `limit` を当てる前の件数、`limit` は当てた件数（`limit=all` なら `null`）です。`get` は1件のタスクを `{ "id": "abc", ... }` で返し、`create` と `update` は `{ "task": { "id": "abc", ... } }` で返します。

**tsv**:
```
id	content	status	startDate
abc	Meeting	 	2026-03-15
def	Review	x	2026-03-14
```

値の中のタブと改行は空白で書きます。`tags` と `childIds` は `;` でつなぎ、`properties` は json と同じ値を JSON で書きます（`{"area":"lab","n":3}`）。

json、jsonl、tsv のどれでも、JSON の数で書けない `properties` の数（無限大と NaN）は、YAML の綴りの文字列で書きます（`".inf"`、`"-.inf"`、`".nan"`）。`null` は値のないプロパティです。

**jsonl**:
```
{"id":"abc","content":"Meeting","status":" ","startDate":"2026-03-15"}
{"id":"def","content":"Review","status":"x","startDate":"2026-03-14"}
```

tsv と jsonl で、`limit` に当たって件数を切ったときは、末尾に1行を足します。tsv では `# truncated: showing 2 of 5`、jsonl では `{"_truncated":true,"showing":2,"total":5}` です。
