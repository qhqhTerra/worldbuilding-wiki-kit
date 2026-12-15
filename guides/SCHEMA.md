---
role: data_schema_reference
audience: [human_editors, external_llms]
canonical_compiler: scripts/compile-db.mjs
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
| `type` | — | string | 種別（例：`country`, `continent`, `landform`, `sea`, `person`, `event`, `organization` 等、自由） |
| `code` | — | string | 任意の整理番号（例：`C1`, `G1`, `E01`） |
| `aliases` | — | string[] | 作中別名・略称（`link_mode: auto` 時は自動リンク対象） |
| `deprecated_aliases` | — | string[] | 旧称・誤記・禁止語（`/db/` 検索逆引きのみ対象。**自動リンクには使わない**） |
| `link_mode` | — | string | `auto`（既定・自動リンク可） / `explicit_only`（`[[...]]` 明示時のみ） / `disabled` |
| `canon_level` | — | string | `canonical`（正史） / `provisional`（検討中・仮採用） / `idea`（アイディア） / `deprecated`（廃止）。`idea`・`deprecated` は自動リンクから除外。**※出力JSONの `layers.*.canonical` は「AI要約に対する人間由来の正本テキストか（正本性）」であり、`canon_level`（作中の正史採用段階＝正史性）とは別軸です** |
| `status` | — | string | 画面表示用の状態ラベル（例：`正史確定`, `検討中`, `移行確認待ち`） |
| `activity_status` | — | string | 任意の稼働状態ラベル（例：`現役`, `低活動`, `休止`） |
| `categories` | — | string[] | `data/categories.md` に定義されたカテゴリIDの配列 |
| `parent_id` | — | string | 上位エンティティの `id`（指定すると親ページに「関連する詳細子記事」として自動表示） |
| `section_slot` | — | string | 親記事内の担当領域ラベル（例：`geography`, `history`） |
| `region` / `era` | — | string | 地域・時代（`/db/` のフィルタ・Infobox に使用） |
| `government` / `capital` / `population` / `area_km2` | — | string / number | 国家向けの標準Infobox項目（任意。人口と面積が数値なら人口密度を自動算出） |
| `extra_infobox` | — | map | 国家以外の種別や独自パラメータ用の任意キー・値マップ（例：`種別: 山脈`, `所属: アルファニア共和国`） |
| `primary_author` | — | string \| null | 主担当・主執筆者のIDまたはクレジット文字列（未登録文字列も可） |
| `contributors` | — | array | 関与者配列：`[{ author: "hogehoge", role: "執筆" }]` |
| `edit_history` | — | array | 簡易編集履歴配列（新しい順推奨）。通常編集は `{ date, editor, summary }`。外部Wiki引用起点は `kind: "import"` を底に置く（下記参照） |
| `reviewed_by` / `reviewed_at` | — | string \| null | 人間による審査証跡 |
| `addenda` | — | array | 誰の何日の追記配列：`[{ id, date, author, kind, source, text, recorded_by, verified_by }]` |
| `provenance` | — | object | 典拠メタ：`{ source_platform, source_scope, source_channel, source_channel_url, derived_from, upstream_origin }` |
| `ideas` / `deprecated_notes` | — | array | 任意：本文とは別に折りたたみ枠へ保管したい未確定メモ・旧設定 `[{ title, text, source }]` |

### `edit_history` 底の外部Wiki引用エントリ（`kind: "import"`）

```yaml
edit_history:
  - date: "2026-12-16"
    editor: hogehoge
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
role: human_canonical_body
body_kind: article          # article（完成品Wiki記事）または factsheet（DB整理シート）
canonical: true
ai_direct_edit: forbidden
license: CC-BY-SA-4.0
---
標準Markdown本文。`##` / `###` から目次を自動生成。
- 脚注：`[^1]` と末尾 `[^1]: 出典テキスト`
- 要確認タグ：`[要検討: 詳細]` または `` `[要検討: 詳細]` ``
- 明示内部リンク：`[[対象]]` / `[[対象|表示名]]`
- インターウィキ：`[[wp:共和制]]` / `[[example_mw:ページ名|表示名]]`
- 「旧設定 / 撤回 / 未確定 / 検討中 / アイディア / 没案」を含む見出し配下は自動リンク・逆リンクから自動除外
```

---

## 3. その他のマスタファイル

- **`data/categories.md`**: 2スペースインデント箇条書きで階層定義。`- 表示名 [id: cat_id]`、代表記事付きは `[id: cat_id, main: entity_id]`、複数親DAG参照は `- @cat_id`。
- **`data/stubs.yaml`**: `stubs: [{ id, name, aliases, note }]`。本文中の該当語が `/stubs/#<id>` への赤リンクになります。
- **`data/authors.yaml`**: `authors: [{ id, display_name, former_names, match_names, role, public_profile }]`。ID・呼称の対照表（空でも可）。
- **`data/profiles/<id>.md`**: 自己紹介記事。フロントマターに `id`, `display_name`, `role`, `namespace_label`（任意）, `links: [{ label, url }]` を記載。
- **`data/interwiki.yaml`**: `prefixes.<key>: { name, url, permalink_url, user_url }`（`$1`=URLエンコード済みタイトル/ユーザー名、`$2`=oldid）。
- **`data/entities/<id>/ai_summary.md`（任意・通常不要）**: 長大な完成品記事で案内要約を添えたい場合のみ配置（`canonical: false`）。
