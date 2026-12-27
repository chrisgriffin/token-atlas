/**
 * Format-preserving writes.
 *
 * The whole point of editing tokens in VS Code is git-clean diffs. We never
 * re-stringify the document; instead we compute the *minimal* set of edits with
 * jsonc-parser so changing one value touches only the bytes that changed and
 * preserves key order and indentation everywhere else.
 *
 * `computeSetEdits` returns raw jsonc edits (offset/length/content) so the host
 * can translate them into ranged `vscode.TextEdit`s for proper undo granularity.
 * `setTokenProperty` applies them to a string and is handy for tests.
 */
import {
  applyEdits,
  findNodeAtLocation,
  modify,
  parseTree,
  type Edit,
  type FormattingOptions,
  type Node,
} from "jsonc-parser"
import { parsePointer, parseTokens, referenceTarget, valueSpot } from "./parse"
import { indexTokens } from "./resolve"
import { toPointer } from "./resolver"
import type { TokenNode } from "./types"
import {
  ILLEGAL_NAME,
  deprecation,
  deprecationReplacement,
  replacementKey,
} from "./validate"

export type { Edit } from "jsonc-parser"

/** `read` keeping its last answer, for edits that read one text in turn. */
function kept<T>(read: (text: string) => T): (text: string) => T {
  let last: { text: string; answer: T } | undefined
  return text => {
    if (last?.text !== text) last = { text, answer: read(text) }
    return last.answer
  }
}
const treeOf = kept(text => parseTree(text))

/**
 * The file's own indentation and line ending: the first indented line says
 * tabs or spaces, the smallest space indent is one level, and any CRLF means
 * CRLF. A file with no indented line gets two spaces.
 */
const inferFormat = kept((text): FormattingOptions => {
  const indents = text.match(/^[ \t]+(?=\S)/gm) ?? []
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  if (indents[0]?.startsWith("\t"))
    return { tabSize: 4, insertSpaces: false, eol }
  const widths = indents.filter(i => !i.includes("\t")).map(i => i.length)
  return {
    tabSize: widths.length ? Math.min(...widths) : 2,
    insertSpaces: true,
    eol,
  }
})

/** A run of text: where it starts in the original, or nowhere if an edit put it in. */
interface Piece {
  text: string
  from?: number
}

/** `pieces` with `edits` made, whose offsets count in the text they spell:
 *  in order, and apart. */
function splice(pieces: Piece[], edits: Edit[]): Piece[] {
  const out: Piece[] = []
  let at = 0
  let i = 0
  let used = 0
  const pass = (to: number, keep: boolean) => {
    while (i < pieces.length && at < to) {
      const { text, from } = pieces[i]
      const n = Math.min(text.length - used, to - at)
      if (keep)
        out.push({
          text: text.slice(used, used + n),
          from: from === undefined ? from : from + used,
        })
      at += n
      used += n
      if (used === text.length) {
        i++
        used = 0
      }
    }
  }
  for (const { offset, length, content } of edits) {
    pass(offset, true)
    if (content) out.push({ text: content })
    pass(offset + length, false)
  }
  pass(Infinity, true)
  return out
}

/** Whether two edits to one text might not come out as they would one after
 *  the other: they overlap, or meet where one of them puts text in. */
function meet(a: Edit, b: Edit): boolean {
  const [first, next] = a.offset <= b.offset ? [a, b] : [b, a]
  const stop = first.offset + first.length
  return (
    next.offset < stop ||
    (next.offset === stop && !!(first.content || next.content)) ||
    next.offset === first.offset
  )
}

/**
 * Several edits as one set, for one undo step (#177). It spells what the
 * steps would if each read the text the one before it left, which matters to
 * neighbors: two can move the same comma. What comes back is ranged edits
 * against `text` itself, and they leave every byte the steps left.
 *
 * Each round runs the steps on one text, so it is parsed once, and holds back
 * those whose edits meet another's for the next: a few rounds, however many
 * the steps. That holds for steps of one kind, as a bulk edit's are; a delete
 * beside a comment can lay out the line before it, which another kind of step
 * may have changed by then.
 */
export function combineEdits(
  text: string,
  steps: Array<(text: string) => Edit[]>,
): Edit[] {
  let pieces: Piece[] = [{ text, from: 0 }]
  while (steps.length) {
    const now = pieces.map(p => p.text).join("")
    const seen: Edit[] = []
    const made: Edit[] = []
    steps = steps.filter(step => {
      const edits = step(now)
      const wait = edits.some(e => seen.some(s => meet(s, e)))
      seen.push(...edits)
      if (!wait) made.push(...edits)
      return wait
    })
    pieces = splice(
      pieces,
      made.sort((a, b) => a.offset - b.offset),
    )
  }
  const out: Edit[] = []
  let at = 0
  let content = ""
  const flush = (to: number) => {
    if (content || to > at) out.push({ offset: at, length: to - at, content })
    content = ""
  }
  for (const piece of pieces) {
    if (piece.from === undefined) content += piece.text
    else {
      flush(piece.from)
      at = piece.from + piece.text.length
    }
  }
  flush(text.length)
  return out
}

/**
 * Set (or, if `value === undefined`, remove) a `$`-property on a token/group.
 * Adding and removing go through computeAddEdits and computeDeleteEdits, so a
 * one-line token stays on its line; replacing rewrites only the value.
 */
export function computeSetEdits(
  text: string,
  nodePath: string[],
  property: string,
  value: unknown,
  format: FormattingOptions = inferFormat(text),
): Edit[] {
  const path = [...nodePath, property]
  const root = treeOf(text)
  const exists = root && findNodeAtLocation(root, path)
  if (value === undefined)
    return exists ? computeDeleteEdits(text, path, format) : []
  if (!exists && objectAt(text, nodePath)) {
    return computeAddEdits(text, nodePath, property, value, format)
  }
  // Nothing to lay out in a plain value, so no need for `modify`'s own parse.
  if (exists && typeof value !== "object")
    return [
      {
        offset: exists.offset,
        length: exists.length,
        content: JSON.stringify(value),
      },
    ]
  return modify(text, path, value, { formattingOptions: format })
}

/**
 * Set the value the token at `nodePath` writes for `mode`, inside
 * `$extensions.mode`: in the form the entry has, bare or `{ "$value": … }`,
 * or bare when the token has none for that mode yet.
 */
export function computeModeEdits(
  text: string,
  nodePath: string[],
  mode: string,
  value: unknown,
): Edit[] {
  let at = nodePath
  const missing = ["$extensions", "mode", mode]
  while (missing.length && objectAt(text, [...at, missing[0]]))
    at = [...at, missing.shift()!]
  // The entry is an object: a value of its own, or one that holds `$value`.
  if (!missing.length) {
    const wraps = findNodeAtLocation(parseTree(text)!, [...at, "$value"])
    missing.push(...(wraps ? ["$value"] : [at.at(-1)!]))
    if (!wraps) at = at.slice(0, -1)
  }
  const [property, ...rest] = missing
  return computeSetEdits(
    text,
    at,
    property,
    rest.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value),
  )
}

export function setTokenProperty(
  text: string,
  nodePath: string[],
  property: string,
  value: unknown,
  format: FormattingOptions = inferFormat(text),
): string {
  return applyEdits(
    text,
    computeSetEdits(text, nodePath, property, value, format),
  )
}

/** An edit that cannot be made, and why, in words for a person: nothing was changed. */
export class RefusedEditError extends Error {}

/**
 * A structural edit would land on a name its group already has: adding would
 * overwrite that node, renaming would write a duplicate key. Thrown instead of
 * returning edits, so the file is left unchanged and the caller can say why.
 */
export class NameTakenError extends RefusedEditError {
  constructor(parentPath: string[], name: string) {
    const group = parentPath.length ? `"${parentPath.join(".")}"` : "The file"
    super(`${group} already has a token or group named "${name}".`)
    this.name = "NameTakenError"
  }
}

/**
 * A rename to a name a token or group cannot have: empty, holding `{`, `}` or
 * `.` (§5.1.1), or starting with `$`, which is the spec's own (§6.8). `$root`
 * is refused too: a token already named `$root` (§6.2) may be renamed from,
 * not to. Thrown, like NameTakenError.
 */
export class InvalidNameError extends RefusedEditError {
  constructor(name: string) {
    super(
      `"${name}" is not a valid name: token names may not be empty, start with "$", or contain "{", "}", or ".".`,
    )
    this.name = "InvalidNameError"
  }
}

function assertNameFree(
  text: string,
  parentPath: string[],
  name: string,
): void {
  const root = treeOf(text)
  if (root && findNodeAtLocation(root, [...parentPath, name])) {
    throw new NameTakenError(parentPath, name)
  }
}

/**
 * Add a new token (default `$value: 0`) or group ({}) under `parentPath`.
 *
 * jsonc-parser's `modify` reformats every line its edit touches, and an
 * append starts on the last sibling's line — so a one-line sibling like
 * `"lg": { "$value": 2 }` came back spread over three lines. When the
 * parent already has a sibling, we write the new property on its own line at
 * that sibling's indent and touch nothing before its closing bytes but a comma.
 */
export function computeAddEdits(
  text: string,
  parentPath: string[],
  name: string,
  value: unknown,
  format: FormattingOptions = inferFormat(text),
): Edit[] {
  assertNameFree(text, parentPath, name)
  const parent = objectAt(text, parentPath)
  const last = parent?.children?.[parent.children.length - 1]
  // A parent written on one line stays on it.
  if (
    parent &&
    last &&
    !/[\r\n]/.test(text.slice(parent.offset, end(parent)))
  ) {
    return [
      {
        offset: end(last),
        length: 0,
        content: `, ${JSON.stringify(name)}: ${inline(value)}`,
      },
    ]
  }
  const indent = last && indentOf(text, last)
  if (
    !parent ||
    !last ||
    indent === undefined ||
    !isBlank(text, end(last), end(parent) - 1)
  ) {
    return modify(text, [...parentPath, name], value, {
      formattingOptions: format,
    })
  }
  const eol = format.eol ?? "\n"
  const unit =
    format.insertSpaces === false ? "\t" : " ".repeat(format.tabSize ?? 2)
  const body = JSON.stringify(value, null, unit).replace(/\n/g, eol + indent)
  return [
    {
      offset: end(last),
      length: 0,
      content: `,${eol}${indent}${JSON.stringify(name)}: ${body}`,
    },
  ]
}

/**
 * Delete a token or group at `nodePath`.
 *
 * Same cause as computeAddEdits: `modify` reformats the surviving
 * neighbour. When the property has a sibling and only a comma and whitespace
 * separate them, we cut the property and one separator and leave the
 * survivor's bytes alone.
 */
export function computeDeleteEdits(
  text: string,
  nodePath: string[],
  format: FormattingOptions = inferFormat(text),
): Edit[] {
  const parent = objectAt(text, nodePath.slice(0, -1))
  const props = parent?.children ?? []
  const i = props.findIndex(
    p => p.children?.[0]?.value === nodePath[nodePath.length - 1],
  )
  const prop = props[i]
  const next = props[i + 1]
  const prev = props[i - 1]
  // Not the last: cut from the property to the next one, which takes the
  // property's own indent with it and leaves the next one's in place.
  if (prop && next && isSeparator(text, end(prop), next.offset)) {
    return [
      { offset: prop.offset, length: next.offset - prop.offset, content: "" },
    ]
  }
  // The last: cut from the end of the previous one, its comma included.
  if (prop && prev && isSeparator(text, end(prev), prop.offset)) {
    return [{ offset: end(prev), length: end(prop) - end(prev), content: "" }]
  }
  return modify(text, nodePath, undefined, { formattingOptions: format })
}

function objectAt(text: string, path: string[]): Node | undefined {
  const root = treeOf(text)
  const node = root && (path.length ? findNodeAtLocation(root, path) : root)
  return node?.type === "object" ? node : undefined
}

const end = (node: Node): number => node.offset + node.length

const isBlank = (text: string, from: number, to: number): boolean =>
  /^\s*$/.test(text.slice(from, to))

const isSeparator = (text: string, from: number, to: number): boolean =>
  /^\s*,\s*$/.test(text.slice(from, to))

/** JSON on one line, spaced the way a person writes an inline object. */
export function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`
  if (v && typeof v === "object") {
    const members = Object.entries(v).map(
      ([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`,
    )
    return members.length ? `{ ${members.join(", ")} }` : "{}"
  }
  return JSON.stringify(v)
}

/** The whitespace before `node` on its line, or undefined if anything else is there. */
function indentOf(text: string, node: Node): string | undefined {
  const lineStart = text.lastIndexOf("\n", node.offset - 1) + 1
  const lead = text.slice(lineStart, node.offset)
  return /^[ \t]*$/.test(lead) ? lead : undefined
}

/**
 * Rename a token/group key, preserving its value, position, and formatting,
 * and rewrite every `{reference}` in this document that pointed at it (or,
 * for a group, at any of its descendants).
 *
 * jsonc-parser has no atomic rename, so we replace just the key string token
 * found via the parse tree — leaving the value and sibling order untouched.
 * References in other files are the host's job: see computeReferenceRenameEdits.
 */
export function computeRenameEdits(
  text: string,
  nodePath: string[],
  newName: string,
): Edit[] {
  if (!newName || ILLEGAL_NAME.test(newName) || newName.startsWith("$")) {
    throw new InvalidNameError(newName)
  }
  const oldName = nodePath[nodePath.length - 1]
  if (oldName === newName) return []
  const root = parseTree(text)
  if (!root) return []
  const valueNode = findNodeAtLocation(root, nodePath)
  const keyNode = valueNode?.parent?.children?.[0]
  if (!keyNode) return []
  assertNameFree(text, nodePath.slice(0, -1), newName)
  const newPath = [...nodePath.slice(0, -1), newName].join(".")
  return [
    {
      offset: keyNode.offset,
      length: keyNode.length,
      content: JSON.stringify(newName),
    },
    ...referenceEdits(root, nodePath.join("."), newPath),
  ]
}

/**
 * Rewrite every `{reference}` in a value, a mode's included, every `$ref`
 * pointer and every `$extends` whose target is `oldPath` or a descendant of
 * it, to point at `newPath`. For the files that only *use* a renamed token —
 * no key to rename there.
 *
 * Local-first (CLAUDE.md invariant 4): a file that itself defines `oldPath`,
 * or any token under it, resolves those references to its own tokens, so it
 * gets no edits — renaming brand A's `color.brand.primary` must not touch
 * brand B's reference to its own.
 */
export function computeReferenceRenameEdits(
  text: string,
  oldPath: string,
  newPath: string,
): Edit[] {
  const root = parseTree(text)
  if (!root) return []
  const local = indexTokens(parseTokens(text))
  if (
    local.has(oldPath) ||
    [...local.keys()].some(k => k.startsWith(oldPath + "."))
  )
    return []
  return referenceEdits(root, oldPath, newPath)
}

function referenceEdits(root: Node, oldPath: string, newPath: string): Edit[] {
  const edits: Edit[] = []
  const moved = (target: string | undefined) =>
    target !== undefined &&
    (target === oldPath || target.startsWith(oldPath + "."))
      ? newPath + target.slice(oldPath.length)
      : undefined
  const walk = (node: Node, path: string[]): void => {
    if (node.type === "property") {
      const [key, value] = node.children! // jsonc-parser gives every property one
      if (
        (key?.value === "$ref" || key?.value === "$extends") &&
        value?.type === "string"
      ) {
        const next = renamedReference(String(value.value), moved)
        if (next !== undefined) {
          edits.push({
            offset: value.offset,
            length: value.length,
            content: JSON.stringify(next),
          })
        }
        return
      }
      if (value) walk(value, [...path, String(key?.value)])
      return
    }
    if (node.type === "string") {
      const next = valueSpot(path) && moved(referenceTarget(String(node.value)))
      if (next !== undefined) {
        edits.push({
          offset: node.offset,
          length: node.length,
          content: JSON.stringify(`{${next}}`),
        })
      }
      return
    }
    for (const child of node.children ?? []) walk(child, path)
  }
  walk(root, [])
  return edits
}

/**
 * A `$ref`/`$extends` value with its path moved, or undefined when it does not
 * name a moved path. A pointer keeps whatever follows the token path
 * (`/$value/components/0`) and RFC 6901 escaping.
 */
function renamedReference(
  value: string,
  moved: (target: string | undefined) => string | undefined,
): string | undefined {
  const curly = moved(referenceTarget(value))
  if (curly !== undefined) return `{${curly}}`
  const pointer = parsePointer(value)
  const next = moved(pointer?.key)
  if (!pointer || next === undefined) return undefined
  return "#" + toPointer([...next.split("."), ...pointer.sub])
}

type Lookup = (key: string) => TokenNode | undefined

/** The reason an alias left by a rename carries, before its replacement. */
const RENAMED = "Renamed"

/**
 * Rename under the deprecation workflow: rename as
 * computeRenameEdits does, and keep the old name as a deprecated alias of the
 * new one, so whatever still uses it keeps resolving. A group leaves a group
 * of aliases, one per token. The alias goes in right after the renamed
 * property, on a line of its own where the parent spans lines, so the diff is
 * the key and the added lines.
 *
 * Every `$deprecated` replacement naming the old path moves too, and names
 * the end of the renamed token's own replacement chain, never a token that is
 * itself deprecated: `a → b → c` leaves `a` pointing straight at `c`.
 * Renaming back onto that alias is not a name clash: the two keys trade
 * names and the alias's value is rewritten, so nothing is deleted and
 * re-added at one offset. `external` finds a replacement in another file.
 * Every edit is against `text`, and none overlaps another.
 */
export function computeAliasRenameEdits(
  text: string,
  nodePath: string[],
  newName: string,
  external?: Lookup,
  format: FormattingOptions = inferFormat(text),
): Edit[] {
  if (!newName || ILLEGAL_NAME.test(newName) || newName.startsWith("$")) {
    throw new InvalidNameError(newName)
  }
  const oldName = nodePath[nodePath.length - 1]
  if (oldName === newName) return []
  const root = parseTree(text)
  const valueNode = root && findNodeAtLocation(root, nodePath)
  const prop = valueNode?.parent
  const keyNode = prop?.children?.[0]
  if (!root || !valueNode || !prop || !keyNode) return []
  const parentPath = nodePath.slice(0, -1)
  const oldKey = nodePath.join(".")
  const newKey = [...parentPath, newName].join(".")
  const local = indexTokens(parseTokens(text))
  const lookup: Lookup = k => local.get(k) ?? external?.(k)
  const under = (key: string) =>
    [...local.values()].filter(t => {
      const k = t.path.join(".")
      return !t.inheritedFrom && (k === key || k.startsWith(key + "."))
    })
  const final = finalReplacement(oldKey, newKey, lookup)
  const renamed = under(oldKey)

  const takenNode = findNodeAtLocation(root, [...parentPath, newName])
  const taken = takenNode?.parent
  const back =
    renamed.length > 0 &&
    taken !== undefined &&
    isAliasOf(under(newKey), newKey, oldKey)
  if (takenNode && !back) throw new NameTakenError(parentPath, newName)

  // The old alias is rewritten whole when renaming back, so no edit inside it.
  const outside = (e: Edit) =>
    !back || e.offset < takenNode!.offset || e.offset >= end(takenNode!)
  const edits: Edit[] = [
    {
      offset: keyNode.offset,
      length: keyNode.length,
      content: JSON.stringify(newName),
    },
    ...[
      ...referenceEdits(root, oldKey, newKey),
      ...replacementEdits(root, oldKey, final),
    ].filter(outside),
  ]
  if (!renamed.length) return edits // an empty group: nothing to keep

  const alias: Record<string, unknown> = {}
  for (const t of renamed) {
    const rest = t.path.slice(nodePath.length)
    const leaf = {
      $value: `{${[newKey, ...rest].join(".")}}`,
      $deprecated: deprecatedValue(RENAMED, final([oldKey, ...rest].join("."))),
    }
    if (!rest.length) Object.assign(alias, leaf)
    else setIn(alias, rest, leaf)
  }
  const unit =
    format.insertSpaces === false ? "\t" : " ".repeat(format.tabSize ?? 2)
  const eol = format.eol ?? "\n"
  const at = back ? taken! : prop
  const parent = at.parent!
  const indent = indentOf(text, at)
  const oneLine =
    indent === undefined ||
    !/[\r\n]/.test(text.slice(parent.offset, end(parent)))
  const body = oneLine ? inline(alias) : renderAlias(alias, indent!, unit, eol)
  if (back) {
    return [
      ...edits,
      {
        offset: taken!.children![0].offset,
        length: taken!.children![0].length,
        content: JSON.stringify(oldName),
      },
      { offset: takenNode!.offset, length: takenNode!.length, content: body },
    ]
  }
  return [
    ...edits,
    {
      offset: end(prop),
      length: 0,
      content: oneLine
        ? `, ${JSON.stringify(oldName)}: ${body}`
        : `,${eol}${indent}${JSON.stringify(oldName)}: ${body}`,
    },
  ]
}

/**
 * Remove the alias a deprecation-workflow rename left at `aliasPath` for
 * `newKey`: the rename notification's Remove alias. No edit once the node
 * there is anything else — edited, renamed again, or gone — so a late click
 * never deletes a token someone has since made real.
 */
export function computeRemoveAliasEdits(
  text: string,
  aliasPath: string[],
  newKey: string,
): Edit[] {
  const key = aliasPath.join(".")
  const tokens = [...indexTokens(parseTokens(text)).values()].filter(t => {
    const k = t.path.join(".")
    return !t.inheritedFrom && (k === key || k.startsWith(key + "."))
  })
  return isAliasOf(tokens, key, newKey)
    ? computeDeleteEdits(text, aliasPath)
    : []
}

/**
 * The `$deprecated` half of computeReferenceRenameEdits, for a file that only
 * uses a path the deprecation workflow renamed: every replacement naming
 * `oldPath`, or a token under it, moves to `newPath`, at the end of its
 * replacement chain. Local-first: a file defining `oldPath` itself gets none.
 */
export function computeReplacementRenameEdits(
  text: string,
  oldPath: string,
  newPath: string,
  external?: Lookup,
): Edit[] {
  const root = parseTree(text)
  if (!root) return []
  const local = indexTokens(parseTokens(text))
  if (
    local.has(oldPath) ||
    [...local.keys()].some(k => k.startsWith(oldPath + "."))
  )
    return []
  const lookup: Lookup = k => local.get(k) ?? external?.(k)
  return replacementEdits(
    root,
    oldPath,
    finalReplacement(oldPath, newPath, lookup),
  )
}

/**
 * Where a replacement that named `key` (a path being renamed from `oldPath`
 * to `newPath`) should now point: along `key`'s own replacement chain to its
 * end, then renamed. A cycle has no end, so it is the renamed `key` itself.
 */
function finalReplacement(
  oldPath: string,
  newPath: string,
  lookup: Lookup,
): (key: string) => string {
  const map = (k: string) =>
    k === oldPath || k.startsWith(oldPath + ".")
      ? newPath + k.slice(oldPath.length)
      : k
  return start => {
    const seen = new Set([start])
    let key = start
    for (;;) {
      const token = lookup(key)
      const next = token && deprecationReplacement(token, lookup)
      if (!next?.token) return map(key)
      if (seen.has(next.key)) return map(start)
      seen.add(next.key)
      key = next.key
    }
  }
}

/** Every `$deprecated` whose replacement is `oldPath` or under it, retargeted by `to`. */
function replacementEdits(
  root: Node,
  oldPath: string,
  to: (key: string) => string,
): Edit[] {
  const edits: Edit[] = []
  const walk = (node: Node): void => {
    if (node.type === "property") {
      const [key, value] = node.children! // jsonc-parser gives every property one
      if (key?.value === "$deprecated" && value?.type === "string") {
        const reason = String(value.value)
        const target = replacementKey(reason)
        if (
          target !== undefined &&
          (target === oldPath || target.startsWith(oldPath + "."))
        ) {
          // A function, because `$$` or `$&` in a name is a pattern in a string.
          const next = reason.replace(/\{[^{}]+\}/, () => `{${to(target)}}`)
          if (next !== reason)
            edits.push({
              offset: value.offset,
              length: value.length,
              content: JSON.stringify(next),
            })
        }
        return
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(root)
  return edits
}

/**
 * Whether the tokens under `key` are all deprecated aliases of the matching
 * path under `of` — the alias a rename of `of` to `key` left behind.
 */
function isAliasOf(tokens: TokenNode[], key: string, of: string): boolean {
  return (
    tokens.length > 0 &&
    tokens.every(
      t =>
        deprecation(t) !== undefined &&
        typeof t.value === "string" &&
        referenceTarget(t.value) === of + t.path.join(".").slice(key.length),
    )
  )
}

function setIn(
  into: Record<string, unknown>,
  path: string[],
  leaf: unknown,
): void {
  let at = into
  for (const seg of path.slice(0, -1))
    at = (at[seg] ??= {}) as Record<string, unknown>
  at[path[path.length - 1]] = leaf
}

/** A group of aliases over lines at `indent`, each alias inline on its own. */
function renderAlias(
  value: Record<string, unknown>,
  indent: string,
  unit: string,
  eol: string,
): string {
  if ("$value" in value) return inline(value)
  const inner = indent + unit
  const members = Object.entries(value).map(
    ([k, v]) =>
      `${inner}${JSON.stringify(k)}: ${renderAlias(v as Record<string, unknown>, inner, unit, eol)}`,
  )
  return `{${eol}${members.join("," + eol)}${eol}${indent}}`
}

/**
 * The `$deprecated` value for a reason and a replacement token. The
 * replacement is the reason's first `{reference}`
 * (docs/adr/ADR-003-deprecation-replacement.md), so picking one swaps the
 * reason's first reference for it, or adds `use {…} instead` when it has none;
 * `""` leaves the reason naming none (docs/design.md § 11). `undefined` keeps
 * the reason as typed. No reason and no replacement is plain `true`.
 */
export function deprecatedValue(
  reason: string,
  replacement?: string,
): true | string {
  let text = reason.trim()
  const current = replacementKey(text)
  if (replacement === "" && current !== undefined) {
    const phrase = /(^|;\s*)use \{([^{}]+)\} instead(;\s*|$)/
    text = text
      .replace(phrase, (all, a: string, key: string, b: string) =>
        key.trim() !== current ? all : a && b ? "; " : "",
      )
      .replace(/\{+([^{}]+)\}+/g, "$1")
      .trim()
  } else if (replacement && current !== undefined && current !== replacement) {
    // A function, because `$$` or `$&` in a name is a pattern in a string.
    text = text.replace(/\{[^{}]+\}/, () => `{${replacement}}`)
  } else if (replacement && current === undefined) {
    const use = `use {${replacement}} instead`
    text = text ? `${text.replace(/[\s.;]+$/, "")}; ${use}` : use
  }
  return text || true
}

/**
 * Deprecate the token or group at `nodePath`. A new `$deprecated` goes in as
 * the node's first member, on a line of its own at that member's indent, so
 * the diff is that one added line: appended last, it would also rewrite the
 * line before it for the comma. An existing one has only its value replaced,
 * and a node written on one line stays on it (computeSetEdits).
 */
export function computeDeprecateEdits(
  text: string,
  nodePath: string[],
  reason: string,
  replacement?: string,
  format: FormattingOptions = inferFormat(text),
): Edit[] {
  const value = deprecatedValue(reason, replacement)
  const node = objectAt(text, nodePath)
  const first = node?.children?.[0]
  const has = node?.children?.some(
    p => p.children?.[0]?.value === "$deprecated",
  )
  const indent = first && indentOf(text, first)
  if (
    node &&
    first &&
    !has &&
    indent !== undefined &&
    /[\r\n]/.test(text.slice(node.offset, first.offset))
  ) {
    return [
      {
        offset: first.offset - indent.length,
        length: 0,
        content: `${indent}"$deprecated": ${JSON.stringify(value)},${format.eol ?? "\n"}`,
      },
    ]
  }
  return computeSetEdits(text, nodePath, "$deprecated", value, format)
}

/**
 * Point the reference string at `path` (a `{curly}` reference, or a `$ref`
 * pointer's string, as `deprecatedReferences` reports it) from `oldKey` to
 * `newKey`. A pointer keeps what follows the token path. No edit when the
 * string there does not name `oldKey` itself.
 */
export function computeRetargetEdits(
  text: string,
  path: Array<string | number>,
  oldKey: string,
  newKey: string,
): Edit[] {
  const root = parseTree(text)
  const node = root && findNodeAtLocation(root, path)
  if (node?.type !== "string") return []
  const next = renamedReference(String(node.value), target =>
    target === oldKey ? newKey : undefined,
  )
  return next === undefined
    ? []
    : [
        {
          offset: node.offset,
          length: node.length,
          content: JSON.stringify(next),
        },
      ]
}

/**
 * Swap two sibling properties (by key) within the object at `parentPath`.
 * Used for move-up / move-down: the separators stay put and only the two
 * property bodies trade places, so the diff is exactly the moved entries.
 */
export function computeSwapEdits(
  text: string,
  parentPath: string[],
  keyA: string,
  keyB: string,
): Edit[] {
  const root = parseTree(text)
  if (!root) return []
  const parent = parentPath.length ? findNodeAtLocation(root, parentPath) : root
  if (!parent || parent.type !== "object" || !parent.children) return []

  const findProp = (key: string) =>
    parent.children!.find(
      c => c.type === "property" && c.children?.[0]?.value === key,
    )

  const a = findProp(keyA)
  const b = findProp(keyB)
  if (!a || !b) return []

  const aText = text.substring(a.offset, a.offset + a.length)
  const bText = text.substring(b.offset, b.offset + b.length)
  return [
    { offset: a.offset, length: a.length, content: bText },
    { offset: b.offset, length: b.length, content: aText },
  ]
}

/**
 * Reorder the children of the group at `parentPath` so their keys follow
 * `order`. Only the non-`$` properties move; `$type`, `$description` and
 * friends keep their slots. Each moving property's full text (key, value,
 * comments inside it) is written into another property's range, so the
 * commas and whitespace between properties are untouched — the same trick
 * as computeSwapEdits, generalised to a permutation.
 */
export function computeReorderEdits(
  text: string,
  parentPath: string[],
  order: string[],
): Edit[] {
  const root = parseTree(text)
  if (!root) return []
  const parent = parentPath.length ? findNodeAtLocation(root, parentPath) : root
  if (!parent || parent.type !== "object" || !parent.children) return []

  const props = parent.children.filter(
    c =>
      c.type === "property" &&
      typeof c.children?.[0]?.value === "string" &&
      !(c.children[0].value as string).startsWith("$"),
  )
  const byKey = new Map(props.map(p => [p.children![0].value as string, p]))
  if (order.length !== props.length || order.some(k => !byKey.has(k))) return []

  const edits: Edit[] = []
  props.forEach((slot, i) => {
    const incoming = byKey.get(order[i])!
    if (incoming === slot) return
    edits.push({
      offset: slot.offset,
      length: slot.length,
      content: text.substring(
        incoming.offset,
        incoming.offset + incoming.length,
      ),
    })
  })
  return edits
}
