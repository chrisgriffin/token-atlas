/** The rows the token table shows, one section per group. */
import type { GroupNode, TokenNode } from "../../core/types"
import { findGroup } from "./groups"

/** A token row; `group` is its parent's path below the scope, empty for the
 *  scope's own tokens. */
export type Row = { node: TokenNode; key: string; group: string[] }

/** A group's rows, and the heading over them unless it is the scope itself. */
export interface Section {
  group: string[]
  rows: Row[]
  heading: boolean
  /** Its first row's place in the whole table, from 1. */
  index: number
}

/** The group the table is scoped to. One that has since been renamed or
 *  deleted falls back to the document. */
export const scopeOf = (root: GroupNode, path: string[]): GroupNode =>
  path.length ? (findGroup(root, path) ?? root) : root

/**
 * Every token under `scope`, one section per group, as Figma's variables
 * table does: the Tokens panel does the navigating, so the table never nests.
 * A group's own tokens come before its subgroups, so each section's rows are
 * contiguous siblings and a row shows only the name you edit. A group with
 * nothing in it gets an empty section, or it could not be seen or opened at
 * all. `q` is the filter, lowercase.
 */
export function sectionsOf(scope: GroupNode, q: string): Section[] {
  const out: Section[] = []
  // The column header is the table's first row to a screen reader.
  let index = 2
  const walk = (group: GroupNode, prefix: string[]) => {
    const rows: Row[] = []
    for (const child of group.children) {
      if (child.kind !== "token") continue
      const key = child.path.join(".")
      if (q && !key.toLowerCase().includes(q)) continue
      rows.push({ node: child, key, group: prefix })
    }
    if (rows.length || (!q && prefix.length && !group.children.length)) {
      out.push({ group: prefix, rows, index, heading: prefix.length > 0 })
      index += Number(prefix.length > 0) + rows.length
    }
    for (const child of group.children)
      if (child.kind === "group") walk(child, [...prefix, child.name])
  }
  walk(scope, [])
  return out
}
