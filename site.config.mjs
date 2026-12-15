/**
 * サイト共通のカスタマイズ設定（ここだけ書き換えればプロジェクト固有の顔にできます）
 */
export const siteConfig = {
  // 左上およびタイトルバーに表示される名称
  siteName: 'Worldbuilding Wiki Kit',
  siteSubtitle: '共同創作データベース＆Wiki（MVP）',

  // 左上のロゴ表示（SVG文字列や画像パスに差し替え可能）
  logoMark: 'W',
  logoAlt: 'Worldbuilding Wiki Kit Logo',

  // テスト公開中は true（noindex, nofollow を出力）。本番公開時に false へ変更
  noindexTestMode: true,

  // 公開サイトURLのフォールバック（GitHub Actions上では環境変数から自動算出されます）
  fallbackSiteOrigin: 'https://qhqhterra.github.io',

  // ライセンス表示
  contentLicenseName: 'CC BY-SA 4.0',
  contentLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',

  // リポジトリURL（サイドバーの「編集者・LLM向け案内」リンクに使用）
  repositoryUrl: 'https://github.com/qhqhTerra/worldbuilding-wiki-kit',
};
