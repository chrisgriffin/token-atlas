/** `token-atlas rename`: read the folder, work out every edit, then write or show them. */
import { applyEdits, type Edit } from "jsonc-parser"
import {
  buildTokenIndex,
  codeRenameEdits,
  inlineSources,
  isGeneratedCode,
  keysAt,
  PackageTokenError,
  parseTokens,
  renameEdits,
  scanIdentifiers,
  tokenMatcher,
  type Fragment,
  type RenameTarget,
} from "../core"
import type { RenameArgs } from "./args"
import { changedLines, lineStarts } from "./lines"
import {
  inFolder,
  readSettings,
  readWorkspace,
  writeFiles,
  type SourceFile,
  type Workspace,
} from "./workspace"

/** Why a rename was refused, and the files to choose from when that is why. */
export class Refusal extends Error {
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

/** Rename, and return what to print. */
export function rename(args: RenameArgs, root: string): string {
  const { result, edits } = plan(args, root)
  if (!args.dryRun)
    writeFiles(
      root,
      new Map([...edits].map(([f, list]) => [f, applyEdits(f.text, list)])),
    )
  return args.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : describe(result) + (args.dryRun ? changedLines(edits) : "")
}

function plan(
  args: RenameArgs,
  root: string,
): { result: Result; edits: Map<SourceFile, Edit[]> } {
  const settings = readSettings(root)
  const workspace = readWorkspace(root, settings)
  const targets = targetsOf(args, workspace)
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

/** The places that define the token and are renamed in: one, or each with `--all`. */
function targetsOf(
  { path, file: chosen, all }: RenameArgs,
  { tokens, resolvers, packages }: Workspace,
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
  const wanted = chosen && inFolder(chosen)
  const targets = wanted ? defined.filter(t => t.file.uri === wanted) : defined
  if (!targets.length)
    throw new Refusal(`${chosen} does not define "${key}". These do:`, names)
  if (targets.length > 1 && !all)
    throw new Refusal(
      names.length > 1
        ? `"${key}" is defined in ${names.length} files. Pass --file with one of them, or --all to rename it in each:`
        : `"${key}" is defined more than once in one file. Pass --all to rename it in each place:`,
      names,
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
