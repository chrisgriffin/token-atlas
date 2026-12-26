/**
 * Bulk edit (spec 177): every way of picking rows in the table, which rows can
 * be picked, and the bar that changes them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"

vi.mock("../../src/webview/vscodeApi", () => ({
  post: vi.fn(),
  getPanelWidth: vi.fn(),
  getSelectedPath: vi.fn(),
  setPanelWidthState: vi.fn(),
  setSelectedPathState: vi.fn(),
}))

import { expandExtends, validate } from "../../src/core"
import { parseTokens } from "../../src/core/parse"
import { COMPOSITE_TYPES, PRIMITIVE_TYPES } from "../../src/core/types"
import { resolveAliases } from "../../src/core/resolve"
import { App } from "../../src/webview/App"
import { Table } from "../../src/webview/components/Table"
import { DEFAULT_SETTINGS } from "../../src/webview/lib/settings"
import { post } from "../../src/webview/vscodeApi"

const FILE = {
  color: {
    $type: "color",
    red: { $value: "#f00" },
    green: { $value: "#0f0" },
    blue: { $value: "#00f" },
    old: { $value: "#999", $deprecated: "Use blue." },
  },
  copy: { $extends: "{color}", pink: { $value: "#f0c" } },
  size: { fresh: { $value: 0 }, sm: { $type: "number", $value: 4 } },
}

/** What the host sends for `file`. */
function show(file: unknown, workflow = false, type = "init") {
  const model = parseTokens(JSON.stringify(file))
  expandExtends(model.root)
  resolveAliases(model)
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type,
          uri: "file:///t.json",
          model,
          validation: validate(model),
          externalTokens: [],
          settings: { ...DEFAULT_SETTINGS, deprecationWorkflow: workflow },
          scope: [],
          columnWidths: {},
        },
      }),
    )
  })
}

const row = (key: string) =>
  document.querySelector<HTMLElement>(`tr[data-key="${key}"]`)!
const wrap = () => document.querySelector<HTMLElement>(".table-wrap")!
const box = (key: string) => within(row(key)).queryByRole("checkbox")
const press = (key: string, init = {}) =>
  fireEvent.keyDown(wrap(), { key, ...init })
/** The rows whose boxes are checked, in the table's order. */
const picked = () =>
  [...document.querySelectorAll<HTMLElement>("tr.token")]
    .map(tr => tr.dataset.key!)
    .filter(key => box(key)?.getAttribute("aria-checked") === "true")
const bar = () => screen.queryByRole("toolbar", { name: "Selected tokens" })
const posted = () =>
  vi
    .mocked(post)
    .mock.calls.map(([msg]) => msg)
    .filter(msg => msg.type !== "ready")

/** A real click on `el`: a press the row may refuse, which would else focus it. */
function click(el: Element, init = {}) {
  const down = createEvent.mouseDown(el, init)
  fireEvent(el, down)
  if (!down.defaultPrevented)
    act(() => el.closest<HTMLElement>("[tabindex]")?.focus())
  fireEvent.click(el, init)
}

/** Lets the page notice what the last action removed. */
const settled = () => act(async () => {})

/** The bar's Delete is focused, then its row goes while another window has focus. */
async function deleteUnseen() {
  click(box("size.sm")!)
  act(() => screen.getByRole("button", { name: "Delete…" }).focus())
  const has = vi.spyOn(document, "hasFocus").mockReturnValue(false)
  const { sm: _, ...size } = FILE.size
  show({ ...FILE, size }, false, "update")
  await settled()
  has.mockRestore()
}

beforeEach(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
  // jsdom says no when nothing is focused; a browser goes by the window.
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  render(<App />)
  show(FILE)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe("picking rows", () => {
  it("a row's checkbox picks it and lets it go, and starts no edit", () => {
    click(box("color.red")!)
    click(box("color.blue")!)
    expect(picked()).toEqual(["color.red", "color.blue"])
    expect(box("color.red")!.getAttribute("aria-label")).toBe("Select red")
    click(box("color.red")!)
    expect(picked()).toEqual(["color.blue"])
    expect(document.querySelector("input.inline")).toBeNull()
  })

  it.each(["metaKey", "ctrlKey"])("a click with %s on any cell does", key => {
    for (const cell of row("color.red").querySelectorAll("td .cell, td button"))
      if (!cell.matches(".pick")) {
        click(cell, { [key]: true })
        expect(picked()).toEqual(["color.red"])
        click(cell, { [key]: true })
        expect(picked()).toEqual([])
      }
    expect(document.querySelector("input.inline")).toBeNull()
    expect(document.querySelector(".panel")).toBeNull()
  })

  it("Shift picks every row from the current one, and a shorter run lets the rest go", () => {
    const cell = (key: string) => row(key).querySelector(".cell")!
    click(cell("color.red"), { metaKey: true })
    click(cell("color.old"), { shiftKey: true })
    expect(picked()).toEqual([
      "color.red",
      "color.green",
      "color.blue",
      "color.old",
    ])
    click(box("color.green")!, { shiftKey: true })
    expect(picked()).toEqual(["color.red", "color.green"])
  })

  it("Shift counts from the row last clicked, whether or not it was picked", () => {
    click(row("size.sm").querySelector(".type-cell")!)
    expect(picked()).toEqual([])
    click(box("color.red")!)
    click(row("color.blue").querySelector(".type-cell")!)
    click(box("color.old")!, { shiftKey: true })
    expect(picked()).toEqual(["color.red", "color.blue", "color.old"])
  })

  it("with no current row, Shift picks the one clicked", () => {
    click(box("color.green")!, { shiftKey: true })
    expect(picked()).toEqual(["color.green"])
  })

  it("a plain click still edits, and leaves what is picked alone", () => {
    click(box("color.red")!)
    click(row("color.green").querySelector(".cell")!)
    expect(row("color.green").querySelector("input.inline")).not.toBeNull()
    expect(picked()).toEqual(["color.red"])
  })

  it("keeps Shift and Cmd for the text while a cell is being edited", () => {
    click(row("color.green").querySelector(".cell")!)
    click(row("color.green").querySelector("input.inline")!, { shiftKey: true })
    expect(picked()).toEqual([])
  })

  it("Space picks the current row, and Shift with an arrow key grows and shrinks the run", () => {
    press(" ")
    expect(picked()).toEqual([])
    press("ArrowDown")
    press(" ")
    expect(picked()).toEqual(["color.red"])
    press("ArrowDown", { shiftKey: true })
    press("ArrowDown", { shiftKey: true })
    expect(picked()).toEqual(["color.red", "color.green", "color.blue"])
    press("ArrowUp", { shiftKey: true })
    expect(picked()).toEqual(["color.red", "color.green"])
  })

  it("the arrow keys and Space go on from a checkbox just clicked", () => {
    click(box("color.red")!)
    expect(document.activeElement).toBe(wrap())
    press("ArrowDown")
    press(" ")
    expect(picked()).toEqual(["color.red", "color.green"])
  })

  it("a run passes over inherited rows and keeps what it has", () => {
    click(box("color.old")!)
    // copy's own token comes first, then the four it inherits.
    const last = document.querySelectorAll("tr.token").length
    for (let i = 0; i < last; i++) press("ArrowDown", { shiftKey: true })
    expect(picked()).toEqual([
      "color.old",
      "copy.pink",
      "size.fresh",
      "size.sm",
    ])
    press("Home", { shiftKey: true })
    expect(picked()).toEqual([
      "color.red",
      "color.green",
      "color.blue",
      "color.old",
    ])
    click(row("copy.red").querySelector(".cell")!, { shiftKey: true })
    expect(picked()).toContain("copy.pink")
    expect(picked()).not.toContain("size.sm")
  })

  it("a double click that picks does not open the panel", () => {
    fireEvent.doubleClick(box("color.red")!)
    fireEvent.doubleClick(row("color.red").querySelector("td")!, {
      metaKey: true,
    })
    expect(document.querySelector(".panel")).toBeNull()
    fireEvent.doubleClick(row("color.red").querySelector("td")!)
    expect(document.querySelector(".panel")).not.toBeNull()
  })

  it("Space on a control is the control's own", () => {
    press("ArrowDown")
    const edit = within(row("color.red")).getByRole("button", {
      name: "Edit red",
    })
    expect(fireEvent.keyDown(edit, { key: " " })).toBe(true)
    expect(picked()).toEqual([])
  })

  it("Cmd or Ctrl+A picks every row, and A alone nothing", () => {
    press("a")
    expect(picked()).toEqual([])
    // VS Code hears keys at the window, and would select the page's text.
    const heard = vi.fn()
    window.addEventListener("keydown", heard)
    expect(press("a", { ctrlKey: true })).toBe(false)
    window.removeEventListener("keydown", heard)
    expect(heard).not.toHaveBeenCalled()
    expect(picked()).toHaveLength(7)
  })

  it("an inherited token has no checkbox, and nothing picks it", () => {
    expect(box("copy.red")).toBeNull()
    click(row("copy.red").querySelector(".cell")!, { metaKey: true })
    expect(picked()).toEqual([])
    press("a", { metaKey: true })
    expect(picked()).not.toContain("copy.red")
    expect(picked()).toContain("copy.pink")
  })

  it("a table nothing listens to still draws and takes the click", () => {
    cleanup()
    const { root } = parseTokens(JSON.stringify(FILE))
    render(
      <Table
        root={root}
        aliasCandidates={[]}
        query=""
        scopePath={[]}
        selectedKey={null}
        issues={new Map()}
        onSelect={() => {}}
        onOpen={() => {}}
        edits={{
          rename: () => {},
          setValue: () => {},
          setDescription: () => {},
          reorder: () => {},
        }}
      />,
    )
    click(box("color.red")!)
    expect(picked()).toEqual([])
  })

  it("Escape closes an open panel first, then lets every row go", () => {
    click(box("color.red")!)
    press("Enter")
    expect(document.querySelector(".panel")).not.toBeNull()
    press("Escape")
    expect(document.querySelector(".panel")).toBeNull()
    expect(picked()).toEqual(["color.red"])
    press("Escape")
    expect(picked()).toEqual([])
  })

  it("lets go of a row that is renamed, deleted or inherited now", () => {
    for (const key of ["color.red", "color.green", "copy.pink", "size.sm"])
      click(box(key)!)
    const { red: _, ...color } = FILE.color
    show(
      {
        ...FILE,
        color: { ...color, pink: { $value: "#f0c" } },
        copy: { $extends: "{color}" },
      },
      false,
      "update",
    )
    expect(picked()).toEqual(["color.green", "size.sm"])
    expect(bar()!.textContent).toContain("2 selected")
  })
})

describe("#181 the keys return to the table", () => {
  const bulkDelete = () => screen.getByRole("button", { name: "Delete…" })
  /** VS Code took focus for a prompt, and has now given the window it back. */
  const promptClosed = () => {
    act(() => (document.activeElement as HTMLElement).blur())
    fireEvent.focus(window)
  }

  it("after a prompt, whether or not it changed the file", () => {
    click(box("size.sm")!)
    act(() => bulkDelete().focus())
    promptClosed()
    expect(document.activeElement).toBe(wrap())
    press("ArrowUp")
    expect(row("size.fresh").className).toContain("active")
  })

  it("after a prompt whose rows went while VS Code still had focus", async () => {
    await deleteUnseen()
    fireEvent.focus(window)
    expect(document.activeElement).toBe(wrap())
  })

  it("not from a control that still has focus, nor before the editor is used", () => {
    fireEvent.focus(window)
    expect(document.activeElement).toBe(document.body)
    const filter = screen.getByPlaceholderText("Filter tokens…")
    act(() => filter.focus())
    fireEvent.focus(window)
    expect(document.activeElement).toBe(filter)
  })

  it("before a bulk action asks, as a dialog of the system's own gives focus back where it was", () => {
    show(FILE, true, "update")
    click(box("size.sm")!)
    for (const button of [
      bulkDelete(),
      screen.getByRole("button", { name: "Deprecate…" }),
    ]) {
      act(() => button.focus())
      fireEvent.click(button)
      expect(document.activeElement).toBe(wrap())
    }
    expect(posted().map(msg => msg.type)).toEqual([
      "deleteNodes",
      "deprecateNodes",
    ])
  })

  it("not while the panel waits for a rename to reach the file", async () => {
    fireEvent.doubleClick(row("color.red").querySelector("td")!)
    const name = within(document.querySelector<HTMLElement>(".panel")!)
    fireEvent.click(name.getByRole("button", { name: "red" }))
    const input = name.getByDisplayValue("red")
    fireEvent.change(input, { target: { value: "crimson" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(posted()).toEqual([
      { type: "renameNode", path: ["color", "red"], newName: "crimson" },
    ])
    await settled()
    expect(document.activeElement).not.toBe(wrap())
  })

  it("not to a table with no rows left", async () => {
    click(box("size.sm")!)
    act(() => bulkDelete().focus())
    show({}, false, "update")
    await settled()
    promptClosed()
    expect(document.activeElement).toBe(document.body)
  })

  it("when an update takes the panel's token with focus in the panel", async () => {
    fireEvent.doubleClick(row("color.red").querySelector("td")!)
    act(() =>
      within(document.querySelector<HTMLElement>(".panel")!)
        .getByRole("button", { name: "Delete" })
        .focus(),
    )
    const { red: _, ...color } = FILE.color
    show({ ...FILE, color }, false, "update")
    expect(document.querySelector(".panel")).toBeNull()
    await settled()
    expect(document.activeElement).toBe(wrap())
  })

  it("after the panel deletes its token, or closes with focus in it", async () => {
    const inPanel = (name: string) =>
      within(document.querySelector<HTMLElement>(".panel")!).getByRole(
        "button",
        { name },
      )
    fireEvent.doubleClick(row("color.red").querySelector("td")!)
    act(() => inPanel("Delete").focus())
    fireEvent.click(inPanel("Delete"))
    fireEvent.click(inPanel("Delete"))
    expect(posted()).toEqual([{ type: "deleteNode", path: ["color", "red"] }])
    expect(document.querySelector(".panel")).toBeNull()
    await settled()
    expect(document.activeElement).toBe(wrap())

    fireEvent.doubleClick(row("color.green").querySelector("td")!)
    act(() => inPanel("Move down").focus())
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(document.querySelector(".panel")).toBeNull()
    await settled()
    expect(document.activeElement).toBe(wrap())
  })
})

describe("the bar", () => {
  it("shows only while a row on show is picked", () => {
    expect(bar()).toBeNull()
    click(box("color.red")!)
    click(box("size.sm")!)
    expect(bar()!.textContent).toContain("2 selected")
    const filter = screen.getByPlaceholderText("Filter tokens…")
    fireEvent.change(filter, { target: { value: "SIZE " } })
    expect(bar()!.textContent).toContain("1 selected")
    fireEvent.change(filter, { target: { value: "green" } })
    expect(bar()).toBeNull()
    fireEvent.change(filter, { target: { value: "" } })
    expect(bar()!.textContent).toContain("2 selected")
  })

  it("Clear selection lets every row go and hands the keys back to the table", async () => {
    click(box("color.red")!)
    const clear = screen.getByRole("button", { name: "Clear selection" })
    act(() => clear.focus())
    fireEvent.click(clear)
    expect(picked()).toEqual([])
    expect(bar()).toBeNull()
    await settled()
    expect(document.activeElement).toBe(wrap())
  })

  it("hands the keys back when its rows go too, and leaves focus elsewhere alone", async () => {
    click(box("size.sm")!)
    act(() => screen.getByRole("button", { name: "Delete…" }).focus())
    const { sm: _, ...size } = FILE.size
    show({ ...FILE, size }, false, "update")
    expect(bar()).toBeNull()
    await settled()
    expect(document.activeElement).toBe(wrap())
    click(box("color.red")!)
    const filter = screen.getByPlaceholderText("Filter tokens…")
    act(() => filter.focus())
    show({ color: { $type: "color" } }, false, "update")
    await settled()
    expect(document.activeElement).toBe(filter)
  })

  it("takes no focus while another editor has it", async () => {
    await deleteUnseen()
    expect(document.activeElement).toBe(document.body)
  })

  const typeButton = () => screen.getByRole("button", { name: "Change type…" })
  const items = () => screen.queryAllByRole("menuitem")
  const changeType = (name: string) => {
    fireEvent.click(typeButton())
    fireEvent.click(screen.getByRole("menuitem", { name }))
  }
  const key = (name: string) =>
    fireEvent.keyDown(document.activeElement!, { key: name })

  it("Change type opens a menu that writes nothing until a type is chosen", () => {
    click(box("size.sm")!)
    key("x")
    fireEvent.click(typeButton())
    expect(items().map(i => i.textContent)).toEqual([
      "untyped",
      ...PRIMITIVE_TYPES,
      ...COMPOSITE_TYPES,
    ])
    expect(document.activeElement).toBe(items()[0])
    key("ArrowDown")
    expect(document.activeElement).toBe(items()[1])
    key("End")
    key("ArrowDown")
    expect(document.activeElement).toBe(items()[0])
    key("ArrowUp")
    expect(document.activeElement).toBe(items().at(-1))
    key("Home")
    key("Enter")
    expect(document.activeElement).toBe(items()[0])
    expect(posted()).toEqual([])
    key("Escape")
    expect(items()).toEqual([])
    expect(document.activeElement).toBe(typeButton())
    expect(picked()).toEqual(["size.sm"])
    // Shut, its keys are the bar's: Escape lets the rows go.
    key("Escape")
    expect(picked()).toEqual([])
  })

  it("the type menu closes when focus goes elsewhere, and not when it moves inside", () => {
    click(box("size.sm")!)
    fireEvent.click(typeButton())
    act(() => items()[3].focus())
    expect(items()).not.toEqual([])
    act(() => wrap().focus())
    expect(items()).toEqual([])
  })

  it("Change type sends one intent for all, with a starting value for a fresh token", () => {
    for (const key of ["color.red", "size.fresh", "size.sm"]) click(box(key)!)
    changeType("number")
    expect(posted()).toEqual([
      {
        type: "setTypes",
        changes: [
          {
            path: ["color", "red"],
            tokenType: "number",
            starterValue: undefined,
          },
          { path: ["size", "fresh"], tokenType: "number", starterValue: 1 },
        ],
      },
    ])
    expect(picked()).toHaveLength(3)
  })

  it("untyped takes out the types the tokens have of their own", () => {
    for (const key of ["color.red", "size.sm"]) click(box(key)!)
    changeType("untyped")
    expect(posted()).toEqual([
      {
        type: "setTypes",
        changes: [
          {
            path: ["size", "sm"],
            tokenType: undefined,
            starterValue: undefined,
          },
        ],
      },
    ])
  })

  it("Delete sends every picked row on show", () => {
    for (const key of ["color.red", "size.sm"]) click(box(key)!)
    fireEvent.click(screen.getByRole("button", { name: "Delete…" }))
    expect(posted()).toEqual([
      {
        type: "deleteNodes",
        paths: [
          ["color", "red"],
          ["size", "sm"],
        ],
      },
    ])
  })

  it("offers Deprecate only while the workflow is on, for tokens not deprecated yet", () => {
    click(box("color.old")!)
    const deprecate = () => screen.queryByRole("button", { name: "Deprecate…" })
    expect(deprecate()).toBeNull()
    show(FILE, true, "update")
    expect(deprecate()).toHaveProperty("disabled", true)
    expect(deprecate()!.title).toBe("Already deprecated")
    click(box("color.red")!)
    fireEvent.click(deprecate()!)
    expect(posted()).toEqual([
      { type: "deprecateNodes", paths: [["color", "red"]] },
    ])
  })
})
