/**
 * Content licenses (data/licenses.yaml).
 *
 * Every name under `licenses` is chosen by the site; the kit has no built-in license. A page picks one with
 * `license: <name>` in meta.yaml, and pages without it use the one named by `default`.
 */
import { sanitizeHref } from './html-sanitizer.mjs';

/** Returns { licenses: Map<name, license>, defaultLicense }. A license is { id, name, url, text }. */
export function parseLicenses(rawObj, config, warnings) {
  const licenses = new Map();
  if (!rawObj?.licenses && !rawObj?.default) {
    // Sites written before data/licenses.yaml existed set one license in site.config.mjs
    if (!config.contentLicenseName) return { licenses, defaultLicense: null };
    const name = config.contentLicenseName;
    const text = '創作本文および設定データは特記なき限り {license} の下で公開されています。';
    return { licenses, defaultLicense: { id: name, name, url: sanitizeHref(config.contentLicenseUrl) || null, text } };
  }

  for (const [id, raw] of Object.entries(rawObj.licenses ?? {})) {
    const spec = raw && typeof raw === 'object' ? raw : { text: raw };
    const hasLink = Boolean(spec.name || spec.url);
    const url = spec.url ? sanitizeHref(String(spec.url)) || null : null;
    if (spec.url && !url) warnings.push(`[WARN] data/licenses.yaml "${id}": rejected unsafe url "${spec.url}".`);
    licenses.set(id, {
      id,
      name: String(spec.name ?? id),
      url,
      text: String(spec.text ?? (hasLink ? '{license}' : '')).trim(),
    });
  }

  const defaultId = String(rawObj.default ?? '').trim();
  if (defaultId && !licenses.has(defaultId)) {
    warnings.push(`[WARN] data/licenses.yaml: default "${defaultId}" is not defined under "licenses"; no license is shown.`);
  }
  return { licenses, defaultLicense: licenses.get(defaultId) ?? null };
}

/** The license of a page. An undefined name shows nothing: showing the default could state a wrong license. */
export function resolveEntityLicense(entity, { licenses, defaultLicense }, warnings) {
  const id = String(entity.license ?? '').trim();
  if (!id) return defaultLicense;
  if (!licenses.has(id)) {
    warnings.push(`[WARN] Entity "${entity.id}" uses undefined license "${id}" (data/licenses.yaml); no license is shown.`);
  }
  return licenses.get(id) ?? null;
}

/** One-line form for JSON and llms.txt: the license name if the text mentions it, otherwise the text itself. */
export function licenseToPlainText(license) {
  return license?.text.includes('{license}') ? license.name : license?.text || null;
}
