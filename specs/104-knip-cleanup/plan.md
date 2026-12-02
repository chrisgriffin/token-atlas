# Plan: Clear Knip's findings and turn on the shared CI's `knip` input

**Issue**: [#104](https://github.com/chrisgriffin/token-atlas/issues/104)

## Technical context

- `npx --yes knip@6.46.1` on `develop` exits `1`: 3 unused files, 19 unused exports, 19 unused exported types and 2 unused devDependencies.
- The 3 files are entry points Knip cannot see: `.vscode-test.mjs` (read by the `vscode-test` CLI) and two fixtures the integration tests and examples open as data (`examples/08-exported-code/tokens.ts`, `test/integration/workspace/exported.js`). `knip.json` declares them as `entry`.
- `@types/mocha` only supplies the `describe`/`it` globals to `tsc`; `@vscode/test-electron` is required at runtime by `@vscode/test-cli` (removing it fails `npm run test:integration`). `knip.json` ignores both.
- The extension ships no importable API (`main` is the bundled `dist/extension.js`), so the unused names are dropped from the internal `src/core/index.ts` barrel and the helpers only their own file uses are un-exported. No behavior changes.
- The shared Node CI (`_reusable-node-ci.yml` at `v1`) runs `npx --yes knip@6.46.1` after the repo's `run:` steps when `knip: true`.

## Surfaces touched

- `knip.json` — new, the only config file this adds
- `.vscodeignore` — gains `knip.json`, so it stays out of the packaged `.vsix` (`test/ci/package-contents.test.ts`)
- `.github/workflows/build-check.yml` — passes `knip: true`; the `build` job keeps its name, so the required `build / ci` check reports unchanged and no ruleset edit is owed
- `src/core/index.ts` and the files whose exports Knip reported — exports dropped or un-exported only
- the gate docs — `CLAUDE.md` § CI "Build gate", `docs/architecture.md` and `docs/testing.md` § Running tests add the Knip step CI now runs
- none — no README passage, `when` clause, setting, `dependencies` entry or `esbuild.mjs` change, so invariant 2 (self-contained bundle) is unaffected
