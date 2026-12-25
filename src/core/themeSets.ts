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
  /** What the name is made of: the context each modifier of a resolver has in it. */
  contexts: string[]
  /** Its tokens by path, in the files' order. `sourceFile` is where each is:
   *  a file, or `file#/pointer` for a part of one. */
  tokens: Map<string, TokenNode>
  /** What a reference in one of them finds. */
  lookup: Lookup
  /** Set when it takes tokens it does not define from another theme's files. */
  filled?: { from: string; count: number }
}

/** These files make no themes, for the reason given. */
export class ThemeSetError extends Error {}

/** The name of the one theme of files that have no themes. */
const DEFAULT_THEME = "default"

/** More than anyone brings into one Figma collection. */
const MAX_THEMES = 64

function parsed({ uri, text }: ThemeFile): TokenDocumentModel {
  const model = parseTokens(text)
  if (model.issues?.some(i => i.offset !== undefined))
    throw new ThemeSetError(`${uri} is not valid JSON.`)
  return model
}

/** What a folder holds, for `chooseSets`. */
export interface ThemeSources {
  tokens: ThemeFile[]
  resolvers: ThemeFile[]
  /** Token files of installed packages, which only aliases reach. */
  packages: ThemeFile[]
}

/** `path` as the file at `from` writes it, from the same place `from` is. */
export function pathFrom(from: string, path: string): string {
  const parts = from.split("/").slice(0, -1)
  for (const part of path.split("/"))
    if (part === ".." && parts.length && parts.at(-1) !== "..") parts.pop()
    else if (part !== ".") parts.push(part)
  return parts.join("/")
}

/**
 * The themes of the files `named`, or of everything in `from` when none is: by
 * the resolver if there is one, else by the token files. `read` gives the text
 * at a path. `unused` lists token files the resolver leaves out.
 */
export function chooseSets(
  { tokens, resolvers, packages }: ThemeSources,
  named: string[],
  read: (path: string) => string | undefined,
): { sets: ThemeSet[]; unused: string[] } {
  const unknown = named.find(
    n => ![...tokens, ...resolvers].some(f => f.uri === n),
  )
  if (unknown !== undefined)
    throw new ThemeSetError(`${unknown} is not a token file or a resolver.`)
  const chosen = named.length
    ? resolvers.filter(r => named.includes(r.uri))
    : resolvers
  if (chosen.length > 1)
    throw new ThemeSetError(
      `Name one resolver: ${chosen.map(r => r.uri).join(", ")}.`,
    )
  const [resolver] = chosen
  if (resolver && named.length > 1)
    throw new ThemeSetError(
      `${resolver.uri} is a resolver, which names its own files. Name it alone.`,
    )
  // A file Figma exported is where tokens went, not where they come from.
  const own = tokens.filter(f => !isFigmaFile(f.text))
  if (resolver) {
    const seen = new Set<string>()
    const readFrom = (path: string) => {
      const uri = pathFrom(resolver.uri, path)
      seen.add(uri)
      return read(uri)
    }
    const sets = resolverSets(resolver, readFrom, packages)
    return { sets, unused: own.map(f => f.uri).filter(uri => !seen.has(uri)) }
  }
  const files = named.length ? tokens.filter(f => named.includes(f.uri)) : own
  if (!files.length)
    throw new ThemeSetError(
      tokens.length
        ? "Every token file here is one Figma exported. Name the ones to use."
        : "There are no token files here.",
    )
  const others = [...own.filter(f => !files.includes(f)), ...packages]
  return { sets: fileSets(files, others), unused: [] }
}

/** Where Figma's own export keeps the mode's name: at the root of the file. */
export const MODE_NAME = "com.figma.modeName"

/** Whether `text` is a file Figma exported, or `figma.ts` wrote for it. */
export function isFigmaFile(text: string): boolean {
  return text.includes(`"${MODE_NAME}"`)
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

  const themes = [...axis].map(([name, own]) => {
    const missing = all - defines(own).size
    const layers = missing ? baseFiles : []
    const sources = [...own, ...layers, ...shared]
    return {
      name,
      contexts: [name],
      ...tokensOf(files, sources, others),
      ...(layers.length ? { filled: { from: base, count: missing } } : {}),
    }
  })
  return bringReached(themes)
}

/** `sources`' tokens, the first to define a path winning it, and where to find `others`'. */
function tokensOf(
  files: ThemeFile[],
  sources: ThemeFile[],
  others: ThemeFile[],
): Pick<Theme, "tokens" | "outside"> {
  const index = indexOf([...sources, ...others])
  const order = new Map(files.map((f, i) => [f.uri, i]))
  const own = new Set(sources.map(f => f.uri))
  const tokens = new Map(
    [...index]
      .filter(([, hit]) => own.has(hit.uri))
      .sort(([, a], [, b]) => order.get(a.uri)! - order.get(b.uri)!)
      .map(([key, hit]) => [key, hit.token]),
  )
  return { tokens, outside: key => index.get(key)?.token }
}

const indexOf = (files: ThemeFile[]) =>
  buildTokenIndex(
    files.map(f => ({ model: parsed(f), uri: f.uri, label: f.uri })),
  )

/** A theme before it has what it reaches in `outside`: files that are no part of any theme. */
interface Theme extends Omit<ThemeSet, "lookup"> {
  outside: Lookup
}

/**
 * Add to every theme the tokens from outside them all that any of them leads
 * to. All of them, because Figma makes a variable only of what each file has:
 * with light on a package's white and dark on its black, both need both.
 */
function bringReached(themes: Theme[]): ThemeSet[] {
  const reached = new Set<string>()
  let before: number
  do {
    before = reached.size
    for (const { tokens, outside } of themes) {
      const bring = (key: string) => {
        const target = tokens.has(key) ? undefined : outside(key)
        if (target) tokens.set(key, target)
        if (target) reached.add(key)
      }
      reached.forEach(bring)
      // A map visits what is added while it is walked, so this follows each chain.
      for (const token of tokens.values()) referencesOf(token).forEach(bring)
    }
  } while (reached.size > before)
  return themes.map(({ outside: _, ...theme }) => ({
    ...theme,
    lookup: key => theme.tokens.get(key),
  }))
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
 * modifiers' contexts. `read` finds a source by the path the resolver gives it,
 * and a token of `packages` that one points at comes along.
 */
export function resolverSets(
  file: ThemeFile,
  read: (path: string) => string | undefined,
  packages: ThemeFile[] = [],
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
  const installed = new Map(
    [...indexOf(packages)].map(([key, { token }]) => [key, token]),
  )
  return bringReached(
    resolutions(resolver).map(({ input }) => {
      const tokens = resolutionTokens(
        resolver,
        input,
        path => (path ? read(path) : file.text),
        installed,
      )
      // The resolver names a source from its own folder, and itself by nothing.
      for (const token of tokens.values()) {
        const [, path, pointer] = /^([^#]*)(.*)$/.exec(token.sourceFile!)!
        token.sourceFile =
          (path ? pathFrom(file.uri, path) : file.uri) + pointer
      }
      return {
        name: Object.values(input).join(" ") || DEFAULT_THEME,
        contexts: Object.values(input),
        tokens,
        outside: key => installed.get(key),
      }
    }),
  )
}
