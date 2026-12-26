/**
 * A token's value in every theme, for the hover card and lint: the modes it
 * holds, the contexts of each resolver that lists its file, or, in the hover,
 * each file that defines the same path.
 */
import * as vscode from "vscode"
import {
  contextTokens,
  definitionsOf,
  keysInResolver,
  modeGroup,
  parseResolver,
  resolverFiles,
  themeGroup,
  themeRows,
  tokenIn,
  type Lookup,
  type ResolverModifier,
  type ThemeGroup,
  type ThemeSet,
  type TokenNode,
} from "../core"
import {
  activeResolution,
  findPackageFiles,
  findPackageTokens,
  findResolverFiles,
  findTokenFiles,
  type IndexedToken,
} from "./workspaceIndex"

type Index = Map<string, IndexedToken>

/** A modifier's name, and every token of each of its contexts, read on the
 *  first call only: each context merges its files again. */
interface ModifierThemes {
  name: string
  contexts: [string, () => Map<string, TokenNode>][]
}

interface ResolverThemes {
  uri: vscode.Uri
  /** Every file it draws on, with each name it has for it, itself included
   *  (`""`) for tokens written inline. */
  files: Map<string, string[]>
  /** The keys a token at `path` in `home`, one of its files, has in its contexts. */
  keys(home: string, path: readonly string[]): string[]
  modifiers: ModifierThemes[]
}

/**
 * Kept beside the index they were read with, which is rebuilt whenever a file
 * or the active set changes: a hover after the first is a lookup.
 */
const cache = new WeakMap<Index, Promise<ResolverThemes[]>>()

function resolversOf(ws: Index): Promise<ResolverThemes[]> {
  const resolvers = cache.get(ws) ?? readResolvers()
  cache.set(ws, resolvers)
  return resolvers
}

async function readResolvers(): Promise<ResolverThemes[]> {
  const texts = new Map(
    [...(await findTokenFiles()), ...(await findPackageFiles())].map(f => [
      f.uri.toString(),
      f.good,
    ]),
  )
  const packages = await findPackageTokens()
  const active = activeResolution()
  return (await findResolverFiles()).flatMap(({ uri, good: text }) => {
    const { resolver } = parseResolver(text)
    if (!resolver) return []
    const at = (file: string) =>
      file ? vscode.Uri.joinPath(uri, "..", file).toString() : uri.toString()
    const input = active?.resolver === uri.toString() ? active.input : undefined
    const tokensIn = (modifier: ResolverModifier, context: string) =>
      contextTokens(
        resolver,
        modifier,
        context,
        file => (file ? texts.get(at(file)) : text),
        input,
        packages,
      )
    const files = new Map<string, string[]>()
    for (const file of resolverFiles(resolver))
      files.set(at(file), [...(files.get(at(file)) ?? []), file])
    return [
      {
        uri,
        files,
        keys: (home, path) =>
          files.get(home)!.flatMap(f => keysInResolver(resolver, f, path)),
        modifiers: resolver.modifiers.map(m => ({
          name: m.name,
          contexts: [...m.contexts.keys()].map(c => {
            let tokens: Map<string, TokenNode> | undefined
            return [c, () => (tokens ??= tokensIn(m, c))]
          }),
        })),
      },
    ]
  })
}

/** Where a token is written: its file, and its path there. */
interface Home {
  file: string
  path: readonly string[]
}

/**
 * Each modifier of `resolvers` as a set of themes. A token in a file only
 * another resolver lists is in none of them. One in a file no resolver lists,
 * such as a component tier, is in all of them, and what it references is what
 * the theme has, or else what `lookup` finds.
 */
function contextSets(
  resolvers: readonly ResolverThemes[],
  lookup: Lookup,
  homeOf: (token: TokenNode) => Home,
): ThemeSet[] {
  return resolvers.flatMap(({ uri, files, keys, modifiers }) =>
    modifiers.map(({ name, contexts }) => ({
      title:
        resolvers.length > 1
          ? `${name}, ${vscode.workspace.asRelativePath(uri)}`
          : name,
      themes: contexts.map(([context, tokens]) => ({
        name: context,
        at: (token: TokenNode) => {
          const { file, path } = homeOf(token)
          if (!resolvers.some(r => r.files.has(file)))
            // The file's own tokens first, then the context's (invariant 4).
            return tokenIn(token, undefined, k => {
              const own = lookup(k)
              return own && homeOf(own).file === file
                ? own
                : (tokens().get(k) ?? own)
            })
          if (!files.has(file)) return undefined
          // A file a source lists by pointer has its keys there less the pointer.
          return keys(file, path)
            .map(k => tokens().get(k))
            .find(t => t)
        },
      })),
    })),
  )
}

/** Every resolver's themes, for lint on the token file `document`: its own
 *  tokens are written there, any other where the index `ws` found it. */
export async function resolverThemes(
  document: vscode.Uri,
  lookup: Lookup,
  ws: Index,
): Promise<ThemeSet[]> {
  return contextSets(await resolversOf(ws), lookup, token => {
    const hit = ws.get(token.path.join("."))
    return hit?.token === token
      ? {
          file: hit.uri.toString(),
          path: [...(hit.base ?? []).map(String), ...token.path],
        }
      : { file: document.toString(), path: token.path }
  })
}

/** The theme groups of `token`, which is written in `home`; `lookup` finds
 *  what it references as the card's own value does. */
export async function themesOf(
  token: TokenNode,
  lookup: Lookup,
  ws: Index,
  home: vscode.Uri | undefined,
): Promise<ThemeGroup[]> {
  const key = token.path.join(".")
  const file = String(home)
  // One that does not list the file has another token at this path, if any.
  const listed = (await resolversOf(ws)).filter(r => r.files.has(file))
  const groups = [
    modeGroup(token, lookup),
    ...contextSets(listed, lookup, () => ({ file, path: token.path })).map(
      set => themeGroup(set.title, themeRows(set, token)),
    ),
  ]
  if (!listed.length) {
    const definitions = definitionsOf(ws, key)
    if (definitions.some(d => d.uri.toString() === file))
      groups.push(
        themeGroup(
          "By file",
          definitions.map(d => ({
            name: vscode.workspace.asRelativePath(d.uri),
            value: d.token.value,
            resolved: d.token.resolvedValue,
          })),
        ),
      )
  }
  return groups.filter(g => g !== undefined)
}
