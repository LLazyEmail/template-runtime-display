import { describe, expect, it } from 'vitest';
import type { PartTrace, RenderResult } from '../src/index';
import { parseArgs } from '../src/cli/args';
import { crashJsonText, inspectCommand } from '../src/cli/commands';
import { runModule } from '../src/cli/outcome';
import type { Outcome } from '../src/cli/outcome';
import { contrastRatio, darkModeContrast } from '../src/quality/contrast';
import { lintEmail } from '../src/quality/lint';
import type { Rule } from '../src/quality/lint';
import { qualityReport } from '../src/quality/report';
import { byteLength, measureSize } from '../src/quality/size';
import { toText } from '../src/quality/text';

function part(id: string, html: string): PartTrace {
  return { id, status: 'ok', html, chars: html.length, ms: 0 };
}

function result(parts: PartTrace[], html?: string): RenderResult {
  return { templateId: 'demo', ok: true, html: html ?? parts.map((p) => p.html).join(''), parts };
}

/** A document that passes lang, title and unsubscribe, wrapped around a body. */
function doc(body: string): string {
  return `<!doctype html><html lang="en"><head><title>T</title></head><body>${body}<a href="https://example.com/unsubscribe">Unsubscribe</a></body></html>`;
}

function bodyResult(body: string): RenderResult {
  return result([part('body', body)], doc(body));
}

const rules = (findings: { rule: string }[]): string[] => findings.map((f) => f.rule);

describe('dark-mode-contrast: property names', () => {
  it('reads color, not background-color, when background-color comes first', () => {
    const ok = darkModeContrast(
      result([part('card', '<div style="background-color:#ffffff; color:#000000">x</div>')]),
    );
    expect(ok).toEqual([]);

    const low = darkModeContrast(
      result([part('card', '<div style="background-color:#888888;color:#777777">x</div>')]),
    );
    expect(low).toHaveLength(1);
    expect(low[0]?.message).toContain('between #777777 and #888888');
    expect(low[0]?.partId).toBe('card');
  });

  it('does not treat a background-only style as a color pair', () => {
    expect(
      darkModeContrast(result([part('card', '<div style="background-color:#ffffff">x</div>')])),
    ).toEqual([]);
  });

  it('does not read border-color as the text color', () => {
    expect(
      darkModeContrast(
        result([
          part(
            'card',
            '<div style="border-color:#111111; background:#000000; color:#ffffff">x</div>',
          ),
        ]),
      ),
    ).toEqual([]);
    expect(
      darkModeContrast(
        result([part('card', '<div style="border-color:#ffffff; background:#000">x</div>')]),
      ),
    ).toEqual([]);
  });

  it('matches property names case-insensitively and after a semicolon without a space', () => {
    const findings = darkModeContrast(
      result([part('card', '<div style="BACKGROUND-COLOR:#888888;COLOR:#777777">x</div>')]),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('between #777777 and #888888');
  });

  it('still flags a low-contrast pair written in either order', () => {
    for (const style of [
      'color:#777777;background-color:#888888',
      'background-color:#888888; border-color:#000; color:#777777',
      'background:#888888; color:#777777',
    ]) {
      const findings = darkModeContrast(result([part('card', `<p style="${style}">x</p>`)]));
      expect(findings, style).toHaveLength(1);
    }
  });

  it('checks every styled element in a part and every part', () => {
    const findings = darkModeContrast(
      result([
        part(
          'one',
          '<p style="color:#777777;background-color:#888888">a</p><p style="color:#000;background:#fff">b</p>',
        ),
        part('two', "<span style='color:#ccc;background:#ddd'>c</span>"),
      ]),
    );
    expect(findings.map((f) => f.partId)).toEqual(['one', 'two']);
  });
});

describe('contrastRatio: hex forms and boundaries', () => {
  it('ignores the alpha channel of 8-digit and 4-digit hex colors', () => {
    expect(contrastRatio('#000000ff', '#ffffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#00000080', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#000f', '#ffff')).toBeCloseTo(21, 5);
  });

  it('is symmetric and equals 1 for identical colors', () => {
    expect(contrastRatio('#123456', '#abcdef')).toBeCloseTo(
      contrastRatio('#abcdef', '#123456'),
      10,
    );
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 10);
  });

  it('puts the WCAG AA boundary on the right side', () => {
    // #767676 on white is about 4.54:1, #777777 on white is about 4.48:1.
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
    expect(
      darkModeContrast(result([part('p', '<p style="color:#767676;background:#ffffff">x</p>')])),
    ).toEqual([]);
    expect(
      darkModeContrast(result([part('p', '<p style="color:#777777;background:#ffffff">x</p>')])),
    ).toHaveLength(1);
  });

  it('skips named colors and rgb(), which the check does not parse', () => {
    expect(
      darkModeContrast(
        result([
          part(
            'p',
            '<p style="color:gray;background:white">x</p><p style="color:rgb(1,2,3);background:#fff">y</p>',
          ),
        ]),
      ),
    ).toEqual([]);
  });
});

describe('lintEmail: data-* attributes are not the real attribute', () => {
  it('flags an image whose only width and height are data-width and data-height', () => {
    const findings = lintEmail(
      bodyResult('<img src="a.png" alt="a" data-width="10" data-height="10">'),
    ).filter((f) => f.rule === 'img-needs-alt-and-size');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.partId).toBe('body');
  });

  it('flags an image whose only alt is data-alt', () => {
    const findings = lintEmail(bodyResult('<img src="a.png" data-alt="a" width="1" height="1">'));
    expect(rules(findings)).toContain('img-needs-alt-and-size');
  });

  it('flags a link whose only href is data-href', () => {
    const findings = lintEmail(bodyResult('<a data-href="https://example.com">x</a>'));
    expect(rules(findings)).toContain('link-hygiene');
  });

  it('accepts real attributes written after a slash, in uppercase, or unquoted', () => {
    expect(lintEmail(bodyResult('<img/src="a.png" alt="a" width=10 height=10>'))).toEqual([]);
    expect(lintEmail(bodyResult('<IMG SRC="a.png" ALT="a" WIDTH="10" HEIGHT="10">'))).toEqual([]);
    expect(lintEmail(bodyResult("<a HREF='https://example.com'>x</a>"))).toEqual([]);
  });

  it('still accepts images with real alt, width and height next to data-* attributes', () => {
    expect(
      lintEmail(
        bodyResult('<img data-id="7" src="a.png" alt="a" width="10" height="10" data-width="1">'),
      ),
    ).toEqual([]);
  });
});

describe('lintEmail: malformed and unusual markup', () => {
  it('reports lang, title and unsubscribe for an empty document', () => {
    const findings = lintEmail(result([], ''));
    expect(rules(findings)).toEqual([
      'html-lang-and-title',
      'html-lang-and-title',
      'unsubscribe-present',
    ]);
  });

  it('reports lang, title and unsubscribe for a whitespace-only document', () => {
    expect(rules(lintEmail(result([part('blank', '  \n\t ')], '  \n\t ')))).toEqual([
      'html-lang-and-title',
      'html-lang-and-title',
      'unsubscribe-present',
    ]);
  });

  it('does not crash on an unclosed tag', () => {
    const findings = lintEmail(bodyResult('<img src="a.png" alt="a" <a href="#">x'));
    expect(rules(findings)).toContain('img-needs-alt-and-size');
  });

  it('treats width and height in a style attribute as missing attributes', () => {
    const findings = lintEmail(
      bodyResult('<img src="a.png" alt="a" style="width:10px;height:10px">'),
    );
    expect(rules(findings)).toContain('img-needs-alt-and-size');
  });

  it('accepts an empty alt, which marks a decorative image', () => {
    expect(lintEmail(bodyResult('<img src="spacer.gif" alt="" width="1" height="1">'))).toEqual([]);
  });

  it('flags mailto, tel and relative links, and accepts uppercase https', () => {
    const findings = lintEmail(
      bodyResult(
        '<a href="mailto:a@b.c">m</a><a href="tel:+123">t</a><a href="/path">r</a><a href="HTTPS://example.com">ok</a>',
      ),
    ).filter((f) => f.rule === 'link-hygiene');
    expect(findings).toHaveLength(3);
  });

  it('flags a javascript: href with leading whitespace', () => {
    const findings = lintEmail(bodyResult('<a href=" javascript:alert(1)">x</a>'));
    expect(rules(findings)).toContain('link-hygiene');
  });

  it('finds uppercase script tags and unquoted stylesheet links', () => {
    const findings = rules(
      lintEmail(bodyResult('<SCRIPT>x</SCRIPT><link rel=stylesheet href="a.css">')),
    );
    expect(findings).toContain('no-script-or-form');
    expect(findings).toContain('no-external-stylesheet');
  });

  it('lets off skip a custom rule as well as a built-in one', () => {
    const extra: Rule = () => [{ rule: 'custom', severity: 'info', message: 'custom' }];
    const findings = lintEmail(result([], ''), {
      rules: [extra],
      off: ['custom', 'unsubscribe-present'],
    });
    expect(rules(findings)).toEqual(['html-lang-and-title', 'html-lang-and-title']);
  });

  it('returns findings in rule order, built-in rules before extras', () => {
    const extra: Rule = () => [{ rule: 'custom', severity: 'error', message: 'custom' }];
    const findings = lintEmail(
      result([part('p', '<div style="display:flex"><script>x</script></div>')]),
      { rules: [extra] },
    );
    expect(rules(findings)).toEqual([
      'no-flex-grid-layout',
      'no-script-or-form',
      'html-lang-and-title',
      'html-lang-and-title',
      'unsubscribe-present',
      'custom',
    ]);
  });
});

describe('measureSize: empty input and multibyte boundaries', () => {
  it('reports an empty document as ok with zero bytes', () => {
    expect(measureSize(result([], ''))).toEqual({
      bytes: 0,
      limit: 102 * 1024,
      nearLimit: 80 * 1024,
      clipRisk: 'ok',
      perPart: [],
      clippedParts: [],
      unsubscribeClipped: false,
      warnings: [],
    });
  });

  it('counts multibyte characters when deciding near and over', () => {
    // 34 euro signs are 102 bytes, 35 are 105.
    expect(byteLength('€'.repeat(34))).toBe(102);
    expect(measureSize(result([], '€'.repeat(34)), { limit: 102, nearLimit: 100 }).clipRisk).toBe(
      'near',
    );
    expect(measureSize(result([], '€'.repeat(35)), { limit: 102, nearLimit: 100 }).clipRisk).toBe(
      'over',
    );
  });

  it('measures the clip point in bytes, not characters, for the unsubscribe link', () => {
    // 34 euro signs are 102 bytes, so the link starts at byte 102, the limit.
    const report = measureSize(result([], `${'€'.repeat(34)}unsubscribe`), { limit: 102 });
    expect(report.unsubscribeClipped).toBe(true);
    // 33 euro signs are 99 bytes, so the link starts before the limit.
    const early = measureSize(result([], `${'€'.repeat(33)}unsubscribe`), { limit: 102 });
    expect(early.unsubscribeClipped).toBe(false);
  });

  it('counts an unsubscribe link that starts exactly at the limit as clipped', () => {
    const report = measureSize(result([], `${'x'.repeat(100)}Unsubscribe`), { limit: 100 });
    expect(report.clipRisk).toBe('over');
    expect(report.unsubscribeClipped).toBe(true);
  });

  it('keeps document order for parts of the same size', () => {
    const report = measureSize(result([part('a', 'aa'), part('b', 'bb'), part('c', 'cccc')]));
    expect(report.perPart.map((p) => p.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('toText: whitespace and malformed markup', () => {
  it('returns an empty string for whitespace-only and nbsp-only input', () => {
    expect(toText('')).toBe('');
    expect(toText('  \n\t  ')).toBe('');
    expect(toText('<p>&nbsp;&nbsp;</p>')).toBe('');
  });

  it('reads uppercase tags the same as lowercase ones', () => {
    expect(toText('<H1>Hi</H1><P>Para</P><BR>next')).toBe('HI\n\nPara\n\nnext\n');
  });

  it('drops Outlook conditional comments with their content', () => {
    expect(
      toText('<!--[if mso]><table><tr><td>mso only</td></tr></table><![endif]--><p>all</p>'),
    ).toBe('all\n');
  });

  it('keeps the label of a link that wraps other tags', () => {
    expect(toText('<a href="https://a.test"><b>Bold</b> link</a>')).toBe(
      'Bold link (https://a.test)\n',
    );
  });

  it('decodes entities in image alt text', () => {
    expect(toText('<img alt="Tom &amp; Jerry" src="x.png">')).toBe('[Tom & Jerry]\n');
  });

  it('uppercases a link URL inside a heading, because headings are uppercased', () => {
    expect(toText('<h2>See <a href="https://a.test/Path">this</a></h2>')).toBe(
      'SEE THIS (HTTPS://A.TEST/PATH)\n',
    );
  });

  it('leaves lines unwrapped for a negative width', () => {
    const line = 'one two three four five six seven eight nine ten';
    expect(toText(`<p>${line}</p>`, { width: -5 })).toBe(`${line}\n`);
  });

  it('drops text between a stray < and the next >, as a tag would be', () => {
    // toText reads generated markup, where a bare < is escaped. An unescaped one
    // is treated as the start of a tag that ends at the next >.
    expect(toText('<p>1 < 2 and 3 > 2</p>')).toBe('1 2\n');
  });
});

describe('qualityReport', () => {
  it('does not mutate the render result', () => {
    const input = bodyResult('<p>Hello</p>');
    const before = structuredClone(input);
    const report = qualityReport(input);
    expect(input).toEqual(before);
    expect(report.size.bytes).toBe(byteLength(input.html));
    expect(report.text).toContain('Hello');
  });
});

describe('parseArgs: edge cases', () => {
  it('accepts the port boundaries 0 and 65535 and rejects 65536', () => {
    expect(parseArgs(['dev', 'a.mjs', '--port', '0'])).toMatchObject({ kind: 'dev', port: 0 });
    expect(parseArgs(['dev', 'a.mjs', '--port=65535'])).toMatchObject({ kind: 'dev', port: 65535 });
    expect(parseArgs(['dev', 'a.mjs', '--port', '65536'])).toEqual({
      kind: 'error',
      message: 'Invalid port "65536". Use a number from 0 to 65535.',
    });
  });

  it('collects repeated --watch flags in both styles, in order', () => {
    expect(parseArgs(['dev', 'a.mjs', '--watch', 'x', '--watch=y', '--watch', 'z'])).toEqual({
      kind: 'dev',
      file: 'a.mjs',
      port: 4177,
      host: '127.0.0.1',
      watch: ['x', 'y', 'z'],
    });
  });

  it('shows help when -h or --help follows a command', () => {
    expect(parseArgs(['dev', 'a.mjs', '-h'])).toEqual({ kind: 'help' });
    expect(parseArgs(['inspect', 'a.mjs', '--help'])).toEqual({ kind: 'help' });
  });

  it('keeps an = inside an option value', () => {
    expect(parseArgs(['inspect', 'a.mjs', '--out=b=c.html'])).toEqual({
      kind: 'inspect',
      file: 'a.mjs',
      out: 'b=c.html',
    });
  });

  it('lets the last of a repeated option win', () => {
    expect(parseArgs(['dev', '--port', '1', '--port', '2', 'a.mjs'])).toMatchObject({ port: 2 });
  });

  it.each([
    [['inspect', 'a.mjs', '--out'], /--out needs a value/],
    [['inspect', 'a.mjs', '--json='], /--json needs a value/],
    [['inspect', 'a.mjs', '--fail-on'], /--fail-on needs a value/],
    [['inspect', 'a.mjs', '--fail-on', 'Warn'], /Invalid --fail-on "Warn"/],
    [['dev', 'a.mjs', '--watch'], /--watch needs a value/],
    [['inspect', 'a.mjs', '-v'], /Unknown option "-v" for inspect/],
    [['inspect', 'a.mjs', '--unknown=1'], /Unknown option "--unknown" for inspect/],
    [['version'], /Unknown command "version"/],
  ])('rejects %j', (argv: string[], message: RegExp) => {
    const command = parseArgs(argv);
    expect(command.kind).toBe('error');
    expect((command as { message: string }).message).toMatch(message);
  });
});

describe('inspectCommand and runModule: failures', () => {
  const fx = (name: string): string => new URL(`./fixtures/${name}`, import.meta.url).pathname;

  function deps(outcome: Outcome) {
    const written = new Map<string, string>();
    const logged: string[] = [];
    return {
      written,
      logged,
      deps: {
        render: async () => outcome,
        write: async (file: string, contents: string) => void written.set(file, contents),
        log: (line: string) => void logged.push(line),
      },
    };
  }

  it('turns a module that throws a string into a crash', async () => {
    const outcome = await runModule(fx('bad-throw.mjs'));
    expect(outcome.kind).toBe('crash');
  });

  it('writes crash JSON without a detail field when there is no detail', () => {
    expect(JSON.parse(crashJsonText({ kind: 'crash', message: 'nope' }))).toEqual({
      ok: false,
      crash: { message: 'nope' },
    });
  });

  it('exits 2 on a crash without detail and does not print an empty detail line', async () => {
    const d = deps({ kind: 'crash', message: 'nope' });
    const code = await inspectCommand('m.mjs', 'out.html', d.deps, 'trace.json');
    expect(code).toBe(2);
    expect(d.logged).toEqual(['Could not render m.mjs: nope', 'Report written to out.html']);
    expect(JSON.parse(d.written.get('trace.json') ?? '')).toEqual({
      ok: false,
      crash: { message: 'nope' },
    });
  });

  it('propagates a write failure instead of reporting success', async () => {
    const outcome = await runModule(fx('ok.mjs'));
    await expect(
      inspectCommand('ok.mjs', 'out.html', {
        render: async () => outcome,
        write: async () => {
          throw new Error('EACCES');
        },
        log: () => {},
      }),
    ).rejects.toThrow('EACCES');
  });
});
