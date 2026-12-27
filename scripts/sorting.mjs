/**
 * Display order of pages, using the language-aware collation built into JavaScript (Intl.Collator).
 *
 * Digits, Latin letters, kana and other scripts can be mixed. Kanji have no reading in the data, so they
 * follow kana unless the page has a `sort_key` (the equivalent of MediaWiki's DEFAULTSORT).
 */
const FALLBACK_LOCALE = 'ja';

/** Unknown locales would silently follow the settings of the building machine, so they are replaced. */
export function resolveSortLocale(locale, warnings) {
  try {
    if (Intl.Collator.supportedLocalesOf(locale).length > 0) return locale;
  } catch {
    // malformed language tag
  }
  warnings.push(`[WARN] site.config.mjs: unknown sortLocale "${locale}"; using "${FALLBACK_LOCALE}".`);
  return FALLBACK_LOCALE;
}

/** Compare by `sort_key`, or by the name without its namespace. The id makes the order always the same. */
export function createEntityComparator(locale) {
  const { compare } = new Intl.Collator(locale, { numeric: true });
  const keyOf = (e) => e.sort_key || e.base_name || e.name;
  return (a, b) => compare(keyOf(a), keyOf(b)) || compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
}
