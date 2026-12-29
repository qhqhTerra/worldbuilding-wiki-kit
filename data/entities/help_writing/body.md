---
body_kind: article
---
記事を書いて、このサイトに載せるまでの説明です。決まりは企画ごとに違うので、このページは自由に書き換えて使えます。

## 記事ができるしくみ

記事は、Markdownで書いたファイルです。決まった場所に置くと、サイトを作るときに、目次やリンクの付いたページになります。GitHubの `main` ブランチに入ったファイルは、自動でサイトに反映されます。

このサイトの画面の中には、編集する機能がありません。

## 入れる場所

1つの記事に、1つのフォルダを作ります。

```text
data/entities/alpha_harbor/
  meta.yaml    基本の情報（必ず置く）
  body.md      本文
  map.png      記事で使う画像
```

フォルダの名前は、`meta.yaml` の `id` と同じにします。英数字と `_` で書き、ページのURLになります。

`meta.yaml`：

```yaml
id: alpha_harbor
name: アルファ港
type: 都市
edit_history:
  - { date: "2026-12-29", editor: hogehoge, summary: "記事を作成" }
```

`body.md`：

```markdown
**アルファ港**は、[[アルファニア共和国]]の港町である。

## 歴史

ここに本文を書く。
```

## 本文の書き方

リンク、脚注、表、画像などの書き方と見え方は、[[ヘルプ:このキットでできること#記事に書けること|記事に書けること]]に並べてあります。`meta.yaml` に書ける項目の一覧は、[データの仕様](https://github.com/qhqhTerra/worldbuilding-wiki-kit/blob/main/guides/SCHEMA.md)にあります。

## Markdownではない原稿

このキットは、原稿の形式ごとの変換には対応していません。このキットの仕様をもとに、自分の使っているAIに整えてもらいます。

1. 原稿と一緒に、[データの仕様](https://github.com/qhqhTerra/worldbuilding-wiki-kit/blob/main/guides/SCHEMA.md)と[AI向けの決まり](https://github.com/qhqhTerra/worldbuilding-wiki-kit/blob/main/guides/CONTRIBUTING_FOR_LLM.md)をAIに渡す。
2. 仕様に合わせて `meta.yaml` と `body.md` を作るように頼む。原稿にないことは書き足さないように伝える。
3. できたものを原稿と見比べて、抜けや書き足しがないかを確かめる。
4. 「入れる場所」のとおりに、フォルダに入れる。

## 著作権などの案内ページ

各ページのいちばん下には、著作権などの案内ページへのリンクがあります。赤いものは、まだ書かれていないページです。記事と同じように書くと、普通のリンクに変わります。

```yaml
id: project_copyright
namespace: project
name: 著作権
```

`name` は、いちばん下に出ているリンクの文字と同じにします。どのページを並べるかは、`data/navigation.yaml` の `footer` で変えられます。

## この企画の決まり

※誰が書けるか、載せる前に誰が確かめるか、AIをどう使ってよいかなどを、ここに書きます。
