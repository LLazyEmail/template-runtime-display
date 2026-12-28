# @llazyemail/template-runtime-display

## 1.3.0

### Minor Changes

- 9fe0a83: Add the remaining email-quality lint rules: preheader length, SVG and background-image, padded buttons without a table, styles that live only in a head block, and a dark-mode image prompt.

### Patch Changes

- 9ab9f8a: Add a release corpus of realistic letters, a test that fails if one of them breaks, and a CI artifact of the rendered HTML.

## 1.2.5

### Patch Changes

- 056485e: Wrap the email shell call-to-action in a single-cell table so Outlook keeps the button padding.

## 1.2.4

### Patch Changes

- dd4f068: Fix the release publish dispatch to use the v<version> tag, write valid bot changesets, and repair old Renovate changesets.

## 1.2.3

### Patch Changes

- 21d275b: Fix the Light / Dark preview pinning: `withScheme` no longer inserts its `color-scheme` style inside a `<head>` that only appears in a comment, a script, a style, a textarea, a title or an attribute value, keeps a `>` inside a quoted head attribute inside the tag, and puts the style after the doctype even when a comment or XML declaration comes first.

## 1.2.2

### Patch Changes

- 968bfaa: Fix quality checks that matched the wrong property or attribute: `dark-mode-contrast` read `background-color` or `border-color` as the text `color`, `contrastRatio` kept the alpha digit of 4-digit `#rgba` colors, and the image and link rules counted `data-alt`, `data-width`, `data-height` and `data-href` as the real attributes, and the image rule missed uppercase attribute names such as `ALT`.
