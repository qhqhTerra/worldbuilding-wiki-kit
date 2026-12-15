---
role: llm_task_guide
task: generate_ai_summary_and_organize_categories
input: [entity_meta_and_body, categories_md, category_report_md]
output: [ai_summary.md, categories.md_or_patch]
---

# AI要約（`ai_summary.md`）作成 ＆ カテゴリツリー整理規範

## 1. `ai_summary.md` 作成ルール（任意機能・通常は不要）

`ai_summary.md` は**任意ファイル**です。DB整理シート（`body_kind: factsheet`）や短い記事では作成しないでください。長大な完成品Wiki記事（`body_kind: article`）に対して編集者から明示的に依頼された場合のみ、対象エンティティの `meta.yaml` と `body.md` を根拠に100〜220文字程度の案内要約を作成します。

- 必須フロントマター：
  ```yaml
  ---
  role: ai_generated_summary
  canonical: false
  regenerable: true
  generated_by: external-llm
  generated_at: "YYYY-MM-DD"
  based_on_rev: "v1"
  ---
  ```
- 根拠ファイルに書かれていない事実を一切推測・追加しないこと。
- 記事化前（`body.md` がない）の項目では、無理に要約を作らず空のままにしてよい。

## 2. カテゴリツリー（`data/categories.md`）整理ルール

このシステムでは**「記事（エンティティ）」と「カテゴリ（分類の器）」を分離**しています。
例：現代国家の記事「ドイツ連邦共和国」と、西ドイツ・東ドイツ・神聖ローマ帝国等を束ねるカテゴリ「ドイツ」は別物として扱います。

- カテゴリ構造全体は `data/categories.md` の1ファイルのみで管理します。
- 書式：
  - `- カテゴリ名 [id: cat_id]`（通常のカテゴリ）
  - `- カテゴリ名 [id: cat_id, main: entity_id]`（代表記事を持つカテゴリ）
  - `- @cat_id`（既存の別カテゴリを2つ目の親にもぶら下げるDAG参照）
- **記事の所属変更を提案するとき**は、全記事を一括書き換えせず、変更が必要な記事だけの短いパッチリスト（例：`alphania: +cat_new, -cat_old`）として出力してください（既存記事の誤削除を防ぐため）。
- 現在の所属状況の全体像は、ビルド時に自動生成される `public/category-report.md` を参照できます。
