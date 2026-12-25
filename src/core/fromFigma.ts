/**
 * Variables changed in Figma, as edits to the token files they came from. An
 * export is compared with what `figma.ts` would write from the files as they
 * are now, so only what differs from them is a change, and nothing has to be
 * remembered between the two trips.
 */
import { applyEdits, findNodeAtLocation, parseTree } from "jsonc-parser"
import { fromRgba01, isDtcgColor, rgba01ToHex, toRgba01 } from "./color"
import {
  figmaName,
  figmaThemes,
  Listing,
  table,
  type FigmaTheme,
} from "./figma"
import { inlineModes } from "./inlineModes"
import { isPlainObject, parseTokens, refPointer } from "./parse"
import { indexTokens } from "./resolve"
import { pointerTarget, toPointer } from "./resolver"
import {
  computeModeEdits,
  computeValueEdits,
  inline,
  type Edit,
} from "./serialize"
import {
  isFigmaFile,
  MODE_NAME,
  ThemeSetError,
  type ThemeFile,
  type ThemeSet,
} from "./themeSets"
import type { TokenNode } from "./types"

/** One token changed in Figma, in Figma's terms. */
interface FigmaChange {
  token: string
  /** What it was, what it is, and in which themes when not in all. */
  change: string
}

interface FileEdit<F> {
  file: F
  edit: Edit
}

export interface FigmaReturn<F> {
  /** The edits that write each token's change. */
  edits: Map<string, FileEdit<F>[]>
  changes: FigmaChange[]
  /** Changes that cannot be written, and why. */
  skipped: { token: string; reason: string }[]
  notes: string[]
}

type Held = NonNullable<ReturnType<FigmaTheme["tokens"]["get"]>>

/** What a variable holds, however the export spells it. */
type Value =
  | { kind: "color"; rgba: [number, number, number, number] }
  | { kind: "number"; number: number }
  | { kind: "string"; string: string }

/** A theme's new value for a token, or why it has none that can be written. */
type Next = { value: unknown; said: string } | { reason: string }

/** One value to write in a token: its `$value`, or a mode's. */
interface Write {
  mode?: string
  value: unknown
}

/**
 * What changed in `exports`, and the edits that write it. `sets` are the
 * themes the variables were written from. `source` gives the file at a path,
 * or nothing for one that is not to be edited, such as a package's.
 */
export function fromFigma<F extends { text: string }>(
  exports: ThemeFile[],
  sets: ThemeSet[],
  source: (path: string) => F | undefined,
  rootPx: number,
): FigmaReturn<F> {
  const { themes, names } = figmaThemes(sets, rootPx)
  const { of, notes } = match(themes, exportedModes(exports))
  const changes = new Listing(themes.length)
  const skipped = new Listing(themes.length)

  const inFigma = new Set([...of.values()].flatMap(vars => [...vars.keys()]))
  const all = new Set(
    sets.flatMap(s => [...s.tokens.values()].map(t => figmaName(t.path))),
  )
  for (const name of inFigma)
    if (!names.has(name))
      skipped.add(
        name.replaceAll("/", "."),
        all.has(name)
          ? "not one of the tokens written for Figma"
          : "no token file has it",
      )

  const edits: FigmaReturn<F>["edits"] = new Map()
  for (const [name, key] of names) {
    if (!inFigma.has(name)) {
      skipped.add(key, "not in the export")
      continue
    }
    const next = new Map<FigmaTheme, Next>()
    for (const [theme, vars] of of) {
      const got = vars.get(name)
      const change =
        got && nextValue(theme.tokens.get(key)!, got, names, rootPx)
      if (change) next.set(theme, change)
    }
    const refused = [...next].filter(([, n]) => "reason" in n)
    for (const [theme, n] of refused)
      skipped.add(key, (n as { reason: string }).reason, theme.name)
    if (!next.size || refused.length) continue

    const said = [...next].map(
      ([theme, n]) => [theme.name, (n as { said: string }).said] as const,
    )
    const planned = placesOf(key, sets, themes, next).map(place =>
      write(place, source),
    )
    const refusal = planned.find(p => "reason" in p)
    if (refusal) {
      skipped.add(key, refusal.reason)
      continue
    }
    edits.set(key, planned as FileEdit<F>[])
    for (const [theme, text] of said) changes.add(key, text, theme)
  }
  return {
    edits,
    changes: changes.rows(change => ({ change })),
    skipped: skipped.rows(reason => ({ reason })),
    notes,
  }
}

/** The edits file by file: of every token's change, or those of `tokens`. */
export function editsByFile<F>(
  { edits }: FigmaReturn<F>,
  tokens: Iterable<string> = edits.keys(),
): Map<F, Edit[]> {
  const files = new Map<F, Edit[]>()
  for (const token of tokens)
    for (const { file, edit } of edits.get(token)!)
      files.set(file, [...(files.get(file) ?? []), edit])
  return files
}

/** What changed, then what could not be written, in words. */
export function describeFigmaReturn<F>(
  { changes, skipped, notes }: FigmaReturn<F>,
  written: boolean,
): string {
  const lines = [
    ...notes,
    ...table(
      written ? "Changed as in Figma" : "Changed in Figma",
      changes.map(c => [c.token, c.change]),
    ),
    ...table(
      "Not brought back",
      skipped.map(s => [s.token, s.reason]),
    ),
  ]
  if (!changes.length)
    lines.unshift(
      skipped.length
        ? "No change from Figma that can be written."
        : "Nothing to bring back from Figma.",
    )
  return `${lines.join("\n").trimStart()}\n`
}

/** Each mode in `exports`, by name: its variables by theirs. */
function exportedModes(
  exports: ThemeFile[],
): Map<string, Map<string, TokenNode>> {
  const modes = new Map<string, Map<string, TokenNode>>()
  for (const { uri, text } of exports) {
    const { root, issues } = parseTokens(text)
    if (issues?.some(i => i.offset !== undefined))
      throw new ThemeSetError(`${uri} is not valid JSON.`)
    const variables = indexTokens({ root })
    if (!isFigmaFile(text) && !text.includes('"com.figma.variableId"'))
      throw new ThemeSetError(`${uri} is not a file Figma exported.`)
    const file = uri
      .slice(uri.lastIndexOf("/") + 1)
      .replace(/(\.tokens)?( \(\d+\))?\.json$/, "")
    const name = String(root.extensions?.[MODE_NAME] ?? file)
    // Two collections can have the same modes, each in its own file.
    const mode = modes.get(name) ?? new Map<string, TokenNode>()
    for (const token of variables.values())
      mode.set(figmaName(token.path), token)
    modes.set(name, mode)
  }
  return modes
}

/** The mode each theme was, by name; the only one, whatever its name. */
function match(
  themes: FigmaTheme[],
  modes: Map<string, Map<string, TokenNode>>,
) {
  const of = new Map<FigmaTheme, Map<string, TokenNode>>()
  const unknown: string[] = []
  for (const [name, variables] of modes) {
    const theme =
      themes.length === 1 && modes.size === 1
        ? themes[0]
        : themes.find(t => t.name.toLowerCase() === name.toLowerCase())
    if (theme) of.set(theme, variables)
    else unknown.push(name)
  }
  const here = themes.map(t => t.name).join(", ")
  if (!of.size)
    throw new ThemeSetError(
      `No mode in the export (${unknown.join(", ")}) is a theme here (${here}).`,
    )
  const notes = unknown.length
    ? [`Not a theme here, so not read: ${unknown.join(", ")}.`]
    : []
  return { of, notes }
}

/** What `got` changes in the token `held`; undefined when it changes nothing. */
function nextValue(
  held: Held,
  got: TokenNode,
  names: Map<string, string>,
  rootPx: number,
): Next | undefined {
  const was = read(held.type, held.value)!
  const before =
    held.alias === undefined ? say(was, held.type) : `{${held.alias}}`
  const elsewhere = got.extensions?.["com.figma.aliasData"]
  // A link into another collection comes as a value, with the name beside it.
  const target = names.get(
    got.reference
      ?.split(".")
      .filter(p => p !== "$root")
      .join("/") ??
      (isPlainObject(elsewhere) ? String(elsewhere.targetVariableName) : ""),
  )
  if (target !== undefined)
    return target === held.alias
      ? undefined
      : { value: `{${target}}`, said: `${before} → {${target}}` }
  if (got.reference !== undefined)
    return { reason: `points at ${got.reference}, which no token file has` }

  const is = read(got.type, got.value)
  if (is?.kind !== was.kind)
    return { reason: `it is ${is ? `a ${is.kind}` : "no value"} in Figma now` }
  if (held.alias === undefined && same(was, is)) return undefined
  return {
    value: inForm(held.source, is, rootPx),
    said: `${before} → ${say(is, held.type)}`,
  }
}

function read(type: string | undefined, value: unknown): Value | undefined {
  if (typeof value === "string" && type !== "color")
    return { kind: "string", string: value }
  if (typeof value === "number") return { kind: "number", number: value }
  if (type === "color") {
    const c = toRgba01(value)
    return c ? { kind: "color", rgba: [c.r, c.g, c.b, c.a] } : undefined
  }
  if (!isPlainObject(value) || typeof value.value !== "number") return undefined
  return {
    kind: "number",
    number: value.unit === "ms" ? value.value / 1000 : value.value,
  }
}

/** Equal but for the digits Figma drops: less than half a step of a channel. */
function same(a: Value, b: Value): boolean {
  if (a.kind === "color" && b.kind === "color")
    return a.rgba.every((n, i) => Math.abs(n - b.rgba[i]) < 0.0019)
  if (a.kind === "number" && b.kind === "number")
    return (
      Math.abs(a.number - b.number) <= 5e-5 * Math.max(1, Math.abs(a.number))
    )
  return JSON.stringify(a) === JSON.stringify(b)
}

function say(value: Value, type: string): string {
  if (value.kind === "color") {
    const [r, g, b, a] = value.rgba
    return rgba01ToHex({ r, g, b, a })
  }
  if (value.kind === "string") return JSON.stringify(value.string)
  const unit = { dimension: "px", duration: "s" }[type] ?? ""
  return `${round(value.number)}${unit}`
}

const round = (n: number) => Math.round(n * 10000) / 10000

/** `value` in the form `source` has in its file: its type, unit and color space. */
function inForm(
  { type, value: old }: Held["source"],
  value: Value,
  rootPx: number,
): unknown {
  if (value.kind === "color") {
    const [r, g, b, a] = value.rgba.map(round)
    if (!isDtcgColor(old)) return rgba01ToHex({ r, g, b, a })
    const {
      hex,
      alpha = 1,
      ...color
    } = fromRgba01({ r, g, b, a }, old.colorSpace)!
    return {
      ...color,
      ...(alpha !== 1 || old.alpha !== undefined ? { alpha } : {}),
      ...(old.hex === undefined ? {} : { hex }),
    }
  }
  if (value.kind === "string")
    return Array.isArray(old) ? [value.string, ...old.slice(1)] : value.string
  if (type === "boolean") return value.number !== 0
  if (type !== "dimension" && type !== "duration") return round(value.number)
  const unit = isPlainObject(old)
    ? String(old.unit)
    : String(old).replace(/[^a-z]/g, "")
  const per = { rem: 1 / rootPx, ms: 1000 }[unit] ?? 1
  const number = round(value.number * per)
  return isPlainObject(old) ? { value: number, unit } : `${number}${unit}`
}

/** A place in a file that holds a token, and what goes there. */
interface Place {
  token: TokenNode
  writes: Write[]
  /** Themes that read it and disagree on what it holds now. */
  torn: boolean
  /** The themes that read it: those whose value changed, and the rest. */
  changed: string[]
  others: string[]
}

/** What `next` changes the token to in `theme`; undefined when it does not. */
const valueIn = (next: Map<FigmaTheme, Next>, theme: FigmaTheme) =>
  (next.get(theme) as { value: unknown } | undefined)?.value

/** Where `key` is written for each of `sets`, and what each place holds after `next`. */
function placesOf(
  key: string,
  sets: ThemeSet[],
  themes: FigmaTheme[],
  next: Map<FigmaTheme, Next>,
): Place[] {
  const places = new Map<string, Place>()
  for (const set of sets) {
    const token = set.tokens.get(key)!
    const own = themes.filter(t => t.set === set)
    const mode = modeHeld(token, own)
    const value = valueIn(next, own[0])
    const writes =
      mode === undefined
        ? writesFor(token, own, next)
        : value === undefined
          ? []
          : [{ mode, value }]
    // A mode's value is a place of its own, which only the theme named like it reads.
    const at = JSON.stringify([token.sourceFile, mode])
    const place = places.get(at) ?? {
      token,
      writes,
      torn: false,
      changed: [],
      others: [],
    }
    places.set(at, place)
    place.torn ||= inline(place.writes) !== inline(writes)
    for (const theme of own)
      (next.has(theme) ? place.changed : place.others).push(theme.name)
  }
  return [...places.values()].filter(p => p.torn || p.writes.length)
}

/** The mode whose value in `token` its one theme reads, when the theme is that
 *  mode and no other; undefined when it reads `$value`. */
const modeHeld = (token: TokenNode, themes: FigmaTheme[]) =>
  themes.some(t => t.isValue)
    ? undefined
    : inlineModes(token).find(m => m.mode === themes[0].mode)?.mode

/**
 * The fewest values to write in `token` so each of its themes reads what
 * `next` says: `$value`, as the theme that stands for it has it, then each
 * mode that would read something else.
 */
function writesFor(
  token: TokenNode,
  themes: FigmaTheme[],
  next: Map<FigmaTheme, Next>,
): Write[] {
  const now = (theme: FigmaTheme) => valueIn(next, theme)
  // With no theme for `$value`, the one there is a mode this token does not write.
  const base = now(themes.find(t => t.isValue) ?? themes[0])
  const writes: Write[] = base === undefined ? [] : [{ value: base }]
  const entries = new Map(inlineModes(token).map(m => [m.mode, m.value]))
  for (const theme of themes) {
    const { mode } = theme
    if (mode === undefined) continue
    const value = now(theme)
    if (entries.has(mode)) {
      if (value !== undefined) writes.push({ mode, value })
    } else if (inline(value ?? token.value) !== inline(base ?? token.value))
      writes.push({ mode, value: value ?? token.value })
  }
  return writes
}

/** The one edit that makes `place` hold its writes, or why there is none. */
function write<F extends { text: string }>(
  { token, writes, torn, changed, others }: Place,
  source: (path: string) => F | undefined,
): FileEdit<F> | { reason: string } {
  const [, path, pointer] = /^(.*?)(?:#(\/.*))?$/s.exec(token.sourceFile!)!
  if (torn)
    return {
      reason: others.length
        ? `changed in ${changed.join(", ")} only, and ${path} holds it for ${others.join(", ")} too`
        : `changed to a different value in each of ${changed.join(", ")}, and ${path} holds one for all of them`,
    }
  const file = source(path)
  if (!file) return { reason: `${path} is not edited from here` }
  const scope =
    pointer === undefined
      ? { text: file.text, offset: 0 }
      : pointerTarget(file.text, pointer)!
  const node = findNodeAtLocation(parseTree(scope.text)!, token.path)
  if (!node) return { reason: `${path} has it only from the group it extends` }

  // Each value is written into the text the last one left, then the token as a
  // whole becomes one edit, trimmed to what differs.
  let text = scope.text
  for (const { mode, value } of writes)
    text = applyEdits(text, writeEdits(text, token, mode, value))
  const after = findNodeAtLocation(parseTree(text)!, token.path)!
  const was = scope.text.slice(node.offset, node.offset + node.length)
  const is = text.slice(after.offset, after.offset + after.length)
  let start = 0
  while (start < was.length && was[start] === is[start]) start++
  let end = 0
  const most = Math.min(was.length, is.length) - start
  while (end < most && was.at(-1 - end) === is.at(-1 - end)) end++
  return {
    file,
    edit: {
      offset: scope.offset + node.offset + start,
      length: was.length - start - end,
      content: is.slice(start, is.length - end),
    },
  }
}

function writeEdits(
  text: string,
  token: TokenNode,
  mode: string | undefined,
  value: unknown,
): Edit[] {
  if (mode !== undefined) {
    const entry = inlineModes(token).find(m => m.mode === mode)
    return entry
      ? computeValueEdits(text, [...token.path, ...entry.path], value)
      : computeModeEdits(text, token.path, mode, value)
  }
  const at = [...token.path, token.valueFromRef ? "$ref" : "$value"]
  // An alias spelled `$ref`, on the token or inside its `$value`, stays one.
  const target = typeof value === "string" && /^\{(.+)\}$/.exec(value)?.[1]
  const pointer = target && `#${toPointer(target.split("."))}`
  if (pointer && refPointer(token.value) !== undefined)
    return computeValueEdits(
      text,
      token.valueFromRef ? at : [...at, "$ref"],
      pointer,
    )
  if (!token.valueFromRef && refPointer(token.value) === undefined)
    return computeValueEdits(text, at, value)
  const old = findNodeAtLocation(parseTree(text)!, at)!
  const { offset, length } = token.valueFromRef ? old.parent! : old
  return [
    {
      offset,
      length,
      content: `${token.valueFromRef ? '"$value": ' : ""}${inline(value)}`,
    },
  ]
}
