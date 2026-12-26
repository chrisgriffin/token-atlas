/**
 * Token lint: is a token system well-kept, not just well-formed (that is
 * validate.ts). Five rules, each silent until `token-atlas.lint.json` gives it
 * something to check, and none naming any real project's tiers or words.
 *
 * The rules take a resolved model and a parsed config and return plain
 * issues, importing nothing Token Atlas-specific beyond the token model, so they
 * can move into a shared package unchanged.
 */
import {
  toColor,
  isDtcgColor,
  COLOR_SPACES,
  CONTRAST_TARGETS,
  wcagContrast,
} from "../color"
import { referencesOf } from "../inlineModes"
import { indexTokens, scopedLookup, type Lookup } from "../resolve"
import { themesAcross, type Theme, type ThemeSet } from "../themes"
import type {
  GroupNode,
  TokenDocumentModel,
  TokenNode,
  ValidationIssue,
} from "../types"
import type { ContrastPair, LintConfig, LintRuleId, NameCase } from "./config"

export * from "./config"

/**
 * `external` is the rest of the workspace (the host's index, which follows the
 * active token set), for a rule that looks up a token this document does not
 * define. This document's own tokens win, as everywhere (invariant 4), except
 * those `localScope` rejects: a set the active theme disables defines nothing
 * — see `resolveAliases`.
 *
 * The two rules that compare colors do so in every theme: the modes written
 * inside the tokens, and `contexts`, the resolver contexts the host read.
 */
export function lintTokens(
  model: TokenDocumentModel,
  config: LintConfig,
  external?: Map<string, TokenNode>,
  localScope?: (key: string) => boolean,
  contexts: readonly ThemeSet[] = [],
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const local = indexTokens(model)
  const tokens = [...local.values()]
  const lookup = scopedLookup(local, external, localScope)
  const emit = (code: LintRuleId) => {
    const level = config.rules[code] ?? "warn"
    if (level === "off" || config.silenced.has(code)) return undefined
    return (path: string[], message: string) =>
      issues.push({
        severity: level === "error" ? "error" : "warning",
        path,
        message,
        code,
      })
  }

  const tier = emit("token-atlas/tier-alias-inverted")
  if (tier && config.tiers && config.tiers.length >= 2)
    tierRule(tokens, config.tiers, tier)
  const vocab = emit("token-atlas/vocabulary-invalid")
  if (vocab && config.vocabularies?.length)
    vocabularyRule(tokens, config, vocab)
  const ramp = emit("token-atlas/ramp-not-monotonic")
  if (ramp && config.rampPaths?.length)
    rampRule(tokens, config.rampPaths, lookup, contexts, ramp)
  const name = emit("token-atlas/name-case")
  if (name && config.naming) nameRule(model.root, config, name)
  const contrast = emit("token-atlas/contrast-insufficient")
  if (contrast && config.contrastPairs?.length) {
    const own = scopedLookup(local, undefined, localScope)
    contrastRule(own, lookup, contexts, config.contrastPairs, contrast)
  }
  return issues
}

type Emit = (path: string[], message: string) => void

const list = new Intl.ListFormat("en")

/** Where a finding holds, to follow it: ` in dark`, or nothing when the one
 *  theme there is, of `all`, has no name. */
const inThemes = (found: readonly string[], all: readonly Theme[]): string =>
  found[0] === ""
    ? ""
    : ` in ${found.length === all.length ? "every theme" : list.format(found)}`

/** `items` under the key `of` gives each, in the order first met. */
function groupBy<T>(items: readonly T[], of: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = of(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/** A tier is a path's first segment; a mode suffix (`system/dark`) is not part of it. */
function tierIndex(key: string, tiers: string[]): number {
  return tiers.indexOf(key.split(".")[0].split("/")[0])
}

/**
 * Aliases point down the tiers. Judged on each **direct** reference: the
 * resolved end of a chain is nearly always a primitive, so judging that would
 * hide every inversion.
 */
function tierRule(tokens: TokenNode[], tiers: string[], emit: Emit): void {
  for (const token of tokens) {
    const key = token.path.join(".")
    const from = tierIndex(key, tiers)
    if (from < 0) continue
    for (const ref of new Set(referencesOf(token))) {
      const to = tierIndex(ref, tiers)
      if (to > from) {
        emit(
          token.path,
          `"${key}" (tier "${tiers[from]}") aliases "${ref}" in the higher tier "${tiers[to]}"; aliases should point down the tiers, toward the primitives.`,
        )
      }
    }
  }
}

/** `*` is exactly one segment; no other wildcard. */
function pathMatches(pattern: string, path: string[]): boolean {
  const segments = pattern.split(".")
  return (
    segments.length === path.length &&
    segments.every((s, i) => s === "*" || s === path[i])
  )
}

function vocabularyRule(
  tokens: TokenNode[],
  config: LintConfig,
  emit: Emit,
): void {
  for (const token of tokens) {
    const parent = token.path.slice(0, -1)
    const entry = config.vocabularies!.find(v =>
      v.paths.some(p => pathMatches(p, parent)),
    )
    if (!entry || entry.values.includes(token.name)) continue
    emit(
      token.path,
      `"${token.name}" is not in the vocabulary for ${parent.join(".")} (${entry.values.join(", ")}).`,
    )
  }
}

/** Perceived lightness (OKLab L), computed from the color's own space. */
function lightness(value: unknown): number | undefined {
  if (
    !isDtcgColor(value) ||
    !(COLOR_SPACES as readonly string[]).includes(value.colorSpace)
  ) {
    return undefined
  }
  const l = toColor(value)?.to("oklab").coords[0]
  return typeof l === "number" && Number.isFinite(l) ? l : undefined
}

/**
 * Within a ramp, ordered by numeric step, lightness moves one way. The
 * direction is the one most steps take (ties go to the first change), so a
 * single bad first step is one finding, not a flag on every step after it.
 * Equal neighbors are a plateau, never a reversal. Each theme is judged on
 * its own, since a dark theme often runs its ramps the other way.
 */
function rampRule(
  tokens: TokenNode[],
  rampPaths: string[],
  lookup: Lookup,
  contexts: readonly ThemeSet[],
  emit: Emit,
): void {
  const steps = tokens.filter(
    token =>
      (token.resolvedType ?? token.type) === "color" &&
      /^\d+(\.\d+)?$/.test(token.name) &&
      rampPaths.some(p => pathMatches(p, token.path.slice(0, -1))),
  )
  for (const ramp of groupBy(steps, t =>
    t.path.slice(0, -1).join("."),
  ).values()) {
    ramp.sort((a, b) => Number(a.name) - Number(b.name))
    const themes = themesAcross(ramp, lookup, contexts)
    const found = themes.flatMap(({ name, at }) =>
      reversals(ramp, token => lightness(at(token)?.resolvedValue)).map(r => ({
        ...r,
        theme: name,
      })),
    )
    for (const same of groupBy(found, r => r.message).values()) {
      const [{ token, message }] = same
      const where = inThemes(
        same.map(r => r.theme),
        themes,
      )
      emit(token.path, `${message}, reversing the ramp${where}.`)
    }
  }
}

/** The steps of one ramp, in order, that run against the rest of it. */
function reversals(
  ramp: readonly TokenNode[],
  lightnessOf: (token: TokenNode) => number | undefined,
): { token: TokenNode; message: string }[] {
  const steps = ramp.flatMap(token => {
    const l = lightnessOf(token)
    return l === undefined ? [] : [{ token, l }]
  })
  const signs = steps.slice(1).map((s, i) => Math.sign(s.l - steps[i].l))
  const total = signs.reduce((a, b) => a + b, 0)
  const direction = Math.sign(total) || signs.find(s => s !== 0)
  if (!direction) return []
  return signs.flatMap((sign, i) => {
    if (sign !== -direction) return []
    const { token } = steps[i + 1]
    return [
      {
        token,
        message: `"${token.path.join(".")}" is ${direction > 0 ? "darker" : "lighter"} than the step before it, "${steps[i].token.path.join(".")}"`,
      },
    ]
  })
}

// A leading digit fits every case: t-shirt steps like `2xl` are not a defect.
const CASES: Record<NameCase, RegExp> = {
  "kebab-case": /^[a-z0-9]+(-[a-z0-9]+)*$/,
  camelCase: /^[a-z0-9][a-zA-Z0-9]*$/,
  snake_case: /^[a-z0-9]+(_[a-z0-9]+)*$/,
  PascalCase: /^[A-Z0-9][a-zA-Z0-9]*$/,
}

/** Every group and token name, each reported once, where it is written. */
function nameRule(root: GroupNode, config: LintConfig, emit: Emit): void {
  const { case: nameCase } = config.naming!
  const allowed = new Set(config.vocabularies?.flatMap(v => v.values))
  const walk = (group: GroupNode) => {
    for (const child of group.children) {
      if (child.inheritedFrom) continue // its origin's name, checked there
      // A mode suffix (`system/dark`) is two names, as in the tier rule.
      const bad = child.name
        .split("/")
        .some(
          part =>
            !/^\d+$/.test(part) &&
            !allowed.has(part) &&
            !CASES[nameCase].test(part),
        )
      if (bad) {
        emit(child.path, `"${child.name}" is not ${nameCase}.`)
      }
      if (child.kind === "group") walk(child)
    }
  }
  walk(root)
}

/**
 * Each declared pair is judged where its foreground is defined, on resolved
 * values, so an alias or a background in another file counts as what it is,
 * and in every theme that has both sides. However many themes a pair fails
 * in, it is one finding.
 * A side that is not a color is reported rather than skipped: a typo in the
 * config would otherwise silence its pair for good. A foreground no file
 * defines has nowhere to be judged, so it is reported on the background.
 */
function contrastRule(
  own: Lookup,
  lookup: Lookup,
  contexts: readonly ThemeSet[],
  pairs: ContrastPair[],
  emit: Emit,
): void {
  for (const { foreground, background, target } of pairs) {
    const fg = lookup(foreground)
    const bg = lookup(background)
    const token = own(foreground) ?? (fg ? undefined : own(background))
    if (!token) continue
    const both = fg && bg ? [fg, bg] : []
    let themes = themesAcross(both, lookup, contexts)
    let verdicts = verdictsOf(fg, bg, themes)
    if (!verdicts.length) {
      // No theme has the two together: judge them as the workspace has them.
      themes = themesAcross(both, lookup, [])
      verdicts = verdictsOf(fg, bg, themes)
    }
    const where = (some: Verdict[]) =>
      inThemes(
        some.map(v => v.theme),
        themes,
      )

    const unchecked = verdicts.filter(v => v.ratio === null)
    for (const [side, some] of groupBy(unchecked, v => v.missing ?? "")) {
      const why = side
        ? `"${side === "fg" ? foreground : background}" does not resolve to a color`
        : "both resolve to colors, but their contrast could not be computed"
      emit(
        token.path,
        `Contrast of "${foreground}" on "${background}" could not be checked${where(some)}: ${why}.`,
      )
    }

    const named =
      typeof target === "number" ? undefined : CONTRAST_TARGETS[target]
    const min = named ? named.min : (target as number)
    const low = verdicts.filter(v => v.ratio !== null && v.ratio < min)
    if (!low.length) continue
    const wanted = named
      ? `WCAG ${named.label} (${min}:1)`
      : `the target ${min}:1`
    const ratios = groupBy(low, v => `${v.ratio}:1`)
    const values = low.map(v => v.ratio!)
    // Every theme fails: the range says it, where a list would name them all.
    const has =
      ratios.size > 1 && low.length === themes.length
        ? `${Math.min(...values)}:1 to ${Math.max(...values)}:1${where(low)}`
        : [...ratios].map(([ratio, some]) => ratio + where(some)).join(", ")
    emit(
      token.path,
      `"${foreground}" on "${background}" has contrast ${has}, below ${wanted}.`,
    )
  }
}

interface Verdict {
  theme: string
  /** Null when it could not be worked out. */
  ratio: number | null
  /** The side that is not a color there. */
  missing?: "fg" | "bg"
}

/** The contrast of `fg` on `bg` in each of `themes` that has both. */
function verdictsOf(
  fg: TokenNode | undefined,
  bg: TokenNode | undefined,
  themes: readonly Theme[],
): Verdict[] {
  if (!fg || !bg) return [{ theme: "", ratio: null, missing: fg ? "bg" : "fg" }]
  return themes.flatMap(({ name: theme, at }): Verdict[] => {
    const [on, under] = [at(fg), at(bg)]
    if (!on || !under) return []
    const [a, b] = [on.resolvedValue, under.resolvedValue]
    const missing = !toColor(a) ? "fg" : !toColor(b) ? "bg" : undefined
    return [{ theme, missing, ratio: missing ? null : wcagContrast(a, b) }]
  })
}
