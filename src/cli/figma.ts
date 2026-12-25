/**
 * `token-atlas to-figma`: work out the files Figma's importer reads, then write
 * or show them. `from-figma`: show what changed in Figma's export, then write it
 * when asked.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"
import {
  chooseSets,
  describeFigmaExport,
  describeFigmaReturn,
  editsByFile,
  figmaExport,
  figmaInto,
  fromFigma,
  isInstalled,
  type ThemeFile,
} from "../core"
import { applyEdits } from "jsonc-parser"
import type { FigmaArgs, FromFigmaArgs } from "./args"
import { changedLines } from "./lines"
import {
  inFolder,
  readSettings,
  readSource,
  readWorkspace,
  WorkspaceError,
  writeFiles,
  type SourceFile,
} from "./workspace"

export function toFigma(args: FigmaArgs, root: string): string {
  const settings = readSettings(root)
  const folder = args.out ?? settings.figmaFolder
  const { sets, unused } = chooseSets(
    readWorkspace(root, settings),
    args.files.map(inFolder),
    path => readSource(root, path)?.text,
  )
  const target = resolve(root, folder)
  const result = figmaInto(
    figmaExport(sets, settings.rootFontSize),
    folder,
    onDisk(() => tokenFilesIn(target)),
    unused,
  )
  if (!args.dryRun)
    onDisk(() => {
      mkdirSync(target, { recursive: true })
      for (const { name, text } of result.files)
        writeFileSync(join(target, name), text)
    })
  if (!args.json) return describeFigmaExport(result, folder, args.dryRun)
  const { files, ...rest } = result
  return `${JSON.stringify(
    {
      dryRun: args.dryRun,
      files: files.map(f => ({ theme: f.theme, file: `${folder}/${f.name}` })),
      ...rest,
    },
    null,
    2,
  )}\n`
}

export function fromFigmaFiles(args: FromFigmaArgs, root: string): string {
  const settings = readSettings(root)
  const workspace = readWorkspace(root, settings)
  const read = new Map<string, SourceFile | undefined>(
    [...workspace.tokens, ...workspace.resolvers].map(f => [f.uri, f]),
  )
  const file = (path: string) => {
    if (!read.has(path)) read.set(path, readSource(root, path))
    return read.get(path)
  }
  const { sets } = chooseSets(
    workspace,
    args.tokens.map(inFolder),
    path => file(path)?.text,
  )
  const result = fromFigma(
    args.exports.flatMap(path => exported(root, path)),
    sets,
    path => (isInstalled(`/${path}`) ? undefined : file(path)),
    settings.rootFontSize,
  )
  const edits = editsByFile(result)
  const { changes, skipped, notes } = result
  if (args.write)
    writeFiles(
      root,
      new Map([...edits].map(([f, list]) => [f, applyEdits(f.text, list)])),
    )
  if (args.json) {
    const files = [...edits.keys()].map(f => f.uri)
    return `${JSON.stringify({ written: args.write, files, changes, skipped, notes }, null, 2)}\n`
  }
  return [
    describeFigmaReturn(result, args.write),
    ...(args.write || !edits.size
      ? []
      : [
          changedLines(edits),
          "\nNothing is written yet. Run it again with --write to write these changes.\n",
        ]),
  ].join("")
}

/** The file Figma exported at `path`, or each one in the folder there. */
function exported(root: string, path: string): ThemeFile[] {
  const at = resolve(root, path)
  return onDisk(() => {
    if (!statSync(at).isDirectory())
      return [{ uri: path, text: readFileSync(at, "utf8") }]
    const names = readdirSync(at, { recursive: true, encoding: "utf8" })
      .filter(name => name.endsWith(".json"))
      .sort()
    if (!names.length) throw new Error(`There is no .json file in ${path}.`)
    return names.map(name => ({
      uri: `${path}/${name}`,
      text: readFileSync(join(at, name), "utf8"),
    }))
  })
}

/** The text of each `.tokens.json` file already in `folder`. */
function tokenFilesIn(folder: string): Map<string, string> {
  if (!existsSync(folder)) return new Map()
  return new Map(
    readdirSync(folder, { withFileTypes: true })
      .filter(e => e.name.endsWith(".tokens.json") && !e.isDirectory())
      .map(e => [e.name, readFileSync(join(folder, e.name), "utf8")]),
  )
}

/** What `work` returns; what the file system refuses, as a refusal. */
function onDisk<T>(work: () => T): T {
  try {
    return work()
  } catch (err) {
    throw new WorkspaceError((err as Error).message)
  }
}
