import { describe, expect, it } from 'vitest';
import { letters } from '../corpus/letters';

describe('release corpus', () => {
  for (const letter of letters) {
    it(`${letter.id} renders the expected parts (${letter.standsFor})`, () => {
      const result = letter.render();
      expect(result.ok).toBe(letter.expectOk);
      expect(result.html.length).toBeGreaterThan(0);
      expect(result.html).toContain('<!DOCTYPE html');
      if (letter.expectHtml) expect(result.html).toContain(letter.expectHtml);
      expect(result.parts.map((part) => part.id)).toEqual(letter.expectParts);
      expect(result.quality).toBeDefined();
      expect(result.quality?.text.length).toBeGreaterThan(0);
    });
  }

  it('keeps the weekly letter free of error-severity findings', () => {
    const weekly = letters.find((letter) => letter.id === 'weekly');
    expect(weekly).toBeDefined();
    const findings = weekly?.render().quality?.findings ?? [];
    expect(findings.filter((finding) => finding.severity === 'error')).toEqual([]);
  });

  it('keeps Lit markers out of the Lit letter', () => {
    const lit = letters.find((letter) => letter.id === 'lit');
    const html = lit?.render().html ?? '';
    expect(html).not.toContain('<!--lit');
    expect(html).not.toContain('TemplateResult');
  });

  it('records the broken part instead of hiding it', () => {
    const broken = letters.find((letter) => letter.id === 'broken');
    const result = broken?.render();
    const bad = result?.parts.find((part) => part.id === 'bad');
    expect(bad?.status).toBe('error');
    expect(bad?.error?.message).toBe('promo data missing');
    expect(result?.parts.find((part) => part.id === 'later')?.status).toBe('ok');
  });
});
