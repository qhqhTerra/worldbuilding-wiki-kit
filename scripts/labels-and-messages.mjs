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

export const ALLOWED_TONES = new Set(['hidden', 'muted', 'default', 'notice', 'warning', 'strong']);
export const ALLOWED_EXPORTS = new Set(['main', 'separate', 'exclude']);
export const EXPORT_RANK = { main: 0, separate: 1, exclude: 2 };

export const DEFAULT_MESSAGES = {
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
    text: '要検討事項一覧',
    tone: 'default',
  },
  'open_issues.subtitle': {
    text: '公開済み本文中の文中ラベル（一覧対象）を横断集計した一覧',
    tone: 'default',
  },
  'open_issues.notice': {
    text: 'この一覧は公開済み記事・整理シートに記された一覧対象の文中ラベルを集計したものです。各項目が自由に編集可能な募集案件とは限らないため、変更前にコミュニティの方針を確認してください。',
    tone: 'default',
  },
  'open_issues.nav_label': {
    text: '要検討事項',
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
  return { link_href: `${basePrefix}${normalizedPath}`, link_external: false };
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
 * Extract inline labels ([Keyword] / [Keyword: detail]) while strictly ignoring:
 * - Fenced code blocks (```...``` and ~~~...~~~)
 * - Inline code spans (`...`)
 * - Markdown links [text](url)
 * - Footnotes [^id]
 * - Wiki links [[target]]
 */
export function extractInlineLabels(mdBody, labelsConfig, placeholders) {
  const rules = labelsConfig.inline || [];
  if (!mdBody || rules.length === 0) {
    return { md: mdBody || '', inlineItems: [] };
  }

  // 1. Temporarily mask fenced code blocks and inline code spans so labels inside code are NEVER converted
  const codeMasks = [];
  function maskCode(str) {
    return str
      .replace(/(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, (m) => {
        const tok = `@@WBKCODE${codeMasks.length}@@`;
        codeMasks.push(m);
        return tok;
      })
      .replace(/(`+)([\s\S]*?)\1/g, (m) => {
        const tok = `@@WBKCODE${codeMasks.length}@@`;
        codeMasks.push(m);
        return tok;
      });
  }
  function unmaskCode(str) {
    return str.replace(/@@WBKCODE(\d+)@@/g, (full, idx) =>
      codeMasks[Number(idx)] !== undefined ? codeMasks[Number(idx)] : full
    );
  }

  const masked = maskCode(mdBody);
  const sortedKeywords = [...rules]
    .sort((a, b) => b.keyword.length - a.keyword.length)
    .map((r) => escapeRegex(r.keyword));
  const pattern = new RegExp(
    `(?<!\\[)\\[(${sortedKeywords.join('|')})(?:[:：]\\s*([^\\]]+))?\\](?!\\(|\\[|\\])`,
    'g'
  );

  const inlineItems = [];
  const replaced = masked.replace(pattern, (full, rawKeyword, rawDetail) => {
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

  return { md: unmaskCode(replaced), inlineItems };
}
