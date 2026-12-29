import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { fullTextSearch } from './scripts/full-text-search.mjs';
import { getNormalizedSiteConfig, loadSiteConfig, resolveSitePaths } from './scripts/site-paths.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const rawConfig = await loadSiteConfig(ROOT);
const config = getNormalizedSiteConfig(rawConfig);
const { siteOrigin, astroBase } = resolveSitePaths(config);

// Old page URLs, written by scripts/compile-db.mjs from `former_ids`
const redirectsFile = path.join(ROOT, 'src', 'generated', 'redirects.json');
const redirects = fs.existsSync(redirectsFile) ? JSON.parse(fs.readFileSync(redirectsFile, 'utf-8')) : {};

export default defineConfig({
  output: 'static',
  site: siteOrigin,
  base: astroBase,
  trailingSlash: 'ignore', // 'always' makes /rss.xml a 404 on the dev server; the tests check the links instead
  redirects,
  // Load the next page when the pointer reaches its link. Links to large files opt out with data-astro-prefetch="false"
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  integrations: [
    ...(config.noindexTestMode ? [] : [sitemap()]),
    ...(config.pages.database && config.database.fullTextSearch ? [fullTextSearch()] : []),
  ],
});
