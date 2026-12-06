# Plan: Own every path by default and list only what the merge lane may merge in CODEOWNERS

## Approach

- `.github/CODEOWNERS`: a first rule `* @chrisgriffin`, then the five unowned exceptions `*.md`, `/docs/`, `/specs/`, `package.json`, `package-lock.json`. No path is handed back: no Markdown here ships to users outside `docs/`, `specs/` and root docs. The last matching pattern wins. `git ls-files '*.md'` was read to find Markdown that ships.
- `test/ci/codeowners.test.ts`: fails unless the first rule is `* @chrisgriffin`, the unowned rules are exactly those five, and every other rule is `@chrisgriffin`'s, comes after them and names a path that exists (globs, any pattern with `*`, `?` or `[`, are not checked for a path).
- Docs: `docs/testing.md` describes the test.
- Build minimal: no dependency; Node's own `fs`.

## Surfaces touched

- `.github/CODEOWNERS`, `test/ci/codeowners.test.ts`, `docs/testing.md`.
- `.github/workflows/build-check.yml`: `.github/CODEOWNERS` leaves `docs_only_paths`, because `test/ci/codeowners.test.ts` now reads it, so a PR touching only that file runs the full `run:` chain.
- No fleet-surface row applies: no workflow trigger or cron, no published surface, no directory added or renamed, no secret.
- migration — none in this repo. The operator's merge lane reads this file at a pull request's base; until its change lands, every path still waits for the owner under the lane's old rules.
