/**
 * Shared site URL/basePath resolution & normalized siteConfig defaults.
 * Single source of truth used by both astro.config.mjs and scripts/compile-db.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_PAGES = {
  database: true,
  categories: true,
  stubs: true,
  media: true,
  images: false,
  labels: true,
  openIssues: false,
  recent: true,
  rss: true,
};

export const DEFAULT_MEDIA = {
  allowWikimediaCommons: false,
};

export const DEFAULT_HOMEPAGE = {
  showStatistics: true,
  statistics: ['articles', 'factsheets', 'entities', 'categories', 'stubs', 'authors'],
  showSearch: false,
  groupBy: '',
};

export const DEFAULT_DATABASE = {
  defaultSort: 'article_priority',
  filters: ['body_kind', 'type', 'region', 'era', 'activity_status', 'canon_level'],
  fullTextSearch: false,
};

export const DEFAULT_ARTICLE = {
  backlinkMode: 'separate',
  showEmptyFields: false,
  showEmptySections: true,
  showDataLinks: true,
};

export const DEFAULT_RECENT_CHANGES = {
  defaultLimit: 20,
  maxItems: 500,
};

export const ALLOWED_STATISTICS = new Set([
  'entities',
  'articles',
  'factsheets',
  'db_only',
  'categories',
  'stubs',
  'media',
  'authors',
  'open_issues',
]);

export const ALLOWED_GROUP_FIELDS = new Set(['region', 'type', 'era']);
export const ALLOWED_DB_SORTS = new Set(['article_priority', 'name', 'type']);
export const ALLOWED_DB_FILTERS = new Set([
  'body_kind',
  'type',
  'region',
  'era',
  'activity_status',
  'page_label',
  'canon_level',
]);
export const ALLOWED_BACKLINK_MODES = new Set(['body', 'separate', 'combined']);
export const ALLOWED_PROFILE_MODES = new Set(['with_profile_only', 'all']);

/**
 * Resolve siteOrigin, basePrefix, astroBase, and absoluteBase in one place.
 * Explicit siteConfig.siteUrl / siteConfig.basePath override GitHub Actions auto-detection.
 */
export function resolveSitePaths(rawConfig = {}, env = process.env) {
  const repoEnv = env.GITHUB_REPOSITORY || '';
  const hasRepoEnv = Boolean(env.GITHUB_ACTIONS && repoEnv.includes('/'));
  const [owner = '', repo = ''] = hasRepoEnv ? repoEnv.split('/') : ['', ''];
  const isUserOrOrgSite =
    Boolean(repo && owner) && repo.toLowerCase() === `${owner.toLowerCase()}.github.io`;

  let siteOrigin = '';
  if (typeof rawConfig.siteUrl === 'string' && rawConfig.siteUrl.trim()) {
    siteOrigin = rawConfig.siteUrl.trim().replace(/\/+$/, '');
  } else if (hasRepoEnv && owner) {
    siteOrigin = `https://${owner.toLowerCase()}.github.io`;
  } else {
    siteOrigin = String(rawConfig.fallbackSiteOrigin || 'https://example.org').trim().replace(/\/+$/, '');
  }

  let basePrefix = '';
  if (typeof rawConfig.basePath === 'string') {
    const cleaned = rawConfig.basePath.trim().replace(/^\/+|\/+$/g, '');
    basePrefix = cleaned ? `/${cleaned}` : '';
  } else if (hasRepoEnv && repo && !isUserOrOrgSite) {
    basePrefix = `/${repo}`;
  }

  const astroBase = basePrefix || '/';
  const absoluteBase = `${siteOrigin}${basePrefix}`;

  return {
    siteOrigin,
    basePrefix,
    astroBase,
    absoluteBase,
  };
}

/** Pages are folders, so "/wiki/a" costs a redirect on static hosts and "/wiki/a/" does not. Files such as /llms.txt stay as they are. */
export function withTrailingSlash(sitePath) {
  return sitePath.replace(/^[^?#]*/, (p) => (p.endsWith('/') || /\.[^/]+$/.test(p) ? p : `${p}/`));
}

/**
 * Return normalized siteConfig with all defaults applied so callers never have to check missing nested keys.
 */
export function getNormalizedSiteConfig(rawConfig = {}) {
  const pages = { ...DEFAULT_PAGES, ...(rawConfig.pages || {}) };
  const homepage = {
    showStatistics: rawConfig.homepage?.showStatistics ?? DEFAULT_HOMEPAGE.showStatistics,
    statistics: Array.isArray(rawConfig.homepage?.statistics)
      ? rawConfig.homepage.statistics
      : [...DEFAULT_HOMEPAGE.statistics],
    showSearch: rawConfig.homepage?.showSearch ?? DEFAULT_HOMEPAGE.showSearch,
    groupBy: ALLOWED_GROUP_FIELDS.has(rawConfig.homepage?.groupBy) ? rawConfig.homepage.groupBy : DEFAULT_HOMEPAGE.groupBy,
  };
  const database = {
    defaultSort: rawConfig.database?.defaultSort || DEFAULT_DATABASE.defaultSort,
    filters: Array.isArray(rawConfig.database?.filters)
      ? rawConfig.database.filters
      : [...DEFAULT_DATABASE.filters],
    fullTextSearch: rawConfig.database?.fullTextSearch ?? DEFAULT_DATABASE.fullTextSearch,
  };
  const article = {
    backlinkMode: rawConfig.article?.backlinkMode || DEFAULT_ARTICLE.backlinkMode,
    showEmptyFields: rawConfig.article?.showEmptyFields ?? DEFAULT_ARTICLE.showEmptyFields,
    showEmptySections: rawConfig.article?.showEmptySections ?? DEFAULT_ARTICLE.showEmptySections,
    showDataLinks: rawConfig.article?.showDataLinks ?? DEFAULT_ARTICLE.showDataLinks,
  };
  const rawDefaultLimit = Number(rawConfig.recentChanges?.defaultLimit ?? DEFAULT_RECENT_CHANGES.defaultLimit);
  const rawMaxItems = Number(rawConfig.recentChanges?.maxItems ?? DEFAULT_RECENT_CHANGES.maxItems);
  const recentChanges = {
    defaultLimit: Number.isFinite(rawDefaultLimit) && rawDefaultLimit > 0 ? Math.floor(rawDefaultLimit) : DEFAULT_RECENT_CHANGES.defaultLimit,
    maxItems: Number.isFinite(rawMaxItems) && rawMaxItems > 0 ? Math.floor(rawMaxItems) : DEFAULT_RECENT_CHANGES.maxItems,
  };
  const media = {
    allowWikimediaCommons: rawConfig.media?.allowWikimediaCommons ?? DEFAULT_MEDIA.allowWikimediaCommons,
  };

  return {
    ...rawConfig,
    siteName: rawConfig.siteName || 'Worldbuilding Wiki Kit',
    siteSubtitle: rawConfig.siteSubtitle || '',
    logoMark: rawConfig.logoMark || 'W',
    logoAlt: rawConfig.logoAlt || rawConfig.siteName || 'Wiki Logo',
    noindexTestMode: rawConfig.noindexTestMode ?? true,
    siteUrl: rawConfig.siteUrl || '',
    basePath: rawConfig.basePath ?? null,
    fallbackSiteOrigin: rawConfig.fallbackSiteOrigin || 'https://example.org',
    contentLicenseName: rawConfig.contentLicenseName || '',
    contentLicenseUrl: rawConfig.contentLicenseUrl || '',
    repositoryUrl: (rawConfig.repositoryUrl || '').replace(/\/+$/, ''),
    repositoryBranch: rawConfig.repositoryBranch || 'main',
    labels: {
      authorNamespace: rawConfig.labels?.authorNamespace || '執筆者',
      categoryNamespace: rawConfig.labels?.categoryNamespace || 'カテゴリ',
      stubNamespace: rawConfig.labels?.stubNamespace || '未作成語',
    },
    sortLocale: rawConfig.sortLocale || 'ja',
    profileMode: rawConfig.profileMode || 'with_profile_only',
    pages,
    homepage,
    database,
    article,
    recentChanges,
    media,
    rawLogGuideText: rawConfig.rawLogGuideText || '',
    rawLogGuideUrl: rawConfig.rawLogGuideUrl || null,
  };
}

/**
 * Validate siteConfig values and push human-readable warnings on unknown/contradictory values.
 */
export function validateSiteConfig(rawConfig = {}, warnings = []) {
  if (rawConfig.profileMode && !ALLOWED_PROFILE_MODES.has(rawConfig.profileMode)) {
    warnings.push(`[WARN] site.config.mjs: unknown profileMode "${rawConfig.profileMode}".`);
  }
  if (rawConfig.homepage?.groupBy && !ALLOWED_GROUP_FIELDS.has(rawConfig.homepage.groupBy)) {
    warnings.push(`[WARN] site.config.mjs: unknown homepage.groupBy "${rawConfig.homepage.groupBy}".`);
  }
  if (rawConfig.database?.defaultSort && !ALLOWED_DB_SORTS.has(rawConfig.database.defaultSort)) {
    warnings.push(`[WARN] site.config.mjs: unknown database.defaultSort "${rawConfig.database.defaultSort}".`);
  }
  if (Array.isArray(rawConfig.database?.filters)) {
    for (const f of rawConfig.database.filters) {
      if (!ALLOWED_DB_FILTERS.has(f)) {
        warnings.push(`[WARN] site.config.mjs: unknown database.filters item "${f}".`);
      }
    }
  }
  if (Array.isArray(rawConfig.homepage?.statistics)) {
    for (const st of rawConfig.homepage.statistics) {
      if (!ALLOWED_STATISTICS.has(st)) {
        warnings.push(`[WARN] site.config.mjs: unknown homepage.statistics item "${st}".`);
      }
    }
  }
  if (rawConfig.article?.backlinkMode && !ALLOWED_BACKLINK_MODES.has(rawConfig.article.backlinkMode)) {
    warnings.push(`[WARN] site.config.mjs: unknown article.backlinkMode "${rawConfig.article.backlinkMode}".`);
  }
  if (rawConfig.siteUrl && !/^https?:\/\//i.test(String(rawConfig.siteUrl).trim())) {
    warnings.push(`[WARN] site.config.mjs: siteUrl should start with http:// or https:// ("${rawConfig.siteUrl}").`);
  }
  if (rawConfig.recentChanges?.maxItems && Number(rawConfig.recentChanges.maxItems) > 2000) {
    warnings.push(
      `[WARN] site.config.mjs: recentChanges.maxItems (${rawConfig.recentChanges.maxItems}) is very large and may bloat /recent/ HTML.`
    );
  }
}

/**
 * Resolve data directory and site.config.mjs path with optional environment variable overrides:
 * - WBK_DATA_DIR: path to content data/ directory (default: <rootDir>/data)
 * - WBK_SITE_CONFIG: path to site.config.mjs file (default: <rootDir>/site.config.mjs)
 */
export function resolveProjectPaths(rootDir, env = process.env) {
  const dataDir =
    env.WBK_DATA_DIR && env.WBK_DATA_DIR.trim()
      ? path.resolve(rootDir, env.WBK_DATA_DIR.trim())
      : path.join(rootDir, 'data');
  const siteConfigPath =
    env.WBK_SITE_CONFIG && env.WBK_SITE_CONFIG.trim()
      ? path.resolve(rootDir, env.WBK_SITE_CONFIG.trim())
      : path.join(rootDir, 'site.config.mjs');
  return { dataDir, siteConfigPath };
}

/**
 * Dynamically load siteConfig from WBK_SITE_CONFIG (or default site.config.mjs).
 */
export async function loadSiteConfig(rootDir, env = process.env) {
  const { siteConfigPath } = resolveProjectPaths(rootDir, env);
  if (!fs.existsSync(siteConfigPath)) {
    throw new Error(`site.config file not found: ${siteConfigPath}`);
  }
  const mod = await import(`${pathToFileURL(siteConfigPath).href}?t=${Date.now()}`);
  return mod.siteConfig || mod.default || {};
}
