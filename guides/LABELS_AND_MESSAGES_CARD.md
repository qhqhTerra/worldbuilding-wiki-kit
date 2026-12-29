---
role: writing_card
audience: [human_editors, external_llms]
---

# ラベル・文言 設定カード（`labels.yaml` / `messages.yaml`）

編集者や外部 LLM が `data/labels.yaml` と `data/messages.yaml` を迷わず作成・調整するための簡潔な書き方カードです。

---

## 1. 共通ルール

1. **使えるトーン（`tone`）は6段階のみ**：`hidden` / `muted` / `default` / `notice` / `warning` / `strong`（省略時は `default`、未定義値は警告＋`default` にフォールバック）。
2. **HTML タグ禁止**：`text` にはプレーンテキストのみ書きます（HTML 記号は自動エスケープされます）。
3. **リンクは任意（`link`）**：内部パス（`/wiki/policy`）または `https://...` のみ許可（`javascript:` 等は拒否＋警告）。
4. **ファイル自体が任意**：
   - `data/messages.yaml` を置かない場合：日本語の標準文言が使われます。
   - `data/labels.yaml` を置かない場合：ラベル表示・見出し除外・文中ラベル変換はすべてオフになり、警告も出ません（キットは「正史」「要検討」等の語彙を固定しません）。
5. **日付・数字コードはクォート推奨**：YAML の `2026-12-17` や `0117` のような値は `"2026-12-17"`, `"0117"` のように引用符で囲むと意図しない型変換を防げます。

---

## 2. `data/labels.yaml` の書き方

ページ単位（`page`）・見出し節単位（`section`）・本文インライン（`inline`）の3種類を定義します。

```yaml
# 1) ページラベル：各 meta.yaml の `labels: [canonical]`（複数可）から参照
page:
  caption: "区分"           # 任意：/db/ フィルタや Infobox 等の見出し名
  values:
    canonical:
      text: "正史確定"
      tone: muted
      autolink: true        # true（既定）= 自動リンク対象 / false = 自動リンク除外
      export: main          # main（既定）| separate（別枠ファイル）| exclude（LLM書き出し除外）
    provisional:
      text: "検討中"
      tone: notice
      autolink: true
      export: main
    idea:
      text: "未確定アイディア"
      tone: notice
      autolink: false
      export: separate
    deprecated:
      text: "旧設定"
      tone: muted
      autolink: false
      export: exclude

# 2) 節ラベル：body.md の `##` / `###` 見出しに `match` 語が含まれると自動適用
section:
  old:
    match: [旧設定, 撤回, 没案]
    text: "旧設定"
    tone: muted
    autolink: false         # 配下の自動リンク・逆リンクを抑止
    export: exclude         # LLM向けバンドル書き出しから除外
  idea:
    match: [未確定, 検討中, アイディア, アイデア]
    text: "未確定"
    tone: notice
    autolink: false
    export: separate        # all-separate.md へ分離書き出し

# 3) 文中ラベル：本文の `[キーワード]` や `[キーワード: 補足]` を自動装飾
# ※ コードブロック（```）・インラインコード（`...`）・リンク `[text](url)`・脚注 `[^1]`・内部リンク `[[...]]` は変換されません
inline:
  要検討:
    tone: warning
    list: true              # true にすると /open-issues/（要検討事項一覧）へ自動集計
  未判定:
    text: "未判定"          # 省略時はキー名（キーワード）を表示
    tone: notice
    list: true
```

---

## 3. `data/messages.yaml` の書き方

変えたいキーだけを書きます（未記載キーは日本語の既定値が維持されます）。

文字列だけの短縮形、または `{ text, tone, link }` 形式のどちらでも記述でき、フラットなキー名または階層記法が使えます。

```yaml
# テスト公開バナーを非表示にしたい場合
header.notice.test:
  text: テスト公開モード (noindex)
  tone: hidden

# Infobox の自己申告確認欄の見出しを変更
article.infobox.reviewed_label: 確認メモ

# DB整理シート上部のバナー文言とトーンを変更
article.banner.factsheet:
  text: このページは執筆前の設定メモ段階です。
  tone: notice

# 要検討事項ページのタイトル・注記を世界観に合わせて変更
open_issues.title: 未解決メモ一覧
open_issues.notice:
  text: 本文中の未解決タグを集計した一覧です。
  tone: muted
```

### 上書き可能なキー一覧

既定の文言は `scripts/labels-and-messages.mjs` の `DEFAULT_MESSAGES` にあります。

- ページ名とタブ名：`main.title` / `main.nav_label` / `database.title` / `database.nav_label` / `categories.title` / `categories.nav_label` / `media.title` / `media.nav_label` / `recent.title` / `recent.nav_label`
- `/db/` の説明、検索欄、件数、並べ替え：`database.subtitle` / `database.search_placeholder` / `database.count`（`{shown}` と `{total}` は件数に置換） / `database.reset_button` / `database.filter_all` / `database.sort.label` / `database.sort.article_priority`（`{article}` は `body_kind.article` の語に置換） / `database.sort.name` / `database.sort.type` / `database.mode.list` と `database.mode.text`（一覧と本文の検索の切り替え） / `database.text_unavailable`
- `/db/` の表の見出しと絞り込みの名前：`database.fields.name` / `.type` / `.body_kind` / `.region` / `.era` / `.attributes` / `.page_label`（`labels.yaml` の `page.caption` があればそちらを優先） / `.activity_status`。`name` と `activity_status` のほかは、`tone: hidden` で表の列ごと非表示（絞り込みの有無は `site.config.mjs` の `database.filters`）。行の中の語は `database.aliases_label` / `database.activity_label`（`page_label` の列の中に出る）
- カテゴリの一覧：`categories.subtitle` / `categories.tree_heading` / `categories.report_note`（この3つは `tone: hidden` で非表示） / `categories.id_label`（`tone: hidden` で、一覧と各カテゴリのidを非表示） / `categories.member_count`（`{count}` は件数に置換） / `categories.main_entity_label` / `categories.uncategorized_heading`
- カテゴリごとのページ：`category.main_entity_label` / `category.children_heading` / `category.no_children`（`tone: hidden` で、下位カテゴリがないときに節ごと非表示） / `category.members_heading`（`{name}` はカテゴリ名に置換） / `category.no_members` / `category.parents_label` / `category.top_label`
- 画像の一覧：`media.subtitle`（`{count}` は件数に置換。`tone: hidden` で非表示） / `media.columns.preview` / `media.columns.file` / `media.columns.title` / `media.columns.credit` / `media.columns.history`（`file` と `history` は `tone: hidden` で列ごと非表示） / `media.unused` / `media.history_link` / `media.empty`（画像が1枚もないとき）
- 層の呼び方：`body_kind.article` / `body_kind.factsheet` / `body_kind.none`（それぞれ `_long`、`factsheet` と `none` は `_short` もあり。書かなければ同じ語になる）
- トップページ：`home.intro` / `home.articles.heading` / `home.database.heading` / `home.guide.heading`（`tone: hidden` で欄ごと非表示） / `home.ungrouped_label` / `home.search_button`
- フッターの、まだない案内ページにマウスを乗せたときの文：`footer.missing_page_title`（`{name}` はページ名）
- フッターの補足文：`footer.notice`（`tone: hidden` で非表示。ライセンスの文は `data/licenses.yaml` に書く）
- 記事ページ：`article.last_edit_label` / `article.primary_author_label` / `article.infobox.id_label`（`tone: hidden` で行ごと非表示） / `article.infobox.aliases_label` / `article.sub_articles.heading` / `article.footnotes.heading` / `article.addenda.heading` / `article.backlinks.heading` / `article.ai_summary.summary`
- 権利と編集履歴：`article.provenance.heading` / `article.contributors_label` / `article.edit_history.summary` / `article.edit_history.default_role` / `article.recorded_by_label`
- 画像ごとのページ（作者、投稿者、ライセンス、出典、使用しているページ、未記載の語は、画像の一覧でも使う）：`image.page_label` / `image.original_label` / `image.author_label` / `image.uploader_label` / `image.license_label` / `image.source_label` / `image.used_in_label` / `image.history_label` / `image.empty_value`
- `header.notice.test` / `header.notice.public`
- `article.banner.factsheet` / `article.banner.none`
- `article.infobox.reviewed_label`
- `article.non_canon_notes.heading` / `article.non_canon_notes.ideas_summary` / `article.non_canon_notes.deprecated_summary`
- `open_issues.title` / `open_issues.subtitle` / `open_issues.notice` / `open_issues.nav_label`
- `llms.priority_note` / `llms.canonical_note` / `llms.articles.heading` / `llms.database.heading`

---

## 4. 確認方法

- ビルド後に `/labels/` を開くと、定義中の全ラベル・6段階トーンの見本・各スイッチ（`autolink` / `export` / `list`）を一覧確認できます。
- 記事の `meta.yaml` に未定義のラベル ID を書いた場合、ビルドは止まらず `muted` トーンで生 ID を表示し、1行の `[WARN]` を出します。
