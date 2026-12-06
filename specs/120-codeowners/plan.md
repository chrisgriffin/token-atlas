# Plan: Narrow CODEOWNERS to the paths that wait for the owner

## Approach

- `.github/CODEOWNERS`: drop `*`; one rule per path in the success criteria, each `@chrisgriffin`, under a header that says this file is the one list of what waits for the owner.
- `test/ci/codeowners.test.ts` (new): reads the file and fails on a `*` rule, a rule without `@chrisgriffin`, a pattern that names no path in the repo, or the file not listing itself. Literal paths only, so a plain existence check is enough.
- Docs: `docs/testing.md` § What is tested (`test/ci/`).
- Build minimal: no dependency; the test reads the file with Node's own `fs`.

## Surfaces touched

- `.github/CODEOWNERS`, `test/ci/codeowners.test.ts`, `docs/testing.md` § What is tested (`test/ci/`).
- No fleet-surface row applies: no workflow trigger or cron, no published surface, no directory added or renamed, no secret.
- migration — none in this repo. The operator's merge lane reads this file at a pull request's base; this PR merges before the operator's change that starts reading it, and until then every path still waits for the owner under the lane's old rules.
