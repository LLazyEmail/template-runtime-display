import { describe, expect, it } from 'vitest';
import type { PartTrace, RenderResult } from '../src/index';
import { lintEmail } from '../src/quality/lint';

function part(id: string, html: string): PartTrace {
  return { id, status: 'ok', html, chars: html.length, ms: 0 };
}

function result(parts: PartTrace[], html?: string): RenderResult {
  return { templateId: 'demo', ok: true, html: html ?? parts.map((p) => p.html).join(''), parts };
}

describe('remaining lint rules', () => {
  it('flags a short or long preheader and accepts one in range', () => {
    const short = lintEmail(
      result(
        [part('head', '<span class="preheader">Hi</span>')],
        '<span class="preheader">Hi</span>',
      ),
    );
    expect(short.some((f) => f.rule === 'preheader-length')).toBe(true);

    const longText = 'x'.repeat(120);
    const long = lintEmail(
      result(
        [part('head', `<span class="x preheader y">${longText}</span>`)],
        `<span class="x preheader y">${longText}</span>`,
      ),
    );
    expect(long.some((f) => f.rule === 'preheader-length')).toBe(true);

    const ok = 'A short preview line that the inbox can show after the subject.';
    const fine = lintEmail(
      result(
        [part('head', `<span class="preheader">${ok}</span>`)],
        `<span class="preheader">${ok}</span>`,
      ),
    );
    expect(fine.some((f) => f.rule === 'preheader-length')).toBe(false);
  });

  it('counts preheader text after removing nested and malformed tags', () => {
    const body = 'A short preview line that <b>the inbox</b> can show after the subject.';
    const nested = `<span class="preheader">${body}</span>`;
    expect(
      lintEmail(result([part('head', nested)], nested)).some((f) => f.rule === 'preheader-length'),
    ).toBe(false);

    // Malformed angle brackets follow the old `<[^>]+>` rule: `<<b>` is one tag,
    // `<>` and a trailing `<` are kept as text.
    const odd = `<span class="preheader"><<b>script>${'x'.repeat(120)}<> <</span>`;
    const findings = lintEmail(result([part('head', odd)], odd));
    const finding = findings.find((f) => f.rule === 'preheader-length');
    expect(finding?.message).toBe('Preheader is 131 characters. Aim for 40–110.');
  });

  it('flags SVG images and CSS background-image', () => {
    const findings = lintEmail(
      result([
        part('logo', '<img src="logo.svg" alt="Logo" width="40" height="40">'),
        part('hero', '<td style="background-image:url(hero.jpg)">x</td>'),
      ]),
    );
    expect(findings.filter((f) => f.rule === 'no-svg-background')).toHaveLength(2);
  });

  it('flags a padded link that is not in a table', () => {
    const bare = lintEmail(
      result([part('cta', '<a href="https://example.com" style="padding:12px 20px">Read</a>')]),
    );
    expect(bare.some((f) => f.rule === 'button-needs-table' && f.partId === 'cta')).toBe(true);

    const tabled = lintEmail(
      result([
        part(
          'cta',
          '<table><tr><td><a href="https://example.com" style="padding:12px">Read</a></td></tr></table>',
        ),
      ]),
    );
    expect(tabled.some((f) => f.rule === 'button-needs-table')).toBe(false);
  });

  it('flags styles that live only in a head block', () => {
    const html = '<head><style>p{color:red}</style></head><body><p>Hi</p></body>';
    const findings = lintEmail(result([part('shell', html)], html));
    expect(findings.some((f) => f.rule === 'style-in-head-only')).toBe(true);

    const inlined =
      '<head><style>p{color:red}</style></head><body><p style="color:red">Hi</p></body>';
    expect(
      lintEmail(result([part('shell', inlined)], inlined)).some(
        (f) => f.rule === 'style-in-head-only',
      ),
    ).toBe(false);
  });

  it('prompts on PNG or SVG when dark mode is declared and no swap exists', () => {
    const html =
      '<meta name="color-scheme" content="light dark"><img src="logo.png" alt="Logo" width="10" height="10">';
    const findings = lintEmail(result([part('logo', html)], html));
    expect(findings.some((f) => f.rule === 'dark-mode-images' && f.partId === 'logo')).toBe(true);

    const swapped =
      '<meta name="color-scheme" content="light dark"><style>@media (prefers-color-scheme: dark){}</style><img src="logo.png" alt="Logo" width="10" height="10">';
    expect(
      lintEmail(result([part('logo', swapped)], swapped)).some(
        (f) => f.rule === 'dark-mode-images',
      ),
    ).toBe(false);
  });

  it('reports an empty preheader and ignores a missing one', () => {
    const empty = '<span class="preheader"><b></b> </span>';
    const finding = lintEmail(result([part('head', empty)], empty)).find(
      (f) => f.rule === 'preheader-length',
    );
    expect(finding?.message).toBe('Preheader is 0 characters. Aim for 40–110.');
    expect(finding?.excerpt).toBe('(empty)');

    const none = '<p>No preview text here</p>';
    expect(
      lintEmail(result([part('body', none)], none)).some((f) => f.rule === 'preheader-length'),
    ).toBe(false);
  });

  it('flags an SVG that is only in the full HTML, not in a part', () => {
    const html = '<img src="logo.svg" alt="Logo" width="40" height="40">';
    const findings = lintEmail(result([part('body', '<p>Hi</p>')], html));
    const svg = findings.filter((f) => f.rule === 'no-svg-background');
    expect(svg).toHaveLength(1);
    expect(svg[0]?.partId).toBeUndefined();
  });

  it('reads single-quoted, unquoted, and missing image sources for dark mode', () => {
    const meta = '<meta name="color-scheme" content="light dark">';
    const html =
      meta +
      "<img src='logo.png' alt=''>" +
      '<img src=hero.svg alt="">' +
      '<img alt="no source">' +
      '<img src="photo.jpg" alt="">';
    const findings = lintEmail(result([part('logo', html)], html)).filter(
      (f) => f.rule === 'dark-mode-images',
    );
    expect(findings).toHaveLength(2);
  });
});
