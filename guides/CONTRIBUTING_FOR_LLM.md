---
role: llm_contributor_guide
audience: [external_llms, human_editors]
read_scope:
  canonical_data: data/
  guides: guides/
  site_config: site.config.mjs
  do_not_edit_without_request: [src/, scripts/, .github/]
write_rules:
  human_body: "Never overwrite existing body.md prose without explicit human instruction; propose drafts separately."
  ai_summary: "Optional only; do not fabricate ai_summary.md for short factsheets unless requested."
  attribution: "Never replace original authors with the importer or AI; keep edit_history[kind=import] intact."
---

# 編集者・外部LLM向け 総合ガイド（CONTRIBUTING FOR LLM）

このファイルは、編集者が手元の最新LLM（ChatGPT / Claude / Gemini 等）へリポジトリを読み込ませ、「この仕組みは何か」「どう投稿・更新すればよいか」を相談・作業するための総則です。

## 1. リポジトリ構造と優先序列

- 正本データはすべて `data/` 配下にあります。`src/` や `scripts/` はサイト生成用の機械室なので、通常の記事作成・設定追加では編集しません。直すときは [`guides/DECISIONS.md`](./DECISIONS.md) に従ってください。
- `meta.yaml` / `body.md` 等の全フィールド定義は [`guides/SCHEMA.md`](./SCHEMA.md) を参照してください。
- サイト全体の名称・ロゴ・名前空間ラベル（`参加者` / `執筆者` 等）・`profileMode`・`noindex`・生ログ案内文は `site.config.mjs` で制御します。
- **公開側の表示優先順位**:
  1. **完成品Wiki記事（`body.md` に `body_kind: article`）**: 没案・未確定メモ・変遷過程を弾いた人間執筆の正本。閲覧者・外部AIへ最優先で出す層。
  2. **データベース整理シート・未記事化レコード（`body_kind: factsheet` または `meta.yaml` のみ）**: 一次ログから蒸留された整理シートや登録済みレコード。DB整理シート段階では原文を勝手に言い換えず、`ai_summary.md` も無理に作らない。
  3. **非正本（旧設定・未確定メモ・任意の `ai_summary.md`）**: 正史とは明確に分離し、自動リンク対象からも除外する。

## 2. リンクのルール（重要：2行だけ覚える）

リンクは**ビルド時にシステム（コンパイラ）が自動生成するのが基本**です。編集者やLLMが本文中の単語を1つずつ探して `[[...]]` を手打ちする必要はありません。

1. **本文は普通の日本語で書いてよい**: `data/entities/*/meta.yaml` の `name`・`aliases` と、`data/stubs.yaml` の語句は、ビルド時に自動でリンク化されます（最長一致・1ページ初出1回・見出し内は除外）。`data/labels.yaml` で `autolink: false` としたラベルについては、そのラベルを付けたページへの自動リンクと、該当する節の配下での自動リンクが行われません（`[[...]]` で明示したリンクは有効です）。
2. **例外だけ明示する**:
   - 未作成の重要固有名詞を赤リンク（未作成語一覧 `/stubs/#<id>` へのリンク）にしたいときは、本文をいじらず `data/stubs.yaml` に1件追加する。
   - 他Wikiへの外部リンクだけインターウィキ記法 `[[prefix:ページ名]]` または `[[prefix:ページ名|表示名]]` を使う（使用可能な `prefix` は `data/interwiki.yaml` を参照）。
   - `link_mode: explicit_only` の記事や2回目以降の意図的リンクには `[[対象]]` を使う。

## 3. 人物データ（4層の扱い）

1. **他Wikiの引用元執筆者**: 各記事 `meta.yaml` の `edit_history` 底（`kind: import`）の `original_contributors` に記録する（`interwiki` に `user_url` があれば元Wikiの利用者ページへ自動リンクされる）。
2. **Discord ID・クレジット文字列**: `meta.yaml` の `primary_author` / `contributors` / `edit_history` / `addenda` には、事前登録なしの文字列をそのまま書いてもビルドできる。
3. **IDとニックネームの対照表（`data/authors.yaml`）**: 必要に応じて一意IDと表示名・旧名・別表記（`match_names`）の対照表を置く。
4. **Wiki上の自己紹介ページ（`data/profiles/<id>.md`）**: 本人が自己紹介・外部リンク等を明示投稿（または代理投稿）した場合に配置する。`site.config.mjs` の `profileMode` に応じて `/authors/<id>/` ページが生成される。

## 4. 新規投稿・編集・移行の基本手順

- **DB登録だけしたいとき**: `data/entities/<新しい英数字id>/meta.yaml` だけを作成する。
- **DB整理シートを置くとき**: `meta.yaml` に加え、`body.md`（フロントマターに `body_kind: factsheet`）を原文のまま配置する。
- **完成品Wiki記事を書くとき**: `body.md` のフロントマターを `body_kind: article` とし、没案・未確定メモを本文から外して執筆する。
- **Discordの決定事項を追記するとき**: 既存 `body.md` を無断編集せず、`meta.yaml` の `addenda` 配列に「誰の・何日の・どこの追記か」を足す（詳細：`guides/discord_to_addenda.md`）。
- **編集履歴の書き方**: 1文字修正・誤字訂正は GitHub のコミット履歴へ任せる。`meta.yaml` の `edit_history` には、クレジットを残すべき意味のある編集（新規作成・大幅加筆・代理反映等）だけを簡潔な数行ログとして記録する。
- **他Wikiから CC BY-SA で引用するとき**: XML取り込み（`scripts/import-mw-xml.mjs`）または手動引用のいずれでも、`edit_history` の底（`kind: import`）に元Wiki・版ID（`oldid`）・日時・元編集者・ライセンス・引用時点の無改変原文（`quoted_body`）を残し、整形後の `body.md` を直接コミットする（詳細：`guides/mediawiki_to_data.md`）。
- **カテゴリ構造を変えるとき**: `data/categories.md` の1ファイルを編集する（詳細：`guides/summary_and_category.md`）。
