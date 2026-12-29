/** Astro integration: index the built pages with Pagefind, so /db/ can search the text of the pages. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function fullTextSearch() {
  return {
    name: 'full-text-search',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const { createIndex, close } = await import('pagefind');
        const site = fileURLToPath(dir);
        const { index } = await createIndex();
        // Only the parts marked with data-pagefind-body are indexed
        const { errors, page_count: pages } = await index.addDirectory({ path: site });
        if (errors.length > 0) throw new Error(`Pagefind: ${errors.join(', ')}`);
        await index.writeFiles({ outputPath: path.join(site, 'pagefind') });
        await close();
        logger.info(`indexed ${pages} pages`);
      },
    },
  };
}
