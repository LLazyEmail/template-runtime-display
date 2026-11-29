# Changesets

This repo uses [Changesets](https://github.com/changesets/changesets) for versioning and publishing.

- Config: `config.json`. One public package, `@llazyemail/template-runtime-display`.
- Add a fragment: `npm run changeset` (or the **Add changeset** GitHub Action). Renovate and Dependabot dependency PRs get a patch fragment automatically from `add-bot-changeset.yml`.
- On push to `main`, `changesets.yml` opens a **Version packages** PR while fragments are pending.
- When that PR merges (no fragments left), the same workflow runs `changeset git-tag`, pushes the `@llazyemail/template-runtime-display@<version>` tag, creates the GitHub Release from `CHANGELOG.md`, and dispatches `publish.yml` for that tag.
- `publish.yml` does the actual `npm publish` to GitHub Packages. Releases created by `GITHUB_TOKEN` do not fire `release: published`, which is why the workflow is dispatched explicitly.
