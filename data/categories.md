---
role: category_taxonomy
canonical: true
managed_format: indented_markdown_list
note: "記事（エンティティ）とカテゴリ（分類の器）を分離して管理する中央ツリー定義。ここを書き換えるだけで各記事本文に触らず階層を組み替えられます。"
---

# Category Tree

<!--
書式ルール（1行1カテゴリ、2スペースインデントで親子表現）:
- カテゴリ表示名 [id: category_id]
- カテゴリ表示名 [id: category_id, main: representative_entity_id]
- @existing_category_id   （複数親DAG: 既に定義したカテゴリを別の親にもぶら下げる参照）
-->

- 世界（総合） [id: world_root]
  - 北部大陸 [id: northern_continent]
    - ヴァレリア [id: cat_valeria, main: valeria]
      - ヴァレリアの歴史 [id: cat_valeria_history, main: valeria_history]
    - 黒瀬 [id: cat_kurose, main: kurose]
  - テーマ別分類 [id: topics]
    - 国家・政体 [id: countries]
    - 歴史・年表 [id: histories]
      - @cat_valeria_history
