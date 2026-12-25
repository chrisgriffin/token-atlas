# Tasks

- [ ] T001 `test/cli/rename.test.ts`, red first: the command over a real folder, with one case that compares its writes to F2's on the same files.
- [ ] T002 Test: a path two files define, refused, then `--file` and `--all`.
- [ ] T003 Test: a resolver's inline tokens.
- [ ] T004 Test: a taken name, an illegal one, an unknown token, a path under another group; nothing written.
- [ ] T005 Test: the folder's settings, commented, absent and broken.
- [ ] T006 Test: files it cannot edit, a byte order mark and CRLF kept.
- [ ] T007 Test: the same name, `--dry-run`, `--json`, the exit codes.
- [ ] T008 Move the index, discovery and rename edits into core; the host tests stay green unchanged.
- [ ] T009 `src/cli/`.
- [ ] T010 `esbuild.mjs`, the packed package and the release asset, with a test in `test/ci/`; the `.vsix` allow-list test stays green.
- [ ] T011 Docs.
- [ ] T012 Run the packed package on a scratch copy of a real design system, and F2 in the packaged extension on another copy; the two diffs match.
- [ ] T013 The gate, green.
