/**
 * Links to pages about the site itself (copyright, about, disclaimer) at the bottom of every page.
 * As in MediaWiki, the names are decided first: a page that is not written yet is a red link.
 * There is no edit screen here, so a red link leads to the page that explains how to write one.
 */
export function resolveFooterPages({ raw, namespaceIndex, siteName, basePrefix, warnings }) {
  const written = Array.isArray(raw?.pages);
  const names = written ? raw.pages.map(String) : ['著作権', `${siteName}について`, '免責事項'].map((n) => `project:${n}`);
  const hrefOf = (page) => (page ? `${basePrefix}/wiki/${page.target_id}/` : null);

  const guide = namespaceIndex.parseTarget(String(raw?.red_link ?? 'help:記事の書き方'))?.page;
  if (raw?.red_link && !guide) warnings.push(`[WARN] data/navigation.yaml footer.red_link: page "${raw.red_link}" not found.`);

  return names.flatMap((name) => {
    const target = namespaceIndex.parseTarget(name);
    if (!target) {
      if (written) warnings.push(`[WARN] data/navigation.yaml footer.pages: "${name}" does not start with a namespace in data/namespaces.yaml; skipped.`);
      return [];
    }
    const { title, page } = target;
    return [{ id: page?.target_id ?? null, title, label: title.slice(title.indexOf(':') + 1), href: hrefOf(page ?? guide) }];
  });
}
