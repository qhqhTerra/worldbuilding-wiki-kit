---
role: data_schema_reference
audience: [human_editors, external_llms]
canonical_compiler: scripts/compile-db.mjs
canonical_html_policy: scripts/html-sanitizer.mjs
---

# データ構造・フィールド仕様早見表（SCHEMA）

このファイルは、別のLLMや新規編集者が `scripts/compile-db.mjs` のソースコードを読まずに、`data/` 配下の全ファイルを正確に作成・編集するためのリファレンスです。

---

## 1. エンティティ本体：`data/entities/<id>/meta.yaml`

フォルダ名 `<id>` と `meta.yaml` 内の `id` は英数字・アンダースコア（例：`alphania`, `person_alpha`）で揃えます。

| フィールド | 必須 | 型 | 説明 |
| :--- | :-: | :--- | :--- |
| `id` | ○ | string | URL `/wiki/<id>` および内部参照キー（全体で一意） |
| `name` | ○ | string | 表示タイトル（自動リンクの主見出し語） |
| `former_ids` | — | string[] | 任意：前に使っていた `id`。`id` を変えたときに書くと、古い URL（`/wiki/<前のid>`）を開いた人を今のページへ送ります。`[[前のid]]` も今のページへつながります。転送のとき、URL の `#見出し` は引き継がれません |
| `sort_key` | — | string | 任意：並べ替えに使う読み（MediaWiki の `{{DEFAULTSORT:...}}` に当たる）。画面には出ません。書き方は下の「並べ替えの読み」 |
| `type` | — | string | 種別（例：`country`, `continent`, `landform`, `sea`, `person`, `event`, `organization` 等、自由） |
| `namespace` | — | string | 任意：`data/namespaces.yaml` に定義した名前空間の `id`。ページ名の頭に「名前空間名:」が付き、同名の記事とは別のページになります。`name` と `aliases` には頭の語を書きません。名前や別名だけの `[[...]]` や自動リンクの行き先にはなりません（詳細は「7. その他のマスタファイルと表示設定」） |
| `code` | — | string | 任意の整理番号（例：`C1`, `G1`, `E01`） |
| `aliases` | — | string[] | 作中別名・略称（`link_mode: auto` 時は自動リンク対象。他エンティティと重複した場合は曖昧語として自動リンク保留＋警告）。`[[別名]]` でもリンクできます。同じ名前のページがあれば、別名よりそのページを優先します。同じ別名を複数のページが持つときは、先に読み込んだページへつなぎ、警告します |
| `deprecated_aliases` | — | string[] | 旧称・誤記・禁止語（`/db/` 検索逆引きのみ対象。**自動リンクには使わない**）。**※この欄は公開 HTML の検索属性に含まれます。公開してはならない抹消語や個人情報はここに入れず、公開データ自体から除外してください** |
| `link_mode` | — | string | `auto`（既定・自動リンク可） / `explicit_only`（`[[...]]` 明示時のみ） / `disabled` |
| `labels` | — | string \| string[] | 任意：`data/labels.yaml` の `page` に定義したページラベル ID の配列（複数指定可。例：`[canonical]`, `[provisional, draft]`）。未定義 ID は `muted` トーンで生 ID 表示＋警告 |
| `canon_level` | — | string | 後方互換エイリアス：`labels` 未指定時に単一ページラベル ID としてそのまま解釈されます（旧版の `status === '正史確定'` による自動推測は廃止されました）。**※出力JSONの `layers.*.canonical` は「編集者が正式な管理対象として採用した本文・追記と、再生成可能な補助資料の区別（管理上の正本性）」であり、作中の正史区分や執筆者・AI補助の有無とは別軸です** |
| `license` | — | string | 任意：このページのライセンス。`data/licenses.yaml` の `licenses` に書いた名前を指定（未指定時は `default` のものを表示。下記「7.」参照） |
| `status` | — | string | 画面表示用の状態ラベル（例：`正史確定`, `検討中`, `移行確認待ち`） |
| `activity_status` | — | string | 任意の稼働状態ラベル（例：`現役`, `低活動`, `休止`） |
| `categories` | — | string[] | `data/categories.md` に定義されたカテゴリIDの配列 |
| `parent_id` | — | string | 上位エンティティの `id`（指定すると親ページに「関連する詳細子記事」として自動表示） |
| `section_slot` | — | string | 親記事内の担当領域ラベル（例：`geography`, `history`） |
| `page_tabs` | — | array | 任意：同じ対象を扱う別のページと切り替えるタブを、題名の下に出す：`[{ label: "記事", page: "alphania" }, { label: "資料", page: "alphania_notes" }]`。`page` はページの `id`（`label` を省くとページ名）。このページ自身も書くと、選ばれた見た目になります。ないページのタブは出さずに警告し、ほかのページへのタブが1つもなければ、タブごと出しません。相手のページには自動では出ないので、出したいページごとに書きます。「リンク元」には数えません |
| `region` / `era` | — | string | 地域・時代（`/db/` のフィルタ・Infobox に使用） |
| `government` / `capital` / `population` / `area_km2` | — | string / number | 国家向けの標準Infobox項目（任意。人口と面積が数値なら人口密度を自動算出） |
| `extra_infobox` | — | map | 国家以外の種別や独自パラメータ用の任意キー・値マップ（例：`種別: 山脈`, `所属: アルファニア共和国`）。国家用でも歴史用でもない自由な「空き地記事」（例：大作地図や国旗の個別解説ページ等）を作る場合も、`type` と `extra_infobox` を自由に記述してそのまま作成できます |
| `infobox_images` | — | array | 任意：Infobox 上部へ縦並び表示する画像配列：`[{ file: "flag.png", alt: "視覚的説明", caption: "国旗" }]`（記事フォルダ相対・`/media/...`・`commons:...` 対応） |
| `media` | — | array | 任意：記事フォルダ内画像のクレジット情報配列：`[{ file: "flag.png", title: "国旗", author: "hogehoge", license: "CC BY-SA 4.0", source: "https://...", description: "..." }]`（未記載でも画像表示可） |
| `primary_author` | — | string \| null | 主担当・主執筆者のIDまたはクレジット文字列（未登録文字列も可） |
| `contributors` | — | array | 関与者配列：`[{ author: "hogehoge", role: "執筆" }]` |
| `edit_history` | — | array | 簡易編集履歴配列（新しい順推奨）。通常編集は `{ date, editor, summary, role, recorded_by }`（`role` は「寄稿者」等の役割で、`寄稿者: 名前` のように名前の前に表示・任意。`recorded_by` は代理転記者・任意）。新規作成時は任意で `kind: "create"` を付けると `/recent/` 等に「新」マークを表示。外部Wiki引用起点は `kind: "import"` を底に置く（下記参照） |
| `reviewed_by` / `reviewed_at` | — | string \| null | 任意の確認メモ（`meta.yaml` 側の自己申告欄。上位権限による正式な付与・台帳管理には `data/page_marks.yaml` を使用してください） |
| `marks` | — | array | 任意：記事側から付与する普通マーク配列（`data/marks.yaml` で `allow_in_meta: true` が設定されたマークのみ有効。台帳専用の重要マークを書いても無視＋警告されます）。文字列（`"novel"`）または `{ mark, by, date, evidence, hash }` 形式で記述 |
| `addenda` | — | array | 誰の何日の追記配列：`[{ id, date, author, kind, source, text, recorded_by, verified_by }]` |
| `provenance` | — | object | 典拠メタ：`{ source_platform, source_scope, source_channel, source_channel_url, derived_from, upstream_origin }` |
| `ideas` / `deprecated_notes` | — | array | 任意：本文とは別に折りたたみ枠へ保管したい未確定メモ・旧設定 `[{ title, text, source }]` |

### 並べ替えの読み（`sort_key`）の書き方

一覧の並び順は、`site.config.mjs` の `sortLocale`（既定 `ja`）の言語の順で決まります。数字、英字、かなの順に並び、ひらがなとカタカナは区別しません。`2番` は `10番` より前になります。漢字は読みが分からないため、`sort_key` がなければ、かなの後にまとまって並びます。

```yaml
name: 北部山脈
sort_key: ほくぶさんみゃく
```

1. **書くページ**: 名前に漢字があるページ。かな・英字・数字だけの名前には要りません。
2. **書き方**: 名前全体の読みを、ひらがなで、空白を入れずに書きます。名前の中のカタカナは、そのままでもひらがなでもかまいません（例：`アルファ山脈` → `アルファさんみゃく`）。英字は名前のとおりに書きます。
3. **番号の付く名前**: 番号を半角の数字にすると、番号の順に並びます。同じ系列ではそろえてください（例：`第一共和国` → `だい1きょうわこく`、`第二共和国` → `だい2きょうわこく`）。
4. **書かないもの**: 名前空間の語（`データベース:` 等）、`code`、別名の読み。
5. **読みが確かでないとき**: 推測で書かず、`sort_key` を省きます。省いてもビルドは通り、警告も出ません。読みの分からない名前の一覧を、編集者へ報告してください。

### YAML の型変換（日付・数字コードのクォート推奨）

- YAML ではクォート無しの日付（`date: 2026-12-17`）が `Date` オブジェクト、先頭ゼロ付き数字（`code: 0117`）や数値 ID（`id: 2026`）が数値として解釈されます。
- ビルド時には日付をタイムゾーン非依存の `YYYY-MM-DD` 文字列へ自動正規化し、`id` / `code` / `name` / `aliases` の非文字列値も文字列へ安全変換（＋1行 `[WARN]`）しますが、意図しない桁落ち等を防ぐため **`"2026-12-17"` や `"0117"` のように引用符で囲んで書くことを推奨**します。

### `edit_history` 底の外部Wiki引用エントリ（`kind: "import"`）

```yaml
edit_history:
  - date: "2026-12-16"
    editor: hogehoge
    kind: create                          # 任意：新規作成時に指定すると「新」マーク表示
    summary: "整形して記事化"
  - date: "2026-12-15"
    editor: hogehoge
    kind: import
    summary: "サンプル旧Wikiより CC BY-SA 4.0 に基づき引用"
    interwiki: example_mw                 # data/interwiki.yaml のキー（または source_wiki + source_url を直接指定）
    source_title: "アルファニア共和国"
    source_revision_id: "1001"            # MediaWiki oldid（固定版パーマリンク自動生成）
    source_revision_timestamp: "2026-12-10T00:00:00Z"
    source_license: "CC BY-SA 4.0"
    license: "CC BY-SA 4.0"
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/"
    needs_license_review: false
    original_contributors:
      - { name: "DummyEditorA", edits: 5 }
    quoted_body: |
      引用時点の無改変原文（Wikitext等）をそのまま保持
```

---

## 2. 本文ファイル：`data/entities/<id>/body.md`（任意）

ファイルが無い場合は「DB登録のみ（未記事化）」として扱われます。

```markdown
---
body_kind: article          # article（完成品Wiki記事）または factsheet（DB整理シート）
# 以下は編集者・LLM向けの表示（ビルドには影響しない）
role: human_canonical_body
canonical: true
ai_direct_edit: forbidden
---
標準Markdown本文。`##` / `###` から目次・見出し文字列アンカーを自動生成。
- 脚注：`[^1]` と末尾 `[^1]: 出典テキスト`
- 文中ラベル：`data/labels.yaml` の `inline` 定義に一致する `[キーワード]` または `[キーワード: 補足]`（例：`[要検討: 詳細]`）。**コードブロック（` ``` `）・インラインコード（`` `...` ``）・Markdown リンク `[text](url)`・脚注 `[^1]`・内部リンク `[[...]]` の内部は変換されません**
- 明示内部リンク：`[[対象]]` / `[[対象|表示名]]`（同名衝突時は `[[entity_id]]` で確定）
- 節へのリンク：`[[対象#見出し]]` / `[[対象#見出し|表示名]]`、同じページの中なら `[[#見出し]]`。見出しは `##` か `###` の文字をそのまま書きます。同じ見出しが2つ以上あるページでは、2つ目から `見出し_2` のように書きます。見出しの中の `[` `]` `|` は `%5B` `%5D` `%7C` と書きます。見出しがあるかどうかは確かめません
- 名前空間のページ：`[[名前空間名:対象]]` または `[[名前空間のid:対象]]`（`data/namespaces.yaml` を置いた場合）
- サイトの中の一覧などへのリンク：`[国家の一覧](/db/?type=country)`。`/` から書くと、公開先のパス（`basePath`）と、末尾の `/` は自動で付きます
- URL の直書き：半角の英数字と記号が続くところまでがリンクになります。日本語を含む URL は `<https://...>` か `[表示名](https://...)` で書いてください
- インターウィキ：`[[wp:共和制]]` / `[[example_mw:ページ名|表示名]]`
- 節ラベル：`data/labels.yaml` の `section` 定義に一致する見出し配下は、定義の `autolink: false` や `export: separate / exclude` に従って自動リンク抑止や LLM 書き出し分離が行われます
```

---

## 3. 本文・プロフィールで許可される HTML 要素と属性（サニタイズ規約）

`body.md`・`ai_summary.md`・`data/profiles/*.md`・脚注本文はビルド時に許可リスト方式（`sanitize-html`）で無害化されます。許可外のタグ・属性・URL が含まれていた場合は除去され、ビルド警告が出ます。

> **正本ルール**: この表と実装が食い違った場合は、[`scripts/html-sanitizer.mjs`](../scripts/html-sanitizer.mjs) の `HTML_SANITIZE_POLICY` が正本です。

| 区分 | 許可される要素・属性 | 備考・禁止事項 |
| :--- | :--- | :--- |
| **文章・構造（Markdown 基本）** | `p`, `br`, `hr`, `blockquote`, `ul`, `ol`（`start`）, `li`, `dl`, `dt`, `dd`, `pre`, `code`（`class="language-*"` のみ） | **見出しは Markdown の `##` / `###` のみ使用**。生 HTML の `<h1>`〜`<h6>` は目次生成・除外節判定と衝突するため除去・警告されます |
| **文字装飾・ルビ** | `strong`, `b`, `em`, `i`, `del`, `s`, `u`, `sup`, `sub`, `ruby`, `rt`, `rp`, `abbr`（`title`）, `cite`, `kbd`, `small`, `mark` | ルビは `<ruby>漢字<rt>かんじ</rt></ruby>` のように標準 HTML で記述可 |
| **折りたたみ・画像枠** | `details`（`open`）, `summary`, `figure`（`class="mw-thumb \| mw-thumb-right \| mw-thumb-left \| mw-thumb-center \| mw-thumb-wide"`）, `figcaption` | ブラウザ標準の折りたたみ表現、および MediaWiki 風サムネイル枠（任意クラスは不可） |
| **複雑な表（セル結合等）** | `table`（`class="wikitable"` のみ）, `thead`, `tbody`, `tfoot`, `tr`, `th` / `td`（`colspan`, `rowspan`, `scope`, `align`）, `caption`, `colgroup` / `col`（`span`） | 通常の表は GFM Markdown 表を推奨。インライン `style` による色指定・装飾は除去されます |
| **リンク・画像** | `a`（`href`, `title`, `rel`）, `img`（`src`, `alt`, `title`, `width`, `height`, `loading`, `referrerpolicy`） | `a[href]` は `http:` / `https:` / サイト内 `/` / `#` / 相対パスのみ許可（`javascript:` 等は拒否）。**`img[src]` は既定でリポジトリ内相対パスのみ許可し、外部 URL 画像は拒否**します（Wikimedia Commons は下記 `commons:` 記法経由のみ設定で許可可） |
| **禁止（全要素共通）** | 任意の `style`, 任意の `class`, 生の `id`, `on*` イベント属性, `script`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `textarea`, `select` 等 | `id` は見出しアンカー・脚注 ID と衝突するため禁止です |
| **HTML コメント** | `<!-- ... -->` | ソース上にメモとして書いて構いませんが、**公開 HTML からは警告なしで除去**されます。公開リポジトリのソースには残るため、人に見られて困る情報は書かないでください |

---

## 4. 画像・メディアの扱い（公式創作画像 ＋ Wikimedia Commons 運用規範）

### 4.1 公式の創作画像（リポジトリ内画像）

- **配置場所（創作内容は `data/` に集める）**：
  - 記事固有画像：`data/entities/<id>/` 以下（`maps/`・`portraits/` 等の任意サブフォルダ可）。本文からは `./flag.png` や `./maps/loc.png` で参照。
  - サイト共有画像：`data/media/` 以下。本文からは `/media/world_map.png` で参照。
  - ビルド時に `public/media/` へ画像拡張子（`.png` / `.jpg` / `.jpeg` / `.webp` / `.gif` / `.avif` / `.svg`）のみ自動クリーンコピーされ、公開ベースパス（`basePrefix`）が自動付与されます。
  - **`.svg` 安全検査**：`<script>`・`<foreignObject>`・`<iframe>`・`on*` イベント属性・外部/`javascript:` URL 参照等を含む危険な SVG はコピー拒否・ビルド警告されます。
  - Windows と Linux（GitHub Pages）の大文字小文字差異（例：`Flag.png` vs `flag.png`）もビルド時に警告されます。
- **`alt`・キャプション・クレジットの分離**：
  - `![視覚的な代替テキスト](./flag.png)`：単純な画像として表示（`alt` は勝手に可視キャプションへ複製されません）。
  - `![視覚的な代替テキスト](./flag.png "表示キャプション")`：独立した画像段落で Markdown の `title`（`"..."`）を付けた場合のみ、`<figure class="mw-thumb">`＋`<figcaption>` を自動生成します。
  - MediaWiki 風の右寄せ・中央寄せ等を明示したい場合は、許可された固定クラス付き `<figure class="mw-thumb mw-thumb-right"><img src="./flag.png" alt="視覚説明"><figcaption>キャプション</figcaption></figure>` を使います。
- **任意クレジットと一括一覧（`/media/`）**：
  - 共有画像は `data/media.yaml`（`media: [{ file, title, author, uploader, license, source, description }]`）、記事固有画像は各 `meta.yaml` の `media:` 配列へ任意記載できます（未記載でも表示可）。
  - 画像の投稿者は、`uploader` に書いた名前です。書いていなければ、`data/media/` のすぐ下のフォルダの名前を見ます。それが `data/authors.yaml` に登録した名前（`id`、`display_name`、`former_names`、`match_names`）のどれかと同じなら、その人が投稿者になります。どちらでもなければ「未記載」です
  - 画像の作者は、`author` に書いたときだけ出ます。投稿者が作者だとは限らないので、推測しません。自作だと示すときは、自分の名前を書きます。記事の中の画像のそばには、作者があれば作者、なければ投稿者が出ます
  - `source` には、URLのほか、「〇〇さんの投稿（2026年12月）」のような文も書けます。URLはリンクになり、文はそのまま表示されます。
  - 全画像は `/media/` 一覧ページ（`pages.media` で切替可）および `public/media-report.md` へ自動集計され、作者と投稿者のリンク・使用記事逆引き・GitHub ファイル履歴リンクが付与されます。
- **画像ごとのページ（`/image/...`）**：`site.config.mjs` の `pages.images` を `true` にすると作られ、本文と Infobox の画像をクリックして開けるようになります（既定 `false`）。
  - 大きな画像、作者、投稿者、出典、ライセンス、使用しているページを自動で表示します。本文を書く場所はありません。
  - ここから元の画像を開けます。
  - 本文でリンクを付けた画像（`[![代替](./a.png)](https://...)`）は、そのリンクのままになります。
  - ※ 個別に長文解説・カテゴリ・編集履歴を持たせたい大作地図や国旗などは、専用の `File:` 名前空間を作らず、通常のエンティティ（`data/entities/<id>/`）として自由に記事化してください。記事の先頭に `<figure class="mw-thumb mw-thumb-wide"><img src="/media/map.png" alt="視覚説明"><figcaption>キャプション</figcaption></figure>` と書くと、横幅いっぱいに表示されます。
- **縮小版**：本文、Infobox、`/media/` には、Astro が自動で作る縮小版（PNG、JPEG、WebP、AVIF）が画面の幅に合わせて出ます。画像ごとのページと「元の大きさで開く」では、置いたままの元の画像が出ます。SVG、GIF、拡張子が大文字の画像は、どこでも元のまま出ます。
- **差し替えと、別の版**：同じ画像の描き直しは、同じファイル名で上書きします。使っている全ページが新しくなり、前の版は GitHub の変更履歴で見られます。作中の別の時代の地図や国旗は、別のファイル名にします（例：`flag_1900.png`）。上書きすると、過去を扱う記事の画像まで変わってしまいます。

### 4.2 Wikimedia Commons の雰囲気画像（案A-2・運用規範）

- `site.config.mjs` の `media.allowWikimediaCommons` は既定 **`false`**（安全側）です。
- 書き方は標準 Markdown 画像構文の `commons:` スキームを使用します（任意の `?width=640` 指定可）：
  ```markdown
  ![雪を頂く山脈の遠景](commons:Example.jpg "北部山岳地帯のイメージ（作者: ○○ / CC BY-SA 4.0）")
  ```
- `allowWikimediaCommons: true` の場合：`Special:FilePath`（`referrerpolicy="no-referrer"`, `loading="lazy"`）で画像表示し、クリック先を Commons のファイル説明ページ（`https://commons.wikimedia.org/wiki/File:...`）へリンクします。
- `allowWikimediaCommons: false` の場合：壊れた画像にせず、Commons のファイル説明ページへの通常のテキストリンクへフォールバックします。
- **運用上の注意（非システム規範）**：
  - Wikimedia Commons 公式案内（`Commons:Reusing_content_outside_Wikimedia`）では外部サイトからの直リンクは可能だが推奨されていません。雰囲気出し等の補助用途に留め、重要な公式創作物（地図・国旗等）はリポジトリ内画像として配置してください。
  - 外部通信の発生、Commons 側でのファイル削除・改名によるリンク切れ、オフライン閲覧時の非表示を前提とし、使用する各ファイルの著作者名・CC ライセンス条件を必ず確認のうえキャプション等へ帰属を明記してください。

---

## 5. ページマーク（タイトル横インジケーター：`data/marks.yaml` ＋ `data/page_marks.yaml`）

MediaWiki のページ状態インジケーターのように、記事タイトル横に複数のアイコンを横並び表示できます。審査専用ではなく、**① 上位権限（台帳）にしか付けられない重要マーク** と **② 誰でも（記事側 `meta.yaml` から）付けられる普通マーク** の 2 種類を汎用的に使い分けられます（審査済み・秀逸な記事・公認大国・小説・bot 製記事・AI 不使用宣言など、用途はコミュニティの運用次第）。

### 5.1 定義ファイル：`data/marks.yaml`（任意）

表示順は `marks` の定義順になります。アイコンはリポジトリ内画像のみ許可され、`data/media/` の自動コピーおよび SVG 安全検査がそのまま適用されます。

```yaml
marks:
  reviewed:
    label: 審査済み（〇〇運営）
    icon: /media/marks/reviewed.svg       # data/media/marks/reviewed.svg を配置
    link: /wiki/review_policy             # 内部パスまたは https:// URL
    license: CC0                          # 任意
    allow_in_meta: false                  # 既定 false（台帳専用・上位権限向け重要マーク）
    require_date: true                    # 任意（true で日付欠落時にビルド警告）
  major_power:
    label: 公認大国
    icon: /media/marks/major_power.svg
    link: /db/?type=country
  novel:
    label: 小説
    icon: /media/marks/novel.svg
    link: /db/?type=novel
    allow_in_meta: true                   # true で各記事 meta.yaml の marks からも付与可（普通マーク）
```

### 5.2 付与台帳：`data/page_marks.yaml`（任意）

```yaml
assignments:
  - entity: alphania
    mark: reviewed
    by: hogehoge                          # 任意（付与者）
    date: "2026-12-16"                    # 任意（指定時はツールチップ等へ必ず表示）
    evidence: "https://example.org/log"   # 任意（根拠 URL またはテキスト）
    hash: "sha256:a1b2c3d4e5f67890"       # 任意（body.md フロントマター除外本文の SHA-256。フル64文字または先頭8文字以上）
  - entity: alphania
    mark: major_power
```

- **本文ハッシュ照合（任意）**：`hash` を記載した場合、`body.md` のフロントマターを除いた本文（BOM 除去・LF 正規化・前後空白トリム）の SHA-256 と照合します。不一致の場合はアイコンを薄く灰色表示し「確認後に変更あり」と表示します（印は消さず来歴を残し、ビルド警告に現在ハッシュ値を出力します）。
- **重複行**：同一 `(entity, mark)` が複数行ある場合は警告を出し、日付が新しい 1 件を採用します（過去の付与履歴は GitHub の台帳コミット履歴へ委譲）。
- **機械向け出力**：`entities.json` / `/api/wiki/<id>.json` にはアイコン URL ではなく `marks: [{ id, label, source, by, date, evidence, status }]`（`status`: `valid` / `outdated` / `unverified`）を出力し、`llms.txt` には定義一覧を出力します。

### 5.3 権限管理と「記録上の日付」の住み分け

- `data/marks.yaml`・`data/page_marks.yaml`・`data/categories.md` 等を誰が変更できるかは、キット内に認証を作らず GitHub の **CODEOWNERS** と **Rulesets** で守ります（ひな型：[`.github/CODEOWNERS.example`](../.github/CODEOWNERS.example)）。
- キット内の日付（`edit_history`・`addenda`・`page_marks.yaml`）はあくまで「記録上の日付（自己申告）」です。外部へ証明する時刻証拠には、GitHub サーバー側の push / PR マージ / Actions 記録や、Software Heritage・Wayback Machine（Save Page Now）等の外部アーカイブを併用してください。

---

## 6. ラベル・文言・固定語彙・種別別 Infobox・LLM バンドル

> 画面箇所からの逆引きは [`guides/CUSTOMIZE.md`](./CUSTOMIZE.md)、記述ひな型は [`guides/LABELS_AND_MESSAGES_CARD.md`](./LABELS_AND_MESSAGES_CARD.md) を参照してください。

### 6.1 ラベル定義：`data/labels.yaml`（任意）

キット本体のコードには「正史」「要検討」「旧設定」等の語彙を一切ハードコードしていません。`data/labels.yaml` を置かない場合、ラベル表示・見出し除外・文中ラベル変換はすべて無効となり、警告も出ません。

- **`page`**: `{ caption: "区分", values: { <id>: { text, tone, link, autolink (既定 true), export (main | separate | exclude) } } }`
- **`section.<id>`**: `{ match: [...], text, tone, link, autolink (既定 true), export (main | separate | exclude) }`
- **`inline.<キーワード>`**: `{ text (省略時はキーワード), tone, link, list (既定 false) }`（`list: true` のものが `/open-issues/` へ集計）
- **`tone` の 6 段階**: `hidden` / `muted` / `default` / `notice` / `warning` / `strong`（HTML タグは不可・自動エスケープ）
- 定義済みラベルおよび 6 段階トーンの見本は `/labels/`（`pages.labels` で切替可）で確認できます。

### 6.2 UI 文言上書き：`data/messages.yaml`（任意）

未配置・未記載のキーは日本語の既定値が使われます。文字列または `{ text, tone }` 形式で上書きできます。

- 主なキー（Stage 1）：`header.notice.test` / `header.notice.public` / `article.banner.factsheet` / `article.banner.none` / `article.infobox.reviewed_label`（既定：`確認メモ（自己申告）`） / `article.non_canon_notes.heading` / `article.non_canon_notes.ideas_summary` / `article.non_canon_notes.deprecated_summary` / `open_issues.title` / `open_issues.subtitle` / `open_issues.notice` / `open_issues.nav_label` / `llms.priority_note` / `llms.canonical_note`

### 6.3 固定語彙チェック：`data/vocabularies.yaml`（任意）

配置されている場合のみ、各エンティティ `meta.yaml` の指定フィールド（例：`type`, `region`, `era`, `activity_status`）が許可リストに含まれるか検査し、未登録値があれば `[WARN]` を出します（未配置時はチェックなし）。書いた順番は、`/db/` の絞り込みと、トップページの `homepage.groupBy` の一覧の順番にも使います。

```yaml
type: [country, continent, landform, sea, person, event, organization]
region: [北部大陸, 中央海域, 南方大陸]
```

### 6.4 種別別 Infobox 定義：`data/infobox.yaml`（任意）

`default` と `types.<type>` ごとに Infobox の表示項目・順序・数値フォーマット・単位・空欄非表示を定義できます（未配置時は標準国家向けレイアウトにフォールバック。`meta.yaml` 側の `extra_infobox` も併用可能）。

```yaml
default:
  - { key: region, label: 地域 }
  - { key: era, label: 時代 }
types:
  country:
    - { key: region, label: 地域 }
    - { key: government, label: 政体 }
    - { key: capital, label: 首都 }
    - { key: population, label: 人口, format: number, unit: 人 }
    - { key: area_km2, label: 面積, format: number, unit: " km²" }
    - { key: density_per_km2, label: 人口密度, unit: " 人/km²", hide_when_empty: true }
```

### 6.5 LLM / NotebookLM 向けまとめ Markdown（`public/bundles/`）

ビルド時（または単独コマンド `npm run export:bundles`）に、`data/labels.yaml` の `export` スイッチ（`main` / `separate` / `exclude`）に従って以下を自動生成します。脚注は記事間で番号が重ならないよう、`[^1]` を `[^<id>-1]` の形にして書き出します。

- `public/bundles/all-main.md`: `export: main` のエンティティ（`separate` / `exclude` 節を除去済み）
- `public/bundles/all-separate.md`: `export: separate` のエンティティおよび記事内から分離された `separate` 節。中身があるときは、`llms.txt` でも案内します
- `public/bundles/by-region/<slug>.md` / `public/bundles/by-type/<slug>.md`: 地域別・種別別のまとめ Markdown
- `public/bundles/index.json`: 生成ファイル一覧マニフェスト

### 6.6 環境変数によるパス上書き（`WBK_DATA_DIR` / `WBK_SITE_CONFIG`）

- `WBK_DATA_DIR`: 読み込む `data/` ディレクトリのパスを差し替え（既定：`./data`）
- `WBK_SITE_CONFIG`: 読み込む `site.config.mjs` のパスを差し替え（既定：`./site.config.mjs`）

---

## 7. その他のマスタファイルと表示設定

- **`data/categories.md`**: 2スペースインデント箇条書きで階層定義。`- 表示名 [id: cat_id]`、代表記事付きは `[id: cat_id, main: entity_id]`、複数親DAG参照は `- @cat_id`。
- **`data/stubs.yaml`**: `stubs: [{ id, name, aliases, note }]`。本文中の該当語が `/stubs/#<id>` への赤リンクになります（`pages.stubs: false` 時はリンクなしの赤字表示）。
- **`data/authors.yaml`**: `authors: [{ id, display_name, former_names, match_names, role, public_profile }]`。ID・呼称の対照表（空でも可）。
- **`data/profiles/<id>.md`**: 自己紹介記事。フロントマターに `id`, `display_name`, `role`, `namespace_label`（任意）, `links: [{ label, url }]` を記載。
- **`data/interwiki.yaml`**: `prefixes.<key>: { name, url, permalink_url, user_url }`（`$1`=URLエンコード済みタイトル/ユーザー名、`$2`=oldid）。
- **`data/namespaces.yaml`（任意）**: ページの名前空間を定義します。未配置時は、名前空間の機能は働きません。
  ```yaml
  namespaces:
    - { id: db, name: データベース, mark: DB, fallback: true }
    - { id: idea, name: アイディア, fallback: true }
  ```
  - `id`: 変えない内部名。`meta.yaml` の `namespace` に書きます。`[[db:対象]]` は `name` を後で変えても通じます
  - `name`: ページ名の頭に付く語（例：`データベース:対象`）。`id` が `project` のときは省略でき、サイト名になります（MediaWiki のプロジェクト名前空間と同じ）
  - `mark`: 赤リンクに添える印（省略時は `name`）
  - `fallback`: `true` にすると、`[[対象]]` の記事がないとき、赤リンクの横に同じ名前（または別名）のページへのリンクを印で添えます。複数の名前空間で見つかれば、上に書いた順にすべて並べます。同じページへの印は、1つの記事の中で最初の1回だけ付きます。`data/stubs.yaml` に登録した語にも付きます
  - `content`: 作品の内容ではない、使い方などのページなら `false` にします（MediaWiki のヘルプに当たるもの）。`/db/`、本文の検索、件数、`entities.json`、`llms.txt`、まとめ Markdown、言及しているページには入らず、メインページの上のほうにリンクが出ます
  - 記事ができれば、`[[対象]]` は自動的に記事への普通のリンクになります
- **`data/navboxes.yaml`（任意）**: 関連するページへのリンクをまとめた枠です（MediaWiki の Navbox に当たるもの）。
  ```yaml
  navboxes:
    - title: アルファ大陸
      groups:
        - label: 国家
          links: "[[アルファニア共和国]] ・ [[ベータランド王国|ベータランド]]"
        - label: 地形
          links: "[[アルファ山脈]] ・ [[アルファ平原]]"
  ```
  - `links` に書いた `[[リンク]]` の先のページすべてで、ページの下に自動で出ます。ページの側には何も書きません
  - `links` の書き方は本文と同じです。まだないページは赤リンクになります。`label` は省略できます
  - 枠の中のリンクは「この項目に言及しているページ」には数えません
- **`data/licenses.yaml`（任意）**: 創作内容のライセンスを書く場所です。各ページの一番下に表示されます。キットに決まった種類はなく、名前も数も自由です。未配置時は何も表示しません。
  ```yaml
  default: 未設定
  licenses:
    未設定:
      text: ※設定するとライセンスがここに表示されます。
    記事用:
      text: この記事は {license} の下で公開されています。
      name: CC BY-SA 4.0
      url: https://creativecommons.org/licenses/by-sa/4.0/
  ```
  - `default`: `meta.yaml` に `license` がないページと、メインページや一覧ページで使うものの名前。書かなければ、何も表示しません
  - `text`: 表示する文（HTML不可）。`{license}` は `name` に置き換わり、`url` があればリンクになります。`name` を省略すると、付けた名前（例：`記事用`）がそのまま入ります
  - `meta.yaml` の `license` に、ここにない名前を書くと、警告を出して何も表示しません（違うライセンスを示さないため、`default` は使いません）
  - 種類が決まったときは、`default` を書き換えるより、そのページに `license` を付けるほうが安全です。`default` を変えると、指定のない全ページの表示が一度に変わります
- **`data/navigation.yaml`（任意）**: サイドバーの項目・グループ分け・順番を自由に定義できます。未配置時は標準サイドバーに自動フォールバックします。
  ```yaml
  sidebar:
    - title: 世界を知る
      items:
        - label: メインページ
          path: /
        - label: 国家の一覧
          path: /db/?type=country
        - label: 外部コミュニティ
          url: https://example.org/community
  footer:
    pages: ["project:著作権", "project:免責事項"]
    red_link: help:記事の書き方
  ```
  - `footer` は、各ページのいちばん下に並べる、サイトについての案内ページです（MediaWiki のフッターに当たるもの）。まだないページは赤リンクになります
  - `footer.pages`: 「名前空間の `id`:ページの名前」を並べます。省略すると、`data/namespaces.yaml` に `project` があれば「著作権」「（サイト名）について」「免責事項」が並びます。`[]` なら何も出しません
  - `footer.red_link`: 赤リンクを押したときに開くページ。省略すると `help:記事の書き方` です。そのページもなければ、リンクのない赤い文字になります
- **`site.config.mjs`**:
  - `siteUrl` / `basePath`: 独自ドメイン・サブパス公開時の明示上書き（未指定時は自動算出）
  - `repositoryBranch`: GitHub 変更履歴リンクの対象ブランチ（既定 `'main'`）
  - `pages`: `{ database, categories, stubs, media, images, labels, openIssues, recent, rss }` の生成オン／オフ切替（`images` と `openIssues` は既定 `false`、`labels` は既定 `true`）
  - `homepage`: `{ showStatistics, statistics, showSearch, groupBy }`（トップページの統計表示・検索欄・一覧を分ける項目。`groupBy` は `region` / `type` / `era`、空なら分けない）
  - `sortLocale`: ページ名の並べ順に使う言語（既定 `'ja'`）
  - `database`: `{ defaultSort, filters, fullTextSearch }`（`/db/` の初期ソート・フィルタ構成。ラベル絞り込みは `page_label`、`canon_level` もエイリアスとして利用可。`fullTextSearch: true` で、名前などの一覧と、本文の検索を切り替えられます。既定 `false`）
    - 本文の検索には [Pagefind](https://pagefind.app/) を使います。索引はサイトを作るたびに自動で作られるので、`npm run dev` の画面では使えません。長い語は分けて探すので、そのとおりの語だけを探すときは `"社会主義"` のように引用符で囲みます
  - `article`: `{ backlinkMode, showEmptyFields, showEmptySections, showDataLinks }`（逆リンク表示方式・Infobox 空欄表示・中身のない「追加情報」「言及しているページ」の節の表示・ページ下部の JSON と llms.txt へのリンクの表示）
  - `recentChanges`: `{ defaultLimit, maxItems }`（`/recent/` の初期表示件数・最大収録件数）
  - `media`: `{ allowWikimediaCommons }`（Wikimedia Commons `commons:` 展開の許可・既定 `false`）
- **`data/entities/<id>/ai_summary.md`（任意・通常不要）**: 長大な完成品記事で案内要約を添えたい場合のみ配置（`canonical: false`）。
