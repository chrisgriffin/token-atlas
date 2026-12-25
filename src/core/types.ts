/**
 * Token Atlas core — DTCG (Design Tokens Format Module 2025.10) type model.
 *
 * This module is pure TypeScript: no `vscode`, no DOM. It is the single source
 * of truth for what a token *is*, and is unit-testable in isolation.
 */

/** All `$type` values defined by the stable DTCG spec. */
export type TokenType =
  // primitive
  | "color"
  | "dimension"
  | "fontFamily"
  | "fontWeight"
  | "duration"
  | "cubicBezier"
  | "number"
  // composite
  | "strokeStyle"
  | "border"
  | "transition"
  | "shadow"
  | "gradient"
  | "typography"

export const PRIMITIVE_TYPES: TokenType[] = [
  "color",
  "dimension",
  "fontFamily",
  "fontWeight",
  "duration",
  "cubicBezier",
  "number",
]

export const COMPOSITE_TYPES: TokenType[] = [
  "strokeStyle",
  "border",
  "transition",
  "shadow",
  "gradient",
  "typography",
]

export const ALL_TYPES: TokenType[] = [...PRIMITIVE_TYPES, ...COMPOSITE_TYPES]

/** The names DTCG 2025.10 gives font weights (§8.4), and the number each stands for. */
const FONT_WEIGHTS = {
  thin: 100,
  hairline: 100,
  "extra-light": 200,
  "ultra-light": 200,
  light: 300,
  normal: 400,
  regular: 400,
  book: 400,
  medium: 500,
  "semi-bold": 600,
  "demi-bold": 600,
  bold: 700,
  "extra-bold": 800,
  "ultra-bold": 800,
  black: 900,
  heavy: 900,
  "extra-black": 950,
  "ultra-black": 950,
} as const
export type FontWeightKeyword = keyof typeof FONT_WEIGHTS
export const FONT_WEIGHT_KEYWORDS = Object.keys(
  FONT_WEIGHTS,
) as FontWeightKeyword[]

export const isFontWeightKeyword = (v: unknown): v is FontWeightKeyword =>
  typeof v === "string" && Object.hasOwn(FONT_WEIGHTS, v)

/** A `fontWeight` value, a number or a name, as its number. */
export function fontWeightNumber(v: unknown): number | undefined {
  if (typeof v === "number") return v
  return isFontWeightKeyword(v) ? FONT_WEIGHTS[v] : undefined
}

/** The units a `dimension` (§8.2) and a `duration` (§8.5) may use. */
export const UNITS: Partial<Record<TokenType, readonly string[]>> = {
  dimension: ["px", "rem"],
  duration: ["ms", "s"],
}

/** A leaf token (any object carrying `$value`). */
export interface TokenNode {
  kind: "token"
  name: string
  /** Full path from the document root, e.g. ["color", "brand", "primary"]. */
  path: string[]
  /** Declared `$type`, or the type inherited from an ancestor group. */
  type?: TokenType
  /** Whether `type` was declared on this token vs. inherited. */
  typeIsInherited: boolean
  /** Raw `$value` exactly as written (may be an alias string). */
  value: unknown
  description?: string
  deprecated?: boolean | string
  /** The nearest ancestor group's `$deprecated`, which applies when the token sets none. */
  inheritedDeprecated?: boolean | string
  extensions?: Record<string, unknown>
  /** Set on tokens loaded from another file (multi-file theming). */
  sourceFile?: string
  /**
   * Set on a token a group has only through `$extends` (`extends.ts`): the
   * dotted path of the token it was copied from. It has no key in the text.
   */
  inheritedFrom?: string
  /** With `inheritedFrom`: the key on the extending group that placed the copy. */
  inheritedVia?: "$extends" | "$ref"
  /**
   * Set on a token written with `$ref` and no `$value` (§6.6.2): `value` is
   * that `{ $ref }` object, which sits at the token's own key in the text.
   */
  valueFromRef?: true

  // --- alias resolution (populated by resolveAliases) ---
  isAlias: boolean
  /** The reference path inside the braces, e.g. "color.brand.primary". */
  reference?: string
  /** Final resolved value after following the alias chain. */
  resolvedValue?: unknown
  /** Final resolved type after following the alias chain. */
  resolvedType?: TokenType
}

/** A group (any object without `$value`). Groups nest arbitrarily. */
export interface GroupNode {
  kind: "group"
  name: string
  path: string[]
  /** `$type` declared on the group, applied to descendants. */
  type?: TokenType
  /** Type descendants get from an ancestor when this group declares none. */
  inheritedType?: TokenType
  description?: string
  deprecated?: boolean | string
  extensions?: Record<string, unknown>
  /**
   * `$extends` (or a group-level `$ref`, its JSON Schema spelling): `target`
   * is the dotted path of the group it names, unset when the reference is
   * malformed; `error` is set by `expandExtends` when it cannot be followed.
   */
  extends?: { via: "$extends" | "$ref"; target?: string; error?: string }
  /** Set on a group that exists only to hold inherited tokens: the origin group's path. */
  inheritedFrom?: string
  children: Array<GroupNode | TokenNode>
}

export interface TokenDocumentModel {
  root: GroupNode
  /** What parsing found wrong with the text itself: syntax errors, unknown `$` keys. */
  issues?: ValidationIssue[]
}

type Severity = "error" | "warning"

export interface ValidationIssue {
  severity: Severity
  path: string[]
  message: string
  /** Rule id, for lint findings (`token-atlas/name-case`); unset for validation. */
  code?: string
  /** Set for a JSON syntax error, which has a position but no path. */
  offset?: number
}

export interface ValidationResult {
  issues: ValidationIssue[]
}
