# Examples

Runnable, self-contained examples for `@llazyemail/template-runtime-display`.
Each one imports the built package from `../dist`, so build first:

```bash
npm ci
npm run build
```

| Example                                      | What it shows                                                                                                                | Run                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| [`basic-render.mjs`](./basic-render.mjs)     | Render a letter from named parts, print the per-part trace with `explain`, and show how a broken part is named in the trace. | `node examples/basic-render.mjs`         |
| [`quality-report.mjs`](./quality-report.mjs) | Size and clip risk, plain-text version, lint findings, and WCAG contrast ratios via the `./quality` subpath.                 | `node examples/quality-report.mjs`       |
| [`diff-explain.mjs`](./diff-explain.mjs)     | Compare two renders of the same letter with `diffRenders` and `formatDiff`, including the "no changes" case.                 | `node examples/diff-explain.mjs`         |
| [`export-html.mjs`](./export-html.mjs)       | Write the email HTML, its plain text, and the inspector page to a directory (a temp directory by default, or one you pass).  | `node examples/export-html.mjs [outDir]` |

The older samples stay as they were:

- [`compose.ts`](./compose.ts) — a sample letter with one custom slot.
- [`inspect-demo.mjs`](./inspect-demo.mjs) — the live inspector demo (`npm run demo`).

`test/examples.test.ts` runs every `.mjs` example and checks its output, so the
examples cannot silently break.
