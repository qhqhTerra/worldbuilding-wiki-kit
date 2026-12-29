/**
 * Deterministic Page Marks (MediaWiki-style Page Status Indicators) helper.
 *
 * Supports two authority tiers without hardcoding specific community semantics:
 * 1. Registry-only important marks (default: allow_in_meta: false) — assigned exclusively via
 *    data/page_marks.yaml (which can be protected with GitHub CODEOWNERS / rulesets).
 * 2. Author-assignable ordinary marks (allow_in_meta: true) — can also be assigned from each
 *    entity's meta.yaml (`marks: [...]`).
 */
import crypto from 'node:crypto';
import { sanitizeHref } from './html-sanitizer.mjs';
import { withTrailingSlash } from './site-paths.mjs';

/**
 * Compute deterministic SHA-256 hash of body.md content (excluding frontmatter).
 * Normalizes BOM and CRLF -> LF so Windows and Linux produce identical digests.
 */
export function computeCanonicalBodyHash(bodyMd) {
  const normalized = String(bodyMd || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  return crypto.createHash('sha256').update(normalized, 'utf-8').digest('hex');
}

/**
 * Compare a recorded hash against the current SHA-256 hex digest.
 * Accepts full 64-char hex or >=8-char prefix, with or without "sha256:" prefix.
 * Returns 'unverified' | 'valid' | 'outdated'.
 */
export function verifyBodyHash(recordedHash, actualHex, hasBody) {
  if (!recordedHash) return 'unverified';
  const raw = String(recordedHash).trim().toLowerCase().replace(/^sha256:/, '');
  if (!raw) return 'unverified';
  if (!hasBody) return 'outdated';
  if (raw.length < 8 || !/^[0-9a-f]+$/.test(raw)) return 'outdated';
  return actualHex.startsWith(raw) ? 'valid' : 'outdated';
}

/**
 * Parse data/marks.yaml definitions while preserving declaration order.
 * Supports both mapping form (`marks: { id: { ... } }`) and array form (`marks: [{ id, ... }]`).
 */
export function parseMarkDefinitions({
  rawObj,
  basePrefix,
  mediaRegistry,
  validateInternalPath,
  warnings,
}) {
  const definitions = [];
  const defMap = new Map();
  if (!rawObj || typeof rawObj !== 'object' || !rawObj.marks) {
    return { definitions, defMap };
  }

  let rawEntries = [];
  if (Array.isArray(rawObj.marks)) {
    rawEntries = rawObj.marks.map((item) => [item?.id, item]);
  } else if (typeof rawObj.marks === 'object') {
    rawEntries = Object.entries(rawObj.marks);
  }

  let order = 0;
  for (const [rawId, item] of rawEntries) {
    const id = String(rawId || '').trim();
    if (!id || !item || typeof item !== 'object') continue;
    const label = String(item.label || '').trim();
    const rawIcon = String(item.icon || '').trim();
    const rawLink = String(item.link || '').trim();

    if (!label || !rawIcon || !rawLink) {
      warnings.push(`[WARN] data/marks.yaml: mark "${id}" requires "label", "icon", and "link"; skipped.`);
      continue;
    }

    // Icon must be a repository-local media file (reuses data/media/ copy & SVG safety guard)
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawIcon) || rawIcon.startsWith('//')) {
      warnings.push(`[WARN] data/marks.yaml: mark "${id}" icon "${rawIcon}" must be a repository-local path (e.g., /media/marks/icon.svg); skipped.`);
      continue;
    }
    const mediaRec = mediaRegistry.resolveLocalMedia(rawIcon, null, `data/marks.yaml (mark "${id}")`);
    if (!mediaRec) {
      warnings.push(`[WARN] data/marks.yaml: mark "${id}" icon "${rawIcon}" could not be resolved; skipped.`);
      continue;
    }
    if (item.license && !mediaRec.license) {
      mediaRec.license = String(item.license);
    }

    // Link follows navigation.yaml rules (internal path with basePrefix or safe external URL)
    let linkHref = '';
    let linkExternal = false;
    if (/^https?:\/\//i.test(rawLink)) {
      const safe = sanitizeHref(rawLink);
      if (!safe) {
        warnings.push(`[WARN] data/marks.yaml: mark "${id}" has unsafe link "${rawLink}"; skipped.`);
        continue;
      }
      linkHref = safe;
      linkExternal = true;
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawLink) || rawLink.startsWith('//')) {
      warnings.push(`[WARN] data/marks.yaml: mark "${id}" has disallowed link scheme "${rawLink}"; skipped.`);
      continue;
    } else {
      const normalizedPath = rawLink.startsWith('/') ? rawLink : `/${rawLink}`;
      if (typeof validateInternalPath === 'function') {
        validateInternalPath(normalizedPath, `data/marks.yaml mark "${id}"`);
      }
      linkHref = `${basePrefix}${withTrailingSlash(normalizedPath)}`;
      linkExternal = false;
    }

    const def = {
      id,
      order: order++,
      label,
      icon_raw: rawIcon,
      icon_url: mediaRec.public_url,
      icon_media_id: mediaRec.id,
      link_raw: rawLink,
      link_href: linkHref,
      link_external: linkExternal,
      license: item.license ? String(item.license) : '',
      allow_in_meta: Boolean(item.allow_in_meta),
      require_date: Boolean(item.require_date),
    };
    definitions.push(def);
    defMap.set(id, def);
  }

  return { definitions, defMap };
}

/**
 * Resolve page marks for all entities from:
 * 1. Central registry data/page_marks.yaml (authoritative for all marks)
 * 2. Entity meta.yaml `marks:` (ONLY when definition sets allow_in_meta: true)
 */
export function resolveEntityMarks({
  entities,
  entityMap,
  defMap,
  registryRaw,
  warnings,
}) {
  // Per-entity map: entityId -> Map<markId, assignment>
  const perEntity = new Map(entities.map((e) => [e.id, new Map()]));

  // 1. Central registry: data/page_marks.yaml
  const rawList = Array.isArray(registryRaw?.assignments)
    ? registryRaw.assignments
    : Array.isArray(registryRaw?.entries)
      ? registryRaw.entries
      : Array.isArray(registryRaw?.marks)
        ? registryRaw.marks
        : [];

  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const entityId = String(row.entity || row.entity_id || '').trim();
    const markId = String(row.mark || row.id || '').trim();
    if (!entityId || !markId) {
      warnings.push('[WARN] data/page_marks.yaml: assignment entry requires both "entity" and "mark".');
      continue;
    }
    if (!entityMap.has(entityId)) {
      warnings.push(`[WARN] data/page_marks.yaml: unknown entity "${entityId}" for mark "${markId}".`);
      continue;
    }
    const def = defMap.get(markId);
    if (!def) {
      warnings.push(`[WARN] data/page_marks.yaml: undefined mark "${markId}" assigned to "${entityId}"; ignored.`);
      continue;
    }

    const date = String(row.date || '').trim();
    if (def.require_date && !date) {
      warnings.push(`[WARN] data/page_marks.yaml: mark "${markId}" on "${entityId}" requires a "date".`);
    }

    const rawEvidence = row.evidence ? String(row.evidence).trim() : '';
    let evidence = rawEvidence;
    let evidenceUrl = null;
    if (rawEvidence && /^https?:\/\//i.test(rawEvidence)) {
      const safe = sanitizeHref(rawEvidence);
      if (safe) evidenceUrl = safe;
      else {
        warnings.push(`[WARN] data/page_marks.yaml: rejected unsafe evidence URL "${rawEvidence}" for "${entityId}/${markId}".`);
        evidence = '';
      }
    }

    const mapForEnt = perEntity.get(entityId);
    const candidate = {
      markId,
      source: 'registry',
      by: row.by ? String(row.by).trim() : '',
      date,
      evidence,
      evidence_url: evidenceUrl,
      hash: row.hash ? String(row.hash).trim() : '',
    };

    if (mapForEnt.has(markId)) {
      const prev = mapForEnt.get(markId);
      warnings.push(
        `[WARN] data/page_marks.yaml: duplicate assignment for (${entityId}, ${markId}); keeping the newer entry.`
      );
      if (candidate.date.localeCompare(prev.date) >= 0) {
        mapForEnt.set(markId, candidate);
      }
    } else {
      mapForEnt.set(markId, candidate);
    }
  }

  // 2. Entity meta.yaml `marks:` (allowed ONLY for definitions with allow_in_meta: true)
  for (const e of entities) {
    const rawMetaMarks = Array.isArray(e.marks) ? e.marks : [];
    const mapForEnt = perEntity.get(e.id);
    for (const item of rawMetaMarks) {
      let markId = '';
      let by = '';
      let date = '';
      let evidence = '';
      let hash = '';

      if (typeof item === 'string') {
        markId = item.trim();
      } else if (item && typeof item === 'object') {
        markId = String(item.mark || item.id || '').trim();
        by = item.by ? String(item.by).trim() : '';
        date = item.date ? String(item.date).trim() : '';
        evidence = item.evidence ? String(item.evidence).trim() : '';
        hash = item.hash ? String(item.hash).trim() : '';
      }
      if (!markId) continue;

      const def = defMap.get(markId);
      if (!def) {
        warnings.push(`[WARN] Entity "${e.id}" meta.yaml references undefined mark "${markId}"; ignored.`);
        continue;
      }
      if (!def.allow_in_meta) {
        warnings.push(
          `[WARN] Entity "${e.id}" meta.yaml attempts to assign registry-only mark "${markId}"; ignored (assign in data/page_marks.yaml instead).`
        );
        continue;
      }
      if (def.require_date && !date) {
        warnings.push(`[WARN] Entity "${e.id}" meta.yaml mark "${markId}" requires a "date".`);
      }
      if (mapForEnt.has(markId)) {
        // Registry assignment takes priority over meta.yaml
        continue;
      }

      let evidenceUrl = null;
      if (evidence && /^https?:\/\//i.test(evidence)) {
        const safe = sanitizeHref(evidence);
        if (safe) evidenceUrl = safe;
        else {
          warnings.push(`[WARN] Entity "${e.id}" meta.yaml mark "${markId}" has unsafe evidence URL.`);
          evidence = '';
        }
      }

      mapForEnt.set(markId, {
        markId,
        source: 'meta',
        by,
        date,
        evidence,
        evidence_url: evidenceUrl,
        hash,
      });
    }
  }

  // 3. Finalize resolved marks per entity in data/marks.yaml definition order, verifying optional hashes
  for (const e of entities) {
    const bodyHash = e.has_article ? computeCanonicalBodyHash(e.body_md) : null;
    e.body_sha256 = bodyHash;

    const assignedMap = perEntity.get(e.id);
    const resolved = [];

    for (const [markId, a] of assignedMap.entries()) {
      const def = defMap.get(markId);
      const status = verifyBodyHash(a.hash, bodyHash || '', Boolean(e.has_article));
      if (status === 'outdated') {
        const currentLabel = bodyHash ? `sha256:${bodyHash.slice(0, 16)} (full: ${bodyHash})` : '(no body.md)';
        warnings.push(
          `[WARN] Mark "${markId}" on entity "${e.id}" is outdated (body hash mismatch). Current body hash: ${currentLabel}`
        );
      }

      const detailParts = [];
      if (a.date) detailParts.push(a.date);
      if (status === 'outdated') detailParts.push('確認後に変更あり');
      const tooltip = detailParts.length > 0 ? `${def.label}（${detailParts.join('・')}）` : def.label;

      resolved.push({
        id: def.id,
        order: def.order,
        label: def.label,
        icon_url: def.icon_url,
        link_href: def.link_href,
        link_external: def.link_external,
        license: def.license,
        allow_in_meta: def.allow_in_meta,
        source: a.source,
        by: a.by || null,
        date: a.date || null,
        evidence: a.evidence || null,
        evidence_url: a.evidence_url || null,
        status, // 'valid' | 'outdated' | 'unverified'
        tooltip,
      });
    }

    resolved.sort((x, y) => x.order - y.order);
    e.resolved_marks = resolved.map(({ order, ...rest }) => rest);
  }
}
