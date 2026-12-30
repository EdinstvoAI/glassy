# Working with Glassy (`@edinstvo/glass`) & Documentation

## Repositories

- **Library:** `EdinstvoAI/glassy` (`/Users/makark/Documents/GitHub/edinstvo-glass`, npm `@edinstvo/glass`)
- **Docs Site:** `EdinstvoAI/glassy-site` (`/Users/makark/Documents/GitHub/edinstvo-glass-site`, deployed to `https://glass.makark.ru/docs/`)

## Branch & PR Rules

- Never push directly to `main`. Develop on `Dev` (or a feature branch off `Dev`), open a PR into `main`, and fast-forward `Dev` after merge.
- Link issues with `Closes #N` in the PR body — never close active PR issues manually before merge.
- Brand name is **Glassy**; package name stays `@edinstvo/glass`; HTML tags stay `<edinstvo-glass>` and `<edinstvo-glass-group>`.
- Never mention competitors in issues, PRs, commits, code, or documentation.

## Documentation Sync Checklist (Every Release)

Whenever shipping a new version of `@edinstvo/glass`, update **both** repositories before considering the release complete:

### 1. In `edinstvo-glass` (Library Repo)
- `CHANGELOG.md` — add the new version section with all user-facing features and fixes.
- `README.md` — update feature overview, entrypoints, attributes, and examples.
- `SKILL.md` — update entrypoints, attribute table, defaults, and API notes.
- `docs/recipes.md` — add copy-paste recipes for new capabilities.

### 2. In `edinstvo-glass-site` (Docs Website Repo)
- Bump `@edinstvo/glass` in `package.json` and run `npm install` to update `package-lock.json`.
- Copy the updated `SKILL.md` into `public/SKILL.md`.
- Update **all** affected pages in **both EN (`content/*.html`) and RU (`content/ru/*.html`)**:
  - `index.html` / `ru/index.html` — update `<h2 data-since="X.Y.Z">What’s new</h2>` / `Что нового` and feature cards.
  - `changelog.html` / `ru/changelog.html` — add the new version entry at the top (`Latest`).
  - `reference.html` / `ru/reference.html` — update entrypoints, attributes, methods, data attributes, CSS vars, exports, and `data-since="X.Y.Z"`.
  - Topic pages (`material`, `lighting`, `performance`, `frameworks`, `debugger`, `motion`, `merge`, `adaptation`, `ai`, etc.) — add `data-since="X.Y.Z"` to new/updated `<h2>` headings so sidebar and TOC version chips update automatically.
  - `public/demo.js` — add any new discrete attributes (e.g. selects) to Playground controls (numeric `ranges` are auto-generated).
- Prefer standalone `content/ru/<slug>.html` when modifying an EN page instead of editing `content/ru.json` (which relies on brittle tag-count matching).
- Run `npm test` (`node build.mjs && node --test test/build.test.mjs`) — all 6 checks must pass.
- Merge `Dev -> main` via PR and **verify GitHub Actions `deploy.yml` succeeds** (`gh run watch` / `gh run list`). Never assume Pages deployed without checking the workflow run.
