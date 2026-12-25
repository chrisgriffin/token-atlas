/**
 * The themes a set of token files makes, and each one's tokens: what `figma.ts`
 * writes a file for. A resolver says which files make each of its themes.
 * Without one, files that define the same tokens are alternatives, a theme
 * each, and every other file belongs to all of them.
 */
import { referencesOf } from "./inlineModes"
import { resolutionTokens, resolverFiles } from "./modes"
import { parseTokens } from "./parse"
import { indexTokens, type Lookup } from "./resolve"
import { parseResolver, resolutionCount, resolutions } from "./resolver"
import { buildTokenIndex } from "./tokenIndex"
import type { TokenDocumentModel, TokenNode } from "./types"

/** A file as read: `uri` is its path, with `/` between parts. */
export interface ThemeFile {
  uri: string
  text: string
}

export interface ThemeSet {
  name: string
  /** Its tokens by path, in the files' order. */
  tokens: Map<string, TokenNode>
  /** What a reference in one of them finds. */
  lookup: Lookup
  /** Set when it takes tokens it does not define from another theme's files. */
  filled?: { from: string; count: number }
}

/** These files make no themes, for the reason given. */
export class ThemeSetError extends Error {}

/** The name of the one theme of files that have no themes. */
export const DEFAULT_THEME = "default"

/** More than anyone brings into one Figma collection. */
const MAX_THEMES = 64

function parsed({ uri, text }: ThemeFile): TokenDocumentModel {
  const model = parseTokens(text)
  if (model.issues?.some(i => i.offset !== undefined))
    throw new ThemeSetError(`${uri} is not valid JSON.`)
  return model
}

/**
 * The themes `files` make. A token one of them points at that only `others`
 * define, such as an installed package, comes along.
 */
export function fileSets(
  files: ThemeFile[],
  others: ThemeFile[] = [],
): ThemeSet[] {
  const keys = new Map(files.map(f => [f, indexTokens(parsed(f))]))
  const axes = themeAxes(overlaps(files, keys))
  if (axes.length > 1)
    throw new ThemeSetError(
      `These files split into themes in more than one way: ${axes
        .map(axis => [...axis.keys()].join(", "))
        .join(
          "; ",
        )}. Name the files of one, or say how they combine in a resolver.`,
    )
  const [axis = new Map([[DEFAULT_THEME, files]])] = axes
  const alternatives = new Set([...axis.values()].flat())
  const shared = files.filter(f => !alternatives.has(f))
  const defines = (own: ThemeFile[]) =>
    new Set(own.flatMap(f => [...keys.get(f)!.keys()]))
  // The one theme that defines all the others do is what they override. With
  // two such, which one a third takes its missing tokens from is a guess.
  const all = defines([...alternatives]).size
  const complete = [...axis].filter(([, own]) => defines(own).size === all)
  const [base, baseFiles] = complete.length === 1 ? complete[0] : ["", []]

  return [...axis].map(([name, own]) => {
    const missing = all - defines(own).size
    const layers = missing ? baseFiles : []
    const sources = [...own, ...layers, ...shared]
    const tokens = tokensOf(files, sources, others)
    return {
      name,
      tokens,
      lookup: key => tokens.get(key),
      ...(layers.length ? { filled: { from: base, count: missing } } : {}),
    }
  })
}

/** `sources`' tokens, the first to define a path winning it, and every one they reach in `others`. */
function tokensOf(
  files: ThemeFile[],
  sources: ThemeFile[],
  others: ThemeFile[],
): Map<string, TokenNode> {
  const index = buildTokenIndex(
    [...sources, ...others].map(f => ({
      model: parsed(f),
      uri: f.uri,
      label: f.uri,
    })),
  )
  const order = new Map(files.map((f, i) => [f.uri, i]))
  const own = new Set(sources.map(f => f.uri))
  const tokens = new Map(
    [...index]
      .filter(([, hit]) => own.has(hit.uri))
      .sort(([, a], [, b]) => order.get(a.uri)! - order.get(b.uri)!)
      .map(([key, hit]) => [key, hit.token]),
  )
  // A map visits what is added while it is walked, so this follows each chain.
  for (const token of tokens.values())
    for (const key of referencesOf(token)) {
      const target = index.get(key)
      if (target && !tokens.has(key)) tokens.set(key, target.token)
    }
  return tokens
}

/** The files that define a token another of them does, in groups that share tokens. */
function overlaps(
  files: ThemeFile[],
  keys: Map<ThemeFile, Map<string, TokenNode>>,
): ThemeFile[][] {
  let groups: ThemeFile[][] = []
  for (const file of files) {
    const mine = [...keys.get(file)!.keys()]
    const touching = groups.filter(group =>
      group.some(other => mine.some(key => keys.get(other)!.has(key))),
    )
    groups = [
      ...groups.filter(group => !touching.includes(group)),
      [...touching.flat(), file],
    ]
  }
  return groups
    .filter(group => group.length > 1)
    .map(group => group.sort((a, b) => files.indexOf(a) - files.indexOf(b)))
}

/**
 * Theme name to files, for each way the files split. Groups that have a theme
 * in common split the same way: `light/color.json` and `light/space.json` are
 * both light.
 */
function themeAxes(groups: ThemeFile[][]): Map<string, ThemeFile[]>[] {
  let axes: Map<string, ThemeFile[]>[] = []
  for (const group of groups) {
    const axis = new Map<string, ThemeFile[]>()
    const names = themeNames(group.map(f => f.uri))
    group.forEach((file, i) => axis.set(names[i], [file]))
    const same = axes.filter(a => names.some(name => a.has(name)))
    for (const other of same)
      for (const [name, own] of other)
        axis.set(name, [...own, ...(axis.get(name) ?? [])])
    axes = [...axes.filter(a => !same.includes(a)), axis]
  }
  return axes
}

/** What sets each path apart: `light` and `dark` for `light/color.json` and `dark/color.json`. */
function themeNames(paths: string[]): string[] {
  const stems = paths.map(p => p.replace(/(\.tokens)?\.json$|\.tokens$/, ""))
  let parts = stems.map(stem => stem.split(/[/.]/))
  const trim = (end: 0 | -1) => {
    const edge = (p: string[]) => p.at(end)
    while (parts.every(p => p.length && edge(p) === edge(parts[0])))
      parts = parts.map(p => (end ? p.slice(0, -1) : p.slice(1)))
  }
  trim(0)
  trim(-1)
  const names = parts.map(p => p.join("-") || DEFAULT_THEME)
  return new Set(names).size === names.length ? names : paths
}

/**
 * The themes of the resolver document `file`: one for each combination of its
 * modifiers' contexts. `read` finds a source by the path the resolver gives it.
 */
export function resolverSets(
  file: ThemeFile,
  read: (path: string) => string | undefined,
): ThemeSet[] {
  const { resolver, issues } = parseResolver(file.text)
  const error = issues.find(i => i.severity === "error")
  if (!resolver || error)
    throw new ThemeSetError(`${file.uri}: ${error!.message}`)
  for (const uri of resolverFiles(resolver)) {
    const text = uri ? read(uri) : file.text
    if (text === undefined)
      throw new ThemeSetError(`${file.uri} names ${uri}, which cannot be read.`)
    parsed({ uri, text })
  }
  const count = resolutionCount(resolver)
  if (count > MAX_THEMES)
    throw new ThemeSetError(
      `${file.uri} makes ${count} themes; this writes ${MAX_THEMES} at most.`,
    )
  return resolutions(resolver).map(({ input }) => {
    const tokens = resolutionTokens(resolver, input, path =>
      path ? read(path) : file.text,
    )
    return {
      name: Object.values(input).join(" ") || DEFAULT_THEME,
      tokens,
      lookup: key => tokens.get(key),
    }
  })
}
