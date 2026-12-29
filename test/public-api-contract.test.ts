import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import * as upstream from '@llazyemail/render-template';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import * as root from '../src/index';
import * as quality from '../src/quality';
import * as body from '../src/templates/body/body';
import * as document from '../src/templates/document';
import * as head from '../src/templates/head/head';
import * as main from '../src/templates/main/main';
import * as escape from '../src/utils/escape';
import buildConfig from '../tsup.config';

const repo = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

interface Condition {
  types: string;
  default: string;
}
interface Entry {
  import: Condition;
  require: Condition;
}
interface Manifest {
  name: string;
  version: string;
  type: string;
  main: string;
  module: string;
  types: string;
  bin: Record<string, string>;
  exports: Record<string, Entry>;
  files: string[];
  dependencies: Record<string, string>;
}

const text = (file: string): string => readFileSync(join(repo, file), 'utf8');
const manifest = JSON.parse(text('package.json')) as Manifest;

type Module = Record<string, unknown>;

const subpaths: Record<string, { file: string; module: Module }> = {
  '.': { file: 'src/index.ts', module: root },
  './escape': { file: 'src/utils/escape.ts', module: escape },
  './head': { file: 'src/templates/head/head.ts', module: head },
  './body': { file: 'src/templates/body/body.ts', module: body },
  './main': { file: 'src/templates/main/main.ts', module: main },
  './document': { file: 'src/templates/document/index.ts', module: document },
  './quality': { file: 'src/quality/index.ts', module: quality },
};

const runtimeExports = [
  'CLIP_BYTES',
  'DisplayError',
  'DisplayErrorCode',
  'NEAR_BYTES',
  'RenderError',
  'XHTML_DOCTYPE',
  'body',
  'byteLength',
  'content',
  'defineEmailTemplate',
  'defineTemplate',
  'diffRenders',
  'displayErrors',
  'document',
  'escapeHtml',
  'explain',
  'footer',
  'formatDiff',
  'hasSlot',
  'head',
  'inspect',
  'lintEmail',
  'main',
  'measureSize',
  'mergeShell',
  'openTag',
  'qualityReport',
  'renderEmail',
  'renderMany',
  'renderTemplate',
  'serializeAttributes',
  'slot',
  'toText',
  'traceJson',
  'traceJsonText',
  'xhtmlDocument',
].sort();

const publicTypes = [
  'BodyProps',
  'ClipRisk',
  'ContentProps',
  'DiffLine',
  'DocumentProps',
  'DocumentShellOptions',
  'EmailProps',
  'EmailTemplate',
  'Finding',
  'FooterProps',
  'HeadProps',
  'InspectOptions',
  'LintOptions',
  'MainProps',
  'PartChange',
  'PartDiff',
  'PartFailure',
  'PartSize',
  'PartStatus',
  'PartTrace',
  'QualityReport',
  'RenderContext',
  'RenderDiff',
  'RenderJob',
  'RenderOptions',
  'RenderResult',
  'Rule',
  'Severity',
  'SizeOptions',
  'SizeReport',
  'SlotValue',
  'TagAttributes',
  'Template',
  'TemplatePart',
  'TextOptions',
  'TraceJson',
  'TraceJsonOptions',
  'TraceJsonPart',
  'XhtmlDocumentProps',
];

function entry(subpath: string): Entry {
  const value = manifest.exports[subpath];
  if (!value) throw new Error(`package.json has no export for ${subpath}`);
  return value;
}

function source(subpath: string): Module {
  const value = subpaths[subpath];
  if (!value) throw new Error(`No source entry registered for ${subpath}`);
  return value.module;
}

const keys = (module: Module): string[] => Object.keys(module).sort();

function importsOf(file: string): string[] {
  return ts.preProcessFile(text(file), true, true).importedFiles.map((item) => item.fileName);
}

function sourceFiles(dir = 'src'): string[] {
  return readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((item) => {
    const path = posix.join(dir, item.name);
    return item.isDirectory() ? sourceFiles(path) : [path];
  });
}

describe('source public API contract', () => {
  it('keeps the stable named exports of the package root', () => {
    expect(keys(root)).toEqual(runtimeExports);
  });

  it('re-exports the upstream runtime functions and error class directly', () => {
    expect(root.renderMany).toBe(upstream.renderMany);
    expect(root.RenderError).toBe(upstream.RenderError);
  });

  for (const [subpath, { module }] of Object.entries(subpaths)) {
    it(`${subpath} exposes only named exports shared with the package root`, () => {
      expect(keys(module)).not.toContain('default');
      for (const [name, value] of Object.entries(module)) {
        if (subpath !== '.' && name in root) {
          expect(value, `${subpath}: ${name}`).toBe((root as Module)[name]);
        }
      }
    });
  }

  it('limits subpath-only exports to the documented contrast helpers', () => {
    const only = new Set<string>();
    for (const { module } of Object.values(subpaths)) {
      for (const name of Object.keys(module)) {
        if (!(name in root)) only.add(name);
      }
    }
    expect([...only].sort()).toEqual(['contrastRatio', 'darkModeContrast']);
  });
});

describe('package entry points and platform boundaries', () => {
  it('maps every published export to a build entry', async () => {
    const configs = await Promise.resolve(buildConfig);
    expect(Array.isArray(configs)).toBe(true);
    if (!Array.isArray(configs)) return;

    expect(Object.keys(manifest.exports).sort()).toEqual(Object.keys(subpaths).sort());
    const built: Record<string, string> = {};
    for (const config of configs) {
      const entries = config.entry;
      expect(entries).toBeTypeOf('object');
      Object.assign(built, entries);
    }

    for (const [subpath, { file }] of Object.entries(subpaths)) {
      const name = subpath === '.' ? 'index' : subpath.slice(2);
      const target = entry(subpath);
      expect(built[name], subpath).toBe(file);
      expect(Object.keys(target.import), subpath).toEqual(['types', 'default']);
      expect(Object.keys(target.require), subpath).toEqual(['types', 'default']);
      expect(target, subpath).toEqual({
        import: { types: `./dist/${name}.d.ts`, default: `./dist/${name}.js` },
        require: { types: `./dist/${name}.d.cts`, default: `./dist/${name}.cjs` },
      });
    }

    expect(manifest.type).toBe('module');
    expect(manifest.main).toBe(entry('.').require.default);
    expect(manifest.module).toBe(entry('.').import.default);
    expect(manifest.types).toBe(entry('.').import.types);
    expect(manifest.bin).toEqual({ 'template-runtime-display': './dist/cli.js' });
    expect(built.cli).toBe('src/cli/main.ts');
    expect(built.worker).toBe('src/cli/worker.ts');
  });

  it('depends only on render-template at runtime', () => {
    expect(Object.keys(manifest.dependencies)).toEqual(['@llazyemail/render-template']);
    const config = JSON.parse(text('tsconfig.json')) as {
      compilerOptions: { types?: string[] };
    };
    expect(config.compilerOptions.types).toEqual([]);
  });

  it('keeps the library independent of Node and the CLI', () => {
    const violations: string[] = [];
    const files = sourceFiles();
    for (const file of files.filter((name) => name.endsWith('.ts'))) {
      if (file.startsWith('src/cli/')) continue;
      for (const specifier of importsOf(file)) {
        if (specifier.startsWith('.')) {
          const resolved = posix.normalize(posix.join(posix.dirname(file), specifier));
          if (resolved === 'src/cli' || resolved.startsWith('src/cli/')) {
            violations.push(`${file} -> ${specifier}`);
          }
        } else if (specifier !== '@llazyemail/render-template') {
          violations.push(`${file} -> ${specifier}`);
        }
      }
    }
    expect(violations).toEqual([]);
    expect(files.filter((file) => /\.(?:m?js|cjs)$/.test(file))).toEqual([]);
  });
});

describe('built public API contract', () => {
  beforeAll(() => {
    // Match the examples tests: npm test can also run on a fresh checkout.
    const required = [
      './dist/index.global.js',
      './dist/cli.js',
      './dist/worker.js',
      ...Object.values(manifest.exports).flatMap((item) => [
        item.import.default,
        item.import.types,
        item.require.default,
        item.require.types,
      ]),
    ];
    if (required.some((file) => !existsSync(join(repo, file)))) {
      const build = spawnSync('npm', ['run', 'build'], { cwd: repo, encoding: 'utf8' });
      expect(build.status, build.stdout + build.stderr).toBe(0);
    }
  }, 60_000);

  for (const subpath of Object.keys(subpaths)) {
    it(`${subpath} has matching ESM and CJS values`, async () => {
      const target = entry(subpath);
      const esm = (await import(pathToFileURL(join(repo, target.import.default)).href)) as Module;
      const cjs = require(join(repo, target.require.default)) as Module;
      const expected = source(subpath);

      expect(keys(esm)).toEqual(keys(expected));
      expect(keys(cjs)).toEqual(keys(expected));
      for (const [name, value] of Object.entries(expected)) {
        expect(typeof esm[name], `ESM ${subpath}: ${name}`).toBe(typeof value);
        expect(typeof cjs[name], `CJS ${subpath}: ${name}`).toBe(typeof value);
        if (name === 'displayErrors') {
          // The error catalog is an object of functions, bundled separately per format.
          for (const actual of [esm[name], cjs[name]]) {
            const catalog = actual as typeof root.displayErrors;
            expect(Object.keys(catalog).sort()).toEqual(Object.keys(root.displayErrors).sort());
            expect(catalog.shellPartMissing('head')).toMatchObject({
              name: 'DisplayError',
              code: 'shell_part_missing',
              message: root.displayErrors.shellPartMissing('head').message,
              details: { partId: 'head' },
            });
          }
        } else if (typeof value !== 'function') {
          expect(esm[name], `ESM ${subpath}: ${name}`).toEqual(value);
          expect(cjs[name], `CJS ${subpath}: ${name}`).toEqual(value);
        }
      }
    });

    it(`${subpath} ships consistent ESM and CJS declarations`, () => {
      const target = entry(subpath);
      const program = ts.createProgram(
        [join(repo, target.import.types), join(repo, target.require.types)],
        {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.NodeNext,
          moduleResolution: ts.ModuleResolutionKind.NodeNext,
          skipLibCheck: true,
          types: [],
        },
      );
      const checker = program.getTypeChecker();
      const declared = [target.import.types, target.require.types].map((file) => {
        const ast = program.getSourceFile(join(repo, file));
        if (!ast) throw new Error(`Missing declaration file ${file}`);
        const symbol = checker.getSymbolAtLocation(ast);
        if (!symbol) throw new Error(`No module declarations in ${file}`);
        return checker
          .getExportsOfModule(symbol)
          .map((item) => item.name)
          .sort();
      });
      const [esm, cjs] = declared;
      expect(cjs).toEqual(esm);
      expect(esm).toEqual(expect.arrayContaining(keys(source(subpath))));
      expect(esm).not.toContain('default');
      if (subpath === '.') {
        expect(esm).toEqual([...runtimeExports, ...publicTypes].sort());
      }
    }, 30_000);
  }

  it('exposes the same root API to script-tag consumers', () => {
    const context: { TemplateRuntimeDisplay?: Module } = {};
    runInNewContext(text('dist/index.global.js'), context);
    const browser = context.TemplateRuntimeDisplay;
    expect(browser).toBeDefined();
    expect(keys(browser ?? {})).toEqual(runtimeExports);
    const api = browser as unknown as typeof root;
    expect(api.renderEmail({ id: 'browser' }, { title: 'Browser' }).ok).toBe(true);
  });

  it('renders the same HTML and preserves errors in ESM and CJS', async () => {
    const esm = (await import(
      pathToFileURL(join(repo, entry('.').import.default)).href
    )) as typeof root;
    const cjs = require(join(repo, entry('.').require.default)) as typeof root;
    const upstreamCjs = require('@llazyemail/render-template') as typeof upstream;
    const template = {
      id: 'contract',
      parts: [
        {
          id: 'broken',
          render: () => {
            throw new Error('contract failure');
          },
        },
      ],
      compose: (parts: Readonly<Record<string, string>>) => parts.broken ?? '',
    };

    // Each module format uses the error class of the corresponding upstream build.
    expect(esm.RenderError).toBe(upstream.RenderError);
    expect(cjs.RenderError).toBe(upstreamCjs.RenderError);

    const expected = root.renderEmail({ id: 'contract' }, { title: 'Hello' }).html;
    const reports: string[] = [];
    for (const api of [esm, cjs]) {
      expect(api.renderEmail({ id: 'contract' }, { title: 'Hello' }).html).toBe(expected);
      let caught: unknown;
      try {
        api.renderTemplate(template, {});
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(api.RenderError);
      const report = api.explain(caught as upstream.RenderError);
      expect(report).toContain('contract failure');
      reports.push(report.replace(/[\d.]+ms/g, 'Nms'));
    }
    expect(reports[1]).toBe(reports[0]);

    const separate = require(join(repo, entry('./quality').require.default)) as typeof quality;
    expect(separate.toText('<p>Hello</p>')).toBe(esm.toText('<p>Hello</p>'));
  });

  it('publishes every entry point, declaration and CLI file without development files', () => {
    const packed = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: repo,
      encoding: 'utf8',
    });
    expect(packed.status, packed.stderr).toBe(0);
    const parsed = JSON.parse(packed.stdout) as
      { files: { path: string }[] }[] | Record<string, { files: { path: string }[] }>;
    const result = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    if (!result) throw new Error('npm pack returned no package');
    const files = new Set(result.files.map((file) => file.path));

    const required = [
      'package.json',
      ...manifest.files.filter((file) => file !== 'dist' && file !== 'examples'),
      manifest.bin['template-runtime-display'] ?? '',
      './dist/worker.js',
      './dist/index.global.js',
      ...Object.values(manifest.exports).flatMap((item) => [
        item.import.default,
        item.import.types,
        item.require.default,
        item.require.types,
      ]),
    ];
    for (const file of required) {
      expect(files.has(file.replace(/^\.\//, '')), file).toBe(true);
    }

    for (const file of files) {
      expect(
        file === 'package.json' ||
          manifest.files.some((allowed) => file === allowed || file.startsWith(`${allowed}/`)),
        file,
      ).toBe(true);
    }

    // Shared declaration chunks must also be included in the published package.
    for (const file of files) {
      if (!file.startsWith('dist/') || !/\.d\.c?ts$/.test(file)) continue;
      for (const specifier of importsOf(file)) {
        if (!specifier.startsWith('.')) {
          expect(Object.keys(manifest.dependencies), `${file} -> ${specifier}`).toContain(
            specifier,
          );
          continue;
        }
        const target = posix.normalize(posix.join(dirname(file), specifier));
        const declaration = target.endsWith('.cjs')
          ? target.replace(/\.cjs$/, '.d.cts')
          : target.replace(/\.js$/, '.d.ts');
        expect(files.has(declaration), `${file} -> ${specifier}`).toBe(true);
      }
      expect(text(file), file).not.toMatch(/@types\/node|reference types=["']node["']/);
    }

    expect(text('dist/cli.js').startsWith('#!/usr/bin/env node\n')).toBe(true);
  }, 30_000);
});
