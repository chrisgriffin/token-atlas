/**
 * A token's value in every theme at once, for the hover card. A theme is a
 * mode written inside the token (`inlineModes.ts`), a context of a resolver's
 * modifier (`modes.ts`), or a file that defines the same path.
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

/**
 * `token` in each mode it reaches; undefined when none differs from its
 * `$value`, which the card already shows.
 */
export function modeGroup(
  token: TokenNode,
  lookup: Lookup,
): ThemeGroup | undefined {
  const row = (name: string, mode?: string): ThemeRow => {
    const { value, resolvedValue } = tokenIn(token, mode, lookup)
    return { name, value, resolved: resolvedValue }
  }
  const rows = reachedModes(token, lookup).map(mode => row(mode, mode))
  return (
    themeGroup("Modes", [row("$value"), ...rows]) && { title: "Modes", rows }
  )
}
