# Plan: Cover every statement, branch, function and line, and fail the suite below 100%

## Technical context

- `@vitest/coverage-v8`, Vitest's own v8 provider, at the installed Vitest's version (build rung 5: the provider is Vitest's, no third-party tool).
- `coverage.enabled: true` in `vitest.config.ts` rather than a `--coverage` flag in the `test` script, so a bare `npx vitest run` and CI's `npm test` enforce the same bar. Coverage sits at the root `test` block, which Vitest applies across both projects (`node`, `webview`).
- `coverage.include: ["src/**"]` counts unimported modules; `thresholds` at 100 for all four metrics.
- Reporters `text-summary` (one short block in the log) and `json-summary` (per-file numbers under the ignored `coverage/`).
- Tests are added per layer, reusing each layer's existing files, fixtures and `vscode-stub.ts`: `src/core/`, `src/webview/`, `src/host/` + `src/extension.ts`.
- Unreachable code (a guard no caller can trip) is deleted and named on the PR's `Removed:` line; nothing is ignored.
- `test/ci/coverage-gate.test.ts` pins the config and refuses an ignore comment.

## Surfaces touched

- `vitest.config.ts`, `package.json`, `package-lock.json` — the provider and the threshold.
- `.gitignore`, `.prettierignore`, `.vscodeignore` — `coverage/` out of git, formatting and the package.
- `test/` — new and extended cases; `test/host/vscode-stub.ts` grows only what the host needs.
- `src/` — only deletions of unreachable code, each named in the PR.
- `docs/testing.md` — states the 100% bar and where it lives.
- none other — no published surface, schema, workflow, required check, Routine or cron changes; CI's gate already runs `npm test`.
