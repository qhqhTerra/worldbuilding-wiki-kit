/** Order of the values of a field (region, type, era...) in filters and groups. */
import db from '../generated/db.json';

const collator = new Intl.Collator(db.config.sortLocale, { numeric: true });

/** Unique values: first in the order of data/vocabularies.yaml, then the others in language order. */
export function orderValues(field, values) {
  const present = new Set(values.filter(Boolean));
  const listed = (db.vocabularies[field] ?? []).filter((v) => present.has(v));
  const others = [...present].filter((v) => !listed.includes(v)).sort(collator.compare);
  return [...listed, ...others];
}
