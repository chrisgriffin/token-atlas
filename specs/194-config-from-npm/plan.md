# Plan: The shared configs from npm

## Design

Swap the dependency with `npm install -D @chrisgriffinio/config@^1.3.0` and `npm uninstall @chrisgriffin/config`, so the lock file is npm's own. Rename the three config entry points and the test's expectations. Run `npm run format` and prove the reformat moved no word by comparing each changed file's words before and after.

## Edge cases

- A config file still naming the old package: `test/ci/shared-config.test.ts` fails, and the runnable line's `git grep` exits 1.
- The old package left in the lock file as a transitive dependency: the runnable line's `git grep` reads `package-lock.json` too.
- The reformat changing a word: a word-diff of every reformatted file against `develop` is empty.

## Surfaces touched

- `package.json`, `package-lock.json`, `eslint.config.mjs`, `tsconfig.json`, `test/ci/shared-config.test.ts`, `CLAUDE.md`, `docs/architecture.md`, `docs/testing.md`, and the files Prettier reformats.
