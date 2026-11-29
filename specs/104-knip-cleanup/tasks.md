# Tasks: Knip cleanup (#104)

- [x] T001 `knip.json`: declare `.vscode-test.mjs`, `examples/08-exported-code/tokens.ts`, `test/integration/workspace/exported.js`; ignore the `@types/mocha` and `@vscode/test-electron` devDependencies Knip cannot see used
- [x] T002 Keep `knip.json` out of the packaged extension (`.vscodeignore`)
- [x] T003 Drop the unused names from the `src/core/index.ts` barrel; un-export the rest
- [x] T004 `build-check.yml`: pass `knip: true`
- [x] T005 `npx --yes knip@6.46.1` exits 0; the build gate is green
- [x] T006 Gate docs (`CLAUDE.md` § CI, `docs/architecture.md`, `docs/testing.md`): add the `npx --yes knip@6.46.1` step CI now runs
