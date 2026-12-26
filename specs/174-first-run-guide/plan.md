# Plan: A first-run guide

## Design

`contributes.walkthroughs` in `package.json` holds the four steps. One new command, `tokenAtlas.openExample` in `src/host/example.ts`, opens the practice copy as text, or as the table when passed `"table"`. The steps run it with VS Code's `toSide:` prefix, so the guide stays in view beside the file.

The example is `examples/02-tiered/tokens.json`, which `.vscodeignore` lets back into the package. No second copy is kept.

## The rename

`rename.ts` rewrites references in every workspace token file and every code use of the name, wherever the renamed file is. The workspace index never holds a file from outside the workspace, so nothing in the workspace can refer to its tokens. One function in `workspaceIndex.ts` says which files an edit or a search covers, given the document it starts in; rename, Find References and the deprecation counts all ask it.

## Edge cases

- The user renamed the token the guide names: the copy still opens, at its top.
- The installed extension is read-only: the copy is written as a new file, so it can be edited.
- A window with no folder open: the copy opens the same way.

## Surfaces touched

- `package.json`, `.vscodeignore`, `src/host/example.ts`, `src/host/rename.ts`, `src/host/languageFeatures.ts`, `src/host/deprecate.ts`, `src/host/workspaceIndex.ts`, `media/walkthrough/`, `README.md`, `docs/`.
