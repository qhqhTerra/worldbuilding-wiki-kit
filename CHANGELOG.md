# Changelog

All notable changes to **Worldbuilding Wiki Kit** are documented in this file.

## [v0.2.0] - 2026-12-17

### Added
- **Customizable UI messages (`data/messages.yaml`)**: Externalized Stage 1 UI strings (`header.notice.*`, `article.banner.*`, `article.infobox.reviewed_label`, `article.non_canon_notes.*`, `open_issues.*`, `llms.*`) with built-in Japanese defaults and `data-slot` attributes on HTML elements.
- **Customizable editor labels (`data/labels.yaml`)**: Externalized page labels (`labels: [...]` on `meta.yaml`, with `canon_level` kept as a backward-compatible alias), section labels (heading keyword matching), and inline labels (`[キーワード: 補足]`) with a 6-level semantic tone scale (`hidden`, `muted`, `default`, `notice`, `warning`, `strong`) and `autolink` / `export` / `list` switches. Kit code has zero hardcoded domain words.
- **Labels specimen page (`/labels/`)**: Auto-generated page displaying active label definitions, switch settings, and the 6-level tone palette (toggled via `pages.labels` in `site.config.mjs`).
- **Fixed vocabulary validation (`data/vocabularies.yaml`)**: Optional allowlist checker for entity metadata fields (e.g., `type`, `region`, `era`), emitting `[WARN]` on unlisted values.
- **Per-type Infobox configuration (`data/infobox.yaml`)**: Optional per-`type` and default Infobox field layouts with `format: number`, `unit`, and `hide_when_empty`, seamlessly preserving `extra_infobox`.
- **LLM / NotebookLM Markdown bundles (`public/bundles/` & `npm run export:bundles`)**: Generates `all-main.md`, `all-separate.md`, `by-region/*.md`, `by-type/*.md`, and `index.json` filtered by page & section `export` switches (`main` / `separate` / `exclude`).
- **Environment variable path overrides**: `WBK_DATA_DIR` and `WBK_SITE_CONFIG` allow building against external data directories and site configs without editing kit source files.
- **Documentation**: Added [`guides/CUSTOMIZE.md`](./guides/CUSTOMIZE.md) and [`guides/LABELS_AND_MESSAGES_CARD.md`](./guides/LABELS_AND_MESSAGES_CARD.md), and updated [`guides/SCHEMA.md`](./guides/SCHEMA.md) and [`README.md`](./README.md).

### Changed
- **YAML type normalization (`scripts/yaml-normalize.mjs`)**: Unquoted YAML dates (parsed as `Date` by `js-yaml`) are deterministically converted to timezone-independent `YYYY-MM-DD` strings; non-string `id`, `code`, `name`, and `aliases` are safely coerced to strings with a 1-line `[WARN]`.
- **Inline label parser**: Protects fenced code blocks, inline code spans (`` `...` ``), Markdown links (`[text](url)`), footnotes (`[^1]`), and explicit internal links (`[[...]]`) from inline label conversion.
- **Removed `status === '正史確定'` heuristic**: Entity page labels are resolved strictly from `labels` / `canon_level` without inspecting free-text `status`.
- **Infobox `reviewed_by` heading**: Default label changed from `審査証跡` to `確認メモ（自己申告）` (configurable via `article.infobox.reviewed_label`) to avoid confusion with 2-tier Page Marks (`data/page_marks.yaml`).
- **`/db/` filtering**: Added `page_label` filter (with `canon_level` preserved as an alias in both `site.config.mjs` and URL query parameters).

## [v0.1.0] - 2026-12-16

### Added
- Initial public release of Worldbuilding Wiki Kit (Astro 5 + Node.js deterministic compiler).
- MediaWiki-style static Wiki & DB views (`/`, `/wiki/[id]/`, `/db/`, `/categories/`, `/stubs/`, `/media/`, `/recent/`, `/open-issues/`, `/authors/[id]/`, `/rss.xml`, `/404.html`).
- Allowlist HTML sanitizer (`sanitize-html`), local/shared media pipeline with `htmlparser2` SVG safety guard, optional Wikimedia Commons Plan A-2 (`media.allowWikimediaCommons`), and 2-tier Page Marks (`data/marks.yaml` + `data/page_marks.yaml`) with body SHA-256 verification.
- Deterministic MediaWiki XML importer (`scripts/import-mw-xml.mjs`) and lightweight Node.js regression test suite (`tests/regression.test.mjs`).
