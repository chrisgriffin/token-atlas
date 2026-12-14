# Tasks

## Phase 1: Red

- [x] T001 `test/ci/coverage-gate.test.ts`: pin `coverage.enabled`, `provider`, `include` and the four 100% thresholds, and refuse an ignore comment (#133).
- [x] T002 `vitest.config.ts`, `package.json`: add `@vitest/coverage-v8` and the coverage block; the suite fails at 69.42 / 67.99 / 74.81 / 71.09.
- [x] T003 `.gitignore`, `.prettierignore`, `.vscodeignore`: keep `coverage/` out (the packaged-file check otherwise sees `coverage/.tmp`).

## Phase 2: Cover

- [x] T004 `src/core/` and `src/core/lint/` at 100%.
- [x] T005 `src/webview/` at 100%.
- [x] T006 `src/host/` and `src/extension.ts` at 100%, through `vscode-stub.ts`.

## Phase 3: Green

- [x] T007 `docs/testing.md`: the 100% bar, where it is set, and how to read `coverage/coverage-summary.json`.
- [x] T008 Runnable line prints 100% on all four; full gate green including `test:integration`, `npm run package` and Knip.
