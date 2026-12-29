/**
 * Smaller copies of images, made by Astro. The original stays at its own URL and opens from the image page.
 * Images Astro does not resize (SVG, GIF, external ones) are shown as they are.
 */
import { getImage } from 'astro:assets';

const assets = import.meta.glob('../generated/media/**/*.{png,jpg,jpeg,webp,avif}', { eager: true, import: 'default' });

/** `src`, `srcset` and `sizes` for an image of db.media shown at most `maxWidth` CSS pixels wide. */
export async function resized(image, maxWidth) {
  const asset = image && assets[`../generated/${image.public_rel}`];
  if (!asset) return image ? { src: image.public_url } : {};
  const { width } = asset.clone ?? asset; // reading the import itself makes Astro publish the original a second time
  const made = await getImage({ src: asset, width: Math.min(maxWidth, width), layout: 'constrained' });
  return { src: made.src, srcset: made.srcSet.attribute, sizes: made.attributes.sizes };
}

/** Swap the images inside compiled body HTML for their smaller copies. */
export async function withResizedImages(html, images, maxWidth) {
  let result = html;
  for (const image of images) {
    const { src, srcset, sizes } = await resized(image, maxWidth);
    if (!srcset) continue;
    result = result.replaceAll(
      `src="${image.public_url.replaceAll("'", '&#39;')}"`,
      () => `src="${src}" srcset="${srcset}" sizes="${sizes}"`
    );
  }
  return result;
}
