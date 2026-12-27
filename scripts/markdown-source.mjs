/**
 * Markdown parser settings shared by all rendered text, and code masking for the steps
 * that rewrite kit syntax ([[links]], [^footnotes], [labels]) before Markdown is parsed.
 */
import { Marked, Renderer } from 'marked';

// A closing/opening ** next to punctuation such as 「」 is not bold in CommonMark, but it is normal in Japanese.
const STRONG_JA = /^\*\*(?![\s*])((?:\\[^\n]|`[^`\n]*`|[^*\n`\\]|\*(?!\*))*?[^\s*\\])\*\*(?!\*)/;
// Bare URLs end at the first non-ASCII character. By default, following Japanese text becomes part of the URL.
const BARE_URL = /^https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%]+/i;

function trimUrlEnd(url) {
  let out = url.split('@@WBK')[0]; // compiler token directly after the URL
  for (;;) {
    const unbalancedParen = out.endsWith(')') && out.split(')').length > out.split('(').length;
    if (!unbalancedParen && !/[.,;:!?'*_~]$/.test(out)) return out;
    out = out.slice(0, -1);
  }
}

// Emits <wbk-hN> for Markdown headings so the sanitizer can allow Markdown headings
// while rejecting raw author-written <h1>..<h6> tags.
export const mdParser = new Marked({
  gfm: true,
  breaks: false,
  extensions: [
    {
      name: 'strongJa',
      level: 'inline',
      start: (src) => src.indexOf('**'),
      tokenizer(src) {
        const m = src.match(STRONG_JA);
        return m ? { type: 'strongJa', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined;
      },
      renderer({ tokens }) {
        return `<strong>${this.parser.parseInline(tokens)}</strong>`;
      },
    },
  ],
  tokenizer: {
    url(src) {
      const m = src.match(BARE_URL);
      const href = m && trimUrlEnd(m[0]);
      if (!href || /^https?:\/*$/i.test(href)) return false; // fall back to the default rule
      return { type: 'link', raw: href, text: href, href, tokens: [{ type: 'text', raw: href, text: href }] };
    },
  },
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens);
      return `<wbk-h${depth}>${text}</wbk-h${depth}>\n`;
    },
    table(token) {
      return Renderer.prototype.table.call(this, token).replace('<table>', '<table class="wikitable">');
    },
    html({ text }) {
      // Prevent raw HTML from spoofing internal Markdown heading marker tags
      return String(text).replace(/<(\/?)wbk-h([1-6])/gi, '&lt;$1wbk-h$2');
    },
  },
});

/**
 * Replace fenced code blocks and inline code spans with tokens, so kit syntax shown as an example stays as written.
 * Call `unmask` on every piece of the returned text before parsing it as Markdown.
 */
export function maskCode(md) {
  const masks = [];
  const mask = (code) => `@@WBKCODE${masks.push(code) - 1}@@`;

  const out = [];
  let fence = null; // { marker, lines } while inside a fenced block
  for (const line of md.split('\n')) {
    if (fence) {
      fence.lines.push(line);
      const close = line.match(/^\s*(`{3,}|~{3,})\s*$/)?.[1];
      if (close?.startsWith(fence.marker)) {
        out.push(mask(fence.lines.join('\n')));
        fence = null;
      }
      continue;
    }
    const open = line.match(/^\s*(`{3,}(?=[^`]*$)|~{3,})/)?.[1];
    if (open) fence = { marker: open, lines: [line] };
    else out.push(line);
  }
  if (fence) out.push(mask(fence.lines.join('\n')));

  // Inline code cannot continue over a blank line
  const masked = out
    .join('\n')
    .replace(/(?<![`\\])(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])+?(?<!`)\1(?!`)/g, (code) => mask(code));

  function unmask(text) {
    let result = text;
    while (/@@WBKCODE\d+@@/.test(result)) {
      const next = result.replace(/@@WBKCODE(\d+)@@/g, (full, idx) => masks[Number(idx)] ?? full);
      if (next === result) break;
      result = next;
    }
    return result;
  }
  return { md: masked, unmask };
}
