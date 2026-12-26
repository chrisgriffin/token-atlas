/**
 * The rows picked for a bulk edit (spec 177), apart from the one current row
 * the arrow keys move and the detail panel shows. Rows are named by dotted
 * path. The set may hold rows a filter hides; what acts on it asks for the
 * rows on show.
 */
export interface Picked {
  keys: ReadonlySet<string>
  /** Where a run started, and the row it reaches: Shift moves its far end. */
  anchor: string | null
  end: string | null
  /** What was picked before that run, which it only ever adds to. */
  base: ReadonlySet<string>
}

const EMPTY: ReadonlySet<string> = new Set()
export const NONE: Picked = {
  keys: EMPTY,
  anchor: null,
  end: null,
  base: EMPTY,
}

/** `key` in, or out again. */
export function toggle({ keys }: Picked, key: string): Picked {
  const next = new Set(keys)
  if (!next.delete(key)) next.add(key)
  return { keys: next, anchor: key, end: key, base: next }
}

/**
 * Every row of `order` from the current one to `to` that can be picked. While
 * the run's far end is still the current row it is the same run, so it can
 * shrink; a current row anywhere else starts a new one there.
 */
export function extend(
  was: Picked,
  order: string[],
  can: (key: string) => boolean,
  current: string | null,
  to: string,
): Picked {
  const same = was.end === current && order.includes(was.anchor ?? "")
  const from = order.includes(current ?? "") ? current! : to
  const anchor = same ? was.anchor! : from
  const base = same ? was.base : was.keys
  const [a, b] = [order.indexOf(anchor), order.indexOf(to)]
  const run = order.slice(Math.min(a, b), Math.max(a, b) + 1).filter(can)
  return { keys: new Set([...base, ...run]), anchor, end: to, base }
}

/** Every row of `order`, and what was picked before. */
export function all({ keys }: Picked, order: string[]): Picked {
  const next = new Set([...keys, ...order])
  return { keys: next, anchor: null, end: null, base: next }
}

/** Without the rows `has` no longer knows: renamed, deleted, or inherited now. */
export function keep(was: Picked, has: (key: string) => boolean): Picked {
  if ([...was.keys].every(has)) return was
  const only = (keys: ReadonlySet<string>) => new Set([...keys].filter(has))
  return { ...was, keys: only(was.keys), base: only(was.base) }
}
