#!/usr/bin/env node
/**
 * Deterministic DB Compiler (Node.js / zero LLM API calls)
 *
 * Reads data/ (authors.yaml, stubs.yaml, categories.md, entities/<id>/*) and outputs:
 * - src/generated/db.json          (for Astro static build)
 * - public/llms.txt                (AI agent index with full URLs & category tree)
 * - public/entities.json           (structured JSON with 3-layer separation)
 * - public/api/wiki/<id>.json      (per-entity machine-readable JSON)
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
const GEN_DIR = path.join(ROOT, 'src', 'generated');
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_WIKI_DIR = path.join(PUBLIC_DIR, 'api', 'wiki');

fs.mkdirSync(GEN_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(API_WIKI_DIR, { recursive: true });

function readTextIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null;
}

function parseFrontmatter(text) {
  if (!text) return { meta: {}, body: '' };
  const normalized = text.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (match) {
    const meta = yaml.load(match[1]) || {};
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

/**
 * Parse data/categories.md (central indented Markdown taxonomy + DAG references)
 */
function parseCategoriesMarkdown(mdText, warnings) {
  if (!mdText) return { categories: [], rootIds: [] };
  const { body } = parseFrontmatter(mdText);
  const cleaned = body.replace(/<!--[\s\S]*?-->/g, '');
  const lines = cleaned.split('\n');

  const nodes = new Map();
  const rootIds = [];
  const stack = []; // { indent, id }
  const pendingEdges = []; // { parentId, childId }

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

    // DAG reference: - @existing_category_id
    const refMatch = content.match(/^@([a-zA-Z0-9_-]+)$/);
    if (refMatch) {
      const targetId = refMatch[1];
      if (parentId) {
        pendingEdges.push({ parentId, childId: targetId });
      }
      continue;
    }

    // Standard node: - Display Name [id: cat_id, main: entity_id]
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

    if (parentId) {
      pendingEdges.push({ parentId, childId: id });
    } else if (!rootIds.includes(id)) {
      rootIds.push(id);
    }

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

/**
 * Resolve explicit [[Target]] or [[Target|Label]] wiki links before Markdown conversion
 */
function resolveExplicitLinks(mdBody, selfId, lookupMap, basePrefix) {
  const explicitLinkedIds = new Set();
  const resolved = mdBody.replace(/\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g, (full, rawTarget, rawLabel) => {
    const targetKey = rawTarget.trim();
    const label = (rawLabel || targetKey).trim();
    const info = lookupMap.get(targetKey);
    if (!info) {
      return `<span class="stub-link" title="未登録のリンク先: ${escapeHtml(targetKey)}">${escapeHtml(label)}</span>`;
    }
    if (info.target_id === selfId) {
      return escapeHtml(label);
    }
    explicitLinkedIds.add(info.target_id);
    if (info.is_stub) {
      return `<span class="stub-link" title="未作成語（スタブ）: ${escapeHtml(info.note)}">${escapeHtml(label)}</span>`;
    }
    const cls = info.has_article ? 'wiki-link' : 'wiki-link db-only-link';
    return `<a class="${cls}" href="${basePrefix}/wiki/${info.target_id}">${escapeHtml(label)}</a>`;
  });
  return { md: resolved, explicitLinkedIds };
}

/**
 * Add MediaWiki-style heading IDs and extract TOC entries
 */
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

/**
 * Auto-link text nodes (longest-match first, once per target per page, skip headings/links/code)
 */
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
  const skipTags = new Set(['h1', 'h2', 'h3', 'h4', 'a', 'code', 'pre']);
  let skipDepth = 0;

  const result = tokens.map((tok) => {
    if (!tok) return '';
    if (tok.startsWith('<')) {
      const openMatch = tok.match(/^<([a-zA-Z0-9]+)(?:\s|>|\/)/);
      const closeMatch = tok.match(/^<\/([a-zA-Z0-9]+)\s*>/);
      if (openMatch && !tok.endsWith('/>') && skipTags.has(openMatch[1].toLowerCase())) {
        skipDepth += 1;
      } else if (closeMatch && skipTags.has(closeMatch[1].toLowerCase())) {
        skipDepth = Math.max(0, skipDepth - 1);
      }
      return tok;
    }

    if (skipDepth > 0) return tok;

    return tok.replace(pattern, (word) => {
      const info = termMap.get(word);
      if (!info) return word;
      if (linkedTargets.has(info.target_id)) return word;
      linkedTargets.add(info.target_id);
      referencedIds.add(info.target_id);

      if (info.is_stub) {
        return `<span class="stub-link" title="未作成語（スタブ）: ${escapeHtml(info.note)}">${word}</span>`;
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

  // Base path & absolute origin (GitHub Actions / Pages aware)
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

  // 1. Authors
  const authorsRaw = yaml.load(readTextIfExists(path.join(DATA_DIR, 'authors.yaml')) || '') || {};
  const authors = Array.isArray(authorsRaw.authors) ? authorsRaw.authors : [];
  const authorMap = new Map(authors.map((a) => [a.id, a]));

  // 2. Stubs
  const stubsRaw = yaml.load(readTextIfExists(path.join(DATA_DIR, 'stubs.yaml')) || '') || {};
  const stubs = (Array.isArray(stubsRaw.stubs) ? stubsRaw.stubs : []).map((s) => ({
    ...s,
    mentioned_in: [],
  }));
  const stubMap = new Map(stubs.map((s) => [s.id, s]));

  // 3. Categories
  const categoriesMd = readTextIfExists(path.join(DATA_DIR, 'categories.md'));
  const { categories, rootIds: categoryRootIds } = parseCategoriesMarkdown(categoriesMd, warnings);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // 4. Entities (strict filenames: meta.yaml, body.md, ai_summary.md)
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
      const metaText = readTextIfExists(path.join(folderPath, 'meta.yaml'));
      if (!metaText) {
        warnings.push(`[WARN] Skipping folder without meta.yaml: data/entities/${folderName}`);
        continue;
      }

      const meta = yaml.load(metaText) || {};
      if (!meta.id || !meta.name) {
        errors.push(`[ERROR] data/entities/${folderName}/meta.yaml requires "id" and "name".`);
        continue;
      }
      if (seenEntityIds.has(meta.id)) {
        errors.push(`[ERROR] Duplicate entity id "${meta.id}" in folder "${folderName}".`);
        continue;
      }
      seenEntityIds.add(meta.id);

      const bodyRawText = readTextIfExists(path.join(folderPath, 'body.md'));
      const { meta: bodyMeta, body: bodyMd } = parseFrontmatter(bodyRawText);

      const aiRawText = readTextIfExists(path.join(folderPath, 'ai_summary.md'));
      const { meta: aiMeta, body: aiBody } = parseFrontmatter(aiRawText);

      if (meta.primary_author && !authorMap.has(meta.primary_author)) {
        warnings.push(`[WARN] Entity "${meta.id}" references unknown primary_author "${meta.primary_author}".`);
      }

      const addenda = Array.isArray(meta.addenda) ? meta.addenda : [];
      for (const add of addenda) {
        if (add.author && !authorMap.has(add.author)) {
          warnings.push(`[WARN] Entity "${meta.id}" addendum "${add.id || ''}" references unknown author "${add.author}".`);
        }
      }

      const pop = meta.population;
      const area = meta.area_km2;
      const density =
        typeof pop === 'number' && typeof area === 'number' && area > 0
          ? Math.round((pop / area) * 10) / 10
          : null;

      entities.push({
        ...meta,
        aliases: Array.isArray(meta.aliases) ? meta.aliases : [],
        categories: Array.isArray(meta.categories) ? meta.categories : [],
        addenda,
        folder_name: folderName,
        has_article: Boolean(bodyMd),
        body_meta: bodyMeta,
        body_md: bodyMd,
        body_html: '',
        toc: [],
        ai_summary_meta: aiMeta,
        ai_summary_md: aiBody,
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

  // 5. Link parent-child sub_articles & category memberships
  const uncategorizedEntities = [];
  for (const e of entities) {
    if (e.parent_id && entityMap.has(e.parent_id)) {
      entityMap.get(e.parent_id).sub_articles.push({
        id: e.id,
        name: e.name,
        section_slot: e.section_slot || '',
      });
    }

    let validCatCount = 0;
    for (const catId of e.categories) {
      const cat = categoryMap.get(catId);
      if (!cat) {
        warnings.push(`[WARN] Entity "${e.id}" references undefined category "${catId}".`);
        continue;
      }
      cat.entities.push({ id: e.id, name: e.name, has_article: e.has_article, type: e.type || '' });
      validCatCount += 1;
    }
    if (validCatCount === 0) {
      uncategorizedEntities.push({ id: e.id, name: e.name });
    }
  }

  // Attach main entity metadata to categories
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

  // 6. Build lookup dictionary (for explicit [[...]] links and auto-linking)
  const explicitLookup = new Map();
  const autoTerms = [];
  const seenAutoTerms = new Map();

  for (const e of entities) {
    const mode = e.link_mode || 'auto';
    const info = {
      target_id: e.id,
      has_article: e.has_article,
      is_stub: false,
      note: '',
    };

    // Allow explicit [[id]], [[name]], [[alias]] unless disabled
    if (mode !== 'disabled') {
      explicitLookup.set(e.id, info);
      for (const candidate of [e.name, ...e.aliases]) {
        if (candidate && !explicitLookup.has(candidate)) {
          explicitLookup.set(candidate, info);
        }
      }
    }

    if (mode === 'auto') {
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
    explicitLookup.set(s.id, info);
    for (const term of [s.name, ...(s.aliases || [])]) {
      if (!term) continue;
      if (!explicitLookup.has(term)) explicitLookup.set(term, info);
      if (!seenAutoTerms.has(term)) {
        seenAutoTerms.set(term, s.id);
        autoTerms.push({ term, ...info });
      }
    }
  }

  autoTerms.sort((a, b) => b.term.length - a.term.length);

  // 7. Convert Markdown, apply links, extract TOC, collect backlinks
  marked.setOptions({ gfm: true, breaks: false });

  for (const e of entities) {
    if (e.has_article) {
      const { md: withExplicit, explicitLinkedIds } = resolveExplicitLinks(
        e.body_md,
        e.id,
        explicitLookup,
        basePrefix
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

    // Backlinks from addenda text (name + aliases)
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
    const authored = entities
      .filter((e) => e.primary_author === a.id)
      .map((e) => ({ id: e.id, name: e.name, has_article: e.has_article }));

    const addendaLog = [];
    for (const e of entities) {
      for (const add of e.addenda) {
        if (add.author === a.id) {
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
    return { ...a, authored, addenda_log: addendaLog };
  });

  // 9. Write src/generated/db.json
  const dbPayload = {
    base_prefix: basePrefix,
    site_origin: siteOrigin,
    absolute_base: absoluteBase,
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
    url: `${absoluteBase}/wiki/${e.id}`,
    api_url: `${absoluteBase}/api/wiki/${e.id}.json`,
    name: e.name,
    aliases: e.aliases,
    type: e.type || null,
    status: e.status || null,
    has_article: e.has_article,
    categories: e.categories,
    region: e.region || null,
    era: e.era || null,
    government: e.government || null,
    capital: e.capital || null,
    population: e.population ?? null,
    area_km2: e.area_km2 ?? null,
    density_per_km2: e.density_per_km2,
    parent_id: e.parent_id || null,
    sub_articles: e.sub_articles,
    backlinks: e.backlinks,
    primary_author: e.primary_author || null,
    reviewed_by: e.reviewed_by || null,
    reviewed_at: e.reviewed_at || null,
    layers: {
      human_body: {
        canonical: true,
        license: siteConfig.contentLicenseName,
        content_md: e.body_md,
      },
      addenda: {
        canonical: true,
        entries: e.addenda,
      },
      ai_summary: {
        canonical: false,
        regenerable: true,
        meta: e.ai_summary_meta,
        content_md: e.ai_summary_md,
      },
    },
    import_meta: e.import_meta || null,
  }));

  fs.writeFileSync(
    path.join(PUBLIC_DIR, 'entities.json'),
    JSON.stringify(publicEntities, null, 2),
    'utf-8'
  );

  // Clean old per-entity JSON files before writing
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

  // 11. Write public/category-report.md (auto-generated membership report)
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
      const state = ent.has_article ? '記事' : 'DBのみ';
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

  // 12. Write public/llms.txt (full absolute URLs)
  const llmsLines = [
    `# ${siteConfig.siteName}`,
    '',
    `> ${siteConfig.siteSubtitle}`,
    '> 本サイトは共同創作データベース（未記事化レコード含む）およびWiki記事を公開しています。',
    '> layers.human_body と layers.addenda が人間の正本であり、layers.ai_summary は機械生成の案内補助（非正本）です。',
    `> コンテンツライセンス: ${siteConfig.contentLicenseName} (${siteConfig.contentLicenseUrl})`,
    '',
    '## 機械可読データ・探索導線',
    `- 全エンティティ構造化JSON: ${absoluteBase}/entities.json`,
    `- カテゴリ所属レポート(Markdown): ${absoluteBase}/category-report.md`,
    `- DB探索ビュー: ${absoluteBase}/db/`,
    `- カテゴリ一覧: ${absoluteBase}/categories/`,
    '',
    '## 登録エンティティ一覧',
  ];
  for (const e of entities) {
    const state = e.has_article ? '記事化済み' : 'DB登録のみ';
    const parentNote = e.parent_id ? ` / 親記事: ${e.parent_id}` : '';
    llmsLines.push(
      `- [${e.name}](${absoluteBase}/wiki/${e.id}) ([JSON](${absoluteBase}/api/wiki/${e.id}.json)) [${state} / ${e.status || '未設定'}${parentNote}]`
    );
  }
  llmsLines.push('', '## カテゴリ一覧');
  for (const c of categories) {
    llmsLines.push(`- [${c.name}](${absoluteBase}/categories/${c.id}) (\`${c.id}\` / ${c.entities.length}件)`);
  }
  fs.writeFileSync(path.join(PUBLIC_DIR, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf-8');

  console.log(
    `Compiled ${entities.length} entities, ${authors.length} authors, ${categories.length} categories, ${stubs.length} stubs. Warnings: ${warnings.length}`
  );
  for (const w of warnings) console.warn(w);
}

main();
