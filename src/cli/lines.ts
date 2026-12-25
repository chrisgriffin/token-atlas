/** The lines a set of edits changes, for a person to read before they are written. */
import { applyEdits, type Edit } from "jsonc-parser"
import type { SourceFile } from "./workspace"

/** The offset each line of `text` starts at. */
export function lineStarts(text: string): number[] {
  return [0, ...[...text.matchAll(/\n/g)].map(m => m.index + 1)]
}

/** Every line the edits touch, as it is and as it would be. */
export function changedLines(edits: Map<SourceFile, Edit[]>): string {
  const out: string[] = []
  for (const [{ uri, text }, list] of edits) {
    const starts = lineStarts(text)
    const lineAt = (offset: number) =>
      starts.filter(s => s <= offset).length - 1
    const blocks: { first: number; last: number; edits: Edit[] }[] = []
    for (const e of [...list].sort((a, b) => a.offset - b.offset)) {
      const [first, last] = [lineAt(e.offset), lineAt(e.offset + e.length)]
      const open = blocks.at(-1)
      if (open && first <= open.last) {
        open.last = Math.max(open.last, last)
        open.edits.push(e)
      } else blocks.push({ first, last, edits: [e] })
    }
    for (const { first, last, edits: inside } of blocks) {
      const base = starts[first]
      const before = text.slice(base, starts[last + 1]).trimEnd()
      const after = applyEdits(
        before,
        inside.map(e => ({ ...e, offset: e.offset - base })),
      )
      const lines = (sign: string, block: string) =>
        block.split(/\r?\n/).map(line => `${sign} ${line}`)
      out.push(
        "",
        `${uri}:${first + 1}`,
        ...lines("-", before),
        ...lines("+", after),
      )
    }
  }
  return out.map(line => `${line}\n`).join("")
}
