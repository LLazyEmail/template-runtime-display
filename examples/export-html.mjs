import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineEmailTemplate, inspect, renderEmail, toText } from '../dist/index.js';

// Render a letter and write static files to a directory: the email HTML, its
// plain-text version, and the inspector page.
//
//   npm run build
//   node examples/export-html.mjs            # writes to a new temp directory
//   node examples/export-html.mjs ./out      # writes to ./out (created if missing)

const letter = defineEmailTemplate({
  id: 'export-demo',
  parts: [{ id: 'body-extra', render: () => '<p>Exported from the runtime.</p>' }],
});

const result = renderEmail(letter, {
  title: 'Export demo',
  heading: 'Export demo',
  bodyText: 'This letter was written to disk.',
  unsubscribeUrl: 'https://example.com/unsubscribe',
});

const requested = process.argv[2];
const outDir = requested ?? mkdtempSync(join(tmpdir(), 'trd-export-'));

const files = [
  ['letter.html', result.html],
  ['letter.txt', toText(result.html)],
  ['inspect.html', inspect(result)],
];

mkdirSync(outDir, { recursive: true });

for (const [name, content] of files) {
  const path = join(outDir, name);
  writeFileSync(path, content);
  const written = readFileSync(path, 'utf8');
  console.log(
    `wrote ${name} (${Buffer.byteLength(written)} bytes, matches render: ${written === content})`,
  );
}
console.log(`render ok: ${result.ok}`);
console.log(`output directory: ${requested ? requested : '<temp>'}`);

if (!requested) rmSync(outDir, { recursive: true, force: true });
