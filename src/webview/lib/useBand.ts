import { useLayoutEffect, useState, type RefObject } from "react"
import type { RowHeights } from "./rowWindow"

/** The band moves in steps this tall, so a small scroll draws nothing new,
 *  and reaches a step past the screen on each side. */
const STEP = 400

/** The part of the table at `ref` to draw: what is on screen, and a margin. */
export function useBand(ref: RefObject<HTMLElement | null>) {
  const [band, setBand] = useState(() => bandAt(0))
  useLayoutEffect(() => {
    const follow = () => {
      const next = bandAt(-ref.current!.getBoundingClientRect().top)
      setBand(was =>
        was.top === next.top && was.bottom === next.bottom ? was : next,
      )
    }
    follow()
    // Capture: whichever element around the table scrolls, not the document.
    document.addEventListener("scroll", follow, true)
    window.addEventListener("resize", follow)
    return () => {
      document.removeEventListener("scroll", follow, true)
      window.removeEventListener("resize", follow)
    }
  }, [ref])
  return band
}

const bandAt = (scrolled: number) => {
  const top = (Math.floor(Math.max(0, scrolled) / STEP) - 1) * STEP
  return { top, bottom: top + window.innerHeight + 3 * STEP }
}

/** The heights rows are drawn at, which follow the person's font settings;
 *  until one is drawn, those the default fonts give. */
export function useRowHeights(ref: RefObject<HTMLElement | null>): RowHeights {
  const [heights, setHeights] = useState<RowHeights>({ row: 29, heading: 34 })
  useLayoutEffect(() => {
    const drawn = (kind: string) =>
      ref.current!.querySelector(kind)?.getBoundingClientRect().height
    const row = drawn("tr.token") || heights.row
    const heading = drawn("tr.section") || heights.heading
    if (row !== heights.row || heading !== heights.heading)
      setHeights({ row, heading })
  })
  return heights
}
