# Testing

The tests prove that the pure token logic — parsing, alias resolution, validation and format-preserving edits — is correct on its own, and that the extension really activates and behaves inside a running VS Code.

## The gate

- CI runs this repo's gate on every PR; the commands are the `run:` steps of
  its CI workflow in `.github/workflows/`.
- A PR merges only when that gate is green.
- Run the same commands locally before pushing. A failing test is fixed in
  the code, never by weakening the assertion.
- A behavior change starts with a test that fails without it.

## Running tests

`build-check.yml` runs these nine, in this order (the last because it passes `knip: true` to the shared CI, which runs Knip after the eight `run:` steps):

- `npm run format:check` — Prettier over everything `.prettierignore` does not exclude, in the shared style `@chrisgriffin/config/prettier` sets.
- `npm run lint` — ESLint from `eslint.config.mjs`, which spreads `@chrisgriffin/config/eslint` first.
- `npm run typecheck` — `tsc --noEmit`, with a `tsconfig.json` that extends `@chrisgriffin/config/tsconfig.json`.
- `npm test` — `vitest run`, the whole vitest suite. Needs no build. Every run measures v8 coverage over all of `src/` and fails below 100% statements, branches, functions or lines (`coverage` in `vitest.config.ts`, pinned by `test/ci/coverage-gate.test.ts`). A `src/` module no test imports counts as 0%. Code no test can reach is deleted, never hidden behind an ignore comment, which the gate test refuses. Per-file numbers land in `coverage/coverage-summary.json`.
- `npm run build` — `node esbuild.mjs`, producing `dist/extension.js`, `dist/webview.js` and the `token-atlas` command's package in `dist/cli/`.
- `npm run test:integration` — compiles the integration suite to `out/` and launches a downloaded VS Code through `vscode-test`. It needs a display, so CI runs it as `xvfb-run -a npm run test:integration`. It runs against the **dev** bundle: its own `esbuild.mjs --integration` rebuilds `dist/` in dev mode before launching VS Code, so a failure there keeps a readable stack and sourcemap. The production build and the packaging come after it, so they leave the shipped bundle on disk last.
- `test/integration-run.mjs` runs `vscode-test` for that last command and names a failure in the step's own output:
  - a test failed → `Integration tests failed`, exit 1 as before;
  - VS Code logged `CodeWindow: detected unresponsive` before any test ran → `VS Code startup hang`, retried once, exit 3 if it hangs again (a recovered run leaves a warning);
  - no test reported and no hang logged → `No integration tests reported`, exit 4.
- `npm run build:production` — `node esbuild.mjs --production`, the minified build without sourcemaps that the published `.vsix` carries, so `esbuild.mjs`'s self-contained guard reads the bundle that ships, not only the dev one. Minification can turn source the dev build leaves alone into a `"./…"` literal, so a guard verdict on the dev bundle alone is not a verdict on the published one.
- `npm run package` — `vsce package`, which re-runs `vscode:prepublish` (the same `--production` build; `test/ci/production-build.test.ts` holds the two scripts equal) and produces a `.vsix`, then packs the command as `token-atlas-cli.tgz`. Nothing uploads either, and `.gitignore` keeps both out of git.
- `npx --yes knip@6.46.1` — Knip, pinned to the version the shared CI runs, reading `knip.json`. It fails on an unused file, export or dependency; `knip.json` declares the entry points and the devDependencies it cannot see used.

Narrower runs while working: `npx vitest run test/core/parse.test.ts --coverage.enabled=false` for one file (a partial run cannot reach the 100% bar), `npx vitest` to watch. `VSCODE_VERSION=1.90.0 npm run test:integration` checks the extension against an older VS Code instead of `stable`.

## What is tested

- `test/core/` — the pure TypeScript in `src/core/`: parsing, alias resolution and cycles, cross-file collisions, colour math, unit conversion, validation, hovers and format-preserving serialisation. Runs in vitest's `node` environment.
- `test/webview/` — the React visual editor's components and its render logic, in a `jsdom` environment (the `webview` project in `vitest.config.ts`). It exercises the webview in isolation; it never talks to a real extension host.
- `test/host/` — the `src/host/` modules that load without the `vscode` module, such as the Tokens tree's codicon per type, and the ones that load against `vscode-stub.ts`, a stand-in just big enough for the workspace index, diagnostics and hover to count searches and file reads or fire a close by hand, and for the Token Editor provider and the rename and deprecation commands to run a registered command, or F2's registered rename provider, apply its `WorkspaceEdit` and see what it posts to the editor; running an id nothing registered fails, naming it, as it does in VS Code, except the VS Code built-ins the host runs, which resolve as VS Code always has them, and disposing an older registration of an id leaves a newer one in place. With `cov-*.test.ts` it also runs every host module and `activate()` in `src/extension.ts` against the stub's providers, tree views and status bar, so they count toward coverage. Runs in vitest's `node` environment; anything that needs real VS Code behavior — tabs, custom editors, tree views, settings — belongs in `test/integration/`.
- `test/cli/` — the `token-atlas` command over a real folder in the system's temp directory: what it writes, refuses and prints, with one case that holds it to the bytes F2 writes for the same files.
- `test/ci/` — repo-shape guards that read files off disk rather than running code: the `package.json` ↔ `src/` identifier couplings, `contributes.configuration` defaults, what `.vscodeignore` keeps out of a packaged `.vsix`, the README's settings table, the Marketplace listing fields, that every path CLAUDE.md's couplings table names still exists, and the workflow stubs' guards and `timeout-minutes`, that `build:production` and `vscode:prepublish` build the same `--production` mode, that Prettier, ESLint and TypeScript read the shared `@chrisgriffin/config` configs, and that every locked copy of a package held by an `overrides` security pin sits outside its advisory's vulnerable range, and that in `.github/CODEOWNERS`, which gives the owner every path and lists what the merge lane may merge without him, the first rule is `* @chrisgriffin`, the unowned rules are exactly `*.md`, `/docs/`, `/specs/`, `package.json` and `package-lock.json`, every other rule is `@chrisgriffin`'s, comes after them and, unless it is a glob, names a path that exists, and an unanchored `CLAUDE.md @chrisgriffin` rule after them gives the owner every `CLAUDE.md` at any depth.
- `test/integration/` — mocha running _inside_ a downloaded VS Code via `@vscode/test-cli`, configured in `.vscode-test.mjs` against the token workspace in `test/integration/workspace/`. That file also turns Chat off in the run's profile, so the suite passes while its window is not in front. It reaches the extension only through the `vscode` API and the `TokenAtlasTestHooks` value `activate()` returns; those are test hooks, not a public API, and nothing outside the tests may depend on them.
- Vitest cannot load the `vscode` module at all, so `vitest.config.ts` excludes `test/integration/**`. Anything about tabs, custom editors, tree views or settings can only be tested in the integration layer.

## Adding a test

- A new test goes in the folder for its layer and is named `<subject>.test.ts`, or `.test.tsx` for a webview component — `vitest.config.ts` collects `test/**/*.test.ts` and `test/**/*.test.tsx` only.
- Token sets to test against live in `test/fixtures/architectures/`, one folder per token architecture, which `test/core/architectures.test.ts` walks. `examples/` and `fixtures/` at the repo root are for running the extension by hand, not for tests.
- Webview tests build their state from the helpers in `test/webview/fixtures.ts`.
- An integration test is a `.test.ts` under `test/integration/`, compiled to `out/integration/` by `esbuild.mjs --integration`; the workspace it opens is `test/integration/workspace/`.
