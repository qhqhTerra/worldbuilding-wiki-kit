---
role: llm_task_guide
task: lossless_mediawiki_to_wiki_kit_conversion
input: mediawiki_wikitext_or_imported_entity_folder
output: [meta.yaml, body.md]
---

# MediaWiki記事・他Wiki → `meta.yaml` / `body.md` ロスレス変換規範

このガイドは、他Wiki（Miraheze / WikiOasis / Seesaa 等）のページまたは `scripts/import-mw-xml.mjs` で取り込んだ初期データを、**情報を落とさず（ロスレス）・CC BY-SA 4.0 の引用条件を満たしたまま** `worldbuilding-wiki-kit` 形式へ変換するための仕様書です。

編集者は手元の最新LLMへ「このファイル＋変換したい元記事」を渡して作業してください。

---

## 1. 絶対禁止事項（CC帰属・引用版保護）

- **引用時点の履歴起点（`edit_history` の底にある `kind: import` エントリ）を改ざん・削除しない**。
  - 特に `interwiki` / `source_wiki` / `source_title` / `source_url` / `source_revision_id` / `source_revision_timestamp` / `source_permalink` / `source_license` / `original_contributors` / `quoted_body`（引用時の無改変Wikitext原文）は、CC BY-SA 4.0 の引用・履歴継承の根拠となるため保持すること。
  - なお、引用時原文は `quoted_body` にそのまま保存され、以後の編集差分は GitHub のコミット履歴が自動記録するため、**未整形の「初期Markdown」を別途コミット・履歴管理する必要はない**。整形後の `body.md` をそのままコミットしてよい。
- XMLを使わず手動で他Wikiから引用する場合も、同じ形式の `kind: import` エントリを `edit_history` の一番底に必ず作成すること（元ページURL・引用時の版IDまたは取得日時・元編集者・元ライセンス・引用時原文 `quoted_body`）。
- 元記事に書かれていない設定・数値・歴史を**創作・推測で補完しない**。
- `primary_author` に移行作業者やAIの名前を勝手に入れない（複数人編集記事なら `null` のままにし、帰属は `edit_history` 底の `original_contributors` に任せる）。
- `reviewed_by` / `reviewed_at` は人間による確認前なので `null` のままにする。

---

## 2. Infobox・テンプレートの分解（`meta.yaml` 側）

- Wikitext 冒頭の `{{Infobox ...}}` や基礎情報テンプレートから、標準フィールドへ転記できる値を抽出する：
  - `region`, `era`, `government`, `capital`, `population`（整数）, `area_km2`（数値）
- 標準フィールドに収まらない独自パラメータは捨てず、`extra_infobox`（キー・値マップ）へそのまま残す。
- 記事冒頭の別名・略称は `aliases` に格納する。旧称・誤記（自動リンクに使うと誤爆するもの）は `deprecated_aliases` に分ける。
- `{{DEFAULTSORT:...}}` / `{{デフォルトソート:...}}` は本文から取り除き、値を `sort_key` に入れる（XML取り込みでは自動で入る）。書かれていない記事の読みを推測で補わない（書き方：[`SCHEMA.md`](./SCHEMA.md) の「並べ替えの読み」）。
- 記事末尾の `[[Category:...]]` は本文から取り除き、`data/categories.md` に存在するIDと一致するものを `categories` に入れる（未定義カテゴリは編集者へ報告する）。

---

## 3. Wikitext → 標準Markdown ロスレス変換ルール（`body.md` 側）

先頭に以下の英語YAMLフロントマターを付ける（人間が最終確認して完成品Wiki記事とするまでは `body_kind: factsheet` のままにし、確認後に `article` へ上げる）：

```yaml
---
body_kind: factsheet
# 以下は編集者・LLM向けの表示（ビルドには影響しない）
role: human_canonical_body
canonical: true
ai_direct_edit: forbidden
---
```

| MediaWiki 要素 | 変換後（`worldbuilding-wiki-kit` 仕様） |
| :--- | :--- |
| `== 見出し ==` / `=== 小見出し ===` | `## 見出し` / `### 小見出し` |
| `'''太字'''` / `''斜体''` | `**太字**` / `*斜体*` |
| `* 箇条書き` / `# 番号リスト` | `- 箇条書き` / `1. 番号リスト` |
| `<ref>出典テキスト</ref>` | 本文中は `[^1]`、本文末尾に `[^1]: 出典テキスト`（`<references />` タグは削除） |
| `{\| ... \|}`（MediaWikiテーブル） | GFMのMarkdownテーブル（セル結合が複雑で崩れる場合のみ最小HTML `<table class="wikitable">` として保持。`style` による色分け・装飾はビルド時サニタイズで除去される） |
| `[[File:...]]` / `[[ファイル:...]]` | **画像を無断転載しない**。元Wiki上の画像ライセンスが CC BY-SA 互換と確認できるまでは、本文にコメントまたは `[画像参照: File:...（元Wiki参照・権利確認待ち）]` として参照メモだけ残し、`needs_license_review: true` を検討する |
| Navbox（`{{Navbox ...}}` など、関連ページの枠） | `data/navboxes.yaml` に1つだけ書く。載っているページすべてに自動で出るので、本文からは取り除く |
| 転送ページ（`#REDIRECT [[...]]`） | 転送先のページの `aliases`（別名）か `former_ids`（前の `id`）に書く |
| 独自テンプレート `{{...}}` | 意味のあるテキスト（引用・注記・年表等）は本文または `extra_infobox` へ展開して落とさない。装飾のみのテンプレートは削除可 |
| 転載不可・CC BY-NC・独自ライセンス表記 | 本文から消さず、編集履歴底の `needs_license_review: true` を立てて編集者へ警告する |

リンクの変換（表のセル内でも同じ書き方）：

- `[[対象]]` / `[[対象|表示名]]`：そのまま維持（コンパイラが内部リンク・赤リンクとして解決）
- `[[対象#節名]]`：そのまま維持（`##` か `###` の見出しへのリンクになる）。節の内容が個別の記事になっているなら、その記事へのリンクに変える
- 他Wikiへの外部リンク：`data/interwiki.yaml` に登録済みなら `[[wp:共和制]]` / `[[example_mw:ページ名|表示名]]` 形式（インターウィキ）を使用可

---

## 4. 変換後のロスレス検算チェック（LLM自身が最後に行うこと）

出力を編集者へ渡す前に、元の `quoted_body` と変換後の `meta.yaml` + `body.md` を突合し、以下を必ず報告すること：

1. **見出し数・節構成**: 元記事の節が1つも抜け落ちていないか
2. **数値・年号・固有名詞**: 人口・面積・年号・人名・地名に書き換えや欠落がないか
3. **脚注件数**: `<ref>` の総数と変換後の `[^n]` の総数が一致しているか
4. **要確認事項**: 独自テンプレート・画像ファイル・権利表記・未定義カテゴリなど人間判断が必要な箇所の一覧
