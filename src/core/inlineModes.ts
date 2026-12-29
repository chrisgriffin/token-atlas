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
import { aliasTarget, isPlainObject, isReference } from "./parse"
import type { ModeCell } from "./modes"
import { collectReferences, resolveValue, type Lookup } from "./resolve"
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
  return Object.entries(modes)
    .filter(([mode]) => !mode.startsWith("$"))
    .map(([mode, entry]) => {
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
    valueFromRef: undefined,
    resolvedValue: undefined,
  }
}

/**
 * `token` as `mode` has it, or as `$value` does for no mode, resolved there:
 * no `resolvedValue` when it leads nowhere, or round to itself.
 */
export function tokenIn(
  token: TokenNode,
  mode: string | undefined,
  lookup: Lookup,
): TokenNode {
  const at = mode === undefined ? token : inMode(token, mode)
  const resolved = resolveValue(at.value, modeLookup(lookup, mode))
  return {
    ...at,
    resolvedValue: isReference(resolved) ? undefined : resolved,
  }
}

/** Every mode `tokens` write a value for, in the order first written. */
export function modeNames(tokens: Iterable<TokenNode>): string[] {
  return [...new Set([...tokens].flatMap(t => inlineModes(t).map(m => m.mode)))]
}

/**
 * The cell for each of `tokens` in each mode any of them writes, for the
 * visual editor's columns. A token without a value for the mode shows the one
 * it falls back to.
 */
export function inlineModeValues(
  tokens: Map<string, TokenNode>,
  lookup: Lookup,
): Record<string, Record<string, ModeCell>> {
  return Object.fromEntries(
    modeNames(tokens.values()).map(mode => [
      mode,
      Object.fromEntries(
        [...tokens].map(([key, token]): [string, ModeCell] => {
          const { value, resolvedValue } = tokenIn(token, mode, lookup)
          const written = inlineModes(token).some(m => m.mode === mode)
          return [
            key,
            {
              value,
              resolved: resolvedValue,
              fallback: !written,
              ...(written && { held: true }),
            },
          ]
        }),
      ),
    ]),
  )
}

/** `lookup` with every token as `mode` sees it; no mode is `lookup` itself. */
export function modeLookup(lookup: Lookup, mode: string | undefined): Lookup {
  if (mode === undefined) return lookup
  return key => {
    const token = lookup(key)
    return token && inMode(token, mode)
  }
}
