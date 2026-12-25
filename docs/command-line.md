# The token-atlas command

`token-atlas` does in a terminal, a script or a CI job what the [Token Atlas](https://github.com/chrisgriffin/token-atlas) extension does in VS Code, for three jobs: [renaming a token](#rename-a-token), [writing files for Figma](#write-files-for-figma) and [bringing changes back from it](#bring-changes-back-from-figma).

It needs Node 20.17 or newer. Each [release](https://github.com/chrisgriffin/token-atlas/releases) carries it as one file with no dependencies. A CI job should name a version in place of `latest/download`, such as `download/v1.2.0`, so a release never changes what it runs.

It reads every JSON or `.tokens` file under the folder that holds tokens, less build output and `node_modules`. The folder's `.vscode/settings.json` changes that with `tokenAtlas.include` and `tokenAtlas.exclude`, so the command and the editor agree. Links to other folders are not followed. It also reads the packages `tokenAtlas.packages` names, never writes to them, and stops if one is not installed.

Every job takes these options:

| Option           | What it does                                              |
| ---------------- | --------------------------------------------------------- |
| `--dry-run`      | Shows what would change or be written, and writes nothing |
| `--json`         | Prints the result as JSON                                 |
| `--cwd <folder>` | Works in this folder instead of the current one           |

The exit code is 0 when the job is done, 1 when it is refused with nothing written, and 2 when the command line is wrong. With `--json` a refusal's reason is in `error`.

## Rename a token

`token-atlas rename` renames a design token in a terminal, a script or a CI job: its key, every reference to it in [DTCG](https://www.designtokens.org/tr/2025.10/format/) token files and resolvers, and its exported names in CSS, Sass, Less, JS, TS, HTML, Vue, Svelte and Astro. It makes the edits that F2 makes in the editor, and changes no other byte.

```bash
npx --yes https://github.com/chrisgriffin/token-atlas/releases/latest/download/token-atlas-cli.tgz rename color.brand.primary main
```

```
Renamed color.brand.primary to color.brand.main: 4 changes in 3 files.
  tokens/color.json     1
  tokens/semantic.json  2
  src/app.css           1
```

To rename a group, give its path. The new name can also be the full path with only the last part changed: `rename color.brand.primary color.brand.main`. A rename does not move a token to another group.

| Option            | What it does                                                               |
| ----------------- | -------------------------------------------------------------------------- |
| `--file <path>`   | Renames the token this file defines, when several define the same path     |
| `--all`           | Renames it in every file that defines it, such as a light and a dark theme |
| `--keep-alias`    | Keeps the old name as a deprecated alias, for code outside the folder      |
| `--no-keep-alias` | Keeps no alias, when the folder's settings would                           |

`tokenAtlas.deprecationWorkflow` in the folder's settings turns the alias on without the option. With `--json` the result is `from`, `to`, `dryRun`, `changes`, `files` and `generated`.

A code file that says it was generated is left alone and named in the output. Run your export tool to update it. A name such as `--acme-color-brand` can be a package's token or your own `color.brand` behind a prefix; the tokens of the packages in `tokenAtlas.packages` settle which.

Nothing is written unless the whole rename can be done. It is refused when:

- no token or group has that path, or only an installed package has it;
- the group already has the new name, or no token can have it;
- several files define the path, and neither `--file` nor `--all` is given (`--json` lists the files in `definedIn`);
- a file it has to change cannot be written.

## Write files for Figma

```bash
npx --yes https://github.com/chrisgriffin/token-atlas/releases/latest/download/token-atlas-cli.tgz to-figma
```

```
Wrote 2 files for Figma, with 134 variables in each:
  dist/figma/light.tokens.json
  dist/figma/dark.tokens.json

Left out, 1 token:
  easing.standard  Figma has no variable of type cubicBezier

Written with a difference, 1 token:
  font-family.sans  the first of its 3 fonts, Inter
```

Name token files or a resolver after `to-figma` to write from those only. `--out <folder>` writes somewhere other than `dist/figma`, as `tokenAtlas.figmaFolder` does for every run.

What makes a theme, what each type becomes and how to bring the files in: [Tokens in Figma](https://github.com/chrisgriffin/token-atlas/blob/develop/docs/figma.md).

## Bring changes back from Figma

```bash
npx --yes https://github.com/chrisgriffin/token-atlas/releases/latest/download/token-atlas-cli.tgz from-figma ~/Downloads/Tokens
```

```
Changed in Figma, 2 tokens:
  space.4          16px → 18px
  color.bg.canvas  {color.neutral.950} → {color.neutral.900} in dark

Not brought back, 1 token:
  color.brand-new  no token file has it

tokens/space.json:34
-         "value": 16,
+         "value": 18,

tokens/color.json:10
-             "dark": "{color.neutral.950}"
+             "dark": "{color.neutral.900}"

Nothing is written yet. Run it again with --write to write these changes.
```

Give it the files Figma exported, or a folder of them. `--write` writes the changes. If you named files for `to-figma`, name the same ones here, each with `--tokens <file>`. With `--json` the result is `written`, `files`, `changes`, `skipped` and `notes`.
