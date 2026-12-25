# Plan: A command renames a token across tokens, resolvers and code

## Design

What F2 decides moves out of `src/host/rename.ts` into core, so the host and the command each only read files and apply edits:

- `src/core/tokenIndex.ts` (moved from `src/host/workspaceIndex.ts`): the index built from a list of parsed sources, generic over how a file is named. The host still chooses the sources from the active set.
- `src/core/discovery.ts` (moved from `src/host/`): the default globs, the size cap, the content check and the code extensions.
- `src/core/rename.ts` (new): the edits for a rename given the files' texts, and the edits in one code file given its scan.

`src/cli/` is the new layer: Node's file system, no `vscode`, no DOM. `args.ts` reads the command line, `workspace.ts` finds and writes files, `rename.ts` runs the rename, `main.ts` is the entry. `esbuild.mjs` bundles it to `dist/cli/token-atlas.js` and writes the package's `package.json` beside it, with the root manifest's version, so there is one version to bump. `npm run package` packs it as `token-atlas-cli.tgz`, a fixed name, so `releases/latest/download/token-atlas-cli.tgz` always works.

`minimatch` reads the globs: it is already in the tree, and VS Code's globs are its subset.

## Edge cases

Each is one test in `test/cli/rename.test.ts`:

- A path two themes define: refused with both files named, or renamed in both with `--all`, every other file edited once ("a path two files define").
- A path two of one resolver's inline sources define ("a resolver's inline tokens").
- A name already taken in one of the files `--all` covers: nothing is written anywhere ("a taken name").
- A settings file with comments, with none of the settings, or that is not JSON ("the folder's settings").
- A file that is not UTF-8, over the size cap, or unreadable: skipped, as in the editor ("files it cannot edit").
- The new name equals the old one: nothing to do, exit 0 ("the same name").

## Surfaces touched

- `src/core/`, `src/host/rename.ts`, `src/host/codeUsages.ts`, `src/host/workspaceIndex.ts`, `src/cli/`, `esbuild.mjs`, `package.json`, `knip.json`, `.vscodeignore`, `.gitignore`, `.github/workflows/create-github-release.yml`.
- `README.md`, `CLAUDE.md`, `docs/rename-command.md` (new, also the package's readme), `docs/architecture.md`, `docs/design.md`, `docs/testing.md`, `docs/releasing.md`.
