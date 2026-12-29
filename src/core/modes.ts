/**
 * Modes: the contexts of a DTCG resolver modifier, seen from one of its files.
 *
 * A file a modifier's context lists whole (`light.tokens.json` under
 * `modifiers.theme.contexts.light`) is a **mode file**, and the visual editor
 * shows its tokens in every context of that modifier, side by side, the way
 * Figma shows a variable's modes. A file only a set lists, such as a
 * component tier, is not a mode file and gets none of this.
 *
 * Each cell is the token's value in that context's resolution, and the file
 * an edit to it writes: the context's last file, so a mode that layers
 * several files (dark, then high contrast) gains its own override rather
 * than changing the mode beneath it, as each Figma mode is edited alone. A context with no whole file of its own has
 * nowhere to write, and its cells are read-only.
 *
 * Paths are as the resolver writes them, relative to it; `read` maps one to
 * its text, with `""` meaning the resolver document itself.
 */
import { expandExtends } from "./extends"
import { aliasTarget, parseTokens } from "./parse"
import { indexTokens, resolveAliases } from "./resolve"
import {
  pointerSegments,
  pointerTarget,
  resolutionSources,
  type Resolver,
  type ResolverModifier,
  type Source,
} from "./resolver"
import type { GroupNode, TokenNode, TokenType } from "./types"

export interface ModeCell {
  /** The authored `$value`; undefined when the context defines no such token. */
  value: unknown
  resolved?: unknown
  /** The type the token has in the context; with no such token there, the one
   *  a group in `file` would give it. */
  type?: TokenType
  /** The file an edit writes, relative to the resolver; undefined is read-only. */
  file?: string
  /** Beside `file`, the files whose value for the token shows here, or would
   *  once they had one, such as the mode this one is built on. The one that
   *  wins is first. Unset when there is none, or the cell is read-only. */
  follows?: string[]
  /** For modes inside tokens (`inlineModes.ts`): the token writes no value for
   *  this mode, so it takes its `$value`. */
  fallback?: boolean
  /** `file` itself holds the token, not a file or pointer it builds on. */
  held?: boolean
}

const clean = (file: string) => file.replace(/^(\.\/)+/, "")

/** A context's whole-file sources, lowest precedence first. */
const ownFiles = (sources: readonly Source[]) =>
  sources.filter(s => s.file && s.pointer === undefined).map(s => clean(s.file))

/**
 * The modifier `file` is a mode of, and the context it stands for: the first
 * whose last file it is. Undefined when it is no context's last file, which
 * a file only a set lists never is.
 */
export function modeOf(
  resolver: Resolver,
  file: string,
): { modifier: ResolverModifier; context: string } | undefined {
  const target = clean(file)
  for (const modifier of resolver.modifiers)
    for (const [context, sources] of modifier.contexts)
      if (ownFiles(sources).at(-1) === target) return { modifier, context }
  return undefined
}

/**
 * Each modifier's files: every whole file its contexts list, less any a set
 * also lists whole. Files in one group are that modifier's alternatives, or
 * the layers of one context, so a token path they share is deliberate; a set
 * file loads beside every context and is never in a group.
 */
export function modifierFiles(resolver: Resolver): string[][] {
  const inSets = new Set(
    resolver.steps.flatMap(s => ("files" in s ? ownFiles(s.files) : [])),
  )
  return resolver.modifiers.map(m =>
    [...new Set([...m.contexts.values()].flatMap(ownFiles))].filter(
      f => !inSets.has(f),
    ),
  )
}

/** Every file `resolver` draws on, whole or in part, by any context; `""` is
 *  the resolver itself, when it holds tokens inline. */
export function resolverFiles(resolver: Resolver): string[] {
  return [...new Set(sourcesOf(resolver).map(s => clean(s.file)))]
}

const sourcesOf = (resolver: Resolver): Source[] =>
  [
    ...resolver.steps.map(s => ("files" in s ? s.files : [])),
    ...resolver.modifiers.flatMap(m => [...m.contexts.values()]),
  ].flat()

/**
 * The keys the token at `path` in `file` has among `resolver`'s tokens: its
 * path less the pointer of each source that lists the part of `file` it is
 * in (`brand.json#/brand` makes `brand.color.bg` read `color.bg`).
 */
export function keysInResolver(
  resolver: Resolver,
  file: string,
  path: readonly string[],
): string[] {
  const keys = sourcesOf(resolver).flatMap(({ file: f, pointer }) => {
    if (clean(f) !== clean(file)) return []
    const prefix = pointer === undefined ? [] : pointerSegments(pointer)
    return prefix.length < path.length &&
      prefix.every((segment, i) => segment === path[i])
      ? [path.slice(prefix.length).join(".")]
      : []
  })
  return [...new Set(keys)]
}

/** One source of a context, read: its tokens, and whether it is a whole file. */
interface Layer {
  file: string
  whole: boolean
  text: string
  tokens: Map<string, TokenNode>
}

/** The sources of `context` of `modifier`, lowest precedence first. */
function contextLayers(
  resolver: Resolver,
  modifier: ResolverModifier,
  context: string,
  read: (file: string) => string | undefined,
  input: Record<string, string>,
  packages?: Map<string, TokenNode>,
): Layer[] {
  const layers: Layer[] = []
  const reachable = new Map(packages)
  for (const ref of resolutionSources(resolver, {
    ...input,
    [modifier.name]: context,
  })) {
    const hash = ref.indexOf("#")
    const file = clean(hash === -1 ? ref : ref.slice(0, hash))
    const text = read(file)
    if (text === undefined) continue
    const target =
      hash === -1 ? { text } : pointerTarget(text, ref.slice(hash + 1))
    if (!target) continue
    // A group's `$extends` reaches this source's groups, an earlier one's or a package's.
    const model = parseTokens(target.text)
    expandExtends(model.root, reachable)
    const tokens = indexTokens(model)
    for (const [key, token] of tokens) reachable.set(key, token)
    layers.push({ file, whole: hash === -1, text: target.text, tokens })
  }
  return layers
}

/** The tokens of `layers` as one set, resolved in it. */
function resolveLayers(
  layers: Layer[],
  packages?: Map<string, TokenNode>,
): Map<string, TokenNode> {
  // Later sources win, so each one overwrites what came before it.
  const merged = new Map(layers.flatMap(l => [...l.tokens]))
  // Flattened, an inherited token is a token of this context like any other.
  const children = [...merged.values()].map(t => ({
    ...t,
    inheritedFrom: undefined,
    inheritedVia: undefined,
  }))
  return resolveAliases(
    { root: { kind: "group", name: "", path: [], children } },
    packages,
  )
}

/**
 * Every token in `context` of `modifier`, resolved there. `input` holds the
 * other modifiers' contexts; a modifier it leaves out takes its default.
 * `packages` holds installed packages' tokens, which only references reach.
 */
export function contextTokens(
  resolver: Resolver,
  modifier: ResolverModifier,
  context: string,
  read: (file: string) => string | undefined,
  input: Record<string, string> = {},
  packages?: Map<string, TokenNode>,
): Map<string, TokenNode> {
  return resolveLayers(
    contextLayers(resolver, modifier, context, read, input, packages),
    packages,
  )
}

/** The type each of `keys` would have as a new token of `text`, from its groups
 *  there; what they extend may be in `reachable`. */
function newTypes(
  text: string,
  keys: readonly string[],
  reachable: Map<string, TokenNode>,
): Map<string, TokenType | undefined> {
  const { root } = parseTokens(text)
  const tokens = keys.map((key): TokenNode => {
    const path = key.split(".")
    let group = root
    for (const name of path.slice(0, -1)) {
      const next = group.children.find(
        (c): c is GroupNode => c.kind === "group" && c.name === name,
      )
      if (!next) break
      group = next
    }
    const type = group.type ?? group.inheritedType
    const token: TokenNode = {
      kind: "token",
      name: path.at(-1)!,
      path,
      type,
      typeIsInherited: type !== undefined,
      value: undefined,
      isAlias: false,
    }
    group.children.push(token)
    return token
  })
  expandExtends(root, reachable)
  return new Map(tokens.map(t => [t.path.join("."), t.type]))
}

/**
 * The type a value written in `context` for the token at `key` has, when the
 * open file gives the token none: the one it has there (`ModeCell.type`), or
 * else the first another context gives it. A context whose file has a value
 * with no type keeps it so.
 */
export function typeInModes(
  values: Record<string, Record<string, ModeCell>>,
  context: string,
  key: string,
): TokenType | undefined {
  const cell = values[context]?.[key]
  const holdsValue = cell?.value !== undefined && !!cell.held
  if (cell?.type || (holdsValue && aliasTarget(cell.value) === undefined))
    return cell.type
  return Object.values(values)
    .map(cells => cells[key]?.type)
    .find(type => type !== undefined)
}

/** The cell for each of `keys` in `context` of `modifier` (`contextTokens`). */
export function contextValues(
  resolver: Resolver,
  modifier: ResolverModifier,
  context: string,
  read: (file: string) => string | undefined,
  keys: readonly string[],
  input: Record<string, string> = {},
  packages?: Map<string, TokenNode>,
): Record<string, ModeCell> {
  const layers = contextLayers(
    resolver,
    modifier,
    context,
    read,
    input,
    packages,
  )
  const resolved = resolveLayers(layers, packages)
  const file = ownFiles(modifier.contexts.get(context) ?? []).at(-1)
  const at = layers.findIndex(l => l.whole && l.file === file)
  const own = at === -1 ? undefined : layers[at]
  const fresh = keys.filter(
    key => !resolved.get(key)?.resolvedType && !own?.tokens.has(key),
  )
  const types =
    own && fresh.length
      ? newTypes(
          own.text,
          fresh,
          new Map([
            ...(packages ?? []),
            ...layers.slice(0, at).flatMap(l => [...l.tokens]),
          ]),
        )
      : undefined
  const winning = [...layers].reverse()
  /** The whole files from the top down to the one that has `key`, or all of
   *  them when none does, less `file`. */
  const follows = (key: string) =>
    winning
      .slice(0, winning.findIndex(l => l.tokens.has(key)) + 1 || undefined)
      .filter(l => l.whole && l.file !== file)
      .map(l => l.file)
  return Object.fromEntries(
    keys.map(key => {
      const token = resolved.get(key)
      const others = follows(key)
      return [
        key,
        {
          value: token?.value,
          resolved: token?.resolvedValue,
          type: token?.resolvedType ?? types?.get(key),
          file,
          follows: file && others.length ? others : undefined,
          ...(own?.tokens.has(key) && { held: true }),
        },
      ]
    }),
  )
}
