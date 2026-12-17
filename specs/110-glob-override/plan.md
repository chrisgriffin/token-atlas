# Plan: Dependabot glob update: the scheduled npm update job fails on develop

## Technical context

- Failing run `npm_and_yarn in /. for glob - Update #1747818456` (2026-12-02): `security_update_not_possible`, lowest non-vulnerable 14.0.6, locked 14.0.4; the conflict names `@vscode/test-cli` (`glob ^14.0.2` via itself, `mocha` 11.8.0 and `test-exclude` 8.0.0).
- `npm ls glob` on `develop`: a single deduped 14.0.4, held there by the #92 override `"glob@>=9 <15": "^14.0.2"`.
- 14.0.6 and 14.0.7 are published; `^14.0.6` resolves 14.0.7 and stays inside the 14.x major every consumer already runs on since #92.

## Surfaces touched

- `package.json` `overrides` and `package-lock.json` — devDependency tree only; `dependencies` and `esbuild.mjs` untouched, so invariant 2 (self-contained bundle) is unaffected; `build:production` guard green
- `test/ci/security-overrides.test.ts` — adds `glob` `[9.0.0, 14.0.6)` (#110)
- none — `docs/testing.md`'s `test/ci/` line already describes the range check generically; no README passage, `.vscodeignore`, workflow job, `when` clause or setting change
