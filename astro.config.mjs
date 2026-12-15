import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { siteConfig } from './site.config.mjs';
import { getNormalizedSiteConfig, resolveSitePaths } from './scripts/site-paths.mjs';

const config = getNormalizedSiteConfig(siteConfig);
const { siteOrigin, astroBase } = resolveSitePaths(config);

export default defineConfig({
  output: 'static',
  site: siteOrigin,
  base: astroBase,
  trailingSlash: 'ignore',
  integrations: config.noindexTestMode ? [] : [sitemap()],
});
