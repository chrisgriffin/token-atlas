/** The `token-atlas` command: read the command line, then hand it to its command. */
import { resolve } from "node:path"
import { RefusedEditError, ThemeSetError } from "../core"
import { readArgs, USAGE, UsageError } from "./args"
import { fromFigmaFiles, toFigma } from "./figma"
import { rename, Refusal } from "./rename"
import { WorkspaceError } from "./workspace"

type Print = (text: string) => void

/** Run the command line `argv` and return its exit code. */
export function run(
  argv: string[],
  cwd: string,
  print: Print,
  complain: Print,
): number {
  let args: ReturnType<typeof readArgs>
  try {
    args = readArgs(argv)
  } catch (err) {
    complain(`${(err as UsageError).message}\n\n${USAGE}`)
    return 2
  }
  if (args === "help") print(USAGE)
  else if (args === "version") print(`${process.env.TOKEN_ATLAS_VERSION}\n`)
  else {
    const root = resolve(cwd, args.cwd ?? ".")
    try {
      if (args.command === "rename") print(rename(args, root))
      else if (args.command === "to-figma") print(toFigma(args, root))
      else print(fromFigmaFiles(args, root))
    } catch (err) {
      return refused(err, args.json, print, complain)
    }
  }
  return 0
}

/** Say why nothing was done; anything but a refusal is a defect, and thrown on. */
function refused(
  err: unknown,
  json: boolean,
  print: Print,
  complain: Print,
): number {
  if (
    !(err instanceof Refusal) &&
    !(err instanceof WorkspaceError) &&
    !(err instanceof RefusedEditError) &&
    !(err instanceof ThemeSetError)
  )
    throw err
  const definedIn = err instanceof Refusal ? err.definedIn : undefined
  if (json)
    print(`${JSON.stringify({ error: err.message, definedIn }, null, 2)}\n`)
  else
    complain(
      [`${err.message}\n`, ...(definedIn ?? []).map(f => `  ${f}\n`)].join(""),
    )
  return 1
}
