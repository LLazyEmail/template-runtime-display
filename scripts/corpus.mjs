import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The corpus imports the TypeScript sources directly. Node's type stripping
// needs explicit extensions, while the sources use extensionless and directory
// imports, so resolve those to the matching .ts file or index.ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && context.parentURL) {
        for (const suffix of ['.ts', '/index.ts']) {
          const candidate = new URL(`${specifier}${suffix}`, context.parentURL);
          const path = fileURLToPath(candidate);
          if (existsSync(path) && statSync(path).isFile()) {
            return nextResolve(`${specifier}${suffix}`, context);
          }
        }
      }
      throw error;
    }
  },
});
const outDir = join(root, 'corpus', 'out');

const { letters } = await import(pathToFileURL(join(root, 'corpus', 'letters.ts')).href);

await mkdir(outDir, { recursive: true });

const index = [];
for (const letter of letters) {
  const result = letter.render();
  const htmlPath = join(outDir, `${letter.id}.html`);
  const jsonPath = join(outDir, `${letter.id}.json`);
  await writeFile(htmlPath, result.html);
  await writeFile(
    jsonPath,
    JSON.stringify(
      {
        id: letter.id,
        standsFor: letter.standsFor,
        ok: result.ok,
        parts: result.parts.map((part) => ({
          id: part.id,
          status: part.status,
          chars: part.chars,
          error: part.error ?? null,
        })),
        quality: result.quality ?? null,
      },
      null,
      2,
    ),
  );
  index.push({ id: letter.id, ok: result.ok, html: `${letter.id}.html` });
  console.log(`${letter.id}: ok=${result.ok} parts=${result.parts.length}`);
}

await writeFile(join(outDir, 'index.json'), JSON.stringify(index, null, 2));
console.log(`wrote ${index.length} letters to corpus/out`);
