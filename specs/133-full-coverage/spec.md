# Spec: Cover every statement, branch, function and line, and fail the suite below 100%

**Issue**: [#133](https://github.com/chrisgriffin/token-atlas/issues/133)

## Overview

The vitest suite is green but covers 69.42% of statements, 67.99% of branches, 74.81% of functions and 71.09% of lines across `src/` (develop at 1a78821), and nothing measures it: no coverage provider is installed and no threshold is set. Every run now measures coverage over all of `src/` and fails below 100% on any of the four metrics; tests cover each missing path, and code no input can reach is deleted rather than hidden.

## Functional requirements

- FR-001: `npm test` collects v8 coverage over `src/**` on every run, so a module no test imports counts as 0%.
- FR-002: the run fails when statements, branches, functions or lines drop below 100%.
- FR-003: no `istanbul ignore`, `c8 ignore` or `v8 ignore` comment exists under `src/` or `test/`.
- FR-004: `src/host/` and `src/extension.ts` are covered under vitest through `test/host/vscode-stub.ts`; `test:integration` is not counted.
- FR-005: coverage output stays out of git, Prettier and the packaged `.vsix`.

## Success criteria

- [ ] `npm test` reports 100% statements, branches, functions and lines over `src/**`.
- [ ] Vitest fails the run when any of the four drops below 100%.
- [ ] A module under `src/` that no test imports counts toward coverage as 0%, not as absent (`coverage.include`).
- [ ] No `istanbul ignore`, `c8 ignore` or `v8 ignore` comment exists in the repo; code no test can reach is deleted instead.
- [ ] **Runnable:** `npm test -- --coverage.reporter=text-summary` prints `100%` on all four summary lines and exits 0.

## Constraints

- No behavior change for users: a test may pin current behavior, never rewrite it.
- No `.skip(` or `.only(` added.

## Out of scope

- Coverage of `test/integration/`, `esbuild.mjs` and `test/integration-run.mjs`.
