import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

vi.mock("../../src/webview/vscodeApi", () => ({ post: vi.fn() }))

import { Table } from "../../src/webview/components/Table"
import type { ColumnWidths } from "../../src/shared/protocol"
import { sampleRoot } from "./fixtures"
import "../../src/webview/styles"

/**
 * #171: side by side, the mode columns keep a readable width; past the view
 * the table scrolls sideways under the Name column. jsdom has no layout, so
 * the view's width is a stub and what is asserted is the widths the table
 * asks for, and the pinned cells' position, place in the stack and colors.
 */

let view = 815
beforeEach(() => {
  view = 815
  globalThis.ResizeObserver = class {
    constructor(private readonly report: (e: unknown[]) => void) {}
    observe() {
      this.report([{ contentRect: { width: view } }])
    }
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.setPointerCapture = vi.fn()
  // jsdom has no PointerEvent, so fireEvent.pointer* would drop clientX.
  globalThis.PointerEvent ??=
    class extends MouseEvent {} as unknown as typeof PointerEvent
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const SEVEN = ["light", "dark", "dim", "print", "sepia", "high", "low"]

function renderTable(shown?: string[], columnWidths: ColumnWidths = {}) {
  const onColumnWidths = vi.fn()
  render(
    <Table
      root={sampleRoot()}
      aliasCandidates={[]}
      query=""
      scopePath={[]}
      selectedKey="space.md"
      issues={new Map()}
      onSelect={vi.fn()}
      onOpen={vi.fn()}
      edits={{
        rename: vi.fn(),
        setValue: vi.fn(),
        setDescription: vi.fn(),
        reorder: vi.fn(),
      }}
      columnWidths={columnWidths}
      onColumnWidths={onColumnWidths}
      modes={
        shown && {
          own: shown[0],
          inline: true,
          values: {},
          shown,
          setValue: vi.fn(),
        }
      }
    />,
  )
  return onColumnWidths
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!
const table = () => $("table.tokens")
const scrolls = () => table().classList.contains("scrolls")
/** What the table asks for: its own least width, and its Name column's. */
const asked = () => [
  table().style.minWidth,
  table().style.getPropertyValue("--name-width"),
]
const nameCol = () => $("col").style.width

describe("a table with more mode columns than fit (#171)", () => {
  it("asks for 180px a mode beside Name, Type and the edit button", () => {
    renderTable(SEVEN)
    // 24% of the view, not of the table: 196 + 7 × 180 + 110 + 40.
    expect(asked()).toEqual(["1606px", "196px"])
    expect(nameCol()).toBe("var(--name-width)")
  })

  it("starts to scroll one pixel short of what the columns need", () => {
    // 24% of 671 is 161, and 2 × 180 + 110 + 40 more is the 671 there is.
    view = 671
    renderTable(["light", "dark"])
    expect(scrolls()).toBe(false)
    expect(nameCol()).toBe("24%")
    cleanup()
    view = 670
    renderTable(["light", "dark"])
    expect(asked()).toEqual(["671px", "161px"])
  })

  it("counts Description, which shares the modes' width, once a wide Name leaves too little", () => {
    view = 1000
    renderTable(["light", "dark"])
    expect(
      screen.getByRole("columnheader", { name: "Description" }),
    ).toBeTruthy()
    expect(scrolls()).toBe(false)
    cleanup()
    renderTable(["light", "dark"], { name: 500 })
    expect(asked()).toEqual(["1190px", "500px"])
  })

  it("gives names no less than 160px by default, however narrow the view", () => {
    view = 500
    renderTable(["light", "dark"])
    expect(asked()).toEqual(["670px", "160px"])
  })

  it("resizes Name from the width it is drawn at when the view holds less than 160px", () => {
    // 300 - 40 edit - 120 leaves Name 140px, under the 160px floor.
    view = 300
    const saved = renderTable(["light", "dark"])
    expect(asked()[1]).toBe("140px")
    const handle = screen.getByRole("separator", { name: "Resize Name column" })
    expect(handle.getAttribute("aria-valuenow")).toBe("140")
    fireEvent.keyDown(handle, { key: "ArrowLeft" })
    expect(saved).toHaveBeenCalledExactlyOnceWith({ name: 124 })
  })

  it("leaves room beside a wide saved Name in a narrow view", () => {
    view = 400
    renderTable(SEVEN, { name: 900 })
    // 400 - 40 edit - 120: Type is not shown this narrow.
    expect(asked()[1]).toBe("240px")
  })

  it("stacks the pinned cells: names, group headings, column headings, then Name's own", () => {
    renderTable(SEVEN)
    const [name, group, heading, corner] = [
      "tr.token td",
      "tr.section th",
      "thead th:nth-child(2)",
      "thead th",
    ].map(selector => getComputedStyle($(selector)))
    for (const cell of [name, corner]) {
      expect(cell.position).toBe("sticky")
      expect(cell.left).toBe("0px")
    }
    expect(
      [name, group, heading, corner].map(cell => Number(cell.zIndex)),
    ).toEqual([1, 2, 3, 4])
    expect(getComputedStyle($("tr.token td:nth-child(2)")).position).toBe("")
  })

  it("keeps a group's names in view, in an element as wide as they are", () => {
    renderTable(SEVEN)
    const path = $("tr.section .section-path")
    expect(path.textContent).toBe("color/brand")
    expect(getComputedStyle(path).position).toBe("sticky")
    // A hidden overflow would make the cell the scroller the names stick to.
    expect(getComputedStyle($("tr.section th")).overflow).toBe("clip")
  })

  it("resizes Name live, and goes back when the drag is canceled, saving nothing", () => {
    const saved = renderTable(SEVEN, { name: 200 })
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ width: 200, height: 0, top: 0 }) as DOMRect,
    )
    const handle = screen.getByRole("separator", { name: "Resize Name column" })
    fireEvent.pointerDown(handle, { clientX: 100 })
    fireEvent.pointerMove(handle, { clientX: 160 })
    expect(asked()).toEqual(["1670px", "260px"])
    fireEvent.pointerCancel(handle)
    expect(asked()).toEqual(["1610px", "200px"])
    expect(saved).not.toHaveBeenCalled()
    fireEvent.pointerDown(handle, { clientX: 100 })
    fireEvent.pointerUp(handle, { clientX: 130 })
    expect(saved).toHaveBeenCalledExactlyOnceWith({ name: 230 })
  })

  it("counts Type as wide as it is drawn, whatever another file's resize saved", () => {
    // Type resizes, and takes its saved width, only beside a Description.
    renderTable(SEVEN, { type: 300 })
    expect(asked()).toEqual(["1606px", "196px"])
    cleanup()
    view = 1000
    renderTable(["light", "dark"], { name: 400, type: 300 })
    expect(asked()).toEqual(["1280px", "400px"])
  })

  it("brings a control the keyboard reaches clear of the names, and moves nothing under a press", () => {
    renderTable(SEVEN)
    const edit = $("tr.token.active button.edit")
    const name = $("tr.token.active .cell")
    const into = (edit.scrollIntoView = name.scrollIntoView = vi.fn())
    fireEvent.pointerDown(edit)
    fireEvent.focus(edit)
    fireEvent.keyDown(edit, { key: "Tab" })
    fireEvent.focus(name)
    expect(into).not.toHaveBeenCalled()
    fireEvent.focus(edit)
    expect(into).toHaveBeenCalledExactlyOnceWith({
      block: "nearest",
      inline: "nearest",
    })
    expect(getComputedStyle(edit).scrollMarginLeft).toContain("--name-width")
  })

  it("stays where it is scrolled to when an edit ends", () => {
    renderTable(SEVEN)
    const focus = vi.spyOn($(".table-wrap"), "focus")
    fireEvent.focus($("tr.token.active .value-cell .cell"))
    fireEvent.keyDown($("input.inline"), { key: "Escape" })
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })

  it("keeps the detail panel over every pinned heading", () => {
    renderTable(SEVEN)
    const layer = (className: string) => {
      const el = document.body.appendChild(document.createElement("div"))
      el.className = className
      const { zIndex } = getComputedStyle(el)
      el.remove()
      return Number(zIndex)
    }
    const top = Number(getComputedStyle($("thead th")).zIndex)
    expect(layer("panel")).toBeGreaterThan(top)
    expect(layer("panel-resizer")).toBeGreaterThan(layer("panel"))
  })
})

describe("a table that fits (#171)", () => {
  it.each([
    ["one value column, however narrow", undefined, 300],
    ["one mode at a time", ["dark"], 300],
    ["modes with room to spare", ["light", "dark"], 1000],
  ])("pins nothing and asks for no width: %s", (_, shown, width) => {
    view = width
    renderTable(shown)
    expect(table().className).toBe("tokens")
    expect(table().getAttribute("style")).toBeNull()
    expect(getComputedStyle($("tr.token td")).position).toBe("")
    expect(getComputedStyle($("thead th")).zIndex).toBe("1")
    expect(nameCol()).toBe(shown && width === 1000 ? "24%" : "36%")
  })
})
