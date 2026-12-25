# The rename command

`token-atlas rename` renames a design token in a terminal, a script or a CI job: its key, every reference to it in [DTCG](https://www.designtokens.org/tr/2025.10/format/) token files and resolvers, and its exported names in CSS, Sass, Less, JS, TS, HTML, Vue, Svelte and Astro. It makes the edits that F2 makes in the [Token Atlas](https://github.com/chrisgriffin/token-atlas) extension for VS Code, and changes no other byte.

## Run it

It needs Node 20.17 or newer. Each [release](https://github.com/chrisgriffin/token-atlas/releases) carries it as one file with no dependencies:

```bash
npx --yes https://github.com/chrisgriffin/token-atlas/releases/latest/download/token-atlas-cli.tgz rename color.brand.primary main
```

```
Renamed color.brand.primary to color.brand.main: 4 changes in 3 files.
  tokens/color.json     1
  tokens/semantic.json  2
  src/app.css           1
```

A CI job should name a version in place of `latest/download`, such as `download/v1.2.0`, so a release never changes what it runs.

To rename a group, give its path. The new name can also be the full path with only the last part changed: `rename color.brand.primary color.brand.main`. A rename does not move a token to another group.

## Options

| Option            | What it does                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--file <path>`   | Renames the token this file defines, when several define the same path; the path is from the folder or from where you run it    |
| `--all`           | Renames it in every file that defines it, such as a light and a dark theme, or with `--file` in each place that file defines it |
| `--keep-alias`    | Keeps the old name as a deprecated alias, for code outside the folder                                                           |
| `--no-keep-alias` | Keeps no alias, when the folder's settings would                                                                                |
| `--dry-run`       | Shows each line that would change, and writes nothing                                                                           |
| `--json`          | Prints the result as JSON: `from`, `to`, `dryRun`, `changes`, `files`, `generated`                                              |
| `--cwd <folder>`  | Works in this folder instead of the current one                                                                                 |

## Which files it reads

Every JSON or `.tokens` file under the folder that holds tokens, less build output and `node_modules`. The folder's `.vscode/settings.json` changes that with `tokenAtlas.include` and `tokenAtlas.exclude`, and `tokenAtlas.deprecationWorkflow` turns the alias on, so the command and the editor agree. Links to other folders are not followed.

It also reads the packages `tokenAtlas.packages` names, and never writes to them. A name such as `--acme-color-brand` can be a package's token or your own `color.brand` behind a prefix, and the package's tokens settle which. Install them first; the command stops if one is missing.

A code file that says it was generated is left alone and named in the output. Run your export tool to update it.

## When it refuses

Nothing is written unless the whole rename can be done. It stops with a message and exit code 1 when:

- no token or group has that path, or only an installed package has it;
- the group already has the new name, or no token can have it;
- several files define the path, and neither `--file` nor `--all` is given;
- a file it has to change cannot be written.

With `--json` the reason is in `error`, and the files to choose from in `definedIn`. A wrong command line exits with 2.
