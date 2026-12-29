# Spec: The shared configs from npm

**Issue**: [#194](https://github.com/chrisgriffin/token-atlas/issues/194)

## Overview

The repo installs its shared Prettier, ESLint and TypeScript configs from git (`github:chrisgriffin/config#v1`), which npm 12 refuses without an `allow-git` setting. It moves to `@chrisgriffinio/config` from the npm registry, and reformats what 1.3.0's Prettier config changes.

## Functional requirements

- FR-001: `devDependencies` holds `@chrisgriffinio/config` at `^1.3.0`, from the registry; `@chrisgriffin/config` is gone from `package.json` and `package-lock.json`.
- FR-002: the `prettier` line, `eslint.config.mjs` and `tsconfig.json` read their base from `@chrisgriffinio/config`, and `test/ci/shared-config.test.ts` pins each.
- FR-003: `CLAUDE.md`, `docs/architecture.md` and `docs/testing.md` name `@chrisgriffinio/config`.
- FR-004: the files 1.3.0's Prettier config reformats change no word.
- FR-005: no lint or type rule changes.

## Success criteria

- [x] `package.json` takes `@chrisgriffinio/config` from the npm registry at 1.3.0 or later, and `@chrisgriffin/config` is gone from it and from `package-lock.json`. `npm ci` passes on npm 12 with no `allow-git` setting.
- [x] Prettier, ESLint and TypeScript read their base from `@chrisgriffinio/config`: the `prettier` line in `package.json`, `eslint.config.mjs` and `tsconfig.json`. `test/ci/shared-config.test.ts` fails if one stops doing so.
- [x] `CLAUDE.md`, `docs/architecture.md` and `docs/testing.md` name `@chrisgriffinio/config`.
- [x] `npm run format:check` passes, and the reformat changes no word: only line breaks, table padding and blockquote markers move.
- [x] **Runnable:** `grep -q '"@chrisgriffinio/config"' package.json && ! git grep -q '@chrisgriffin/config' -- ':!CHANGELOG.md'` exits 0.
