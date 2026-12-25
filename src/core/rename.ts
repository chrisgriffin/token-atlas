/**
 * What renaming a token or group changes in a set of files. The extension's F2
 * and the `token-atlas rename` command both read their files, ask here, and
 * write the answer, so the two make the same edits.
 */
import { renameInIdentifier, type IdentifierOccurrence } from "./exportNames"
import { parseTokens } from "./parse"
import { indexTokens } from "./resolve"
import { inlineSources, type Fragment } from "./resolver"
import {
  computeAliasRenameEdits,
  computeReferenceRenameEdits,
  computeRenameEdits,
  computeReplacementRenameEdits,
  RefusedEditError,
  type Edit,
} from "./serialize"
import type { FileId, TokenIndex } from "./tokenIndex"

export interface RenameFile {
  uri: FileId
  text: string
}

/** A place that defines the renamed path: a whole token file, or one inline source of a resolver. */
export interface RenameTarget<F> {
  file: F
  scope: Fragment
}

/** The token is an installed package's own: the next install would undo a rename. */
export class PackageTokenError extends RefusedEditError {
  constructor(key: string, file: string) {
    super(
      `"${key}" is defined in an installed package, ${file}, so it cannot be renamed here.`,
    )
    this.name = "PackageTokenError"
  }
}

/** The token at `key` in `text`, or every token under it when it is a group. */
export function keysAt(text: string, key: string): string[] {
  return [...indexTokens(parseTokens(text)).keys()].filter(
    k => k === key || k.startsWith(key + "."),
  )
}

/**
 * The edits, file by file, that rename the node at `path` in each of `targets`
 * and every reference to it in `files` and in the inline sources of
 * `resolvers`. A file that defines the path and is not a target keeps its
 * references: they are to its own token. With `index`, the old name stays as a
 * deprecated alias, and a replacement is looked up in the file first, then
 * there. Throws InvalidNameError or NameTakenError, never half an answer.
 */
export function renameEdits<F extends RenameFile>(
  targets: RenameTarget<F>[],
  path: string[],
  newName: string,
  files: F[],
  resolvers: F[],
  index?: TokenIndex<FileId>,
): Map<F, Edit[]> {
  const oldKey = path.join(".")
  const newKey = [...path.slice(0, -1), newName].join(".")
  const out = new Map<F, Edit[]>()
  if (oldKey === newKey) return out
  const add = (file: F, base: number, edits: Edit[]) => {
    if (!edits.length) return
    const moved = edits.map(e => ({ ...e, offset: base + e.offset }))
    out.set(file, [...(out.get(file) ?? []), ...moved])
  }
  const outside = (file: F) => (key: string) => {
    const hit = index?.get(key)
    return hit && String(hit.uri) !== String(file.uri) ? hit.token : undefined
  }
  for (const { file, scope } of targets)
    add(
      file,
      scope.offset,
      index
        ? computeAliasRenameEdits(scope.text, path, newName, outside(file))
        : computeRenameEdits(scope.text, path, newName),
    )
  const use = (file: F, scope: Fragment) => {
    if (targets.some(t => t.file === file && t.scope.offset === scope.offset))
      return
    add(file, scope.offset, [
      ...computeReferenceRenameEdits(scope.text, oldKey, newKey),
      ...(index
        ? computeReplacementRenameEdits(
            scope.text,
            oldKey,
            newKey,
            outside(file),
          )
        : []),
    ])
  }
  for (const file of files) use(file, { text: file.text, path: [], offset: 0 })
  // Each inline source is its own scope, local-first like a file.
  for (const file of resolvers)
    for (const scope of inlineSources(file.text)) use(file, scope)
  return out
}

/** One edit in a code file, placed as an editor places it. */
export interface CodeEdit extends Omit<IdentifierOccurrence, "declaration"> {
  /** The identifier the edit is in, and where in it: what a stale scan is checked against. */
  identifier: string
  start: number
  content: string
}

/**
 * The edits in one code file, from its scan, that rename the segment at
 * `depth` of each token in `renamed`. `match` finds an identifier's token as
 * Find References does, so rename moves exactly what it lists, declarations
 * included: a hand-written file stays consistent.
 */
export function codeRenameEdits(
  scan: Map<string, IdentifierOccurrence[]>,
  match: (identifier: string) => string | undefined,
  renamed: ReadonlySet<string>,
  depth: number,
  newName: string,
): CodeEdit[] {
  return [...scan].flatMap(([identifier, occurrences]) => {
    const key = match(identifier)
    const r =
      key !== undefined && renamed.has(key)
        ? renameInIdentifier(identifier, key, depth, newName)
        : undefined
    if (!r) return []
    return occurrences.map(({ line, character }) => ({
      identifier,
      line,
      character: character + r.start,
      length: r.end - r.start,
      start: r.start,
      content: r.text,
    }))
  })
}
