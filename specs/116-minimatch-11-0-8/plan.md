# Plan: Every locked minimatch is at or past 11.0.8

## Technical context

- `package.json` `overrides`: `minimatch@>=7 <12` from `^11.0.1` to `^11.0.8`; the lockfile moves each 11.x copy to the patched release. The 3.x copy is outside the range and stays.
- `test/ci/security-overrides.test.ts`: the minimatch row's patched version is 11.0.8 (#116). The #98 comparison cases keep the #92 range as fixed literals, so they do not move with the table.
- Searched: nothing to install beyond the override.

## Surfaces touched

- `package.json`, `package-lock.json`, `test/ci/security-overrides.test.ts`
- cost — none
