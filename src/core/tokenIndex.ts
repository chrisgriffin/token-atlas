/**
 * The index of every token in a set of files: which file's token a path means
 * where several define it, and each token's value with its aliases followed
 * across files. The host builds it from the workspace's active set, the
 * `token-atlas` command from a folder; `U` is how each names a file.
 */
import { expandExtends, hasExtends } from "./extends"
import {
  indexTokens,
  resolveTokens,
  scopedLookup,
  type Lookup,
} from "./resolve"
import type { TokenDocumentModel, TokenNode } from "./types"

/** A file's name, as a URI or a path: the same file has the same string. */
export type FileId = { toString(): string }

export interface TokenIndexEntry<U> {
  token: TokenNode
  uri: U
  /**
   * Where the token's source sits in `uri` when it is not the whole file: a
   * fragment, or tokens inline in a resolver. Its key is at `[...base, ...path]`.
   */
  base?: Array<string | number>
}

export type TokenIndex<U> = Map<string, TokenIndexEntry<U>>

/** One file, or part of one, the index is built from. */
interface IndexSource<U> {
  /** Freshly parsed: the index expands and resolves it in place. */
  model: TokenDocumentModel
  uri: U
  /** What names the file to a person. */
  label: string
  base?: Array<string | number>
  /** The top-level groups that contribute, when not all of them do: a theme's
   *  sets, where one it leaves out defines nothing for any other file. */
  groups?: string[]
  /** Which of the file's own keys satisfy a reference written in it. */
  scope?: (key: string) => boolean
  /** One of a resolver resolution's sources, which are one set of tokens
   *  however many files they came from: the winner of a path is the only answer. */
  merged?: boolean
}

/**
 * Index `sources`, first file first: whichever comes first wins a path.
 */
export function buildTokenIndex<U extends FileId>(
  sources: IndexSource<U>[],
): TokenIndex<U> {
  const map: TokenIndex<U> = new Map()
  sourcesOf.set(map, sources)
  for (const { model, uri, label, base, groups } of sources) {
    expandExtends(model.root)
    for (const [key, token] of indexTokens(model)) {
      if (map.has(key) || (groups && !groups.includes(token.path[0]))) continue
      token.sourceFile = label
      map.set(key, { token, uri, base })
    }
  }
  resolveAcrossFiles(map, sources)
  return map
}

/** The files each index was built from, whichever of them won a path. */
const sourcesOf = new WeakMap<object, IndexSource<FileId>[]>()

/** Every token at `key` in the files `index` was built from, resolved as its
 *  own file resolves it. The index itself holds the first only. */
export function definitionsOf<U extends FileId>(
  index: TokenIndex<U>,
  key: string,
): TokenIndexEntry<U>[] {
  const sources = (sourcesOf.get(index) ?? []) as IndexSource<U>[]
  return sources.flatMap(({ model, uri, groups }) => {
    const token = indexTokens(model).get(key)
    return token && (!groups || groups.includes(token.path[0]))
      ? [{ token, uri }]
      : []
  })
}

/** `token` as the value it resolves to, with no reference left to follow. */
const settled = (token: TokenNode): TokenNode | undefined =>
  token.resolvedValue === undefined
    ? undefined
    : {
        ...token,
        value: token.resolvedValue,
        type: token.resolvedType,
        isAlias: false,
        reference: undefined,
      }

/** The tokens of `index` that have a value, each as its own files give it. */
export function settledTokens<U>(index: TokenIndex<U>): Map<string, TokenNode> {
  return new Map(
    [...index].flatMap(([key, { token }]) => {
      const value = settled(token)
      return value ? [[key, value]] : []
    }),
  )
}

/**
 * Give every indexed token its value, once every file is in: an alias into
 * another file is followed there. A file's own tokens come first (invariant
 * 4), in the groups the active theme leaves on. A resolver resolution is one
 * flattened set instead, so there the winner of a path is the only answer.
 */
function resolveAcrossFiles<U extends FileId>(
  map: TokenIndex<U>,
  sources: IndexSource<U>[],
): void {
  extendAcrossFiles(
    map,
    sources.filter(s => hasExtends(s.model.root)),
  )
  const external = new Map([...map].map(([key, hit]) => [key, hit.token]))
  // Each token resolves in its own file's scope, so a hop into another file
  // takes that token's own value rather than re-reading the chain from here.
  const lookupOf = new Map<TokenNode, Lookup>()
  const resolving = new Set<TokenNode>()
  const done = new Set<TokenNode>()
  const ensure = (token: TokenNode) => {
    if (done.has(token) || resolving.has(token)) return
    resolving.add(token)
    resolveTokens([token], lookupOf.get(token)!)
    resolving.delete(token)
    done.add(token)
  }
  const resolvedAs = (token: TokenNode | undefined) => {
    if (!token || !lookupOf.has(token)) return token
    if (resolving.has(token)) return undefined // a cycle across files
    ensure(token)
    return settled(token)
  }
  for (const { model, scope, merged } of sources) {
    if (merged) continue
    const own = indexTokens(model)
    const local = scopedLookup(own, undefined, scope)
    const lookup: Lookup = key => local(key) ?? resolvedAs(external.get(key))
    for (const token of own.values()) lookupOf.set(token, lookup)
  }
  for (const token of lookupOf.keys()) ensure(token)
  for (const { model, merged } of sources)
    if (merged)
      resolveTokens(indexTokens(model).values(), key =>
        resolvedAs(external.get(key)),
      )
}

/**
 * A group extending one in another file (`$extends`) only fills in once that
 * file is indexed, so each such file is expanded again against the rest of the
 * index, round after round while that adds tokens: a chain across several
 * files fills in whatever order they were scanned in.
 */
function extendAcrossFiles<U extends FileId>(
  map: TokenIndex<U>,
  files: IndexSource<U>[],
): void {
  for (let round = 0; round < files.length; round++) {
    let added = false
    for (const f of files) {
      const external = new Map<string, TokenNode>()
      for (const [key, hit] of map)
        if (String(hit.uri) !== String(f.uri)) external.set(key, hit.token)
      expandExtends(f.model.root, external)
      for (const [key, token] of indexTokens(f.model)) {
        if (!token.inheritedFrom) continue
        // Expanding again replaced this file's earlier copies: index the new one.
        const hit = map.get(key)
        if (hit?.token.inheritedFrom && hit.token.sourceFile === f.label) {
          token.sourceFile = f.label
          hit.token = token
          continue
        }
        if (hit) continue
        if (f.groups && !f.groups.includes(token.path[0])) continue
        token.sourceFile = f.label
        map.set(key, { token, uri: f.uri, base: f.base })
        added = true
      }
    }
    if (!added) break
  }
}
