#!/usr/bin/env node
/**
 * Deterministic MediaWiki XML Importer (Node.js / zero LLM API calls)
 *
 * Extracts ONLY:
 * 1. Latest revision wikitext (discards full revision diffs)
 * 2. Contributor edit counts (with IP anonymization) & CC attribution metadata
 * 3. License alert flag (needs_license_review)
 *
 * Important attribution guardrail:
 * - Never assigns --forked-by as primary_author; preserves original contributors in import_meta.
 * - Leaves Infobox decomposition & wikitext cleanup to human editors + guides/mediawiki_to_data.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { XMLParser } from 'fast-xml-parser';

const IP_RE = /^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-fA-F:]+$/;
const REDIRECT_RE = /^\s*#(REDIRECT|転送)\s*\[\[/i;
const LICENSE_ALERT_RE = /(転載不可|無断転載|All Rights Reserved|CC BY-NC|非商用|独自ライセンス)/i;

function parseArgs(argv) {
  const args = {
    xmlPath: '',
    sourceWiki: '',
    baseUrl: '',
    sourceLicense: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    forkedBy: 'user_alpha',
    outDir: path.join('data', 'entities'),
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source-wiki') args.sourceWiki = argv[++i] || '';
    else if (a === '--base-url') args.baseUrl = argv[++i] || '';
    else if (a === '--source-license') args.sourceLicense = argv[++i] || 'CC BY-SA 4.0';
    else if (a === '--license-url') args.licenseUrl = argv[++i] || args.licenseUrl;
    else if (a === '--forked-by') args.forkedBy = argv[++i] || 'user_alpha';
    else if (a === '--out-dir') args.outDir = argv[++i] || args.outDir;
    else if (!a.startsWith('--') && !args.xmlPath) args.xmlPath = a;
  }
  return args;
}

function asArray(val) {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function slugify(title, idx) {
  const ascii = title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  return ascii || `imported_${String(idx).padStart(3, '0')}`;
}

function extractTextValue(node) {
  if (typeof node === 'string') return node;
  if (node && typeof node === 'object' && typeof node['#text'] === 'string') return node['#text'];
  return '';
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.xmlPath || !args.sourceWiki || !args.baseUrl) {
    console.error(
      'Usage: node scripts/import-mw-xml.mjs <export.xml> --source-wiki "OldWiki" --base-url "https://example.org/wiki/" [--source-license "CC BY-SA 4.0"] [--forked-by user_alpha]'
    );
    process.exit(1);
  }

  const xmlText = fs.readFileSync(args.xmlPath, 'utf-8');
  const parser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: false,
  });
  const doc = parser.parse(xmlText);
  const pages = asArray(doc?.mediawiki?.page);

  fs.mkdirSync(args.outDir, { recursive: true });
  const today = new Date().toISOString().slice(0, 10);

  let imported = 0;
  let skippedRedirects = 0;
  const usedIds = new Set();

  pages.forEach((page, index) => {
    const ns = String(page?.ns ?? '0').trim();
    if (ns !== '0') return;

    const title = String(page?.title ?? '').trim();
    if (!title) return;

    const revisions = asArray(page?.revision);
    if (revisions.length === 0) return;

    const contributors = new Map();
    let anonEdits = 0;
    let latestText = '';

    for (const rev of revisions) {
      const contrib = rev?.contributor;
      if (contrib) {
        const uname = extractTextValue(contrib.username).trim();
        const ip = extractTextValue(contrib.ip).trim();
        if (uname && !IP_RE.test(uname)) {
          contributors.set(uname, (contributors.get(uname) || 0) + 1);
        } else if (ip || uname) {
          anonEdits += 1;
        }
      }
      const txt = extractTextValue(rev?.text);
      if (txt) latestText = txt;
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

    let entityId = slugify(title, index + 1);
    while (usedIds.has(entityId)) {
      entityId = `${entityId}_${index + 1}`;
    }
    usedIds.add(entityId);

    const folder = path.join(args.outDir, entityId);
    fs.mkdirSync(folder, { recursive: true });

    const needsReview = LICENSE_ALERT_RE.test(latestText);
    const encodedTitle = encodeURIComponent(title.replace(/ /g, '_'));

    const meta = {
      id: entityId,
      type: 'uncategorized',
      name: title,
      aliases: [],
      link_mode: 'auto',
      status: '移行確認待ち',
      categories: [],
      region: '未分類',
      era: '未分類',
      primary_author: null,
      reviewed_by: null,
      reviewed_at: null,
      addenda: [],
      import_meta: {
        source_wiki: args.sourceWiki,
        source_url: `${args.baseUrl.replace(/\/+$/, '')}/${encodedTitle}`,
        retrieved_at: today,
        forked_by: args.forkedBy,
        modified: true,
        modification_note: 'MediaWiki XMLダンプから初期抽出（整形は guides/mediawiki_to_data.md を参照）',
        source_license: args.sourceLicense,
        license: 'CC BY-SA 4.0',
        license_url: args.licenseUrl,
        needs_license_review: needsReview,
        original_contributors: contribList,
      },
    };

    const bodyWithFrontmatter = [
      '---',
      'role: human_canonical_body',
      'canonical: true',
      'ai_direct_edit: forbidden',
      'import_status: raw_wikitext',
      'license: CC-BY-SA-4.0',
      '---',
      latestText.trim(),
      '',
    ].join('\n');

    fs.writeFileSync(path.join(folder, 'meta.yaml'), yaml.dump(meta, { lineWidth: -1 }), 'utf-8');
    fs.writeFileSync(path.join(folder, 'body.md'), bodyWithFrontmatter, 'utf-8');
    imported += 1;
  });

  console.log(`Imported ${imported} pages into ${args.outDir} (skipped ${skippedRedirects} redirects).`);
}

main();
