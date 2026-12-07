# Tasks

## Phase 1: Red

- [x] T001 `test/ci/security-overrides.test.ts`: add `glob` `[9.0.0, 14.0.6)` (#110); it fails on `develop`'s lockfile (14.0.4).

## Phase 2: Fix

- [x] T002 `package.json`: raise the override to `"glob@>=9 <15": "^14.0.6"`; regenerate `package-lock.json`.

## Phase 3: Green

- [x] T003 `npm audit` reports no `glob` finding; full gate green including `test:integration` and `npm run package`.
- [ ] T004 (after merge) The next scheduled Dependabot `glob` run on token-atlas `develop` does not end in `failure`, and the health check stops reporting it.
