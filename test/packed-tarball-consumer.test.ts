import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Consumer-side checks for the actual tarball: every runtime check runs in a
// child process whose working directory is outside this repository.
const repo = resolve(import.meta.dirname, '..');
const pkg = '@llazyemail/template-runtime-display';
const dependency = '@llazyemail/render-template';
const P = JSON.stringify(pkg);

interface Condition {
  types: string;
  default: string;
}
interface Manifest {
  name: string;
  version: string;
  type: string;
  license: string;
  main: string;
  module: string;
  types: string;
  bin: Record<string, string>;
  exports: Record<string, { import: Condition; require: Condition }>;
  dependencies: Record<string, string>;
  engines: Record<string, string>;
}
interface PackResult {
  filename: string;
  name: string;
  version: string;
  integrity: string;
  files: { path: string }[];
}

const subpaths = ['', '/escape', '/head', '/body', '/main', '/document', '/quality'];
const blocked = [
  '/package.json',
  '/dist/index.js',
  '/dist/index.cjs',
  '/dist/index.d.ts',
  '/dist/index.global.js',
  '/dist/cli.js',
  '/dist/worker.js',
  '/src/index.ts',
  '/examples/basic-render.mjs',
  '/unknown',
  '/dist/../package.json',
  '/../../outside',
];

const spec = (subpath: string): string => pkg + subpath;
const json = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const local = (file: string): string => file.replace(/^\.\//, '');

let work = '';
let consumer = '';
let installed = '';
let archive = '';
let archiveEntries: string[] = [];
let packed: PackResult;
let manifest: Manifest;

function run(command: string, args: string[], cwd = consumer): string {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  delete env.NODE_V8_COVERAGE;
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env,
    timeout: 30_000,
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      command +
        ' ' +
        args.join(' ') +
        ' exited with ' +
        String(result.status) +
        '\n' +
        result.stdout +
        result.stderr,
    );
  }
  return result.stdout;
}

let scriptId = 0;

/** Run a consumer script and return the JSON value it assigns to result. */
function execute<T>(format: 'esm' | 'cjs', body: string): T {
  scriptId += 1;
  const prelude =
    format === 'esm'
      ? [
          "import assert from 'node:assert/strict';",
          "import { fileURLToPath } from 'node:url';",
          'const load = (name) => import(name);',
          'const locate = (name) => fileURLToPath(import.meta.resolve(name));',
        ]
      : [
          "const assert = require('node:assert/strict');",
          'const load = async (name) => require(name);',
          'const locate = (name) => require.resolve(name);',
        ];
  const file = join(
    consumer,
    'consumer-' + String(scriptId) + (format === 'esm' ? '.mjs' : '.cjs'),
  );
  writeFileSync(
    file,
    [
      ...prelude,
      '(async () => {',
      body,
      'console.log(JSON.stringify(result));',
      '})().catch((error) => { console.error(error); process.exitCode = 1; });',
      '',
    ].join('\n'),
  );
  return JSON.parse(run(process.execPath, [file])) as T;
}

function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir)
    .flatMap((name) => {
      const relative = prefix ? prefix + '/' + name : name;
      const full = join(dir, name);
      return lstatSync(full).isDirectory() ? walk(full, relative) : [relative];
    })
    .sort();
}

function entry(subpath: string): { import: Condition; require: Condition } {
  const value = manifest.exports[subpath ? '.' + subpath : '.'];
  if (!value) throw new Error('Missing export ' + subpath);
  return value;
}

beforeAll(() => {
  // Other test files may build concurrently on a fresh checkout; never rebuild
  // an existing dist/ here because the build cleans that directory.
  if (!existsSync(join(repo, 'dist', 'index.js'))) {
    run('npm', ['run', 'build'], repo);
  }
  work = realpathSync(mkdtempSync(join(tmpdir(), 'trd packed consumer ')));
  consumer = join(work, 'consumer');
  installed = join(consumer, 'node_modules', ...pkg.split('/'));
  mkdirSync(installed, { recursive: true });

  const output = JSON.parse(
    run(
      'npm',
      ['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', work],
      repo,
    ),
  ) as PackResult[] | Record<string, PackResult>;
  const first = Array.isArray(output) ? output[0] : Object.values(output)[0];
  if (!first) throw new Error('npm pack returned no package');
  packed = first;
  archive = join(work, packed.filename);
  archiveEntries = run('tar', ['-tzf', archive]).trim().split(/\r?\n/);
  run('tar', ['-xzf', archive, '-C', installed, '--strip-components=1']);
  manifest = json<Manifest>(join(installed, 'package.json'));

  writeFileSync(
    join(consumer, 'package.json'),
    JSON.stringify({ name: 'isolated-consumer', private: true, type: 'module' }),
  );
  // Install only the runtime dependency, as a production consumer would.
  for (const name of Object.keys(manifest.dependencies)) {
    cpSync(
      join(repo, 'node_modules', ...name.split('/')),
      join(consumer, 'node_modules', ...name.split('/')),
      { recursive: true, dereference: true },
    );
  }
}, 60_000);

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe('packed tarball contents', () => {
  it('creates a verifiable archive whose metadata matches the extracted package', () => {
    const source = json<Manifest>(join(repo, 'package.json'));
    const bytes = readFileSync(archive);
    expect(packed.filename).toBe('llazyemail-template-runtime-display-' + source.version + '.tgz');
    expect(packed.integrity).toBe('sha512-' + createHash('sha512').update(bytes).digest('base64'));
    expect([packed.name, packed.version]).toEqual([pkg, source.version]);
    expect(manifest).toMatchObject({
      name: source.name,
      version: source.version,
      type: 'module',
      license: 'MIT',
      engines: source.engines,
      dependencies: source.dependencies,
      exports: source.exports,
    });
    expect(archiveEntries.length).toBeGreaterThan(0);
    for (const item of archiveEntries) {
      expect(item.startsWith('package/'), item).toBe(true);
      expect(item.split('/'), item).not.toContain('..');
    }
    expect(walk(installed)).toEqual(packed.files.map((file) => file.path).sort());
  });

  it('ships documentation, examples and build output unchanged', () => {
    const files = walk(installed);
    const expected = [
      'package.json',
      'README.md',
      'LICENSE',
      'AGENTS.md',
      'llms.txt',
      'llms-full.txt',
      ...readdirSync(join(repo, 'examples')).map((name) => 'examples/' + name),
      ...walk(join(repo, 'dist')).map((name) => 'dist/' + name),
    ].sort();
    expect(files).toEqual(expected);
    for (const file of files) {
      expect(lstatSync(join(installed, file)).isFile(), file).toBe(true);
      if (file === 'package.json') {
        expect(manifest).toEqual(json<Manifest>(join(repo, 'package.json')));
      } else {
        expect(
          readFileSync(join(installed, file)).equals(readFileSync(join(repo, file))),
          file,
        ).toBe(true);
      }
    }
  });

  it('exposes every declared entry point as a file inside the installed package', () => {
    expect(Object.keys(manifest.exports).sort()).toEqual(
      subpaths.map((subpath) => (subpath ? '.' + subpath : '.')).sort(),
    );
    const targets = [
      manifest.main,
      manifest.module,
      manifest.types,
      ...Object.values(manifest.bin),
      ...Object.values(manifest.exports).flatMap((value) => [
        value.import.types,
        value.import.default,
        value.require.types,
        value.require.default,
      ]),
    ];
    for (const target of targets) {
      expect(target.startsWith('./dist/'), target).toBe(true);
      const file = join(installed, target);
      expect(existsSync(file), target).toBe(true);
      expect(realpathSync(file).startsWith(installed + '/'), target).toBe(true);
    }
  });

  it('ships source maps that refer to the corresponding built files', () => {
    const built = walk(installed).filter(
      (file) => file.startsWith('dist/') && /\.(?:js|cjs)$/.test(file),
    );
    expect(built.length).toBeGreaterThan(0);
    for (const file of built) {
      const code = readFileSync(join(installed, file), 'utf8');
      const reference = code.match(/\/\/# sourceMappingURL=(\S+)\s*$/)?.[1];
      expect(reference, file).toBeDefined();
      const mapFile = join(installed, dirname(file), reference ?? '');
      expect(existsSync(mapFile), file).toBe(true);
      const map = json<{ version: number; file?: string; sources: string[] }>(mapFile);
      expect(map.version, file).toBe(3);
      expect(map.sources.length, file).toBeGreaterThan(0);
      if (map.file !== undefined) expect(map.file, file).toBe(basename(file));
    }
  });

  it('runs outside the checkout with only the production dependency installed', () => {
    expect(consumer.startsWith(repo + '/')).toBe(false);
    expect(readdirSync(join(consumer, 'node_modules')).sort()).toEqual(['@llazyemail']);
    expect(readdirSync(join(consumer, 'node_modules', '@llazyemail')).sort()).toEqual([
      'render-template',
      'template-runtime-display',
    ]);
    expect(Object.keys(manifest.dependencies)).toEqual([dependency]);
    expect(lstatSync(installed).isSymbolicLink()).toBe(false);
  });
});

describe.each(['esm', 'cjs'] as const)('installed %s consumer', (format) => {
  it.each(subpaths)(
    'resolves and loads the public entry "%s" from the extracted package',
    (subpath) => {
      const target = entry(subpath);
      const expected = join(
        installed,
        format === 'esm' ? target.import.default : target.require.default,
      );
      const output = execute<{ resolved: string; exports: string[] }>(
        format,
        [
          'const name = ' + JSON.stringify(spec(subpath)) + ';',
          'const api = await load(name);',
          'assert.equal(await load(name), api);',
          'const result = { resolved: locate(name), exports: Object.keys(api).sort() };',
        ].join('\n'),
      );
      expect(output.resolved).toBe(expected);
      expect(output.exports.length).toBeGreaterThan(0);
    },
  );

  it('rejects imports of unpublished and internal package paths', () => {
    const output = execute<{ name: string; code: string | null }[]>(
      format,
      [
        'const result = [];',
        'for (const name of ' + JSON.stringify(blocked.map(spec)) + ') {',
        '  try { await load(name); result.push({ name, code: null }); }',
        '  catch (error) { result.push({ name, code: error.code ?? error.name }); }',
        '}',
      ].join('\n'),
    );
    expect(output).toEqual(
      blocked.map((subpath) => ({ name: spec(subpath), code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })),
    );
  });

  it('renders an escaped email with named slots through static imports', () => {
    const imports =
      format === 'esm'
        ? [
            'import { defineEmailTemplate, renderEmail, slot, explain } from ' + P + ';',
            'import { escapeHtml } from ' + JSON.stringify(spec('/escape')) + ';',
          ]
        : [
            'const { defineEmailTemplate, renderEmail, slot, explain } = require(' + P + ');',
            'const { escapeHtml } = require(' + JSON.stringify(spec('/escape')) + ');',
          ];
    const script = [
      ...imports,
      'const template = defineEmailTemplate({',
      "  id: 'installed-letter',",
      '  parts: [',
      "    { id: 'greeting', render: (ctx) => '<p>Hello ' + escapeHtml(slot(ctx, 'name')) + '</p>' },",
      "    { id: 'note', render: (ctx) => slot(ctx, 'note') },",
      '  ],',
      '});',
      'const rendered = renderEmail(',
      '  template,',
      "  { title: 'Installed letter', heading: 'Welcome' },",
      "  { slots: { name: '<b>Ada</b> & Co', note: '<p>Signed consumer</p>' } },",
      ');',
      'console.log(JSON.stringify({ ok: rendered.ok, html: rendered.html, report: explain(rendered) }));',
    ].join('\n');
    const file = join(consumer, 'static-letter.' + (format === 'esm' ? 'mjs' : 'cjs'));
    writeFileSync(file, script);
    const output = JSON.parse(run(process.execPath, [file])) as {
      ok: boolean;
      html: string;
      report: string;
    };
    expect(output.ok).toBe(true);
    expect(output.html).toMatch(/^<!DOCTYPE html>/i);
    expect(output.html).toContain('<title>Installed letter</title>');
    expect(output.html).toContain('<p>Signed consumer</p>');
    expect(output.html).toContain('<p>Hello &lt;b&gt;Ada&lt;/b&gt; &amp; Co</p>');
    expect(output.html).not.toContain('<b>Ada</b>');
    expect(output.report).toContain('installed-letter: ok');
  });

  it('composes a document from installed subpaths and analyzes it', () => {
    const output = execute<{ html: string; text: string; bytes: number }>(
      format,
      [
        'const esc = await load(' + JSON.stringify(spec('/escape')) + ');',
        'const { head } = await load(' + JSON.stringify(spec('/head')) + ');',
        'const { body } = await load(' + JSON.stringify(spec('/body')) + ');',
        'const { main } = await load(' + JSON.stringify(spec('/main')) + ');',
        'const { document } = await load(' + JSON.stringify(spec('/document')) + ');',
        'const quality = await load(' + JSON.stringify(spec('/quality')) + ');',
        'const root = await load(' + P + ');',
        "const safe = esc.escapeHtml('Tea & <biscuits>');",
        'const template = root.defineTemplate({',
        "  id: 'fragments',",
        '  parts: [',
        "    { id: 'head', render: () => head({ title: 'Fragments' }) },",
        "    { id: 'content', render: () => main({ innerHtml: '<p>' + safe + '</p>' }) },",
        '  ],',
        '  compose: (parts) => document({ headHtml: parts.head ?? "", mainHtml: parts.content ?? "" }),',
        '});',
        'const rendered = root.renderTemplate(template, {});',
        'assert.equal(rendered.ok, true);',
        'assert.ok(body({ mainHtml: "<p>body</p>" }).includes("<body"));',
        'const result = {',
        '  html: rendered.html,',
        "  text: quality.toText('<p>' + safe + '</p>'),",
        '  bytes: quality.measureSize(rendered).bytes,',
        '};',
      ].join('\n'),
    );
    expect(output.html).toContain('<title>Fragments</title>');
    expect(output.html).toContain('<body');
    expect(output.html).toContain('Tea &amp; &lt;biscuits&gt;');
    expect(output.text).toContain('Tea & <biscuits>');
    expect(output.bytes).toBe(Buffer.byteLength(output.html, 'utf8'));
  });

  it('shares its error classes with the installed runtime dependency', () => {
    const output = execute<Record<string, unknown>>(
      format,
      [
        'const api = await load(' + P + ');',
        'const upstream = await load(' + JSON.stringify(dependency) + ');',
        'const template = api.defineTemplate({',
        "  id: 'consumer-error',",
        '  parts: [',
        "    { id: 'offer', render: () => { throw new Error('offer unavailable'); } },",
        "    { id: 'after', render: () => '<p>after</p>' },",
        '  ],',
        "  compose: (parts) => Object.values(parts).join(''),",
        '});',
        'let caught;',
        'try { api.renderTemplate(template, {}); } catch (error) { caught = error; }',
        'assert.ok(caught instanceof upstream.RenderError);',
        "const collected = api.renderTemplate(template, {}, { onError: 'collect' });",
        'const result = {',
        '  sameError: api.RenderError === upstream.RenderError,',
        '  sameBatch: api.renderMany === upstream.renderMany,',
        '  partId: caught.partId,',
        '  ok: collected.ok,',
        '  statuses: collected.parts.map((part) => part.status),',
        '};',
      ].join('\n'),
    );
    expect(output).toEqual({
      sameError: true,
      sameBatch: true,
      partId: 'offer',
      ok: false,
      statuses: ['error', 'ok'],
    });
  });
});

describe('installed command-line and browser entry points', () => {
  it('prints the packaged version and inspects a consumer email module', () => {
    const cli = join(installed, manifest.bin['template-runtime-display'] ?? '');
    expect(run(process.execPath, [cli, '--version']).trim()).toBe(manifest.version);

    const module = join(consumer, 'letter.mjs');
    writeFileSync(
      module,
      [
        'import { defineEmailTemplate } from ' + P + ';',
        "export const template = defineEmailTemplate({ id: 'packaged-cli' });",
        "export const props = { title: 'Packaged CLI' };",
      ].join('\n'),
    );
    const out = join(consumer, 'report.html');
    const trace = join(consumer, 'trace.json');
    run(process.execPath, [cli, 'inspect', module, '--out', out, '--json', trace]);
    expect(readFileSync(out, 'utf8')).toContain('packaged-cli');
    expect(json<{ templateId: string; ok: boolean }>(trace)).toMatchObject({
      templateId: 'packaged-cli',
      ok: true,
    });
  });

  it('renders with the shipped browser bundle without Node globals', () => {
    const context: {
      TemplateRuntimeDisplay?: {
        escapeHtml(value: string): string;
        renderEmail(
          template: { id: string },
          props: { title: string },
        ): { ok: boolean; html: string };
      };
    } = {};
    runInNewContext(readFileSync(join(installed, 'dist', 'index.global.js'), 'utf8'), context);
    const browser = context.TemplateRuntimeDisplay;
    if (!browser) throw new Error('Browser bundle did not define TemplateRuntimeDisplay');
    const rendered = browser.renderEmail(
      { id: 'packaged-browser' },
      { title: browser.escapeHtml('A & B') },
    );
    expect(rendered.ok).toBe(true);
    expect(rendered.html).toContain('A &amp; B');
  });

  it('runs the shipped basic rendering example', () => {
    const output = run(process.execPath, [join(installed, 'examples', 'basic-render.mjs')]);
    expect(output).toContain('weekly: ok');
    expect(output).toContain('failed at part "promo"');
  });
});

const modes = [
  {
    name: 'NodeNext ESM',
    extension: 'mts',
    module: ts.ModuleKind.NodeNext,
    resolution: ts.ModuleResolutionKind.NodeNext,
    cjs: false,
  },
  {
    name: 'NodeNext CommonJS',
    extension: 'cts',
    module: ts.ModuleKind.NodeNext,
    resolution: ts.ModuleResolutionKind.NodeNext,
    cjs: true,
  },
  {
    name: 'Bundler',
    extension: 'ts',
    module: ts.ModuleKind.ESNext,
    resolution: ts.ModuleResolutionKind.Bundler,
    cjs: false,
  },
] as const;

type Mode = (typeof modes)[number];

function typedConsumer(cjs: boolean): string {
  const modules = [
    ['runtime', ''],
    ['escaping', '/escape'],
    ['heading', '/head'],
    ['bodyPart', '/body'],
    ['mainPart', '/main'],
    ['documents', '/document'],
    ['quality', '/quality'],
  ] as const;
  return [
    ...modules.map(([alias, subpath]) =>
      cjs
        ? 'import ' + alias + ' = require(' + JSON.stringify(spec(subpath)) + ');'
        : 'import * as ' + alias + ' from ' + JSON.stringify(spec(subpath)) + ';',
    ),
    'type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends',
    '  (<T>() => T extends B ? 1 : 2) ? true : false;',
    'type Expect<T extends true> = T;',
    'export type NotAny = [',
    '  Expect<Equal<ReturnType<typeof runtime.renderTemplate>, runtime.RenderResult>>,',
    '  Expect<Equal<ReturnType<typeof escaping.escapeHtml>, string>>,',
    '  Expect<Equal<ReturnType<typeof heading.head>, string>>,',
    '  Expect<Equal<ReturnType<typeof bodyPart.body>, string>>,',
    '  Expect<Equal<ReturnType<typeof mainPart.main>, string>>,',
    '  Expect<Equal<ReturnType<typeof documents.document>, string>>,',
    '  Expect<Equal<ReturnType<typeof quality.toText>, string>>,',
    '];',
    "const props: runtime.EmailProps = { title: 'Typed consumer', bodyText: 'Hello' };",
    "const template: runtime.Template<runtime.EmailProps> = runtime.defineEmailTemplate({ id: 'typed' });",
    'const rendered: runtime.RenderResult = runtime.renderEmail(template, props);',
    "const headProps: heading.HeadProps = { title: props.title ?? '' };",
    "const mainProps: mainPart.MainProps = { innerHtml: '<p>' + escaping.escapeHtml('A & B') + '</p>' };",
    'const bodyProps: bodyPart.BodyProps = { mainHtml: mainPart.main(mainProps) };',
    'const documentProps: documents.DocumentProps = { ...bodyProps, headHtml: heading.head(headProps) };',
    'export const html: string = documents.document(documentProps);',
    'export const text: string = quality.toText(rendered.html);',
    'export const report: runtime.QualityReport = quality.qualityReport(rendered);',
  ].join('\n');
}

describe.each(modes)('installed TypeScript declarations: $name', (mode: Mode) => {
  function options(): ts.CompilerOptions {
    return {
      target: ts.ScriptTarget.ES2022,
      module: mode.module,
      moduleResolution: mode.resolution,
      lib: ['lib.es2022.d.ts'],
      types: [],
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      exactOptionalPropertyTypes: true,
    };
  }

  function diagnosticsFor(name: string, code: string): { program: ts.Program; errors: string[] } {
    const file = join(consumer, name + '.' + mode.extension);
    writeFileSync(file, code + '\n');
    const program = ts.createProgram([file], options());
    const upstreamDir = join(consumer, 'node_modules', ...dependency.split('/')) + '/';
    const diagnostics = ts.getPreEmitDiagnostics(program).filter((diagnostic) => {
      // Keep checking this package and the consumer while allowing the known
      // extensionless-import errors in the published render-template dependency.
      const knownUpstream =
        diagnostic.code === 2834 && diagnostic.file?.fileName.startsWith(upstreamDir) === true;
      return !knownUpstream;
    });
    const errors = diagnostics.map((diagnostic) => {
      const location =
        diagnostic.file && diagnostic.start !== undefined
          ? diagnostic.file.fileName +
            ':' +
            String(diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1) +
            ' '
          : '';
      return (
        location +
        'TS' +
        String(diagnostic.code) +
        ': ' +
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      );
    });
    return { program, errors };
  }

  it('resolves each public entry to its installed declaration file', () => {
    const containing = join(consumer, 'types.' + mode.extension);
    for (const subpath of subpaths) {
      const resolved = ts.resolveModuleName(
        spec(subpath),
        containing,
        options(),
        ts.sys,
        undefined,
        undefined,
        mode.cjs ? ts.ModuleKind.CommonJS : ts.ModuleKind.ESNext,
      ).resolvedModule;
      const target = entry(subpath);
      expect(resolved?.resolvedFileName, spec(subpath)).toBe(
        join(installed, local(mode.cjs ? target.require.types : target.import.types)),
      );
      expect(resolved?.isExternalLibraryImport, spec(subpath)).toBe(true);
    }
  });

  it('type-checks a strict consumer, including the published declarations', () => {
    const { program, errors } = diagnosticsFor('valid', typedConsumer(mode.cjs));
    expect(errors).toEqual([]);
    const used = program.getSourceFiles().map((source) => source.fileName);
    for (const dir of ['src', 'dist']) {
      expect(used.filter((name) => name.startsWith(join(repo, dir) + '/'))).toEqual([]);
    }
    expect(used.filter((name) => name.includes('/node_modules/@types/'))).toEqual([]);
  }, 30_000);

  it('rejects incorrect consumer usage and blocked internal imports', () => {
    const misuse = [
      "runtime.renderEmail({ id: 'bad' }, { title: 42 });",
      'const notANumber: number = rendered.html; void notANumber;',
      'escaping.escapeHtml(123);',
      'heading.head({ unknownOption: true });',
      ...['/dist/index.js', '/dist/index.cjs', '/src/index.ts', '/dist/cli.js'].map(
        (subpath, index) =>
          mode.cjs
            ? 'import hidden' + String(index) + ' = require(' + JSON.stringify(spec(subpath)) + ');'
            : 'import * as hidden' + String(index) + ' from ' + JSON.stringify(spec(subpath)) + ';',
      ),
    ];
    const code = [
      typedConsumer(mode.cjs),
      ...misuse.flatMap((line) => ['// @ts-expect-error consumer misuse', line]),
    ].join('\n');
    expect(diagnosticsFor('invalid', code).errors).toEqual([]);
  }, 30_000);
});
