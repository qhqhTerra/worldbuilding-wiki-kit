---
role: transition_proposal_and_handoff
target_project: soboro-world-database
target_kit: worldbuilding-wiki-kit
audience: [next_implementation_agent, project_maintainers]
created: "2026-12-16"
status: proposal
---

# 素幌世界データベース（β版）→「真・データベース（Ver1.0）」転換 ＆ `worldbuilding-wiki-kit` 引き継ぎ提案書

## 1. 本書の目的と役割分担

本書は、Googleドライブ正本 `G:\マイドライブ\素幌世界データベース` 内の現行β版データベース（`01_設定データベース_β版/` および `90_典拠・アーカイブ/`）を、継続更新可能な **「真・データベース（Ver1.0 → 1.1…）」** へ転換し、汎用静的Wiki＆DB基盤 `worldbuilding-wiki-kit`（https://github.com/qhqhTerra/worldbuilding-wiki-kit ）へ載せやすくするための設計提案・引き継ぎ書です。

- **本セッションで完了した範囲**:
  - 汎用基盤 `worldbuilding-wiki-kit` の構築・公開（GitHub Pages 稼働確認済み）
  - `SOBORO_01_南北アヤリナ州_基本要約.md` の `[G1] フィロコン諸邦州連邦共和国` 1件を使った実物投入検証（https://qhqhterra.github.io/worldbuilding-wiki-kit/wiki/filokon/ ）
  - 上記実測から判明した受け入れ体制の改修（脚注・`[要検討]`・旧設定/未確定節の自動リンク除外・Discord典拠表記・人物4層分離・インターウィキ・編集履歴底のCC引用原文・GitHub履歴リンク）
- **次担当（別セッション／運営・編集者）の担当範囲**:
  - 素幌世界側の公開可否の最終確認（曖昧なメタ資料・対照表の取捨選択）
  - 素幌世界用リポジトリ（例：`qhqhTerra/soboro-world` 等）での `worldbuilding-wiki-kit` 展開と、`SOBORO_01〜04a`・`E01〜E15`・`S01〜S05` 等の実データ転換

---

## 2. 設計の上位原則（引き継ぎ時に崩さないこと）

1. **受け入れ体制（キット側）と変換ルール（運用側）を混ぜない**
   - `worldbuilding-wiki-kit` のコード側は「薄く・決定論的・LLM API非内蔵・Node.js一本化・MediaWiki基本ビジュアル」を維持する。
   - LLMはすぐモデルチェンジするため、システム内に変換用LLM呼び出しを埋め込まない。必要なのは「受け入れ先の明確なデータ仕様」と、各自の最新LLMやその時点の薄い変換スクリプトへ渡す変換ルールである。
2. **「完成品Wiki記事」を最優先の顔とし、DB層と明確に分ける**
   - 公開側（表）の優先序列：
     1. **完成品Wiki記事（`body_kind: article`）**: 没案・アイディア・変遷過程をすべて弾き、人間が百科事典として執筆した正本。トップ・DB探索・`llms.txt` で最優先表示する。
     2. **真・データベース層（`body_kind: factsheet` または `meta.yaml` のみ）**: 一次ログから蒸留された整理シートや未記事化レコード。参加者がWiki記事を書く際の一次整理素材として公開・探索可能にする。
     3. **非正本（旧設定・未確定メモ・任意のAI要約）**: 自動リンク対象から除外し、正史と誤認されない表示にする。
3. **公開境界はシンプルな二層＋最終確認ゲート**
   - **裏（内部・Discord参加者権限の範囲）**: 完全な生データ（生JSON、ロスレスMarkdown 335本、運営・モデレーション記録）。
   - **表（外部公開リポジトリ／GitHub Pages）**: 要約・整理済みデータ一式。ただし `SOBORO_90` / `93a〜93d` / `98b` のような境界資料を載せるかどうかは、実装時に人間が最終確認して決める（非公開と判断したものは公開リポジトリに置かない）。
   - 創作者（Discord参加者）向けの生ログ・ロスレスMarkdown照合案内は、`site.config.mjs` の `rawLogGuideText` / `rawLogGuideUrl` でサイト全体に1箇所で設定する。

---

## 3. 「真・データベース（Ver1.0）」のファイル分割と階層設計

`SOBORO_96` で「後回しにしたもの：真データベースのファイルの分け方」とされていた課題に対する推奨回答です。

### 3.1 物理構造（更新性・次世代保守性のためフラット1段に固定）

地域別巨大ファイル（50〜260KB）は蒸留には適していたが、Ver1.1以降の継続更新・共同編集・個別Wiki化には不向きです。一方、`世界/地域/国/時代` のような深い物理フォルダや種別フォルダ分割は、改名・解体・複数地域跨ぎのたびに引っ越しが発生します。

したがって、**物理配置は `data/entities/<id>/` のフラット1段**に固定します。

```text
data/
├── categories.md             # 閲覧用の論理階層ツリー（1ファイル中央管理）
├── authors.yaml              # 人物対照表（ID・表示名・呼称）※公開範囲は人間確認
├── profiles/                 # Wiki上の自己紹介記事（本人が投稿した人だけ配置）
│   └── <id>.md
├── interwiki.yaml            # 関連Wikiプレフィックス定義（$1 / oldid=$2 / User:$1）
├── stubs.yaml                # 未作成の重要固有名詞台帳（赤リンク → /stubs/#<id>）
└── entities/
    └── <entity_id>/          # 国家(G/一般)・歴史的大国(E)・シナリオ(S)・宗教・地域すべて同列
        ├── meta.yaml         # 構造化メタ・番号・稼働状態・旧称・編集履歴・典拠範囲
        └── body.md           # （任意）factsheet または article。未記事化なら省略可
```

- **ファイル数を増やさない方針**: `facts.md` を別ファイルにせず、`body.md` のフロントマター `body_kind: factsheet | article` で区別します。
  - ※ただし運用判断の分岐点として、「人間が `article`（完成品Wiki記事）を書いた後に、元の箇条書きファクトシートを記事へ吸収してよいか（Git履歴と凍結β版アーカイブ `94_旧版スナップショット` に残れば十分か）」を確認してください。記事化後も別タブで箇条書きシートを常時並置したい要件が出た場合のみ、将来 `facts.md` 併設を検討します。
- **スカスカな休止国・解体枠の扱い**: 物理フォルダの例外ルールを作らず同じ `data/entities/<id>/meta.yaml` に置き、見せ方の優先順位は `activity_status`（現役 / 低活動 / 休止 / 解体 / NPC / 不採用）と `canon_level` で `/db/` のフィルタ・初期ソート側で制御します。

### 3.2 論理階層（見せるための切り口：3段階以内の3ビュー並立）

物理構造と切り離し、`data/categories.md`（1ファイル・複数親DAG `@cat_id` 対応）と `meta.yaml` の属性から、以下の3本の入口を並立させます。

1. **空間・政体ビュー（3段階）**: `世界` → `地域（5州：南北アヤリナ / タナサフサ / リゲニア / オーイッヒ / カジヤ・新南洋）` → `国家・勢力`
   - ※4段階目（`国家 → 通史 / 王統表 / 都市 / 制度`）は全国家に掘らず、資料が厚い国（例：イェスペア・神聖ヘルデスタ帝国）だけ `categories.md` に足す。
2. **時間・出来事ビュー（3段階）**: `世界` → `時代区分（古代 / 中世 / 大航海・近世 / 近代・WW1 / 現代）` → `歴史シナリオ・大戦（S01〜S05 等）`
3. **テーマ・概念ビュー（2〜3段階）**: `分野（宗教 / 言語 / 軍事・安保 / 経済・資源）` → `個別概念（リーフェス教・エルシェム教・MADDELS 等）`

### 3.3 NotebookLM 運用との両立（自動バンドル出力案）

素幌世界では Googleドライブ＋NotebookLM の用途別3セット運用が定着しています。エンティティを120〜150フォルダへ細分化すると、そのままでは NotebookLM のソース上限や投入手間と衝突します。

- **推奨解**: 正本は `data/entities/<id>/` のエンティティ単位で保守し、ビルド時（または別スクリプト `scripts/export-bundles.mjs`）に **地域別・種別ごとの連結Markdown（旧 `SOBORO_01〜04a` 相当の数本）を自動生成して出力**します。これにより Googleドライブ／NotebookLM／GitHub Pages の二重保守を防ぎます。

---

## 4. 素幌世界β版 → 真・データベース 具体マッピング表

フィロコン（`G1`）の試験投入で得た実測知見を踏まえた、β版各要素の受け入れマッピングです。

| 素幌世界β版の要素 | 真・データベース（`worldbuilding-wiki-kit`）での格納先・扱い |
| :--- | :--- |
| **`SOBORO_01〜04a` の各国セクション（6段構造）** | 1国＝1フォルダ `data/entities/<id>/` へ切り出す。**DB整理シート（`body_kind: factsheet`）段階では本文を極力「そのまま」無改変で `body.md` へ配置**し、勝手なリード文言い換えや不要な `ai_summary.md` 生成を行わない。見出しだけ `## 1.`〜`## 6.` へ揃えて自動目次化する。 |
| **4. 旧設定 ／ 5. 未確定の提案・検討中メモ** | 本文にそのまま残してよい。コンパイラが「旧設定 / 撤回 / 未確定 / 検討中 / アイディア / 没案」を含む見出し配下を自動的に自動リンク・逆リンクから除外する。 |
| **他典拠（`S03` や `F00` 等）からの重複言及** | DB整理シート段階では重複を無理に統合せず、典拠ごとの見出し（例：`## 典拠：SOBORO_S03（第一次世界大戦）より言及`）で並べてよい。重複の削ぎ落としと文章統一は、人間が `article`（完成品Wiki記事）を執筆する段階で行う。 |
| **脚注出典（`[^7]: \`26/05/08 qhqh123\``）** | 原文のまま `body.md` に残す。コンパイラが MediaWiki 風の `出典・脚注` 節へ自動変換する。 |
| **Discord典拠の範囲表記** | 単一チャンネル断定は創作雑談・会議フォーラム由来の発言を誤帰属させるため、`meta.yaml` の `provenance.source_platform` と `provenance.source_scope`（例：`主に #G1-フィロコン、および創作雑談・会議フォーラム等の関連チャンネル`）を使う。主チャンネルURLが分かる場合は `source_channel_url`（任意）へ入れる。 |
| **インライン `` `[要検討: ...]` `` / `` `[未判定]` ``** | 原文のまま残す。コンパイラがバッククォートごと上付き `[要検討]` タグ（ホバーで詳細表示）へ自動変換する。 |
| **国家番号・稼働状態・担当者（`SOBORO_90`）** | `meta.yaml` の `code`（`G1`, `E01`, `117` 等）、`activity_status`（現役 / 低活動 / 休止 / 不在 / 解体 / NPC）、`primary_author` / `contributors` へ格納。 |
| **`SOBORO_98`（用語統一・改名対照表）** | 現行名・作中別名は `aliases`（自動リンク可）。**旧称・誤記・名称抹消語は `deprecated_aliases`** へ入れる（`/db/` の検索逆引きにはヒットするが、正史本文への自動リンク・逆流は禁止される）。 |
| **`SOBORO_98b`（人物呼称・正規ID対照表）** | 公開可否を人間が確認した範囲で `data/authors.yaml`（`id`, `display_name`, `former_names`, `match_names`）へ格納。個別ページ `/authors/<id>/` の生成有無は `site.config.mjs` の `profileMode`（`with_profile_only` / `all`）と `data/profiles/<id>.md` の配置で運用側が選択する。 |
| **`92_未判定アイデア・詳細別冊（02b〜04b）`** | 公開する場合、各国の `body.md` 末尾に `## 増補別冊（未判定アイディア・構想メモ）` 節としてそのまま置くか、`meta.yaml` の `ideas` 折りたたみ枠へ格納する（いずれも自動リンク除外）。 |
| **`02_個別公式ドキュメント`（王統表・通史等）** | 推敲済みの作中正史ドキュメントは、真DB上で最初から完成品Wiki記事（`body_kind: article`）または親記事配下の子記事（`parent_id` 指定）として取り込む候補。メタ文書・仮メモは除外する。 |
| **11項目YAMLフロントマター（`SOBORO_96` §3）** | 由来 `doc_id` と `upstream_origin` を `meta.yaml` の `provenance.derived_from` / `upstream_origin` へ引き継ぐ。 |

### 実物変換リファレンス
本リポジトリ内に `SOBORO_01` の `G1 フィロコン` を無改変・正規配置した基準サンプルを同梱しています：
- `data/entities/filokon/meta.yaml`
- `data/entities/filokon/body.md`

---

## 5. 編集履歴と他Wikiからの CC BY-SA 引用ルート

1. **通常の細かい編集差分**: GitHub のコミット履歴へ委譲（各記事最下部に `commits/main/data/entities/<id>/body.md` への自動リンクを配置済み）。静的サイト側で全バージョンHTMLは生成しない。
2. **クレジット用の簡易履歴ログ**: `meta.yaml` の `edit_history` に、新規作成・大幅加筆・代理反映などクレジットを残すべき編集だけを数行ログ（`date`, `editor`, `summary`）として残す。
3. **他Wikiからの CC BY-SA 引用（例外処理）**:
   - `scripts/import-mw-xml.mjs`（XML取り込み）または手動引用のいずれでも、`edit_history` の底に `kind: import` エントリを1件置き、以下を保存する：
     - `interwiki` + `source_title`（または `source_url`）、`source_revision_id`（`oldid`）、`source_revision_timestamp`、`source_license`、`license`、`original_contributors`（名前＋編集回数）、**`quoted_body`（引用時点の無改変Wikitext原文）**
   - 変換手順・ロスレス検算ルールは `guides/mediawiki_to_data.md` を参照。引用時原文は `quoted_body` に残り、以後の差分は GitHub が記録するため、未整形の初期Markdownを別履歴として残す必要はない。
   - `entities.json`（全件一覧JSON）からは `quoted_body` を自動除外し、ページ単体JSON（`/api/wiki/<id>.json`）とHTML履歴折りたたみにのみ保持して軽量性を保つ。

---

## 6. 次担当セッションでの推奨移行ステップ

### Step 0：公開前チェックゲート（人間による最終確認）
- [ ] `SOBORO_90` / `91b` / `93a〜93d` / `97d` / `98b` のうち、公開リポジトリへ含める範囲・除外する範囲を人間が確定する。
- [ ] `site.config.mjs` の設定値を素幌世界向けに決める（`siteName`, `logoMark`, `labels.authorNamespace`, `profileMode`, `rawLogGuideText`, `rawLogGuideUrl`, `noindexTestMode`）。
- [ ] 運用方針の確認：完成品Wiki記事（`article`）を執筆したあと、元のファクトシートは記事へ統合（Git履歴・凍結β版へ退避）してよいかを確認する。

### Step 1：共通マスタの初期構築
- [ ] `data/categories.md` に素幌世界の3段階ツリー（5州・現代大国G・歴史的大国E・時代区分・宗教/言語テーマ）を定義する。
- [ ] `data/authors.yaml` へ公開確認済みの人物対照表を配置し、自己紹介を提出した参加者のみ `data/profiles/<id>.md` を置く。
- [ ] `data/interwiki.yaml` に必要な関連Wikiプレフィックスを追加する（Seesaa Wiki 等 EUC-JP サイトは生URL指定で扱う）。

### Step 2：パイロット切り出し（`SOBORO_01` 南北アヤリナ 10カ国）
- [ ] 最小地域の `SOBORO_01` を対象に、薄い分割スクリプト（または LLM＋本提案書）で10カ国分の `meta.yaml` ＋ 無改変 `body.md`（`body_kind: factsheet`）を生成する。
- [ ] `npm run build` で警告・リンク衝突・脚注変換・`[要検討]` 変換・旧設定/未確定節のリンク除外を検証し、GitHub Pages 上で実表示を確認する。

### Step 3：全地域・歴史的大国・シナリオへの展開
- [ ] `SOBORO_02a`（タナサフサ）、`03a`（リゲニア）、`04a`（オーイッヒ・カジヤ・新南洋）を地域単位で順次展開。
- [ ] `E01〜E15`（歴史的大国）と `SOBORO_S01〜S05`（歴史シナリオ）を `type: historical_power` / `type: scenario` として投入。
- [ ] `SOBORO_98` の旧称・禁止語を各エンティティの `deprecated_aliases` へ反映。
- [ ] 既存の `SOBORO_00〜04a`（β版）は `SOBORO_96` の規定どおり `94_旧版スナップショット/2026-12_beta/` へ凍結退避する。

---

## 7. 規模拡大後（100件超）に検討すべきキット側の任意拡張

現時点の `worldbuilding-wiki-kit` は最小構成として完成していますが、素幌世界の全エンティティ（120〜150件以上）を投入した段階で、必要に応じ以下を検討してください（現段階での先行作り込みは不要）。

1. **NotebookLM用バンドル自動生成（`scripts/export-bundles.mjs`）**: `data/entities/*` を `region` / `type` 単位で再連結し、NotebookLM投入用の数本のMarkdownを自動出力する薄いスクリプト。
2. **`[要検討]` 一覧ページ（`/open-issues/`）**: コンパイラがすでに各記事から抽出している `review_items` を1ページへ一覧集計し、運営・参加者が未決論点だけを横断確認できるようにするビュー。
3. **大規模件数時の `llms.txt` 分割・`/db/` フィルタ強化**: エンティティが数百件を超えた場合、`llms.txt` には完成品Wiki記事とカテゴリ目次を優先掲載し、全件DBは `entities.json` へ誘導する調整、および `/db/` への `activity_status`（現役のみ表示）フィルタ追加。
