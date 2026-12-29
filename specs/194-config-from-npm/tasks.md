# Tasks

- [ ] T001 `test/ci/shared-config.test.ts` expects `@chrisgriffinio/config` from the registry, red first.
- [ ] T002 The dependency moves in `package.json` and `package-lock.json`; the `prettier` line, `eslint.config.mjs` and `tsconfig.json` follow.
- [ ] T003 `npm run format`; a word-diff of every reformatted file is empty.
- [ ] T004 `CLAUDE.md`, `docs/architecture.md`, `docs/testing.md`.
- [ ] T005 The gate, green; `npm ci` on npm 12.
