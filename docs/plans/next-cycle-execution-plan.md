# Next-cycle execution plan: template-runtime-display

A step-by-step plan for the next few working days. Each milestone is one small, self-contained draft PR with its target files, acceptance criteria, local check, and what Arthur should look at. Snapshot taken from `main` at `9eac486` on 2026-12-29 (Europe/Kyiv).

**Two-minute review:** read [Current state](#1-current-state-snapshot), skim the [milestone table](#2-prioritized-execution-milestones-in-merge-order), and answer the [open decisions](#3-open-decisions-for-arthur). Nothing in this file changes code.

## 1. Current state snapshot

### Package

| Item                  | Value on `main`                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package               | `@llazyemail/template-runtime-display`                                                                                                             |
| Version               | `1.3.0` (`package.json`, top of `CHANGELOG.md`)                                                                                                    |
| Latest GitHub Release | `v1.3.0` (2026-12-29 00:14 Europe/Kyiv)                                                                                                            |
| GitHub Packages       | `1.3.0`, `1.2.5`, `1.2.4`, `1.2.1` (the `v1.3.0` publish run succeeded)                                                                            |
| Runtime dependency    | `@llazyemail/render-template` `^0.3.0` (latest release of that package is `0.3.0`, 2026-10-08)                                                     |
| Dev-only writer       | `markup-generator` `^4.1.0` in `devDependencies` (used by `test/write.test.ts` and `scripts/generate.mjs`)                                         |
| Node                  | `engines.node` `>=24`; CI runs Node 24 and 26                                                                                                      |
| Subpath exports       | `.`, `./escape`, `./head`, `./body`, `./main`, `./document`, `./quality` (`tsup.config.ts`)                                                        |
| CLI                   | `template-runtime-display dev <module>` and `inspect <module> [--out] [--json] [--fail-on error\|warn]` (`src/cli/args.ts`)                        |
| Local gate            | `npm run check` = format check, lint, typecheck, build, test, smoke, publint; plus `npm run test:coverage` (100% thresholds in `vitest.config.ts`) |

### What just shipped (2026-12-28/29)

- #102 fixed the release publish dispatch (`--ref "v<version>"`) and made bot changesets valid YAML; #104 added `.github/workflows/auto-rebase-prs.yml` (calls `LLazyEmail/pr-rebase/.github/workflows/reusable-auto-rebase.yml` at `v1.0.0`).
- #100 wrapped the shell CTA in a table (released as `1.2.5`).
- #99 (`feat/remaining-lint-rules`) added five rules in `src/quality/extraRules.ts`: `preheader-length`, `no-svg-background`, `button-needs-table`, `style-in-head-only`, `dark-mode-images`. They run from `BUILTIN` in `src/quality/lint.ts`.
- #101 (`feat/release-corpus`) added `corpus/letters.ts` (`letters`: `weekly`, `receipt`, `postmark`, `lit`, `broken`), `corpus/README.md`, `scripts/corpus.mjs` (`npm run corpus`), `test/corpus.test.ts`, and `.github/workflows/corpus.yml` (uploads `corpus/out` as the `release-corpus` artifact).
- #105 and #106 (`Version packages`) released `1.2.5` and `1.3.0`.

### Open pull requests

| PR  | Title                                                  | Files touched                                       | State                                                                                       |
| --- | ------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| #86 | chore(deps): update dependency @types/node to v26.6.12 | `.changeset/renovate-pr-86.md`, `package-lock.json` | 2 behind `main`; changeset is valid single-quoted YAML; checks are `action_required` (held) |
| #87 | chore(deps): update devdependencies (non-major)        | `.changeset/renovate-pr-87.md`, `package-lock.json` | 2 behind `main`; changeset is valid single-quoted YAML; checks are `action_required` (held) |

The held runs come from the commit that `.github/workflows/add-bot-changeset.yml` pushes with `GITHUB_TOKEN`. GitHub does not start `pull_request` workflows for pushes made with `GITHUB_TOKEN`, so the checks wait for a maintainer to approve them. The dependency bumps themselves are not failing.

### Open issues

| Issue | Title                                                              | Current reading                                                                                                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #80   | Cut a release for qualityReport, check:true, and inspect --fail-on | Looks done: `1.2.4`, `1.2.5` and `1.3.0` are published, and `qualityReport`, `renderEmail(..., { check: true })` and `--fail-on` are on `main`. Close after confirming.                                                                                                                                |
| #79   | README 'No runtime dependencies' claim is out of date              | Looks done: #78 (merged 2026-11-17) changed `README.md`, `AGENTS.md`, `llms.txt`, `llms-full.txt` and moved `markup-generator` to `devDependencies`. `README.md` now says "One runtime dependency". Close after confirming.                                                                            |
| #21   | problem with types                                                 | The linked `src/runtime/renderTemplate.ts` no longer exists. Types now live in `src/runtime/types.ts`; `RenderError`, `RenderJob` and `RenderOptions` come from `@llazyemail/render-template` and are re-exported from `src/index.ts`. Needs a status check against the "single source of truth" goal. |
| #11   | marry hn template with structure of our module                     | Arthur's comment: meet at the string boundary, adapter in the consumer. `hn_email_template/scripts/package.json` already depends on `@llazyemail/template-runtime-display` `^1.2.1`, and `scripts/hn-parts.js` feeds HN markup into it.                                                                |
| #10   | shall we move out this functionality away?                         | Points at `test/write.test.ts` (writes a rendered letter through `markup-generator`). Decision pending.                                                                                                                                                                                                |
| #9    | Body                                                               | Early design thread about fragment ownership (`head`, `main`, `body`). Mostly historical now that the fragments live in `src/templates/`.                                                                                                                                                              |
| #39   | grokking it                                                        | Link to a chat; no actionable request.                                                                                                                                                                                                                                                                 |
| #3    | Dependency Dashboard                                               | Renovate dashboard.                                                                                                                                                                                                                                                                                    |

### Stale docs spotted while preparing this plan

- `README.md` still has a "## Planned: Email Quality Toolkit" section saying the linter, dark-mode contrast rules and `result.quality` "are next", but they have shipped.
- `docs/email-quality-toolkit.md` still says the five extra rules are "Implemented on `feat/remaining-lint-rules` (draft, not merged)"; #99 is merged.

## 2. Prioritized execution milestones (in merge order)

| Order | PR                                               | Milestone | Risk   | Depends on         |
| ----- | ------------------------------------------------ | --------- | ------ | ------------------ |
| 1     | 1a Docs accuracy and issue cleanup               | 1         | low    | none               |
| 2     | 1b Bot changeset pushes that re-trigger CI       | 1         | medium | decision D1        |
| 3     | 2a Types status for #21                          | 2         | low    | 1a                 |
| 4     | 2b Corpus letters for real template shapes       | 2         | low    | #99, #101 (merged) |
| 5     | 2c Quality-rule coverage on the corpus           | 2         | low    | 2b                 |
| 6     | 3a Core pipeline smoke suite                     | 3         | medium | decision D3        |
| 7     | 3b HN and nomoretogo letters in the corpus (#11) | 3         | low    | 3a, decision D4    |
| 8     | 4a Gallery preview/inspector export              | 4         | medium | 3b, decision D5    |

Rules for every PR below: draft, one purpose, `npm run format` before commit, `npm run check` green, `npm run test:coverage` at 100% when `src/` changes, changesets with single quotes (`'@llazyemail/template-runtime-display': patch`) and one trailing newline, action SHAs copied from `main` (`AGENTS.md` rules 1–6). Do not touch files that #86 or #87 change (`package-lock.json`, `.changeset/renovate-pr-86.md`, `.changeset/renovate-pr-87.md`).

### Milestone 1: Cleanup and docs accuracy

#### PR 1a: Docs accuracy and issue cleanup

- **Target files:** `README.md` (annotate the "Planned: Email Quality Toolkit" section as shipped; keep the existing text), `docs/email-quality-toolkit.md` (annotate the "draft, not merged" status line for the five extra rules). No `src/` change, no changeset.
- **Goal:** the README describes what is actually released in `1.3.0`.
- **Acceptance criteria:**
  - The README "Planned" section says the toolkit shipped (`lintEmail`, `dark-mode-contrast`, `renderEmail(..., { check: true })`, `inspect --fail-on`) and links `docs/email-quality-toolkit.md`.
  - `docs/email-quality-toolkit.md` notes that #99 merged the five extra rules.
  - Existing content stays in place (annotate, do not delete).
- **Issue follow-up (no code):** post a short evidence comment on #79 (fixed by #78) and #80 (`1.3.0` published to GitHub Packages with the listed APIs) and propose closing them. Close only if Arthur agrees (decision D2).
- **Verify:** `npm run format && npm run check`
- **Risk:** low. **Review focus:** wording of the two annotations; nothing else changes.

#### PR 1b: Bot changeset pushes that re-trigger CI

- **Target files:** `.github/workflows/add-bot-changeset.yml`; optionally one line in `AGENTS.md` rule 4.
- **Goal:** Renovate PRs such as #86 and #87 stop ending in `action_required`.
- **Change:** check out and push with `${{ secrets.AUTO_REBASE_TOKEN || secrets.GITHUB_TOKEN }}`, the same optional secret `auto-rebase-prs.yml` already documents. Without the secret, behaviour is unchanged.
- **Acceptance criteria:**
  - With no `AUTO_REBASE_TOKEN`, the workflow behaves exactly as today.
  - With the secret set, the bot changeset commit triggers CI, ESLint, Generate, Release corpus and CodeQL without manual approval.
  - `actionlint` (or a YAML parse) passes; permissions stay `contents: write`, `pull-requests: write`.
- **Verify:** `npm run format && npm run check`; after merge, watch the next Renovate PR.
- **Risk:** medium (workflow token handling). **Review focus:** the token expression falls back to `GITHUB_TOKEN`; no new permissions.
- **Arthur action:** add the `AUTO_REBASE_TOKEN` secret if he wants this (decision D1). Until then, approving the held runs on #86 and #87 unblocks them.

### Milestone 2: Quality rules, types, and corpus expansion

#### PR 2a: Types status for #21

- **Target files:** `docs/types.md` (new).
- **Goal:** record where each public type lives today and whether #21's "single source of truth" goal is met.
- **Acceptance criteria:**
  - A table mapping `Template`, `TemplatePart`, `RenderContext`, `RenderResult`, `PartTrace`, `PartFailure`, `SlotValue` to `src/runtime/types.ts`, and `RenderError`, `RenderJob`, `RenderOptions` to `@llazyemail/render-template`.
  - Notes that `src/runtime/renderTemplate.ts` (linked in #21) was replaced when rendering moved to `@llazyemail/render-template` (#12, closed).
  - Lists any duplicated type definitions found by comparing `src/runtime/types.ts` with the `render-template` types; proposes, but does not make, any code change.
- **Verify:** `npm run format && npm run check`
- **Risk:** low. **Review focus:** whether Arthur considers #21 resolved.

#### PR 2b: Corpus letters for real template shapes

- **Target files:** `corpus/letters.ts`, `corpus/README.md`, `test/corpus.test.ts`.
- **Goal:** extend the release corpus with letters that exercise the shell options real templates use, for example `xhtmlDocument` attributes and `mergeShell` (both exported from `src/index.ts`), without vendoring other repos (`corpus/README.md` says so).
- **Acceptance criteria:**
  - New letters are added to `letters` with a `standsFor` note; existing letters are unchanged.
  - `test/corpus.test.ts` asserts each new letter renders `ok` and keeps stable HTML.
  - `npm run corpus` writes the new `corpus/out/*.html` and `*.json`.
- **Verify:** `npm run check && npm run test:coverage && npm run corpus`
- **Risk:** low. **Review focus:** the new letters are realistic and the snapshots are readable.

#### PR 2c: Quality-rule coverage on the corpus

- **Target files:** `test/corpus.test.ts`, optionally `corpus/README.md`.
- **Goal:** pin what `lintEmail` reports for each corpus letter, so a rule change in `src/quality/lint.ts` or `src/quality/extraRules.ts` shows up as a clear test diff.
- **Acceptance criteria:**
  - For every letter in `letters`, the test records the finding rule ids and severities (for `broken`, in `collect` mode).
  - No change to rule behaviour.
- **Verify:** `npm run check && npm run test:coverage`
- **Risk:** low. **Review focus:** the expected findings per letter match what Arthur expects from real mail clients.

### Milestone 3: End-to-end core pipeline integration

#### PR 3a: Core pipeline smoke suite

- **Target files:** `scripts/pipeline-smoke.mjs` (new), `test/pipeline-smoke.test.ts` (new), `package.json` (one script entry, for example `"pipeline:smoke"`).
- **Goal:** prove `generate-template` → `render-template` → `template-runtime-display` works end to end: a generator catalog renders through this package's `renderEmail` / `defineTemplate`, the HTML is written with `markup-generator` (as `scripts/generate.mjs` already does), and `inspect` produces a report.
- **Acceptance criteria:**
  - Uses `@llazyemail/generate-template` (current release `1.9.2`) as a devDependency only, or runs against a local checkout; no new runtime dependency (`AGENTS.md`: one runtime dependency).
  - Checks the ESM, CJS and IIFE builds the way `scripts/smoke.mjs` does.
  - Runs in CI only if decision D3 says so; otherwise it is a local script.
- **Verify:** `npm run check && npm run pipeline:smoke`
- **Risk:** medium (new devDependency, install from GitHub Packages). **Review focus:** dependency scope and whether CI should run it.

#### PR 3b: HN and nomoretogo letters in the corpus (#11)

- **Target files:** `corpus/letters.ts`, `corpus/README.md`, `test/corpus.test.ts`, `docs/hn-and-nomoretogo-adapters.md` (new).
- **Goal:** add corpus letters that use the props of `hn_email_template` (`scripts/hn-parts.js`, `scripts/hn-blocks.js`) and `nomoretogo_email_template` (`template/packages/display/src/methods/`), and document the adapter boundary from #11: the consumer renders its sections to strings, this runtime owns the part list, trace and stitch.
- **Acceptance criteria:**
  - Letters mirror the real props without copying whole templates.
  - The doc maps each HN / nomoretogo section to a part id and names which shell helper it uses (`document`, `xhtmlDocument`, `mergeShell`).
  - Any adapter code lives in the consumer repo, not here.
- **Verify:** `npm run check && npm run test:coverage && npm run corpus`
- **Risk:** low. **Review focus:** the adapter boundary matches Arthur's comment on #11.

### Milestone 4: Flagship gallery integration

#### PR 4a: Gallery preview/inspector export

- **Target files:** `scripts/gallery-export.mjs` (new), `docs/gallery-integration.md` (new), `package.json` (one script entry).
- **Goal:** produce, for each corpus letter, the static files the `free-email-templates-to-try` Docusaurus gallery could show: rendered HTML, the `inspect()` page, and the `traceJson` output. The gallery builds its catalog with `scripts/build-catalog.mjs` and is live at https://llazyemail.github.io/free-email-templates-to-try/.
- **Acceptance criteria:**
  - Output goes to a git-ignored folder (for example `generated/gallery/`), one HTML + one inspect page + one JSON per letter.
  - Inspector pages keep `<iframe sandbox="">` without `allow-scripts` (`AGENTS.md`).
  - The doc lists the follow-up PR in `free-email-templates-to-try` that would consume the export; that PR is separate and waits for decision D5.
- **Verify:** `npm run check && npm run build && node scripts/gallery-export.mjs`
- **Risk:** medium (defines a cross-repo contract). **Review focus:** output layout and whether the gallery should host inspector pages.

## 3. Open decisions for Arthur

- [ ] **D1.** Add the optional `AUTO_REBASE_TOKEN` secret so bot changeset pushes on Renovate PRs re-trigger CI? (yes / no)
- [ ] **D2.** Close #79 and #80 as done, with an evidence comment? (yes / no)
- [ ] **D3.** Add `@llazyemail/generate-template` as a devDependency for the pipeline smoke suite, and run it in CI? (yes / no)
- [ ] **D4.** Keep HN and nomoretogo adapters in their own repos, with only stand-in letters here, as #11 suggests? (yes / no)
- [ ] **D5.** Should `free-email-templates-to-try` show inspector pages and quality findings next to each template, or only the rendered HTML? (inspector + findings / HTML only)
