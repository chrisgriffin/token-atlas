# Spec: Clear Knip's findings and turn on the shared CI's `knip` input

**Issue**: [#104](https://github.com/chrisgriffin/token-atlas/issues/104)

## Overview

The shared Node CI (`chrisgriffin/workflows`) has an opt-in `knip` input that runs Knip pinned to 6.46.1. On `develop` Knip reports 3 unused files, 19 unused exports, 19 unused exported types and 2 unused devDependencies (both used, but invisible to Knip). The three files are real entry points Knip cannot see (`.vscode-test.mjs`, read by the `vscode-test` CLI, and two fixture files the integration tests and examples open as data), so `knip.json` declares them. `@types/mocha` only supplies the `describe`/`it` globals to `tsc`, and `@vscode/test-electron` is required at runtime by `@vscode/test-cli` (removing it fails `npm run test:integration`), so `knip.json` ignores both. The exports are an internal barrel (`src/core/index.ts`) and helpers only their own file uses; the extension ships no importable API (`main` is the bundled `dist/extension.js`), so the barrel names are dropped and the rest un-exported.

## Functional requirements

- FR-001: every export Knip reports is removed from the barrel or un-exported; none is part of a public API.
- FR-002: `knip.json` declares each real entry point Knip cannot see.
- FR-003: `build-check.yml` passes `knip: true` to the shared Node CI.

## Success criteria

- [x] Everything Knip reports that is truly unused is deleted.
- [x] Each real entry point Knip cannot see is declared in this repo's `knip.json`, the only config file this adds.
- [x] The repo's call of the shared Node CI passes `knip: true`.
- [x] **Runnable:** `npx --yes knip@6.46.1` exits `0` (it exits `1` on `develop`).
- [x] The repo's own verify gate is green.

## Out of scope

- Any behavior change; every edit removes an export or a dependency.
