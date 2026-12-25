/** `token-atlas to-figma`: work out the files Figma's importer reads, then write or show them. */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"
import {
  chooseSets,
  describeFigmaExport,
  figmaExport,
  figmaInto,
} from "../core"
import type { FigmaArgs } from "./args"
import {
  inFolder,
  readSettings,
  readSource,
  readWorkspace,
  WorkspaceError,
} from "./workspace"

export function toFigma(args: FigmaArgs, root: string): string {
  const settings = readSettings(root)
  const folder = args.out ?? settings.figmaFolder
  const { sets, unused } = chooseSets(
    readWorkspace(root, settings),
    args.files.map(file => inFolder(file)),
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
