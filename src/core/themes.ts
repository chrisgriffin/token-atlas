/**
 * A token's value in every theme at once, for the hover card and for the lint
 * rules that compare colors. A theme is a mode written inside the token
 * (`inlineModes.ts`), a context of a resolver's modifier (`modes.ts`), or, in
 * the hover only, a file that defines the same path.
 */
import { inlineModes, referencesOf, tokenIn } from "./inlineModes"
import type { Lookup } from "./resolve"
import type { TokenNode } from "./types"

/** A token as one theme has it. */
export interface ThemeRow {
  /** The theme's name: a mode, a context, or a file. */
  name: string
  /** The value as written. */
  value: unknown
  /** What it resolves to; undefined when it leads nowhere. */
  resolved: unknown
}

export interface ThemeGroup {
  title: string
  rows: ThemeRow[]
}

/** One theme, as a way to read a token in it. */
export interface Theme {
  name: string
  /** The token as this theme has it, resolved there; undefined when the theme
   *  has no such token. */
  at(token: TokenNode): TokenNode | undefined
}

/** Themes that are each other's alternatives: one modifier's contexts, or the
 *  modes written inside tokens. */
export interface ThemeSet {
  title: string
  themes: Theme[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** `rows` under `title`, or undefined when they say one thing: no choice to show. */
export function themeGroup(
  title: string,
  rows: ThemeRow[],
): ThemeGroup | undefined {
  return rows.some(r => !same(r.resolved, rows[0].resolved))
    ? { title, rows }
    : undefined
}

/** Every mode `token` writes a value for, or reaches through a reference. */
function reachedModes(token: TokenNode, lookup: Lookup): string[] {
  const modes = new Set<string>()
  const seen = new Set<string>()
  const reach = (at: TokenNode) => {
    for (const { mode } of inlineModes(at)) modes.add(mode)
    for (const key of referencesOf(at)) {
      if (seen.has(key)) continue
      seen.add(key)
      const target = lookup(key)
      if (target) reach(target)
    }
  }
  reach(token)
  return [...modes]
}

/** `token` in each theme of `set` that has it. */
export function themeRows(set: ThemeSet, token: TokenNode): ThemeRow[] {
  return set.themes.flatMap(({ name, at }) => {
    const hit = at(token)
    return hit ? [{ name, value: hit.value, resolved: hit.resolvedValue }] : []
  })
}

/** `$value`, then every mode any of `tokens` reaches. */
function modeThemes(tokens: readonly TokenNode[], lookup: Lookup): ThemeSet {
  const modes = new Set(tokens.flatMap(t => reachedModes(t, lookup)))
  return {
    title: "Modes",
    themes: [undefined, ...modes].map(mode => ({
      name: mode ?? "$value",
      at: token => tokenIn(token, mode, lookup),
    })),
  }
}

/**
 * `token` in each mode it reaches; undefined when none differs from its
 * `$value`, which the card already shows.
 */
export function modeGroup(
  token: TokenNode,
  lookup: Lookup,
): ThemeGroup | undefined {
  const set = modeThemes([token], lookup)
  const rows = themeRows(set, token)
  return (
    themeGroup(set.title, rows) && { title: set.title, rows: rows.slice(1) }
  )
}

/**
 * The themes to compare `tokens` in: the modes they reach and each of
 * `contexts` (a resolver's), less any set that changes none of them. When
 * nothing does, one theme with no name: the tokens as `lookup` has them.
 */
export function themesAcross(
  tokens: readonly TokenNode[],
  lookup: Lookup,
  contexts: readonly ThemeSet[],
): Theme[] {
  const sets = [modeThemes(tokens, lookup), ...contexts].filter(set =>
    tokens.some(t => themeGroup(set.title, themeRows(set, t))),
  )
  if (!sets.length)
    return [{ name: "", at: token => tokenIn(token, undefined, lookup) }]
  return sets.flatMap(({ title, themes }) =>
    themes.map(({ name, at }) => ({
      name: sets.length > 1 ? `${name} (${title})` : name,
      at,
    })),
  )
}
