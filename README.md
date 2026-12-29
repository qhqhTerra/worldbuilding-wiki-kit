---
role: repository_overview
audience: [human_editors, external_llms]
canonical_data_dir: data/
guides_dir: guides/
code_license: MIT
content_license: see LICENSE-CONTENT.md
---

# Worldbuilding Wiki Kit（共同創作データベース＆Wiki 汎用テンプレート）

Discord などを一次情報・議論の拠点としつつ、公開側を **GitHub ＋ Astro（静的サイト）** で構築するための、シェアワールド・架空世界創作向け汎用スターターキットです。

※本リポジトリに入っている `data/` は、機能をひと通り確認するための**完全なダミー世界**（二大陸・山脈/大河/平原・三海・三国家・三人物・`執筆者:ほげほげ`）です。

- **公開デモサイト**: https://qhqhterra.github.io/worldbuilding-wiki-kit/

---

## デモの見どころ（どこを見ると何が分かるか）

はじめての人は、書き方と見え方を並べた見本のページ [`ヘルプ:このキットでできること`](https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/help_features/) から見てください。

| 確認したい機能 | サンプルページ |
| :--- | :--- |
| **完成品Wiki記事（正本・最優先表示）** ＋ インターウィキ ＋ 編集履歴底の CC 引用原文 | [`/wiki/alphania/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/alphania/)（アルファニア共和国） |
| **DB整理シート（未記事化・箇条書き段階）** ＋ 旧設定/未確定節の自動リンク抑止 ＋ `[要検討]` タグ | [`/wiki/betaland/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/betaland/)（ベータランド王国） |
| **DB登録のみ（`meta.yaml` のみ・本文未執筆）** ＋ 誰の何日の追記（`addenda`） | [`/wiki/gamma_city/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/gamma_city/)（ガンマ自由市） |
| **親子記事の自動集約（大陸 → 山脈・大河・平原）** | [`/wiki/alpha_continent/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/alpha_continent/)（アルファ大陸） |
| **DB探索ビュー（URLクエリ復元・種別/地域/時代/稼働状態/正史区分フィルタ）** | [`/db/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/db/) / [`/db/?type=country`](https://qhqhterra.github.io/worldbuilding-wiki-kit/db/?type=country) |
| **1ファイル中央管理カテゴリツリー（記事とカテゴリの分離・複数親DAG）** | [`/categories/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/categories/) |
| **未作成語（赤リンククリックで該当行へジャンプ＆強調）** | [`/stubs/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/stubs/) |
| **画像・メディア一括一覧（クレジット・使用記事逆引き・GitHub履歴）** | [`/media/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/media/) |
| **ラベル定義・6段階トーン見本一覧（`data/labels.yaml` 自動反映）** | [`/labels/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/labels/) |
| **最近の更新（初期20件・件数/期間切替・RSSフィード）** | [`/recent/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/recent/) / [`/rss.xml`](https://qhqhterra.github.io/worldbuilding-wiki-kit/rss.xml) |
| **人物ページ（自己記事提出者のみ生成／未提出者はクレジット文字のみ）** | [`/authors/hogehoge/`](https://qhqhterra.github.io/worldbuilding-wiki-kit/authors/hogehoge/)（`執筆者:ほげほげ`） |
| **AIエージェント・機械可読データ層・LLM向けバンドル** | [`/llms.txt`](https://qhqhterra.github.io/worldbuilding-wiki-kit/llms.txt) / [`/entities.json`](https://qhqhterra.github.io/worldbuilding-wiki-kit/entities.json) / [`/bundles/index.json`](https://qhqhterra.github.io/worldbuilding-wiki-kit/bundles/index.json) / [`/api/wiki/alphania.json`](https://qhqhterra.github.io/worldbuilding-wiki-kit/api/wiki/alphania.json) |

---

## 設計思想（このキットの約束ごと）

- **薄く・LLM非内蔵・Node.js一本化**: システム内にLLMのAPI呼び出しを組み込みません。同じデータと設定からは、オフラインでも同じサイトが生成されます。
- **表の見た目はMediaWiki（Wikipedia）の基本ビジュアル**: 白基調・左サイドバー・右寄せInfobox・自動目次・下部カテゴリ枠。サイト名・ロゴ・表示設定は `site.config.mjs`、UI文言は `data/messages.yaml`、ラベル語彙は `data/labels.yaml`、種別別Infoboxは `data/infobox.yaml`、サイドバーは `data/navigation.yaml` で、コードに触れず差し替えできます（逆引き表：[`guides/CUSTOMIZE.md`](./guides/CUSTOMIZE.md)）。
- **許可リスト方式の安全な HTML 処理**: Markdown 基本表現に加え、ルビ（`<ruby>`）・折りたたみ（`<details>`）・セル結合表（`<table class="wikitable">`）等を許可し、スクリプトや任意スタイル・外部画像等はビルド時に無害化・警告します（規約：`guides/SCHEMA.md`）。
- **編集者各自の最新LLMに自然言語の規範で任せる**: `guides/` 配下に作業規範とデータ仕様早見表（`guides/SCHEMA.md`）を同梱しています。リポジトリ全体を編集者手元のLLMへ読ませれば、投稿や変換を案内できます。
- **優先序列のあるデータ構造**:
  1. **完成品Wiki記事（`body.md` / `body_kind: article`）**: 没案・未確定メモを弾いた人間執筆の正本（最優先表示）。
  2. **DB整理シート／未記事化レコード（`body_kind: factsheet` または `meta.yaml` のみ）**: 記事化前の整理素材やDB項目。
  3. **任意のAI要約（`ai_summary.md`）**: 長大な完成品記事で必要な場合のみ任意設置（非正本・再生成可）。
- **ライセンス分離**:
  - プログラム・テンプレート（`src/`, `scripts/`, `.github/` 等）: **MIT License**（`LICENSE`）
  - 創作データ（`data/` 配下）: 初めから入っている見本はパブリックドメイン扱い。自分の企画のライセンスは自由に決められます（`LICENSE-CONTENT.md`）

---

## 自分の世界へ作り変える最短3ステップ

1. **`site.config.mjs` を編集**: サイト名・左上ロゴ・`labels.authorNamespace`・`pages`（一覧ページの有効／無効）・`profileMode`・`repositoryUrl`・（独自ドメイン時は `siteUrl` / `basePath`）・（本番公開時は `noindexTestMode: false`）を設定します。サイドバーを変えたい場合は `data/navigation.yaml` を置きます。
2. **`data/` を自分の世界へ差し替え**: `data/entities/`, `data/categories.md`, `data/stubs.yaml`, `data/authors.yaml`, `data/profiles/`, `data/interwiki.yaml` を入れ替えます。見本のページ（`data/entities/help_features/`）は、要らなければフォルダごと消します。書き方のページ（`data/entities/help_writing/`）は、自分の企画の決まりに書き換えて使えます。`data/navboxes.yaml` もサンプルです。`data/licenses.yaml` と `LICENSE-CONTENT.md` には、自分の企画のライセンスを書きます。決まるまでは未設定のままで使えます（全フィールド定義は [`guides/SCHEMA.md`](./guides/SCHEMA.md) を参照）。
3. **GitHub Pages を有効化**: リポジトリの **Settings → Pages → Build and deployment → Source** を **`GitHub Actions`** に切り替えると、`main` ブランチへの反映ごとに自動ビルド＆公開されます。

---

## フォルダ構成

| パス | 役割 | 誰が触るか |
| :--- | :--- | :--- |
| `site.config.mjs` | サイト名・ロゴ・URL上書き・表示設定・`pages`・`noindex` 等の共通設定 | 管理者（立ち上げ時） |
| `data/entities/<id>/` | 各エンティティ（`meta.yaml` ＋ 任意の `body.md` / `ai_summary.md`） | 編集者（`body.md` は人間正本） |
| `data/categories.md` | カテゴリツリー定義（1ファイル中央管理・複数親DAG対応） | 運営・編集者（＋各自のLLM） |
| `data/stubs.yaml` | 未作成の重要固有名詞台帳（赤リンク先：`/stubs/#<id>`） | 運営・編集者 |
| `data/media/`・`data/media.yaml` | 任意：サイト共有画像および画像クレジット台帳（記事固有画像は `data/entities/<id>/` に配置） | 編集者（任意） |
| `data/marks.yaml`・`data/page_marks.yaml` | 任意：記事タイトル横のページマーク（重要マーク台帳・普通マーク定義） | 管理者・審査者（任意） |
| `data/labels.yaml`・`data/messages.yaml` | 任意：ページ／節／文中ラベル定義および UI 文言・6段階トーン上書き | 管理者（任意） |
| `data/licenses.yaml` | 創作内容のライセンスを書く場所（名前と数は自由。ページごとに選べる） | 管理者 |
| `data/vocabularies.yaml`・`data/infobox.yaml` | 任意：固定語彙バリデーション・種別別 Infobox 項目定義 | 管理者（任意） |
| `data/navigation.yaml` | 任意：サイドバーの項目・グループ・外部リンクと、フッターの案内ページの定義（未配置時は標準フォールバック） | 管理者（任意） |
| `.github/CODEOWNERS.example` | 権限分離（編集者・審査者・管理者）用の GitHub CODEOWNERS ひな型 | 管理者（導入時） |
| `data/authors.yaml` | 人物ID・呼称の対照表（未登録クレジット文字列でもビルド可）。画像のフォルダ名から投稿者を決めるときにも使う | 運営・編集者（任意） |
| `data/profiles/<id>.md` | 自己紹介記事（配置した人のみ `/authors/<id>/` ページ生成） | 希望する参加者（任意） |
| `data/interwiki.yaml` | 他Wikiへのインターウィキ定義（`$1` / `oldid=$2` / `User:$1`） | 管理者・編集者 |
| `guides/` | 外部LLM・編集者向けの総合ガイド・変換規範・カスタマイズ逆引き（`CUSTOMIZE.md`）・設定カード・スキーマ早見表（`SCHEMA.md`）・キットを直すときの決まり（`DECISIONS.md`） | 参照用 |
| `scripts/` | DBコンパイラ（`compile-db.mjs`）・サニタイザ・URL解決・XML変換器（`import-mw-xml.mjs`） | 普段は触らない |
| `src/` | Astro ページおよび MediaWiki 風スタイルシート | 普段は触らない |
| `tests/` | Node.js 標準機能のみの軽量回帰テスト（`npm test`） | 開発・保守時 |

---

## ローカル動作確認（Node.js 22+・最新 22.x 推奨）

```bash
npm install
npm run dev
```

静的ビルド確認（`public/llms.txt`, `public/entities.json`, `public/api/wiki/*.json`, `public/bundles/*.md`, `public/category-report.md`, `public/robots.txt`, `dist/` を生成）：

```bash
npm run build
```

データの警告（未解決リンク・未定義脚注など）が1件でもあれば失敗させる検査：

```bash
npm run compile -- --strict
```

LLM / NotebookLM 向けバンドルのみ単独再生成：

```bash
npm run export:bundles
```

外部データ／設定を差し込んでビルド（環境変数上書き）：

```bash
WBK_DATA_DIR=/path/to/world/data WBK_SITE_CONFIG=/path/to/world/site.config.mjs npm run build
```

軽量回帰テスト実行（一時ディレクトリへ隔離コピーして検証するため `data/` は改変されません）：

```bash
npm test
```

※Windows PowerShell で実行ポリシーにより `npm` が弾かれる場合は `npm.cmd install` / `npm.cmd run build` / `npm.cmd test` を使用してください。

---

## MediaWiki XMLダンプからの初期取り込み（LLMを使わない機械的な1段階変換）

MediaWiki の `Special:Export` で取得した XML から、過去リビジョン差分本文を破棄しつつ、**最新本文＋固定版番号（`oldid`）・日時＋編集者ごとの編集回数集計＋CC帰属情報（`edit_history` 底の `kind: import` ＆引用時原文 `quoted_body`）**を `data/entities/` へ出力します。

エンティティ ID は既定で `<interwiki>_<page_id>`（安定した不変 ID）となり、任意の対応表（`--id-map`）でタイトルまたはページ ID から任意の英数字 ID へマッピングできます。

```bash
node scripts/import-mw-xml.mjs path/to/export.xml \
  --interwiki example_mw \
  --source-license "CC BY-SA 4.0" \
  --forked-by hogehoge \
  --id-map path/to/id-map.yaml
```

（インターウィキ未登録のWikiの場合は `--source-wiki "旧Wiki名" --base-url "https://example.org/wiki/"` を指定します。既存フォルダがある場合は安全のため中止し、`--force` 指定時のみ上書きします。）

取り込み後の Wikitext 整形や Infobox 分解は、[`guides/mediawiki_to_data.md`](./guides/mediawiki_to_data.md) と [`guides/SCHEMA.md`](./guides/SCHEMA.md) を手元のLLMへ渡して行ってください。
