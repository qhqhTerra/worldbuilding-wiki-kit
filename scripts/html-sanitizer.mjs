/**
 * Single Source of Truth for HTML Sanitization Policy (Worldbuilding Wiki Kit).
 *
 * If guides/SCHEMA.md ever diverges from this file, THIS FILE is canonical.
 *
 * Allowed scope:
 * - Standard Markdown output + ruby (ruby/rt/rp), sup/sub, br, details/summary,
 *   tables with cell spanning (colspan/rowspan/scope), and blockquote.
 * - Images: relative / repository-local paths ONLY by default (external URLs rejected).
 * - Headings: Markdown headings only (raw HTML <h1>..<h6> are disallowed to avoid
 *   conflicting with TOC generation and non-canon section auto-link exclusion).
 * - Disallowed: inline style, arbitrary class, raw id, scripts/event handlers,
 *   external embeds (iframe/object/embed), forms/inputs.
 * - HTML comments (<!-- ... -->) are stripped from published HTML without warning.
 */
import sanitizeHtml from 'sanitize-html';
import { Parser } from 'htmlparser2';

export const MD_HEADING_TAGS = ['wbk-h1', 'wbk-h2', 'wbk-h3', 'wbk-h4', 'wbk-h5', 'wbk-h6'];
const RAW_HEADING_SET = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export const HTML_SANITIZE_POLICY = {
  allowedTags: [
    // Internal tags produced exclusively by Markdown heading renderer (restored to h1..h6 after sanitization)
    ...MD_HEADING_TAGS,
    // Markdown standard block & text elements
    'p',
    'br',
    'hr',
    'blockquote',
    'ul',
    'ol',
    'li',
    'dl',
    'dt',
    'dd',
    'pre',
    'code',
    // Inline formatting & ruby
    'strong',
    'b',
    'em',
    'i',
    'del',
    's',
    'u',
    'sup',
    'sub',
    'ruby',
    'rt',
    'rp',
    'abbr',
    'cite',
    'kbd',
    'small',
    'mark',
    // Collapsible sections & figure/figcaption
    'details',
    'summary',
    'figure',
    'figcaption',
    // Tables (including cell spanning)
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
    'caption',
    'colgroup',
    'col',
    // Links & repository-local images
    'a',
    'img',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'referrerpolicy'],
    figure: ['class'],
    table: ['class'],
    th: ['colspan', 'rowspan', 'scope', 'align'],
    td: ['colspan', 'rowspan', 'scope', 'align'],
    col: ['span'],
    colgroup: ['span'],
    details: ['open'],
    ol: ['start'],
    code: ['class'],
    abbr: ['title'],
  },
  allowedClasses: {
    figure: ['mw-thumb', 'mw-thumb-right', 'mw-thumb-left', 'mw-thumb-center', 'mw-thumb-wide'],
    table: ['wikitable'],
    code: [/^language-[a-zA-Z0-9_-]+$/],
  },
};

const ALLOWED_TAG_SET = new Set(HTML_SANITIZE_POLICY.allowedTags);

/**
 * Validate external/internal hyperlink hrefs.
 * Allows http://, https://, single-leading-slash site paths, #anchors, and ./ or ../ relative paths.
 * Rejects protocol-relative //, javascript:, data:, vbscript:, etc.
 */
export function sanitizeHref(url) {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (/^(https?:\/\/|\/(?!\/)|#|\.\.?\/)/i.test(trimmed)) return trimmed;
  return null;
}

/**
 * Validate image src paths (repository-local / relative paths only by default).
 * Rejects external URLs (http://, https://, //), data:, javascript:, etc.
 */
export function sanitizeLocalImageSrc(src) {
  if (!src) return null;
  const trimmed = String(src).trim();
  if (!trimmed) return null;
  if (/^\/\//.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
  return trimmed;
}

function isClassAllowed(tag, classValue) {
  const rules = HTML_SANITIZE_POLICY.allowedClasses[tag];
  if (!rules) return { allowed: [], rejected: classValue.split(/\s+/).filter(Boolean) };
  const tokens = classValue.split(/\s+/).filter(Boolean);
  const allowed = [];
  const rejected = [];
  for (const tok of tokens) {
    const ok = rules.some((rule) => (rule instanceof RegExp ? rule.test(tok) : rule === tok));
    if (ok) allowed.push(tok);
    else rejected.push(tok);
  }
  return { allowed, rejected };
}

/**
 * Audit raw HTML before sanitization so removed tags/attributes/URLs always emit actionable warnings.
 */
function auditHtmlBeforeSanitize(rawHtml, contextLabel, warnings) {
  const disallowedTags = new Set();
  const rawHeadings = new Set();
  const disallowedAttrs = new Set();
  const disallowedClasses = new Set();
  const rejectedHrefs = new Set();
  const rejectedImgSrcs = new Set();

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        if (RAW_HEADING_SET.has(tag)) {
          rawHeadings.add(tag);
          return;
        }
        if (!ALLOWED_TAG_SET.has(tag)) {
          disallowedTags.add(tag);
          return;
        }

        const allowedForTag = new Set(HTML_SANITIZE_POLICY.allowedAttributes[tag] || []);
        for (const [attrRaw, val] of Object.entries(attribs || {})) {
          const attr = attrRaw.toLowerCase();
          if (!allowedForTag.has(attr)) {
            disallowedAttrs.add(`<${tag} ${attr}>`);
            continue;
          }
          if (attr === 'class') {
            const { rejected } = isClassAllowed(tag, String(val || ''));
            for (const c of rejected) disallowedClasses.add(`${tag}.${c}`);
          }
          if (tag === 'a' && attr === 'href') {
            if (!sanitizeHref(val)) rejectedHrefs.add(String(val));
          }
          if (tag === 'img' && attr === 'src') {
            if (!sanitizeLocalImageSrc(val)) rejectedImgSrcs.add(String(val));
          }
        }
      },
    },
    { decodeEntities: true }
  );

  parser.write(rawHtml);
  parser.end();

  if (rawHeadings.size > 0) {
    warnings.push(
      `[WARN] ${contextLabel}: Raw HTML heading tag(s) (${Array.from(rawHeadings).map((t) => `<${t}>`).join(', ')}) were stripped; use Markdown headings (## / ###) instead.`
    );
  }
  if (disallowedTags.size > 0) {
    warnings.push(
      `[WARN] ${contextLabel}: Disallowed HTML tag(s) removed: ${Array.from(disallowedTags).map((t) => `<${t}>`).join(', ')}.`
    );
  }
  if (disallowedAttrs.size > 0) {
    warnings.push(
      `[WARN] ${contextLabel}: Disallowed HTML attribute(s) removed: ${Array.from(disallowedAttrs).join(', ')}.`
    );
  }
  if (disallowedClasses.size > 0) {
    warnings.push(
      `[WARN] ${contextLabel}: Disallowed CSS class(es) removed: ${Array.from(disallowedClasses).join(', ')}.`
    );
  }
  for (const href of rejectedHrefs) {
    warnings.push(`[WARN] ${contextLabel}: Rejected unsafe <a href="${href}">.`);
  }
  for (const src of rejectedImgSrcs) {
    warnings.push(
      `[WARN] ${contextLabel}: Rejected disallowed <img src="${src}"> (only repository-local relative image paths are allowed by default).`
    );
  }
}

/**
 * Restore internal <wbk-hN> Markdown heading markers back into standard <hN> elements.
 */
function restoreMarkdownHeadings(html) {
  return html.replace(/<(\/?)wbk-(h[1-6])>/gi, '<$1$2>');
}

/**
 * Sanitize HTML rendered from Markdown + author-supplied inline HTML.
 * Must be called BEFORE compiler-generated HTML (footnotes, review tags, wiki links, heading IDs)
 * is injected, so compiler markup is never altered.
 */
export function sanitizeHtmlContent(rawHtml, contextLabel, warnings = []) {
  if (!rawHtml) return '';

  auditHtmlBeforeSanitize(rawHtml, contextLabel, warnings);

  const cleaned = sanitizeHtml(rawHtml, {
    allowedTags: HTML_SANITIZE_POLICY.allowedTags,
    allowedAttributes: HTML_SANITIZE_POLICY.allowedAttributes,
    allowedClasses: HTML_SANITIZE_POLICY.allowedClasses,
    allowedSchemes: ['http', 'https'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    exclusiveFilter(frame) {
      // Remove <img> entirely when src was rejected/stripped
      if (frame.tag === 'img' && !frame.attribs.src) return true;
      return false;
    },
    transformTags: {
      a(tagName, attribs) {
        const next = { ...attribs };
        if (next.href !== undefined) {
          const safe = sanitizeHref(next.href);
          if (safe) {
            next.href = safe;
            if (/^https?:\/\//i.test(safe) && !next.rel) {
              next.rel = 'noopener noreferrer';
            }
          } else {
            delete next.href;
          }
        }
        return { tagName, attribs: next };
      },
      img(tagName, attribs) {
        const next = { ...attribs };
        const safe = sanitizeLocalImageSrc(next.src);
        if (safe) {
          next.src = safe;
        } else {
          delete next.src;
        }
        return { tagName, attribs: next };
      },
    },
  });

  return restoreMarkdownHeadings(cleaned);
}
