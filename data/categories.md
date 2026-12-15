---
role: category_taxonomy
canonical: true
managed_format: indented_markdown_list
note: "記事（エンティティ）とカテゴリ（分類の器）を分離して管理する中央ツリー定義。"
---

# Category Tree

- 世界（総合） [id: world_root]
  - 地理 [id: geography]
    - 大陸と地形 [id: continents_and_landforms]
      - アルファ大陸 [id: cat_alpha_continent, main: alpha_continent]
      - ベータ大陸 [id: cat_beta_continent, main: beta_continent]
    - 海洋 [id: seas]
  - 国家 [id: nations]
    - アルファ大陸の国家 [id: alpha_nations]
    - ベータ大陸の国家 [id: beta_nations]
  - 人物 [id: people]
    - アルファニアの人物 [id: alpha_people]
    - ベータランドの人物 [id: beta_people]
    - ガンマ自由市の人物 [id: gamma_people]
  <!-- 以下は複数親（DAG参照 @cat_id）の動作サンプル：地域別に既存カテゴリを束ねる -->
  - 地域別まとめ [id: cross_links]
    - アルファ大陸関連 [id: cat_alpha_all]
      - @cat_alpha_continent
      - @alpha_nations
      - @alpha_people
    - ベータ大陸関連 [id: cat_beta_all]
      - @cat_beta_continent
      - @beta_nations
      - @beta_people
