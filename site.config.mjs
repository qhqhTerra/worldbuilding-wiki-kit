/**
 * サイト共通のカスタマイズ設定（ここだけ書き換えればプロジェクト固有の顔・運用方針にできます）
 * ※ すべての新規項目には既定値があるため、変更したい項目だけ記述しても動作します。
 */
export const siteConfig = {
  // 左上およびタイトルバーに表示される名称
  siteName: 'Worldbuilding Wiki Kit',
  siteSubtitle: '共同創作データベース＆Wiki テンプレート',

  // 左上のロゴ表示（文字やSVG等に差し替え可能）
  logoMark: 'W',
  logoAlt: 'Worldbuilding Wiki Kit Logo',

  // テスト公開中は true（<meta name="robots" content="noindex, nofollow"> を出力し、サイトマップは生成しません）。
  // ※ robots.txt はクローラーに noindex を読ませるため Allow: / のままにします。
  // 本番公開時に false へ変更してください。
  noindexTestMode: true,

  // 独自ドメインや公開ベースパスを明示上書きしたい場合に指定します。
  // 未指定（siteUrl: '', basePath: null）の場合は GitHub Actions 環境変数または fallbackSiteOrigin から自動算出されます。
  siteUrl: '',     // 例: 'https://wiki.example.org'
  basePath: null,  // 例: ''（ルート公開）または '/my-wiki'。null の場合は自動算出
  fallbackSiteOrigin: 'https://qhqhterra.github.io',

  // ※ 創作内容のライセンスは、ここではなく data/licenses.yaml に書きます。

  // リポジトリURLおよび既定ブランチ（サイドバー・GitHub変更履歴リンクに使用）
  repositoryUrl: 'https://github.com/qhqhTerra/worldbuilding-wiki-kit',
  repositoryBranch: 'main',

  // 名前空間の表示ラベル（URLパスは英数字固定のまま、画面上の呼称を一律変更可能）
  labels: {
    authorNamespace: '執筆者',      // 例: '執筆者' / '参加者' / '利用者' / '創作者'
    categoryNamespace: 'カテゴリ',
    stubNamespace: '未作成語',
  },

  // ページ名の並べ順に使う言語（'ja', 'en', 'de', 'zh' など）。数字・英字・かな等が混ざっていても並べられます。
  // 漢字は読みが分からないため、かなの後に並びます。読みの位置に並べるには、各 meta.yaml に sort_key を書きます。
  sortLocale: 'ja',

  // 人物プロフィールページ（/authors/<id>/）の生成方針
  // - 'with_profile_only': data/profiles/<id>.md がある人、または public_profile: true の人だけ生成
  // - 'all': data/authors.yaml に載っている全員分のページを生成
  profileMode: 'with_profile_only',

  // 各種一覧ページの生成・有効化方針（false にすると HTML 生成自体を停止し、関連リンクも自動調整します）
  // ※ 公開リポジトリ上ではソース自体は閲覧できるため、非公開・アクセス制限の代わりにはなりません。
  pages: {
    database: true,
    categories: true,
    stubs: true,
    media: true,       // 画像・メディア一覧（/media/）
    images: false,     // 画像ごとのページ（/image/...）。true にすると、記事の画像をクリックして開けます
    labels: true,      // ラベル見本ページ（/labels/）
    openIssues: false, // 一覧対象の文中ラベル集計ページ（既定オフ。ビルドログ・Actions Step Summary には常時出力）
    recent: true,      // 最近の更新（/recent/）
    rss: true,         // 更新フィード（/rss.xml）
  },

  // トップページの統計表示設定
  homepage: {
    showStatistics: true,
    // 使用可能: 'entities' | 'articles' | 'factsheets' | 'db_only' | 'categories' | 'stubs' | 'authors' | 'open_issues'
    statistics: ['articles', 'factsheets', 'entities', 'categories', 'stubs', 'authors'],
    // 検索欄を表示するか（結果は /db/ に表示。pages.database: true のときだけ有効）
    showSearch: false,
    // ページの一覧を分ける項目: 'region' | 'type' | 'era'。'' なら分けずに並べます。
    // 項目の順番は data/vocabularies.yaml に書いた順（なければ sortLocale の順）になります。
    groupBy: '',
  },

  // DB探索ビュー（/db/）の初期表示設定
  database: {
    // 'article_priority'（完成品Wiki記事優先） | 'name'（名称順） | 'type'（種別順）
    defaultSort: 'article_priority',
    // 表示するフィルタの種類と順番
    // 使用可能: 'body_kind' | 'type' | 'region' | 'era' | 'activity_status' | 'canon_level'
    filters: ['body_kind', 'type', 'region', 'era', 'activity_status', 'canon_level'],
    // 本文も探せるようにするか（名前などの一覧と切り替えて使います）。索引はサイトを作るたびに自動で作られます（Pagefind）
    fullTextSearch: true,
  },

  // 記事ページの表示設定
  article: {
    // 逆リンクの表示方式: 'body'（本文由来のみ） | 'separate'（本文と追記を分離表示） | 'combined'（統合表示）
    backlinkMode: 'separate',
    // Infobox の未入力項目を「未設定」として表示するか（false の場合は空欄行を非表示）
    showEmptyFields: false,
    // 中身のない「追加情報・設定履歴」「この項目に言及しているページ」の節を表示するか
    showEmptySections: true,
    // ページ下部に、構造化JSONと llms.txt へのリンクを表示するか（ファイル自体は常に生成されます）
    showDataLinks: true,
  },

  // 「最近の更新」（/recent/）の表示・収録件数設定
  // 注意: maxItems に仕様上の上限は設けていませんが、10000 のような極端に大きな値を指定すると
  // /recent/ の静的 HTML が肥大化します。それ以前の変更履歴はページ冒頭の GitHub 履歴リンクを参照してください。
  recentChanges: {
    defaultLimit: 20,
    maxItems: 500,
  },

  // 画像・外部メディア設定
  media: {
    // Wikimedia Commons 簡易記法（![alt](commons:Example.jpg "キャプション")）による直リンク表示を許可するか。
    // 既定は false（安全側：無効時は Commons のファイル説明ページへの通常テキストリンクを表示します）。
    allowWikimediaCommons: false,
  },

  // 参加者向けの一次生ログ照合案内（不要なら空文字 ''）
  rawLogGuideText: '',
  rawLogGuideUrl: null,
};
