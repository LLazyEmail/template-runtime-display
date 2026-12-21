export type Scheme = 'light' | 'dark';

const HEAD_OPEN = /^<head(?=[\s/>])/i;
const RAW_TEXT_OPEN = /^<(script|style|textarea|title)(?=[\s/>])/i;
const DOCTYPE = /^<!doctype[^>]*>/i;

/** Index just past the `>` that closes the tag starting at `start`, ignoring `>` inside quotes. */
function tagEnd(html: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i + 1;
    }
  }
  return -1;
}

/**
 * Index of the `</name` that closes a raw-text element whose start tag ends at
 * `from`, matched case-insensitively and only when a space, `/` or `>` follows
 * the name. -1 when there is none.
 */
function rawTextEnd(html: string, from: number, name: string): number {
  const lower = html.toLowerCase();
  const needle = '</' + name.toLowerCase();
  let at = lower.indexOf(needle, from);
  while (at !== -1) {
    const next = lower.charAt(at + needle.length);
    if (next === '' || /[\s/>]/.test(next)) return at;
    at = lower.indexOf(needle, at + 1);
  }
  return -1;
}

/**
 * Index just past the first real `<head ...>` start tag, skipping comments and
 * the contents of script, style, textarea and title elements, and quoted
 * attribute values. -1 when there is none.
 */
function headEnd(html: string): number {
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) return -1;
    const rest = html.slice(lt);
    if (rest.startsWith('<!--')) {
      const end = html.indexOf('-->', lt + 4);
      if (end === -1) return -1;
      i = end + 3;
      continue;
    }
    if (HEAD_OPEN.test(rest)) return tagEnd(html, lt);
    const raw = RAW_TEXT_OPEN.exec(rest);
    const openEnd = tagEnd(html, lt);
    if (openEnd === -1) return -1;
    if (raw) {
      const close = rawTextEnd(html, openEnd, raw[1] as string);
      if (close === -1) return -1;
      i = close;
      continue;
    }
    i = openEnd;
  }
  return -1;
}

/**
 * Index just past a leading doctype, after whitespace, comments and an XML
 * declaration. -1 when the document does not start with one.
 */
function doctypeEnd(html: string): number {
  let i = 0;
  for (;;) {
    while (i < html.length && /\s/.test(html.charAt(i))) i++;
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      if (end === -1) return -1;
      i = end + 3;
      continue;
    }
    if (html.startsWith('<?', i)) {
      const end = html.indexOf('?>', i + 2);
      if (end === -1) return -1;
      i = end + 2;
      continue;
    }
    break;
  }
  const match = DOCTYPE.exec(html.slice(i));
  return match ? i + match[0].length : -1;
}

/**
 * Pin the color scheme of a document for the preview. A frame's own scheme
 * follows the viewer's system setting, so without this the "Light" preview
 * turns dark on a dark system. The style goes right after the first real
 * `<head>`, or after the doctype when there is no head (a doctype must stay
 * first, or the page drops into quirks mode), or at the start of a fragment.
 * A `<head>` inside a comment, a script, a style, a textarea, a title or an
 * attribute value does not count, and the end of the head tag skips `>`
 * inside its own quoted attributes.
 *
 * This sets the default canvas and text colors, like a client that supports
 * `color-scheme`. It does not run the document's own `prefers-color-scheme`
 * rules, which follow the system setting.
 */
export function withScheme(html: string, scheme: Scheme): string {
  const style = `<style>:root{color-scheme:${scheme}}</style>`;
  const head = headEnd(html);
  const at = head !== -1 ? head : doctypeEnd(html);
  if (at === -1) return `${style}${html}`;
  return `${html.slice(0, at)}${style}${html.slice(at)}`;
}
