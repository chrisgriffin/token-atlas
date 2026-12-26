import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Table } from "../../src/webview/components/Table"
import { rowWindow } from "../../src/webview/lib/rowWindow"
import type { TokenNode } from "../../src/core/types"
import { group, token } from "./fixtures"

/** Only the rows on screen are drawn (#157), and everything that reaches a row
 *  that is not still does. */

const HEIGHTS = { row: 10, heading: 20 }

describe("rowWindow (#157)", () => {
  /** What is drawn: `-n` a gap of n px, `s:a,b` section s with rows a and b. */
  const drawn = (
    sections: [heading: boolean, rows: number][],
    top: number,
    bottom: number,
    keep: { section: number; row: number }[] = [],
  ) =>
    rowWindow(
      sections.map(([heading, rows]) => ({ heading, rows })),
      HEIGHTS,
      { top, bottom },
      keep,
    ).map(block =>
      "gap" in block
        ? `-${block.gap}`
        : `${block.section}:${block.parts
            .map(p => ("gap" in p ? `-${p.gap}` : p.row))
            .join(",")}`,
    )

  it("draws the rows in the band, with gaps for the rest", () => {
    expect(drawn([[false, 10]], 0, 30)).toEqual(["0:0,1,2,-70"])
    expect(drawn([[false, 10]], 45, 60)).toEqual(["0:-40,4,5,-40"])
  })

  it("skips whole sections outside the band, as one gap each side", () => {
    // Each section is 20 + 2 * 10 = 40 px.
    const five: [boolean, number][] = Array.from({ length: 5 }, () => [true, 2])
    expect(drawn(five, 85, 115)).toEqual(["-80", "2:0,1", "-80"])
  })

  it("keeps the heading of a section scrolled into, and of one with no rows", () => {
    expect(drawn([[true, 100]], 520, 540)).toEqual(["0:-500,50,51,-480"])
    expect(
      drawn(
        [
          [true, 0],
          [true, 1],
        ],
        0,
        25,
      ),
    ).toEqual(["0:", "1:-10"])
  })

  it("draws a kept row wherever it is, once", () => {
    expect(
      drawn(
        [
          [false, 10],
          [true, 10],
          [true, 5],
        ],
        0,
        20,
        [
          { section: 0, row: 1 },
          { section: 0, row: 7 },
          { section: 2, row: 3 },
          { section: 2, row: 3 },
        ],
      ),
    ).toEqual(["0:0,1,-50,7,-20", "-120", "2:-30,3,-10"])
  })
})

const ROWS = 2000
const tokens = (name: string, from: number, count: number): TokenNode[] =>
  Array.from({ length: count }, (_, i) =>
    token([name, `t${from + i}`], from + i, { type: "number" }),
  )
const root = () =>
  group(
    [],
    [
      group(["a"], tokens("a", 0, ROWS / 2)),
      group(["b"], tokens("b", ROWS / 2, ROWS / 2)),
    ],
  )

/** How far the table is scrolled, as its wrapper's place in the window. */
let scrolled = 0
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
})
afterEach(() => {
  scrolled = 0
  cleanup()
  vi.restoreAllMocks()
})

const edits = {
  rename: vi.fn(),
  setValue: vi.fn(),
  setDescription: vi.fn(),
  reorder: vi.fn(),
}

function renderTable(selectedKey: string | null = null, rowHeight = 0) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const height = this.matches("tr.token")
        ? rowHeight
        : this.matches("tr.section")
          ? rowHeight * 2
          : 0
      return { top: -scrolled, height, width: 1000 } as DOMRect
    },
  )
  const props = {
    root: root(),
    aliasCandidates: [],
    query: "",
    scopePath: [],
    selectedKey,
    issues: new Map(),
    onSelect: vi.fn(),
    onOpen: vi.fn(),
    edits,
  }
  const view = render(<Table {...props} />)
  return {
    onSelect: props.onSelect,
    show: (next: Partial<typeof props>) =>
      view.rerender(<Table {...props} {...next} />),
  }
}
const scrollTo = (y: number) => {
  scrolled = y
  act(() => {
    fireEvent.scroll(document)
  })
}
const row = (key: string) =>
  document.querySelector<HTMLElement>(`tr[data-key="${key}"]`)
const drawnRows = () => [...document.querySelectorAll<HTMLElement>("tr.token")]

describe("a table of 2,000 rows (#157)", () => {
  it("draws the rows on screen, and the ones scrolled to", () => {
    renderTable()
    expect(drawnRows().length).toBeLessThan(150)
    expect(row("a.t0")).not.toBeNull()
    scrollTo(29 * 1500)
    expect(drawnRows().length).toBeLessThan(150)
    expect(row("a.t0")).toBeNull()
    expect(row("b.t1500")).not.toBeNull()
    // The group scrolled into keeps its heading, which pins under the header.
    expect(
      [...document.querySelectorAll("tr.section")].map(r => r.textContent),
    ).toEqual(["b"])
  })

  it("redraws for a taller window", () => {
    renderTable()
    const before = drawnRows().length
    const height = window.innerHeight
    window.innerHeight = height * 2
    act(() => {
      fireEvent(window, new Event("resize"))
    })
    expect(drawnRows().length).toBeGreaterThan(before)
    window.innerHeight = height
  })

  it("fills the space of the rows it leaves out, at the height they have", () => {
    renderTable(null, 50)
    const gaps = [...document.querySelectorAll<HTMLElement>("tr.gap td")]
    const gapHeight = gaps.reduce(
      (sum, td) => sum + parseFloat(td.style.height),
      0,
    )
    const headings = document.querySelectorAll("tr.section").length
    expect(gapHeight + drawnRows().length * 50 + headings * 100).toBe(
      ROWS * 50 + 2 * 100,
    )
  })

  it("reports every row to a screen reader, and each one's place", () => {
    renderTable()
    // The column header, two group headings, and the tokens.
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe(
      String(ROWS + 3),
    )
    const place = (el: Element | null) => el!.getAttribute("aria-rowindex")
    expect(place(document.querySelector("thead tr"))).toBe("1")
    expect(place(document.querySelector("tr.section"))).toBe("2")
    expect(place(row("a.t0"))).toBe("3")
    scrollTo(29 * 1500)
    expect(place(row("b.t1500"))).toBe("1504")
    expect(
      [...document.querySelectorAll("tr.gap")].every(
        r => r.getAttribute("aria-hidden") === "true",
      ),
    ).toBe(true)
  })

  it("brings a row into view when a key lands on it, or a selection is made elsewhere", () => {
    const seen: string[] = []
    Element.prototype.scrollIntoView = function (this: HTMLElement) {
      seen.push(this.dataset.key!)
    }
    const { onSelect, show } = renderTable("a.t5")
    expect(seen).toEqual(["a.t5"])
    const wrap = document.querySelector(".table-wrap")!
    fireEvent.keyDown(wrap, { key: "End" })
    expect(onSelect).toHaveBeenCalledWith(["b", "t1999"])
    expect(seen.at(-1)).toBe("b.t1999")
    fireEvent.keyDown(wrap, { key: "ArrowUp" })
    expect(seen.at(-1)).toBe("b.t1998")
    fireEvent.blur(wrap)
    show({ selectedKey: "a.t900" })
    expect(seen.at(-1)).toBe("a.t900")
    // Not again for a change that moves no row, which would fight the scroll.
    const calls = seen.length
    show({ selectedKey: "a.t900", issues: new Map() })
    expect(seen).toHaveLength(calls)
    Reflect.deleteProperty(Element.prototype, "scrollIntoView")
  })

  it("keeps the selected row, and Tab reaches its controls, when scrolled away", () => {
    renderTable("a.t3")
    scrollTo(29 * 1500)
    expect(row("a.t3")).not.toBeNull()
    expect(row("a.t4")).toBeNull()
    expect(
      row("a.t3")!.querySelectorAll('[tabindex="0"]').length,
    ).toBeGreaterThan(0)
  })

  it("keeps a row being edited, with what was typed", () => {
    renderTable()
    fireEvent.focus(row("a.t2")!.querySelector(".value-cell .cell")!)
    const input = row("a.t2")!.querySelector("input")!
    input.focus()
    fireEvent.change(input, { target: { value: "41" } })
    scrollTo(29 * 1500)
    fireEvent.keyDown(row("a.t2")!.querySelector("input")!, { key: "Enter" })
    expect(edits.setValue).toHaveBeenCalledWith(["a", "t2"], 41)
  })

  it("keeps a row being dragged", () => {
    renderTable()
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn() }
    fireEvent.dragStart(row("a.t1")!.querySelector(".grip")!, { dataTransfer })
    scrollTo(29 * 1500)
    expect(row("a.t1")).not.toBeNull()
  })

  it("filters over every token, drawn or not", () => {
    const { show } = renderTable()
    show({ query: "t1999" })
    expect(drawnRows().map(r => r.dataset.key)).toEqual(["b.t1999"])
  })
})
