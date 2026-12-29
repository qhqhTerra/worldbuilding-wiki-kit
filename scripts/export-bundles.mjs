#!/usr/bin/env node
/**
 * LLM / NotebookLM Bundle Exporter with `export` switch filtering (main / separate / exclude).
 *
 * Can be called programmatically by scripts/compile-db.mjs or run standalone (`npm run export:bundles`).
 * Outputs to public/bundles/:
 * - all-main.md           (all entities with page export=main, with exclude/separate sections removed)
 * - all-separate.md       (entities with page export=separate + separated sections from main entities)
 * - by-region/<slug>.md   (regional bundles of main content, ready for NotebookLM sources)
 * - by-type/<slug>.md     (type-based bundles of main content)
 * - index.json            (manifest of generated bundles)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchSectionLabels, mostStrictExport } from './labels-and-messages.mjs';

/**
 * Split a Markdown body according to section label `export` switches (main / separate / exclude).
 * Section labels apply to ## / ### headings only (same scoping as section auto-link exclusion).
 * Respects fenced code blocks and heading hierarchy.
 */
export function splitBodyBySectionExport(bodyMd, sectionRules) {
  if (!bodyMd) return { mainMd: '', separateSections: [] };
  if (!Array.isArray(sectionRules) || sectionRules.length === 0) {
    return { mainMd: bodyMd.trim(), separateSections: [] };
  }

  const lines = bodyMd.replace(/\r\n/g, '\n').split('\n');
  const mainLines = [];
  const separateSections = [];

  let inCodeFence = false;
  let fenceChar = '';
  let activeMode = 'main';
  let activeLevel = 0;
  let currentSeparate = null;

  function flushSeparate() {
    if (currentSeparate) {
      const md = currentSeparate.lines.join('\n').trim();
      if (md) separateSections.push({ heading: currentSeparate.heading, md });
      currentSeparate = null;
    }
  }

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(```|~~~)/);
    if (fenceMatch) {
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = fenceMatch[1];
      } else if (fenceMatch[1] === fenceChar) {
        inCodeFence = false;
        fenceChar = '';
      }
    }

    if (!inCodeFence) {
      const headingMatch = line.match(/^(#{2,3})\s+(.+?)\s*$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const headingText = headingMatch[2].trim();
        const matched = matchSectionLabels(headingText, sectionRules);
        const headingExport = matched.length > 0 ? mostStrictExport(matched.map((r) => r.export)) : 'main';

        if (headingExport !== 'main') {
          flushSeparate();
          activeMode = headingExport;
          activeLevel = level;
          if (headingExport === 'separate') {
            currentSeparate = { heading: headingText, lines: [line] };
          }
          continue;
        } else if (activeMode !== 'main' && level <= activeLevel) {
          flushSeparate();
          activeMode = 'main';
          activeLevel = 0;
        }
      }
    }

    if (activeMode === 'main') {
      mainLines.push(line);
    } else if (activeMode === 'separate' && currentSeparate) {
      currentSeparate.lines.push(line);
    }
    // activeMode === 'exclude' -> dropped completely
  }

  flushSeparate();

  return {
    mainMd: mainLines.join('\n').trim(),
    separateSections,
  };
}

const FOOTNOTE_DEF = /^\[\^([^\]]+)\]:\s*\S/;
const FOOTNOTE_REF = /\[\^([^\]]+)\]/g;

/** Pair each line with whether it belongs to a fenced code block (fence lines included). */
function markCodeLines(md) {
  let fenceChar = '';
  return md.split('\n').map((line) => {
    const fence = line.match(/^\s*(```|~~~)/)?.[1];
    if (!fence) return { line, inCode: fenceChar !== '' };
    if (!fenceChar) fenceChar = fence;
    else if (fence === fenceChar) fenceChar = '';
    return { line, inCode: true };
  });
}

/** Apply `fn` to the parts of a line that are outside inline code spans. */
function replaceOutsideInlineCode(line, fn) {
  return line
    .split(/(``.+?``|`[^`]+`)/)
    .map((part, i) => (i % 2 === 1 ? part : fn(part)))
    .join('');
}

function collectFootnoteRefs(md) {
  const keys = new Set();
  for (const { line, inCode } of markCodeLines(md)) {
    if (inCode) continue;
    replaceOutsideInlineCode(line, (text) => {
      for (const m of text.matchAll(FOOTNOTE_REF)) keys.add(m[1].trim());
      return text;
    });
  }
  return keys;
}

/**
 * Prefix defined footnote keys with the entity id (`[^1]` -> `[^alphania-1]`) so that footnotes
 * from different entities stay distinct when bodies are concatenated into one bundle file.
 * Footnote syntax inside code (fenced or inline) is left verbatim.
 */
function namespaceFootnotes(bodyMd, entityId) {
  const lines = markCodeLines(bodyMd.replace(/\r\n/g, '\n'));
  const definedKeys = new Set();
  for (const { line, inCode } of lines) {
    const defMatch = !inCode && line.match(FOOTNOTE_DEF);
    if (defMatch) definedKeys.add(defMatch[1].trim());
  }
  if (definedKeys.size === 0) return bodyMd;

  const rename = (text) =>
    text.replace(FOOTNOTE_REF, (full, rawKey) => {
      const key = rawKey.trim();
      return definedKeys.has(key) ? `[^${entityId}-${key}]` : full;
    });
  return lines.map(({ line, inCode }) => (inCode ? line : replaceOutsideInlineCode(line, rename))).join('\n');
}

/**
 * Split a body by section `export`, re-attaching footnote definitions to the parts that reference them.
 * Definitions usually sit at the end of the body, so they would otherwise follow the last section only.
 * Bodies without separated / excluded sections are returned unchanged.
 */
function splitBodyWithFootnotes(bodyMd, sectionRules) {
  const normalized = bodyMd.replace(/\r\n/g, '\n');
  const plain = splitBodyBySectionExport(normalized, sectionRules);
  if (plain.separateSections.length === 0 && plain.mainMd === normalized.trim()) {
    return { mainMd: plain.mainMd, separateMd: '' };
  }

  const definitions = new Map();
  const bodyLines = [];
  for (const { line, inCode } of markCodeLines(normalized)) {
    const defMatch = !inCode && line.match(FOOTNOTE_DEF);
    if (defMatch) definitions.set(defMatch[1].trim(), line);
    else bodyLines.push(line);
  }

  function attachDefinitions(md) {
    const usedKeys = collectFootnoteRefs(md);
    // A Set visits keys added while iterating, so sources cited by other sources are followed too
    for (const key of usedKeys) {
      if (definitions.has(key)) collectFootnoteRefs(definitions.get(key)).forEach((k) => usedKeys.add(k));
    }
    const used = Array.from(definitions).filter(([key]) => usedKeys.has(key)).map(([, line]) => line);
    return used.length > 0 ? `${md}\n\n${used.join('\n')}` : md;
  }

  const { mainMd, separateSections } = splitBodyBySectionExport(bodyLines.join('\n'), sectionRules);
  return {
    mainMd: attachDefinitions(mainMd),
    separateMd: attachDefinitions(separateSections.map((s) => s.md).join('\n\n')),
  };
}

function makeBundleSlug(raw, usedSlugs) {
  const trimmed = String(raw || '').trim() || 'uncategorized';
  let slug = trimmed
    .replace(/\s+/g, '_')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) slug = 'group';
  let candidate = slug;
  let n = 2;
  while (usedSlugs.has(candidate.toLowerCase())) {
    candidate = `${slug}_${n++}`;
  }
  usedSlugs.add(candidate.toLowerCase());
  return candidate;
}

function renderEntityMarkdownBlock(e, bodyText) {
  const lines = [];
  const codePrefix = e.code ? `[${e.code}] ` : '';
  lines.push(`# ${codePrefix}${e.name} (\`${e.id}\`)`);
  const metaParts = [];
  if (e.type) metaParts.push(`種別: ${e.type}`);
  if (e.region) metaParts.push(`地域: ${e.region}`);
  if (e.era) metaParts.push(`時代: ${e.era}`);
  if (e.resolved_labels?.length > 0) {
    metaParts.push(`区分: ${e.resolved_labels.map((l) => l.text).join(' / ')}`);
  }
  if (metaParts.length > 0) lines.push(`- ${metaParts.join(' ｜ ')}`);
  if (e.aliases?.length > 0) lines.push(`- 別名: ${e.aliases.join('、')}`);
  lines.push('');
  if (bodyText) {
    lines.push(bodyText);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Generate public/bundles/ files from compiled entities & section rules.
 */
export function writeExportBundles({ entities, sectionRules, outputDir, siteName }) {
  if (fs.existsSync(outputDir)) {
    fs.rmSync(outputDir, { recursive: true, force: true });
  }
  const byRegionDir = path.join(outputDir, 'by-region');
  const byTypeDir = path.join(outputDir, 'by-type');
  fs.mkdirSync(byRegionDir, { recursive: true });
  fs.mkdirSync(byTypeDir, { recursive: true });

  const mainBlocks = [];
  const separateBlocks = [];
  const regionMap = new Map();
  const typeMap = new Map();

  for (const e of entities) {
    if (e.is_content === false) continue;
    const pageExport = e.export_mode || 'main';
    if (pageExport === 'exclude') continue;

    const fullBody = namespaceFootnotes(e.body_md || '', e.id);

    if (pageExport === 'separate') {
      separateBlocks.push(renderEntityMarkdownBlock(e, fullBody));
      continue;
    }

    // pageExport === 'main'
    const { mainMd, separateMd } = splitBodyWithFootnotes(fullBody, sectionRules);
    const block = renderEntityMarkdownBlock(e, mainMd);
    mainBlocks.push(block);

    const regionKey = String(e.region || '未分類').trim() || '未分類';
    if (!regionMap.has(regionKey)) regionMap.set(regionKey, []);
    regionMap.get(regionKey).push(block);

    const typeKey = String(e.type || 'uncategorized').trim() || 'uncategorized';
    if (!typeMap.has(typeKey)) typeMap.set(typeKey, []);
    typeMap.get(typeKey).push(block);

    if (separateMd) {
      separateBlocks.push(renderEntityMarkdownBlock(e, separateMd));
    }
  }

  const manifest = {
    generated_for: siteName || 'Worldbuilding Wiki Kit',
    files: [],
  };

  function writeBundle(relPath, title, blocks) {
    const content = [
      '---',
      'role: generated_llm_bundle',
      'canonical: false',
      `title: "${String(title).replace(/"/g, '\\"')}"`,
      `entity_count: ${blocks.length}`,
      '---',
      '',
      blocks.join('\n---\n\n'),
    ].join('\n');
    const full = path.join(outputDir, ...relPath.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf-8');
    manifest.files.push({
      path: `bundles/${relPath}`,
      title,
      count: blocks.length,
      bytes: Buffer.byteLength(content, 'utf-8'),
    });
  }

  writeBundle('all-main.md', `${siteName} — 全エンティティ（main出力）`, mainBlocks);
  writeBundle('all-separate.md', `${siteName} — 別枠・分離コンテンツ（separate出力）`, separateBlocks);

  const usedRegionSlugs = new Set();
  for (const [region, blocks] of Array.from(regionMap.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ja'))) {
    const slug = makeBundleSlug(region, usedRegionSlugs);
    writeBundle(`by-region/${slug}.md`, `${siteName} — 地域別: ${region}`, blocks);
  }

  const usedTypeSlugs = new Set();
  for (const [typeName, blocks] of Array.from(typeMap.entries()).sort((a, b) => a[0].localeCompare(b[0], 'en'))) {
    const slug = makeBundleSlug(typeName, usedTypeSlugs);
    writeBundle(`by-type/${slug}.md`, `${siteName} — 種別: ${typeName}`, blocks);
  }

  fs.writeFileSync(path.join(outputDir, 'index.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  return manifest;
}

// Standalone CLI execution (`node scripts/export-bundles.mjs`)
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dbPath = path.join(ROOT, 'src', 'generated', 'db.json');
  if (!fs.existsSync(dbPath)) {
    console.error('[ERROR] src/generated/db.json not found. Run `npm run compile` first.');
    process.exit(1);
  }
  const db = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
  const manifest = writeExportBundles({
    entities: db.entities || [],
    sectionRules: db.labels_config?.section || [],
    outputDir: path.join(ROOT, 'public', 'bundles'),
    siteName: db.config?.siteName || 'Worldbuilding Wiki Kit',
  });
  console.log(`Exported ${manifest.files.length} LLM bundle(s) to public/bundles/.`);
}
