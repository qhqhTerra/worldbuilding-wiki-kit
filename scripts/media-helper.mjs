/**
 * Deterministic media discovery, SVG safety inspection, copying (data/ -> public/media/),
 * and Wikimedia Commons (Plan A-2) URL helper.
 *
 * Security & portability guarantees:
 * - Copies ONLY allowed image extensions from data/media/ and data/entities/<folder>/.
 * - Cleans public/media/ on every build so deleted source images never linger.
 * - Inspects .svg files with htmlparser2 and rejects scripts, event handlers, foreignObject,
 *   embeds, or non-fragment external/script URLs.
 * - Detects case mismatches (e.g. Flag.png vs flag.png) on case-insensitive filesystems (Windows)
 *   so Linux/GitHub Pages 404s are caught at build time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Parser } from 'htmlparser2';

export const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.svg',
]);

/** Formats that Astro makes smaller copies of. SVG needs none, and a GIF could lose its animation. */
const RESIZABLE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);

const FORBIDDEN_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'applet',
  'frame',
  'frameset',
]);

const DANGEROUS_STYLE_RE = /(javascript:|vbscript:|expression\s*\(|@import|url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:|javascript:))/i;

/**
 * Inspect an SVG file for XSS vectors (scripts, on* handlers, foreignObject, external/script hrefs).
 * Returns { safe: boolean, reasons: string[] }.
 */
export function validateSvgSafety(svgText) {
  const reasons = new Set();
  if (!svgText || typeof svgText !== 'string') {
    return { safe: false, reasons: ['empty SVG content'] };
  }

  let inStyleTag = false;
  let styleBuf = '';

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        if (FORBIDDEN_SVG_TAGS.has(tag)) {
          reasons.add(`forbidden <${tag}> element`);
        }
        if (tag === 'style') {
          inStyleTag = true;
          styleBuf = '';
        }
        for (const [rawAttr, rawVal] of Object.entries(attribs || {})) {
          const attr = rawAttr.toLowerCase();
          const val = String(rawVal || '').trim();
          if (attr.startsWith('on')) {
            reasons.add(`event handler attribute "${attr}"`);
          }
          if (attr === 'href' || attr === 'xlink:href' || attr === 'src') {
            // Allow only internal fragment references (e.g. #grad1) inside SVGs
            if (val && !val.startsWith('#')) {
              reasons.add(`non-fragment URL in ${attr}="${val.slice(0, 60)}"`);
            }
          }
          if (attr === 'style' && DANGEROUS_STYLE_RE.test(val)) {
            reasons.add('dangerous CSS expression/URL in style attribute');
          }
        }
      },
      ontext(txt) {
        if (inStyleTag) styleBuf += txt;
      },
      onclosetag(name) {
        if (name.toLowerCase() === 'style') {
          if (DANGEROUS_STYLE_RE.test(styleBuf)) {
            reasons.add('dangerous CSS expression/URL in <style>');
          }
          inStyleTag = false;
          styleBuf = '';
        }
      },
    },
    { xmlMode: true, decodeEntities: true }
  );

  parser.write(svgText);
  parser.end();

  return { safe: reasons.size === 0, reasons: Array.from(reasons) };
}

function toPosixRel(relPath) {
  return relPath.split(path.sep).join('/');
}

export function encodePathSegments(posixPath) {
  return posixPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function makeMediaAnchorId(key) {
  const clean = String(key || '')
    .replace(/^\/+/, '')
    .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `media_${clean || 'item'}`;
}

function walkImagesRecursive(rootDir, currentDir = rootDir, acc = []) {
  if (!fs.existsSync(currentDir)) return acc;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkImagesRecursive(rootDir, full, acc);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
        acc.push({
          fullPath: full,
          relPosix: toPosixRel(path.relative(rootDir, full)),
          ext,
        });
      }
    }
  }
  return acc;
}

/**
 * Clean public/media/ and copy all safe image files from data/media/ and data/entities/<folder>/.
 * Returns registries for exact & case-insensitive lookup plus media index items.
 */
export function collectAndCopyMedia({ dataDir, entitiesDir, publicDir, generatedDir, basePrefix, warnings, imagePages = false }) {
  const publicMediaDir = path.join(publicDir, 'media');
  for (const dir of [publicMediaDir, path.join(generatedDir, 'media')]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.mkdirSync(publicMediaDir, { recursive: true });

  const sharedExact = new Map(); // relPosix -> record
  const sharedLower = new Map(); // relPosix.toLowerCase() -> relPosix
  const entityExact = new Map(); // `${folder}/${relPosix}` -> record
  const entityLower = new Map(); // lower -> `${folder}/${relPosix}`
  const allRecords = [];
  const usedIds = new Set();

  /** Different files can reduce to the same id ("a b.png" and "a_b.png"), so number the later ones. */
  function makeUniqueId(publicRel) {
    const first = makeMediaAnchorId(publicRel);
    let id = first;
    for (let n = 2; usedIds.has(id); n += 1) id = `${first}_${n}`;
    usedIds.add(id);
    return id;
  }

  function tryCopyRecord({ srcFull, destFull, publicRel, repoRel, scope, entityFolder, fileRel }) {
    const ext = path.extname(srcFull).toLowerCase();
    if (ext === '.svg') {
      const svgText = fs.readFileSync(srcFull, 'utf-8');
      const check = validateSvgSafety(svgText);
      if (!check.safe) {
        warnings.push(
          `[WARN] Rejected unsafe SVG "${repoRel}" (${check.reasons.join('; ')}); file was not copied to public/media/.`
        );
        return null;
      }
    }
    fs.mkdirSync(path.dirname(destFull), { recursive: true });
    fs.copyFileSync(srcFull, destFull);
    if (RESIZABLE_EXTENSIONS.has(ext)) {
      // public/ is served as it is; Astro resizes only images under src/
      const assetFull = path.join(generatedDir, ...publicRel.split('/'));
      fs.mkdirSync(path.dirname(assetFull), { recursive: true });
      fs.copyFileSync(srcFull, assetFull);
    }

    const id = makeUniqueId(publicRel);
    const pageSlug = id.replace(/^media_media_/, '');
    const record = {
      id,
      page_slug: pageSlug,
      page_url: imagePages ? `${basePrefix}/image/${encodeURIComponent(pageSlug)}/` : '',
      scope, // 'shared' | 'entity'
      entity_folder: entityFolder || null,
      file_rel: fileRel,
      repo_rel: repoRel,
      public_rel: publicRel, // e.g. 'media/world_map.png' or 'media/entities/alphania/flag.png'
      public_url: `${basePrefix}/${encodePathSegments(publicRel)}`,
      ext,
      title: '',
      uploader: '', // who put it here
      author: '', // who made it; only when written
      license: '',
      source: '', // URL
      source_text: '', // plain text, when the source is not a URL
      description: '',
      used_in: [],
    };
    allRecords.push(record);
    return record;
  }

  // 1. Shared media: data/media/**
  const sharedMediaDir = path.join(dataDir, 'media');
  if (fs.existsSync(sharedMediaDir)) {
    for (const img of walkImagesRecursive(sharedMediaDir)) {
      const lower = img.relPosix.toLowerCase();
      if (sharedLower.has(lower) && sharedLower.get(lower) !== img.relPosix) {
        warnings.push(
          `[WARN] Case collision in data/media/: "${img.relPosix}" collides with "${sharedLower.get(lower)}" on case-insensitive filesystems.`
        );
      }
      const publicRel = `media/${img.relPosix}`;
      const rec = tryCopyRecord({
        srcFull: img.fullPath,
        destFull: path.join(publicDir, ...publicRel.split('/')),
        publicRel,
        repoRel: `data/media/${img.relPosix}`,
        scope: 'shared',
        entityFolder: null,
        fileRel: img.relPosix,
      });
      if (rec) {
        sharedExact.set(img.relPosix, rec);
        sharedLower.set(lower, img.relPosix);
      }
    }
  }

  // 2. Entity-local media: data/entities/<folder>/** (images only)
  if (fs.existsSync(entitiesDir)) {
    const folders = fs
      .readdirSync(entitiesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const folder of folders) {
      const folderDir = path.join(entitiesDir, folder);
      for (const img of walkImagesRecursive(folderDir)) {
        const key = `${folder}/${img.relPosix}`;
        const lower = key.toLowerCase();
        if (entityLower.has(lower) && entityLower.get(lower) !== key) {
          warnings.push(
            `[WARN] Case collision in data/entities/${folder}/: "${img.relPosix}" collides with "${entityLower.get(lower)}".`
          );
        }
        const publicRel = `media/entities/${folder}/${img.relPosix}`;
        const rec = tryCopyRecord({
          srcFull: img.fullPath,
          destFull: path.join(publicDir, ...publicRel.split('/')),
          publicRel,
          repoRel: `data/entities/${folder}/${img.relPosix}`,
          scope: 'entity',
          entityFolder: folder,
          fileRel: img.relPosix,
        });
        if (rec) {
          entityExact.set(key, rec);
          entityLower.set(lower, key);
        }
      }
    }
  }

  /**
   * Resolve a local image path written in an entity's body.md or meta.yaml.
   * Supports:
   * - "/media/foo.png" or "media/foo.png" -> data/media/foo.png
   * - "./flag.png", "flag.png", "maps/loc.png" -> data/entities/<folder>/...
   */
  function resolveLocalMedia(rawPath, entityFolder, contextLabel) {
    if (!rawPath) return null;
    const trimmed = String(rawPath).trim().replace(/\\/g, '/');
    if (!trimmed) return null;

    // Decode percent-encoded paths written in Markdown
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      decoded = trimmed;
    }

    // Reject path traversal outside media roots
    if (decoded.split('/').includes('..')) {
      warnings.push(`[WARN] ${contextLabel}: Image path "${rawPath}" contains disallowed ".." traversal.`);
      return null;
    }

    // Shared media path: /media/... or media/...
    if (decoded.startsWith('/media/') || decoded.startsWith('media/')) {
      const rel = decoded.replace(/^\/?media\/+/, '');
      if (sharedExact.has(rel)) return sharedExact.get(rel);
      const lowerHit = sharedLower.get(rel.toLowerCase());
      if (lowerHit) {
        warnings.push(
          `[WARN] ${contextLabel}: Image path "${rawPath}" case-mismatches actual file "data/media/${lowerHit}" (would 404 on Linux/GitHub Pages).`
        );
        return sharedExact.get(lowerHit);
      }
      warnings.push(`[WARN] ${contextLabel}: Local shared image not found: "data/media/${rel}".`);
      return null;
    }

    // Entity-local path: ./flag.png or flag.png or maps/loc.png
    if (entityFolder && !decoded.startsWith('/')) {
      const rel = decoded.replace(/^\.\//, '');
      const key = `${entityFolder}/${rel}`;
      if (entityExact.has(key)) return entityExact.get(key);
      const lowerHit = entityLower.get(key.toLowerCase());
      if (lowerHit) {
        const actualRel = lowerHit.slice(entityFolder.length + 1);
        warnings.push(
          `[WARN] ${contextLabel}: Image path "${rawPath}" case-mismatches actual file "data/entities/${entityFolder}/${actualRel}" (would 404 on Linux/GitHub Pages).`
        );
        return entityExact.get(lowerHit);
      }
      warnings.push(`[WARN] ${contextLabel}: Local entity image not found: "data/entities/${entityFolder}/${rel}".`);
      return null;
    }

    // Static fallback under public/ (excluding public/media/)
    if (decoded.startsWith('/')) {
      const relPub = decoded.replace(/^\/+/, '');
      const fullPub = path.join(publicDir, ...relPub.split('/'));
      if (fs.existsSync(fullPub) && fs.statSync(fullPub).isFile()) {
        return {
          id: makeMediaAnchorId(relPub),
          scope: 'public',
          public_rel: relPub,
          public_url: `${basePrefix}/${encodePathSegments(relPub)}`,
          file_rel: relPub,
          repo_rel: `public/${relPub}`,
          used_in: [],
        };
      }
      warnings.push(`[WARN] ${contextLabel}: Local image not found: "${rawPath}".`);
      return null;
    }

    return null;
  }

  return {
    allRecords,
    sharedExact,
    entityExact,
    resolveLocalMedia,
  };
}

/**
 * Parse Wikimedia Commons shorthand:
 *   "commons:Example.jpg"
 *   "commons:File:Example.jpg?width=800"
 */
export function parseCommonsSpec(rawSrc) {
  if (!rawSrc) return null;
  const trimmed = String(rawSrc).trim();
  const match = trimmed.match(/^commons:(.+)$/i);
  if (!match) return null;

  const rest = match[1].trim();
  const [rawFilePart, queryPart = ''] = rest.split('?');
  let fileName = rawFilePart.trim().replace(/^(?:File:|ファイル:)/i, '').trim();
  try {
    fileName = decodeURIComponent(fileName);
  } catch {
    // keep raw
  }
  if (!fileName || fileName.includes('/') || fileName.includes('\\')) return null;

  const normalized = fileName.replace(/ /g, '_');
  const params = new URLSearchParams(queryPart);
  const rawWidth = Number(params.get('width'));
  const width =
    Number.isFinite(rawWidth) && rawWidth >= 32 && rawWidth <= 2048 ? Math.floor(rawWidth) : 640;

  const encoded = encodeURIComponent(normalized);
  return {
    fileName,
    normalized,
    width,
    filePageUrl: `https://commons.wikimedia.org/wiki/File:${encoded}`,
    imageUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${encoded}?width=${width}`,
  };
}
