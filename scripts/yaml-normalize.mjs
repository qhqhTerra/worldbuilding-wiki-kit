/**
 * YAML post-parse normalization & scalar type coercion warnings.
 *
 * js-yaml's default schema parses unquoted dates (`date: 2026-12-20`) into JS Date objects
 * (whose String() varies by local timezone vs CI UTC) and numeric-looking identifiers
 * (`code: 0117`, `id: 2026`) into numbers.
 */

/**
 * Recursively convert all JS Date instances back to timezone-independent ISO strings:
 * - Midnight UTC dates -> "YYYY-MM-DD"
 * - Timestamps with time components -> full ISO-8601 UTC string
 */
export function normalizeYamlDates(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const isDateOnly =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    return isDateOnly ? value.toISOString().slice(0, 10) : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeYamlDates(item));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = normalizeYamlDates(v);
    }
    return out;
  }
  return value;
}

/**
 * Ensure a scalar field (e.g., id, code, name) is a string.
 * If YAML parsed it as number/boolean, convert to string and emit a single-line [WARN].
 */
export function coerceStringField(obj, field, fileLabel, warnings) {
  if (!obj || obj[field] === undefined || obj[field] === null) return;
  const val = obj[field];
  if (typeof val !== 'string') {
    warnings.push(
      `[WARN] ${fileLabel}: field "${field}" was parsed as ${typeof val} (${String(val)}); coerced to string (wrap in quotes in YAML to preserve exact formatting such as leading zeros).`
    );
    obj[field] = String(val);
  }
}

/**
 * Ensure every element in an array field (e.g., aliases, deprecated_aliases) is a string.
 */
export function coerceStringArrayField(obj, field, fileLabel, warnings) {
  if (!obj || !Array.isArray(obj[field])) return;
  obj[field] = obj[field].map((item, idx) => {
    if (item === undefined || item === null) return '';
    if (typeof item !== 'string') {
      warnings.push(
        `[WARN] ${fileLabel}: field "${field}[${idx}]" was parsed as ${typeof item} (${String(item)}); coerced to string (wrap in quotes in YAML).`
      );
      return String(item);
    }
    return item;
  });
}
