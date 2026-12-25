/**
 * A token's value in every theme, for the hover card: the modes it holds, the
 * contexts of each resolver that lists its file, or each file that defines the
 * same path.
 */
import * as vscode from "vscode"
import {
  contextTokens,
  definitionsOf,
  modeGroup,
  parseResolver,
  resolverFiles,
  themeGroup,
  type Lookup,
  type ResolverModifier,
  type ThemeGroup,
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

/** A modifier's name, and every token of each of its contexts. */
interface ModifierThemes {
  name: string
  contexts: [string, Map<string, TokenNode>][]
}

interface ResolverThemes {
  uri: vscode.Uri
  /** Every file it draws on, itself included for tokens written inline. */
  files: Set<string>
  /** Read on the first call only: each context merges its files again. */
  modifiers(): ModifierThemes[]
}

/**
 * Kept beside the index they were read with, which is rebuilt whenever a file
 * or the active set changes: a hover after the first is a lookup.
 */
const read = new WeakMap<Index, Promise<ResolverThemes[]>>()

async function readResolvers(): Promise<ResolverThemes[]> {
  const texts = new Map(
    [...(await findTokenFiles()), ...(await findPackageFiles())].map(f => [
      f.uri.toString(),
      f.text,
    ]),
  )
  const packages = await findPackageTokens()
  const active = activeResolution()
  return (await findResolverFiles()).flatMap(({ uri, text }) => {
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
    let modifiers: ModifierThemes[] | undefined
    return [
      {
        uri,
        files: new Set(resolverFiles(resolver).map(at)),
        modifiers: () =>
          (modifiers ??= resolver.modifiers.map(m => ({
            name: m.name,
            contexts: [...m.contexts.keys()].map(c => [c, tokensIn(m, c)]),
          }))),
      },
    ]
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
  const resolvers = read.get(ws) ?? readResolvers()
  read.set(ws, resolvers)
  // One that does not list the file has another token at this path, if any.
  const listed = (await resolvers).filter(r => r.files.has(file))
  const groups = [modeGroup(token, lookup)]
  for (const { uri, modifiers } of listed)
    for (const { name, contexts } of modifiers())
      groups.push(
        themeGroup(
          listed.length > 1
            ? `${name}, ${vscode.workspace.asRelativePath(uri)}`
            : name,
          contexts.flatMap(([context, tokens]) => {
            const there = tokens.get(key)
            return there
              ? [
                  {
                    name: context,
                    value: there.value,
                    resolved: there.resolvedValue,
                  },
                ]
              : []
          }),
        ),
      )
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
