#!/usr/bin/env node
/**
 * Deterministic MediaWiki XML Importer (Node.js / zero LLM API calls)
 *
 * Extracts ONLY:
 * 1. Latest revision wikitext + revision id (oldid) + revision timestamp (discards older revision diffs)
 * 2. Contributor edit counts (anonymous判定は XML の <ip> 要素のみ) & CC BY-SA 4.0 attribution metadata
 * 3. Writes the CC citation entry + quoted_body snapshot at the bottom of meta.yaml's edit_history
 *
 * Entity ID policy (stable across re-imports & Japanese titles):
 * 1. Explicit entry in --id-map (matched by page title or MediaWiki page <id>)
 * 2. <prefix>_<page_id> (where prefix is --interwiki, ASCII slug of --source-wiki, or "mw")
 * 3. Fallback ASCII slug / imported_NNN only when XML lacks <page><id>
 *
 * Safety guardrails:
 * - Pre-checks ALL target entity folders before writing; aborts with collision list unless --force is passed.
 * - Requires --forked-by explicitly (no dummy default).
 * - Never assigns --forked-by as primary_author; preserves original contributors in edit_history[import].
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { XMLParser } from 'fast-xml-parser';

const REDIRECT_RE = /^\s*#(REDIRECT|転送)\s*\[\[/i;
const LICENSE_ALERT_RE = /(転載不可|無断転載|All Rights Reserved|CC BY-NC|非商用|独自ライセンス)/i;
const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function parseArgs(argv) {
  const args = {
    xmlPath: '',
    sourceWiki: '',
    baseUrl: '',
    interwiki: '',
    sourceLicense: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    forkedBy: '',
    outDir: path.join('data', 'entities'),
    idMapPath: '',
    force: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source-wiki') args.sourceWiki = argv[++i] || '';
    else if (a === '--base-url') args.baseUrl = argv[++i] || '';
    else if (a === '--interwiki') args.interwiki = argv[++i] || '';
    else if (a === '--source-license') args.sourceLicense = argv[++i] || 'CC BY-SA 4.0';
    else if (a === '--license-url') args.licenseUrl = argv[++i] || args.licenseUrl;
    else if (a === '--forked-by') args.forkedBy = argv[++i] || '';
    else if (a === '--out-dir') args.outDir = argv[++i] || args.outDir;
    else if (a === '--id-map') args.idMapPath = argv[++i] || '';
    else if (a === '--force') args.force = true;
    else if (!a.startsWith('--') && !args.xmlPath) args.xmlPath = a;
  }
  return args;
}

function asArray(val) {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function asciiSlug(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function slugifyFallback(title, idx) {
  const ascii = asciiSlug(title);
  return ascii || `imported_${String(idx).padStart(3, '0')}`;
}

function extractTextValue(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (node && typeof node === 'object' && node['#text'] !== undefined) return String(node['#text']);
  return '';
}

function loadIdMap(idMapPath) {
  const map = new Map();
  if (!idMapPath) return map;
  const raw = fs.readFileSync(idMapPath, 'utf-8').replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = yaml.load(raw, { filename: idMapPath });
  } catch (err) {
    console.error(`Error: Failed to parse --id-map file "${idMapPath}": ${err.message}`);
    process.exit(1);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    console.error(`Error: --id-map file "${idMapPath}" must be a YAML/JSON key-value mapping (title or page_id -> entity_id).`);
    process.exit(1);
  }
  for (const [k, v] of Object.entries(parsed)) {
    const val = String(v || '').trim();
    if (!VALID_ID_RE.test(val)) {
      console.error(`Error: Invalid entity id "${val}" for key "${k}" in --id-map "${idMapPath}" (must match ${VALID_ID_RE}).`);
      process.exit(1);
    }
    map.set(String(k).trim(), val);
  }
  return map;
}

function resolveEntityId({ title, pageId, prefix, idMap, index }) {
  if (idMap.has(title)) return idMap.get(title);
  if (pageId && idMap.has(pageId)) return idMap.get(pageId);
  if (pageId) {
    const safePageId = pageId.replace(/[^a-zA-Z0-9_-]+/g, '');
    if (safePageId) return `${prefix}_${safePageId}`;
  }
  return slugifyFallback(title, index + 1);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.xmlPath || !args.forkedBy || (!args.interwiki && (!args.sourceWiki || !args.baseUrl))) {
    console.error(
      'Usage: node scripts/import-mw-xml.mjs <export.xml> --forked-by <editor_id> [--interwiki prefix | --source-wiki "OldWiki" --base-url "https://example.org/wiki/"] [--source-license "CC BY-SA 4.0"] [--id-map map.yaml] [--out-dir data/entities] [--force]'
    );
    if (!args.forkedBy) {
      console.error('Error: --forked-by is required (e.g., --forked-by hogehoge).');
    }
    process.exit(1);
  }

  const idMap = loadIdMap(args.idMapPath);
  const idPrefix = asciiSlug(args.interwiki) || asciiSlug(args.sourceWiki) || 'mw';

  const xmlText = fs.readFileSync(args.xmlPath, 'utf-8').replace(/^\uFEFF/, '');
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: false,
  });
  const doc = parser.parse(xmlText);
  const pages = asArray(doc?.mediawiki?.page);

  const today = new Date().toISOString().slice(0, 10);
  const usedIds = new Set();
  const plannedWrites = [];
  let skippedRedirects = 0;

  pages.forEach((page, index) => {
    const ns = String(page?.ns ?? '0').trim();
    if (ns !== '0') return;

    const title = String(page?.title ?? '').trim();
    if (!title) return;

    const pageId = extractTextValue(page?.id).trim();
    const revisions = asArray(page?.revision);
    if (revisions.length === 0) return;

    const contributors = new Map();
    let anonEdits = 0;
    let latestText = '';
    let latestRevId = null;
    let latestTimestamp = null;

    for (const rev of revisions) {
      const contrib = rev?.contributor;
      if (contrib) {
        // U2: Determine anonymous edits strictly by <ip> element presence; never misclassify <username>
        const hasIpEl = contrib.ip !== undefined && contrib.ip !== null;
        const uname = extractTextValue(contrib.username).trim();
        const ipVal = extractTextValue(contrib.ip).trim();
        if (uname) {
          contributors.set(uname, (contributors.get(uname) || 0) + 1);
        } else if (hasIpEl || ipVal) {
          anonEdits += 1;
        }
      }
      const txt = extractTextValue(rev?.text);
      if (txt) {
        latestText = txt;
        latestRevId = rev?.id ? String(rev.id).trim() : latestRevId;
        latestTimestamp = rev?.timestamp ? String(rev.timestamp).trim() : latestTimestamp;
      }
    }

    if (!latestText.trim()) return;
    if (REDIRECT_RE.test(latestText)) {
      skippedRedirects += 1;
      return;
    }

    const contribList = Array.from(contributors.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, edits]) => ({ name, edits }));
    if (anonEdits > 0) {
      contribList.push({ name: '匿名編集者', edits: anonEdits });
    }

    const baseId = resolveEntityId({ title, pageId, prefix: idPrefix, idMap, index });
    let entityId = baseId;
    let suffix = 2;
    while (usedIds.has(entityId)) {
      entityId = `${baseId}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(entityId);

    const folder = path.join(args.outDir, entityId);
    const needsReview = LICENSE_ALERT_RE.test(latestText);
    const encodedTitle = encodeURIComponent(title.replace(/ /g, '_'));
    const directUrl = args.baseUrl ? `${args.baseUrl.replace(/\/+$/, '')}/${encodedTitle}` : null;
    const directPermalink =
      directUrl && latestRevId ? `${directUrl}?oldid=${encodeURIComponent(latestRevId)}` : null;

    const importHistoryEntry = {
      date: today,
      editor: args.forkedBy,
      kind: 'import',
      summary: '外部Wikiから CC BY-SA 4.0 条件に基づき初期引用（未整形・guides/mediawiki_to_data.md を参照）',
      ...(args.interwiki ? { interwiki: args.interwiki } : {}),
      ...(args.sourceWiki ? { source_wiki: args.sourceWiki } : {}),
      source_title: title,
      ...(pageId ? { source_page_id: pageId } : {}),
      ...(directUrl ? { source_url: directUrl } : {}),
      ...(latestRevId ? { source_revision_id: latestRevId } : {}),
      ...(latestTimestamp ? { source_revision_timestamp: latestTimestamp } : {}),
      ...(directPermalink ? { source_permalink: directPermalink } : {}),
      source_license: args.sourceLicense,
      license: 'CC BY-SA 4.0',
      license_url: args.licenseUrl,
      needs_license_review: needsReview,
      original_contributors: contribList,
      quoted_body: latestText.trim(),
    };

    const sortKey = latestText.match(/\{\{\s*(?:DEFAULTSORT|デフォルトソート)\s*:\s*([^{}|]+)/i)?.[1].trim();

    const meta = {
      id: entityId,
      type: 'uncategorized',
      name: title,
      ...(sortKey ? { sort_key: sortKey } : {}),
      aliases: [],
      deprecated_aliases: [],
      link_mode: 'auto',
      canon_level: 'provisional',
      status: '移行確認待ち',
      categories: [],
      region: '未分類',
      era: '未分類',
      primary_author: null,
      contributors: [],
      edit_history: [importHistoryEntry],
      reviewed_by: null,
      reviewed_at: null,
      addenda: [],
    };

    const bodyWithFrontmatter = [
      '---',
      'role: human_canonical_body',
      'body_kind: factsheet',
      'canonical: true',
      'ai_direct_edit: forbidden',
      'import_status: raw_wikitext',
      '---',
      latestText.trim(),
      '',
    ].join('\n');

    plannedWrites.push({ entityId, title, folder, meta, bodyWithFrontmatter });
  });

  // U1: Pre-check all target folders before writing anything
  if (!args.force) {
    const collisions = plannedWrites.filter((p) => fs.existsSync(p.folder));
    if (collisions.length > 0) {
      console.error('Error: Existing entity folder(s) detected. Aborting without writing any files.');
      for (const c of collisions) {
        console.error(`  - ${c.folder} (source page: "${c.title}")`);
      }
      console.error('Pass --force if you intentionally want to overwrite existing folders.');
      process.exit(1);
    }
  }

  fs.mkdirSync(args.outDir, { recursive: true });
  for (const item of plannedWrites) {
    fs.mkdirSync(item.folder, { recursive: true });
    fs.writeFileSync(path.join(item.folder, 'meta.yaml'), yaml.dump(item.meta, { lineWidth: -1 }), 'utf-8');
    fs.writeFileSync(path.join(item.folder, 'body.md'), item.bodyWithFrontmatter, 'utf-8');
  }

  console.log(`Imported ${plannedWrites.length} pages into ${args.outDir} (skipped ${skippedRedirects} redirects).`);
}

main();
