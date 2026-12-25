/**
 * Per-mode values written inside the token itself: `$extensions.mode` holds
 * one value per mode, `{ "light": "{color.white}", "dark": "{color.black}" }`,
 * as Terrazzo reads them. An entry is the bare value, or an object holding it
 * as `$value`. (A mode that is a file of its own is a resolver's: modes.ts.)
 *
 * A reference read in mode `dark` takes its target's `dark` value, or the
 * target's `$value` when it has no such mode, all the way down the chain.
 * `inMode` and `modeLookup` give the resolver and the cycle check that view.
 */
import { aliasTarget, isPlainObject } from "./parse"
import { collectReferences, type Lookup } from "./resolve"
import type { TokenNode } from "./types"

/** One value a token holds: its `$value`, or one of its modes'. */
export interface TokenValue {
  /** The mode's name; undefined for `$value`. */
  mode?: string
  value: unknown
  /** JSON path of the value, from the token. */
  path: string[]
}

/** The values `token` writes per mode, in the order written. */
export function inlineModes(token: TokenNode): Required<TokenValue>[] {
  const modes = token.extensions?.mode
  if (!isPlainObject(modes)) return []
  return Object.entries(modes).map(([mode, entry]) => {
    const path = ["$extensions", "mode", mode]
    return isPlainObject(entry) && "$value" in entry
      ? { mode, value: entry.$value, path: [...path, "$value"] }
      : { mode, value: entry, path }
  })
}

/** Every value `token` holds: `$value` first, then each mode's. */
export function tokenValues(token: TokenNode): TokenValue[] {
  return [
    { value: token.value, path: token.valueFromRef ? [] : ["$value"] },
    ...inlineModes(token),
  ]
}

/** Every path a value of `token` references, in any mode. */
export function referencesOf(token: TokenNode): string[] {
  return tokenValues(token).flatMap(v => collectReferences(v.value))
}

/** `token` as `mode` sees it: itself, unless it writes a value for that mode. */
function inMode(token: TokenNode, mode: string): TokenNode {
  const own = inlineModes(token).find(m => m.mode === mode)
  if (!own) return token
  const reference = aliasTarget(own.value)
  return {
    ...token,
    value: own.value,
    isAlias: reference !== undefined,
    reference,
    resolvedValue: undefined,
  }
}

/** `lookup` with every token as `mode` sees it; no mode is `lookup` itself. */
export function modeLookup(lookup: Lookup, mode: string | undefined): Lookup {
  if (mode === undefined) return lookup
  return key => {
    const token = lookup(key)
    return token && inMode(token, mode)
  }
}
