import { defineConfig } from 'astro/config';
import { siteConfig } from './site.config.mjs';

const repoFull = process.env.GITHUB_REPOSITORY || '';
const [owner = '', repo = ''] = repoFull.split('/');
const isUserOrOrgSite =
  Boolean(repo && owner) && repo.toLowerCase() === `${owner.toLowerCase()}.github.io`;
const base =
  process.env.GITHUB_ACTIONS && repo && !isUserOrOrgSite ? `/${repo}` : '/';
const site =
  process.env.GITHUB_ACTIONS && owner
    ? `https://${owner.toLowerCase()}.github.io`
    : siteConfig.fallbackSiteOrigin;

export default defineConfig({
  output: 'static',
  site,
  base,
  trailingSlash: 'ignore',
});
