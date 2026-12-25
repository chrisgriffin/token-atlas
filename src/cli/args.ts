/** The command line of `token-atlas`, read into what to do. */
import { parseArgs } from "node:util"
import { FIGMA_FOLDER } from "../core"

export const USAGE = `Usage:
  token-atlas rename <token> <new name> [options]
  token-atlas to-figma [file...] [options]

rename changes a design token or a group in every token file and resolver under
a folder, and its exported names in stylesheets, scripts, HTML, Vue, Svelte and
Astro files.

  <token>      its path, such as color.brand.primary
  <new name>   its new name, or its path with only the last part changed

  --file <path>       rename the token this file defines, when several do
  --all               rename it in every file that defines it
  --keep-alias        keep the old name as a deprecated alias of the new one
  --no-keep-alias     keep no alias, whatever tokenAtlas.deprecationWorkflow says

to-figma writes token files that Figma's own variable importer reads, one per
theme, and lists each token Figma cannot hold.

  [file...]    the token files to write from, or a resolver (default: the
               folder's resolver, else all its token files)

  --out <folder>      where to write (default: tokenAtlas.figmaFolder, else
                      ${FIGMA_FOLDER})

Both:
  --dry-run           show what would change or be written, and write nothing
  --json              print the result as JSON
  --cwd <folder>      the folder to work in (default: the current one)
  --version           print the version
  --help              print this

They read the tokenAtlas settings in the folder's .vscode/settings.json.
Exit code: 0 done, 1 refused with nothing written, 2 the command line is wrong.
`

/** The command line itself is wrong, whatever the files hold. */
export class UsageError extends Error {}

interface CommonArgs {
  dryRun: boolean
  json: boolean
  cwd?: string
}

export interface FigmaArgs extends CommonArgs {
  command: "to-figma"
  files: string[]
  out?: string
}

export interface RenameArgs extends CommonArgs {
  command: "rename"
  path: string[]
  newName: string
  file?: string
  all: boolean
  /** Undefined: as the folder's settings say. */
  keepAlias?: boolean
}

/** The options only one command has. */
const OWN = {
  rename: ["file", "all", "keep-alias"],
  "to-figma": ["out"],
}

export function readArgs(
  argv: string[],
): "help" | "version" | RenameArgs | FigmaArgs {
  const { values, positionals } = parse(argv)
  if (values.help) return "help"
  if (values.version) return "version"
  const [command, ...rest] = positionals
  if (command !== "rename" && command !== "to-figma")
    throw new UsageError(
      command ? `There is no "${command}" command.` : "Name a command.",
    )
  const other = OWN[command === "rename" ? "to-figma" : "rename"]
  const stray = other.find(option => option in values)
  if (stray) throw new UsageError(`${command} has no --${stray} option.`)
  const common = {
    dryRun: values["dry-run"] ?? false,
    json: values.json ?? false,
    cwd: values.cwd,
  }
  if (command === "to-figma")
    return { command, files: rest, out: values.out, ...common }
  const [token, name, ...extra] = rest
  if (!token || name === undefined || extra.length)
    throw new UsageError("rename takes a token and its new name.")
  if (values.file && values.all)
    throw new UsageError("Pass --file or --all, not both.")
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
    command,
    path,
    newName,
    file: values.file,
    all: values.all ?? false,
    keepAlias: values["keep-alias"],
    ...common,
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
        out: { type: "string" },
        version: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    })
  } catch (err) {
    throw new UsageError((err as Error).message)
  }
}
