# Quality checks: edge cases and attribute matching

This note records how the quality checks behave on unusual input, and the
matching bugs fixed alongside `test/quality-cli-edge-cases.test.ts`. For the
overview of the toolkit, see [inspector.md](./inspector.md) and
[email-quality-toolkit.md](./email-quality-toolkit.md).

## Fixes

| Check                    | Before                                                                                                                                                         | After                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `dark-mode-contrast`     | `color` also matched the end of `background-color` and `border-color`. `style="background-color:#fff; color:#000"` was reported as 1.0:1.                      | A property only matches at the start of a declaration, so `background-color` is read as a background. |
| `dark-mode-contrast`     | A style with only `background-color` was compared with itself and flagged.                                                                                     | A style needs both a text `color` and a background to be checked.                                     |
| `contrastRatio`          | A 4-digit `#rgba` color kept its alpha digit, so opaque black `#000f` was read as blue (8.6:1 on white instead of 21:1). 8-digit `#rrggbbaa` was already fine. | The alpha digit of `#rgba` is dropped, like the alpha byte of `#rrggbbaa`.                            |
| `img-needs-alt-and-size` | `data-alt`, `data-width` and `data-height` counted as `alt`, `width` and `height`, so images missing the real attributes were not flagged.                     | Only the real attribute counts.                                                                       |
| `link-hygiene`           | `data-href` counted as `href`, so a link with no `href` was not flagged.                                                                                       | Only the real `href` counts.                                                                          |
| `img-needs-alt-and-size` | The attribute check was case-sensitive, so `<IMG ALT="a" WIDTH="10" HEIGHT="10">` was flagged as missing alt, width and height.                                | Attribute names are matched case-insensitively, as HTML defines them.                                 |

Attributes may follow a space, a newline, a tab, or a `/` (`<img/src=...>`), and
names are matched case-insensitively.

## Current behavior on edge cases

These are pinned by tests so a change is noticed. They are not bugs to fix here.

- `dark-mode-contrast` only reads hex colors. Named colors (`gray`) and `rgb()`
  are skipped. The alpha channel is ignored, so a half-transparent color is
  compared as if it were opaque.
- The WCAG AA threshold is 4.5:1. The message rounds to one decimal, so a ratio
  just under the line (for example `#777777` on white, about 4.48:1) is shown as
  `4.5:1`.
- `link-hygiene` accepts only `http:` and `https:` links. `mailto:` and `tel:`
  links are flagged.
- `measureSize` compares bytes, not characters. An unsubscribe link that starts
  exactly at the limit counts as clipped. An empty document is `ok` with 0 bytes.
- `toText` returns an empty string for empty, whitespace-only or `&nbsp;`-only
  input. It drops Outlook conditional comments with their content. A heading is
  uppercased as a whole, so a link URL inside a heading is uppercased too. A
  negative `width` leaves lines unwrapped, like `0`.
- `toText` reads the markup this package generates. An unescaped `<` in text is
  treated as the start of a tag that ends at the next `>`.
- `qualityReport` is pure and does not change the render result.

## CLI

- `dev --port` accepts 0 (pick a free port) through 65535.
- `--watch` can be repeated, in `--watch dir` or `--watch=dir` form, and keeps the order.
- `-h` or `--help` after a command shows the help.
- An option value may contain `=` (`--out=a=b.html`).
- A missing option value, an unknown option, or an unknown command is an error,
  and the process exits 2.
- `inspect` exits 2 when the module cannot be rendered at all. The crash JSON
  leaves out `detail` when there is none. If writing the report fails, the error
  is raised instead of reporting success.
