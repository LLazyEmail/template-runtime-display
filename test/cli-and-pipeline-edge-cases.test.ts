import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { USAGE, parseArgs } from '../src/cli/args';
import type { Command } from '../src/cli/args';
import { inspectCommand } from '../src/cli/commands';
import { forkRender } from '../src/cli/fork';
import { runModule } from '../src/cli/outcome';
import type { Outcome } from '../src/cli/outcome';
import { crashPage, renderChanged, toInspectable } from '../src/cli/pages';
import { startServer } from '../src/cli/server';
import type { DevServer } from '../src/cli/server';
import { diffLines, formatDiff, trimContext } from '../src/inspect/diff';
import { failingFindings, summarizeFindings } from '../src/inspect/findings';
import { traceJson } from '../src/inspect/json';
import { withScheme } from '../src/inspect/scheme';
import type { Finding } from '../src/quality/lint';

const fx = (name: string): string => new URL(`./fixtures/${name}`, import.meta.url).pathname;

const message = (command: Command): string =>
  command.kind === 'error' ? command.message : `not an error: ${command.kind}`;

describe('parseArgs: help and version placement', () => {
  it('treats help as the first argument as help and ignores what follows', () => {
    expect(parseArgs(['help', 'dev', '--bogus'])).toEqual({ kind: 'help' });
  });

  it('reads -v and --version only as the first argument', () => {
    expect(parseArgs(['--version', 'extra'])).toEqual({ kind: 'version' });
    expect(parseArgs(['dev', 'a.mjs', '--version'])).toMatchObject({ kind: 'error' });
    expect(message(parseArgs(['inspect', 'a.mjs', '-v']))).toBe('Unknown option "-v" for inspect.');
  });

  it('lets -h after a command win over a later invalid option', () => {
    expect(parseArgs(['dev', 'a.mjs', '-h', '--bogus'])).toEqual({ kind: 'help' });
  });

  it('stops at an earlier invalid option, even when -h comes later', () => {
    expect(message(parseArgs(['dev', 'a.mjs', '--bogus', '-h']))).toBe(
      'Unknown option "--bogus" for dev.',
    );
  });

  it('documents both commands and every option in the usage text', () => {
    for (const word of [
      'dev <module>',
      'inspect <module>',
      '--port',
      '--host',
      '--watch',
      '--out',
      '--json',
      '--fail-on',
      '--help',
      '--version',
    ]) {
      expect(USAGE).toContain(word);
    }
  });
});

describe('parseArgs: option and path placement', () => {
  it('accepts the module path before, between or after options', () => {
    const expected = { kind: 'inspect', file: 'a.mjs', out: 'r.html', json: 't.json' };
    expect(parseArgs(['inspect', 'a.mjs', '--out', 'r.html', '--json', 't.json'])).toEqual(
      expected,
    );
    expect(parseArgs(['inspect', '--out', 'r.html', 'a.mjs', '--json', 't.json'])).toEqual(
      expected,
    );
    expect(parseArgs(['inspect', '--out=r.html', '--json=t.json', 'a.mjs'])).toEqual(expected);
  });

  it('takes --help as the value when it follows an option that needs one', () => {
    expect(parseArgs(['inspect', 'a.mjs', '--out', '--help'])).toMatchObject({
      kind: 'inspect',
      out: '--help',
    });
  });

  it('takes an option value that looks like a flag as written', () => {
    expect(parseArgs(['inspect', 'a.mjs', '--out', '-x.html'])).toMatchObject({ out: '-x.html' });
    expect(parseArgs(['dev', 'a.mjs', '--watch', '-dir'])).toMatchObject({ watch: ['-dir'] });
  });

  it('reports -- as an unknown option, because there is no end-of-options marker', () => {
    expect(message(parseArgs(['inspect', '--', 'a.mjs']))).toBe('Unknown option "--" for inspect.');
    expect(message(parseArgs(['dev', 'a.mjs', '--']))).toBe('Unknown option "--" for dev.');
  });

  it('rejects inspect-only options for dev and dev-only options for inspect', () => {
    expect(message(parseArgs(['dev', 'a.mjs', '--fail-on', 'warn']))).toBe(
      'Unknown option "--fail-on" for dev.',
    );
    expect(message(parseArgs(['inspect', 'a.mjs', '--host', '::1']))).toBe(
      'Unknown option "--host" for inspect.',
    );
    expect(message(parseArgs(['inspect', 'a.mjs', '--watch', 'src']))).toBe(
      'Unknown option "--watch" for inspect.',
    );
  });

  it('names the command in the missing-path message', () => {
    expect(message(parseArgs(['inspect', '--out', 'r.html']))).toBe(
      'inspect needs a module path. Example: inspect ./letter.mjs',
    );
    expect(message(parseArgs(['dev', '--port', '0']))).toBe(
      'dev needs a module path. Example: dev ./letter.mjs',
    );
  });

  it('parses --fail-on in the = form and keeps the last value', () => {
    expect(parseArgs(['inspect', 'a.mjs', '--fail-on=error'])).toMatchObject({ failOn: 'error' });
    expect(parseArgs(['inspect', 'a.mjs', '--fail-on', 'warn', '--fail-on=error'])).toMatchObject({
      failOn: 'error',
    });
    expect('failOn' in parseArgs(['inspect', 'a.mjs'])).toBe(false);
  });

  it('rejects --fail-on values that differ in case or name info', () => {
    for (const value of ['ERROR', 'info', 'warning', 'all']) {
      expect(message(parseArgs(['inspect', 'a.mjs', '--fail-on', value]))).toBe(
        `Invalid --fail-on "${value}". Use error or warn.`,
      );
    }
  });
});

describe('parseArgs: --port formats', () => {
  it.each([
    ['0x10', 16],
    ['1e2', 100],
    ['007', 7],
    [' 5 ', 5],
    ['65535', 65535],
  ])('reads --port %j as %i, because the value goes through Number()', (value, port) => {
    expect(parseArgs(['dev', 'a.mjs', '--port', value])).toMatchObject({ port });
  });

  it.each(['4.5', '-1', '1e999', 'Infinity', '65536', '0x10000', ''])(
    'rejects --port %j',
    (value) => {
      const command = parseArgs(['dev', 'a.mjs', '--port', value]);
      expect(command.kind).toBe('error');
      expect(message(command)).toMatch(/needs a value|Invalid port/);
    },
  );
});

describe('runModule: outcomes', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  async function moduleFile(contents: string, name = 'letter.mjs'): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'trd-cli-'));
    dirs.push(dir);
    const file = join(dir, name);
    await writeFile(file, contents, 'utf8');
    return file;
  }

  it('reports a missing module as a crash with its stack as detail', async () => {
    const outcome = await runModule(fx('does-not-exist.mjs'));
    expect(outcome.kind).toBe('crash');
    if (outcome.kind !== 'crash') return;
    expect(outcome.message).toContain('Cannot find module');
    expect(outcome.detail).toContain('Cannot find module');
  });

  it('names the file and the fix when the module exports no template', async () => {
    const outcome = await runModule(fx('no-template.mjs'));
    expect(outcome).toMatchObject({ kind: 'crash' });
    if (outcome.kind !== 'crash') return;
    expect(outcome.message).toContain('does not export a template');
    expect(outcome.message).toContain('export const template = defineEmailTemplate');
    expect(outcome.detail).toBeUndefined();
  });

  it('prefers named exports over a default export', async () => {
    const file = await moduleFile(
      [
        "export const template = { id: 'named', parts: [{ id: 'p', render: () => '<p>n</p>' }] };",
        "export default { template: { id: 'dflt', parts: [] } };",
      ].join('\n'),
    );
    const outcome = await runModule(file);
    expect(outcome.kind).toBe('result');
    if (outcome.kind === 'result') expect(outcome.result.templateId).toBe('named');
  });

  it('uses the default export when only non-template named exports exist', async () => {
    const file = await moduleFile(
      [
        "export const props = { title: 'T' };",
        "export default { template: { id: 'dflt', parts: [{ id: 'p', render: () => '<p>d</p>' }] } };",
      ].join('\n'),
    );
    const outcome = await runModule(file);
    expect(outcome.kind).toBe('result');
    if (outcome.kind === 'result') expect(outcome.result.templateId).toBe('dflt');
  });

  it('lets the module override the collect default with onError throw', async () => {
    const thrown = await runModule(fx('throws.mjs'));
    expect(thrown).toMatchObject({ kind: 'thrown', templateId: 'throws', partId: 'bad' });
    const collected = await runModule(fx('broken.mjs'));
    expect(collected.kind).toBe('result');
    if (collected.kind === 'result') expect(collected.result.ok).toBe(false);
  });

  it('loads a relative path from the current directory', async () => {
    const outcome = await runModule('test/fixtures/ok.mjs');
    expect(outcome).toMatchObject({ kind: 'result' });
  });
});

describe('forkRender: crash details', () => {
  it('attaches the child stderr when the render process dies', async () => {
    const outcome = await forkRender(fx('ok.mjs'), { workerPath: fx('worker-dies.mjs') });
    expect(outcome).toEqual({
      kind: 'crash',
      message: 'The render process ended before reporting (exit code 3).',
      detail: 'about to die\n',
    });
  });

  it('reports a timeout with the limit that was used', async () => {
    const outcome = await forkRender(fx('ok.mjs'), {
      workerPath: fx('worker-loops.mjs'),
      timeoutMs: 120,
    });
    expect(outcome).toMatchObject({
      kind: 'crash',
      message: 'Render timed out after 120ms. Does a part loop forever?',
    });
  });
});

describe('pages', () => {
  it('escapes the crash message and detail', () => {
    const page = crashPage({ kind: 'crash', message: '<b>"x"</b>', detail: '<script>1</script>' });
    expect(page).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(page).toContain('<pre>&lt;script&gt;1&lt;/script&gt;</pre>');
    expect(page).not.toContain('<script>');
    expect(page).toContain('CRASHED');
  });

  it('leaves out the detail block when the crash has no detail', () => {
    expect(crashPage({ kind: 'crash', message: 'nope' })).not.toContain('<pre>');
  });

  it('compares a thrown render with a result through fromError', async () => {
    const thrown = toInspectable(await runModule(fx('throws.mjs')));
    const broken = toInspectable(await runModule(fx('broken.mjs')));
    expect(thrown && broken).toBeTruthy();
    if (!thrown || !broken) return;
    // Same failing part, but the throw skips the parts after it, so the traces differ.
    expect(renderChanged(thrown, thrown)).toBe(false);
    expect(renderChanged(broken, broken)).toBe(false);
    expect(renderChanged(thrown, broken)).toBe(true);
  });
});

describe('inspectCommand: logging and --fail-on', () => {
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

  it('prints the trace, the report path and the findings summary for a healthy render', async () => {
    const d = deps(await runModule(fx('ok.mjs')));
    expect(await inspectCommand('ok.mjs', 'r.html', d.deps)).toBe(0);
    expect(d.logged[0]).toMatch(/^ok: ok \(4 parts/);
    expect(d.logged.slice(-2)).toEqual(['Report written to r.html', 'Email checks: 1 warning']);
  });

  it('does not print the findings summary or run --fail-on for a broken render', async () => {
    const d = deps(await runModule(fx('broken.mjs')));
    expect(await inspectCommand('broken.mjs', 'r.html', d.deps, undefined, 'warn')).toBe(1);
    expect(d.logged.join('\n')).not.toContain('Email checks');
    expect(d.logged.join('\n')).not.toContain('--fail-on');
  });

  it('does not fail a healthy render with only warnings when --fail-on is error', async () => {
    const d = deps(await runModule(fx('ok.mjs')));
    expect(await inspectCommand('ok.mjs', 'r.html', d.deps, 't.json', 'error')).toBe(0);
    expect(d.logged).not.toContain('Failing because of --fail-on error.');
    expect(JSON.parse(d.written.get('t.json') ?? '{}').findings).toHaveLength(1);
  });

  it('fails a healthy render with a warning when --fail-on is warn', async () => {
    const d = deps(await runModule(fx('ok.mjs')));
    expect(await inspectCommand('ok.mjs', 'r.html', d.deps, undefined, 'warn')).toBe(1);
    expect(d.logged.at(-1)).toBe('Failing because of --fail-on warn.');
  });

  it('writes the crash JSON for a module with a syntax error and exits 2', async () => {
    const d = deps(await runModule(fx('syntax.mjs')));
    expect(await inspectCommand('syntax.mjs', 'r.html', d.deps, 'c.json')).toBe(2);
    const json = JSON.parse(d.written.get('c.json') ?? '{}');
    expect(json.ok).toBe(false);
    expect(json.crash.message.length).toBeGreaterThan(0);
    expect(json.crash.detail).toBeTruthy();
    expect(d.written.get('r.html')).toContain('CRASHED');
  });
});

describe('findings helpers: edge cases', () => {
  const finding = (severity: Finding['severity'], rule = 'r'): Finding => ({
    rule,
    severity,
    message: 'm',
  });

  it('treats an error as failing at the warn level too', () => {
    expect(failingFindings([finding('error'), finding('info')], 'warn')).toHaveLength(1);
    expect(failingFindings([finding('warn'), finding('info')], 'error')).toHaveLength(0);
  });

  it('joins every severity in order, with singular and plural words', () => {
    expect(
      summarizeFindings([
        finding('info'),
        finding('warn'),
        finding('error'),
        finding('error'),
        finding('warn'),
        finding('info'),
        finding('info'),
      ]),
    ).toBe('2 errors, 2 warnings, 3 notes');
    expect(summarizeFindings([finding('info')])).toBe('1 note');
  });
});

describe('dev server: routes for thrown and crashed modules', () => {
  const servers: DevServer[] = [];
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
  });

  async function serve(name: string): Promise<string> {
    const server = await startServer({ file: fx(name), port: 0, render: runModule });
    servers.push(server);
    return server.url;
  }

  const get = (url: string, path: string, init?: RequestInit) => fetch(new URL(path, url), init);

  it('serves a thrown render as JSON but has no document for /email', async () => {
    const url = await serve('throws.mjs');
    const trace = await get(url, '/trace.json');
    expect(trace.status).toBe(200);
    expect(trace.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await trace.json()).toMatchObject({ ok: false, threw: { partId: 'bad' } });

    const email = await get(url, '/email');
    expect(email.status).toBe(404);
    expect(await email.text()).toBe(
      'No document: the render did not produce one. Open / to see why.',
    );
    expect(await (await get(url, '/')).text()).toContain('bad');
  });

  it('shows the crash page and 404s for /email and /trace.json when the module crashes', async () => {
    const url = await serve('syntax.mjs');
    const page = await get(url, '/');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('CRASHED');
    expect(html).toContain("new EventSource('/__events')");

    const trace = await get(url, '/trace.json');
    expect(trace.status).toBe(404);
    expect(await trace.text()).toBe(
      'No trace: the module could not be rendered. Open / to see why.',
    );
    expect((await get(url, '/email')).status).toBe(404);
  });

  it('still serves the partial document of a collected broken part', async () => {
    const url = await serve('broken.mjs');
    const email = await get(url, '/email');
    expect(email.status).toBe(200);
    expect(await email.text()).toContain('<!DOCTYPE html>');
  });

  it('matches routes without the query string', async () => {
    const url = await serve('ok.mjs');
    expect((await get(url, '/?x=1')).status).toBe(200);
    expect((await get(url, '/email?download=1')).status).toBe(200);
    expect((await get(url, '/trace.json#top')).status).toBe(200);
    const missing = await get(url, '/nope?x=1');
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe('Not found');
  });

  it('answers HEAD like GET and refuses other methods before routing', async () => {
    const url = await serve('ok.mjs');
    const head = await get(url, '/email', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('cache-control')).toBe('no-store');

    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await get(url, '/nope', { method });
      expect(res.status).toBe(405);
      expect(await res.text()).toBe('Method not allowed');
    }
  });

  it('checks the Host header before the method', async () => {
    const url = await serve('ok.mjs');
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(url, { method: 'POST', headers: { host: 'evil.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(403);
  });

  it('opens the event stream with a retry hint', async () => {
    const url = await serve('ok.mjs');
    const controller = new AbortController();
    const res = await get(url, '/__events', { signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const reader = res.body?.getReader();
    const chunk = await reader?.read();
    expect(new TextDecoder().decode(chunk?.value)).toBe('retry: 500\n\n');
    controller.abort();
  });
});

describe('diff and scheme: edge cases', () => {
  it('diffs two empty strings as one unchanged empty line', () => {
    expect(diffLines('', '')).toEqual([{ kind: 'same', text: '' }]);
  });

  it('treats a trailing newline as an extra empty line', () => {
    expect(diffLines('a', 'a\n')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'add', text: '' },
    ]);
  });

  it('keeps a marker at the start when the first line changed and context is zero', () => {
    const lines = diffLines('a\nb\nc\nd', 'x\nb\nc\nd');
    expect(trimContext(lines, 0)).toEqual([
      { kind: 'del', text: 'a' },
      { kind: 'add', text: 'x' },
      { kind: 'same', text: '…' },
    ]);
  });

  it('formats a removed part with a negative delta and no plus sign', () => {
    const text = formatDiff({
      templateBefore: 't',
      templateAfter: 't',
      changed: true,
      parts: [{ id: 'gone', change: 'removed', charsDelta: -12, lines: [] }],
      lines: [],
    });
    expect(text).toBe('t: changed\n  gone removed (-12 chars)');
  });

  it('pins the scheme after a doctype that follows whitespace, keeping the doctype first', () => {
    expect(withScheme('\n<!DOCTYPE html><p>x</p>', 'dark')).toBe(
      '\n<!DOCTYPE html><style>:root{color-scheme:dark}</style><p>x</p>',
    );
  });

  it('uses the first head tag when a document has two', () => {
    expect(withScheme('<head><head>', 'light')).toBe(
      '<head><style>:root{color-scheme:light}</style><head>',
    );
  });

  it('leaves html out of the trace unless asked', async () => {
    const outcome = await runModule(fx('ok.mjs'));
    if (outcome.kind !== 'result') throw new Error('expected a result');
    expect('html' in traceJson(outcome.result)).toBe(false);
    expect(traceJson(outcome.result, { html: false }).parts.every((p) => !('html' in p))).toBe(
      true,
    );
    expect(traceJson(outcome.result, { html: true }).html).toBe(outcome.result.html);
  });
});
