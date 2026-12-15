/**
 * サイト共通のカスタマイズ設定（ここだけ書き換えればプロジェクト固有の顔・運用方針にできます）
 */
export const siteConfig = {
  // 左上およびタイトルバーに表示される名称
  siteName: 'Worldbuilding Wiki Kit',
  siteSubtitle: '共同創作データベース＆Wiki（MVP）',

  // 左上のロゴ表示（文字やSVG等に差し替え可能）
  logoMark: 'W',
  logoAlt: 'Worldbuilding Wiki Kit Logo',

  // テスト公開中は true（noindex, nofollow を出力）。本番公開時に false へ変更
  noindexTestMode: true,

  // 公開サイトURLのフォールバック（GitHub Actions上では環境変数から自動算出されます）
  fallbackSiteOrigin: 'https://qhqhterra.github.io',

  // ライセンス表示
  contentLicenseName: 'CC BY-SA 4.0',
  contentLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',

  // リポジトリURL（サイドバー・GitHub変更履歴リンクに使用）
  repositoryUrl: 'https://github.com/qhqhTerra/worldbuilding-wiki-kit',

  // 名前空間の表示ラベル（URLパスは英数字固定のまま、画面上の呼称を一律変更可能）
  labels: {
    authorNamespace: '参加者',      // 例: '参加者' / '執筆者' / '利用者' / '創作者'
    categoryNamespace: 'カテゴリ',
    stubNamespace: '未作成語',
  },

  // 人物プロフィールページ（/authors/<id>/）の生成方針
  // - 'with_profile_only': data/profiles/<id>.md がある人、または public_profile: true の人だけ生成
  // - 'all': data/authors.yaml に載っている全員分のページを生成（自己紹介未提出者は空の自動集計ページ）
  profileMode: 'with_profile_only',

  // 創作者（参加者）向けの一次生ログ・ロスレスMarkdown照合案内（不要なら空文字 ''）
  rawLogGuideText:
    '一次発言の原文確認（Discord参加者向け）：日付・発言者IDを手がかりに、Discord内検索またはサーバー内共有アーカイブのロスレスMarkdownを参照してください。',
  // 任意：Discord案内チャンネルや共有アーカイブへのURLを置きたい場合のみ設定（既定 null）
  rawLogGuideUrl: null,
};
