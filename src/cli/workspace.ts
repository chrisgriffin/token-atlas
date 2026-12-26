/**
 * The files under a folder, as the extension finds them in a workspace: the
 * same settings, defaults, content check and size cap, on Node's file system.
 */
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { parse, stripComments, type ParseError } from "jsonc-parser"
import { minimatch } from "minimatch"
import {
  classify,
  CODE_GLOB,
  DEFAULT_EXCLUDE,
  DEFAULT_GLOBS,
  MAX_SCAN_BYTES,
  packageEntry,
  type RenameFile,
} from "../core"

/** The folder cannot be worked on as it is. */
export class WorkspaceError extends Error {}

/** A file read: `uri` is its path in the folder, with `/` between parts. */
export interface SourceFile extends RenameFile {
  uri: string
  /** It started with a byte order mark, which `text` leaves out. */
  bom: boolean
}

export interface Settings {
  include: string[]
  exclude: string[]
  deprecationWorkflow: boolean
  packages: string[]
}

const BOM = "\uFEFF"
const SETTINGS = ".vscode/settings.json"

/** The `tokenAtlas` settings the folder keeps for its own editors. */
export function readSettings(root: string): Settings {
  let text = "{}"
  try {
    // Without the byte order mark some Windows tools start a file with.
    text = new TextDecoder().decode(readFileSync(join(root, SETTINGS)))
  } catch {
    /* none: the defaults */
  }
  const errors: ParseError[] = []
  // VS Code reads an empty or comment-only file as no settings.
  const settings = parse(text, errors, { allowTrailingComma: true })
  if (!stripComments(text).trim()) errors.length = 0
  // Guessing here could rename in files the folder keeps out.
  if (errors.length) throw new WorkspaceError(`${SETTINGS} is not valid JSON.`)
  const list = (key: string): string[] | undefined => {
    const value: unknown = settings?.[`tokenAtlas.${key}`]
    return Array.isArray(value) ? value.map(String) : undefined
  }
  const include = list("include")
  return {
    include: include?.length ? include : DEFAULT_GLOBS,
    exclude: list("exclude") ?? DEFAULT_EXCLUDE,
    packages: list("packages") ?? [],
    deprecationWorkflow: settings?.["tokenAtlas.deprecationWorkflow"] === true,
  }
}

export interface Workspace {
  tokens: SourceFile[]
  resolvers: SourceFile[]
  code: SourceFile[]
  /** Token files of the packages `tokenAtlas.packages` names: read, never written. */
  packages: SourceFile[]
}

/** Every token file, resolver and code file under `root`, in path order. */
export function readWorkspace(root: string, settings: Settings): Workspace {
  const out: Workspace = { tokens: [], resolvers: [], code: [], packages: [] }
  // An install is never the folder's own, whatever tokenAtlas.exclude replaced.
  const exclude = [...settings.exclude, INSTALLED]
  const all = filesUnder(root, exclude, false)
  const nested = all
    .filter(p => p.endsWith("/package.json"))
    .map(p => join(root, dirname(p)))
  for (const uri of all) {
    if (excluded(exclude, uri, false)) continue
    const isCode = matches(uri, CODE_GLOB)
    if (!isCode && !settings.include.some(glob => matches(uri, glob))) continue
    const file = readSource(root, uri)
    if (!file) continue
    if (isCode) out.code.push(file)
    const kind = isCode ? undefined : classify(uri, file.text)
    if (kind === "tokens") out.tokens.push(file)
    else if (kind === "resolver") out.resolvers.push(file)
  }
  for (const entry of settings.packages)
    for (const uri of packageFiles(root, entry, nested)) {
      const file = readSource(root, uri)
      if (file && classify(uri, file.text) === "tokens") out.packages.push(file)
    }
  return out
}

/**
 * A listed package's files, by the same search as the extension's: from `root`
 * up, then beside each `package.json` under it, first found wins.
 */
function packageFiles(root: string, entry: string, nested: string[]): string[] {
  const wanted = packageEntry(entry)
  const bases = [resolve(root)]
  while (dirname(bases.at(-1)!) !== bases.at(-1))
    bases.push(dirname(bases.at(-1)!))
  const home =
    wanted &&
    [...bases, ...nested]
      .map(base => join(base, "node_modules", wanted.name))
      .find(folder => existsSync(folder))
  const target = home && join(home, wanted.inside)
  if (!target || !existsSync(target))
    throw new WorkspaceError(
      `"${entry}" from tokenAtlas.packages is not in node_modules. Install it first: without it, a rename could change one of its names by mistake.`,
    )
  const files = statSync(target).isFile()
    ? [target]
    : filesUnder(target, [INSTALLED, "**/package.json"])
        .filter(p => /\.(json|tokens)$/.test(p))
        .map(p => join(target, p))
  return files.map(p => relative(root, p).split(sep).join("/"))
}

/**
 * `path` from `root` with `/` between parts, or undefined when it is not there:
 * by the names on disk, which a disk that ignores letter case lets it differ from.
 */
export function pathOnDisk(root: string, path: string): string | undefined {
  try {
    return relative(realpathSync.native(root), realpathSync.native(path))
      .split(sep)
      .join("/")
  } catch {
    return undefined
  }
}

/** Write each file's new text, once every one of them can be written. */
export function writeFiles(root: string, files: Map<SourceFile, string>): void {
  for (const { uri } of files.keys()) {
    try {
      accessSync(join(root, uri), constants.W_OK)
    } catch {
      throw new WorkspaceError(`${uri} cannot be written.`)
    }
  }
  for (const [{ uri, bom }, text] of files)
    writeFileSync(join(root, uri), (bom ? BOM : "") + text)
}

const INSTALLED = "**/node_modules/**"

const matches = (path: string, glob: string) =>
  minimatch(path, glob, { dot: true })

const excluded = (exclude: string[], path: string, folder: boolean) =>
  exclude.some(
    glob =>
      matches(path, glob) ||
      (folder && glob.endsWith("/**") && matches(`${path}/_`, glob)),
  )

/**
 * Paths under `root`, links not followed, leaving a folder `exclude` covers
 * unread; with `skipFiles` false, a file it covers is still listed.
 */
function filesUnder(
  root: string,
  exclude: string[],
  skipFiles = true,
): string[] {
  const walk = (folder: string): string[] =>
    readdirSync(join(root, folder), { withFileTypes: true }).flatMap(entry => {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory())
        return excluded(exclude, path, true) ? [] : walk(path)
      if (skipFiles && excluded(exclude, path, false)) return []
      return entry.isFile() ? [path] : []
    })
  try {
    return walk("").sort()
  } catch (err) {
    throw new WorkspaceError((err as Error).message)
  }
}

/** A file's text; undefined when it is over the size cap, unreadable or not UTF-8. */
function readSource(root: string, uri: string): SourceFile | undefined {
  try {
    const path = join(root, uri)
    if (statSync(path).size > MAX_SCAN_BYTES) return undefined
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(readFileSync(path))
    const bom = text.startsWith(BOM)
    return { uri, text: bom ? text.slice(1) : text, bom }
  } catch {
    return undefined
  }
}
