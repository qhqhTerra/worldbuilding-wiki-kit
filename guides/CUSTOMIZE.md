---
role: customization_lookup_guide
audience: [human_editors, site_admins, external_llms]
---

# 見た目・文言・ラベルのカスタマイズ逆引き表（CUSTOMIZE）

画面の「ここを変えたい」から、対応する **HTML 識別子（`data-slot`）**・**編集するファイル**・**キー名** を一目で引くためのガイドです。

> **基本方針**: `src/` や `scripts/` を直接書き換えず、設定ファイルと `data/` 配下の YAML だけで自分の世界観・語彙に合わせて調整できます。

---

## 1. 画面パーツ別・逆引き一覧

| 画面の場所 | `data-slot` | 編集するファイル | キー名・設定方法 |
| :--- | :--- | :--- | :--- |
| 左上のサイト名・サブタイトル・ロゴ画像 | `site-brand` | `site.config.mjs` | `siteName`, `siteSubtitle`, `logo`（`image`, `alt`, `text`） |
| 左サイドバーの項目・グループ・外部リンク | `sidebar-nav` | `data/navigation.yaml`（任意） | `sidebar[].title`, `sidebar[].items[]`（`label`, `path` / `url`） |
| 上部タブ（「記事」「編集履歴（GitHub）」） | `topbar-tabs` | `site.config.mjs` | `repositoryUrl`, `repositoryBranch` |
| 上部右端の運用モード表示（テスト公開／公開モード） | `header-notice` | `data/messages.yaml` | `header.notice.test`（`noindexTestMode: true` 時）, `header.notice.public`（`false` 時）。非表示にする場合は `tone: hidden` |
| 記事タイトル横のアイコン群（重要マーク・普通マーク） | `article-indicators` | `data/marks.yaml` ＋ `data/page_marks.yaml` | `marks.<id>`（`label`, `icon`, `link`, `allow_in_meta`）と `assignments[]` |
| 記事タイトル直下のページラベル（例：正史・検討中・独自区分） | `article-page-labels` | `data/labels.yaml` ＋ 各 `meta.yaml` | `page.values.<id>`（`text`, `tone`, `autolink`, `export`, `link`）を定義し、`meta.yaml` の `labels: [...]` に指定 |
| 記事右側の Infobox（表示項目・単位・種別別構成） | `article-infobox` | `data/infobox.yaml`（任意）＋ 各 `meta.yaml` | `default[]` / `types.<type>[]`（`key`, `label`, `format`, `unit`, `hide_when_empty`）。個別項目は `extra_infobox` |
| Infobox 内の確認メモ欄の見出し文言 | `article-infobox-reviewed` | `data/messages.yaml` | `article.infobox.reviewed_label`（既定：`確認メモ（自己申告）`） |
| DB整理シート（`body_kind: factsheet`）上部の案内バナー | `article-banner-factsheet` | `data/messages.yaml` | `article.banner.factsheet` |
| 未記事化レコード（本文なし）上部の案内バナー | `article-banner-none` | `data/messages.yaml` | `article.banner.none` |
| 本文見出し横の節ラベル（自動リンク除外・LLM書き出し分離等） | （見出し内 `.mw-section-label`） | `data/labels.yaml` | `section.<id>`（`match`, `text`, `tone`, `autolink`, `export`, `link`） |
| 本文中の文中ラベル（`[要検討: ...]` 等） | （本文内 `.mw-inline-label`） | `data/labels.yaml` | `inline.<キーワード>`（`text`, `tone`, `list`, `link`） |
| 記事下部の保管メモ枠（`ideas` / `deprecated_notes`）の見出し | `article-non-canon-notes` | `data/messages.yaml` | `article.non_canon_notes.heading`, `ideas_summary`, `deprecated_summary` |
| 要検討事項一覧（`/open-issues/`）の見出し・注記・サイドバー名 | `open-issues-header`, `open-issues-notice` | `data/messages.yaml` ＋ `site.config.mjs` | `open_issues.title`, `subtitle`, `notice`, `nav_label`（公開切替は `site.config.mjs` の `pages.openIssues`） |
| ラベル定義・トーン見本一覧（`/labels/`） | — | `site.config.mjs` ＋ `data/labels.yaml` | 公開切替は `site.config.mjs` の `pages.labels`（既定 `true`） |
| `/db/` のフィルタ・ソート構成 | — | `site.config.mjs` | `database.defaultSort`, `database.filters`（`type`, `region`, `era`, `activity_status`, `page_label`） |
| `/llms.txt` の優先参照順位・用語注記 | — | `data/messages.yaml` | `llms.priority_note`, `llms.canonical_note` |
| フッターの著作権・ライセンス表記 | `footer` | `site.config.mjs` | `licenseName`, `licenseUrl`, `repositoryUrl` |

---

## 2. 6段階トーン（`tone`）と見た目

`data/messages.yaml` と `data/labels.yaml` では、個別に色コード（`#...`）を指定する代わりに、意味ベースの **6段階トーン** を指定します。配色は [`src/styles/mediawiki.css`](../src/styles/mediawiki.css) の CSS 変数に集約されています。

| `tone` 値 | 用途の目安 | 見た目（既定テーマ） |
| :--- | :--- | :--- |
| `hidden` | 画面に出したくない通知・内部用ラベル | 非表示（HTML に出力しない） |
| `muted` | 控えめな補足・旧設定・アーカイブ扱い | 薄い灰地・控えめ文字 |
| `default` | 通常のラベル・標準的な案内（省略時の既定） | 白〜淡灰地・標準枠 |
| `notice` | 告知・正史確定・注目してほしい状態 | 淡青地・青枠 |
| `warning` | 未確定・検討中・未記事化などの注意喚起 | 淡黄地・黄土枠 |
| `strong` | 強い警告・廃止・要対応の強調 | 淡赤地・赤枠 |

---

## 3. 環境変数によるデータ／設定ディレクトリの上書き

キット本体（`src/`, `scripts/`）を一切書き換えずに、別の世界データやサイト設定を差し込んでビルド・テストできます。

| 環境変数 | 役割 | 未指定時の既定値 |
| :--- | :--- | :--- |
| `WBK_DATA_DIR` | `data/` ディレクトリの代替パス（相対パスまたは絶対パス） | `<リポジトリルート>/data` |
| `WBK_SITE_CONFIG` | `site.config.mjs` の代替ファイルパス（相対パスまたは絶対パス） | `<リポジトリルート>/site.config.mjs` |

### 実行例（PowerShell / Bash）

```powershell
# PowerShell の例
$env:WBK_DATA_DIR = "C:\path\to\my-world\data"
$env:WBK_SITE_CONFIG = "C:\path\to\my-world\site.config.mjs"
npm.cmd run build
```

```bash
# Bash の例
WBK_DATA_DIR=/path/to/my-world/data WBK_SITE_CONFIG=/path/to/my-world/site.config.mjs npm run build
```

---

## 関連ドキュメント

- 記述ルールとコピペ用ひな型：[`guides/LABELS_AND_MESSAGES_CARD.md`](./LABELS_AND_MESSAGES_CARD.md)
- 全データスキーマ仕様：[`guides/SCHEMA.md`](./SCHEMA.md)
