/**
 * Configurable UI Messages (data/messages.yaml) and Editor Labels (data/labels.yaml).
 *
 * Design principles:
 * - The kit does NOT hardcode domain words such as "正史", "要検討", "旧設定".
 * - UI messages (data/messages.yaml) have built-in Japanese defaults (Stage 1 keys).
 * - Editor labels (data/labels.yaml) have NO built-in defaults: if omitted, no labels are rendered.
 * - Tone scale has 6 fixed levels: hidden | muted | default | notice | warning | strong.
 * - Label/message text is plain text only (escaped; raw HTML disallowed). Links go through sanitizeHref.
 */
import { sanitizeHref } from './html-sanitizer.mjs';
import { withTrailingSlash } from './site-paths.mjs';

export const ALLOWED_TONES = new Set(['hidden', 'muted', 'default', 'notice', 'warning', 'strong']);
export const ALLOWED_EXPORTS = new Set(['main', 'separate', 'exclude']);
export const EXPORT_RANK = { main: 0, separate: 1, exclude: 2 };

const plain = (text) => ({ text, tone: 'default' });

export const DEFAULT_MESSAGES = {
  // Page titles and tabs
  'main.title': plain('メインページ'),
  'main.nav_label': plain('メインページ'),
  'database.title': plain('DB探索ビュー'),
  'database.nav_label': plain('DB探索'),
  'database.subtitle': plain('Wiki記事（完成品）・DB整理シート・未記事化レコードを含む全エンティティ一覧'),
  'database.search_placeholder': plain('名称・別名・旧称・地域・時代・属性・追記で検索...'),
  // /db/. `database.fields.*` names both the column and the filter; `tone: hidden` drops the column
  'database.fields.name': plain('名称'),
  'database.fields.type': plain('種別'),
  'database.fields.body_kind': plain('層・状態'),
  'database.fields.region': plain('地域'),
  'database.fields.era': plain('時代'),
  'database.fields.attributes': plain('主な属性'),
  'database.fields.page_label': plain('区分'),
  'database.fields.activity_status': plain('稼働状態'),
  'database.filter_all': plain('すべて'),
  'database.sort.label': plain('並べ替え'),
  'database.sort.article_priority': plain('完成品{article}優先'),
  'database.sort.name': plain('名称順'),
  'database.sort.type': plain('種別順'),
  'database.reset_button': plain('条件をリセット'),
  // Switch between the list and the search of the page text (database.fullTextSearch)
  'database.mode.list': plain('名前や別名から探す'),
  'database.mode.text': plain('本文から探す'),
  'database.text_unavailable': plain('※本文の検索は、サイトを作ったあとの画面で使えます。'),
  'database.count': plain('表示中: {shown} / {total}件'),
  'database.aliases_label': plain('別名'),
  'database.activity_label': plain('稼働'),
  'categories.title': plain('カテゴリツリー'),
  'categories.nav_label': plain('カテゴリ'),
  // Empty categories.subtitle, categories.report_note and media.subtitle mean the built-in sentences, which contain markup
  'categories.subtitle': plain(''),
  'categories.tree_heading': plain('階層一覧'),
  'categories.id_label': plain('カテゴリID'),
  'categories.member_count': plain('所属 {count}件'),
  'categories.main_entity_label': plain('代表記事'),
  'categories.uncategorized_heading': plain('未分類エンティティ'),
  'categories.report_note': plain(''),
  'category.main_entity_label': plain('このカテゴリの代表記事'),
  'category.children_heading': plain('下位カテゴリ'),
  'category.no_children': plain('下位カテゴリはありません。'),
  'category.members_heading': plain('カテゴリ「{name}」に属するページ'),
  'category.no_members': plain('直接所属するページはありません。'),
  'category.parents_label': plain('上位カテゴリ'),
  'category.top_label': plain('最上位'),
  'media.title': plain('画像・メディア一覧'),
  'media.nav_label': plain('画像・メディア'),
  'media.subtitle': plain(''),
  'media.columns.preview': plain('プレビュー'),
  'media.columns.file': plain('ファイル / パス'),
  'media.columns.title': plain('タイトル・説明'),
  'media.columns.credit': plain('作者・投稿者・ライセンス・出典'),
  'media.columns.history': plain('履歴'),
  'media.unused': plain('未使用'),
  'media.empty': plain('画像はまだありません。'),
  'media.history_link': plain('GitHub 履歴'),
  // image.* is shared by /media/ and the pages of single images
  'image.page_label': plain('画像'),
  'image.original_label': plain('元の大きさで開く'),
  'image.author_label': plain('作者'),
  'image.uploader_label': plain('投稿者'),
  'image.license_label': plain('ライセンス'),
  'image.source_label': plain('出典'),
  'image.used_in_label': plain('使用しているページ'),
  'image.history_label': plain('変更の履歴'),
  'image.empty_value': plain('未記載'),
  'recent.title': plain('最近の更新'),
  'recent.nav_label': plain('最近の更新'),
  // Names of the three body kinds. `_long` is used under page titles and in the /db/ filter,
  // `_short` in llms.txt and category-report.md
  'body_kind.article': plain('Wiki記事'),
  'body_kind.article_long': plain('Wiki記事（完成品）'),
  'body_kind.factsheet': plain('DB整理シート'),
  'body_kind.factsheet_long': plain('DB整理シート（未記事化）'),
  'body_kind.factsheet_short': plain('整理シート'),
  'body_kind.none': plain('DB登録のみ'),
  'body_kind.none_long': plain('DB登録のみ（未記事化）'),
  'body_kind.none_short': plain('DBのみ'),
  // Main page and footer. An empty home.intro means the built-in sentence, which contains markup
  'home.intro': plain(''),
  'home.articles.heading': plain('完成品Wiki記事（優先表示・正本）'),
  'home.database.heading': plain('データベース層（整理シート・未記事化レコード）'),
  'home.ungrouped_label': plain('その他'),
  'home.search_button': plain('検索'),
  'home.guide.heading': plain('{author}・編集者・AI向け案内'),
  'footer.notice': plain('任意でAI要約を設置している場合、それは案内補助（非正本）であり、人間の創作本文とは分離されています。'),
  'footer.missing_page_title': plain('{name} (存在しないページ)'),
  // Article page
  'article.last_edit_label': plain('最終主要編集日'),
  'article.primary_author_label': plain('主担当'),
  'article.infobox.id_label': plain('ID / 種別'),
  'article.infobox.aliases_label': plain('別名・略称'),
  'article.sub_articles.heading': plain('関連する詳細子記事'),
  'article.footnotes.heading': plain('出典・脚注'),
  'article.addenda.heading': plain('追加情報・設定履歴'),
  'article.backlinks.heading': plain('この項目に言及しているページ'),
  'article.ai_summary.summary': plain('AI要約を表示（機械生成による案内補助・正本ではありません）'),
  'article.provenance.heading': plain('権利・編集履歴・来歴・機械可読参照'),
  'article.contributors_label': plain('関与者（クレジット）'),
  'article.edit_history.summary': plain('編集履歴・引用元を表示'),
  'article.edit_history.default_role': plain(''),
  'article.recorded_by_label': plain('転記'),
  'header.notice.test': {
    text: 'テスト公開モード (noindex)',
    tone: 'notice',
  },
  'header.notice.public': {
    text: '公開モード',
    tone: 'muted',
  },
  'article.banner.factsheet': {
    text: 'このページはデータベース整理シート（未記事化・箇条書き等の整理段階）です。百科事典形式のWiki記事へ書き起こす前の情報として公開しています。',
    tone: 'default',
  },
  'article.banner.none': {
    text: 'この項目は現在データベース登録のみ（未記事化）です。基本データ、および下部の追加情報・他記事からの言及を参照してください。',
    tone: 'warning',
  },
  'open_issues.title': {
    text: '文中ラベルの一覧',
    tone: 'default',
  },
  'open_issues.subtitle': {
    text: '公開済み本文中の文中ラベル（一覧対象）を横断集計した一覧',
    tone: 'default',
  },
  'open_issues.notice': {
    text: 'この一覧は公開済み記事・整理シートに記された一覧対象の文中ラベルを集計したものです。各項目の方針はコミュニティの運用規定を確認してください。',
    tone: 'default',
  },
  'open_issues.nav_label': {
    text: '文中ラベル一覧',
    tone: 'default',
  },
  'article.non_canon_notes.heading': {
    text: 'データベース保管メモ',
    tone: 'default',
  },
  'article.non_canon_notes.ideas_summary': {
    text: '未確定の提案・検討中メモ',
    tone: 'default',
  },
  'article.non_canon_notes.deprecated_summary': {
    text: '変更・撤回された旧設定',
    tone: 'default',
  },
  'article.infobox.reviewed_label': {
    text: '確認メモ（自己申告）',
    tone: 'default',
  },
  'llms.articles.heading': plain('完成品Wiki記事（優先参照）'),
  'llms.database.heading': plain('データベース層（整理シート・未記事化レコード）'),
  'llms.priority_note': {
    text: '優先参照順位: ①完成品Wiki記事 ＞ ②データベース整理シート・未記事化レコード ＞ ③非正本（AI要約・保管メモ）。',
    tone: 'default',
  },
  'llms.canonical_note': {
    text: '用語区別: JSON の `layers.*.canonical` は「編集者が正式な管理対象として採用した本文・追記と、再生成可能な補助資料の区別（管理上の正本性）」を示します。記事や節の区分はラベル定義を参照してください。',
    tone: 'default',
  },
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeTone(rawTone, contextLabel, warnings) {
  if (rawTone === undefined || rawTone === null || rawTone === '') return 'default';
  const t = String(rawTone).trim().toLowerCase();
  if (ALLOWED_TONES.has(t)) return t;
  warnings.push(`[WARN] ${contextLabel}: unknown tone "${rawTone}"; falling back to "default".`);
  return 'default';
}

export function normalizeExportMode(rawExport, contextLabel, warnings) {
  if (rawExport === undefined || rawExport === null || rawExport === '') return 'main';
  const e = String(rawExport).trim().toLowerCase();
  if (ALLOWED_EXPORTS.has(e)) return e;
  warnings.push(`[WARN] ${contextLabel}: unknown export mode "${rawExport}"; falling back to "main".`);
  return 'main';
}

export function mostStrictExport(modes) {
  let best = 'main';
  let bestRank = 0;
  for (const m of modes || []) {
    const r = EXPORT_RANK[m] ?? 0;
    if (r > bestRank) {
      bestRank = r;
      best = m;
    }
  }
  return best;
}

function resolveOptionalLink(rawLink, basePrefix, validateInternalPath, contextLabel, warnings) {
  if (!rawLink) return { link_href: null, link_external: false };
  const s = String(rawLink).trim();
  if (!s) return { link_href: null, link_external: false };
  if (/^https?:\/\//i.test(s)) {
    const safe = sanitizeHref(s);
    if (!safe) {
      warnings.push(`[WARN] ${contextLabel}: rejected unsafe link "${s}".`);
      return { link_href: null, link_external: false };
    }
    return { link_href: safe, link_external: true };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s) || s.startsWith('//')) {
    warnings.push(`[WARN] ${contextLabel}: rejected unsafe link scheme "${s}".`);
    return { link_href: null, link_external: false };
  }
  const normalizedPath = s.startsWith('/') ? s : `/${s}`;
  if (typeof validateInternalPath === 'function') {
    validateInternalPath(normalizedPath, contextLabel);
  }
  return { link_href: `${basePrefix}${withTrailingSlash(normalizedPath)}`, link_external: false };
}

/**
 * Parse optional data/messages.yaml merged on top of DEFAULT_MESSAGES and siteConfig.labels fallbacks.
 */
export function parseMessages({ rawObj, config, basePrefix, validateInternalPath, warnings }) {
  const result = {};
  for (const [key, def] of Object.entries(DEFAULT_MESSAGES)) {
    result[key] = { text: def.text, tone: def.tone, link_href: null, link_external: false };
  }

  // Namespace fallbacks from site.config.mjs labels.* (overridable via messages.yaml)
  result['namespace.author'] = {
    text: config.labels?.authorNamespace || '執筆者',
    tone: 'default',
    link_href: null,
    link_external: false,
  };
  result['namespace.category'] = {
    text: config.labels?.categoryNamespace || 'カテゴリ',
    tone: 'default',
    link_href: null,
    link_external: false,
  };
  result['namespace.stub'] = {
    text: config.labels?.stubNamespace || '未作成語',
    tone: 'default',
    link_href: null,
    link_external: false,
  };

  if (!rawObj || typeof rawObj !== 'object') return result;

  // Support flat keys ("header.notice.test": ...), nested objects, or optional top-level `messages:` wrapper
  const rootObj =
    rawObj.messages && typeof rawObj.messages === 'object' && !Array.isArray(rawObj.messages)
      ? rawObj.messages
      : rawObj;
  const flatEntries = [];
  function flatten(obj, prefix = '') {
    for (const [k, v] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${k}` : k;
      if (v === null || v === undefined) continue;
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        flatEntries.push([fullKey, { text: String(v) }]);
      } else if (typeof v === 'object' && !Array.isArray(v)) {
        if ('text' in v || 'tone' in v || 'link' in v) {
          flatEntries.push([fullKey, v]);
        } else {
          flatten(v, fullKey);
        }
      }
    }
  }
  flatten(rootObj);

  for (const [key, spec] of flatEntries) {
    const base = result[key] || { text: '', tone: 'default', link_href: null, link_external: false };
    const text = spec.text !== undefined && spec.text !== null ? String(spec.text) : base.text;
    const tone =
      spec.tone !== undefined
        ? normalizeTone(spec.tone, `data/messages.yaml "${key}"`, warnings)
        : base.tone;
    const { link_href, link_external } = resolveOptionalLink(
      spec.link,
      basePrefix,
      validateInternalPath,
      `data/messages.yaml "${key}"`,
      warnings
    );
    result[key] = { text, tone, link_href, link_external };
  }

  // Renaming a body kind also renames its other forms, unless those are given separately
  const givenKeys = new Set(flatEntries.map(([key]) => key));
  for (const formKey of Object.keys(DEFAULT_MESSAGES)) {
    const key = formKey.match(/^(body_kind\..+)_(?:long|short)$/)?.[1];
    if (givenKeys.has(key) && !givenKeys.has(formKey)) result[formKey] = { ...result[key] };
  }

  return result;
}

/**
 * Parse optional data/labels.yaml.
 * If file is absent or empty, returns empty registries (kit ships NO hardcoded default label words).
 */
export function parseLabels({ rawObj, hasFile, basePrefix, validateInternalPath, warnings }) {
  const pageCaption = rawObj?.page?.caption !== undefined ? String(rawObj.page.caption) : '';
  const pageValues = [];
  const pageValueMap = new Map();

  if (rawObj?.page?.values && typeof rawObj.page.values === 'object') {
    const entries = Array.isArray(rawObj.page.values)
      ? rawObj.page.values.map((v) => [v?.id, v])
      : Object.entries(rawObj.page.values);
    for (const [rawId, spec] of entries) {
      const id = String(rawId || '').trim();
      if (!id || !spec || typeof spec !== 'object') continue;
      const ctx = `data/labels.yaml page.values.${id}`;
      const text = spec.text !== undefined && spec.text !== null ? String(spec.text) : id;
      const tone = normalizeTone(spec.tone, ctx, warnings);
      const autolink = spec.autolink !== false;
      const exp = normalizeExportMode(spec.export, ctx, warnings);
      const { link_href, link_external } = resolveOptionalLink(spec.link, basePrefix, validateInternalPath, ctx, warnings);
      const def = { id, text, tone, autolink, export: exp, link_href, link_external };
      pageValues.push(def);
      pageValueMap.set(id, def);
    }
  }

  const sectionRules = [];
  if (rawObj?.section && typeof rawObj.section === 'object') {
    const entries = Array.isArray(rawObj.section)
      ? rawObj.section.map((v) => [v?.id, v])
      : Object.entries(rawObj.section);
    for (const [rawId, spec] of entries) {
      const id = String(rawId || '').trim();
      if (!id || !spec || typeof spec !== 'object') continue;
      const ctx = `data/labels.yaml section.${id}`;
      const match = Array.isArray(spec.match)
        ? spec.match.map((m) => String(m || '').trim()).filter(Boolean)
        : spec.match
          ? [String(spec.match).trim()]
          : [];
      if (match.length === 0) {
        warnings.push(`[WARN] ${ctx}: missing "match" keywords; skipped.`);
        continue;
      }
      const text = spec.text !== undefined && spec.text !== null ? String(spec.text) : id;
      const tone = normalizeTone(spec.tone, ctx, warnings);
      const autolink = spec.autolink !== false;
      const exp = normalizeExportMode(spec.export, ctx, warnings);
      const { link_href, link_external } = resolveOptionalLink(spec.link, basePrefix, validateInternalPath, ctx, warnings);
      sectionRules.push({ id, match, text, tone, autolink, export: exp, link_href, link_external });
    }
  }

  const inlineRules = [];
  const inlineMap = new Map();
  if (rawObj?.inline && typeof rawObj.inline === 'object') {
    const entries = Array.isArray(rawObj.inline)
      ? rawObj.inline.map((v) => [v?.keyword || v?.id, v])
      : Object.entries(rawObj.inline);
    for (const [rawKey, spec] of entries) {
      const keyword = String(rawKey || '').trim();
      if (!keyword || !spec || typeof spec !== 'object') continue;
      const ctx = `data/labels.yaml inline.${keyword}`;
      const text = spec.text !== undefined && spec.text !== null ? String(spec.text) : keyword;
      const tone = normalizeTone(spec.tone, ctx, warnings);
      const list = Boolean(spec.list);
      const { link_href, link_external } = resolveOptionalLink(spec.link, basePrefix, validateInternalPath, ctx, warnings);
      const def = { id: keyword, keyword, text, tone, list, link_href, link_external };
      inlineRules.push(def);
      inlineMap.set(keyword, def);
    }
  }

  return {
    has_file: Boolean(hasFile),
    page: { caption: pageCaption, values: pageValues },
    pageValueMap,
    section: sectionRules,
    inline: inlineRules,
    inlineMap,
  };
}

/**
 * Resolve page labels for an entity from meta.yaml `labels` array and/or `canon_level` alias.
 */
export function resolveEntityPageLabels(entity, labelsConfig, warnings) {
  const rawIds = [];
  if (Array.isArray(entity.labels)) {
    for (const l of entity.labels) {
      if (l !== undefined && l !== null && String(l).trim()) rawIds.push(String(l).trim());
    }
  }
  if (entity.canon_level && String(entity.canon_level).trim()) {
    const cl = String(entity.canon_level).trim();
    if (!rawIds.includes(cl)) rawIds.push(cl);
  }

  // If data/labels.yaml does not exist, emit no labels and no undefined-label warnings
  if (!labelsConfig.has_file) {
    return {
      resolved_labels: [],
      autolink_allowed: true,
      export_mode: 'main',
    };
  }

  const resolved = [];
  for (const id of rawIds) {
    const def = labelsConfig.pageValueMap.get(id);
    if (def) {
      resolved.push({ ...def });
    } else {
      warnings.push(`[WARN] Entity "${entity.id}" references undefined page label "${id}"; displayed as muted raw ID.`);
      resolved.push({
        id,
        text: id,
        tone: 'muted',
        autolink: true,
        export: 'main',
        link_href: null,
        link_external: false,
      });
    }
  }

  const autolinkAllowed = resolved.every((l) => l.autolink !== false);
  const exportMode = mostStrictExport(resolved.map((l) => l.export));

  return {
    resolved_labels: resolved,
    autolink_allowed: autolinkAllowed,
    export_mode: exportMode,
  };
}

/**
 * Match heading text against data/labels.yaml section rules.
 */
export function matchSectionLabels(headingPlainText, sectionRules) {
  if (!headingPlainText || !Array.isArray(sectionRules) || sectionRules.length === 0) return [];
  const matched = [];
  for (const rule of sectionRules) {
    if (rule.match.some((kw) => headingPlainText.includes(kw))) {
      matched.push(rule);
    }
  }
  return matched;
}

/**
 * Extract inline labels ([Keyword] / [Keyword: detail]). Expects code to be masked (see markdown-source.mjs).
 * Strictly ignores:
 * - Markdown links [text](url)
 * - Footnotes [^id]
 * - Wiki links [[target]]
 */
export function extractInlineLabels(mdBody, labelsConfig, placeholders) {
  const rules = labelsConfig.inline || [];
  if (!mdBody || rules.length === 0) {
    return { md: mdBody || '', inlineItems: [] };
  }

  const sortedKeywords = [...rules]
    .sort((a, b) => b.keyword.length - a.keyword.length)
    .map((r) => escapeRegex(r.keyword));
  const pattern = new RegExp(
    `(?<!\\[)\\[(${sortedKeywords.join('|')})(?:[:：]\\s*([^\\]]+))?\\](?!\\(|\\[|\\])`,
    'g'
  );

  const inlineItems = [];
  const replaced = mdBody.replace(pattern, (full, rawKeyword, rawDetail) => {
    const rule = labelsConfig.inlineMap.get(rawKeyword);
    if (!rule) return full;
    const cleanDetail = (rawDetail || '').trim();
    const anchorId = `label-inline-${inlineItems.length + 1}`;
    inlineItems.push({
      id: rule.id,
      kind: rule.text,
      detail: cleanDetail || rule.text,
      tone: rule.tone,
      list: rule.list,
      anchor_id: anchorId,
    });

    if (rule.tone === 'hidden') {
      return '';
    }

    const title = cleanDetail ? `${rule.text}: ${cleanDetail}` : rule.text;
    const inner = `[${escapeHtml(rule.text)}]`;
    const body = rule.link_href
      ? `<a href="${escapeHtml(rule.link_href)}"${rule.link_external ? ' rel="noopener noreferrer"' : ''}>${inner}</a>`
      : inner;
    const token = `@@WBKTOKEN${placeholders.length}@@`;
    placeholders.push(
      `<sup class="mw-inline-label mw-tone-${rule.tone}" id="${anchorId}" title="${escapeHtml(title)}">${body}</sup>`
    );
    return token;
  });

  return { md: replaced, inlineItems };
}
