# Spec: A command renames a token across tokens, resolvers and code

**Issue**: [#159](https://github.com/chrisgriffin/token-atlas/issues/159)

## Overview

F2 renames a token's key, every reference to it and its uses in code, but only by hand inside VS Code. The same rename runs as `token-atlas rename <token> <new name>` in a terminal, a script or a CI job, on the code F2 runs on.

## Functional requirements

- FR-001: the command searches the folder it runs in, or `--cwd`, for the files the extension would: `tokenAtlas.include` and `tokenAtlas.exclude` from the folder's `.vscode/settings.json`, else their defaults, and the same content check and size cap.
- FR-002: `<token>` is a token's or a group's dot path. `<new name>` is its new name, or the full path with only the last part changed; a path under another group is refused, since a rename does not move a token.
- FR-003: the edits are the ones F2 makes: the key, references in values, per-theme values, `$ref` and `$extends`, resolvers' inline tokens, and exported names in CSS, Sass, Less, JS and TS, each in its own spelling. A file that defines the path itself keeps its references. A file that says it was generated is left alone and named.
- FR-004: when more than one file or inline source defines the path, the command stops and lists them; `--file <path>` renames it in one, `--all` in each.
- FR-005: the old name stays as a deprecated alias when `tokenAtlas.deprecationWorkflow` is on in those settings, or with `--keep-alias`; `--no-keep-alias` turns it off.
- FR-006: `--dry-run` prints each changed line before and after and writes nothing. `--json` prints one object: the old and new path, the files with their change counts, the generated files left alone, and whether it was a dry run.
- FR-007: exit code 0 when the rename is done or shown, 1 when it is refused, 2 when the command line is wrong. A refusal writes nothing.
- FR-008: every file is read and every edit worked out before the first write, and a file's bytes outside the edits, byte order mark and line endings included, stay as they are.
- FR-009: the command is one JavaScript file with its dependencies inlined, packed as the npm package `token-atlas` with the extension's version, attached to each GitHub Release, and never inside the `.vsix`.

## Out of scope

- Publishing to npm, a lint command, and moving a token to another group.

## Success criteria

- [ ] `token-atlas rename <token> <new name>` renames a token or a group in a folder: its key, every reference in token files and resolvers, and its uses in CSS, Sass, Less, JS and TS. It writes what F2 writes, from the same code, and reads the folder's `tokenAtlas` settings.
- [ ] Nothing is written when the rename cannot be done: an unknown token, a taken or illegal name, or a path several files define without `--file` or `--all`. The message says which, and the exit code is not 0.
- [ ] `--dry-run` shows each line that would change and writes nothing, `--json` reports the result as data, and a generated file left alone is named in both.
- [ ] The command is one file with no dependencies, packed as an npm package, attached to each GitHub Release and left out of the extension; the README says how to run it.
- [ ] **Runnable:** `npx vitest run --coverage.enabled=false test/cli/rename.test.ts` passes.
