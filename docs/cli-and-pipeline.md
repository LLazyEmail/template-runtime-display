# CLI and rendering pipeline reference

This page is a reference for the \`template-runtime-display\` command line and for
what happens between reading a module and writing a report. Every statement
below was checked against \`src/cli/\`, \`src/inspect/\` and the built CLI. For the
report layout, the dev server tour and the quality checks, see the
[inspector guide](./inspector.md). For \`explain\`, \`inspect\` and \`diffRenders\` as
library functions, see [explain, inspect and diffRenders](./explain-inspect-diff.md).
Edge cases of the quality checks are in [quality-edge-cases.md](./quality-edge-cases.md).

The behavior described here is pinned by \`test/cli-and-pipeline-edge-cases.test.ts\`.

## Commands at a glance

\`\`\`text
template-runtime-display dev <module> [--port 4177] [--host 127.0.0.1] [--watch <dir>]...
template-runtime-display inspect <module> [--out inspect.html] [--json trace.json] [--fail-on error|warn]
\`\`\`

| Invocation                                 | Effect                                               |
| ------------------------------------------ | ---------------------------------------------------- |
| no arguments, \`help\`, \`-h\`, \`--help\` | Print the usage text and exit 0                      |
| \`-v\`, \`--version\`                      | Print the package version and exit 0                 |
| \`dev <module>\`                           | Start the live inspector server                      |
| \`inspect <module>\`                       | Render once, write the report, print the trace, exit |

The usage text is the \`USAGE\` constant in \`src/cli/args.ts\`. \`parseArgs\` in the
same file turns the arguments into one of five commands: \`help\`, \`version\`,
\`dev\`, \`inspect\` or \`error\`. It is pure, so every rule below can be tested
without starting a process.

## How arguments are read

- The first argument picks the command. \`help\` as the first argument shows the
  help and ignores anything after it.
- \`-v\` and \`--version\` are only recognized as the first argument. After a
  command, \`-v\` is an unknown option.
- \`-h\` or \`--help\` anywhere after a command shows the help, even when another
  argument is invalid. Because of this, \`--out --help\` does not write a file
  named \`--help\`; it shows the help.
- Options and the module path can come in any order: \`inspect --out r.html a.mjs\`
  and \`inspect a.mjs --out r.html\` are the same.
- Every option takes its value either as the next argument (\`--out r.html\`) or
  after \`=\` (\`--out=r.html\`). Only the first \`=\` splits the flag, so
  \`--out=a=b.html\` writes \`a=b.html\`.
- A value given as the next argument is taken as written, even if it starts with
  \`-\`. \`--out --json x\` therefore uses \`--json\` as the file name.
- Options are checked per command. \`dev\` accepts \`--port\`, \`--host\` and
  \`--watch\`; \`inspect\` accepts \`--out\`, \`--json\` and \`--fail-on\`. Anything
  else is an error such as \`Unknown option "--out" for dev.\`
- A repeated option keeps the last value. \`--watch\` is the exception: every
  occurrence is kept, in order.
- There is no \`--\` end-of-options marker. \`--\` is reported as an unknown option.
- Exactly one module path is required. A missing path reports
  \`dev needs a module path. Example: dev ./letter.mjs\`, and a second positional
  argument reports \`Unexpected extra argument "b.mjs".\`

### Option values

| Option        | Command     | Accepted values                                                                     | Default          |
| ------------- | ----------- | ----------------------------------------------------------------------------------- | ---------------- |
| \`--port\`    | \`dev\`     | An integer from 0 to 65535. \`0\` picks a free port.                                | \`4177\`         |
| \`--host\`    | \`dev\`     | Any string, passed to \`listen\`. \`::1\` is shown as \`[::1]\` in the printed URL. | \`127.0.0.1\`    |
| \`--watch\`   | \`dev\`     | A directory. Repeatable.                                                            | none             |
| \`--out\`     | \`inspect\` | A file path.                                                                        | \`inspect.html\` |
| \`--json\`    | \`inspect\` | A file path.                                                                        | none             |
| \`--fail-on\` | \`inspect\` | Exactly \`error\` or \`warn\` (lowercase).                                          | none             |

The port is read with JavaScript's \`Number()\`, so besides plain digits it also
accepts \`0x10\` (16), \`1e2\` (100), \`007\` (7) and spaces around the digits. Write
ports as plain decimal numbers if you want to be sure what you get. Fractions
(\`4.5\`), negative numbers and values above 65535 are rejected.

## Exit codes

| Code  | \`inspect\`                                                                    | \`dev\` and argument errors                                    |
| ----- | ------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| \`0\` | Every part rendered, and \`--fail-on\` did not trigger                         | Help or version printed; \`dev\` stopped with Ctrl+C           |
| \`1\` | A part broke, the render threw, or \`--fail-on\` found a finding at that level | The dev server could not start (for example the port is taken) |
| \`2\` | The module could not be rendered at all                                        | The arguments were invalid (message on stderr)                 |

Details:

- A usage error (\`error\` from \`parseArgs\`) prints the message to stderr and exits 2.
- \`dev\` exits 1 when \`listen\` fails. A port in use prints
  \`Port 4177 is already in use. Try --port 0 to pick a free one.\`; any other
  failure prints \`Could not start the dev server: ...\`.
- \`--fail-on\` only applies to a render whose parts all worked. A broken or
  thrown render already exits 1 and the checks are skipped.
- \`--fail-on error\` fails only on \`error\` findings. \`--fail-on warn\` fails on
  \`warn\` or \`error\` findings. \`info\` findings never fail a run.
- If writing the report or the JSON file fails (for example the directory does
  not exist), the error is raised instead of reporting success.
- A closed stdout, as in \`... | head\`, is ignored and does not change the exit code.

## The module contract

Both commands load the module you name and read:

- \`template\`: an email template input (what \`defineEmailTemplate\` returns) or a
  \`Template\`. Required.
- \`props\`: the props for the render. Defaults to \`{}\`.
- \`options\`: render options. The CLI starts with \`onError: 'collect'\`, so one
  broken part does not hide the others, and the module's \`options\` override that.

If the module has no \`template\` export, a default export with the same keys is
used instead. Relative paths are resolved from the current directory.

Loading and rendering happen in \`runModule\` (\`src/cli/outcome.ts\`), which returns
one of three outcomes:

| Outcome    | When                                                                                        | Shown as                          |
| ---------- | ------------------------------------------------------------------------------------------- | --------------------------------- |
| \`result\` | The module loaded and rendered. Parts may have failed in collect mode.                      | The inspector page                |
| \`thrown\` | The render threw a \`RenderError\`, for example a broken part with \`onError: 'throw'\`.    | The inspector page for that error |
| \`crash\`  | The module could not be loaded or has no template: syntax error, missing file, thrown value | The crash page                    |

A \`RenderError\` is recognized by its shape (\`name === 'RenderError'\` plus
\`templateId\`, \`partId\` and \`trace\`), not by \`instanceof\`, so it still works when
the module uses another copy of the package. A crash keeps the error message and
up to 4000 characters of stack (or the thrown value as text) as \`detail\`.

### The render child process

The CLI does not load your module in its own process. \`forkRender\`
(\`src/cli/fork.ts\`) starts \`dist/worker.js\` as a child, passes the module path,
and waits for one message with the outcome. A fresh process each time means
edited files are always re-read, and a module that crashes or never finishes
cannot stop the dev server.

| Situation                                 | Outcome                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| The worker reports                        | That outcome                                                             |
| No report within the limit (default 10 s) | \`crash\`: \`Render timed out after 10000ms. Does a part loop forever?\` |
| The worker exits without reporting        | \`crash\`: \`The render process ended before reporting (exit code 3).\`  |
| The worker cannot be started              | \`crash\` with the start-up error                                        |

When the worker writes to stderr, that text is kept (up to 8000 characters) and
attached as the crash \`detail\`. If the child's exit is seen before its message,
the parent waits 50 ms for the message before calling it a crash.

## \`inspect\`: the one-shot pipeline

1. \`parseArgs\` reads the arguments; the module path is resolved to an absolute path.
2. \`forkRender\` renders the module in a child process.
3. If the outcome is a crash, \`crashPage\` writes the report, \`--json\` writes
   \`{ "ok": false, "crash": { "message", "detail"? } }\`, the message (and detail,
   if any) is printed, and the command exits 2.
4. Otherwise \`inspect\` writes the HTML report, \`--json\` writes \`traceJsonText\`,
   and \`explain\` prints the text trace followed by \`Report written to <out>\`.
5. A thrown render, or a result with a failed part, exits 1.
6. A healthy render prints \`Email checks: <summary>\`, for example
   \`Email checks: 1 warning\` or \`Email checks: no findings\`. If \`--fail-on\` is
   set and a finding reaches that level, it prints
   \`Failing because of --fail-on warn.\` and exits 1. Otherwise it exits 0.

The report is written in every case, so CI can upload it as an artifact.

## \`dev\`: the live server pipeline

\`startServer\` (\`src/cli/server.ts\`) serves one module. Every request renders the
module again in a child process, so the page always shows the files as they are
now. The CLI then prints the URL, \`<url>email\` for the document alone, and stops
the server cleanly on Ctrl+C.

| Path            | Response                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| \`/\`           | The inspector with a live-reload script. After an edit that changed the output, it also shows what changed since the previous render. |
| \`/email\`      | The finished document alone, or 404 \`No document: ...\` when the render produced none (thrown or crashed).                           |
| \`/trace.json\` | The trace as JSON, also for a thrown render, or 404 \`No trace: ...\` when the module crashed.                                        |
| \`/__events\`   | A server-sent events stream. The page reloads when it receives \`data: reload\`.                                                      |
| anything else   | 404 \`Not found\`                                                                                                                     |

Request rules, in order:

1. When the server is bound to a loopback address (\`127.0.0.1\`, \`localhost\` or
   \`::1\`), a request whose \`Host\` header is not loopback gets 403 \`Forbidden host\`.
   This blocks DNS-rebinding pages from reaching a local server. Binding to
   another host, such as \`0.0.0.0\`, turns this check off.
2. Only \`GET\` and \`HEAD\` are allowed. Other methods get 405 \`Method not allowed\`.
3. The path is matched without its query string, so \`/?x=1\` is the inspector.
4. If rendering itself throws, the server answers 500 \`Dev server error: ...\`
   and keeps running.

Responses carry \`cache-control: no-store\` and \`x-content-type-options: nosniff\`.

File watching: the module's own directory is always watched, recursively, plus
every \`--watch\` directory. Changes under \`node_modules\`, \`.git\`, \`dist\` or
\`coverage\` are ignored. Changes are debounced (60 ms by default), then every
open page is told to reload. A crash does not replace the remembered previous
render, so fixing a syntax error still compares against the last good render.

The comparison shown after a change uses \`diffRenders\` through \`renderChanged\`,
which counts a change when the document or any part differs. A thrown render is
turned into a result first with \`fromError\`.

## JSON shapes

\`--json\` and \`/trace.json\` write the same \`TraceJson\` object (see the
[inspector guide](./inspector.md#json-trace)). A crash has no render to describe,
so \`inspect --json\` writes this instead:

\`\`\`json
{
"ok": false,
"crash": {
"message": "Unexpected token '{'",
"detail": "SyntaxError: Unexpected token '{'\\n at ..."
}
}
\`\`\`

\`detail\` is left out when the crash has none. The dev server's \`/trace.json\`
answers 404 for a crash instead of returning this object.

## Files

| File                    | Role                                                           |
| ----------------------- | -------------------------------------------------------------- |
| \`src/cli/main.ts\`     | Process entry: wires arguments to commands and sets exit codes |
| \`src/cli/args.ts\`     | \`parseArgs\` and the usage text                               |
| \`src/cli/commands.ts\` | \`inspectCommand\`, its exit codes, and the crash JSON         |
| \`src/cli/outcome.ts\`  | \`runModule\`: load a module and render it                     |
| \`src/cli/fork.ts\`     | \`forkRender\`: render in a child process with a timeout       |
| \`src/cli/worker.ts\`   | The child process entry                                        |
| \`src/cli/pages.ts\`    | Outcome to inspector input, crash page, change detection       |
| \`src/cli/server.ts\`   | The dev server, routes, host check and file watching           |
