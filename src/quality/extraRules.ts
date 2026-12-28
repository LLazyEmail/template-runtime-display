import type { RenderResult } from '../runtime/types';
import type { Finding } from './lint';

const PREHEADER_MIN = 40;
const PREHEADER_MAX = 110;

function excerpt(html: string, max = 80): string {
  const flat = html.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

function attributePattern(name: string): RegExp {
  const tail = `\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`;
  return new RegExp(`(?:^|[\\s/])${name}${tail}`, 'i');
}

/**
 * Remove HTML tags the way a single `<[^>]+>` replacement does (from a `<`
 * through the next `>`, when at least one character sits between them), but by
 * scanning instead of replacing, so no multi-character pattern is rewritten.
 */
function stripTags(html: string): string {
  let out = '';
  let i = 0;
  while (i < html.length) {
    if (html[i] === '<') {
      const end = html.indexOf('>', i + 1);
      if (end > i + 1) {
        i = end + 1;
        continue;
      }
    }
    out += html[i];
    i += 1;
  }
  return out;
}

/** Inbox preview text is the hidden `.preheader` span the shell emits. */
export function preheaderLength(result: RenderResult): Finding[] {
  const match = result.html.match(
    /<span\b[^>]*class\s*=\s*["'][^"']*\bpreheader\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
  );
  if (!match) return [];
  const text = stripTags(match[1] as string)
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length >= PREHEADER_MIN && text.length <= PREHEADER_MAX) return [];
  return [
    {
      rule: 'preheader-length',
      severity: 'warn',
      message: `Preheader is ${text.length} characters. Aim for ${PREHEADER_MIN}–${PREHEADER_MAX}.`,
      fix: 'Write preview text the inbox can show after the subject, about 40–110 characters.',
      excerpt: excerpt(text || '(empty)'),
      clients: ['gmail', 'apple-mail'],
    },
  ];
}

export function noSvgBackground(result: RenderResult): Finding[] {
  const imgSvg = /<img\b[^>]*\bsrc\s*=\s*["'][^"']+\.svg(?:[?"'])/i;
  const bgImage = /background(?:-image)?\s*:[^;]*url\s*\(/i;
  const findings: Finding[] = [];
  for (const part of result.parts) {
    if (imgSvg.test(part.html) || bgImage.test(part.html)) {
      findings.push({
        rule: 'no-svg-background',
        severity: 'warn',
        partId: part.id,
        message: 'SVG image or CSS background-image. Outlook and some Gmail accounts drop these.',
        fix: 'Use a raster image (PNG/JPEG) in an <img> with alt, width and height.',
        excerpt: excerpt(part.html),
        clients: ['outlook-windows', 'gmail'],
      });
    }
  }
  if (findings.length === 0 && (imgSvg.test(result.html) || bgImage.test(result.html))) {
    findings.push({
      rule: 'no-svg-background',
      severity: 'warn',
      message: 'SVG image or CSS background-image. Outlook and some Gmail accounts drop these.',
      fix: 'Use a raster image (PNG/JPEG) in an <img> with alt, width and height.',
      excerpt: excerpt(result.html),
      clients: ['outlook-windows', 'gmail'],
    });
  }
  return findings;
}

/** An `<a>` with padding and no nearby table is ignored by Outlook. */
export function buttonNeedsTable(result: RenderResult): Finding[] {
  const findings: Finding[] = [];
  const re = /<a\b[^>]*>/gi;
  for (const part of result.parts) {
    const hasTable = /<table\b/i.test(part.html);
    for (const match of part.html.matchAll(re)) {
      const tag = match[0];
      const style = attributePattern('style').exec(tag);
      const value = style?.[1] ?? style?.[2] ?? style?.[3] ?? '';
      if (/padding\s*:/i.test(value) && !hasTable) {
        findings.push({
          rule: 'button-needs-table',
          severity: 'warn',
          partId: part.id,
          message: 'Button is an <a> with padding and no table. Outlook ignores that padding.',
          fix: 'Wrap the link in a single-cell table and set the padding on the <td>.',
          excerpt: excerpt(tag),
          clients: ['outlook-windows'],
        });
      }
    }
  }
  return findings;
}

/** Gmail sometimes drops <style>; critical styles need an inline fallback. */
export function styleInHeadOnly(result: RenderResult): Finding[] {
  if (!/<style\b/i.test(result.html)) return [];
  const body = result.html.replace(/<head[\s\S]*?<\/head>/gi, '');
  if (/style\s*=/i.test(body)) return [];
  return [
    {
      rule: 'style-in-head-only',
      severity: 'warn',
      message: 'Styles live only in a <style> block. Some Gmail accounts drop <style>.',
      fix: 'Inline critical styles on the elements that need them.',
      clients: ['gmail'],
    },
  ];
}

/**
 * A PNG/SVG next to a color-scheme meta is a dark-mode risk: transparent
 * logos vanish on a dark canvas. We cannot see the pixels, so this is a
 * prompt, not a measurement.
 */
export function darkModeImages(result: RenderResult): Finding[] {
  if (!/<meta\b[^>]*color-scheme/i.test(result.html)) return [];
  if (/prefers-color-scheme/i.test(result.html)) return [];
  const findings: Finding[] = [];
  const re = /<img\b[^>]*>/gi;
  for (const part of result.parts) {
    for (const match of part.html.matchAll(re)) {
      const tag = match[0];
      const src = attributePattern('src').exec(tag);
      const url = src?.[1] ?? src?.[2] ?? src?.[3] ?? '';
      if (/\.(png|svg)(?:[?#]|$)/i.test(url)) {
        findings.push({
          rule: 'dark-mode-images',
          severity: 'info',
          partId: part.id,
          message: 'PNG or SVG with dark-mode support and no prefers-color-scheme swap.',
          fix: 'Give transparent logos a dark-mode alternative, or a solid background.',
          excerpt: excerpt(tag),
          clients: ['apple-mail', 'outlook'],
        });
      }
    }
  }
  return findings;
}
