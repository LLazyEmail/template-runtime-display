import { describe, expect, it } from 'vitest';
import {
  defineTemplate,
  diffRenders,
  explain,
  formatDiff,
  inspect,
  renderTemplate,
  RenderError,
} from '../src/index';
import type { Finding, PartStatus, PartTrace, RenderResult, Template } from '../src/index';

function part(
  id: string,
  html: string,
  status: PartStatus = 'ok',
  extra: Partial<PartTrace> = {},
): PartTrace {
  return { id, status, html, chars: html.length, ms: 0, ...extra };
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

type Props = Record<string, never>;

function template(
  parts: Template<Props>['parts'],
  compose: Template<Props>['compose'] = (p) => Object.values(p).join('\n'),
  id = 'demo',
): Template<Props> {
  return defineTemplate<Props>({ id, parts, compose });
}

function thrown(t: Template<Props>): RenderError {
  try {
    renderTemplate(t, {});
  } catch (error) {
    if (error instanceof RenderError) return error;
    throw error;
  }
  throw new Error('expected a throw');
}

const healthy = template([
  { id: 'head', render: () => '<h1>Hi</h1>' },
  { id: 'body', render: () => '<p>Hello</p>' },
]);

const flaky = template([
  { id: 'head', render: () => '<h1>Hi</h1>' },
  { id: 'blank', render: () => '' },
  {
    id: 'promo',
    render: () => {
      throw new TypeError('code is undefined');
    },
  },
  { id: 'footer', render: () => '<p>Bye</p>' },
]);

describe('explain: edge cases', () => {
  it('summarises a healthy render with one line per part', () => {
    const text = explain(renderTemplate(healthy, {}));
    const lines = text.split('\n');
    expect(lines[0]).toBe('demo: ok (2 parts, 24 chars)');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^ {2}head ok 11 chars [\d.]+ms$/);
    expect(lines[2]).toMatch(/^ {2}body ok 12 chars [\d.]+ms$/);
  });

  it('reports a template with no parts as ok with zero counts', () => {
    const empty = template([], () => '', 'empty');
    expect(explain(renderTemplate(empty, {}))).toBe('empty: ok (0 parts, 0 chars)');
  });

  it('marks an empty part and keeps the render ok', () => {
    const text = explain(
      result([part('a', '<p>A</p>'), part('b', '', 'empty')], { html: '<p>A</p>' }),
    );
    expect(text).toBe('demo: ok (2 parts, 8 chars)\n  a ok 8 chars 0ms\n  b empty 0 chars 0ms');
  });

  it('names the error of a collected failure and still lists the later parts', () => {
    const collected = renderTemplate(flaky, {}, { onError: 'collect' });
    const lines = explain(collected).split('\n');
    expect(lines[0]).toMatch(/^demo: failed \(4 parts, \d+ chars\)$/);
    expect(lines[3]).toMatch(/^ {2}promo error 0 chars [\d.]+ms TypeError: code is undefined$/);
    expect(lines[4]).toMatch(/^ {2}footer ok 10 chars/);
  });

  it('starts with the error message and shows skipped parts for a thrown RenderError', () => {
    const error = thrown(flaky);
    const lines = explain(error).split('\n');
    expect(lines[0]).toBe('template "demo" failed at part "promo": code is undefined');
    expect(lines[0]).not.toContain('parts,');
    expect(lines[3]).toContain('promo error');
    expect(lines[4]).toMatch(/^ {2}footer skipped 0 chars/);
    expect(lines).toHaveLength(5);
  });

  it('adds a compose error line when compose failed in collect mode', () => {
    const broken = template([{ id: 'a', render: () => 'A' }], () => {
      throw new RangeError('compose broke');
    });
    const text = explain(renderTemplate(broken, {}, { onError: 'collect' }));
    expect(text.split('\n')).toEqual([
      'demo: failed (1 parts, 0 chars)',
      expect.stringMatching(/^ {2}a ok 1 chars/),
      '  compose error RangeError: compose broke',
    ]);
  });

  it('shows no error detail for a failed part whose trace has none', () => {
    const text = explain(result([part('a', '', 'error')], { ok: false, html: '' }));
    expect(text).toBe('demo: failed (1 parts, 0 chars)\n  a error 0 chars 0ms');
  });

  it('does not escape or reformat part ids and messages', () => {
    const text = explain(
      result([part('<b>', '', 'error', { error: { name: 'E', message: 'a\nb' } })], {
        ok: false,
        html: '',
      }),
    );
    expect(text).toContain('  <b> error 0 chars 0ms E: a\nb');
  });
});

describe('inspect: option combinations', () => {
  const before = renderTemplate(healthy, {});
  const edited = template([
    { id: 'head', render: () => '<h1>Hi</h1>' },
    { id: 'body', render: () => '<p>Hello there</p>' },
    { id: 'cta', render: () => '<a href="#">Go</a>' },
  ]);
  const after = renderTemplate(edited, {});

  it('applies title, compareTo and findings together', () => {
    const html = inspect(after, { title: 'Weekly check', compareTo: before, findings: [] });
    expect(html).toContain('<title>Weekly check</title>');
    expect(html).toContain('Changes since the previous render');
    expect(html).toContain('<span class="chip c-changed">changed</span>');
    expect(html).toContain(
      '<span class="name">cta</span> <span class="chip c-added">added</span> <span class="meta">+18 chars</span>',
    );
    expect(html).toContain('<strong>No findings</strong>');
  });

  it('lists removed parts in the comparison with a negative delta', () => {
    const html = inspect(before, { compareTo: after });
    expect(html).toContain(
      '<span class="name">cta</span> <span class="chip c-removed">removed</span> <span class="meta">-18 chars</span>',
    );
  });

  it('shows custom findings instead of running the built-in rules', () => {
    const findings: Finding[] = [
      {
        rule: 'custom-rule',
        severity: 'warn',
        partId: 'body',
        message: 'Body is short',
        fix: 'Add a sentence',
      },
    ];
    const html = inspect(after, { findings });
    expect(html).toContain('custom-rule');
    expect(html).toContain('Body is short');
    expect(html).toContain('Fix: Add a sentence');
  });

  it('escapes custom findings', () => {
    const html = inspect(after, {
      findings: [{ rule: '<r>', severity: 'info', message: '<script>x</script>' }],
    });
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
  });

  it('leaves out the findings section when there is no document', () => {
    const html = inspect(thrown(flaky), { findings: [] });
    expect(html).not.toContain('<h2>Findings</h2>');
    expect(html).toContain('No document.');
  });

  it('compares a thrown render with a collected earlier render', () => {
    const earlier = renderTemplate(flaky, {}, { onError: 'collect' });
    const html = inspect(thrown(flaky), { compareTo: earlier });
    expect(html).toContain('Render threw in part “promo”');
    expect(html).toContain('Changes since the previous render');
    expect(html).toContain(
      '<span class="name">footer</span> <span class="chip c-changed">changed</span>',
    );
  });

  it('treats an empty title as the title instead of the default', () => {
    expect(inspect(before, { title: '' })).toContain('<title></title>');
  });

  it('reports no changes when comparing two renders with no parts', () => {
    const empty = result([], { html: '' });
    expect(inspect(empty, { compareTo: empty })).toContain('No changes since the previous render.');
  });
});

describe('diffRenders: edge cases', () => {
  it('reports no change between two empty renders', () => {
    const empty = result([], { html: '' });
    const diff = diffRenders(empty, empty);
    expect(diff.changed).toBe(false);
    expect(diff.parts).toEqual([]);
    expect(formatDiff(diff)).toBe('demo: no changes');
  });

  it('treats every part of an empty before render as added', () => {
    const diff = diffRenders(result([], { html: '' }), result([part('a', 'A'), part('b', 'B')]));
    expect(diff.changed).toBe(true);
    expect(diff.parts.map((p) => [p.id, p.change, p.charsDelta])).toEqual([
      ['a', 'added', 1],
      ['b', 'added', 1],
    ]);
    expect(formatDiff(diff)).toContain('  a added (+1 chars)');
  });

  it('treats every part of an empty after render as removed', () => {
    const diff = diffRenders(result([part('a', 'A')]), result([], { html: '' }));
    expect(diff.parts[0]).toMatchObject({ id: 'a', change: 'removed', charsDelta: -1 });
    expect(diff.parts[0]?.statusAfter).toBeUndefined();
    expect(formatDiff(diff)).toContain('  a removed (-1 chars)');
  });

  it('keeps before parts first and appends new after parts', () => {
    const diff = diffRenders(
      result([part('a', 'A'), part('b', 'B')]),
      result([part('c', 'C'), part('a', 'A')]),
    );
    expect(diff.parts.map((p) => `${p.id}:${p.change}`)).toEqual([
      'a:unchanged',
      'b:removed',
      'c:added',
    ]);
  });

  it('detects a part that started failing', () => {
    const diff = diffRenders(
      result([part('promo', '<p>Code</p>')]),
      result([part('promo', '', 'error', { error: { name: 'TypeError', message: 'x' } })]),
    );
    expect(diff.changed).toBe(true);
    expect(diff.parts[0]).toMatchObject({
      change: 'changed',
      statusBefore: 'ok',
      statusAfter: 'error',
      charsDelta: -11,
    });
  });

  it('detects a fix when a failed part renders again', () => {
    const diff = diffRenders(
      result([part('promo', '', 'error')]),
      result([part('promo', '<p>Code</p>')]),
    );
    expect(diff.parts[0]).toMatchObject({
      change: 'changed',
      statusBefore: 'error',
      statusAfter: 'ok',
      charsDelta: 11,
    });
  });

  it('compares a thrown render by turning it into a result first', () => {
    const error = thrown(flaky);
    const collected = renderTemplate(flaky, {}, { onError: 'collect' });
    const asResult = { ...collected, html: '', parts: error.trace, ok: false };
    const diff = diffRenders(asResult, collected);
    expect(diff.changed).toBe(true);
    expect(diff.parts.find((p) => p.id === 'footer')).toMatchObject({
      change: 'changed',
      statusBefore: 'skipped',
      statusAfter: 'ok',
    });
  });

  it('is not symmetric: swapping the inputs swaps added and removed', () => {
    const a = result([part('x', 'X')]);
    const b = result([part('y', 'YY')]);
    expect(diffRenders(a, b).parts.map((p) => p.change)).toEqual(['removed', 'added']);
    expect(diffRenders(b, a).parts.map((p) => p.change)).toEqual(['removed', 'added']);
    expect(diffRenders(a, b).parts.map((p) => p.id)).toEqual(['x', 'y']);
    expect(diffRenders(b, a).parts.map((p) => p.id)).toEqual(['y', 'x']);
  });

  it('records both template ids when comparing different templates', () => {
    const diff = diffRenders(
      result([part('a', 'A')], { templateId: 'one' }),
      result([part('a', 'A')], { templateId: 'two' }),
    );
    expect(diff.templateBefore).toBe('one');
    expect(diff.templateAfter).toBe('two');
    expect(diff.changed).toBe(false);
    expect(formatDiff(diff)).toBe('two: no changes');
  });

  it('diffs multi-line part output line by line', () => {
    const diff = diffRenders(
      result([part('a', '<p>1</p>\n<p>2</p>\n<p>3</p>')]),
      result([part('a', '<p>1</p>\n<p>two</p>\n<p>3</p>')]),
    );
    expect(diff.parts[0]?.lines).toEqual([
      { kind: 'same', text: '<p>1</p>' },
      { kind: 'del', text: '<p>2</p>' },
      { kind: 'add', text: '<p>two</p>' },
      { kind: 'same', text: '<p>3</p>' },
    ]);
  });
});
