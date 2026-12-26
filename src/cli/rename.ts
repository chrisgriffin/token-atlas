/** `token-atlas rename`: read the folder, work out every edit, then write or show them. */
import { applyEdits, type Edit } from "jsonc-parser"
import { relative, resolve } from "node:path"
import {
  buildTokenIndex,
  codeRenameEdits,
  inlineSources,
  isGeneratedCode,
  keysAt,
  PackageTokenError,
  RefusedEditError,
  parseTokens,
  renameEdits,
  scanIdentifiers,
  tokenMatcher,
  type Fragment,
  type RenameTarget,
} from "../core"
import { readArgs, USAGE, UsageError, type RenameArgs } from "./args"
import {
  pathOnDisk,
  readSettings,
  readWorkspace,
  WorkspaceError,
  writeFiles,
  type SourceFile,
  type Workspace,
} from "./workspace"

/** Why a rename was refused, and the files to choose from when that is why. */
class Refusal extends Error {
  constructor(
    message: string,
    readonly definedIn?: string[],
  ) {
    super(message)
  }
}

interface Result {
  from: string
  to: string
  dryRun: boolean
  changes: number
  files: { file: string; changes: number }[]
  /** Files with uses that say they were generated: the export tool rewrites them. */
  generated: string[]
}

/** Run the command line `argv` and return its exit code. */
export function run(
  argv: string[],
  cwd: string,
  print: (text: string) => void,
  complain: (text: string) => void,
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
  else return rename(args, resolve(cwd, args.cwd ?? "."), cwd, print, complain)
  return 0
}

function rename(
  args: RenameArgs,
  root: string,
  here: string,
  print: (text: string) => void,
  complain: (text: string) => void,
): number {
  try {
    const { result, edits } = plan(args, root, here)
    if (!args.dryRun)
      writeFiles(
        root,
        new Map([...edits].map(([f, list]) => [f, applyEdits(f.text, list)])),
      )
    print(
      args.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : describe(result) + (args.dryRun ? changedLines(edits) : ""),
    )
    return 0
  } catch (err) {
    if (
      !(err instanceof Refusal) &&
      !(err instanceof WorkspaceError) &&
      !(err instanceof RefusedEditError)
    )
      throw err
    const definedIn = err instanceof Refusal ? err.definedIn : undefined
    if (args.json)
      print(`${JSON.stringify({ error: err.message, definedIn }, null, 2)}\n`)
    else
      complain(
        [`${err.message}\n`, ...(definedIn ?? []).map(f => `  ${f}\n`)].join(
          "",
        ),
      )
    return 1
  }
}

function plan(
  args: RenameArgs,
  root: string,
  here: string,
): { result: Result; edits: Map<SourceFile, Edit[]> } {
  const settings = readSettings(root)
  const workspace = readWorkspace(root, settings)
  const targets = targetsOf(args, workspace, root, here)
  const { path, newName } = args
  const index = buildTokenIndex(
    [...workspace.tokens, ...workspace.packages].map(({ uri, text }) => ({
      uri,
      label: uri,
      model: parseTokens(text),
    })),
  )
  const edits = renameEdits(
    targets,
    path,
    newName,
    workspace.tokens,
    workspace.resolvers,
    (args.keepAlias ?? settings.deprecationWorkflow) ? index : undefined,
  )

  const from = path.join(".")
  const match = tokenMatcher(
    new Set([
      ...index.keys(),
      ...targets.flatMap(t => keysAt(t.scope.text, from)),
    ]),
  )
  const renamed = new Set(targets.flatMap(t => keysAt(t.scope.text, from)))
  const generated: string[] = []
  // A rename to the same name edits no key, so there is nothing to follow in code.
  for (const file of edits.size ? workspace.code : []) {
    const list = codeEdits(file, match, renamed, path.length - 1, newName)
    if (!list.length) continue
    if (isGeneratedCode(file.text)) generated.push(file.uri)
    else edits.set(file, list)
  }
  const files = [...edits].map(([file, list]) => ({
    file: file.uri,
    changes: list.length,
  }))
  return {
    edits,
    result: {
      from,
      to: [...path.slice(0, -1), newName].join("."),
      dryRun: args.dryRun,
      changes: files.reduce((n, f) => n + f.changes, 0),
      files,
      generated,
    },
  }
}

/**
 * The places that define the token and are renamed in: one, or each with `--all`.
 * `--file` is read from the folder or from where the command runs (`here`).
 */
function targetsOf(
  { path, file: chosen, all }: RenameArgs,
  { tokens, resolvers, packages }: Workspace,
  root: string,
  here: string,
): RenameTarget<SourceFile>[] {
  const key = path.join(".")
  const whole = ({ text }: SourceFile): Fragment[] => [
    { text, path: [], offset: 0 },
  ]
  const defining = (files: SourceFile[], scopes: typeof whole) =>
    files.flatMap(file =>
      scopes(file)
        .filter(scope => keysAt(scope.text, key).length)
        .map(scope => ({ file, scope })),
    )
  const defined = [
    ...defining(tokens, whole),
    ...defining(resolvers, f => inlineSources(f.text)),
  ]
  const names = [...new Set(defined.map(t => t.file.uri))]
  const [installed] = defining(packages, whole)
  if (!defined.length && installed)
    throw new PackageTokenError(key, installed.file.uri)
  if (!defined.length)
    throw new Refusal(
      `No token or group is named "${key}" in the ${count(tokens.length + resolvers.length, "token file")} found.`,
    )
  let targets = defined
  if (chosen !== undefined) {
    const named = (as: (path: string) => string | undefined) => {
      const wanted = [root, here].map(from => as(resolve(from, chosen)))
      return defined.filter(t => wanted.includes(t.file.uri))
    }
    targets = named(path => relative(root, path).replace(/\\/g, "/"))
    // By another name the disk opens it by: other letter case, or a link.
    if (!targets.length) targets = named(path => pathOnDisk(root, path))
  }
  if (!targets.length)
    throw new Refusal(`${chosen} does not define "${key}". These do:`, names)
  const inTargets = [...new Set(targets.map(t => t.file.uri))]
  if (targets.length > 1 && !all)
    throw new Refusal(
      inTargets.length > 1
        ? `"${key}" is defined in ${inTargets.length} files. Pass --file with one of them, or --all to rename it in each:`
        : `"${key}" is defined more than once in one file. Pass --all to rename it in each place:`,
      inTargets,
    )
  return targets
}

/** One code file's edits, by offset. */
function codeEdits(
  { uri, text }: SourceFile,
  match: (identifier: string) => string | undefined,
  renamed: ReadonlySet<string>,
  depth: number,
  newName: string,
): Edit[] {
  // A stylesheet's extension is its language id (css, scss, sass, less).
  const scan = scanIdentifiers(text, uri.slice(uri.lastIndexOf(".") + 1))
  const found = codeRenameEdits(scan, match, renamed, depth, newName)
  const starts = lineStarts(text)
  return found.map(({ line, character, length, content }) => ({
    offset: starts[line] + character,
    length,
    content,
  }))
}

function lineStarts(text: string): number[] {
  return [0, ...[...text.matchAll(/\n/g)].map(m => m.index + 1)]
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`

function describe(r: Result): string {
  if (!r.changes) return `${r.from} already has that name. Nothing changed.\n`
  const width = Math.max(...r.files.map(f => f.file.length))
  return [
    `${r.dryRun ? "Would rename" : "Renamed"} ${r.from} to ${r.to}: ${count(r.changes, "change")} in ${count(r.files.length, "file")}.`,
    ...r.files.map(f => `  ${f.file.padEnd(width)}  ${f.changes}`),
    ...(r.generated.length
      ? [
          "Left alone, since each says it was generated. Run your export tool to update:",
          ...r.generated.map(f => `  ${f}`),
        ]
      : []),
    "",
  ].join("\n")
}

/** Every line the edits touch, as it is and as it would be. */
function changedLines(edits: Map<SourceFile, Edit[]>): string {
  const out: string[] = []
  for (const [{ uri, text }, list] of edits) {
    const starts = lineStarts(text)
    const lineAt = (offset: number) =>
      starts.filter(s => s <= offset).length - 1
    const blocks: { first: number; last: number; edits: Edit[] }[] = []
    for (const e of [...list].sort((a, b) => a.offset - b.offset)) {
      const [first, last] = [lineAt(e.offset), lineAt(e.offset + e.length)]
      const open = blocks.at(-1)
      if (open && first <= open.last) {
        open.last = Math.max(open.last, last)
        open.edits.push(e)
      } else blocks.push({ first, last, edits: [e] })
    }
    for (const { first, last, edits: inside } of blocks) {
      const base = starts[first]
      const before = text.slice(base, starts[last + 1]).trimEnd()
      const after = applyEdits(
        before,
        inside.map(e => ({ ...e, offset: e.offset - base })),
      )
      const lines = (sign: string, block: string) =>
        block.split(/\r?\n/).map(line => `${sign} ${line}`)
      out.push(
        "",
        `${uri}:${first + 1}`,
        ...lines("-", before),
        ...lines("+", after),
      )
    }
  }
  return out.map(line => `${line}\n`).join("")
}
