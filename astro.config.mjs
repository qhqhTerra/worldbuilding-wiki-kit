import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { getNormalizedSiteConfig, loadSiteConfig, resolveSitePaths } from './scripts/site-paths.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const rawConfig = await loadSiteConfig(ROOT);
const config = getNormalizedSiteConfig(rawConfig);
const { siteOrigin, astroBase } = resolveSitePaths(config);

export default defineConfig({
  output: 'static',
  site: siteOrigin,
  base: astroBase,
  trailingSlash: 'ignore',
  integrations: config.noindexTestMode ? [] : [sitemap()],
});
