import rss from '@astrojs/rss';
import db from '../generated/db.json';
import { siteConfig } from '../../site.config.mjs';
import { getNormalizedSiteConfig } from '../../scripts/site-paths.mjs';

export function getStaticPaths() {
  const config = getNormalizedSiteConfig(siteConfig);
  if (!config.pages.rss) return [];
  return [{ params: { rss: 'rss.xml' } }];
}

export function GET(context) {
  const config = getNormalizedSiteConfig(siteConfig);
  const base = db.base_prefix || '';
  const items = (db.recent_changes || []).slice(0, 50).map((rc) => {
    const parsed = Date.parse(rc.date || '');
    const pubDate = Number.isFinite(parsed) ? new Date(parsed) : new Date(0);
    const prefix = rc.is_new ? '[新] ' : rc.entry_type === 'addendum' ? '[追記] ' : '';
    const actor = rc.actor_label ? `（${rc.actor_label}）` : '';
    return {
      title: `${prefix}${rc.entity_name}${actor}`,
      pubDate,
      description: rc.summary || `${rc.entity_name} の更新`,
      link: `${base}/wiki/${rc.entity_id}`,
    };
  });

  return rss({
    title: `${config.siteName} — 最近の更新`,
    description: config.siteSubtitle || config.siteName,
    site: db.absolute_base || context.site || db.site_origin,
    items,
  });
}
