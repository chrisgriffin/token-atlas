/**
 * Token files in the subset of the format Figma's variable importer reads:
 * one file per theme, and in it only what a variable can hold, in the forms
 * Figma documents. What does not fit is listed by name, since the importer
 * skips it without saying so.
 *
 * https://help.figma.com/hc/en-us/articles/15343816063383-Modes-for-variables
 */
import { buildFromColor, toColor, type DtcgColor } from "./color"
import { modeLookup, modeNames, tokenIn } from "./inlineModes"
import { upgradeLegacyValue } from "./legacy"
import { isPlainObject } from "./parse"
import { collectReferences, resolveTokens } from "./resolve"
import {
  isFigmaFile,
  MODE_NAME,
  ThemeSetError,
  type ThemeSet,
} from "./themeSets"
import { fontWeightNumber, type TokenNode, type TokenType } from "./types"

/** A token as Figma's importer reads it. */
interface Variable {
  $type: string
  $value: unknown
  $description?: string
  $extensions?: Record<string, unknown>
}

/** What one theme's token becomes, or the reason it cannot. */
type Held = { reason: string } | HeldToken

interface HeldToken {
  type: string
  value: unknown
  /** The token it points at, whether or not that can be written. */
  alias?: string
  /** What the variable has differently from the token. */
  notes: string[]
  /** A change of notation every token like it gets, told once. */
  form?: string
  boolean?: boolean
  token: TokenNode
  /** The token's value and type in the theme, as the token files have them. */
  source: { value: unknown; type: string }
}

/** One theme's file, before it is one. */
export interface FigmaTheme {
  name: string
  set: ThemeSet
  /** The mode inside tokens it is; undefined for `$value`. */
  mode?: string
  /** It has the values of `$value`: it is that theme, or a mode with the same. */
  isValue: boolean
  /** What goes in the file, by path. `alias` is set only when it is a link there. */
  tokens: Map<string, HeldToken>
}

interface FigmaFile {
  theme: string
  /** `<theme>.tokens.json`: Figma names the mode after the file. */
  name: string
  text: string
}

export interface FigmaExport {
  files: FigmaFile[]
  /** Variables in each file. */
  variables: number
  /** Tokens in no file, and why. */
  left: { token: string; reason: string }[]
  /** Tokens written with a difference, and what it is. */
  changed: { token: string; note: string }[]
  /** Files of an earlier run still in the folder, which Figma would take for more modes. */
  stale: string[]
  /** What was done to many tokens alike. */
  notes: string[]
}

/** What Figma calls the token at `path`: groups and names in one string, and
 *  a group's own `$root` token under the group's name. */
export const figmaName = (path: string[]) =>
  path.filter(p => p !== "$root").join("/")

/**
 * Each theme `sets` make and what it holds, with `rootPx` pixels to 1rem.
 * `names` finds a token by what Figma calls it; `left` is every other token.
 */
export function figmaThemes(
  sets: ThemeSet[],
  rootPx: number,
): { themes: FigmaTheme[]; names: Map<string, string>; left: Listing } {
  const all = themesOf(sets, rootPx)
  const used = all.map(t => t.name.toLowerCase())
  const twice = all.find((t, i) => used.indexOf(used[i]) !== i)
  if (twice)
    throw new ThemeSetError(`Two themes would be named "${twice.name}".`)
  const left = new Listing(all.length)
  const names = keepable(all, left)
  const kept = new Set(names.values())
  const themes = all.map(({ held, ...theme }) => {
    const at = (key: string) => held.get(key) as HeldToken
    const tokens = new Map(
      [...kept].map(key => {
        const { alias, ...own } = at(key)
        if (alias === undefined) return [key, own]
        return kept.has(alias) && at(alias).type === own.type
          ? [key, { ...own, alias, notes: [], form: undefined }]
          : [
              key,
              {
                ...own,
                notes: [`its value, not a link to ${alias}`, ...own.notes],
              },
            ]
      }),
    )
    return { ...theme, tokens }
  })
  return { themes, names, left }
}

/** The files that bring `sets` into Figma, with `rootPx` pixels to 1rem. */
export function figmaExport(sets: ThemeSet[], rootPx: number): FigmaExport {
  const { themes, names, left } = figmaThemes(sets, rootPx)
  const changed = new Listing(themes.length)
  const forms = new Map<string, Set<string>>()

  const files = themes.map(({ name, tokens }) => {
    const root: Record<string, unknown> = {}
    for (const [key, held] of tokens) {
      const { type, value, alias, notes, form, boolean, token } = held
      for (const note of notes) changed.add(key, note, name)
      if (form) forms.set(form, (forms.get(form) ?? new Set()).add(key))
      const extensions = {
        ...figmaExtensions(token),
        ...(boolean ? { "com.figma.type": "boolean" } : {}),
      }
      const variable: Variable = {
        $type: type,
        $value: alias === undefined ? value : `{${alias}}`,
        ...(token.description === undefined
          ? {}
          : { $description: token.description }),
        ...(Object.keys(extensions).length ? { $extensions: extensions } : {}),
      }
      put(root, token.path, variable)
    }
    root.$extensions = { [MODE_NAME]: name }
    return {
      theme: name,
      name: `${name}.tokens.json`,
      text: `${JSON.stringify(root, null, 2)}\n`,
    }
  })

  const filled = sets.flatMap(({ name, filled: from }) =>
    from
      ? [
          `${name} takes ${plural(from.count, "token")} it does not define from ${from.from}.`,
        ]
      : [],
  )
  return {
    files,
    variables: names.size,
    left: left.rows(reason => ({ reason })),
    changed: changed.rows(note => ({ note })),
    stale: [],
    notes: [
      ...filled,
      ...[...forms].map(
        ([form, keys]) => `${form}: ${plural(keys.size, "token")}.`,
      ),
    ],
  }
}

interface Theme extends Omit<FigmaTheme, "tokens"> {
  held: Map<string, Held>
}

/**
 * `sets`, each once for every mode inside its tokens. Modes named like the
 * sets are the same themes written a second way, as when a package has its
 * own light and dark: there each set has the mode it shares a name with. Not
 * when a set shares names with two, since a token has one mode at a time.
 */
function themesOf(sets: ThemeSet[], rootPx: number): Theme[] {
  const several = sets.length > 1
  const modes = modeNames(sets.flatMap(s => [...s.tokens.values()]))
  const paired =
    several &&
    modes.every(m => sets.some(s => s.contexts.includes(m))) &&
    sets.every(s => s.contexts.filter(c => modes.includes(c)).length < 2)
  return sets.flatMap(set => {
    if (!paired) return modesOf(set, several, rootPx)
    const mode = set.contexts.find(c => modes.includes(c))
    return {
      ...themeOf(set, set.name, mode, rootPx),
      isValue: mode === undefined,
    }
  })
}

/** `set` as `mode` has it, or as `$value` does for no mode. */
const themeOf = (
  set: ThemeSet,
  name: string,
  mode: string | undefined,
  rootPx: number,
): Omit<Theme, "isValue"> => ({
  // Figma takes the name from the file, so it is one a file can have.
  name: name.replace(/[/\\:*?"<>|]/g, "-"),
  set,
  mode,
  held: new Map(
    [...set.tokens].map(([key, token]) => [
      key,
      hold(token, mode, set.lookup, rootPx),
    ]),
  ),
})

/** `set` once for each mode its tokens write a value for, and once for `$value`, unless a mode has the same. */
function modesOf(set: ThemeSet, several: boolean, rootPx: number): Theme[] {
  const theme = (mode?: string) =>
    themeOf(
      set,
      [several || mode === undefined ? set.name : "", mode ?? ""]
        .filter(Boolean)
        .join(" "),
      mode,
      rootPx,
    )
  const values = ({ held }: { held: Map<string, Held> }) =>
    JSON.stringify(
      [...held.values()].map(h =>
        "reason" in h ? h.reason : [h.type, h.value, h.alias],
      ),
    )
  const base = theme()
  const modes = modeNames(set.tokens.values()).map(theme)
  const same = modes.find(m => values(m) === values(base)) ?? base
  return (same === base ? [base, ...modes] : modes).map(t => ({
    ...t,
    isValue: t === same,
  }))
}

/**
 * The tokens every theme holds with one type, and each other one in `left`:
 * Figma makes a variable only of what is in all the files, once per name. By
 * that name, in order.
 */
function keepable(themes: Theme[], left: Listing): Map<string, string> {
  const kept = new Set<string>()
  const byName = new Map<string, string>()
  const prefixes = new Set<string>()
  for (const key of new Set(themes.flatMap(t => [...t.held.keys()]))) {
    const helds = themes.map(t => t.held.get(key))
    const types = new Set<string>()
    let path: string[] = []
    helds.forEach((held, i) => {
      if (!held) left.add(key, "not defined", themes[i].name)
      else if ("reason" in held) left.add(key, held.reason, themes[i].name)
      else {
        types.add(held.type)
        path = held.token.path
      }
    })
    if (left.has(key)) continue
    const name = figmaName(path)
    const first = byName.get(name)
    const outer = path
      .slice(1)
      .map((_, i) => path.slice(0, i + 1).join("."))
      .find(p => kept.has(p))
    if (types.size > 1)
      left.add(key, `${[...types].join(" in one theme, ")} in another`)
    else if (first !== undefined)
      left.add(key, `Figma would name it ${name}, as it does ${first}`)
    else if (outer !== undefined || prefixes.has(key))
      left.add(key, "its path is a token in one place and a group in another")
    else {
      kept.add(key)
      byName.set(name, key)
      path.forEach((_, i) => prefixes.add(path.slice(0, i).join(".")))
    }
  }
  return byName
}

/** `token` as `mode` has it, in Figma's terms. */
function hold(
  token: TokenNode,
  mode: string | undefined,
  lookup: ThemeSet["lookup"],
  rootPx: number,
): Held {
  const at = tokenIn(token, mode, lookup)
  resolveTokens([at], modeLookup(lookup, mode))
  const { resolvedValue: value, resolvedType: type, reference: alias } = at
  const broken =
    alias !== undefined && value === undefined
      ? [alias]
      : collectReferences(value)
  if (broken.length)
    return { reason: `points at ${broken[0]}, which leads to no value` }
  const held = convert(type, value, rootPx)
  if ("reason" in held) return held
  const partly = alias === undefined && collectReferences(at.value).length > 0
  return {
    token,
    alias,
    source: { value, type: String(type) },
    ...held,
    notes: partly
      ? ["its value, with no link to the token in it"]
      : (held.notes ?? []),
  }
}

type Converted =
  | { reason: string }
  | (Pick<HeldToken, "type" | "value" | "form" | "boolean"> & {
      notes?: string[]
    })

function convert(
  type: TokenType | undefined,
  raw: unknown,
  rootPx: number,
): Converted {
  const value = upgradeLegacyValue(type, raw) ?? raw
  const bad = (what: string) => ({
    reason: `${JSON.stringify(raw)} is not ${what}`,
  })
  switch (type as string | undefined) {
    case "color":
      return color(value) ?? bad("a color")
    case "dimension": {
      const size = measure(value)
      if (size?.unit === "px") return { type: "dimension", value: size }
      if (size?.unit !== "rem") return bad("a size in px or rem")
      return {
        type: "dimension",
        value: { value: round(size.value * rootPx), unit: "px" },
        form: `Sizes in rem are written in px, at ${rootPx}px to 1rem`,
      }
    }
    case "duration": {
      const time = measure(value)
      if (time?.unit !== "ms" && time?.unit !== "s") return bad("a duration")
      const seconds = time.unit === "s" ? time.value : round(time.value / 1000)
      return { type: "duration", value: { value: seconds, unit: "s" } }
    }
    case "number":
      return typeof value === "number"
        ? { type: "number", value }
        : bad("a number")
    case "string":
      return typeof value === "string"
        ? { type: "string", value }
        : bad("a string")
    case "boolean":
      return typeof value === "boolean"
        ? { type: "number", value: Number(value), boolean: true }
        : bad("true or false")
    case "fontFamily": {
      const fonts = [value].flat()
      if (typeof fonts[0] !== "string") return bad("a font name")
      return {
        type: "fontFamily",
        value: fonts[0],
        notes:
          fonts.length > 1
            ? [`the first of its ${fonts.length} fonts, ${fonts[0]}`]
            : [],
      }
    }
    case "fontWeight": {
      const weight = fontWeightNumber(value)
      if (weight === undefined) return bad("a font weight")
      return {
        type: "number",
        value: weight,
        notes:
          weight === value ? [] : [`${weight}, for ${JSON.stringify(value)}`],
      }
    }
    case undefined:
      return { reason: "it has no $type" }
    default:
      return { reason: `Figma has no variable of type ${type}` }
  }
}

/** A color in sRGB or HSL, the two Figma reads; undefined when `value` is none. */
function color(value: unknown): Converted | undefined {
  const source = toColor(value)
  if (!source) return undefined
  const { colorSpace, components } = value as DtcgColor
  const alpha = Number(source.alpha)
  const readable = colorSpace === "srgb" || colorSpace === "hsl"
  const fits = source.inGamut("srgb")
  const written = buildFromColor(
    fits ? source : source.to("srgb").toGamut({ space: "srgb" }),
    readable && fits ? colorSpace : "srgb",
    alpha,
  )
  return {
    type: "color",
    value: {
      colorSpace: written.colorSpace,
      components:
        readable && fits
          ? components.map(c => (typeof c === "number" ? c : 0))
          : written.components,
      alpha,
      hex: written.hex,
    },
    ...(fits
      ? {}
      : { notes: [`${written.hex}, the nearest color in sRGB to its own`] }),
    ...(readable || !fits
      ? {}
      : { form: `Colors in ${colorSpace} are written in sRGB` }),
  }
}

function measure(value: unknown): { value: number; unit: string } | undefined {
  return isPlainObject(value) &&
    typeof value.value === "number" &&
    typeof value.unit === "string"
    ? { value: value.value, unit: value.unit }
    : undefined
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`

/** `title` and a line per row, the tokens' names in one column; nothing for no rows. */
export function table(title: string, rows: [string, string][]): string[] {
  if (!rows.length) return []
  const tokens = new Set(rows.map(([token]) => token)).size
  const width = Math.max(...rows.map(([token]) => token.length))
  return [
    "",
    `${title}, ${plural(tokens, "token")}:`,
    ...rows.map(([token, text]) => `  ${token.padEnd(width)}  ${text}`),
  ]
}

/** Enough places for any real size, without a float's tail. */
const round = (n: number) => Math.round(n * 10000) / 10000

/** What Figma keeps with a variable, such as its scopes. */
const figmaExtensions = (token: TokenNode) =>
  Object.fromEntries(
    Object.entries(token.extensions ?? {}).filter(([key]) =>
      key.startsWith("com.figma."),
    ),
  )

function put(root: Record<string, unknown>, path: string[], value: Variable) {
  let at = root
  for (const name of path.slice(0, -1))
    at = (at[name] ??= {}) as Record<string, unknown>
  at[path[path.length - 1]] = value
}

/** What is said of tokens, and in which themes when not in all. */
export class Listing {
  private readonly said = new Map<string, Map<string, string[]>>()
  constructor(private readonly themes: number) {}

  has(token: string): boolean {
    return this.said.has(token)
  }

  add(token: string, text: string, theme?: string): void {
    const texts = this.said.get(token) ?? new Map<string, string[]>()
    this.said.set(token, texts)
    texts.set(text, [...(texts.get(text) ?? []), ...(theme ? [theme] : [])])
  }

  rows<T>(row: (text: string) => T): ({ token: string } & T)[] {
    return [...this.said].flatMap(([token, texts]) =>
      [...texts].map(([text, themes]) => ({
        token,
        ...row(
          themes.length && themes.length < this.themes
            ? `${text} in ${themes.join(", ")}`
            : text,
        ),
      })),
    )
  }
}

/** Where the files go when nothing says: a folder both searches leave out. */
export const FIGMA_FOLDER = "dist/figma"

/**
 * `result` as it goes into `folder`, where `there` holds the text of each
 * `.tokens.json` file already in it. Throws when one it would replace is not
 * Figma's or this command's own. Names what an earlier run left there, and the
 * files the resolver leaves out.
 */
export function figmaInto(
  result: FigmaExport,
  folder: string,
  there: Map<string, string>,
  unused: string[],
): FigmaExport {
  const names = new Set(result.files.map(f => f.name))
  const stale: string[] = []
  for (const [name, text] of there)
    if (!names.has(name)) stale.push(...(isFigmaFile(text) ? [name] : []))
    else if (!isFigmaFile(text))
      throw new ThemeSetError(
        `${folder}/${name} is not a file Figma exported or this command wrote, so nothing was written.`,
      )
  const said = (list: string[], text: string) =>
    list.length ? [`${text}: ${list.join(", ")}.`] : []
  return {
    ...result,
    stale,
    notes: [
      ...result.notes,
      ...said(unused, "Not in the resolver, so not written"),
      ...said(
        stale,
        `Still in ${folder} from an earlier run, so leave out of Figma`,
      ),
    ],
  }
}

/** What was written, in one line. */
export function figmaSummary(
  { files, variables }: FigmaExport,
  dryRun = false,
): string {
  return `${dryRun ? "Would write" : "Wrote"} ${plural(files.length, "file")} for Figma, with ${plural(variables, "variable")}${files.length > 1 ? " in each" : ""}`
}

/** The export in words: what was written, then every token that is not as it was. */
export function describeFigmaExport(
  result: FigmaExport,
  folder: string,
  dryRun = false,
): string {
  const { files, left, changed, notes } = result
  return [
    `${figmaSummary(result, dryRun)}:`,
    ...files.map(f => `  ${folder}/${f.name}`),
    ...(notes.length ? ["", ...notes] : []),
    ...table(
      "Left out",
      left.map(l => [l.token, l.reason]),
    ),
    ...table(
      "Written with a difference",
      changed.map(c => [c.token, c.note]),
    ),
    "",
    `To bring them in, open Variables in Figma, create a collection and drop ${files.length > 1 ? "all the files on it at once" : "the file on it"}.`,
    "",
  ].join("\n")
}
