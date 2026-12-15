#!/usr/bin/env node
/**
 * Deterministic DB Compiler (Node.js / zero LLM API calls)
 *
 * Reads data/ (authors.yaml, profiles/*.md, interwiki.yaml, stubs.yaml, categories.md, entities/<id>/*)
 * and outputs:
 * - src/generated/db.json          (for Astro static build)
 * - public/llms.txt                (AI agent index with full URLs & category tree)
 * - public/entities.json           (structured JSON with 3-layer separation; omits quoted_body)
 * - public/api/wiki/<id>.json      (per-entity machine-readable JSON; keeps full edit_history)
 * - public/category-report.md      (auto-generated membership report for humans & LLMs)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { marked } from 'marked';
import { siteConfig } from '../site.config.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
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
    return yaml.load(stripBom(text), { filename: fileLabel }) || {};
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

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeHref(url) {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (/^(https?:\/\/|\/|#)/i.test(trimmed)) return trimmed;
  return null;
}

/**
 * Extract Markdown footnotes with:
 * - Duplicate definition detection (different text for same key -> warning)
 * - Undefined reference detection (warning)
 * - Unused definition detection (warning)
 * - Unique fnref IDs per occurrence (fnref-<num>-<occ>) & MediaWiki-style back-refs
 */
function extractAndResolveFootnotes(mdBody, entityId, warnings) {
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
      fnObj = {
        num,
        key,
        text: defs.get(key),
        html: marked.parseInline(defs.get(key)),
        ref_ids: [],
      };
      keyToFootnote.set(key, fnObj);
      orderedFootnotes.push(fnObj);
    }
    const occ = fnObj.ref_ids.length + 1;
    const refId = `fnref-${fnObj.num}-${occ}`;
    fnObj.ref_ids.push(refId);
    return `<sup class="fn-ref" id="${refId}"><a href="#fn-${fnObj.num}">[${fnObj.num}]</a></sup>`;
  });

  for (const key of defs.keys()) {
    if (!usedKeys.has(key)) {
      warnings.push(`[WARN] Entity "${entityId}" defines unused footnote "[^${key}]".`);
    }
  }

  return { md: replacedMd, footnotes: orderedFootnotes };
}

function convertReviewTags(mdBody) {
  const reviewItems = [];
  const converted = mdBody.replace(/`?\[(要検討|未判定)(?:[:：]\s*([^\]]+))?\]`?/g, (full, kind, detail) => {
    const cleanDetail = (detail || '').trim();
    reviewItems.push({ kind, detail: cleanDetail || kind });
    const title = cleanDetail ? `${kind}: ${cleanDetail}` : kind;
    return `<sup class="needs-review" title="${escapeHtml(title)}">[${escapeHtml(kind)}]</sup>`;
  });
  return { md: converted, reviewItems };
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

function resolveExplicitLinks(mdBody, selfId, lookupMap, interwikiPrefixes, basePrefix, warnings) {
  const explicitLinkedIds = new Set();
  const resolved = mdBody.replace(/\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g, (full, rawTarget, rawLabel) => {
    const targetKey = rawTarget.trim();
    const label = (rawLabel || targetKey).trim();

    const iwMatch = targetKey.match(/^([a-zA-Z0-9_-]+):(.+)$/);
    if (iwMatch && interwikiPrefixes[iwMatch[1]]) {
      const iwPrefix = iwMatch[1];
      const iwPage = iwMatch[2].trim();
      const iwUrl = sanitizeHref(resolveInterwikiUrl(iwPrefix, iwPage, interwikiPrefixes));
      const iwLabel = rawLabel ? rawLabel.trim() : iwPage;
      const iwName = interwikiPrefixes[iwPrefix].name || iwPrefix;
      if (!iwUrl) return escapeHtml(iwLabel);
      return `<a class="interwiki-link" href="${escapeHtml(iwUrl)}" title="${escapeHtml(iwName)}: ${escapeHtml(iwPage)}" rel="noopener noreferrer">${escapeHtml(iwLabel)}</a>`;
    }

    const info = lookupMap.get(targetKey);
    if (!info) {
      warnings.push(`[WARN] Entity "${selfId}" contains unresolved explicit link "[[${targetKey}]]".`);
      return `<a class="stub-link" href="${basePrefix}/stubs/" title="未登録のリンク先（未作成語一覧へ）: ${escapeHtml(targetKey)}">${escapeHtml(label)}</a>`;
    }
    if (info.target_id === selfId) return escapeHtml(label);
    explicitLinkedIds.add(info.target_id);
    if (info.is_stub) {
      return `<a class="stub-link" href="${basePrefix}/stubs/#${encodeURIComponent(info.target_id)}" title="未作成語: ${escapeHtml(info.note)}">${escapeHtml(label)}</a>`;
    }
    const cls = info.has_article ? 'wiki-link' : 'wiki-link db-only-link';
    return `<a class="${cls}" href="${basePrefix}/wiki/${info.target_id}">${escapeHtml(label)}</a>`;
  });
  return { md: resolved, explicitLinkedIds };
}

function addHeadingIdsAndExtractToc(htmlStr) {
  const toc = [];
  let count = 0;
  const out = htmlStr.replace(/<(h[23])>([\s\S]*?)<\/\1>/gi, (full, tag, inner) => {
    count += 1;
    const id = `sec-${count}`;
    const plainText = inner.replace(/<[^>]+>/g, '').trim();
    toc.push({ id, level: Number(tag.slice(1)), text: plainText });
    return `<${tag} id="${id}">${inner}</${tag}>`;
  });
  return { html: out, toc };
}

const NON_CANON_HEADING_RE = /(旧設定|撤回|未確定|検討中|アイディア|アイデア|没案)/;

function applyAutoLinks(htmlStr, selfId, autoTerms, preLinkedIds, basePrefix) {
  const linkedTargets = new Set(preLinkedIds);
  const referencedIds = new Set(preLinkedIds);

  const validTerms = autoTerms.filter((t) => t.target_id !== selfId);
  if (validTerms.length === 0) {
    return { html: htmlStr, referencedIds: Array.from(referencedIds).sort() };
  }

  const pattern = new RegExp(validTerms.map((t) => escapeRegex(t.term)).join('|'), 'g');
  const termMap = new Map(validTerms.map((t) => [t.term, t]));

  const tokens = htmlStr.split(/(<[^>]+>)/g);
  const skipTags = new Set(['h1', 'h2', 'h3', 'h4', 'a', 'code', 'pre', 'sup']);
  let skipDepth = 0;
  let inNonCanonSection = false;
  let nonCanonLevel = 0;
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
          if (NON_CANON_HEADING_RE.test(headingBuf)) {
            inNonCanonSection = true;
            nonCanonLevel = lvl;
          } else if (inNonCanonSection && lvl <= nonCanonLevel) {
            inNonCanonSection = false;
            nonCanonLevel = 0;
          }
          capturingHeadingLevel = 0;
          headingBuf = '';
        }
      }
      return tok;
    }

    if (capturingHeadingLevel > 0) headingBuf += tok;
    if (skipDepth > 0 || inNonCanonSection) return tok;

    return tok.replace(pattern, (word) => {
      const info = termMap.get(word);
      if (!info) return word;
      if (linkedTargets.has(info.target_id)) return word;
      linkedTargets.add(info.target_id);
      referencedIds.add(info.target_id);

      if (info.is_stub) {
        return `<a class="stub-link" href="${basePrefix}/stubs/#${encodeURIComponent(info.target_id)}" title="未作成語: ${escapeHtml(info.note)}">${word}</a>`;
      }
      const cls = info.has_article ? 'wiki-link' : 'wiki-link db-only-link';
      return `<a class="${cls}" href="${basePrefix}/wiki/${info.target_id}">${word}</a>`;
    });
  });

  return { html: result.join(''), referencedIds: Array.from(referencedIds).sort() };
}

function main() {
  const warnings = [];
  const errors = [];

  marked.setOptions({ gfm: true, breaks: false });

  const repoEnv = process.env.GITHUB_REPOSITORY || '';
  let basePrefix = '';
  let siteOrigin = siteConfig.fallbackSiteOrigin.replace(/\/+$/, '');
  if (process.env.GITHUB_ACTIONS && repoEnv.includes('/')) {
    const [owner, repo] = repoEnv.split('/');
    siteOrigin = `https://${owner.toLowerCase()}.github.io`;
    if (repo.toLowerCase() !== `${owner.toLowerCase()}.github.io`) {
      basePrefix = `/${repo}`;
    }
  }
  const absoluteBase = `${siteOrigin}${basePrefix}`;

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
      profileDocs.set(pid, { meta, body, html: body ? marked.parse(body) : '' });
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

  const profileMode = siteConfig.profileMode || 'with_profile_only';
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

  // 2. Stubs
  const stubsRaw = loadYamlSafe(readTextIfExists(path.join(DATA_DIR, 'stubs.yaml')), 'data/stubs.yaml');
  const stubs = (Array.isArray(stubsRaw.stubs) ? stubsRaw.stubs : []).map((s) => ({
    ...s,
    mentioned_in: [],
  }));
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
      const aiHtml = aiBody ? marked.parse(aiBody) : '';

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
          source_license: im.source_license || im.license || 'CC BY-SA 4.0',
          license: im.license || 'CC BY-SA 4.0',
          license_url: sanitizeHref(im.license_url) || siteConfig.contentLicenseUrl,
          needs_license_review: Boolean(im.needs_license_review),
          original_contributors: Array.isArray(im.original_contributors) ? im.original_contributors : [],
          quoted_body: im.quoted_body || null,
        });
      }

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

      const canonLevel =
        meta.canon_level || (meta.status === '正史確定' ? 'canonical' : 'provisional');
      const bodyKind = bodyMd ? bodyMeta.body_kind || 'article' : 'none';

      entities.push({
        ...meta,
        provenance,
        canon_level: canonLevel,
        body_kind: bodyKind,
        aliases: Array.isArray(meta.aliases) ? meta.aliases : [],
        deprecated_aliases: Array.isArray(meta.deprecated_aliases) ? meta.deprecated_aliases : [],
        categories: Array.isArray(meta.categories) ? meta.categories : [],
        addenda,
        contributors,
        edit_history: editHistory,
        deprecated_notes: deprecatedNotes,
        ideas,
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
        backlinks: [],
        references: [],
      });
    }
  }

  if (errors.length > 0) {
    for (const err of errors) console.error(err);
    process.exit(1);
  }

  const entityMap = new Map(entities.map((e) => [e.id, e]));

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
    if (validCatCount === 0) {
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

  // 6. Link dictionaries (U5: prioritize entities over stubs; warn on promoted stubs)
  const explicitLookup = new Map();
  const autoTerms = [];
  const seenAutoTerms = new Map();

  for (const e of entities) {
    const mode = e.link_mode || 'auto';
    const allowAutoByCanon = e.canon_level !== 'idea' && e.canon_level !== 'deprecated';
    const info = {
      target_id: e.id,
      has_article: e.has_article,
      is_stub: false,
      note: '',
    };

    if (mode !== 'disabled') {
      explicitLookup.set(e.id, info);
      for (const candidate of [e.name, ...e.aliases]) {
        if (candidate && !explicitLookup.has(candidate)) {
          explicitLookup.set(candidate, info);
        }
      }
    }

    if (mode === 'auto' && allowAutoByCanon) {
      for (const term of [e.name, ...e.aliases]) {
        if (!term) continue;
        if (seenAutoTerms.has(term) && seenAutoTerms.get(term) !== e.id) {
          warnings.push(`[WARN] Auto-link term collision: "${term}" (${seenAutoTerms.get(term)} vs ${e.id})`);
          continue;
        }
        seenAutoTerms.set(term, e.id);
        autoTerms.push({ term, ...info });
      }
    }
  }

  for (const s of stubs) {
    const info = {
      target_id: s.id,
      has_article: false,
      is_stub: true,
      note: s.note || '',
    };
    if (explicitLookup.has(s.id)) {
      const existing = explicitLookup.get(s.id);
      if (!existing.is_stub) {
        warnings.push(
          `[WARN] Stub "${s.id}" (${s.name}) collides with existing entity "${existing.target_id}" (entity takes priority; consider removing from stubs.yaml).`
        );
      }
    } else {
      explicitLookup.set(s.id, info);
    }

    for (const term of [s.name, ...(s.aliases || [])]) {
      if (!term) continue;
      if (explicitLookup.has(term)) {
        const existing = explicitLookup.get(term);
        if (!existing.is_stub && existing.target_id !== s.id) {
          warnings.push(
            `[WARN] Stub term "${term}" (${s.id}) is already covered by entity "${existing.target_id}" (entity takes priority).`
          );
        }
      } else {
        explicitLookup.set(term, info);
      }
      if (!seenAutoTerms.has(term)) {
        seenAutoTerms.set(term, s.id);
        autoTerms.push({ term, ...info });
      }
    }
  }

  autoTerms.sort((a, b) => b.term.length - a.term.length);

  // 7. Convert Markdown, footnotes, review tags, links, TOC, backlinks
  for (const e of entities) {
    if (e.has_article) {
      const { md: withFootnotes, footnotes } = extractAndResolveFootnotes(e.body_md, e.id, warnings);
      const { md: withReviewTags, reviewItems } = convertReviewTags(withFootnotes);
      const { md: withExplicit, explicitLinkedIds } = resolveExplicitLinks(
        withReviewTags,
        e.id,
        explicitLookup,
        interwikiPrefixes,
        basePrefix,
        warnings
      );
      const rawHtml = marked.parse(withExplicit);
      const { html: withIds, toc } = addHeadingIdsAndExtractToc(rawHtml);
      const { html: linkedHtml, referencedIds } = applyAutoLinks(
        withIds,
        e.id,
        autoTerms,
        explicitLinkedIds,
        basePrefix
      );

      e.body_html = linkedHtml;
      e.toc = toc;
      e.footnotes = footnotes;
      e.review_items = reviewItems;
      e.references = referencedIds;

      for (const refId of referencedIds) {
        if (entityMap.has(refId)) {
          const target = entityMap.get(refId);
          if (!target.backlinks.some((b) => b.id === e.id)) {
            target.backlinks.push({ id: e.id, name: e.name });
          }
        } else if (stubMap.has(refId)) {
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
        const termsToCheck = [other.name, ...other.aliases].filter(Boolean);
        if (termsToCheck.some((t) => txt.includes(t))) {
          if (!other.backlinks.some((b) => b.id === e.id)) {
            other.backlinks.push({ id: e.id, name: e.name });
          }
        }
      }
      for (const st of stubs) {
        const termsToCheck = [st.name, ...(st.aliases || [])].filter(Boolean);
        if (termsToCheck.some((t) => txt.includes(t))) {
          if (!st.mentioned_in.some((m) => m.id === e.id)) {
            st.mentioned_in.push({ id: e.id, name: e.name });
          }
        }
      }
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

  // 9. Write src/generated/db.json
  const dbPayload = {
    base_prefix: basePrefix,
    site_origin: siteOrigin,
    absolute_base: absoluteBase,
    interwiki_prefixes: interwikiPrefixes,
    entities,
    authors: authorProfiles,
    stubs,
    categories,
    category_root_ids: categoryRootIds,
    uncategorized_entities: uncategorizedEntities,
    warnings,
  };
  fs.writeFileSync(path.join(GEN_DIR, 'db.json'), JSON.stringify(dbPayload, null, 2), 'utf-8');

  // 10. Write public/entities.json and public/api/wiki/<id>.json
  const publicEntities = entities.map((e) => ({
    id: e.id,
    code: e.code || null,
    url: `${absoluteBase}/wiki/${e.id}`,
    api_url: `${absoluteBase}/api/wiki/${e.id}.json`,
    name: e.name,
    aliases: e.aliases,
    deprecated_aliases: e.deprecated_aliases,
    type: e.type || null,
    canon_level: e.canon_level,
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
    layers: {
      human_body: {
        canonical: true,
        body_kind: e.body_kind,
        license: siteConfig.contentLicenseName,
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

  const slimPublicEntities = publicEntities.map((pe) => ({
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
      const state = ent.body_kind === 'article' ? 'Wiki記事' : ent.body_kind === 'factsheet' ? '整理シート' : 'DBのみ';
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

  // 12. Write public/llms.txt (U14: clarify canonical vs canon_level)
  const completedArticles = entities.filter((e) => e.body_kind === 'article');
  const dbSheetsAndRecords = entities.filter((e) => e.body_kind !== 'article');

  const llmsLines = [
    `# ${siteConfig.siteName}`,
    '',
    `> ${siteConfig.siteSubtitle}`,
    '> 優先参照順位: ①完成品Wiki記事（没案・未確定メモを分離済み） ＞ ②データベース整理シート・未記事化レコード ＞ ③非正本（AI要約・未確定アイディア・旧設定）。',
    '> 用語区別: JSON の `layers.*.canonical` は「AI要約に対する人間由来の正本テキストか（正本性）」を示し、`canon_level` は「作中の正史採用段階（canonical / provisional / idea / deprecated：正史性）」を示します。',
    `> コンテンツライセンス: ${siteConfig.contentLicenseName} (${siteConfig.contentLicenseUrl})`,
    '',
    '## 機械可読データ・探索導線',
    `- 全エンティティ構造化JSON: ${absoluteBase}/entities.json`,
    `- カテゴリ所属レポート(Markdown): ${absoluteBase}/category-report.md`,
    `- DB探索ビュー: ${absoluteBase}/db/`,
    `- カテゴリ一覧: ${absoluteBase}/categories/`,
    '',
    '## 完成品Wiki記事（優先参照）',
  ];
  for (const e of completedArticles) {
    const codeTag = e.code ? `[${e.code}] ` : '';
    const parentNote = e.parent_id ? ` / 親記事: ${e.parent_id}` : '';
    llmsLines.push(
      `- ${codeTag}[${e.name}](${absoluteBase}/wiki/${e.id}) ([JSON](${absoluteBase}/api/wiki/${e.id}.json)) [${e.status || e.canon_level}${parentNote}]`
    );
  }
  llmsLines.push('', '## データベース層（整理シート・未記事化レコード）');
  for (const e of dbSheetsAndRecords) {
    const codeTag = e.code ? `[${e.code}] ` : '';
    const kindLabel = e.body_kind === 'factsheet' ? '整理シート' : 'DB登録のみ';
    llmsLines.push(
      `- ${codeTag}[${e.name}](${absoluteBase}/wiki/${e.id}) ([JSON](${absoluteBase}/api/wiki/${e.id}.json)) [${kindLabel} / ${e.status || e.canon_level}]`
    );
  }
  llmsLines.push('', '## カテゴリ一覧');
  for (const c of categories) {
    llmsLines.push(`- [${c.name}](${absoluteBase}/categories/${c.id}) (\`${c.id}\` / ${c.entities.length}件)`);
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf-8');

  const activeProfileCount = authorProfiles.filter((a) => a.has_profile_page).length;
  console.log(
    `Compiled ${entities.length} entities, ${authors.length} author-registry entries (${activeProfileCount} profile pages), ${categories.length} categories, ${stubs.length} stubs. Warnings: ${warnings.length}`
  );
  for (const w of warnings) console.warn(w);
}

main();
