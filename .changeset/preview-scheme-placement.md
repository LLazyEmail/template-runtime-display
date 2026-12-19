---
'@llazyemail/template-runtime-display': patch
---

Fix the Light / Dark preview pinning: `withScheme` no longer inserts its `color-scheme` style inside a `<head>` that only appears in a comment, a script, a style, a textarea, a title or an attribute value, keeps a `>` inside a quoted head attribute inside the tag, and puts the style after the doctype even when a comment or XML declaration comes first.
