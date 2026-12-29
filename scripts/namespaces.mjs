/**
 * Configurable page namespaces (data/namespaces.yaml).
 *
 * A page with `namespace: <id>` in meta.yaml is titled "<namespace name>:<name>" and is a different page
 * from an article of the same name. When [[X]] has no article, pages named X in `fallback: true` namespaces
 * are offered as small marks next to the red link. The kit knows nothing about what a namespace means.
 * `content: false` is for pages about the site itself (help): they stay out of lists, search and files for LLMs.
 */

/** Parse data/namespaces.yaml. The order is kept: marks are shown in this order. */
export function parseNamespaces(rawObj, interwikiPrefixes, warnings, siteName) {
  const rawList = Array.isArray(rawObj?.namespaces) ? rawObj.namespaces : [];
  const namespaces = [];
  const usedKeys = new Set();
  rawList.forEach((spec, idx) => {
    const ctx = `data/namespaces.yaml namespaces[${idx}]`;
    const id = String(spec?.id ?? '').trim();
    const name = String(spec?.name ?? (id === 'project' ? siteName : '')).trim(); // as in MediaWiki, named after the site
    if (!id || !name || /[:|[\]]/.test(id + name)) {
      warnings.push(`[WARN] ${ctx}: "id" and "name" are required and must not contain ":", "|", "[" or "]"; skipped.`);
      return;
    }
    const keys = new Set([id, name]);
    const taken = [...keys].find((key) => usedKeys.has(key));
    if (taken) {
      warnings.push(`[WARN] ${ctx}: "${taken}" is already used by another namespace; skipped.`);
      return;
    }
    for (const key of keys) {
      usedKeys.add(key);
      if (interwikiPrefixes[key]) {
        warnings.push(`[WARN] ${ctx}: "${key}" is also a prefix in data/interwiki.yaml; [[${key}:...]] links to the other wiki.`);
      }
    }
    const mark = String(spec.mark ?? '').trim() || name;
    namespaces.push({ id, name, mark, fallback: spec.fallback === true, content: spec.content !== false });
  });
  return namespaces;
}

/** Give a namespaced entity its full title. `base_name` keeps the name without the namespace. */
export function applyNamespaceToEntity(entity, namespaces, warnings) {
  if (!entity.namespace) return;
  const id = String(entity.namespace).trim();
  const ns = namespaces.find((n) => n.id === id);
  if (!ns) {
    warnings.push(`[WARN] Entity "${entity.id}" uses undefined namespace "${id}"; treated as a normal page.`);
    return;
  }
  entity.namespace = ns.id;
  entity.is_content = ns.content;
  entity.base_name = entity.name;
  entity.name = `${ns.name}:${entity.base_name}`;
}

/** Look up namespaced pages by name or alias. Names win over aliases. */
export function createNamespaceIndex(namespaces, entities) {
  const pagesById = new Map(namespaces.map((ns) => [ns.id, new Map()]));
  const members = entities.filter((e) => e.base_name && e.link_mode !== 'disabled');
  const register = (e, term) => {
    const pages = pagesById.get(e.namespace);
    if (term && !pages.has(term)) pages.set(term, { target_id: e.id, name: e.name, has_article: e.has_article });
  };
  for (const e of members) register(e, e.base_name);
  for (const e of members) e.aliases.forEach((alias) => register(e, alias));

  return {
    /** "db:X" or "<namespace name>:X" -> { title, page }. Returns null when the prefix is not a namespace. */
    parseTarget(target) {
      const colon = target.indexOf(':');
      if (colon < 0) return null;
      const prefix = target.slice(0, colon).trim();
      const ns = namespaces.find((n) => n.id === prefix || n.name === prefix);
      if (!ns) return null;
      const name = target.slice(colon + 1).trim();
      return { title: `${ns.name}:${name}`, page: pagesById.get(ns.id).get(name) || null };
    },
    /** Pages to offer when none of `terms` has an article: at most one per `fallback: true` namespace. */
    findFallbacks(terms) {
      return namespaces
        .filter((ns) => ns.fallback)
        .map((ns) => ({ ns, page: terms.map((t) => pagesById.get(ns.id).get(t)).find(Boolean) }))
        .filter(({ page }) => page);
    },
  };
}

/**
 * Reports aliases that lead to only one of the pages listing them. Articles and each namespace are separate groups.
 * An alias that is also the name (or article id) of a page is not reported, because that page is the target.
 */
export function warnSharedAliases(entities, warnings) {
  const keyOf = (e, term) => JSON.stringify([e.base_name ? e.namespace : '', term]);
  const pages = new Set(entities.flatMap((e) => (e.base_name ? [keyOf(e, e.base_name)] : [keyOf(e, e.id), keyOf(e, e.name)])));
  const owners = new Map();
  for (const e of entities) {
    for (const alias of new Set(e.aliases.filter(Boolean))) {
      const key = keyOf(e, alias);
      if (!pages.has(key)) owners.set(key, [...(owners.get(key) || []), e]);
    }
  }
  for (const [key, sharing] of owners) {
    if (sharing.length < 2) continue;
    const [namespace, alias] = JSON.parse(key);
    const target = namespace ? `${namespace}:${alias}` : alias;
    warnings.push(
      `[WARN] Alias "${alias}" is shared by ${sharing.map((e) => `"${e.id}"`).join(', ')}; [[${target}]] links to "${sharing[0].id}" (write the page name to reach the others).`
    );
  }
}
