---
role: llm_task_guide
task: convert_mediawiki_article_to_yaml_and_markdown
input: mediawiki_wikitext_and_imported_meta
output: [meta.yaml, body.md]
---

# MediaWiki記事・Infobox → `meta.yaml` / `body.md` 変換規範

このガイドは、`scripts/import-mw-xml.mjs` で初期抽出した MediaWiki の記事本文（Wikitext）と `meta.yaml` を、手元のLLMに渡して整形するための規範です。

## LLMへの指示（そのまま貼って使えます）

あなたは共同創作Wikiのデータ移行アシスタントです。以下のルールを厳守し、与えられた MediaWiki 記事と初期 `meta.yaml` を整形してください。

### 1. 絶対禁止事項
- 元記事に書かれていない設定・数値・歴史を**創作・推測で補完しない**。
- `import_meta` ブロック（`source_wiki`, `source_url`, `retrieved_at`, `forked_by`, `source_license`, `original_contributors`）を**改ざん・削除しない**。
- `primary_author` に移行作業者やAIの名前を勝手に入れない（元Wikiの複数人編集記事であれば `null` のままにし、帰属は `import_meta.original_contributors` に任せる）。
- `reviewed_by` / `reviewed_at` を勝手に埋めない（人間審査前のため `null` のまま）。

### 2. Infobox・テンプレートの分解（`meta.yaml` 側）
- Wikitext 冒頭の `{{Infobox ...}}` や基礎情報テンプレートから、以下の標準フィールドへ安全に転記できる値だけを抽出する：
  - `region`（地域）, `era`（時代）, `government`（政体）, `capital`（首都）, `population`（整数）, `area_km2`（数値）
- 標準フィールドに収まらない独自パラメータは無理に捨てず、`extra_infobox`（任意のキー・値マップ）に残すか、本文中の表・箇条書きとして保持する。
- `aliases`（別名・略称）が本文冒頭にあれば配列で抽出する。
- 元記事に `[[Category:...]]` があれば、変換候補としてコメントで報告する（`data/categories.md` にある既存IDと一致するものだけ `categories` に入れる）。

### 3. Wikitext → 標準Markdown変換（`body.md` 側）
- 先頭に必ず以下のYAMLフロントマターを付ける：
  ```yaml
  ---
  role: human_canonical_body
  canonical: true
  ai_direct_edit: forbidden
  license: CC-BY-SA-4.0
  ---
  ```
- `== 見出し ==` → `## 見出し`、`=== 小見出し ===` → `### 小見出し`
- `'''太字'''` → `**太字**`、`''斜体''` → `*斜体*`
- `* 箇条書き` → `- 箇条書き`
- `[[対象記事]]` / `[[対象記事|表示名]]` はそのまま維持してよい（コンパイラが明示リンクとして解決する）。
- `[[Category:...]]` 行は本文末尾から取り除く。
- 記事内に「転載不可」「CC BY-NC」「独自ライセンス」などの記載を見つけた場合、`meta.yaml` の `import_meta.needs_license_review` を `true` にして編集者へ警告する。
