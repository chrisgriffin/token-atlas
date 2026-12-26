/** The command line of `token-atlas`, read into what to do. */
import { parseArgs } from "node:util"

export const USAGE = `Usage: token-atlas rename <token> <new name> [options]

Renames a design token or a group in every token file and resolver under a
folder, and its exported names in stylesheets, scripts, HTML, Vue, Svelte and
Astro files.

  <token>      its path, such as color.brand.primary
  <new name>   its new name, or its path with only the last part changed

Options:
  --file <path>       rename the token this file defines, when several do;
                      the path is from the folder or from where you run it
  --all               rename it in every file that defines it, or with
                      --file in every place that file defines it
  --keep-alias        keep the old name as a deprecated alias of the new one
  --no-keep-alias     keep no alias, whatever tokenAtlas.deprecationWorkflow says
  --dry-run           show each line that would change, and write nothing
  --json              print the result as JSON
  --cwd <folder>      the folder to work in (default: the current one)
  --version           print the version
  --help              print this

It reads tokenAtlas.include, exclude, packages and deprecationWorkflow from the
folder's .vscode/settings.json.
Exit code: 0 done, 1 the rename was refused, 2 the command line is wrong.
`

/** The command line itself is wrong, whatever the files hold. */
export class UsageError extends Error {}

export interface RenameArgs {
  path: string[]
  newName: string
  file?: string
  all: boolean
  /** Undefined: as the folder's settings say. */
  keepAlias?: boolean
  dryRun: boolean
  json: boolean
  cwd?: string
}

export function readArgs(argv: string[]): "help" | "version" | RenameArgs {
  const { values, positionals } = parse(argv)
  if (values.help) return "help"
  if (values.version) return "version"
  const [command, token, name, ...extra] = positionals
  if (command !== "rename")
    throw new UsageError(
      command ? `There is no "${command}" command.` : "Name a command.",
    )
  if (!token || name === undefined || extra.length)
    throw new UsageError("rename takes a token and its new name.")
  const path = token.split(".")
  const parent = path.slice(0, -1).join(".") + "."
  // No name holds a dot, so one that does is a path.
  const isPath = path.length > 1 && name.startsWith(parent)
  const newName = isPath ? name.slice(parent.length) : name
  if (newName.includes("."))
    throw new UsageError(
      `A rename changes the last part of "${token}" only; "${name}" is in another group.`,
    )
  return {
    path,
    newName,
    file: values.file,
    all: values.all ?? false,
    keepAlias: values["keep-alias"],
    dryRun: values["dry-run"] ?? false,
    json: values.json ?? false,
    cwd: values.cwd,
  }
}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      allowNegative: true,
      options: {
        file: { type: "string" },
        all: { type: "boolean" },
        "keep-alias": { type: "boolean" },
        "dry-run": { type: "boolean" },
        json: { type: "boolean" },
        cwd: { type: "string" },
        version: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    })
  } catch (err) {
    throw new UsageError((err as Error).message)
  }
}
