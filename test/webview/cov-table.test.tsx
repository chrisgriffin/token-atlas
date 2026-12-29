import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Table, type TableModes } from "../../src/webview/components/Table"
import { group, sampleRoot, token } from "./fixtures"
import type { TokenType } from "../../src/core/types"

/**
 * The table paths its own suites leave out: drag and drop, the refusals of an
 * in-place edit, mode cells with nothing to show, the alias popover's keys,
 * and a resize before the table has been measured.
 */

/** Width the ResizeObserver stub reports; undefined never reports one. */
let measured: number | undefined

beforeEach(() => {
  measured = 1000
  globalThis.ResizeObserver = class {
    constructor(private cb: ResizeObserverCallback) {}
    observe() {
      if (measured !== undefined)
        this.cb(
          [{ contentRect: { width: measured } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        )
    }
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.setPointerCapture = vi.fn()
  // jsdom has no DragEvent, so fireEvent.drag* would drop clientY.
  globalThis.DragEvent ??= class extends MouseEvent {} as typeof DragEvent
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const edits = () => ({
  rename: vi.fn(),
  setValue: vi.fn(),
  setDescription: vi.fn(),
  reorder: vi.fn(),
})

function renderTable(props: Partial<Parameters<typeof Table>[0]> = {}) {
  const e = edits()
  const onSelect = vi.fn()
  const onOpen = vi.fn()
  const element = (p: Partial<Parameters<typeof Table>[0]>) => (
    <Table
      root={sampleRoot()}
      aliasCandidates={[]}
      query=""
      scopePath={[]}
      selectedKey={null}
      issues={new Map()}
      onSelect={onSelect}
      onOpen={onOpen}
      edits={e}
      {...props}
      {...p}
    />
  )
  const result = render(element({}))
  return {
    ...result,
    edits: e,
    onSelect,
    onOpen,
    rerenderWith: (p: Partial<Parameters<typeof Table>[0]>) =>
      result.rerender(element(p)),
  }
}

const rows = () => [...document.querySelectorAll<HTMLElement>("tr.token")]
/** sampleRoot's rows: color.brand.primary, color.brand.accent, space.md. */
const [PRIMARY, ACCENT, MD] = [0, 1, 2]
const wrap = () => document.querySelector<HTMLElement>(".table-wrap")!

describe("Table keyboard with no rows", () => {
  it("moves nowhere and opens nothing when the only section is an empty group", () => {
    const { onSelect, onOpen } = renderTable({
      root: group([], [group(["empty"], [])]),
    })
    fireEvent.keyDown(wrap(), { key: "ArrowDown" })
    fireEvent.keyDown(wrap(), { key: "Enter" })
    expect(onSelect).not.toHaveBeenCalled()
    expect(onOpen).not.toHaveBeenCalled()
  })
})

describe("Table drag and drop", () => {
  const dataTransfer = () => ({
    effectAllowed: "",
    dropEffect: "",
    setData: vi.fn(),
    setDragImage: vi.fn(),
  })
  const grip = (i: number) => rows()[i].querySelector(".grip")!
  const start = (i: number) => {
    const dt = dataTransfer()
    fireEvent.dragStart(grip(i), { dataTransfer: dt })
    return dt
  }
  const over = (i: number, clientY: number) =>
    fireEvent.dragOver(rows()[i], { dataTransfer: dataTransfer(), clientY })
  const drop = (i: number) =>
    fireEvent.drop(rows()[i], { dataTransfer: dataTransfer() })

  it("ignores a drag over or drop with no drag of its own in progress", () => {
    const { edits } = renderTable()
    over(ACCENT, 10)
    drop(ACCENT)
    expect(rows()[ACCENT].className).toBe("token")
    expect(edits.reorder).not.toHaveBeenCalled()
  })

  it("drags the whole row, marks where it would land, and reorders on drop", () => {
    const { edits } = renderTable()
    const dt = start(PRIMARY)
    expect(dt.setData).toHaveBeenCalledWith("text/plain", "color.brand.primary")
    expect(dt.setDragImage).toHaveBeenCalledWith(rows()[PRIMARY], 0, 0)
    expect(dt.effectAllowed).toBe("move")
    expect(rows()[PRIMARY].className).toContain("dragging")

    // Onto itself, or into another group: no drop target.
    over(PRIMARY, 10)
    over(MD, 10)
    expect(rows()[PRIMARY].className).not.toContain("drop-")
    expect(rows()[MD].className).not.toContain("drop-")

    over(ACCENT, 10)
    expect(rows()[ACCENT].className).toContain("drop-after")
    over(ACCENT, 10)
    expect(rows()[ACCENT].className).toContain("drop-after")
    over(ACCENT, 0)
    expect(rows()[ACCENT].className).toContain("drop-before")
    over(ACCENT, 10)

    drop(MD)
    drop(PRIMARY)
    expect(edits.reorder).not.toHaveBeenCalled()
    drop(ACCENT)
    expect(edits.reorder).toHaveBeenCalledWith(
      ["color", "brand"],
      ["accent", "primary"],
    )
    expect(rows()[PRIMARY].className).not.toContain("dragging")
  })

  it("writes nothing for a drop that leaves the order as it is", () => {
    const { edits } = renderTable()
    start(PRIMARY)
    over(ACCENT, 0)
    drop(ACCENT)
    expect(edits.reorder).not.toHaveBeenCalled()
    expect(rows()[ACCENT].className).not.toContain("drop-")
  })

  it("clears the drag when it ends without a drop", () => {
    renderTable()
    start(PRIMARY)
    fireEvent.dragEnd(grip(PRIMARY))
    expect(rows()[PRIMARY].className).not.toContain("dragging")
  })
})

describe("Table rows", () => {
  it("marks warnings only with the warning icon and counts them", () => {
    renderTable({
      issues: new Map([
        [
          "color.brand.primary",
          [
            { severity: "warning", path: [], message: "one" },
            { severity: "warning", path: [], message: "two" },
          ],
        ],
      ]),
    })
    const mark = rows()[PRIMARY].querySelector(".issue-mark")!
    expect(mark.className).toContain("sev-warning")
    expect(mark.getAttribute("aria-label")).toBe("2 problems")
    expect(mark.getAttribute("title")).toBe("one\ntwo")
  })

  it("does not open the panel on a double click inside an editable cell", () => {
    const { onOpen } = renderTable()
    fireEvent.doubleClick(rows()[PRIMARY].querySelector(".name-cell .cell")!)
    expect(onOpen).not.toHaveBeenCalled()
  })

  const renameTo = (i: number, name: string) => {
    act(() => rows()[i].querySelector<HTMLElement>(".name-cell .cell")!.focus())
    const input = document.activeElement as HTMLInputElement
    fireEvent.change(input, { target: { value: name } })
    fireEvent.keyDown(input, { key: "Enter" })
    return input
  }

  it("refuses a name with a dot or a brace, and any rename of an inherited token", () => {
    const { edits } = renderTable({
      root: group(
        [],
        [
          token(["a"], 1, { type: "number" as TokenType }),
          token(["b"], 1, {
            type: "number" as TokenType,
            inheritedFrom: "base.b",
          }),
        ],
      ),
    })
    for (const name of ["x.y", "{x}", "x}"]) {
      const input = renameTo(0, name)
      expect(input.className).toContain("bad")
      fireEvent.keyDown(input, { key: "Escape" })
    }
    expect(renameTo(1, "c").className).toContain("bad")
    expect(edits.rename).not.toHaveBeenCalled()
  })

  it("refuses a value its type cannot read", () => {
    const { edits } = renderTable()
    act(() => rows()[PRIMARY].querySelectorAll<HTMLElement>(".cell")[1].focus())
    const input = document.activeElement as HTMLInputElement
    fireEvent.change(input, { target: { value: "not a colour" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(input.className).toContain("bad")
    expect(edits.setValue).not.toHaveBeenCalled()
  })

  it("says an alias that resolves to nothing is unresolved", () => {
    renderTable({
      root: group(
        [],
        [token(["a"], "{missing}", { type: "color" as TokenType })],
      ),
    })
    expect(rows()[0].querySelector(".resolved.sev-error")!.textContent).toBe(
      "unresolved",
    )
  })
})

describe("Table mode columns", () => {
  it("shows a dash for a context with no value, and names an unresolved alias in its tooltip", () => {
    const modes: TableModes = {
      own: "light",
      values: {
        dark: { "space.md": { value: "{nope}" } },
      },
      shown: ["light", "dark", "dim"],
      setValue: vi.fn(),
    }
    renderTable({ modes, scopePath: ["space"] })
    const cells = rows()[0].querySelectorAll("td")
    const dark = cells[2].querySelector(".cell")!
    expect(dark.getAttribute("title")).toBe(
      "nope → unresolved\nRead-only: this mode has no file of yours to write",
    )
    const dim = cells[3].querySelector(".cell")!
    expect(dim.textContent).toBe("—")
    expect(dim.getAttribute("title")).toBe(
      "Read-only: this mode has no file of yours to write",
    )
  })
})

describe("Table alias popover", () => {
  const typed = (path: string[], value: unknown) =>
    token(path, value, { type: "number" as TokenType })
  const candidates = [typed(["n", "a"], 1), typed(["n", "b"], 2)]
  const tableOf = (tokens = candidates) => ({
    root: group([], [group(["n"], tokens)]),
    aliasCandidates: tokens,
  })
  const trigger = (i = 0) =>
    rows()[i].querySelector<HTMLElement>("button.alias-trigger")!
  const popover = () => document.querySelector(".alias-popover")

  it("writes the picked reference and closes", () => {
    const { edits } = renderTable(tableOf())
    fireEvent.click(trigger())
    fireEvent.click(screen.getByText("n.b"))
    expect(edits.setValue).toHaveBeenCalledWith(["n", "a"], "{n.b}")
    expect(popover()).toBeNull()
  })

  it("stays open for a mousedown inside it and closes for one outside", () => {
    renderTable(tableOf())
    fireEvent.click(trigger())
    fireEvent.mouseDown(screen.getByText("n.b"))
    expect(popover()).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(popover()).toBeNull()
  })

  it("closes on Escape and stays open on other keys", () => {
    renderTable(tableOf())
    fireEvent.click(trigger())
    fireEvent.keyDown(popover()!, { key: "x" })
    expect(popover()).toBeTruthy()
    fireEvent.keyDown(popover()!, { key: "Escape" })
    expect(popover()).toBeNull()
  })

  it("names no type on an untyped token's trigger", () => {
    const untyped = [token(["n", "a"], 1), token(["n", "b"], 2)]
    renderTable(tableOf(untyped))
    expect(trigger().title).toBe("Alias to another token")
  })

  it("goes away, and ignores a scroll, once nothing is left to alias", () => {
    const { rerenderWith } = renderTable(tableOf())
    fireEvent.click(trigger())
    rerenderWith({ aliasCandidates: [] })
    expect(popover()).toBeNull()
    expect(trigger()).toBeNull()
    fireEvent.scroll(document)
    expect(popover()).toBeNull()
  })
})

describe("Table column resizer", () => {
  const resizer = (label: string) =>
    screen.getByRole("separator", { name: `Resize ${label} column` })

  it("starts a keyboard resize from the rendered width before the table is measured", () => {
    measured = undefined
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 200,
    } as DOMRect)
    const onColumnWidths = vi.fn()
    // Value and Type saved, so the Name column's cap is finite unmeasured.
    const columnWidths = { value: 300, type: 100 }
    renderTable({ onColumnWidths, columnWidths })
    fireEvent.keyDown(resizer("Name"), { key: "ArrowRight" })
    expect(onColumnWidths).toHaveBeenCalledWith({ ...columnWidths, name: 216 })
  })

  it("ignores other keys and a release with no drag", () => {
    const onColumnWidths = vi.fn()
    renderTable({ onColumnWidths })
    fireEvent.keyDown(resizer("Name"), { key: "a" })
    fireEvent.pointerUp(resizer("Name"))
    expect(onColumnWidths).not.toHaveBeenCalled()
  })

  it("resizes with nothing to save the widths to", () => {
    renderTable()
    const name = resizer("Name")
    const before = name.getAttribute("aria-valuenow")
    fireEvent.keyDown(name, { key: "ArrowRight" })
    expect(name.getAttribute("aria-valuenow")).toBe(before)
  })
})
