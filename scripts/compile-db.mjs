#!/usr/bin/env node
/**
 * Deterministic DB Compiler (Node.js / zero LLM API calls)
 *
 * Reads data/ (authors.yaml, profiles/*.md, interwiki.yaml, stubs.yaml, categories.md,
 * navigation.yaml [optional], entities/<id>/*) and outputs:
 * - src/generated/db.json          (for Astro static build)
 * - src/generated/redirects.json   (old page URLs, for astro.config.mjs)
 * - public/llms.txt                (AI agent index with full URLs & category tree)
 * - public/entities.json           (structured JSON with 3-layer separation; omits quoted_body)
 * - public/api/wiki/<id>.json      (per-entity machine-readable JSON; keeps full edit_history)
 * - public/category-report.md      (auto-generated membership report for humans & LLMs)
 * - public/robots.txt              (synced with siteConfig.noindexTestMode & sitemap)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import {
  getNormalizedSiteConfig,
  loadSiteConfig,
  resolveProjectPaths,
  resolveSitePaths,
  validateSiteConfig,
  withTrailingSlash,
} from './site-paths.mjs';
import { sanitizeHref, sanitizeHtmlContent } from './html-sanitizer.mjs';
import { collectAndCopyMedia, parseCommonsSpec } from './media-helper.mjs';
import { parseMarkDefinitions, resolveEntityMarks } from './marks-helper.mjs';
import {
  coerceStringArrayField,
  coerceStringField,
  normalizeYamlDates,
} from './yaml-normalize.mjs';
import {
  extractInlineLabels,
  matchSectionLabels,
  parseLabels,
  parseMessages,
  resolveEntityPageLabels,
} from './labels-and-messages.mjs';
import {
  buildEntityInfoboxRows,
  parseInfoboxConfig,
  parseVocabularies,
  validateVocabularies,
} from './vocab-and-infobox.mjs';
import { writeExportBundles } from './export-bundles.mjs';
import { maskCode, mdParser } from './markdown-source.mjs';
import { resolveFooterPages } from './footer-pages.mjs';
import { applyNamespaceToEntity, createNamespaceIndex, parseNamespaces, warnSharedAliases } from './namespaces.mjs';
import { parseNavboxes } from './navboxes.mjs';
import { createEntityComparator, resolveSortLocale } from './sorting.mjs';
import { licenseToPlainText, parseLicenses, resolveEntityLicense } from './licenses.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const { dataDir: DATA_DIR } = resolveProjectPaths(ROOT);
const ENTITIES_DIR = path.join(DATA_DIR, 'entities');
const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
const GEN_DIR = path.join(ROOT, 'src', 'generated');
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_WIKI_DIR = path.join(PUBLIC_DIR, 'api', 'wiki');

fs.mkdirSync(GEN_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(API_WIKI_DIR, { recursive: true });

function stripBom(text) {
  return text ? text.replace(/^\uFEFF/, '') : text;
}

function readTextIfExists(filePath) {
  return fs.existsSync(filePath) ? stripBom(fs.readFileSync(filePath, 'utf-8')) : null;
}

function loadYamlSafe(text, fileLabel) {
  if (!text) return {};
  try {
    const loaded = yaml.load(stripBom(text), { filename: fileLabel });
    return normalizeYamlDates(loaded) || {};
  } catch (err) {
    console.error(`[ERROR] YAML parse failed in ${fileLabel}: ${err.message}`);
    process.exit(1);
  }
}

function parseFrontmatter(text, fileLabel = '<frontmatter>') {
  if (!text) return { meta: {}, body: '' };
  const normalized = stripBom(text).replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (match) {
    const meta = loadYamlSafe(match[1], fileLabel);
    return { meta, body: match[2].trim() };
  }
  return { meta: {}, body: normalized.trim() };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeBasicEntities(str) {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderMarkdownSanitized(mdText, contextLabel, warnings) {
  if (!mdText) return '';
  const rawHtml = mdParser.parse(mdText);
  return sanitizeHtmlContent(rawHtml, contextLabel, warnings);
}

function renderInlineMarkdownSanitized(mdText, contextLabel, warnings) {
  if (!mdText) return '';
  const rawHtml = mdParser.parseInline(mdText);
  return sanitizeHtmlContent(rawHtml, contextLabel, warnings);
}

/**
 * Extract Markdown footnotes and insert placeholder tokens so sanitizer never strips compiler markup.
 * Expects code to be masked. Footnote `html` is filled in by the caller after the body is processed.
 */
function extractAndResolveFootnotes(mdBody, entityId, warnings, placeholders) {
  const defs = new Map();
  const bodyLines = [];
  for (const line of mdBody.split('\n')) {
    const defMatch = line.match(/^\[\^([^\]]+)\]:\s*(.+)$/);
    if (defMatch) {
      const key = defMatch[1].trim();
      const val = defMatch[2].trim();
      if (defs.has(key) && defs.get(key) !== val) {
        warnings.push(`[WARN] Entity "${entityId}" has duplicate footnote definition with different content for "[^${key}]".`);
      }
      defs.set(key, val);
    } else {
      bodyLines.push(line);
    }
  }

  const orderedFootnotes = [];
  const keyToFootnote = new Map();
  const usedKeys = new Set();

  const replacedMd = bodyLines.join('\n').replace(/\[\^([^\]]+)\]/g, (full, rawKey) => {
    const key = rawKey.trim();
    if (!defs.has(key)) {
      warnings.push(`[WARN] Entity "${entityId}" references undefined footnote "[^${key}]".`);
      return full;
    }
    usedKeys.add(key);
    let fnObj = keyToFootnote.get(key);
    if (!fnObj) {
      const num = orderedFootnotes.length + 1;
      const fnText = defs.get(key);
      fnObj = {
        num,
        key,
        text: fnText,
        html: '',
        ref_ids: [],
      };
      keyToFootnote.set(key, fnObj);
      orderedFootnotes.push(fnObj);
    }
    const occ = fnObj.ref_ids.length + 1;
    const refId = `fnref-${fnObj.num}-${occ}`;
    fnObj.ref_ids.push(refId);
    const token = `@@WBKTOKEN${placeholders.length}@@`;
    placeholders.push(
      `<sup class="fn-ref" id="${refId}"><a href="#fn-${fnObj.num}">[${fnObj.num}]</a></sup>`
    );
    return token;
  });

  for (const key of defs.keys()) {
    if (!usedKeys.has(key)) {
      warnings.push(`[WARN] Entity "${entityId}" defines unused footnote "[^${key}]".`);
    }
  }

  return { md: replacedMd, footnotes: orderedFootnotes };
}

function parseCategoriesMarkdown(mdText, warnings) {
  if (!mdText) return { categories: [], rootIds: [] };
  const { body } = parseFrontmatter(mdText, 'data/categories.md');
  const cleaned = body.replace(/<!--[\s\S]*?-->/g, '');
  const lines = cleaned.split('\n');

  const nodes = new Map();
  const rootIds = [];
  const stack = [];
  const pendingEdges = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const m = raw.match(/^(\s*)[-*]\s+(.+?)\s*$/);
    if (!m) continue;

    const indent = m[1].replace(/\t/g, '  ').length;
    const content = m[2].trim();

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const parentId = stack.length > 0 ? stack[stack.length - 1].id : null;

    const refMatch = content.match(/^@([a-zA-Z0-9_-]+)$/);
    if (refMatch) {
      const targetId = refMatch[1];
      if (parentId) pendingEdges.push({ parentId, childId: targetId });
      continue;
    }

    const defMatch = content.match(/^(.+?)\s*\[([^\]]+)\]\s*$/);
    let name = content;
    let id = '';
    let mainEntityId = null;

    if (defMatch) {
      name = defMatch[1].trim();
      const attrs = defMatch[2].split(',').map((s) => s.trim());
      for (const attr of attrs) {
        const kv = attr.match(/^([a-zA-Z0-9_]+)\s*:\s*(.+)$/);
        if (!kv) continue;
        if (kv[1] === 'id') id = kv[2].trim();
        if (kv[1] === 'main') mainEntityId = kv[2].trim();
      }
    }

    if (!id) {
      warnings.push(`[WARN] categories.md line ${i + 1}: missing [id: ...] for "${name}"`);
      continue;
    }

    if (nodes.has(id)) {
      warnings.push(`[WARN] categories.md duplicate category id: "${id}"`);
    } else {
      nodes.set(id, {
        id,
        name,
        main_entity_id: mainEntityId,
        parent_ids: [],
        child_ids: [],
        entities: [],
      });
    }

    if (parentId) pendingEdges.push({ parentId, childId: id });
    else if (!rootIds.includes(id)) rootIds.push(id);

    stack.push({ indent, id });
  }

  for (const { parentId, childId } of pendingEdges) {
    const parent = nodes.get(parentId);
    const child = nodes.get(childId);
    if (!parent || !child) {
      warnings.push(`[WARN] categories.md unresolved edge: ${parentId} -> ${childId}`);
      continue;
    }
    if (!parent.child_ids.includes(childId)) parent.child_ids.push(childId);
    if (!child.parent_ids.includes(parentId)) child.parent_ids.push(parentId);
  }

  return { categories: Array.from(nodes.values()), rootIds };
}

function resolveInterwikiUrl(prefix, rawPage, interwikiPrefixes, revId = null) {
  const entry = interwikiPrefixes[prefix];
  if (!entry || !entry.url) return null;
  const normalized = rawPage.trim().replace(/ /g, '_');
  const encoded = encodeURIComponent(normalized);
  if (revId && entry.permalink_url) {
    return entry.permalink_url.replace('$1', encoded).replace('$2', encodeURIComponent(String(revId)));
  }
  const baseUrl = entry.url.replace('$1', encoded);
  if (revId) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}oldid=${encodeURIComponent(String(revId))}`;
  }
  return baseUrl;
}

function resolveInterwikiUserUrl(prefix, username, interwikiPrefixes) {
  const entry = interwikiPrefixes[prefix];
  if (!entry || !entry.user_url || !username || username === '匿名編集者') return null;
  const encoded = encodeURIComponent(String(username).trim().replace(/ /g, '_'));
  return entry.user_url.replace('$1', encoded);
}

function renderStubMarkup(label, stubId, note, basePrefix, stubsPageEnabled) {
  const titleText = note ? `未作成語: ${note}` : '未作成語';
  if (!stubsPageEnabled) {
    return `<span class="stub-link" title="${escapeHtml(titleText)}">${label}</span>`;
  }
  const href = stubId
    ? `${basePrefix}/stubs/#${encodeURIComponent(stubId)}`
    : `${basePrefix}/stubs/`;
  return `<a class="stub-link" href="${href}" title="${escapeHtml(titleText)}">${label}</a>`;
}

/**
 * Per-page link state: renders the marks that offer namespaced pages next to a red link.
 * A page is offered only once per article, however many times the red link appears.
 */
function createFallbackMarker(namespaceIndex, selfId, basePrefix) {
  const offeredIds = new Set();
  return {
    offeredIds,
    render(terms) {
      const found = namespaceIndex.findFallbacks(terms);
      const fresh = found.filter(({ page }) => page.target_id !== selfId && !offeredIds.has(page.target_id));
      const links = fresh.map(({ ns, page }) => {
        offeredIds.add(page.target_id);
        return `<a class="wiki-link" href="${basePrefix}/wiki/${page.target_id}/" title="${escapeHtml(page.name)}">［${escapeHtml(ns.mark)}］</a>`;
      });
      return {
        found: found.length > 0,
        html: links.length > 0 ? `<sup class="mw-ns-marks">${links.join('')}</sup>` : '',
      };
    },
  };
}

/**
 * Split "page#section" into the page and an "#anchor". The section is written as the heading text;
 * characters that cannot appear inside [[ ]] may be percent-encoded (%5B, %5D, %7C).
 */
function splitSectionTarget(targetKey) {
  const at = targetKey.indexOf('#');
  if (at < 0) return { pageKey: targetKey, fragment: '' };
  let section = targetKey.slice(at + 1);
  try {
    section = decodeURIComponent(section);
  } catch {
    // A plain "%" in the heading: use the text as written
  }
  const fragment = section.trim() ? `#${encodeURIComponent(makeHeadingAnchor(section, new Set()))}` : '';
  return { pageKey: targetKey.slice(0, at).trim(), fragment };
}

/** Resolve [[target]] / [[target|label]] / [[target#section]] / [[#section]]. Expects code to be masked. */
function resolveExplicitLinks(mdBody, ctx) {
  const {
    selfId,
    lookupMap,
    namespaceIndex,
    fallbackMarker,
    interwikiPrefixes,
    basePrefix,
    stubsPageEnabled,
    warnings,
    placeholders,
  } = ctx;
  const linkedIds = new Set();
  const emit = (html) => {
    placeholders.push(html);
    return `@@WBKTOKEN${placeholders.length - 1}@@`;
  };

  const md = mdBody.replace(/\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g, (full, rawTarget, rawLabel) => {
    const targetKey = rawTarget.trim();

    const iwMatch = targetKey.match(/^([a-zA-Z0-9_-]+):(.+)$/);
    if (iwMatch && interwikiPrefixes[iwMatch[1]]) {
      const iwPrefix = iwMatch[1];
      const iwPage = iwMatch[2].trim();
      const iwUrl = sanitizeHref(resolveInterwikiUrl(iwPrefix, iwPage, interwikiPrefixes));
      const iwLabel = rawLabel ? rawLabel.trim() : iwPage;
      const iwName = interwikiPrefixes[iwPrefix].name || iwPrefix;
      if (!iwUrl) return escapeHtml(iwLabel);
      return emit(
        `<a class="interwiki-link" href="${escapeHtml(iwUrl)}" title="${escapeHtml(iwName)}: ${escapeHtml(iwPage)}" rel="noopener noreferrer">${escapeHtml(iwLabel)}</a>`
      );
    }

    // [[db:X]] and [[<namespace name>:X]] point at that namespace only, so they never fall back to another one
    // A page whose own name contains "#" wins over the "page#section" reading
    const { pageKey, fragment } = lookupMap.has(targetKey) ? { pageKey: targetKey, fragment: '' } : splitSectionTarget(targetKey);
    if (!pageKey && fragment) {
      return emit(`<a class="wiki-link" href="${fragment}">${escapeHtml((rawLabel || targetKey.slice(1)).trim())}</a>`);
    }
    const direct = lookupMap.get(pageKey);
    const namespaced = direct && !direct.is_stub ? null : namespaceIndex.parseTarget(pageKey);
    const info = namespaced ? namespaced.page : direct;
    const label = (rawLabel || namespaced?.title || targetKey).trim();

    if (info && !info.is_stub) {
      if (info.target_id === selfId) return fragment ? emit(`<a class="wiki-link" href="${fragment}">${escapeHtml(label)}</a>`) : escapeHtml(label);
      linkedIds.add(info.target_id);
      const cls = info.has_article ? 'wiki-link' : 'wiki-link db-only-link';
      return emit(`<a class="${cls}" href="${basePrefix}/wiki/${info.target_id}/${fragment}">${escapeHtml(label)}</a>`);
    }

    const marks = namespaced ? { found: false, html: '' } : fallbackMarker.render([pageKey, ...(info?.terms || [])]);
    if (info) {
      linkedIds.add(info.target_id);
      return emit(renderStubMarkup(escapeHtml(label), info.target_id, info.note, basePrefix, stubsPageEnabled) + marks.html);
    }
    if (!marks.found) {
      warnings.push(`[WARN] Entity "${selfId}" contains unresolved explicit link "[[${targetKey}]]".`);
    }
    const redLink = stubsPageEnabled
      ? `<a class="stub-link" href="${basePrefix}/stubs/" title="未登録のリンク先（未作成語一覧へ）: ${escapeHtml(targetKey)}">${escapeHtml(label)}</a>`
      : `<span class="stub-link" title="未登録のリンク先: ${escapeHtml(targetKey)}">${escapeHtml(label)}</span>`;
    return emit(redLink + marks.html);
  });
  return { md, linkedIds };
}

function restorePlaceholders(htmlStr, placeholders) {
  let out = htmlStr;
  // Run twice in case a placeholder appeared inside another compiler construct
  for (let pass = 0; pass < 2; pass++) {
    out = out.replace(/@@WBKTOKEN(\d+)@@/g, (full, idxStr) => {
      const idx = Number(idxStr);
      return placeholders[idx] !== undefined ? placeholders[idx] : full;
    });
  }
  // Unwrap standalone <figure> wrapped in <p> by Markdown parser
  out = out.replace(/<p>\s*(<figure\b[\s\S]*?<\/figure>)\s*<\/p>/gi, '$1');
  return out;
}

/**
 * Expand Wikimedia Commons Markdown image shorthand:
 *   ![alt](commons:Example.jpg "Optional caption")
 *   ![alt](commons:Example.jpg?width=800 "Optional caption")
 * When allowWikimediaCommons is false, degrades gracefully into a text link to the Commons file page.
 */
function resolveCommonsImagesInMarkdown(mdBody, allowWikimediaCommons, placeholders) {
  return mdBody.replace(
    /!\[([^\]]*)\]\(\s*(commons:[^)\s]+)(?:\s+(?:"([^"]*)"|'([^']*)'))?\s*\)/gi,
    (full, rawAlt, rawSrc, dqTitle, sqTitle) => {
      const spec = parseCommonsSpec(rawSrc);
      if (!spec) return full;
      const alt = (rawAlt || '').trim();
      const caption = (dqTitle ?? sqTitle ?? '').trim();
      const token = `@@WBKTOKEN${placeholders.length}@@`;

      if (!allowWikimediaCommons) {
        const label = caption || alt || spec.fileName;
        placeholders.push(
          `<a class="interwiki-link" href="${escapeHtml(spec.filePageUrl)}" rel="noopener noreferrer">${escapeHtml(label)}（Wikimedia Commons）</a>`
        );
        return token;
      }

      const imgTag = `<img src="${escapeHtml(spec.imageUrl)}" alt="${escapeHtml(alt)}" referrerpolicy="no-referrer" loading="lazy">`;
      const linkedImg = `<a class="mw-image-link" href="${escapeHtml(spec.filePageUrl)}" rel="noopener noreferrer">${imgTag}</a>`;

      if (caption) {
        placeholders.push(
          `<figure class="mw-thumb">${linkedImg}<figcaption>${escapeHtml(caption)} <span class="mw-commons-note">（<a href="${escapeHtml(spec.filePageUrl)}" rel="noopener noreferrer">Wikimedia Commons ↗</a>）</span></figcaption></figure>`
        );
      } else {
        placeholders.push(linkedImg);
      }
      return token;
    }
  );
}

/**
 * Rewrite local <img src="..."> attributes to basePrefix-aware public/media/ URLs,
 * record usage backlinks on media records, and upgrade standalone titled image paragraphs
 * (<p><img ... title="..."></p>) to <figure class="mw-thumb">...<figcaption>...</figcaption></figure>.
 * Note: alt is NEVER duplicated into a visible caption when title is absent.
 */
function resolveLocalImagesAndFigures(htmlStr, entity, mediaRegistry, contextLabel) {
  if (!htmlStr) return '';
  const pageBySrc = new Map(); // escaped src -> image page URL (only when pages.images is on)

  // 1. Rewrite local <img src="..."> to resolved public/media/ URLs and track usage
  let out = htmlStr.replace(/<img\b([^>]*)>/gi, (full, rawAttrs) => {
    const srcMatch = rawAttrs.match(/\bsrc=(?:"([^"]*)"|'([^']*)')/i);
    if (!srcMatch) return full;
    const rawSrc = decodeBasicEntities(srcMatch[1] ?? srcMatch[2] ?? '').trim();
    if (!rawSrc || /^https?:\/\//i.test(rawSrc)) return full;

    const rec = mediaRegistry.resolveLocalMedia(rawSrc, entity ? entity.folder_name : null, contextLabel);
    if (!rec) return full;

    if (entity) {
      if (!rec.used_in.some((u) => u.id === entity.id)) {
        rec.used_in.push({ id: entity.id, name: entity.name });
      }
      if (!entity.used_media_ids.includes(rec.id)) {
        entity.used_media_ids.push(rec.id);
      }
    }

    if (rec.page_url) pageBySrc.set(escapeHtml(rec.public_url), rec.page_url);
    let updatedAttrs = rawAttrs
      .replace(/\s*\/\s*$/, '')
      .replace(/\bsrc=(?:"[^"]*"|'[^']*')/i, `src="${escapeHtml(rec.public_url)}"`);
    if (!/\bloading=/i.test(updatedAttrs)) {
      updatedAttrs += ' loading="lazy"';
    }
    return `<img${updatedAttrs}>`;
  });

  // 2. Promote standalone titled image paragraph (<p><img ... title="..."></p>) to <figure>/<figcaption>
  out = out.replace(/<p>\s*(<img\b[^>]*>)\s*<\/p>/gi, (full, imgTag) => {
    const titleMatch = imgTag.match(/\btitle=(?:"([^"]*)"|'([^']*)')/i);
    const caption = titleMatch ? decodeBasicEntities(titleMatch[1] ?? titleMatch[2] ?? '').trim() : '';
    if (!caption) return full;
    const cleanImg = imgTag.replace(/\s*\btitle=(?:"[^"]*"|'[^']*')/i, '');
    return `<figure class="mw-thumb">${cleanImg}<figcaption>${escapeHtml(caption)}</figcaption></figure>`;
  });

  // 3. Link each image to its own page, except images the author already put inside a link
  if (pageBySrc.size > 0) {
    let insideLink = false;
    out = out.replace(/<a\b[^>]*>|<\/a>|<img\b[^>]*>/gi, (tag) => {
      if (/^<a\b/i.test(tag)) insideLink = true;
      else if (/^<\/a/i.test(tag)) insideLink = false;
      else if (!insideLink) {
        const pageUrl = pageBySrc.get(tag.match(/\bsrc="([^"]*)"/i)?.[1]);
        if (pageUrl) return `<a class="mw-image-link" href="${escapeHtml(pageUrl)}">${tag}</a>`;
      }
      return tag;
    });
  }

  return out;
}

/** [text](/db/) in a body means a path in this site, so it gets the base path. Paths that already have it stay as they are. */
function prefixSitePaths(html, basePrefix) {
  return html.replace(/(<a\b[^>]*?\shref=")(\/(?!\/)[^"]*)/g, (full, head, sitePath) =>
    `${head}${`${sitePath}/`.startsWith(`${basePrefix}/`) ? '' : basePrefix}${withTrailingSlash(sitePath)}`
  );
}

/** Store where an image came from: a URL becomes a link, other text is shown as written. */
function setMediaSource(rec, rawSource, contextLabel, warnings) {
  const value = String(rawSource).trim();
  const safeUrl = sanitizeHref(value);
  if (safeUrl) rec.source = safeUrl;
  else if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(value)) {
    warnings.push(`[WARN] ${contextLabel} has rejected unsafe source URL "${value}".`);
  } else rec.source_text = value;
}

/** `page_tabs` in meta.yaml -> [{ label, id, current }]. Empty unless at least one tab opens another page. */
function resolvePageTabs(entity, entityMap, formerIds, warnings) {
  if (!entity.page_tabs) return [];
  if (!Array.isArray(entity.page_tabs)) {
    warnings.push(`[WARN] Entity "${entity.id}": page_tabs must be a list; ignored.`);
    return [];
  }
  const tabs = [];
  for (const raw of entity.page_tabs) {
    const wanted = String(raw?.page ?? '').trim();
    const target = entityMap.get(wanted) || entityMap.get(formerIds.get(wanted));
    if (!target) {
      warnings.push(`[WARN] Entity "${entity.id}": page_tabs page "${wanted}" does not exist; the tab is left out.`);
      continue;
    }
    tabs.push({ label: String(raw.label ?? '').trim() || target.name, id: target.id, current: target.id === entity.id });
  }
  return tabs.some((t) => !t.current) ? tabs : [];
}

/**
 * Generate MediaWiki-style heading anchors from heading text, appending _2, _3 on duplicates.
 */
function makeHeadingAnchor(plainText, usedAnchors) {
  let slug = decodeBasicEntities(plainText)
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[<>"'#?&%\\/\u0000-\u001f\u007f]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) slug = 'section';
  let candidate = slug;
  let suffix = 2;
  while (usedAnchors.has(candidate)) {
    candidate = `${slug}_${suffix}`;
    suffix += 1;
  }
  usedAnchors.add(candidate);
  return candidate;
}

function addHeadingIdsAndExtractToc(htmlStr, sectionRules = []) {
  const toc = [];
  const usedAnchors = new Set();
  const out = htmlStr.replace(/<(h[23])>([\s\S]*?)<\/\1>/gi, (full, tag, inner) => {
    // Strip compiler footnotes/inline labels from plain text used for TOC and anchor ID
    const withoutSups = inner.replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '');
    const plainText = decodeBasicEntities(withoutSups.replace(/<[^>]+>/g, '').trim());
    const id = makeHeadingAnchor(plainText, usedAnchors);
    const matchedRules = matchSectionLabels(plainText, sectionRules);
    toc.push({ id, level: Number(tag.slice(1)), text: plainText || id });

    const badges = matchedRules
      .filter((r) => r.tone !== 'hidden')
      .map((r) => {
        const innerText = escapeHtml(r.text);
        if (r.link_href) {
          return ` <a class="mw-label mw-section-label mw-tone-${r.tone}" href="${escapeHtml(r.link_href)}"${r.link_external ? ' rel="noopener noreferrer"' : ''}>${innerText}</a>`;
        }
        return ` <span class="mw-label mw-section-label mw-tone-${r.tone}">${innerText}</span>`;
      })
      .join('');

    return `<${tag} id="${escapeHtml(id)}">${inner}${badges}</${tag}>`;
  });
  return { html: out, toc };
}

function applyAutoLinks(htmlStr, selfId, autoTerms, preLinkedIds, basePrefix, stubsPageEnabled, sectionRules, fallbackMarker) {
  const linkedTargets = new Set(preLinkedIds);
  const referencedIds = new Set(preLinkedIds);

  const validTerms = autoTerms.filter((t) => t.target_id !== selfId);
  if (validTerms.length === 0) {
    return { html: htmlStr, referencedIds: Array.from(referencedIds).sort() };
  }

  const pattern = new RegExp(validTerms.map((t) => escapeRegex(t.term)).join('|'), 'g');
  const termMap = new Map(validTerms.map((t) => [t.term, t]));

  const tokens = htmlStr.split(/(<[^>]+>)/g);
  const skipTags = new Set(['h1', 'h2', 'h3', 'h4', 'a', 'code', 'pre', 'sup', 'rt', 'rp']);
  let skipDepth = 0;
  let inNoAutoLinkSection = false;
  let noAutoLinkLevel = 0;
  let capturingHeadingLevel = 0;
  let headingBuf = '';

  const result = tokens.map((tok) => {
    if (!tok) return '';
    if (tok.startsWith('<')) {
      const openMatch = tok.match(/^<([a-zA-Z0-9]+)(?:\s|>|\/)/);
      const closeMatch = tok.match(/^<\/([a-zA-Z0-9]+)\s*>/);
      if (openMatch && !tok.endsWith('/>')) {
        const tag = openMatch[1].toLowerCase();
        if (skipTags.has(tag)) skipDepth += 1;
        if (tag === 'h2' || tag === 'h3') {
          capturingHeadingLevel = Number(tag.slice(1));
          headingBuf = '';
        }
      } else if (closeMatch) {
        const tag = closeMatch[1].toLowerCase();
        if (skipTags.has(tag)) skipDepth = Math.max(0, skipDepth - 1);
        if ((tag === 'h2' || tag === 'h3') && capturingHeadingLevel === Number(tag.slice(1))) {
          const lvl = capturingHeadingLevel;
          const matched = matchSectionLabels(headingBuf, sectionRules);
          const blocksAutoLink = matched.some((r) => r.autolink === false);
          if (blocksAutoLink) {
            inNoAutoLinkSection = true;
            noAutoLinkLevel = lvl;
          } else if (inNoAutoLinkSection && lvl <= noAutoLinkLevel) {
            inNoAutoLinkSection = false;
            noAutoLinkLevel = 0;
          }
          capturingHeadingLevel = 0;
          headingBuf = '';
        }
      }
      return tok;
    }

    if (capturingHeadingLevel > 0) headingBuf += tok;
    if (skipDepth > 0 || inNoAutoLinkSection) return tok;

    return tok.replace(pattern, (word) => {
      const info = termMap.get(word);
      if (!info) return word;
      if (linkedTargets.has(info.target_id)) return word;
      linkedTargets.add(info.target_id);
      referencedIds.add(info.target_id);

      if (info.is_stub) {
        return renderStubMarkup(word, info.target_id, info.note, basePrefix, stubsPageEnabled) + fallbackMarker.render(info.terms).html;
      }
      const cls = info.has_article ? 'wiki-link' : 'wiki-link db-only-link';
      return `<a class="${cls}" href="${basePrefix}/wiki/${info.target_id}/">${word}</a>`;
    });
  });

  return { html: result.join(''), referencedIds: Array.from(referencedIds).sort() };
}

/**
 * Build default sidebar groups respecting siteConfig.pages.
 */
function buildDefaultNavigation(config, basePrefix, messages) {
  const repoUrl = config.repositoryUrl;
  const branch = config.repositoryBranch;
  const stubNs = messages['namespace.stub'].text;
  const openIssuesLabel = messages['open_issues.title'].text;
  const navItems = [{ label: messages['main.title'].text, href: `${basePrefix}/`, external: false }];

  if (config.pages.database) {
    navItems.push({ label: messages['database.title'].text, href: `${basePrefix}/db/`, external: false });
  }
  if (config.pages.categories) {
    navItems.push({ label: messages['categories.title'].text, href: `${basePrefix}/categories/`, external: false });
  }
  if (config.pages.stubs) {
    navItems.push({ label: `${stubNs}（赤リンク）`, href: `${basePrefix}/stubs/`, external: false });
  }
  if (config.pages.media) {
    navItems.push({ label: messages['media.title'].text, href: `${basePrefix}/media/`, external: false });
  }
  if (config.pages.labels) {
    navItems.push({ label: 'ラベル見本', href: `${basePrefix}/labels/`, external: false });
  }
  if (config.pages.recent) {
    navItems.push({ label: messages['recent.title'].text, href: `${basePrefix}/recent/`, external: false });
  }
  if (config.pages.openIssues) {
    navItems.push({ label: openIssuesLabel, href: `${basePrefix}/open-issues/`, external: false });
  }

  const machineItems = [
    { label: 'llms.txt（全体索引）', href: `${basePrefix}/llms.txt`, external: false },
    { label: 'entities.json', href: `${basePrefix}/entities.json`, external: false },
    { label: 'カテゴリ所属レポート', href: `${basePrefix}/category-report.md`, external: false },
    { label: 'メディア一覧レポート', href: `${basePrefix}/media-report.md`, external: false },
    { label: 'LLM向けまとめ (all-main.md)', href: `${basePrefix}/bundles/all-main.md`, external: false },
  ];
  if (config.pages.rss) {
    machineItems.push({ label: 'RSS フィード', href: `${basePrefix}/rss.xml`, external: false });
  }

  const groups = [
    { title: '案内', items: navItems },
    { title: '機械可読・AI向け', items: machineItems },
  ];

  if (repoUrl) {
    groups.push({
      title: '編集・プロジェクト',
      items: [
        { label: 'GitHubリポジトリ', href: repoUrl, external: true },
        { label: 'LLM・編集者向け規範', href: `${repoUrl}/blob/${branch}/guides/CONTRIBUTING_FOR_LLM.md`, external: true },
        { label: '権利・ライセンス方針', href: `${repoUrl}/blob/${branch}/LICENSE-CONTENT.md`, external: true },
      ],
    });
  }

  return groups;
}

function createInternalPathValidator({ config, entityMap, categoryMap, authorProfiles, warnings }) {
  const activeAuthorIds = new Set(authorProfiles.filter((a) => a.has_profile_page).map((a) => a.id));

  return function validateInternalPath(rawPath, label) {
    const clean = String(rawPath).trim();
    const [pathOnly] = clean.split(/[?#]/);
    const normalized = pathOnly.endsWith('/') && pathOnly.length > 1 ? pathOnly.slice(0, -1) : pathOnly;

    if (normalized === '/' || normalized === '') return;
    if (normalized === '/db') {
      if (!config.pages.database) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.database is false.`);
      }
      return;
    }
    if (normalized === '/categories') {
      if (!config.pages.categories) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.categories is false.`);
      }
      return;
    }
    if (normalized.startsWith('/categories/')) {
      const cid = normalized.slice('/categories/'.length);
      if (!config.pages.categories) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.categories is false.`);
      } else if (!categoryMap.has(cid)) {
        warnings.push(`[WARN] ${label} links to unknown category "${cid}".`);
      }
      return;
    }
    if (normalized === '/stubs') {
      if (!config.pages.stubs) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.stubs is false.`);
      }
      return;
    }
    if (normalized === '/media') {
      if (!config.pages.media) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.media is false.`);
      }
      return;
    }
    if (normalized === '/labels') {
      if (!config.pages.labels) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.labels is false.`);
      }
      return;
    }
    if (normalized === '/open-issues') {
      if (!config.pages.openIssues) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.openIssues is false.`);
      }
      return;
    }
    if (normalized === '/recent') {
      if (!config.pages.recent) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.recent is false.`);
      }
      return;
    }
    if (normalized === '/rss.xml') {
      if (!config.pages.rss) {
        warnings.push(`[WARN] ${label} links to "${clean}", but pages.rss is false.`);
      }
      return;
    }
    if (normalized.startsWith('/wiki/')) {
      const eid = normalized.slice('/wiki/'.length);
      if (!entityMap.has(eid)) {
        warnings.push(`[WARN] ${label} links to unknown entity "${eid}".`);
      }
      return;
    }
    if (normalized.startsWith('/authors/')) {
      const aid = normalized.slice('/authors/'.length);
      if (!activeAuthorIds.has(aid)) {
        warnings.push(`[WARN] ${label} links to unavailable author page "${aid}".`);
      }
      return;
    }
    if (
      normalized === '/llms.txt' ||
      normalized === '/entities.json' ||
      normalized === '/category-report.md' ||
      normalized === '/media-report.md' ||
      normalized === '/robots.txt' ||
      normalized.startsWith('/bundles/')
    ) {
      return;
    }
    if (normalized.startsWith('/api/wiki/') && normalized.endsWith('.json')) {
      const eid = normalized.slice('/api/wiki/'.length, -5);
      if (!entityMap.has(eid)) {
        warnings.push(`[WARN] ${label} links to unknown API entity "${eid}".`);
      }
      return;
    }
    const candidatePublic = path.join(PUBLIC_DIR, normalized.replace(/^\/+/, ''));
    if (fs.existsSync(candidatePublic)) return;

    warnings.push(`[WARN] ${label} points to unresolved internal path "${clean}".`);
  };
}

/**
 * Parse optional data/navigation.yaml and validate internal/external links.
 */
function resolveNavigation({ config, basePrefix, messages, validateInternalPath, warnings }) {
  const navPath = path.join(DATA_DIR, 'navigation.yaml');
  const rawText = readTextIfExists(navPath);
  if (!rawText) {
    return buildDefaultNavigation(config, basePrefix, messages);
  }

  const parsed = loadYamlSafe(rawText, 'data/navigation.yaml');
  if (parsed.footer && !parsed.sidebar) return buildDefaultNavigation(config, basePrefix, messages);
  const rawGroups = Array.isArray(parsed.sidebar) ? parsed.sidebar : [];
  if (rawGroups.length === 0) {
    warnings.push('[WARN] data/navigation.yaml has no sidebar groups; falling back to default sidebar.');
    return buildDefaultNavigation(config, basePrefix, messages);
  }

  const resolvedGroups = [];
  for (const grp of rawGroups) {
    if (!grp || typeof grp !== 'object') continue;
    const title = String(grp.title || '').trim();
    const rawItems = Array.isArray(grp.items) ? grp.items : [];
    const items = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const label = String(item.label || '').trim();
      if (!label) continue;

      if (item.url !== undefined && item.url !== null && String(item.url).trim()) {
        const safeUrl = sanitizeHref(item.url);
        if (!safeUrl) {
          warnings.push(`[WARN] data/navigation.yaml item "${label}" has rejected unsafe url "${item.url}".`);
          continue;
        }
        items.push({ label, href: safeUrl, external: /^https?:\/\//i.test(safeUrl) });
      } else if (item.path !== undefined && item.path !== null && String(item.path).trim()) {
        let p = String(item.path).trim();
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p) || p.startsWith('//')) {
          warnings.push(`[WARN] data/navigation.yaml item "${label}" uses non-internal path "${p}" (use "url" for external links).`);
          continue;
        }
        if (!p.startsWith('/')) p = `/${p}`;
        validateInternalPath(p, `data/navigation.yaml item "${label}"`);
        items.push({ label, href: `${basePrefix}${withTrailingSlash(p)}`, external: false });
      } else {
        warnings.push(`[WARN] data/navigation.yaml item "${label}" is missing "path" or "url".`);
      }
    }
    if (items.length > 0) {
      resolvedGroups.push({ title, items });
    }
  }

  return resolvedGroups.length > 0 ? resolvedGroups : buildDefaultNavigation(config, basePrefix, messages);
}

function normalizeSortDate(rawDate) {
  const s = String(rawDate || '').trim();
  if (!s) return '0000-00-00';
  return s;
}

function writeGitHubStepSummary({ summaryPath, entities, warnings, openIssues, labelsConfig }) {
  if (!summaryPath) return;
  const listedKeywords = (labelsConfig?.inline || [])
    .filter((r) => r.list)
    .map((r) => `\`[${r.keyword}]\``);
  const inlineLabelHeading =
    listedKeywords.length > 0
      ? `Listed inline labels (${listedKeywords.join(' / ')})`
      : 'Listed inline labels';

  const lines = [
    '## Worldbuilding Wiki Kit — Build Summary',
    '',
    `- **Entities**: ${entities.length} (Articles: ${entities.filter((e) => e.body_kind === 'article').length}, Factsheets: ${entities.filter((e) => e.body_kind === 'factsheet').length}, DB-only: ${entities.filter((e) => e.body_kind === 'none').length})`,
    `- **Warnings**: ${warnings.length}`,
    `- **${inlineLabelHeading}**: ${openIssues.length}`,
    '',
  ];
  if (warnings.length > 0) {
    lines.push('### Warnings', '');
    for (const w of warnings) lines.push(`- \`${w}\``);
    lines.push('');
  }
  if (openIssues.length > 0) {
    lines.push(`### ${inlineLabelHeading}`, '', '| Entity | Kind | Detail |', '| :--- | :--- | :--- |');
    for (const oi of openIssues.slice(0, 100)) {
      lines.push(`| ${oi.entity_name} (\`${oi.entity_id}\`) | ${oi.kind} | ${String(oi.detail).replace(/\|/g, '\\|')} |`);
    }
    if (openIssues.length > 100) {
      lines.push('', `_...and ${openIssues.length - 100} more items._`);
    }
    lines.push('');
  }
  try {
    fs.appendFileSync(summaryPath, lines.join('\n') + '\n', 'utf-8');
  } catch (err) {
    console.warn(`[WARN] Failed to write GITHUB_STEP_SUMMARY: ${err.message}`);
  }
}

async function main() {
  const strictMode = process.argv.includes('--strict');
  const warnings = [];
  const errors = [];

  const rawSiteConfig = await loadSiteConfig(ROOT);
  validateSiteConfig(rawSiteConfig, warnings);
  const config = getNormalizedSiteConfig(rawSiteConfig);
  const { siteOrigin, basePrefix, absoluteBase } = resolveSitePaths(config);
  const stubsPageEnabled = Boolean(config.pages.stubs);
  const allowWikimediaCommons = Boolean(config.media.allowWikimediaCommons);

  // 0. Discover, inspect (including SVG safety), and copy local images (data/ -> public/media/)
  const mediaRegistry = collectAndCopyMedia({
    dataDir: DATA_DIR,
    entitiesDir: ENTITIES_DIR,
    publicDir: PUBLIC_DIR,
    generatedDir: GEN_DIR,
    basePrefix,
    warnings,
    imagePages: Boolean(config.pages.images),
  });

  // Load optional shared media credits: data/media.yaml
  const sharedMediaMetaRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'media.yaml')), 'data/media.yaml');
  const sharedMediaMetaList = Array.isArray(sharedMediaMetaRaw.media) ? sharedMediaMetaRaw.media : [];
  for (const m of sharedMediaMetaList) {
    if (!m || !m.file) continue;
    const rec = mediaRegistry.resolveLocalMedia(`/media/${String(m.file).replace(/^\/?(?:media\/)?/, '')}`, null, 'data/media.yaml');
    if (!rec) continue;
    if (m.title) rec.title = String(m.title);
    if (m.uploader) rec.uploader = String(m.uploader);
    if (m.author) rec.author = String(m.author);
    if (m.license) rec.license = String(m.license);
    if (m.description) rec.description = String(m.description);
    if (m.source) setMediaSource(rec, m.source, `data/media.yaml entry "${m.file}"`, warnings);
  }

  // 1. Authors registry + optional self-submitted profiles
  const authorsRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'authors.yaml')), 'data/authors.yaml');
  const authorsBase = Array.isArray(authorsRaw.authors) ? authorsRaw.authors : [];

  const profileDocs = new Map();
  if (fs.existsSync(PROFILES_DIR)) {
    for (const fname of fs.readdirSync(PROFILES_DIR).sort()) {
      if (!fname.endsWith('.md')) continue;
      const idFromName = fname.slice(0, -3);
      const relLabel = `data/profiles/${fname}`;
      const raw = readTextIfExists(path.join(PROFILES_DIR, fname));
      const { meta, body } = parseFrontmatter(raw, relLabel);
      const pid = meta.id || idFromName;
      let html = '';
      if (body) {
        const pPlaceholders = [];
        const withCommons = resolveCommonsImagesInMarkdown(body, allowWikimediaCommons, pPlaceholders);
        const sanitized = renderMarkdownSanitized(withCommons, relLabel, warnings);
        const withLocal = resolveLocalImagesAndFigures(sanitized, null, mediaRegistry, relLabel);
        html = restorePlaceholders(withLocal, pPlaceholders);
      }
      profileDocs.set(pid, { meta, body, html });
    }
  }

  const authorsById = new Map();
  for (const a of authorsBase) {
    if (!a || !a.id) continue;
    authorsById.set(a.id, { ...a });
  }
  for (const [pid, pdoc] of profileDocs.entries()) {
    if (!authorsById.has(pid)) {
      authorsById.set(pid, {
        id: pid,
        display_name: pdoc.meta.display_name || pid,
        former_names: pdoc.meta.former_names || [],
        role: pdoc.meta.role || '',
      });
    }
  }

  const profileMode = config.profileMode;
  const authors = Array.from(authorsById.values()).map((a) => {
    const pdoc = profileDocs.get(a.id) || null;
    const hasProfilePage =
      profileMode === 'all'
        ? a.public_profile !== false
        : Boolean(pdoc) || a.public_profile === true;

    const matchKeys = new Set(
      [a.id, a.display_name, ...(a.former_names || []), ...(a.match_names || [])]
        .filter(Boolean)
        .map((s) => String(s))
    );

    const rawLinks = Array.isArray(pdoc?.meta?.links)
      ? pdoc.meta.links
      : Array.isArray(a.links)
        ? a.links
        : [];
    const safeLinks = rawLinks
      .map((lk) => {
        const safe = sanitizeHref(lk?.url);
        if (!safe) {
          warnings.push(`[WARN] Author "${a.id}" has rejected unsafe link URL: "${lk?.url || ''}"`);
          return null;
        }
        return { label: lk.label || safe, url: safe };
      })
      .filter(Boolean);

    return {
      ...a,
      display_name: pdoc?.meta?.display_name || a.display_name || a.id,
      role: pdoc?.meta?.role || a.role || '',
      namespace_label: pdoc?.meta?.namespace_label || a.namespace_label || null,
      links: safeLinks,
      has_profile_page: hasProfilePage,
      profile_md: pdoc?.body || '',
      profile_html: pdoc?.html || '',
      profile_meta: pdoc?.meta || null,
      match_keys: Array.from(matchKeys),
    };
  });

  // 1b. Interwiki prefixes
  const interwikiRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'interwiki.yaml')), 'data/interwiki.yaml');
  const interwikiPrefixes =
    interwikiRaw && typeof interwikiRaw.prefixes === 'object' && interwikiRaw.prefixes
      ? interwikiRaw.prefixes
      : {};

  // 1c. Page namespaces (optional)
  const namespacesRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'namespaces.yaml')), 'data/namespaces.yaml');
  const namespaces = parseNamespaces(namespacesRaw, interwikiPrefixes, warnings, config.siteName);

  // 2. Stubs
  const stubsRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'stubs.yaml')), 'data/stubs.yaml');
  const stubs = (Array.isArray(stubsRaw.stubs) ? stubsRaw.stubs : []).map((rawStub, idx) => {
    const s = { ...rawStub, mentioned_in: [] };
    const lbl = `data/stubs.yaml stubs[${idx}]`;
    coerceStringField(s, 'id', lbl, warnings);
    coerceStringField(s, 'name', lbl, warnings);
    coerceStringArrayField(s, 'aliases', lbl, warnings);
    return s;
  });
  const stubMap = new Map(stubs.map((s) => [s.id, s]));

  // 3. Categories
  const categoriesMd = readTextIfExists(path.join(DATA_DIR, 'categories.md'));
  const { categories, rootIds: categoryRootIds } = parseCategoriesMarkdown(categoriesMd, warnings);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // 4. Entities
  const entities = [];
  const seenEntityIds = new Set();

  if (fs.existsSync(ENTITIES_DIR)) {
    const folders = fs
      .readdirSync(ENTITIES_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    for (const folderName of folders) {
      const folderPath = path.join(ENTITIES_DIR, folderName);
      const metaRel = `data/entities/${folderName}/meta.yaml`;
      const metaText = readTextIfExists(path.join(folderPath, 'meta.yaml'));
      if (!metaText) {
        warnings.push(`[WARN] Skipping folder without meta.yaml: data/entities/${folderName}`);
        continue;
      }

      const meta = loadYamlSafe(metaText, metaRel);
      coerceStringField(meta, 'id', metaRel, warnings);
      coerceStringField(meta, 'code', metaRel, warnings);
      coerceStringField(meta, 'name', metaRel, warnings);
      coerceStringField(meta, 'sort_key', metaRel, warnings);
      coerceStringField(meta, 'type', metaRel, warnings);
      coerceStringField(meta, 'region', metaRel, warnings);
      coerceStringField(meta, 'era', metaRel, warnings);
      coerceStringField(meta, 'status', metaRel, warnings);
      coerceStringField(meta, 'activity_status', metaRel, warnings);
      coerceStringField(meta, 'canon_level', metaRel, warnings);
      coerceStringArrayField(meta, 'aliases', metaRel, warnings);
      coerceStringArrayField(meta, 'deprecated_aliases', metaRel, warnings);
      coerceStringArrayField(meta, 'former_ids', metaRel, warnings);
      coerceStringArrayField(meta, 'categories', metaRel, warnings);
      coerceStringArrayField(meta, 'labels', metaRel, warnings);

      if (!meta.id || !meta.name) {
        errors.push(`[ERROR] ${metaRel} requires "id" and "name".`);
        continue;
      }
      if (meta.id !== folderName) {
        warnings.push(`[WARN] Folder name "${folderName}" does not match meta.yaml id "${meta.id}" (${metaRel}).`);
      }
      if (seenEntityIds.has(meta.id)) {
        errors.push(`[ERROR] Duplicate entity id "${meta.id}" in folder "${folderName}".`);
        continue;
      }
      seenEntityIds.add(meta.id);

      const bodyRel = `data/entities/${folderName}/body.md`;
      const bodyRawText = readTextIfExists(path.join(folderPath, 'body.md'));
      const { meta: bodyMeta, body: bodyMd } = parseFrontmatter(bodyRawText, bodyRel);

      const aiRel = `data/entities/${folderName}/ai_summary.md`;
      const aiRawText = readTextIfExists(path.join(folderPath, 'ai_summary.md'));
      const { meta: aiMeta, body: aiBody } = parseFrontmatter(aiRawText, aiRel);
      const aiHtml = aiBody ? renderMarkdownSanitized(aiBody, aiRel, warnings) : '';

      const addenda = Array.isArray(meta.addenda) ? meta.addenda : [];
      const contributors = Array.isArray(meta.contributors) ? meta.contributors : [];
      const rawEditHistory = Array.isArray(meta.edit_history) ? meta.edit_history : [];

      const editHistory = rawEditHistory.map((h) => {
        const entry = { ...h };
        if (entry.interwiki && entry.source_title && interwikiPrefixes[entry.interwiki]) {
          if (!entry.source_wiki) entry.source_wiki = interwikiPrefixes[entry.interwiki].name || entry.interwiki;
          if (!entry.source_url) {
            entry.source_url = resolveInterwikiUrl(entry.interwiki, entry.source_title, interwikiPrefixes);
          }
          if (!entry.source_permalink && entry.source_revision_id) {
            entry.source_permalink = resolveInterwikiUrl(
              entry.interwiki,
              entry.source_title,
              interwikiPrefixes,
              entry.source_revision_id
            );
          }
        }
        if (entry.source_url) entry.source_url = sanitizeHref(entry.source_url);
        if (entry.source_permalink) entry.source_permalink = sanitizeHref(entry.source_permalink);
        if (entry.license_url) entry.license_url = sanitizeHref(entry.license_url);
        if (Array.isArray(entry.original_contributors)) {
          entry.original_contributors = entry.original_contributors.map((oc) => ({
            ...oc,
            user_url: sanitizeHref(
              oc.user_url ||
                (entry.interwiki ? resolveInterwikiUserUrl(entry.interwiki, oc.name, interwikiPrefixes) : null)
            ),
          }));
        }
        return entry;
      });

      if (meta.import_meta && !editHistory.some((h) => h.kind === 'import')) {
        const im = meta.import_meta;
        editHistory.push({
          date: im.retrieved_at || '',
          editor: im.forked_by || '',
          kind: 'import',
          summary: im.modification_note || '外部Wikiからの引用・改変',
          source_wiki: im.source_wiki || '',
          source_url: sanitizeHref(im.source_url) || '',
          source_revision_id: im.source_revision_id || null,
          source_revision_timestamp: im.source_revision_timestamp || null,
          source_permalink: sanitizeHref(im.source_permalink) || null,
          source_license: im.source_license || im.license || '',
          license: im.license || '',
          license_url: sanitizeHref(im.license_url) || '',
          needs_license_review: Boolean(im.needs_license_review),
          original_contributors: Array.isArray(im.original_contributors) ? im.original_contributors : [],
          quoted_body: im.quoted_body || null,
        });
      }

      const historyDates = editHistory.map((h) => String(h.date || '').trim()).filter(Boolean).sort();
      const lastMajorEdit = historyDates.length > 0 ? historyDates[historyDates.length - 1] : null;

      const provenance = meta.provenance
        ? {
            ...meta.provenance,
            source_channel_url: sanitizeHref(meta.provenance.source_channel_url),
          }
        : null;

      const deprecatedNotes = Array.isArray(meta.deprecated_notes) ? meta.deprecated_notes : [];
      const ideas = Array.isArray(meta.ideas) ? meta.ideas : [];

      const pop = meta.population;
      const area = meta.area_km2;
      const density =
        typeof pop === 'number' && typeof area === 'number' && area > 0
          ? Math.round((pop / area) * 10) / 10
          : null;

      // Removed legacy status === '正史確定' -> 'canonical' heuristic; use labels / canon_level explicitly.
      const canonLevel = meta.canon_level ? String(meta.canon_level).trim() : null;
      const bodyKind = bodyMd ? bodyMeta.body_kind || 'article' : 'none';

      entities.push({
        ...meta,
        provenance,
        canon_level: canonLevel,
        labels: Array.isArray(meta.labels) ? meta.labels : [],
        resolved_labels: [],
        autolink_allowed: true,
        export_mode: 'main',
        infobox_rows: [],
        body_kind: bodyKind,
        is_content: true, // false in a namespace with `content: false`
        aliases: Array.isArray(meta.aliases) ? meta.aliases : [],
        deprecated_aliases: Array.isArray(meta.deprecated_aliases) ? meta.deprecated_aliases : [],
        categories: Array.isArray(meta.categories) ? meta.categories : [],
        addenda,
        contributors,
        edit_history: editHistory,
        last_major_edit: lastMajorEdit,
        deprecated_notes: deprecatedNotes,
        ideas,
        media: Array.isArray(meta.media) ? meta.media : [],
        marks: Array.isArray(meta.marks) ? meta.marks : [],
        resolved_marks: [],
        body_sha256: null,
        infobox_images: Array.isArray(meta.infobox_images) ? meta.infobox_images : [],
        infobox_images_resolved: [],
        used_media_ids: [],
        folder_name: folderName,
        has_article: Boolean(bodyMd),
        is_completed_article: Boolean(bodyMd) && bodyKind === 'article',
        body_meta: bodyMeta,
        body_md: bodyMd,
        body_html: '',
        toc: [],
        footnotes: [],
        review_items: [],
        ai_summary_meta: aiMeta,
        ai_summary_md: aiBody,
        ai_summary_html: aiHtml,
        density_per_km2: density,
        sub_articles: [],
        body_backlinks: [],
        addenda_mentions: [],
        backlinks: [],
        references: [],
        navboxes: [],
      });
    }
  }

  if (errors.length > 0) {
    for (const err of errors) console.error(err);
    process.exit(1);
  }

  for (const e of entities) applyNamespaceToEntity(e, namespaces, warnings);

  const licensesRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'licenses.yaml')), 'data/licenses.yaml');
  const licenseConfig = parseLicenses(licensesRaw, config, warnings);
  const { defaultLicense } = licenseConfig;
  for (const e of entities) e.resolved_license = resolveEntityLicense(e, licenseConfig, warnings);
  const entityMap = new Map(entities.map((e) => [e.id, e]));

  // 4b. Old ids: links and URLs that use them lead to the page of today
  const formerIds = new Map(); // old id -> id of today
  for (const e of entities) {
    for (const old of Array.isArray(e.former_ids) ? e.former_ids : []) {
      if (!/^[^\s/?#%[\]]+$/.test(old)) warnings.push(`[WARN] Entity "${e.id}": former_ids "${old}" cannot be used in a URL; ignored.`);
      else if (entityMap.has(old)) warnings.push(`[WARN] Entity "${e.id}": former_ids "${old}" is the id of a page today; ignored.`);
      else if (formerIds.has(old)) warnings.push(`[WARN] former_ids "${old}" is in both "${formerIds.get(old)}" and "${e.id}"; the first one is used.`);
      else formerIds.set(old, e.id);
    }
  }
  fs.writeFileSync(
    path.join(GEN_DIR, 'redirects.json'),
    JSON.stringify(Object.fromEntries(Array.from(formerIds, ([old, id]) => [`/wiki/${old}`, `${basePrefix}/wiki/${id}/`])), null, 2),
    'utf-8'
  );

  // 4c. Tabs under the title that switch between pages about the same subject. An entry without a page to open is left out
  for (const e of entities) e.page_tabs = resolvePageTabs(e, entityMap, formerIds, warnings);

  // 5. Parent-child & category memberships
  const uncategorizedEntities = [];
  for (const e of entities) {
    if (e.parent_id) {
      if (entityMap.has(e.parent_id)) {
        entityMap.get(e.parent_id).sub_articles.push({
          id: e.id,
          name: e.name,
          section_slot: e.section_slot || '',
        });
      } else {
        warnings.push(`[WARN] Entity "${e.id}" references undefined parent_id "${e.parent_id}".`);
      }
    }

    let validCatCount = 0;
    for (const catId of e.categories) {
      const cat = categoryMap.get(catId);
      if (!cat) {
        warnings.push(`[WARN] Entity "${e.id}" references undefined category "${catId}".`);
        continue;
      }
      cat.entities.push({
        id: e.id,
        name: e.name,
        has_article: e.has_article,
        body_kind: e.body_kind,
        type: e.type || '',
      });
      validCatCount += 1;
    }
    if (validCatCount === 0 && e.is_content) {
      uncategorizedEntities.push({ id: e.id, name: e.name });
    }
  }

  for (const cat of categories) {
    if (cat.main_entity_id) {
      const mainEnt = entityMap.get(cat.main_entity_id);
      if (mainEnt) {
        cat.main_entity = { id: mainEnt.id, name: mainEnt.name, has_article: mainEnt.has_article };
      } else {
        warnings.push(`[WARN] Category "${cat.id}" main entity "${cat.main_entity_id}" not found.`);
      }
    }
  }

  // 5b. Shared internal path validator, messages (data/messages.yaml), labels (data/labels.yaml),
  //     fixed vocabularies (data/vocabularies.yaml), and per-type infobox config (data/infobox.yaml)
  const validateInternalPath = createInternalPathValidator({
    config,
    entityMap,
    categoryMap,
    authorProfiles: authors,
    warnings,
  });

  const messagesRaw = loadYamlSafe(
    readTextIfExists(path.join(DATA_DIR, 'messages.yaml')),
    'data/messages.yaml'
  );
  const messages = parseMessages({
    rawObj: messagesRaw,
    config,
    basePrefix,
    validateInternalPath,
    warnings,
  });

  const labelsPath = path.join(DATA_DIR, 'labels.yaml');
  const hasLabelsFile = fs.existsSync(labelsPath);
  const labelsRaw = loadYamlSafe(readTextIfExists(labelsPath), 'data/labels.yaml');
  const labelsConfig = parseLabels({
    rawObj: labelsRaw,
    hasFile: hasLabelsFile,
    basePrefix,
    validateInternalPath,
    warnings,
  });

  for (const e of entities) {
    const resolved = resolveEntityPageLabels(e, labelsConfig, warnings);
    e.resolved_labels = resolved.resolved_labels;
    e.autolink_allowed = resolved.autolink_allowed;
    e.export_mode = resolved.export_mode;
  }

  const vocabRaw = loadYamlSafe(
    readTextIfExists(path.join(DATA_DIR, 'vocabularies.yaml')),
    'data/vocabularies.yaml'
  );
  const vocabularies = parseVocabularies(vocabRaw);
  validateVocabularies(entities, vocabularies, warnings);

  const infoboxPath = path.join(DATA_DIR, 'infobox.yaml');
  const hasInfoboxFile = fs.existsSync(infoboxPath);
  const infoboxRaw = loadYamlSafe(readTextIfExists(infoboxPath), 'data/infobox.yaml');
  const infoboxConfig = parseInfoboxConfig(infoboxRaw, hasInfoboxFile, warnings);
  for (const e of entities) {
    e.infobox_rows = buildEntityInfoboxRows(e, infoboxConfig);
  }

  // 6. Link dictionaries
  // - U5 boundary fix: stubs whose id matches ANY existing entity (even explicit_only / autolink:false / disabled)
  //   are excluded from BOTH explicit and auto links, with warning.
  // - Ambiguous auto-link terms matching multiple entities (or multiple stubs) are withheld with warning
  //   instead of silently letting folder alphabetical order win.
  const explicitLookup = new Map();
  const entityCoveredTerms = new Map(); // term -> entity_id (for non-disabled entities)
  const autoCandidates = new Map();     // term -> Map<target_id, info>

  // Namespaced pages are reached by their full title only; their bare names and aliases stay free for articles
  const namespaceIndex = createNamespaceIndex(namespaces, entities);
  const linkTermsOf = (e) => (e.base_name ? [e.name] : [e.name, ...e.aliases]);

  function registerAutoCandidate(term, info) {
    if (!term) return;
    if (!autoCandidates.has(term)) autoCandidates.set(term, new Map());
    autoCandidates.get(term).set(info.target_id, info);
  }

  const linkInfos = new Map(
    entities.map((e) => [e.id, { target_id: e.id, has_article: e.has_article, is_stub: false, note: '' }])
  );
  const linkableEntities = entities.filter((e) => e.link_mode !== 'disabled');
  const coverTerm = (term, e) => {
    if (!term) return;
    if (!entityCoveredTerms.has(term)) entityCoveredTerms.set(term, e.id);
    if (!explicitLookup.has(term)) explicitLookup.set(term, linkInfos.get(e.id));
  };

  // [[X]] looks for ids, then page names, then aliases, so an alias never hides the page that is named X
  for (const e of linkableEntities) explicitLookup.set(e.id, linkInfos.get(e.id));
  for (const e of linkableEntities) coverTerm(e.name, e);
  for (const e of linkableEntities) {
    if (!e.base_name) e.aliases.forEach((alias) => coverTerm(alias, e));
  }
  for (const [old, id] of formerIds) if (!explicitLookup.has(old)) explicitLookup.set(old, linkInfos.get(id));
  warnSharedAliases(linkableEntities, warnings);

  for (const e of entities) {
    if ((e.link_mode || 'auto') !== 'auto' || e.autolink_allowed === false) continue;
    for (const term of linkTermsOf(e)) registerAutoCandidate(term, linkInfos.get(e.id));
  }

  const promotedStubIds = new Set();
  for (const s of stubs) {
    if (entityMap.has(s.id)) {
      promotedStubIds.add(s.id);
      warnings.push(
        `[WARN] Stub "${s.id}" (${s.name}) collides with existing entity "${s.id}" (entity takes priority; stub ignored for explicit and auto links; consider removing from stubs.yaml).`
      );
      continue;
    }

    const info = {
      target_id: s.id,
      has_article: false,
      is_stub: true,
      note: s.note || '',
      terms: [s.name, ...(s.aliases || [])].filter(Boolean),
    };

    if (!explicitLookup.has(s.id)) {
      explicitLookup.set(s.id, info);
    }

    for (const term of [s.name, ...(s.aliases || [])]) {
      if (!term) continue;
      if (entityCoveredTerms.has(term)) {
        const coveringEntityId = entityCoveredTerms.get(term);
        warnings.push(
          `[WARN] Stub term "${term}" (${s.id}) is already covered by entity "${coveringEntityId}" (entity takes priority; stub excluded from auto-links).`
        );
        continue;
      }
      if (!explicitLookup.has(term)) {
        explicitLookup.set(term, info);
      }
      registerAutoCandidate(term, info);
    }
  }

  const autoTerms = [];
  for (const [term, targetsMap] of autoCandidates.entries()) {
    if (targetsMap.size === 1) {
      const onlyInfo = Array.from(targetsMap.values())[0];
      autoTerms.push({ term, ...onlyInfo });
    } else if (targetsMap.size > 1) {
      const ids = Array.from(targetsMap.keys()).sort();
      warnings.push(
        `[WARN] Ambiguous auto-link term "${term}" matches multiple targets (${ids.join(', ')}); auto-linking withheld (use explicit [[id]] link).`
      );
    }
  }

  autoTerms.sort((a, b) => b.term.length - a.term.length);

  // 7. Convert Markdown, sanitize HTML, resolve footnotes/review tags/links, TOC, backlinks
  const openIssues = [];

  for (const e of entities) {
    if (e.has_article) {
      const placeholders = [];
      // Kit syntax shown inside code must stay as written, so code is hidden until Markdown is parsed
      const { md: maskedBody, unmask } = maskCode(e.body_md);
      const { md: withFootnotes, footnotes } = extractAndResolveFootnotes(maskedBody, e.id, warnings, placeholders);
      const { md: withInlineLabels, inlineItems } = extractInlineLabels(withFootnotes, labelsConfig, placeholders);
      const fallbackMarker = createFallbackMarker(namespaceIndex, e.id, basePrefix);
      const linkCtx = {
        selfId: e.id,
        lookupMap: explicitLookup,
        namespaceIndex,
        fallbackMarker,
        interwikiPrefixes,
        basePrefix,
        stubsPageEnabled,
        warnings,
        placeholders,
      };
      const { md: withExplicit, linkedIds: explicitLinkedIds } = resolveExplicitLinks(withInlineLabels, linkCtx);
      const withCommons = unmask(resolveCommonsImagesInMarkdown(withExplicit, allowWikimediaCommons, placeholders));

      const footnoteLinkedIds = new Set();
      for (const fn of footnotes) {
        const { md: fnMd, linkedIds } = resolveExplicitLinks(fn.text, linkCtx);
        const fnHtml = renderInlineMarkdownSanitized(unmask(fnMd), `Entity "${e.id}" footnote [^${fn.key}]`, warnings);
        fn.html = restorePlaceholders(fnHtml, placeholders);
        fn.text = unmask(fn.text);
        linkedIds.forEach((id) => footnoteLinkedIds.add(id));
      }

      const bodyCtx = `data/entities/${e.folder_name}/body.md`;
      const sanitizedHtml = prefixSitePaths(renderMarkdownSanitized(withCommons, bodyCtx, warnings), basePrefix);
      const withLocalMedia = resolveLocalImagesAndFigures(sanitizedHtml, e, mediaRegistry, bodyCtx);
      const restoredHtml = restorePlaceholders(withLocalMedia, placeholders);
      const { html: withIds, toc } = addHeadingIdsAndExtractToc(restoredHtml, labelsConfig.section);
      const { html: linkedHtml, referencedIds: bodyReferencedIds } = applyAutoLinks(
        withIds,
        e.id,
        autoTerms,
        explicitLinkedIds,
        basePrefix,
        stubsPageEnabled,
        labelsConfig.section,
        fallbackMarker
      );
      const referencedIds = Array.from(
        new Set([...bodyReferencedIds, ...footnoteLinkedIds, ...fallbackMarker.offeredIds])
      ).sort();

      e.body_html = linkedHtml;
      e.toc = toc;
      e.footnotes = footnotes;
      e.review_items = inlineItems.filter((ri) => ri.list);
      e.references = referencedIds;

      // Examples on help pages are not open issues or mentions
      for (const ri of e.is_content ? e.review_items : []) {
        openIssues.push({
          entity_id: e.id,
          entity_name: e.name,
          region: e.region || '',
          body_kind: e.body_kind,
          kind: ri.kind,
          detail: ri.detail,
          tone: ri.tone,
          anchor_id: ri.anchor_id,
        });
      }

      for (const refId of e.is_content ? referencedIds : []) {
        if (entityMap.has(refId)) {
          const target = entityMap.get(refId);
          if (!target.body_backlinks.some((b) => b.id === e.id)) {
            target.body_backlinks.push({ id: e.id, name: e.name });
          }
          if (!target.backlinks.some((b) => b.id === e.id)) {
            target.backlinks.push({ id: e.id, name: e.name });
          }
        } else if (stubMap.has(refId) && !promotedStubIds.has(refId)) {
          const st = stubMap.get(refId);
          if (!st.mentioned_in.some((m) => m.id === e.id)) {
            st.mentioned_in.push({ id: e.id, name: e.name });
          }
        }
      }
    }

    for (const add of e.addenda) {
      const txt = add.text || '';
      for (const other of entities) {
        if (other.id === e.id) continue;
        const termsToCheck = linkTermsOf(other).filter(Boolean);
        if (termsToCheck.some((t) => txt.includes(t))) {
          if (!other.addenda_mentions.some((b) => b.id === e.id)) {
            other.addenda_mentions.push({ id: e.id, name: e.name });
          }
          if (!other.backlinks.some((b) => b.id === e.id)) {
            other.backlinks.push({ id: e.id, name: e.name });
          }
        }
      }
      for (const st of stubs) {
        if (promotedStubIds.has(st.id)) continue;
        const termsToCheck = [st.name, ...(st.aliases || [])].filter(Boolean);
        if (termsToCheck.some((t) => txt.includes(t))) {
          if (!st.mentioned_in.some((m) => m.id === e.id)) {
            st.mentioned_in.push({ id: e.id, name: e.name });
          }
        }
      }
    }
  }

  // 7b. Navboxes. Links are written as in articles. They do not count as mentions, or every page in a box would list all others
  const navboxesRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'navboxes.yaml')), 'data/navboxes.yaml');
  for (const box of parseNavboxes(navboxesRaw, warnings)) {
    const label = `data/navboxes.yaml: ${box.title}`;
    const render = (selfId, sink) => {
      const linkedIds = new Set();
      const groups = box.groups.map((g) => {
        const placeholders = [];
        const { md, linkedIds: ids } = resolveExplicitLinks(g.links, {
          selfId,
          lookupMap: explicitLookup,
          namespaceIndex,
          fallbackMarker: createFallbackMarker(namespaceIndex, selfId, basePrefix),
          interwikiPrefixes,
          basePrefix,
          stubsPageEnabled,
          warnings: sink,
          placeholders,
        });
        ids.forEach((id) => linkedIds.add(id));
        return { label: g.label, html: restorePlaceholders(renderInlineMarkdownSanitized(md, label, sink), placeholders) };
      });
      return { linkedIds, groups };
    };
    for (const id of render(label, warnings).linkedIds) {
      entityMap.get(id)?.navboxes.push({ title: box.title, groups: render(id, []).groups });
    }
  }

  // 8. Author contribution profiles
  const authorProfiles = authors.map((a) => {
    const keys = new Set(a.match_keys);
    const authored = entities
      .filter((e) => e.primary_author && keys.has(String(e.primary_author)))
      .map((e) => ({ id: e.id, name: e.name, has_article: e.has_article, body_kind: e.body_kind }));

    const contributed = [];
    for (const e of entities) {
      const roleEntry = (e.contributors || []).find((c) => c.author && keys.has(String(c.author)));
      if (roleEntry && !(e.primary_author && keys.has(String(e.primary_author)))) {
        contributed.push({
          id: e.id,
          name: e.name,
          role: roleEntry.role || '編集協力',
          has_article: e.has_article,
        });
      }
    }

    const editLog = [];
    for (const e of entities) {
      for (const h of e.edit_history || []) {
        if (h.editor && keys.has(String(h.editor))) {
          editLog.push({
            entity_id: e.id,
            entity_name: e.name,
            date: h.date || '',
            kind: h.kind || '',
            summary: h.summary || '',
          });
        }
      }
    }
    editLog.sort((x, y) => String(y.date).localeCompare(String(x.date)));

    const addendaLog = [];
    for (const e of entities) {
      for (const add of e.addenda) {
        if (add.author && keys.has(String(add.author))) {
          addendaLog.push({
            entity_id: e.id,
            entity_name: e.name,
            date: add.date || '',
            kind: add.kind || '',
            source: add.source || '',
            text: add.text || '',
          });
        }
      }
    }
    addendaLog.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    return { ...a, authored, contributed, edit_log: editLog, addenda_log: addendaLog };
  });

  // 8b. Recent changes aggregation (deterministic: date desc, entity_id asc, entry order asc)
  const authorKeyMap = new Map();
  for (const a of authorProfiles) {
    for (const k of a.match_keys || [a.id]) {
      if (!authorKeyMap.has(k)) authorKeyMap.set(k, a);
    }
  }
  function resolveActorInfo(raw) {
    if (!raw) return { label: '', id: null, has_profile: false };
    const hit = authorKeyMap.get(String(raw));
    if (hit) {
      return {
        label: hit.display_name,
        id: hit.id,
        has_profile: Boolean(hit.has_profile_page),
      };
    }
    return { label: String(raw), id: null, has_profile: false };
  }

  const allRecentChanges = [];
  for (const e of entities) {
    let seq = 0;
    for (const h of e.edit_history || []) {
      const actor = resolveActorInfo(h.editor);
      allRecentChanges.push({
        date: String(h.date || '').trim(),
        sort_date: normalizeSortDate(h.date),
        entity_id: e.id,
        entity_name: e.name,
        body_kind: e.body_kind,
        entry_type: 'edit',
        kind: h.kind || '',
        is_new: h.kind === 'create',
        actor_label: actor.label,
        actor_id: actor.id,
        actor_has_profile: actor.has_profile,
        summary: String(h.summary || ''),
        source: h.source_wiki || '',
        _seq: seq++,
      });
    }
    for (const add of e.addenda || []) {
      const actor = resolveActorInfo(add.author);
      allRecentChanges.push({
        date: String(add.date || '').trim(),
        sort_date: normalizeSortDate(add.date),
        entity_id: e.id,
        entity_name: e.name,
        body_kind: e.body_kind,
        entry_type: 'addendum',
        kind: add.kind || '追記',
        is_new: false,
        actor_label: actor.label,
        actor_id: actor.id,
        actor_has_profile: actor.has_profile,
        summary: String(add.text || ''),
        source: add.source || '',
        _seq: seq++,
      });
    }
  }

  allRecentChanges.sort((a, b) => {
    const dCmp = b.sort_date.localeCompare(a.sort_date);
    if (dCmp !== 0) return dCmp;
    const eCmp = a.entity_id.localeCompare(b.entity_id, 'en');
    if (eCmp !== 0) return eCmp;
    return a._seq - b._seq;
  });

  const recentChangesTotal = allRecentChanges.length;
  const recentChanges = allRecentChanges
    .slice(0, config.recentChanges.maxItems)
    .map(({ _seq, ...rest }) => rest);

  // 8b2. Merge entity-level optional media metadata, resolve author links, and resolve infobox_images
  for (const e of entities) {
    const metaCtx = `data/entities/${e.folder_name}/meta.yaml`;
    for (const m of e.media || []) {
      if (!m || !m.file) continue;
      const rec = mediaRegistry.resolveLocalMedia(m.file, e.folder_name, `${metaCtx} (media)`);
      if (!rec) continue;
      if (m.title && !rec.title) rec.title = String(m.title);
      if (m.uploader && !rec.uploader) rec.uploader = String(m.uploader);
      if (m.author && !rec.author) rec.author = String(m.author);
      if (m.license && !rec.license) rec.license = String(m.license);
      if (m.description && !rec.description) rec.description = String(m.description);
      if (m.source && !rec.source && !rec.source_text) setMediaSource(rec, m.source, `${metaCtx}: media "${m.file}"`, warnings);
      if (!rec.used_in.some((u) => u.id === e.id)) {
        rec.used_in.push({ id: e.id, name: e.name });
      }
      if (!e.used_media_ids.includes(rec.id)) {
        e.used_media_ids.push(rec.id);
      }
    }
  }

  for (const rec of mediaRegistry.allRecords) {
    // Without a written uploader, a folder right under data/media/ that has the name of a registered person tells it
    const [folder, ...inside] = rec.scope === 'shared' ? rec.file_rel.split('/') : [];
    if (!rec.uploader && inside.length > 0 && authorKeyMap.has(folder)) rec.uploader = folder;
    for (const role of ['uploader', 'author']) {
      const person = resolveActorInfo(rec[role]);
      rec[`${role}_label`] = person.label;
      rec[`${role}_id`] = person.id;
      rec[`${role}_has_profile`] = person.has_profile;
    }
  }

  for (const e of entities) {
    const metaCtx = `data/entities/${e.folder_name}/meta.yaml`;
    const resolvedInfoboxImages = [];
    for (const img of e.infobox_images || []) {
      if (!img || !img.file) continue;
      const rawFile = String(img.file).trim();
      const alt = String(img.alt || '').trim();
      const caption = String(img.caption || '').trim();

      const commonsSpec = parseCommonsSpec(rawFile);
      if (commonsSpec) {
        if (allowWikimediaCommons) {
          resolvedInfoboxImages.push({
            kind: 'commons',
            url: commonsSpec.imageUrl,
            link_url: commonsSpec.filePageUrl,
            alt,
            caption,
            uploader_label: '',
            author_label: '',
            license: '',
          });
        } else {
          resolvedInfoboxImages.push({
            kind: 'commons_link',
            link_url: commonsSpec.filePageUrl,
            label: caption || alt || commonsSpec.fileName,
          });
        }
        continue;
      }

      const rec = mediaRegistry.resolveLocalMedia(rawFile, e.folder_name, `${metaCtx} (infobox_images)`);
      if (!rec) continue;
      if (!rec.used_in.some((u) => u.id === e.id)) {
        rec.used_in.push({ id: e.id, name: e.name });
      }
      if (!e.used_media_ids.includes(rec.id)) {
        e.used_media_ids.push(rec.id);
      }
      resolvedInfoboxImages.push({
        kind: 'local',
        url: rec.public_url,
        media_id: rec.id,
        page_url: rec.page_url || '',
        alt,
        caption,
        uploader_label: rec.uploader_label || '',
        author_label: rec.author_label || '',
        license: rec.license || '',
      });
    }
    e.infobox_images_resolved = resolvedInfoboxImages;
  }

  // 8c. Sidebar navigation & page marks (data/marks.yaml + data/page_marks.yaml)
  const navigation = resolveNavigation({
    config,
    basePrefix,
    messages,
    validateInternalPath,
    warnings,
  });

  const footerPages = resolveFooterPages({
    raw: loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'navigation.yaml')), 'data/navigation.yaml').footer,
    namespaceIndex,
    siteName: config.siteName,
    basePrefix,
    warnings,
  });

  const marksRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'marks.yaml')), 'data/marks.yaml');
  const { definitions: markDefinitions, defMap: markDefMap } = parseMarkDefinitions({
    rawObj: marksRaw,
    basePrefix,
    mediaRegistry,
    validateInternalPath,
    warnings,
  });
  const pageMarksRaw = loadYamlSafe(
    readTextIfExists(path.join(DATA_DIR, 'page_marks.yaml')),
    'data/page_marks.yaml'
  );
  resolveEntityMarks({
    entities,
    entityMap,
    defMap: markDefMap,
    registryRaw: pageMarksRaw,
    warnings,
  });

  // Order shown to readers. Files for machines (entities.json, llms.txt, bundles) stay in id order
  config.sortLocale = resolveSortLocale(config.sortLocale, warnings);
  const displayEntities = [...entities].sort(createEntityComparator(config.sortLocale));
  const displayRank = new Map(displayEntities.map((e, idx) => [e.id, idx]));
  const sortForDisplay = (refs) => refs.sort((a, b) => displayRank.get(a.id) - displayRank.get(b.id));
  for (const cat of categories) sortForDisplay(cat.entities);
  sortForDisplay(uncategorizedEntities);
  for (const e of entities) [e.backlinks, e.body_backlinks, e.addenda_mentions].forEach(sortForDisplay);

  // 8d. Generate LLM / NotebookLM Markdown bundles with `export` switch filtering
  const bundlesManifest = writeExportBundles({
    entities,
    sectionRules: labelsConfig.section,
    outputDir: path.join(PUBLIC_DIR, 'bundles'),
    siteName: config.siteName,
  });

  // 9. Write src/generated/db.json
  const serializableLabelsConfig = {
    has_file: labelsConfig.has_file,
    page: labelsConfig.page,
    section: labelsConfig.section,
    inline: labelsConfig.inline,
  };
  const dbPayload = {
    config,
    messages,
    labels_config: serializableLabelsConfig,
    default_license: defaultLicense,
    bundles: bundlesManifest,
    base_prefix: basePrefix,
    site_origin: siteOrigin,
    absolute_base: absoluteBase,
    interwiki_prefixes: interwikiPrefixes,
    navigation,
    footer_pages: footerPages,
    vocabularies,
    entities: displayEntities,
    authors: authorProfiles,
    stubs,
    categories,
    category_root_ids: categoryRootIds,
    uncategorized_entities: uncategorizedEntities,
    media: mediaRegistry.allRecords,
    marks_definitions: markDefinitions,
    open_issues: openIssues,
    recent_changes: recentChanges,
    recent_changes_total: recentChangesTotal,
    warnings,
  };
  fs.writeFileSync(path.join(GEN_DIR, 'db.json'), JSON.stringify(dbPayload, null, 2), 'utf-8');

  // 10. Write public/entities.json and public/api/wiki/<id>.json (keep existing schema compatible)
  const publicEntities = entities.map((e) => ({
    id: e.id,
    code: e.code || null,
    url: `${absoluteBase}/wiki/${e.id}/`,
    api_url: `${absoluteBase}/api/wiki/${e.id}.json`,
    name: e.name,
    ...(e.base_name ? { namespace: e.namespace, base_name: e.base_name } : {}),
    ...(e.sort_key ? { sort_key: e.sort_key } : {}),
    aliases: e.aliases,
    deprecated_aliases: e.deprecated_aliases,
    type: e.type || null,
    canon_level: e.canon_level,
    labels: (e.resolved_labels || []).map((l) => ({
      id: l.id,
      text: l.text,
      tone: l.tone,
      autolink: l.autolink,
      export: l.export,
    })),
    export_mode: e.export_mode,
    status: e.status || null,
    activity_status: e.activity_status || null,
    has_article: e.has_article,
    body_kind: e.body_kind,
    categories: e.categories,
    region: e.region || null,
    era: e.era || null,
    government: e.government || null,
    capital: e.capital || null,
    population: e.population ?? null,
    area_km2: e.area_km2 ?? null,
    density_per_km2: e.density_per_km2,
    extra_infobox: e.extra_infobox || null,
    parent_id: e.parent_id || null,
    sub_articles: e.sub_articles,
    backlinks: e.backlinks,
    primary_author: e.primary_author || null,
    contributors: e.contributors,
    edit_history: e.edit_history,
    reviewed_by: e.reviewed_by || null,
    reviewed_at: e.reviewed_at || null,
    marks: (e.resolved_marks || []).map((m) => ({
      id: m.id,
      label: m.label,
      source: m.source,
      by: m.by,
      date: m.date,
      evidence: m.evidence,
      status: m.status,
    })),
    layers: {
      human_body: {
        canonical: true,
        body_kind: e.body_kind,
        license: licenseToPlainText(e.resolved_license) ?? undefined,
        content_md: e.body_md,
      },
      addenda: {
        canonical: true,
        entries: e.addenda,
      },
      non_canon_notes: {
        canonical: false,
        deprecated_notes: e.deprecated_notes,
        ideas: e.ideas,
      },
      ai_summary: {
        canonical: false,
        regenerable: true,
        meta: e.ai_summary_meta,
        content_md: e.ai_summary_md,
      },
    },
    provenance: e.provenance || null,
    import_meta: e.import_meta || null,
  }));

  const contentIds = new Set(entities.filter((e) => e.is_content).map((e) => e.id));
  const slimPublicEntities = publicEntities.filter((pe) => contentIds.has(pe.id)).map((pe) => ({
    ...pe,
    edit_history: (pe.edit_history || []).map(({ quoted_body, ...rest }) => rest),
  }));

  fs.writeFileSync(
    path.join(PUBLIC_DIR, 'entities.json'),
    JSON.stringify(slimPublicEntities, null, 2),
    'utf-8'
  );

  for (const oldFile of fs.readdirSync(API_WIKI_DIR)) {
    if (oldFile.endsWith('.json')) fs.unlinkSync(path.join(API_WIKI_DIR, oldFile));
  }
  for (const pe of publicEntities) {
    fs.writeFileSync(
      path.join(API_WIKI_DIR, `${pe.id}.json`),
      JSON.stringify(pe, null, 2),
      'utf-8'
    );
  }

  // 11. Write public/category-report.md
  const reportLines = [
    '---',
    'role: generated_category_report',
    'canonical: false',
    'source_taxonomy: data/categories.md',
    '---',
    '',
    '# Category Membership Report (Auto-Generated)',
    '',
  ];
  function renderCategoryReport(catId, depth, visited) {
    const cat = categoryMap.get(catId);
    if (!cat) return;
    const pad = '  '.repeat(depth);
    const mainTag = cat.main_entity ? ` (main: ${cat.main_entity.id})` : '';
    if (visited.has(catId)) {
      reportLines.push(`${pad}- @${cat.id} (${cat.name})`);
      return;
    }
    reportLines.push(`${pad}- **${cat.name}** [\`${cat.id}\`]${mainTag} — ${cat.entities.length}件`);
    for (const ent of cat.entities) {
      const state = messages[ent.body_kind === 'article' ? 'body_kind.article' : `body_kind.${ent.body_kind}_short`].text;
      reportLines.push(`${pad}  - ${ent.name} (\`${ent.id}\`, ${state})`);
    }
    const nextVisited = new Set(visited);
    nextVisited.add(catId);
    for (const cid of cat.child_ids) {
      renderCategoryReport(cid, depth + 1, nextVisited);
    }
  }
  for (const rootId of categoryRootIds) {
    renderCategoryReport(rootId, 0, new Set());
  }
  if (uncategorizedEntities.length > 0) {
    reportLines.push('', '## 未分類エンティティ');
    for (const u of uncategorizedEntities) {
      reportLines.push(`- ${u.name} (\`${u.id}\`)`);
    }
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'category-report.md'), reportLines.join('\n') + '\n', 'utf-8');

  // 11b. Write public/media-report.md
  const mediaReportLines = [
    '---',
    'role: generated_media_report',
    'canonical: false',
    '---',
    '',
    '# Media Inventory Report (Auto-Generated)',
    '',
  ];
  if (mediaRegistry.allRecords.length === 0) {
    mediaReportLines.push('登録されている画像ファイルはありません。');
  } else {
    mediaReportLines.push(`| ファイル | タイトル・説明 | ${messages['image.author_label'].text} | ${messages['image.uploader_label'].text} | ライセンス | 使用ページ |`, '| :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const m of mediaRegistry.allRecords) {
      const desc = [m.title, m.description].filter(Boolean).join(' — ') || '—';
      const used = m.used_in.length > 0 ? m.used_in.map((u) => `${u.name} (\`${u.id}\`)`).join(', ') : '—';
      mediaReportLines.push(
        `| \`${m.repo_rel}\` | ${desc.replace(/\|/g, '\\|')} | ${m.author_label || '—'} | ${m.uploader_label || '—'} | ${m.license || '—'} | ${used} |`
      );
    }
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'media-report.md'), mediaReportLines.join('\n') + '\n', 'utf-8');

  // 12. Write public/robots.txt
  // Always keep Allow: / so crawlers can fetch pages and read <meta name="robots" content="noindex, nofollow">
  // during noindexTestMode; emit Sitemap only in production mode.
  const robotsLines = config.noindexTestMode
    ? ['User-agent: *', 'Allow: /']
    : ['User-agent: *', 'Allow: /', '', `Sitemap: ${absoluteBase}/sitemap-index.xml`];
  fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), robotsLines.join('\n') + '\n', 'utf-8');

  // 13. Write public/llms.txt
  const completedArticles = entities.filter((e) => e.is_content && e.body_kind === 'article');
  const dbSheetsAndRecords = entities.filter((e) => e.is_content && e.body_kind !== 'article');

  function formatEntityLabelTag(e) {
    if (e.resolved_labels && e.resolved_labels.length > 0) {
      return e.resolved_labels.map((l) => l.text).join(' / ');
    }
    return e.canon_level || '—';
  }

  const licenseLines = [];
  if (licenseToPlainText(defaultLicense)) {
    const urlNote = defaultLicense.url ? ` (${defaultLicense.url})` : '';
    licenseLines.push(`> コンテンツライセンス: ${licenseToPlainText(defaultLicense)}${urlNote}`);
  }
  if (entities.some((e) => e.resolved_license !== defaultLicense)) {
    licenseLines.push('> ライセンスが異なるページがあります。各ページの JSON の `layers.human_body.license` を優先してください。');
  }

  // Agents that only read all-main.md would conclude that the separated content does not exist
  const separateCount = bundlesManifest.files.find((f) => f.path === 'bundles/all-separate.md')?.count || 0;
  const separateLabels = [...labelsConfig.section, ...labelsConfig.page.values].filter((l) => l.export === 'separate').map((l) => l.text);
  const separateBundleLine = separateCount > 0
    ? [`- main出力に入っていない内容${separateLabels.length > 0 ? `（${separateLabels.join('、')}）` : ''}: ${absoluteBase}/bundles/all-separate.md — main出力に見つからないことは、ここも確かめてから「ない」と判断してください`]
    : [];

  const llmsLines = [
    `# ${config.siteName}`,
    '',
    `> ${config.siteSubtitle}`,
    `> ${messages['llms.priority_note'].text}`,
    `> ${messages['llms.canonical_note'].text}`,
    ...licenseLines,
    '',
    '## 機械可読データ・探索導線',
    `- 全エンティティ構造化JSON: ${absoluteBase}/entities.json`,
    `- カテゴリ所属レポート(Markdown): ${absoluteBase}/category-report.md`,
    `- LLM向けまとめバンドル(main出力): ${absoluteBase}/bundles/all-main.md`,
    ...separateBundleLine,
    `- LLM向けバンドル一覧(JSON): ${absoluteBase}/bundles/index.json`,
  ];
  if (config.pages.database) llmsLines.push(`- ${messages['database.title'].text}: ${absoluteBase}/db/`);
  if (config.pages.categories) llmsLines.push(`- カテゴリ一覧: ${absoluteBase}/categories/`);
  if (config.pages.media) llmsLines.push(`- ${messages['media.title'].text}: ${absoluteBase}/media/`);
  if (config.pages.labels) llmsLines.push(`- ラベル見本: ${absoluteBase}/labels/`);
  if (config.pages.recent) llmsLines.push(`- ${messages['recent.title'].text}: ${absoluteBase}/recent/`);
  if (config.pages.rss) llmsLines.push(`- RSS フィード: ${absoluteBase}/rss.xml`);

  if (
    labelsConfig.page.values.length > 0 ||
    labelsConfig.section.length > 0 ||
    labelsConfig.inline.length > 0
  ) {
    llmsLines.push('', '## ラベル定義（ページ・節・文中）');
    for (const pl of labelsConfig.page.values) {
      llmsLines.push(
        `- [ページ] \`${pl.id}\`: ${pl.text} (tone=${pl.tone}, autolink=${pl.autolink}, export=${pl.export})`
      );
    }
    for (const sl of labelsConfig.section) {
      llmsLines.push(
        `- [節] \`${sl.id}\`: ${sl.text} (match=${sl.match.join('/')}, tone=${sl.tone}, autolink=${sl.autolink}, export=${sl.export})`
      );
    }
    for (const il of labelsConfig.inline) {
      llmsLines.push(
        `- [文中] \`[${il.keyword}]\`: ${il.text} (tone=${il.tone}, list=${il.list})`
      );
    }
  }

  llmsLines.push('', `## ${messages['llms.articles.heading'].text}`);

  for (const e of completedArticles) {
    const codeTag = e.code ? `[${e.code}] ` : '';
    const parentNote = e.parent_id ? ` / 親記事: ${e.parent_id}` : '';
    llmsLines.push(
      `- ${codeTag}[${e.name}](${absoluteBase}/wiki/${e.id}/) ([JSON](${absoluteBase}/api/wiki/${e.id}.json)) [${formatEntityLabelTag(e)}${parentNote}]`
    );
  }
  llmsLines.push('', `## ${messages['llms.database.heading'].text}`);
  for (const e of dbSheetsAndRecords) {
    const codeTag = e.code ? `[${e.code}] ` : '';
    const kindLabel = messages[e.body_kind === 'factsheet' ? 'body_kind.factsheet_short' : 'body_kind.none'].text;
    llmsLines.push(
      `- ${codeTag}[${e.name}](${absoluteBase}/wiki/${e.id}/) ([JSON](${absoluteBase}/api/wiki/${e.id}.json)) [${kindLabel} / ${formatEntityLabelTag(e)}]`
    );
  }
  if (config.pages.categories) {
    llmsLines.push('', '## カテゴリ一覧');
    for (const c of categories) {
      llmsLines.push(`- [${c.name}](${absoluteBase}/categories/${c.id}/) (\`${c.id}\` / ${c.entities.length}件)`);
    }
  }
  if (markDefinitions.length > 0) {
    llmsLines.push('', '## ページマーク（インジケーター）定義');
    for (const md of markDefinitions) {
      const tier = md.allow_in_meta ? '普通マーク（記事側付与可）' : '重要マーク（台帳専用）';
      const absLink = md.link_external ? md.link_href : `${siteOrigin}${md.link_href}`;
      llmsLines.push(`- \`${md.id}\`: ${md.label} [${tier}] (${absLink})`);
    }
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf-8');

  // 14. Optional GitHub Actions Step Summary output
  writeGitHubStepSummary({
    summaryPath: process.env.GITHUB_STEP_SUMMARY,
    entities,
    warnings,
    openIssues,
    labelsConfig,
  });

  const activeProfileCount = authorProfiles.filter((a) => a.has_profile_page).length;
  console.log(
    `Compiled ${entities.length} entities, ${authors.length} author-registry entries (${activeProfileCount} profile pages), ${categories.length} categories, ${stubs.length} stubs, ${mediaRegistry.allRecords.length} media, ${openIssues.length} open-issues, ${recentChangesTotal} recent-changes. Warnings: ${warnings.length}`
  );
  for (const w of warnings) console.warn(w);

  if (strictMode && warnings.length > 0) {
    console.error(`[ERROR] --strict mode failed due to ${warnings.length} warning(s).`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[ERROR] Compiler failed: ${err?.stack || err}`);
  process.exit(1);
});
