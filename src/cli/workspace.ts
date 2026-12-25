/**
 * The files under a folder, as the extension finds them in a workspace: the
 * same settings, defaults, content check and size cap, on Node's file system.
 */
import {
  accessSync,
  constants,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { createScanner, parse, SyntaxKind, type ParseError } from "jsonc-parser"
import { minimatch } from "minimatch"
import {
  classify,
  CODE_GLOB,
  DEFAULT_EXCLUDE,
  DEFAULT_GLOBS,
  MAX_SCAN_BYTES,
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
}

const BOM = "\uFEFF"
const SETTINGS = ".vscode/settings.json"

/** The `tokenAtlas` settings the folder keeps for its own editors. */
export function readSettings(root: string): Settings {
  let text = "{}"
  try {
    text = readFileSync(join(root, SETTINGS), "utf8")
  } catch {
    /* none: the defaults */
  }
  const errors: ParseError[] = []
  // VS Code reads an empty or comment-only file as no settings.
  const settings = parse(text, errors, { allowTrailingComma: true })
  if (settings === undefined && onlyComments(text)) errors.length = 0
  // Guessing here could rename in files the folder keeps out.
  if (errors.length) throw new WorkspaceError(`${SETTINGS} is not valid JSON.`)
  const globs = (key: string): string[] | undefined => {
    const value: unknown = settings?.[`tokenAtlas.${key}`]
    return Array.isArray(value) ? value.map(String) : undefined
  }
  const include = globs("include")
  return {
    include: include?.length ? include : DEFAULT_GLOBS,
    exclude: globs("exclude") ?? DEFAULT_EXCLUDE,
    deprecationWorkflow: settings?.["tokenAtlas.deprecationWorkflow"] === true,
  }
}

/** True when the text holds no JSON at all, only whitespace and comments. */
function onlyComments(text: string): boolean {
  const scanner = createScanner(text, false)
  for (let kind = scanner.scan(); ; kind = scanner.scan()) {
    if (kind === SyntaxKind.EOF) return true
    if (
      kind !== SyntaxKind.Trivia &&
      kind !== SyntaxKind.LineBreakTrivia &&
      kind !== SyntaxKind.LineCommentTrivia &&
      kind !== SyntaxKind.BlockCommentTrivia
    )
      return false
  }
}

export interface Workspace {
  tokens: SourceFile[]
  resolvers: SourceFile[]
  code: SourceFile[]
}

/** Every token file, resolver and code file under `root`, in path order. */
export function readWorkspace(root: string, settings: Settings): Workspace {
  const out: Workspace = { tokens: [], resolvers: [], code: [] }
  for (const uri of filesUnder(root, settings.exclude)) {
    const isCode = matches(uri, CODE_GLOB)
    if (!isCode && !settings.include.some(glob => matches(uri, glob))) continue
    const file = readSource(root, uri)
    if (!file) continue
    if (isCode) out.code.push(file)
    const kind = isCode ? undefined : classify(uri, file.text)
    if (kind === "tokens") out.tokens.push(file)
    else if (kind === "resolver") out.resolvers.push(file)
  }
  return out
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

const matches = (path: string, glob: string) =>
  minimatch(path, glob, { dot: true })

/** Paths under `root`, links not followed, leaving a folder `exclude` covers unread. */
function filesUnder(root: string, exclude: string[]): string[] {
  const excluded = (path: string, folder: boolean) =>
    exclude.some(
      glob =>
        matches(path, glob) ||
        (folder && glob.endsWith("/**") && matches(`${path}/_`, glob)),
    )
  const walk = (folder: string): string[] =>
    readdirSync(join(root, folder), { withFileTypes: true }).flatMap(entry => {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (excluded(path, entry.isDirectory())) return []
      if (entry.isDirectory()) return walk(path)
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
