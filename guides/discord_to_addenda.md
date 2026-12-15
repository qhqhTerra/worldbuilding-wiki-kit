---
role: llm_task_guide
task: extract_discord_log_to_addenda
input: discord_messages_and_authors_yaml
output: yaml_addenda_entries
---

# Discord発言ログ → `addenda`（誰の何日の追記）整理規範

Discord上の設定決定や補足発言を、既存 `body.md` を汚さずに `meta.yaml` の `addenda` へ安全に記録するための規範です。

## LLMへの指示（そのまま貼って使えます）

与えられた Discord の発言ログと `data/authors.yaml` をもとに、対象エンティティの `meta.yaml` に追記する `addenda` エントリ（YAML配列要素）を作成してください。

### ルール
1. **誰の・何日の・どこの発言か**を必ず残す：
   - `id`: `add_YYYYMMDD_NN`（例：`add_20261215_01`）
   - `date`: 発言日（`"YYYY-MM-DD"`）
   - `author`: `data/authors.yaml` に存在する `id`、または未登録の場合は発言者の表示名・IDをそのまま文字列で記載（事前登録は必須ではない）
   - `kind`: `設定追加` / `設定修正` / `初期メモ` / `名称変更` / `議論保留` のいずれか
   - `source`: チャンネル名やメッセージリンク（例：`"Discord #歴史会議"`）
   - `text`: 決定・提案内容の簡潔かつ忠実な要約（発言にない解釈を足さない）
   - `recorded_by`: 転記を担当した主体（例：`external_llm` または `ai_bot_scribe`）
   - `verified_by`: 人間確認前なので必ず `null` にする
2. 雑談・冗談・確定していない仮案が混ざっている場合は、確定事項と分けて「保留・要確認」として編集者へ報告する。
3. **`body.md` 自体は書き換えない。** 本文への統合は人間の編集判断に委ねる。
