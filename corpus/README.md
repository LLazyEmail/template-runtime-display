# Release corpus

A small set of realistic letters that the core must still render before a release.
They are not copies of the other template repos. They stand in for the shapes those
repos care about, so a change to `renderTemplate`, the email shell, or the quality
rules can be checked here without jumping into every codebase.

| Letter | Stands in for |
| --- | --- |
| `weekly` | marketing letter: promo, list, CTA, unsubscribe |
| `receipt` | transactional letter: order table |
| `broken` | a part that throws; `collect` must keep the rest |

```bash
npm test                 # includes test/corpus.test.ts
npm run corpus           # writes corpus/out/*.html and *.json
```

CI uploads `corpus/out` as an artifact on every pull request, so the HTML can be
opened before the package is published.

When a real template in `hn_email_template`, `default-email-template`, or
`nomoretogo_email_template` is migrated onto this runtime, add a letter here that
uses its props. Do not vendor those repos into this package.
