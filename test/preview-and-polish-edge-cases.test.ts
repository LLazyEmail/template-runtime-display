import { describe, expect, it } from 'vitest';
import { RenderError, head, inspect } from '../src/index';
import type { PartStatus, PartTrace, RenderResult } from '../src/index';
import { crashPage } from '../src/cli/pages';
import { withScheme } from '../src/inspect/scheme';
import { STYLES } from '../src/inspect/styles';

function part(
  id: string,
  html: string,
  status: PartStatus = 'ok',
  extra: Partial<PartTrace> = {},
): PartTrace {
  return { id, status, html, chars: html.length, ms: 1, ...extra };
}

function result(parts: PartTrace[], overrides: Partial<RenderResult> = {}): RenderResult {
  return {
    templateId: 'demo',
    ok: parts.every((p) => p.status !== 'error'),
    html: parts.map((p) => p.html).join('\n'),
    parts,
    ...overrides,
  };
}

const LIGHT = '<style>:root{color-scheme:light}</style>';
const DARK = '<style>:root{color-scheme:dark}</style>';

/** The decoded srcdoc of every frame whose opening tag contains the marker. */
function srcdocs(page: string, marker: string): string[] {
  const out: string[] = [];
  for (const match of page.matchAll(/<iframe ([^>]*) srcdoc="([^"]*)"><\/iframe>/g)) {
    if (match[1]?.includes(marker)) out.push(decode(match[2] ?? ''));
  }
  return out;
}

function decode(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

describe('withScheme: the style lands in real markup', () => {
  it('skips a commented-out <head> before the real one', () => {
    expect(withScheme('<!-- <head> --><html><head><title>t</title></head></html>', 'dark')).toBe(
      '<!-- <head> --><html><head>' + DARK + '<title>t</title></head></html>',
    );
  });

  it('skips <head> inside an Outlook conditional comment', () => {
    const doc = '<html><!--[if mso]><head><xml/></head><![endif]--><head></head></html>';
    expect(withScheme(doc, 'light')).toBe(
      '<html><!--[if mso]><head><xml/></head><![endif]--><head>' + LIGHT + '</head></html>',
    );
  });

  it('skips a commented-out <head> after the doctype when there is no real head', () => {
    expect(withScheme('<!DOCTYPE html><!-- <head> --><p>x</p>', 'dark')).toBe(
      '<!DOCTYPE html>' + DARK + '<!-- <head> --><p>x</p>',
    );
  });

  it('skips <head> inside script, style, textarea and title contents', () => {
    expect(withScheme('<script>var s="<head>";</script><html><head></head></html>', 'dark')).toBe(
      '<script>var s="<head>";</script><html><head>' + DARK + '</head></html>',
    );
    expect(withScheme('<style>/* <head> */</style><head></head>', 'dark')).toBe(
      '<style>/* <head> */</style><head>' + DARK + '</head>',
    );
    expect(withScheme('<textarea><head></textarea><head></head>', 'light')).toBe(
      '<textarea><head></textarea><head>' + LIGHT + '</head>',
    );
    expect(withScheme('<TITLE><head></TITLE><head></head>', 'dark')).toBe(
      '<TITLE><head></TITLE><head>' + DARK + '</head>',
    );
  });

  it('skips <head> inside a quoted attribute, with either quote style', () => {
    expect(withScheme('<p data-x="<head>">y</p>', 'dark')).toBe(DARK + '<p data-x="<head>">y</p>');
    expect(withScheme("<p data-x='<head>'>y</p><head></head>", 'dark')).toBe(
      "<p data-x='<head>'>y</p><head>" + DARK + '</head>',
    );
  });

  it('does not end the head tag at a > inside one of its quoted attributes', () => {
    expect(withScheme('<head data-a=">" data-b=\'>\'></head>', 'dark')).toBe(
      '<head data-a=">" data-b=\'>\'>' + DARK + '</head>',
    );
  });

  it('does not end a script at a longer closing tag name such as </scripted>', () => {
    const doc = '<script></scripted><head>fake</head></script><head></head>';
    expect(withScheme(doc, 'dark')).toBe(
      '<script></scripted><head>fake</head></script><head>' + DARK + '</head>',
    );
    expect(withScheme('<script>x</script ><head></head>', 'light')).toBe(
      '<script>x</script ><head>' + LIGHT + '</head>',
    );
  });

  it('accepts a self-closing head tag and attributes on new lines', () => {
    expect(withScheme('<head/><p>', 'light')).toBe('<head/>' + LIGHT + '<p>');
    expect(withScheme('<html><head\nlang="en"></head></html>', 'dark')).toBe(
      '<html><head\nlang="en">' + DARK + '</head></html>',
    );
  });

  it('uses the first real head when there are several', () => {
    expect(withScheme('<head></head><head></head>', 'dark')).toBe(
      '<head>' + DARK + '</head><head></head>',
    );
  });
});

describe('withScheme: the doctype stays first', () => {
  it('inserts after the doctype even when a comment comes first', () => {
    expect(withScheme('<!-- c --><!DOCTYPE html><p>x</p>', 'dark')).toBe(
      '<!-- c --><!DOCTYPE html>' + DARK + '<p>x</p>',
    );
    expect(withScheme('<!--[if IE]><![endif]-->\n<!DOCTYPE html><p>', 'light')).toBe(
      '<!--[if IE]><![endif]-->\n<!DOCTYPE html>' + LIGHT + '<p>',
    );
  });

  it('inserts after the doctype when an XML declaration comes first', () => {
    expect(withScheme('<?xml version="1.0"?><!DOCTYPE html><p>x</p>', 'dark')).toBe(
      '<?xml version="1.0"?><!DOCTYPE html>' + DARK + '<p>x</p>',
    );
  });

  it('keeps a byte order mark and a multi-line doctype in place', () => {
    expect(withScheme('\uFEFF<!DOCTYPE html><p>x</p>', 'dark')).toBe(
      '\uFEFF<!DOCTYPE html>' + DARK + '<p>x</p>',
    );
    expect(withScheme('<!DOCTYPE html\n PUBLIC "x">\n<p>x</p>', 'light')).toBe(
      '<!DOCTYPE html\n PUBLIC "x">' + LIGHT + '\n<p>x</p>',
    );
  });

  it('still prefers a real head that follows the doctype', () => {
    expect(withScheme('<!DOCTYPE html><html><head></head></html>', 'dark')).toBe(
      '<!DOCTYPE html><html><head>' + DARK + '</head></html>',
    );
  });

  it('starts the fragment with the style when a doctype is not leading', () => {
    expect(withScheme('text before <!DOCTYPE html><p>x</p>', 'dark')).toBe(
      DARK + 'text before <!DOCTYPE html><p>x</p>',
    );
  });
});

describe('withScheme: malformed input falls back safely', () => {
  it('falls back to the start when a comment is never closed', () => {
    expect(withScheme('<!-- unterminated <head>', 'dark')).toBe(DARK + '<!-- unterminated <head>');
    expect(withScheme('<!-- c', 'light')).toBe(LIGHT + '<!-- c');
  });

  it('falls back when a tag or a raw-text element is never closed', () => {
    expect(withScheme('<head unclosed', 'dark')).toBe(DARK + '<head unclosed');
    expect(withScheme('<div class="x', 'dark')).toBe(DARK + '<div class="x');
    expect(withScheme('<script>x <head>', 'dark')).toBe(DARK + '<script>x <head>');
    expect(withScheme('<script>x</script', 'dark')).toBe(DARK + '<script>x</script');
  });

  it('falls back past an unclosed leading comment, XML declaration or plain comment', () => {
    expect(withScheme('<!-- c <!DOCTYPE html>', 'dark')).toBe(DARK + '<!-- c <!DOCTYPE html>');
    expect(withScheme('<?xml version="1.0"', 'dark')).toBe(DARK + '<?xml version="1.0"');
  });

  it('does not treat <head as a tag when a name character follows, or when < is text', () => {
    expect(withScheme('<head-banner>x</head-banner>', 'dark')).toBe(
      DARK + '<head-banner>x</head-banner>',
    );
    // An unclosed <head has no end, so the style goes to the start.
    expect(withScheme('a < b <head>', 'dark')).toBe(DARK + 'a < b <head>');
    expect(withScheme('a <b> b <head></head>', 'dark')).toBe('a <b> b <head>' + DARK + '</head>');
  });

  it('ignores a stray closing tag before the head', () => {
    expect(withScheme('</script><head></head>', 'dark')).toBe('</script><head>' + DARK + '</head>');
  });
});

describe('inspect: document preview frames', () => {
  const doc = '<!DOCTYPE html><html><head><title>T</title></head><body><p>Hi</p></body></html>';

  it('pins light on the light frame and dark on the dark frame, and changes nothing else', () => {
    const page = inspect(result([part('doc', doc)]));
    const light = srcdocs(page, 'doc-light');
    const dark = srcdocs(page, 'doc-dark');
    expect(light).toEqual([withScheme(doc, 'light')]);
    expect(dark).toEqual([withScheme(doc, 'dark')]);
    expect(light[0]?.replace(LIGHT, '')).toBe(doc);
    expect(dark[0]?.replace(DARK, '')).toBe(doc);
  });

  it('previews the composed document, not the joined part outputs', () => {
    const composed = '<html><head></head><body>composed</body></html>';
    const page = inspect(
      result([part('a', '<p>a</p>'), part('b', '<p>b</p>')], { html: composed }),
    );
    expect(srcdocs(page, 'doc-light')).toEqual([
      '<html><head>' + LIGHT + '</head><body>composed</body></html>',
    ]);
  });

  it('offers three widths and two schemes as radio groups, with Full and Light checked', () => {
    const page = inspect(result([part('doc', doc)]));
    expect(page).toContain('<input type="radio" name="vp" id="vp-full" checked>');
    expect(page).toContain('<input type="radio" name="vp" id="vp-tablet">');
    expect(page).toContain('<input type="radio" name="vp" id="vp-mobile">');
    expect(page).toContain('<input type="radio" name="sc" id="sc-light" checked>');
    expect(page).toContain('<input type="radio" name="sc" id="sc-dark">');
    expect(page.match(/name="vp"/g)).toHaveLength(3);
    expect(page.match(/name="sc"/g)).toHaveLength(2);
    expect(page).not.toContain('<script');
  });

  it('styles the widths and schemes with :checked sibling selectors only', () => {
    expect(STYLES).toContain('.stage .doc-dark{display:none}');
    expect(STYLES).toContain('#sc-dark:checked~.stage .doc-light{display:none}');
    expect(STYLES).toContain('#sc-dark:checked~.stage .doc-dark{display:block}');
    expect(STYLES).toContain('#vp-tablet:checked~.stage iframe{width:768px;max-width:100%}');
    expect(STYLES).toContain('#vp-mobile:checked~.stage iframe{width:375px;max-width:100%}');
  });

  it('shows no preview and no toggles when there is no document', () => {
    const page = inspect(result([part('a', '')], { html: '' }));
    expect(page).toContain('No document. Compose did not run or produced nothing.');
    expect(page).not.toContain('class="viewport"');
    expect(page).not.toContain('<iframe');
  });

  it('shows no document preview for a render that threw, but keeps the part frames', () => {
    const thrown = new RenderError('boom', {
      templateId: 'demo',
      partId: 'b',
      trace: [part('a', '<html><head></head><p>a</p></html>'), part('b', '', 'error')],
    });
    const page = inspect(thrown);
    // A throw has no composed document, so there is no document preview.
    expect(page).toContain('Render threw in part');
    expect(srcdocs(page, 'doc-light')).toEqual([]);
    // The part that did render still gets its own frame.
    expect(srcdocs(page, 'frag')).toEqual(['<html><head></head><p>a</p></html>']);
  });
});

describe('inspect: part previews', () => {
  it('shows a part fragment as rendered, without a pinned scheme', () => {
    const page = inspect(result([part('frag1', '<p>Hello</p>')], { html: '<p>Hello</p>' }));
    expect(srcdocs(page, 'title="Preview of frag1"')).toEqual(['<p>Hello</p>']);
    expect(page).toContain('<pre class="src"><code>&lt;p&gt;Hello&lt;/p&gt;</code></pre>');
  });

  it('shows no frame for skipped parts or parts that rendered nothing', () => {
    const page = inspect(
      result([part('bad', '', 'error'), part('later', '', 'skipped'), part('none', '', 'empty')], {
        ok: false,
        html: '',
      }),
    );
    expect(page).toContain('Skipped because an earlier part failed.');
    expect(page).toContain('Rendered nothing because it failed.');
    expect(page).toContain('Rendered an empty string.');
    expect(page).not.toContain('<iframe');
  });

  it('escapes a hostile part id in the frame title', () => {
    const page = inspect(result([part('"><script>x</script>', '<p>x</p>')]));
    expect(page).toContain('title="Preview of &quot;&gt;&lt;script&gt;x&lt;/script&gt;"');
    expect(page).not.toContain('<script>x');
  });
});

describe('inspect: escaping inside preview wrappers', () => {
  const hostile =
    '</iframe><script>alert(1)</script><img src=x onerror="alert(2)"><a title=\'q\'>&amp;</a>';

  it('keeps a document that tries to close the frame inside the srcdoc attribute', () => {
    const page = inspect(result([part('doc', hostile)], { html: hostile }));
    expect(page).not.toContain('</iframe><script>');
    expect(page).not.toContain('<script>alert');
    expect(page).not.toContain('onerror="alert');
    const frames = page.match(/<iframe [^>]*>/g) ?? [];
    expect(frames).toHaveLength(3);
    for (const frame of frames) {
      expect(frame).toContain('sandbox=""');
      expect(frame).toContain('referrerpolicy="no-referrer"');
    }
    expect(page).not.toContain('allow-');
    // Decoding the attribute gives back the document, with the scheme pinned in front.
    expect(srcdocs(page, 'doc-dark')).toEqual([DARK + hostile]);
    expect(srcdocs(page, 'frag')).toEqual([hostile]);
  });

  it('escapes quotes so the document cannot break out of srcdoc', () => {
    const quoted = '<p title="a" data-x=\'b\'>c</p>';
    const page = inspect(result([part('doc', quoted)]));
    expect(page).toContain('srcdoc="&lt;p title=&quot;a&quot; data-x=&#39;b&#39;&gt;c&lt;/p&gt;"');
    expect(srcdocs(page, 'frag')).toEqual([quoted]);
  });

  it('escapes the crash page message and detail', () => {
    const page = crashPage({
      kind: 'crash',
      message: '<img src=x onerror=alert(1)>',
      detail: '</pre><script>alert(1)</script>',
    });
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(page).toContain('&lt;/pre&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(page).not.toContain('<script');
    expect(page).not.toContain('<img');
    expect(page).toContain('<meta name="color-scheme" content="light dark">');
  });
});

describe('email shell: color scheme and viewport meta', () => {
  it('declares both color schemes and a device-width viewport', () => {
    const html = head({ title: 'T', preview: 'Preview text' });
    expect(html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    );
    expect(html).toContain('<meta name="color-scheme" content="light dark" />');
    expect(html).toContain('<meta name="supported-color-schemes" content="light dark" />');
    expect(html).toContain('<span class="preheader">Preview text</span>');
  });

  it('pins the scheme right after the shell head, before its meta tags', () => {
    const shell = '<!DOCTYPE html>\n<html lang="en">\n' + head({ title: 'T' });
    const pinned = withScheme(shell, 'dark');
    expect(pinned).toContain('<head>' + DARK);
    expect(pinned.indexOf(DARK)).toBeLessThan(pinned.indexOf('name="color-scheme"'));
  });
});
