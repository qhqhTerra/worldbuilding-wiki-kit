---
role: repository_overview
audience: [human_editors, external_llms]
canonical_data_dir: data/
code_license: MIT
content_license: CC-BY-SA-4.0
---

# Worldbuilding Wiki Kit（共同創作データベース＆Wiki 汎用基盤）

Discord を一次情報・議論・統治の拠点としつつ、公開側を **GitHub ＋ Astro（静的サイト）** で構築するための、シェアワールド・架空世界創作向け汎用スターターキットです。

MediaWiki（Wikipedia）由来の落ち着いた百科事典ビジュアルを保ちながら、裏方の構造化データベース（YAML / Markdown）から以下の3つを自動生成します。

1. **Wiki記事ビュー（`/wiki/<id>`）**: 右寄せInfobox・目次・折りたたみAI要約・人間本文（自動リンク済み）・誰の何日の追記・逆リンク・カテゴリ・CC BY-SA 4.0帰属表示
2. **DB探索ビュー（`/db/`）**: 記事化前の `meta.yaml` のみの項目も含めて検索・絞り込み・並べ替えできる一覧画面
3. **AIエージェント向けデータ層**: `llms.txt`、`entities.json`、ページ単体JSON（`/api/wiki/<id>.json`）、および各ページの構造化メタデータ

---

## 設計思想（このリポジトリの約束ごと）

- **コードは薄く・決定論的・Node.js一本化**: 外部LLMのAPI呼び出しをシステムに組み込みません。ビルドは100%オフライン・再現可能に動きます。
- **編集者各自のLLMに自然言語の規範で任せる**: `guides/` 配下に、編集者が手元の最新LLM（ChatGPT / Claude / Gemini等）へそのまま渡せる作業規範を置いています。リポジトリ全体を読み込ませれば、LLMが「これは何か・どう投稿すべきか」を案内できます。
- **本文は聖域、3層を明確に分離**:
  - `body.md`: 人間執筆者の創作本文（正本・AIによる直接書き換え禁止）
  - `meta.yaml`: DB属性、カテゴリ所属、誰の何日の追記（`addenda`）、審査証跡（`reviewed_by`）、MediaWiki移行来歴（`import_meta`）
  - `ai_summary.md`: 機械生成の案内用要約（非正本・再生成可）
- **記事（エンティティ）とカテゴリ（分類の器）を分離**:
  - カテゴリ階層は `data/categories.md` の1ファイルだけで中央管理し、書き換えるだけでサイト全体のツリーが組み変わります（各記事の `body.md` には触れません）。
- **ライセンス分離**:
  - プログラム・テンプレート（`src/`, `scripts/` 等）: **MIT License**（`LICENSE`）
  - 創作データ（`data/` 配下）: **CC BY-SA 4.0**（`LICENSE-CONTENT.md`）

---

## フォルダ構成

| パス | 役割 | 誰が触るか |
| :--- | :--- | :--- |
| `data/authors.yaml` | 執筆者マスタ（ID・表示名・旧名・役割） | 運営・編集者 |
| `data/stubs.yaml` | 未作成の重要固有名詞台帳（赤リンク用） | 運営・編集者 |
| `data/categories.md` | カテゴリツリー定義（1ファイル中央管理） | 運営・編集者（＋各自のLLM） |
| `data/entities/<id>/` | 各エンティティ（`meta.yaml` / `body.md` / `ai_summary.md`） | 編集者（`body.md` は人間正本） |
| `guides/` | 編集者・外部LLM向けの作業規範ドキュメント | 参照用・ルール改定時 |
| `site.config.mjs` | サイト名・左上ロゴ・`noindex` 切替などの共通設定 | 立ち上げ時のみ |
| `scripts/` | DBコンパイラ（`compile-db.mjs`）とXML変換器（`import-mw-xml.mjs`） | 普段は触らない |
| `src/` | AstroページおよびMediaWiki風CSS | 普段は触らない |

---

## ローカル動作確認（Node.js 22+ のみで完結）

```bash
npm install
npm run dev
```

ビルド確認（`public/llms.txt`, `public/entities.json`, `public/category-report.md`, `dist/` を生成）：

```bash
npm run build
```

※Windows PowerShell で実行ポリシーにより `npm` が弾かれる場合は `npm.cmd install` / `npm.cmd run build` を使用してください。

---

## MediaWiki XMLダンプからの初期取り込み（決定論的1段階変換）

MediaWikiの `Special:Export` で取得したXMLから、過去リビジョン差分本文を破棄しつつ、**最新本文＋編集者ごとの編集回数集計＋CC帰属メタ情報**のみを `data/entities/` へ出力します。

```bash
node scripts/import-mw-xml.mjs path/to/export.xml \
  --source-wiki "旧Wiki名" \
  --base-url "https://example.org/wiki/" \
  --source-license "CC BY-SA 4.0" \
  --forked-by user_alpha
```

取り込んだ直後のMediaWiki記法や独自Infoboxの分解は、スクリプトに無理やり書かず、[`guides/mediawiki_to_data.md`](./guides/mediawiki_to_data.md) を手元のLLMに渡して整形してください。

---

## GitHub Pages 公開設定

1. リポジトリの **Settings → Pages → Build and deployment → Source** を **`GitHub Actions`** に設定します。
2. `main` ブランチへ push すると `.github/workflows/deploy.yml` が自動実行され、公開URLへ反映されます。
3. 本番公開する準備が整ったら、`site.config.mjs` の `noindexTestMode` を `false` に変更してください。
