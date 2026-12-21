# Preview and color schemes

How the inspector previews a render: the document preview, the width and
Light / Dark choices, each part's preview, and where the previewed HTML is
escaped. Every statement on this page was checked against `src/inspect/`,
`src/cli/pages.ts`, `src/cli/server.ts` and the email shell in `src/templates/`.

For the report layout, the dev server and the CLI, see the
[inspector guide](./inspector.md). For `explain`, `inspect` and `diffRenders`
as APIs, see [explain, inspect and diffRenders](./explain-inspect-diff.md).
The edge cases below are covered by
`test/preview-and-polish-edge-cases.test.ts`.

## Where a preview appears

| Place               | What it shows                                                               | Scheme pinned |
| ------------------- | --------------------------------------------------------------------------- | ------------- |
| Document section    | The finished document (`result.html`) in two frames, one Light and one Dark | Yes           |
| Part cards          | Each part's own output (`part.html`) in one small frame, next to its source | No            |
| Dev server `/email` | The finished document alone, exactly as rendered, with no wrapper           | No            |

The Document section shows no preview, and says
"No document. Compose did not run or produced nothing.", when `result.html` is
empty. A part card shows a frame only when the part produced HTML. A skipped
part says "Skipped because an earlier part failed.", and a part that rendered
nothing says so instead of showing an empty frame.

## The Document preview

The preview is plain HTML and CSS. The page has no scripts, so the choices are
radio inputs with labels, and the CSS `:checked` selector decides what is shown.

Widths use the radio group `vp`:

| Choice     | Input id    | Default | Frame width               |
| ---------- | ----------- | ------- | ------------------------- |
| Full       | `vp-full`   | Yes     | `100%` of the stage       |
| Tablet 768 | `vp-tablet` | No      | `768px`, capped at `100%` |
| Mobile 375 | `vp-mobile` | No      | `375px`, capped at `100%` |

The width rules apply to every frame in the stage, so the Light and Dark frames
always have the same width. On a narrow screen the `max-width: 100%` cap keeps
the frame inside the page.

Color schemes use the radio group `sc`:

| Choice | Input id   | Default | Frame shown  |
| ------ | ---------- | ------- | ------------ |
| Light  | `sc-light` | Yes     | `.doc-light` |
| Dark   | `sc-dark`  | No      | `.doc-dark`  |

Both frames are always in the page. `.doc-dark` is `display: none` until
`#sc-dark` is checked, and then `.doc-light` is hidden instead. The two groups
are independent, so any width can be combined with either scheme.

Each document frame is 560px tall, has a white background and
`color-scheme: light` of its own. Part frames are 220px tall and can be resized
vertically.

## Pinning the color scheme: `withScheme`

A frame follows the viewer's system setting. Relying on the frame alone would
make the toggle do nothing on a light system, and would turn "Light" dark on a
dark system. So each document frame gets its own copy of the document with a
style pinned on the root:

<!-- prettier-ignore -->
```html
<style>:root{color-scheme:light}</style>
<style>:root{color-scheme:dark}</style>
```

`withScheme(html, scheme)` in `src/inspect/scheme.ts` decides where that style
goes:

1. **Right after the first real `<head ...>` start tag.** Attributes on the tag
   are kept, the match is case-insensitive, and `<header>` is not `<head>`.
   A `>` inside a quoted attribute of the head tag does not end the tag.
2. **Otherwise, right after the doctype.** A doctype must stay first, or the
   browser drops the page into quirks mode. Leading whitespace (including a
   byte order mark), comments and an XML declaration before the doctype are
   skipped, so the style still lands after the doctype.
3. **Otherwise, at the start.** A fragment with no head and no doctype gets the
   style first.

"Real" means the tag is not inside something that is not markup. The search
skips:

- comments, including Outlook conditional comments such as
  `<!--[if mso]><head>…</head><![endif]-->` and a commented-out `<head>`;
- the contents of `<script>`, `<style>`, `<textarea>` and `<title>`;
- quoted attribute values, such as `<p data-x="<head>">`.

Before this change, the first text that looked like `<head>` won, even inside a
comment, and a comment before the doctype pushed the style in front of the
doctype. Both are fixed.

If a comment, tag or raw-text element is never closed, the search gives up and
treats the document as having no head, and falls back to the doctype
rule, then to the start.

What the pin does: it sets the default canvas and text colors, like a mail
client that supports `color-scheme`. What it does not do: it does not run the
document's own `@media (prefers-color-scheme: dark)` rules, which follow the
system setting. The note under the preview says the same. A part preview is not
pinned, so a fragment follows the frame's light scheme.

## The email shell and dark mode

The built-in `head()` fragment declares both schemes for mail clients:

```html
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
```

It also emits the viewport meta
`<meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
the preheader as `<span class="preheader">` when `preview` is set, and a
`<style>` block when `styles` is set. The inspector page itself declares
`<meta name="color-scheme" content="light dark">`, and its own colors follow
the system setting through `prefers-color-scheme`. That is separate from the
Light / Dark choice, which only changes the document preview.

## Escaping in the preview

Rendered HTML never appears as markup in the report. It goes into the `srcdoc`
attribute of a frame, escaped with `escapeHtml`, which replaces `&`, `<`, `>`,
`"` and `'`. So a document that contains `"` cannot close the attribute, and
`</iframe><script>` stays text inside the attribute. The browser decodes the
entities when it loads the frame, so the preview shows the document as rendered.

Every frame is `sandbox=""` with `referrerpolicy="no-referrer"`. An empty
sandbox allows no scripts, no forms, no popups and no same-origin access, and
the referrer policy stops the previewed document from reporting where it was
opened. Do not add `allow-scripts`.

The same escaping applies to ids, titles and error messages, and to the crash
page the dev server shows when the module could not be rendered at all.

One thing escaping does not change: `srcdoc` content is the rendered email, so
whatever the email contains is what the sandboxed frame shows. The sandbox is
what keeps it inert.

## Limits

- The preview is your browser, not a mail client. Outlook for Windows renders
  with Word and will differ.
- Widths change the frame width only. They do not emulate a device, pixel
  ratio or touch input.
- Light / Dark pins `color-scheme`. It does not simulate a client's own
  dark-mode color inversion.
