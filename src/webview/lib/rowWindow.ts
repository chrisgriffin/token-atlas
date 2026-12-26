/**
 * Which of the table's rows to draw: the ones in a band of its height, plus
 * any that must stay (the selected row, one being edited or dragged). What is
 * left out becomes a gap of the same height, so nothing moves.
 */

/** A group's section: a heading, when it has one, over its rows. */
export interface SectionSize {
  heading: boolean
  rows: number
}

export interface RowHeights {
  row: number
  heading: number
}

/** A row, by its place in the section, or `gap` px standing in for some. */
type Part = { row: number } | { gap: number }

/** A section to draw, by its place in the list, or `gap` px of whole ones. */
type Block = { section: number; parts: Part[] } | { gap: number }

export function rowWindow(
  sections: readonly SectionSize[],
  heights: RowHeights,
  band: { top: number; bottom: number },
  keep: readonly { section: number; row: number }[],
): Block[] {
  const blocks: Block[] = []
  let y = 0
  let skipped = 0
  sections.forEach(({ heading, rows }, section) => {
    const first = y + (heading ? heights.heading : 0)
    const end = first + rows * heights.row
    const inBand = end > band.top && y < band.bottom
    const at = (px: number) =>
      Math.max(0, Math.min(rows, (px - first) / heights.row))
    const from = Math.floor(at(band.top))
    const to = inBand ? Math.ceil(at(band.bottom)) : from
    const drawn = new Set(
      keep.filter(k => k.section === section).map(k => k.row),
    )
    for (let row = from; row < to; row++) drawn.add(row)
    if (!inBand && !drawn.size) {
      skipped += end - y
    } else {
      if (skipped) blocks.push({ gap: skipped })
      skipped = 0
      const parts: Part[] = []
      let next = 0
      for (const row of [...drawn].sort((a, b) => a - b)) {
        if (row > next) parts.push({ gap: (row - next) * heights.row })
        parts.push({ row })
        next = row + 1
      }
      if (rows > next) parts.push({ gap: (rows - next) * heights.row })
      blocks.push({ section, parts })
    }
    y = end
  })
  if (skipped) blocks.push({ gap: skipped })
  return blocks
}
