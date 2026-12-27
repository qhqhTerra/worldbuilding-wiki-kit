/**
 * Fixed Vocabulary Validation (data/vocabularies.yaml) and
 * Per-Type Infobox Configuration (data/infobox.yaml).
 */

/** Parse optional data/vocabularies.yaml into { field: [value, ...] }, keeping the written order. */
export function parseVocabularies(vocabRaw) {
  if (!vocabRaw || typeof vocabRaw !== 'object') return {};
  const source =
    vocabRaw.vocabularies && typeof vocabRaw.vocabularies === 'object' && !Array.isArray(vocabRaw.vocabularies)
      ? vocabRaw.vocabularies
      : vocabRaw;

  return Object.fromEntries(
    Object.entries(source)
      .filter(([, vals]) => Array.isArray(vals))
      .map(([field, vals]) => [field, vals.map((v) => String(v).trim()).filter(Boolean)])
  );
}

/** Validate entity metadata fields against the vocabularies. Fields that are not listed are not checked. */
export function validateVocabularies(entities, vocabularies, warnings) {
  const allowedByField = new Map(Object.entries(vocabularies).map(([field, vals]) => [field, new Set(vals)]));

  for (const e of entities) {
    for (const [field, allowedSet] of allowedByField.entries()) {
      const raw = e[field];
      if (raw === undefined || raw === null || raw === '') continue;
      if (Array.isArray(raw)) {
        for (const item of raw) {
          const s = String(item || '').trim();
          if (s && !allowedSet.has(s)) {
            warnings.push(
              `[WARN] Entity "${e.id}": field "${field}" value "${s}" is not in data/vocabularies.yaml.`
            );
          }
        }
      } else {
        const s = String(raw).trim();
        if (s && !allowedSet.has(s)) {
          warnings.push(
            `[WARN] Entity "${e.id}": field "${field}" value "${s}" is not in data/vocabularies.yaml.`
          );
        }
      }
    }
  }
}

export const DEFAULT_INFOBOX_CONFIG = {
  default: [
    { key: 'region', label: '地域' },
    { key: 'era', label: '時代' },
    { key: 'government', label: '政体' },
    { key: 'capital', label: '首都' },
    { key: 'population', label: '人口', format: 'number', unit: '人' },
    { key: 'area_km2', label: '面積', format: 'number', unit: ' km²' },
    { key: 'density_per_km2', label: '人口密度', unit: ' 人/km²', hide_when_empty: true },
    { key: 'activity_status', label: '稼働状態' },
  ],
  types: {},
};

function normalizeFieldList(rawList, contextLabel, warnings) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim();
    const label = String(item.label || key).trim();
    if (!key) {
      warnings.push(`[WARN] ${contextLabel}: infobox field entry is missing "key".`);
      continue;
    }
    out.push({
      key,
      label,
      format: item.format ? String(item.format).trim() : '',
      unit: item.unit !== undefined && item.unit !== null ? String(item.unit) : '',
      hide_when_empty: Boolean(item.hide_when_empty),
    });
  }
  return out;
}

/**
 * Parse optional data/infobox.yaml; falls back to DEFAULT_INFOBOX_CONFIG if absent.
 */
export function parseInfoboxConfig(rawObj, hasFile, warnings) {
  if (!hasFile || !rawObj || typeof rawObj !== 'object') {
    return DEFAULT_INFOBOX_CONFIG;
  }
  const defaultFields = Array.isArray(rawObj.default)
    ? normalizeFieldList(rawObj.default, 'data/infobox.yaml default', warnings)
    : DEFAULT_INFOBOX_CONFIG.default;

  const types = {};
  if (rawObj.types && typeof rawObj.types === 'object') {
    for (const [typeName, fieldList] of Object.entries(rawObj.types)) {
      types[String(typeName).trim()] = normalizeFieldList(
        fieldList,
        `data/infobox.yaml types.${typeName}`,
        warnings
      );
    }
  }
  return { default: defaultFields, types };
}

function formatScalarValue(val, format, unit = '') {
  if (val === null || val === undefined || val === '') return '';
  if (Array.isArray(val)) {
    const joined = val.map((v) => formatScalarValue(v, format, '')).filter(Boolean).join('、');
    return joined ? `${joined}${unit}` : '';
  }
  if (typeof val === 'object') {
    const joined = Object.entries(val)
      .map(([k, v]) => `${k}: ${formatScalarValue(v, '', '')}`)
      .join(' / ');
    return joined ? `${joined}${unit}` : '';
  }
  if (format === 'number' && typeof val === 'number' && Number.isFinite(val)) {
    return `${val.toLocaleString('ja-JP')}${unit}`;
  }
  return `${String(val)}${unit}`;
}

/**
 * Build display rows for an entity's Infobox based on its `type` and data/infobox.yaml.
 * Works seamlessly with both standard meta.yaml top-level keys and extra_infobox.
 */
export function buildEntityInfoboxRows(entity, infoboxConfig) {
  const fields =
    entity.type && infoboxConfig.types && Array.isArray(infoboxConfig.types[entity.type])
      ? infoboxConfig.types[entity.type]
      : infoboxConfig.default || DEFAULT_INFOBOX_CONFIG.default;

  const rows = [];
  for (const f of fields) {
    const rawVal = entity[f.key];
    const isEmpty =
      rawVal === undefined ||
      rawVal === null ||
      rawVal === '' ||
      (Array.isArray(rawVal) && rawVal.length === 0);
    const formatted = isEmpty ? '' : formatScalarValue(rawVal, f.format, f.unit);
    rows.push({
      key: f.key,
      label: f.label,
      formatted,
      is_empty: isEmpty,
      hide_when_empty: Boolean(f.hide_when_empty),
    });
  }
  return rows;
}
