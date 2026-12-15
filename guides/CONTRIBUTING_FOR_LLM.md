---
role: llm_contributor_guide
audience: [external_llms, human_editors]
read_scope:
  canonical_data: data/
  guides: guides/
  do_not_edit_without_request: [src/, scripts/, .github/]
write_rules:
  human_body: "Never overwrite existing body.md prose without explicit human instruction; propose drafts separately."
  ai_summary: "Regenerable helper summary only; must keep canonical: false."
  attribution: "Never replace original authors with the importer or AI."
---

# 編集者・外部LLM向け 総合ガイド（CONTRIBUTING FOR LLM）

このファイルは、編集者が手元のLLM（ChatGPT / Claude / Gemini等）にリポジトリを読み込ませて「この仕組みは何なのか」「どうやって投稿・編集するのか」を相談・作業するときの総則です。

## 1. このリポジトリの役割

- Discord で行われる議論・設定追加や、旧MediaWikiの資産を、**裏方データベース（`data/`）＋公開静的Wiki（Astro / GitHub Pages）**として管理する共同創作基盤です。
- 読むべき正本はすべて `data/` 配下にあります。`src/` や `scripts/` はサイト生成用の機械室なので、通常の記事作成・設定追加では編集しません。

## 2. データの3層構造（最重要ルール）

各エンティティは `data/entities/<id>/` に最大3つのファイルを持ちます。

1. **`meta.yaml`（構造化DB・正本）**
   - 基本属性（名称・別名・地域・時代・政体・人口など）、カテゴリ所属（`categories`）、誰の何日の追記（`addenda`）、審査証跡（`reviewed_by`, `reviewed_at`）、旧Wiki移行来歴（`import_meta`）を記録します。
   - 記事本文（`body.md`）がまだない項目も、`meta.yaml` だけを置けば自動的に **DB探索ビュー（`/db/`）** と詳細ページに掲載されます。
2. **`body.md`（人間執筆者の本文・聖域）**
   - フロントマターに `role: human_canonical_body`, `ai_direct_edit: forbidden` を持ちます。
   - **LLMは既存の `body.md` を無断で書き換えてはいけません。** 編集者から明示的に下書き・校正を依頼された場合のみ案を提示し、最終判断・反映は人間が行います。
   - 記事内リンクは自動リンクされますが、`[[項目名]]` または `[[項目名|表示名]]` で明示リンクも可能です。
3. **`ai_summary.md`（案内用要約・非正本）**
   - フロントマターに `canonical: false`, `regenerable: true` を持ちます。
   - 閲覧者や外部AI向けの短い案内文です。本文やDBに書かれていない事実を創作・補完してはいけません。

## 3. 新規投稿・編集の基本手順（LLMが編集者へ案内すべきこと）

- **まずDB登録だけしたいとき**: `data/entities/<新しい英数字id>/meta.yaml` だけを作成する（執筆者IDが `data/authors.yaml` に無ければ先に登録する）。
- **記事本文を書くとき**: 同じフォルダに `body.md` を追加する。
- **Discordの議論で決まった設定を追記するとき**: `body.md` を直接いじらず、`meta.yaml` の `addenda` 配列に「誰の・何日の・どのチャンネル由来の追記か」を1件足す（詳細：`guides/discord_to_addenda.md`）。
- **カテゴリ構造を変えたいとき**: `data/categories.md` のツリーを編集し、必要なら各 `meta.yaml` の `categories` を更新する（詳細：`guides/summary_and_category.md`）。
- **旧MediaWikiから移行するとき**: まず `node scripts/import-mw-xml.mjs` で機械的に帰属情報と最新本文を取り込み、その後のInfobox分解や記法変換を `guides/mediawiki_to_data.md` に従って行う。

## 4. ライセンスと帰属（絶対に崩してはいけない規範）

- `data/` 配下の創作物は **CC BY-SA 4.0** です。
- 旧Wiki移行記事の `primary_author` に移行作業者（`forked_by`）やAIの名前を入れてはいけません。元編集者は必ず `import_meta.original_contributors` に保持してください。
- `reviewed_by` / `reviewed_at` は人間による審査が完了するまで `null` のままにしてください（LLMが勝手に審査済みにしない）。
