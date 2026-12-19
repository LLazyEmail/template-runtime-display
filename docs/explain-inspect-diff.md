# explain, inspect and diffRenders

Three pure helpers turn a render into something you can read: a log line per part (`explain`), a self-contained HTML report (`inspect`), and a part-by-part comparison of two renders (`diffRenders`). None of them does I/O, so you decide where the output goes: the console, a file, or a CI artifact.

Each helper accepts the value a render gives you. `renderTemplate` and `renderEmail` return a `RenderResult`. With the default `onError: 'throw'`, a broken part throws a `RenderError` instead, and `explain` and `inspect` accept that error directly.

| Helper                       | Input                                  | Output                                     |
| ---------------------------- | -------------------------------------- | ------------------------------------------ |
| `explain(result)`            | `RenderResult \| RenderError`          | Plain text, one line per part              |
| `inspect(result, options?)`  | `RenderResult \| RenderError`, options | One HTML page                              |
| `diffRenders(before, after)` | Two `RenderResult` values              | A `RenderDiff` with parts and line changes |
| `formatDiff(diff)`           | A `RenderDiff`                         | Plain text for logs and terminals          |

See also the [inspector guide](./inspector.md) for the report layout, the dev server and the CLI.

## explain: a text trace for logs

`explain` prints a summary line, then one indented line per part: id, status (`ok`, `empty`, `error` or `skipped`), character count, time, and the error when the part failed.

```ts
import { explain, renderEmail } from '@llazyemail/template-runtime-display';

const result = renderEmail(template, props, { onError: 'collect' });
console.log(explain(result));
```

A healthy render:

```text
weekly: ok (2 parts, 19 chars)
  promo ok 18 chars 0.04ms
  note empty 0 chars 0.01ms
```

A collected failure. Later parts still ran, so they keep their own status:

```text
weekly: failed (2 parts, 11 chars)
  promo error 0 chars 0.02ms TypeError: Cannot read properties of undefined (reading 'toUpperCase')
  note ok 10 chars 0.01ms
```

A thrown `RenderError`. The first line is the error message, and parts after the failure are `skipped`:

```ts
import { explain, renderEmail, RenderError } from '@llazyemail/template-runtime-display';

try {
  renderEmail(template, props);
} catch (error) {
  if (error instanceof RenderError) console.error(explain(error));
  else throw error;
}
```

```text
template "weekly" failed at part "promo": Cannot read properties of undefined (reading 'toUpperCase')
  promo error 0 chars 0.02ms TypeError: Cannot read properties of undefined (reading 'toUpperCase')
  note skipped 0 chars 0ms
```

When `compose` itself fails in collect mode, the trace ends with a compose error line:

```text
weekly: failed (2 parts, 0 chars)
  promo ok 18 chars 0.04ms
  note ok 10 chars 0.01ms
  compose error Error: compose broke
```

A template with no parts prints only the summary: `empty: ok (0 parts, 0 chars)`.

`explain` is meant for terminals and logs. It does not escape HTML, so do not paste its output into a page unescaped. Use `inspect` for an HTML view.

## inspect: an HTML report

`inspect(result, options)` returns one HTML document with no scripts and no network requests. Write it to a file and open it in a browser, or attach it to a CI run.

```ts
import { writeFileSync } from 'node:fs';
import { inspect, renderEmail } from '@llazyemail/template-runtime-display';

const result = renderEmail(template, props, { onError: 'collect' });
writeFileSync('report.html', inspect(result));
```

### Options

| Option      | Default                       | Effect                                                                                  |
| ----------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| `title`     | `Inspect · <template id>`     | Page title. An empty string is used as given.                                           |
| `compareTo` | none                          | An earlier render of the same template (`RenderResult` or `RenderError`). Adds Changes. |
| `findings`  | built-in lint of the document | Findings to show instead of running the built-in email checks. Pass `[]` to show none.  |

Options combine freely:

```ts
const before = renderEmail(template, props, { onError: 'collect' });
const after = renderEmail(template, { ...props, code: 'save20' }, { onError: 'collect' });

writeFileSync(
  'report.html',
  inspect(after, {
    title: 'Weekly · after the edit',
    compareTo: before,
    findings: [],
  }),
);
```

### Edge cases

- **A broken part.** With `onError: 'collect'`, the banner names each broken part and links to its card, and the card opens with the error. Parts that ran still show their output.
- **A thrown render.** Pass the caught `RenderError`. The banner says which part threw, later parts are marked skipped, and the Document section says there is no document.
- **A compose failure.** The banner shows `compose failed` with the error name and message.
- **No parts.** The report shows `0 parts` and leaves out the timeline and the part cards.
- **No document.** The Findings section is left out when the final HTML is empty.
- **Comparing.** When nothing changed, the Changes section says `No changes since the previous render.` Otherwise it lists each added, removed or changed part with its character delta, then the changed lines with a little context.

To show your own checks next to the render, pass `findings`. Each finding has `rule`, `severity` (`error`, `warn` or `info`) and `message`, and optionally `partId`, `fix`, `clients` and `excerpt`:

```ts
writeFileSync(
  'report.html',
  inspect(result, {
    findings: [
      {
        rule: 'brand-footer',
        severity: 'warn',
        partId: 'footer',
        message: 'Footer has no postal address',
        fix: 'Add the company address to the footer part',
      },
    ],
  }),
);
```

## diffRenders: what did my edit change?

`diffRenders(before, after)` compares two results part by part. Parts are matched by **id**, so moving a part without changing it is not a part change. The final documents are compared line by line.

```ts
import { diffRenders, formatDiff, renderEmail } from '@llazyemail/template-runtime-display';

const before = renderEmail(template, props, { onError: 'collect' });
const after = renderEmail(template, { ...props, code: 'save20' }, { onError: 'collect' });

const diff = diffRenders(before, after);
if (diff.changed) console.log(formatDiff(diff));
```

```text
weekly: changed
  promo changed (0 chars)
- <p>Code SAVE10</p>
+ <p>Code SAVE20</p>
```

### The result

| Field            | Meaning                                                                                |
| ---------------- | -------------------------------------------------------------------------------------- |
| `changed`        | `true` when the final HTML differs, or any part's HTML or status differs               |
| `parts`          | One entry per part id, before parts in their order, then parts that are new in `after` |
| `parts[].change` | `added`, `removed`, `changed` or `unchanged`                                           |
| `charsDelta`     | `after.chars - before.chars`. An added or removed part counts from zero.               |
| `statusBefore`   | Status in `before`. Missing when the part was added.                                   |
| `statusAfter`    | Status in `after`. Missing when the part was removed.                                  |
| `lines`          | Line diff of the final document. Each line is `same`, `add` or `del`.                  |

### Edge cases

- **Identical or empty renders.** `changed` is `false`, every part is `unchanged`, and `formatDiff` prints `<template id>: no changes`. Two renders with no parts give `parts: []`.
- **Added and removed parts.** A part only in `after` is `added`; a part only in `before` is `removed`.
- **Status changes.** A part whose HTML is the same but whose status changed (for example `ok` to `error`) counts as `changed`. This catches a part that started failing and produced nothing.
- **Compose-only changes.** If every part is the same but `compose` produced different HTML, `changed` is `true` and all parts stay `unchanged`.
- **Thrown renders.** `diffRenders` takes two `RenderResult` values, not a `RenderError`. Render both sides with `onError: 'collect'` so a broken part gives you a result you can compare. To see a thrown error next to an earlier render in a page, use `inspect(error, { compareTo: earlier })`, which accepts a `RenderError` on either side.
- **Different templates.** Both ids are kept in `templateBefore` and `templateAfter`. `formatDiff` uses the `after` id.
- **Order matters.** The comparison is directional: swapping `before` and `after` swaps added and removed, and flips the sign of `charsDelta`.

Use the result directly when you need data instead of text, for example to fail a check when a part disappeared:

```ts
const removed = diffRenders(before, after).parts.filter((part) => part.change === 'removed');
if (removed.length > 0) {
  throw new Error(`Parts disappeared: ${removed.map((part) => part.id).join(', ')}`);
}
```

## Which one to use

- **Logs and test output:** `explain` for one render, `formatDiff(diffRenders(before, after))` for two.
- **A page to open or attach:** `inspect`, with `compareTo` when you have an earlier render.
- **Scripts and checks:** `diffRenders` and read `changed` and `parts`.
