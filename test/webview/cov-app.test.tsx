import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// App.tsx imports vscodeApi, which calls acquireVsCodeApi() at load.
vi.mock("../../src/webview/vscodeApi", () => ({
  post: vi.fn(),
  getPanelWidth: vi.fn(),
  getSelectedPath: vi.fn(() => null),
  setPanelWidthState: vi.fn(),
  setSelectedPathState: vi.fn(),
}))

import { post, setPanelWidthState } from "../../src/webview/vscodeApi"
import { App } from "../../src/webview/App"
import { COMMIT_DELAY_MS } from "../../src/webview/editors/fields"
import { parseTokens } from "../../src/core/parse"
import {
  contextValues,
  parseResolver,
  resolveAliases,
  validate,
} from "../../src/core"
import type { Modes } from "../../src/shared/protocol"

/**
 * What App posts for each edit the table and the two panels make, the host
 * messages it has not otherwise been sent, and the panel keys and resizer
 * paths the other App suites leave out.
 */

beforeEach(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
  Element.prototype.setPointerCapture = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

const settings = {
  rootFontSize: 16,
  defaultColorSpace: "srgb",
  defaultDimensionUnit: "px" as const,
  contrastTarget: "AA" as const,
  modeView: "single" as const,
}
const black = { colorSpace: "srgb", components: [0, 0, 0], hex: "#000000" }
const doc = {
  color: { $type: "color", a: { $value: black }, b: { $value: black } },
}

const message = (data: unknown) =>
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data }))
  })

/** The host's `init` for `d`; `extra` overrides any field. */
function init(d: unknown = doc, extra: Record<string, unknown> = {}) {
  const model = parseTokens(JSON.stringify(d))
  resolveAliases(model)
  message({
    type: "init",
    uri: "file:///t.tokens.json",
    model,
    validation: validate(model),
    externalTokens: [],
    settings,
    scope: [],
    columnWidths: {},
    wrote: 0,
    ...extra,
  })
}

const posts = (type: string) =>
  vi
    .mocked(post)
    .mock.calls.map(c => c[0] as { type: string } & Record<string, unknown>)
    .filter(m => m.type === type)
const panel = () => document.querySelector("aside.panel")
const panelName = () =>
  document.querySelector("aside.panel .node-header-name h2")?.textContent
const rows = () => [...document.querySelectorAll<HTMLElement>("tr.token")]
/** Text inputs commit on blur as well as on a pause. */
const type = (input: Element, value: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}
/** Edits a table cell in place and confirms with Enter. */
const editCell = (cell: HTMLElement, value: string) => {
  act(() => cell.focus())
  const input = document.activeElement as HTMLInputElement
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: "Enter" })
}

describe("App host messages", () => {
  it("scopes the table to the group the Tokens view picked", () => {
    render(<App />)
    init()
    message({ type: "scope", path: ["color"] })
    expect(document.querySelector(".scope-chip")!.textContent).toBe("color")
    expect(panel()).toBeNull()
  })

  it("opens the token the Tokens view picked", () => {
    render(<App />)
    init()
    message({ type: "scope", path: ["color"], select: ["color", "b"] })
    expect(panelName()).toBe("b")
  })

  it("ignores a message it does not know", () => {
    render(<App />)
    init()
    message({ type: "something-else" })
    expect(rows()).toHaveLength(2)
  })

  it("lists every problem a token has in its panel", () => {
    render(<App />)
    const issue = (message: string) => ({
      severity: "warning",
      path: ["color", "a"],
      message,
    })
    init(doc, {
      selected: ["color", "a"],
      validation: { issues: [issue("one"), issue("two")] },
    })
    expect(
      [...document.querySelectorAll("aside.panel .problems li")].map(
        li => li.textContent,
      ),
    ).toEqual(["one", "two"])
  })

  it("shows a problem on one mode's value on its token, and opens it from the list (#148)", () => {
    render(<App />)
    init(doc, {
      validation: {
        issues: [
          {
            severity: "error",
            path: ["color", "a", "$extensions", "mode", "dark"],
            message: 'Mode "dark": Unresolved reference: {gone}',
          },
        ],
      },
    })
    expect(screen.getByLabelText("1 problem")).toBeDefined()
    fireEvent.click(screen.getByTitle("Show problems"))
    fireEvent.click(document.querySelector("button.issue")!)
    expect(panelName()).toBe("a")
    expect(
      document.querySelector("aside.panel .problems li")!.textContent,
    ).toContain('Mode "dark"')
  })
})

describe("App toolbar", () => {
  it("filters the rows as the query is typed", () => {
    render(<App />)
    init()
    fireEvent.change(screen.getByPlaceholderText("Filter tokens…"), {
      target: { value: "color.b" },
    })
    expect(rows()).toHaveLength(1)
  })

  it("clears the scope from its chip, and tells the host", () => {
    render(<App />)
    init(doc, { scope: ["color"] })
    fireEvent.click(screen.getByRole("button", { name: "Show all tokens" }))
    expect(document.querySelector(".scope-chip")).toBeNull()
    expect(posts("setScope")).toEqual([{ type: "setScope", path: [] }])
  })

  it("opens the file as JSON", () => {
    render(<App />)
    init()
    fireEvent.click(screen.getByRole("button", { name: "Open as JSON" }))
    expect(posts("openAsText")).toEqual([{ type: "openAsText" }])
  })

  it("adds inside a selected group, and beside a selected token", () => {
    render(<App />)
    init(doc, { selected: ["color"] })
    fireEvent.click(screen.getByText("+ Token"))
    expect(posts("addToken")[0]).toMatchObject({ parentPath: ["color"] })
    cleanup()
    vi.clearAllMocks()
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    fireEvent.click(screen.getByText("+ Group"))
    expect(posts("addGroup")[0]).toMatchObject({
      parentPath: ["color"],
      name: "group",
    })
  })
})

describe("App keys", () => {
  it("closes the panel on Escape only, and only when it is open", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    const root = document.querySelector<HTMLElement>("[data-vscode-context]")!
    fireEvent.keyDown(root, { key: "x" })
    expect(panel()).toBeTruthy()
    fireEvent.keyDown(root, { key: "Escape" })
    expect(panel()).toBeNull()
    fireEvent.keyDown(root, { key: "Escape" })
    expect(panel()).toBeNull()
  })
})

describe("#192 a deprecation reason is written", () => {
  const file = (reason?: string | true) => {
    const old = { $type: "number", $value: 1, $deprecated: reason }
    return {
      size: {
        $deprecated: reason,
        sm: old,
        md: { $type: "number", $value: 2 },
      },
    }
  }
  const box = () =>
    screen.getByPlaceholderText<HTMLInputElement>(/^Reason or replacement/)
  const show = (path: string[], reason: string | true = "Old.") => {
    render(<App />)
    init(file(reason), { selected: path })
    act(() => box().focus())
  }
  const text = (value: string) => fireEvent.change(box(), { target: { value } })
  const pause = () => act(() => vi.advanceTimersByTime(COMMIT_DELAY_MS))
  const written = () => posts("setDeprecated").map(m => m.deprecated)
  /** The host's next update: the file has `reason`, read after `writes` of
   *  the panel's writes, all of them unless a test says. */
  const answer = (reason?: string | true, writes = written().length) =>
    init(file(reason), { wrote: writes })
  /** Picks `key` as the replacement; the write carries `reason` with it. */
  const pick = (key: string, reason: string) => {
    fireEvent.change(screen.getByRole("combobox", { name: "Replacement" }), {
      target: { value: key },
    })
    expect(posts("setDeprecated").at(-1)).toMatchObject({
      deprecated: reason,
      replacement: key,
    })
  }
  beforeEach(() => void vi.useFakeTimers())

  it.each([
    ["token", ["size", "sm"]],
    ["group", ["size"]],
  ])("when Escape closes a %s's panel right after typing", (_, path) => {
    show(path)
    text("Newer.")
    fireEvent.keyDown(box(), { key: "Escape" })
    expect(panel()).toBeNull()
    expect(posts("setDeprecated")).toEqual([
      expect.objectContaining({ path, deprecated: "Newer." }),
    ])
  })

  it("on Enter and once typing pauses, and cleared leaves the token deprecated", () => {
    show(["size", "sm"])
    text("Newer.")
    fireEvent.keyDown(box(), { key: "Enter" })
    expect(written()).toEqual(["Newer."])
    act(() => box().focus())
    text("")
    pause()
    expect(written()).toEqual(["Newer.", true])
  })

  it("only when it changed, spaces around it aside", () => {
    show(["size", "sm"])
    act(() => box().blur())
    act(() => box().focus())
    text("Old. ")
    pause()
    expect(written()).toEqual([])
    // Taken back before the file has it.
    text("Old. x")
    pause()
    text("Old.")
    pause()
    expect(written()).toEqual(["Old. x", "Old."])
  })

  it("with a replacement picked after two pauses that wrote nothing (#218)", () => {
    show(["size", "sm"])
    for (const spaced of ["Old. ", "Old.  "]) {
      text(spaced)
      pause()
    }
    act(() => box().blur())
    expect(written()).toEqual([])
    fireEvent.change(screen.getByRole("combobox", { name: "Replacement" }), {
      target: { value: "size.md" },
    })
    expect(box().value).toBe("Old; use {size.md} instead")
    text(`${box().value} now`)
    pause()
    expect(written().at(-1)).toBe("Old; use {size.md} instead now")
  })

  it("with the replacement picked before the file has it", () => {
    show(["size", "sm"])
    text("Newer.")
    act(() => box().blur())
    pick("size.md", "Newer.")
  })

  it("and what is being typed stays, until an undo puts another in its place", () => {
    show(["size", "sm"])
    text("Newer")
    pause()
    text("Newer, too")
    answer("Newer")
    expect(box().value).toBe("Newer, too")
    pause()
    answer("Newer, too")
    answer("Old.")
    expect(box().value).toBe("Old.")
    expect(written()).toEqual(["Newer", "Newer, too"])
  })

  it("and the box keeps focus while two writes are in flight", () => {
    show(["size", "sm"])
    text("A")
    pause()
    text("AB")
    pause()
    const typing = box()
    answer("A", 1)
    expect(box()).toBe(typing)
    expect(document.activeElement).toBe(typing)
    expect(typing.value).toBe("AB")
    answer("AB")
    expect(box()).toBe(typing)
    expect(written()).toEqual(["A", "AB"])
  })

  it("and a change from elsewhere while one is pending shows, unwritten over", () => {
    show(["size", "sm"])
    text("Newer")
    answer("X")
    expect(box().value).toBe("X")
    pause()
    expect(written()).toEqual([])
  })

  describe("#203 the deprecation reason box follows the file", () => {
    it.each([
      ["token", ["size", "sm"]],
      ["group", ["size"]],
    ])("when a %s's deprecation goes while a reason is typed", (_, path) => {
      show(path, true)
      text("Newer")
      answer()
      pause()
      expect(written()).toEqual([])
    })

    it("when a reason is typed, then unticked and ticked again", () => {
      show(["size", "sm"], true)
      const tick = () =>
        fireEvent.click(screen.getByLabelText("Mark as deprecated"))
      text("Newer")
      act(() => box().blur())
      tick()
      answer()
      tick()
      answer(true)
      expect(box().value).toBe("")
      expect(written()).toEqual(["Newer", undefined, true])
    })

    it.each([
      ["two writes", ["Old. x", "Old."]],
      ["the same reason written twice", ["Old. y", "Old. x", "Old. y"]],
    ])("when it answers %s at once, then an undo", (_, typed) => {
      show(["size", "sm"])
      for (const reason of typed) {
        text(reason)
        pause()
      }
      answer(typed.at(-1))
      answer("Old. x")
      expect(box().value).toBe("Old. x")
    })
  })

  describe("and is still in the box when the panel comes back (#217)", () => {
    const open = (path: string[]) =>
      message({ type: "scope", path: [], select: path })
    /** Types a reason on `path` and opens another token before the update. */
    const typeAndLeave = (path: string[]) => {
      show(path)
      text("Newer.")
      open(["size", "md"])
      expect(panelName()).toBe("md")
      expect(written()).toEqual(["Newer."])
    }

    it.each([
      ["token", ["size", "sm"]],
      ["group", ["size"]],
    ])("to a %s before the update", (_, path) => {
      typeAndLeave(path)
      open(path)
      expect(box().value).toBe("Newer.")
      const typing = box()
      answer("Newer.")
      expect(box()).toBe(typing)
      expect(written()).toEqual(["Newer."])
    })

    it("and a replacement picked then is added to it", () => {
      typeAndLeave(["size", "sm"])
      open(["size", "sm"])
      pick("size.md", "Newer.")
      // The pick is kept the same way.
      open(["size", "md"])
      open(["size", "sm"])
      expect(box().value).toBe("Newer; use {size.md} instead")
    })

    it("and so is one picked with no reason", () => {
      show(["size", "sm"], true)
      pick("size.md", "")
      open(["size", "md"])
      open(["size", "sm"])
      expect(box().value).toBe("use {size.md} instead")
      text("use {size.md} instead. Soon.")
      pause()
      expect(written().at(-1)).toBe("use {size.md} instead. Soon.")
    })

    it.each([
      ["before", "Old."],
      ["after", "Other."],
    ])("unless an update %s that has another reason", (when, reason) => {
      typeAndLeave(["size", "sm"])
      if (when === "before") answer(reason)
      open(["size", "sm"])
      if (when === "after") answer(reason)
      expect(box().value).toBe(reason)
    })
  })

  it.each([
    ["Old.", "size.md", "Old; use {size.md} instead"],
    ["use {size.md} instead", "", true],
  ] as const)(
    "and text typed right after a replacement is picked stays (#206): %s, %s",
    (was, picked, now) => {
      show(["size", "sm"], was)
      fireEvent.change(screen.getByRole("combobox", { name: "Replacement" }), {
        target: { value: picked },
      })
      const typing = box()
      const typed = `${typing.value} More`.trim()
      expect(typed).toBe(`${now === true ? "" : now} More`.trim())
      text(typed)
      answer(now)
      expect(box()).toBe(typing)
      expect(document.activeElement).toBe(typing)
      pause()
      expect(written()).toEqual([was, typed])
    },
  )

  describe("and a reason the file never kept (#207)", () => {
    it("is gone from the box at the next update", () => {
      show(["size", "sm"])
      text("Newer")
      pause()
      answer("Old.")
      expect(box().value).toBe("Old.")
      text("Newer")
      pause()
      expect(written()).toEqual(["Newer", "Newer"])
    })

    it("is not what a replacement picked next is added to", () => {
      show(["size", "sm"])
      text("Newer")
      pause()
      answer("Old.")
      fireEvent.change(screen.getByRole("combobox", { name: "Replacement" }), {
        target: { value: "size.md" },
      })
      expect(posts("setDeprecated").at(-1)).toMatchObject({
        deprecated: "Old.",
        replacement: "size.md",
      })
    })

    it("does not take the one written after it out of the box", () => {
      show(["size", "sm"])
      text("Newer")
      pause()
      text("Newest")
      pause()
      const typing = box()
      answer("Old.", 1)
      expect(box()).toBe(typing)
      expect(typing.value).toBe("Newest")
      answer("Newest")
      expect(box()).toBe(typing)
      expect(document.activeElement).toBe(typing)
    })

    it("is told from one still on its way, which stays with its draft", () => {
      show(["size", "sm"])
      text("Newer")
      pause()
      text("Newer, too")
      const typing = box()
      answer("Old.", 0)
      expect(box()).toBe(typing)
      expect(typing.value).toBe("Newer, too")
      // The edit is in the file a moment before the host counts it.
      answer("Newer", 0)
      expect(box()).toBe(typing)
      answer("Newer")
      expect(box()).toBe(typing)
      pause()
      expect(written()).toEqual(["Newer", "Newer, too"])
    })
  })

  it("and the box stays while a reason written twice is answered one write at a time", () => {
    show(["size", "sm"])
    for (const reason of ["Old. y", "Old. x", "Old. y"]) {
      text(reason)
      pause()
    }
    const typing = box()
    text("Old. y, too")
    answer("Old. y", 1)
    answer("Old. x", 2)
    answer("Old. y", 3)
    expect(box()).toBe(typing)
    expect(document.activeElement).toBe(typing)
    expect(typing.value).toBe("Old. y, too")
    pause()
    expect(written().at(-1)).toBe("Old. y, too")
  })
})

describe("App, an edit VS Code refuses", () => {
  it("shows the file's description again in the token panel", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    const field = screen.getByPlaceholderText(
      "Optional $description",
    ) as HTMLInputElement
    type(field, "Body text")
    expect(posts("setDescription")).toHaveLength(1)
    init(doc, { type: "update" })
    expect(field.value).toBe("")
  })

  it("shows it again after a pause that wrote nothing, answered once the field is left (#230)", () => {
    vi.useFakeTimers()
    render(<App />)
    const file = {
      a: { $type: "number", $value: 8, $description: "Old" },
    }
    init(file, { selected: ["a"], edited: 0 })
    const field = screen.getByPlaceholderText<HTMLInputElement>(
      "Optional $description",
    )
    act(() => field.focus())
    fireEvent.change(field, { target: { value: "Older" } })
    fireEvent.change(field, { target: { value: "Old" } })
    act(() => vi.advanceTimersByTime(COMMIT_DELAY_MS))
    expect(posts("setDescription")).toEqual([])
    fireEvent.change(field, { target: { value: "Refused" } })
    act(() => field.blur())
    expect(posts("setDescription")).toHaveLength(1)
    expect(field.value).toBe("Refused")
    init(file, { type: "update", edited: 1 })
    expect(field.value).toBe("Old")
  })
})

describe("App table edits", () => {
  it("posts a value and a description typed into a row", () => {
    render(<App />)
    init()
    const cells = rows()[0].querySelectorAll<HTMLElement>(".cell[tabindex]")
    editCell(cells[1], "#ff0000")
    expect(posts("setValue")).toEqual([
      {
        type: "setValue",
        path: ["color", "a"],
        value: expect.objectContaining({ hex: "#ff0000" }),
      },
    ])
    editCell(cells[2], "Ink")
    expect(posts("setDescription")).toEqual([
      { type: "setDescription", path: ["color", "a"], description: "Ink" },
    ])
  })

  it("posts the new order for Alt+Arrow", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    fireEvent.keyDown(document.querySelector(".table-wrap")!, {
      key: "ArrowDown",
      altKey: true,
    })
    expect(posts("reorderNodes")).toEqual([
      { type: "reorderNodes", parentPath: ["color"], order: ["b", "a"] },
    ])
  })

  it("posts an edit to another mode's cell to that mode", () => {
    const modes: Modes = {
      modifier: "theme",
      contexts: ["light", "dark"],
      own: "light",
      active: "light",
      values: {
        dark: { "color.a": { value: black, file: "dark.tokens.json" } },
      },
    }
    render(<App />)
    init(doc, { modes, settings: { ...settings, modeView: "sideBySide" } })
    const dark = rows()[0].querySelectorAll("td")[2]
    editCell(dark.querySelector<HTMLElement>(".cell")!, "#ffffff")
    expect(posts("setModeValue")).toEqual([
      {
        type: "setModeValue",
        context: "dark",
        path: ["color", "a"],
        value: expect.objectContaining({ hex: "#ffffff" }),
      },
    ])
  })
})

/** Clicks the panel's delete twice: once to arm it, once to delete. */
const deleteFromPanel = () => {
  fireEvent.click(screen.getByRole("button", { name: "Delete" }))
  fireEvent.click(screen.getByRole("button", { name: "Delete" }))
}

describe("the space an edit keeps, with new colors set to oklch (#263)", () => {
  const oklch = { ...settings, defaultColorSpace: "oklch" }
  const pick = (input: Element) =>
    fireEvent.change(input, { target: { value: "#00ff00" } })
  const inPanel = (selector: string) =>
    document.querySelector(`aside.panel ${selector}`)!
  const show = ($type: string, $value: unknown) => {
    render(<App />)
    init({ ink: { $type, $value } }, { selected: ["ink"], settings: oklch })
  }
  const written = () => posts("setValue").at(-1)!.value
  const panelControls: [string, () => void][] = [
    ["the panel's swatch", () => pick(inPanel("input[type=color]"))],
    ["the panel's hex box", () => type(inPanel("input.mono"), "#00ff00")],
  ]
  const controls: [string, () => void][] = [
    [
      "a table cell",
      () =>
        editCell(
          rows()[0].querySelectorAll<HTMLElement>(".cell[tabindex]")[1],
          "#00ff00",
        ),
    ],
    ["a row's swatch", () => pick(rows()[0].querySelector("[type=color]")!)],
    ...panelControls,
  ]

  describe.each([
    ["#000000", "srgb"],
    ["#00000080", "srgb"],
    ["rgb(0 0 0)", "srgb"],
    ["black", "srgb"],
    ["hsl(0 0% 0%)", "hsl"],
    ["oklch(0 0 0)", "oklch"],
    ["color(display-p3 0 0 0)", "display-p3"],
    ["color(rec2100-pq 0 0 0)", "srgb"], // not a space the format has
  ])("over the text %s", (text, colorSpace) => {
    it.each(controls)("from %s", (_, edit) => {
      show("color", text)
      edit()
      expect(written()).toMatchObject({ colorSpace, hex: "#00ff00" })
    })

    it.each(panelControls)("in a shadow, from %s", (_, edit) => {
      show("shadow", { color: text })
      edit()
      expect(written()).toMatchObject({ color: { colorSpace } })
    })

    it.each(panelControls)("in a border, from %s", (_, edit) => {
      show("border", { color: text })
      edit()
      expect(written()).toMatchObject({ color: { colorSpace } })
    })

    it.each(panelControls)("in a gradient, from %s", (_, edit) => {
      show("gradient", [{ color: text, position: 0 }])
      edit()
      expect(written()).toMatchObject([{ color: { colorSpace } }])
    })
  })

  it("over text whose space the panel shows, from a channel box", () => {
    show("color", "hsl(120 100% 50%)")
    expect(screen.getByDisplayValue("hsl")).toBeTruthy()
    type(screen.getAllByRole("spinbutton")[0], "0")
    expect(written()).toEqual({
      colorSpace: "hsl",
      components: [0, 100, 50],
      hex: "#ff0000",
    })
  })

  // Its components, rounded, would read as #0f4050.
  it("over text shows the same hex in the panel as in the table", () => {
    show("color", "color(xyz-d65 0.034948 0.043559 0.082463)")
    expect((inPanel("input.mono") as HTMLInputElement).value).toBe("#104050")
    expect(
      rows()[0].querySelector<HTMLInputElement>("[type=color]")!.value,
    ).toBe("#104050")
  })

  // Rebuilt from its rounded components, each edit would write #0f4050.
  it.each<[string, () => void]>([
    ["the alpha box", () => type(screen.getAllByRole("spinbutton")[3], "0.5")],
    [
      "the space",
      () =>
        fireEvent.change(screen.getByDisplayValue("xyz-d65"), {
          target: { value: "srgb" },
        }),
    ],
    [
      "a channel box",
      () => type(screen.getAllByRole("spinbutton")[2], "0.082463"),
    ],
  ])("over text keeps its exact color, from %s", (_, edit) => {
    show("color", "color(xyz-d65 0.034948 0.043559 0.082463)")
    edit()
    expect(written()).toMatchObject({ hex: "#104050" })
  })

  it("over text in another mode's cell", () => {
    render(<App />)
    init(
      { ink: { $type: "color", $value: "#000000" } },
      {
        modes: {
          modifier: "theme",
          contexts: ["light", "dark"],
          own: "light",
          active: "light",
          values: {
            dark: { ink: { value: "#111111", file: "dark.tokens.json" } },
          },
        } satisfies Modes,
        settings: { ...oklch, modeView: "sideBySide" },
      },
    )
    editCell(
      rows()[0].querySelectorAll<HTMLElement>(".cell[tabindex]")[2],
      "#00ff00",
    )
    expect(posts("setModeValue").at(-1)!.value).toMatchObject({
      colorSpace: "srgb",
    })
  })

  it.each([controls[0], ...panelControls])(
    "a value that is no color takes the setting, from %s",
    (_, edit) => {
      show("color", "nope")
      edit()
      expect(written()).toMatchObject({ colorSpace: "oklch" })
    },
  )
})

describe("the alpha an edit keeps (#244)", () => {
  const half = { ...black, alpha: 0.503 }
  const ink = ($value: unknown) => ({ ink: { $type: "color", $value } })
  const cell = (nth: number) =>
    rows()[0].querySelectorAll<HTMLElement>(".cell[tabindex]")[nth]
  const box = () =>
    document.querySelector<HTMLInputElement>("aside.panel input.mono")!
  const show = ($value: unknown) => {
    render(<App />)
    init(ink($value), { selected: ["ink"] })
  }
  const written = () =>
    posts("setValue").at(-1)!.value as { components: unknown; alpha?: unknown }

  it.each<[string, unknown, string, number | undefined]>([
    ["six digits keep it exact", half, "#00ff00", 0.503],
    ["six digits keep a legacy string's", "#00000080", "#00ff00", 0.502],
    ["the digits shown keep it exact", half, "#00ff0080", 0.503],
    ["other digits are written", half, "#00ff0040", 0.251],
    ["a short hex's digit is written", half, "#0f04", 0.2667],
    ["a short hex without one keeps it", half, "#0f0", 0.503],
    ["a function's is written", half, "rgb(0 255 0 / 0.25)", 0.25],
    ["ff makes it opaque", half, "#00ff00ff", undefined],
    ["an opaque color stays opaque", black, "#00ff00", undefined],
    [
      "one that is no number is dropped",
      { ...black, alpha: "50%" },
      "#00ff00",
      undefined,
    ],
  ])("typed in a table cell: %s", (_, was, typed, alpha) => {
    show(was)
    editCell(cell(1), typed)
    expect(written().components).toEqual([0, 1, 0])
    expect(written().alpha).toBe(alpha)
  })

  it("typed in another mode's cell: six digits keep it", () => {
    render(<App />)
    init(ink(black), {
      modes: {
        modifier: "theme",
        contexts: ["light", "dark"],
        own: "light",
        active: "light",
        values: { dark: { ink: { value: half, file: "dark.tokens.json" } } },
      } satisfies Modes,
      settings: { ...settings, modeView: "sideBySide" },
    })
    editCell(cell(2), "#00ff00")
    expect(posts("setModeValue").at(-1)!.value).toMatchObject({ alpha: 0.503 })
  })

  it.each([
    ["a color object", half, 0.503],
    ["color text", "#00000080", 0.502],
    ["opaque color text", "#000000", undefined],
  ])("a row's swatch over %s", (_, was, alpha) => {
    show(was)
    fireEvent.change(rows()[0].querySelector("input[type=color]")!, {
      target: { value: "#00ff00" },
    })
    expect(written().components).toEqual([0, 1, 0])
    expect(written().alpha).toBe(alpha)
    // As every other control writes them, for a clean diff.
    expect(Object.keys(written())).toEqual(
      ["colorSpace", "components", "alpha", "hex"].filter(
        k => k !== "alpha" || alpha !== undefined,
      ),
    )
  })

  it.each([
    ["in the panel", (typed: string) => type(box(), typed)],
    ["in a table cell", (typed: string) => editCell(cell(1), typed)],
  ])("ff typed over one that shows as ff makes it opaque, %s", (_, edit) => {
    show({ ...black, alpha: 0.999 })
    expect(box().value).toBe("#000000ff")
    edit("#00ff00ff")
    expect(written().alpha).toBeUndefined()
  })

  it.each(["50%", null, "{half}"])(
    "a new hex in the panel repairs one that is %j",
    alpha => {
      show({ ...black, alpha })
      type(box(), "#00ff00")
      expect(written()).toEqual({
        colorSpace: "srgb",
        components: [0, 1, 0],
        hex: "#00ff00",
      })
      expect(box().value).toBe("#00ff00")
    },
  )
})

describe("an alpha that is no number, in the panel (#252)", () => {
  const red = { colorSpace: "srgb", components: [1, 0, 0], hex: "#ff0000" }
  const number = (nth: number) =>
    screen.getAllByRole<HTMLInputElement>("spinbutton")[nth]
  const written = () => posts("setValue").at(-1)?.value
  const choose = (space: string) =>
    fireEvent.change(screen.getByDisplayValue("srgb"), {
      target: { value: space },
    })

  it.each([
    ["the color space", () => choose("hsl"), { colorSpace: "hsl", alpha: 0.5 }],
    ["a channel", () => type(number(1), "1"), { alpha: 0.5, hex: "#ffff00" }],
    ["the alpha itself", () => type(number(3), "0.25"), { alpha: 0.25 }],
  ])("a reference counts as the number it has, editing %s", (_, edit, has) => {
    render(<App />)
    const alpha = "{half}"
    init(
      {
        ink: { $type: "color", $value: { ...red, alpha } },
        half: { $type: "number", $value: 0.5 },
      },
      { selected: ["ink"] },
    )
    expect(number(3).value).toBe("0.5")
    edit()
    expect(written()).toMatchObject(has)
  })

  describe.each(["50%", null, "{half}"])("%j", alpha => {
    beforeEach(() => {
      render(<App />)
      const $value = { ...red, alpha }
      init({ ink: { $type: "color", $value } }, { selected: ["ink"] })
    })

    it("shows as an empty box, which left empty writes nothing", () => {
      expect(number(3).value).toBe("")
      type(number(3), "")
      expect(written()).toBeUndefined()
      expect(number(3).value).toBe("")
    })

    it.each([
      ["0.5", { alpha: 0.5 }],
      ["0", { alpha: 0 }],
      ["1", {}],
    ])("takes %s typed in the Alpha box", (typed, kept) => {
      type(number(3), typed)
      expect(written()).toEqual({ ...red, ...kept })
      expect(number(3).value).toBe(typed)
    })

    it("goes with a number typed in a channel box", () => {
      type(number(1), "1")
      expect(written()).toEqual({
        colorSpace: "srgb",
        components: [1, 1, 0],
        hex: "#ffff00",
      })
    })

    it("goes with a new color space", () => {
      choose("hsl")
      expect(written()).toEqual({
        colorSpace: "hsl",
        components: [0, 100, 50],
        hex: "#ff0000",
      })
    })
  })
})

describe("the hex of a color whose alpha is no number, in the panel (#260)", () => {
  const red = { colorSpace: "srgb", components: [1, 0, 0], hex: "#ff0000" }
  const zero = { value: 0, unit: "px" }
  const lengths = { offsetX: zero, offsetY: zero, blur: zero, spread: zero }
  const hexBox = () =>
    document.querySelector<HTMLInputElement>("aside.panel input.mono")!
  const swatch = () => screen.getByLabelText<HTMLInputElement>("Pick color")

  describe.each<[string, (color: unknown) => unknown]>([
    ["color", color => color],
    ["border", color => ({ color, width: zero, style: "solid" })],
    ["shadow", color => ({ color, ...lengths })],
    ["gradient", color => [{ color, position: 0 }]],
  ])("in a %s", ($type, holding) => {
    const open = (alpha: unknown) => {
      render(<App />)
      const ink = { $type, $value: holding({ ...red, alpha }) }
      const half = { $type: "number", $value: 0.5 }
      init({ ink, half }, { selected: ["ink"] })
    }
    const written = () => posts("setValue").at(-1)?.value

    it.each(["50%", null, "{gone}"])("is the color's, for %j", alpha => {
      open(alpha)
      expect(hexBox().value).toBe("#ff0000")
      expect(swatch().value).toBe("#ff0000")
    })

    it("has the alpha a reference resolves to", () => {
      open("{half}")
      expect(hexBox().value).toBe("#ff000080")
      expect(swatch().value).toBe("#ff0000")
    })

    it.each([
      ["drops an alpha that is no number", "50%", {}],
      ["writes the number a reference has", "{half}", { alpha: 0.5 }],
    ])("takes black, and %s", (_, alpha, kept) => {
      open(alpha)
      type(hexBox(), "#000000")
      expect(written()).toEqual(holding({ ...black, ...kept }))
    })
  })
})

describe("App group panel", () => {
  it("posts each of the group panel's edits for the group", () => {
    render(<App />)
    init(doc, { selected: ["color"] })
    const path = ["color"]
    type(screen.getByPlaceholderText("Optional $description"), "Inks")
    fireEvent.click(screen.getByRole("button", { name: "Move down" }))
    fireEvent.click(screen.getByLabelText("Mark as deprecated"))
    fireEvent.change(screen.getByLabelText("Token type"), {
      target: { value: "dimension" },
    })
    expect(posts("setDescription")).toEqual([
      { type: "setDescription", path, description: "Inks" },
    ])
    expect(posts("moveNode")).toEqual([
      { type: "moveNode", path, direction: "down" },
    ])
    expect(posts("setDeprecated")).toEqual([
      { type: "setDeprecated", path, deprecated: true, write: 1 },
    ])
    expect(posts("setType")).toEqual([
      {
        type: "setType",
        path,
        tokenType: "dimension",
        starterValue: undefined,
      },
    ])
    deleteFromPanel()
    expect(posts("deleteNode")).toEqual([{ type: "deleteNode", path }])
    expect(panel()).toBeNull()
  })

  it("closes from its close button", () => {
    render(<App />)
    init(doc, { selected: ["color"] })
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(panel()).toBeNull()
  })
})

describe("App token panel", () => {
  it("posts each of the token panel's edits for the token", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    const path = ["color", "a"]
    const hex = [...document.querySelectorAll("aside.panel input.mono")].find(
      i => (i as HTMLInputElement).value === "#000000",
    )!
    type(hex, "#ff0000")
    type(screen.getByPlaceholderText("Optional $description"), "Ink")
    fireEvent.click(screen.getByRole("button", { name: "Move up" }))
    fireEvent.click(screen.getByLabelText("Mark as deprecated"))
    fireEvent.change(screen.getByLabelText("Token type"), {
      target: { value: "dimension" },
    })
    expect(posts("setValue")).toEqual([
      {
        type: "setValue",
        path,
        value: expect.objectContaining({ hex: "#ff0000" }),
      },
    ])
    expect(posts("setDescription")).toEqual([
      { type: "setDescription", path, description: "Ink" },
    ])
    expect(posts("moveNode")).toEqual([
      { type: "moveNode", path, direction: "up" },
    ])
    expect(posts("setDeprecated")).toEqual([
      { type: "setDeprecated", path, deprecated: true, write: 1 },
    ])
    expect(posts("setType")).toEqual([
      {
        type: "setType",
        path,
        tokenType: "dimension",
        starterValue: undefined,
      },
    ])
    deleteFromPanel()
    expect(posts("deleteNode")).toEqual([{ type: "deleteNode", path }])
    expect(panel()).toBeNull()
  })

  it("closes from its close button", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(panel()).toBeNull()
  })
})

describe("an edit still on its way to the file (#224)", () => {
  const px = (value: number) => ({ value, unit: "px" })
  const file = (over: Record<string, unknown> = {}) => ({
    size: {
      $description: "Old",
      sm: { $type: "number", $value: 8, $description: "Old", ...over },
      md: { $type: "number", $value: 8 },
    },
    drop: {
      $type: "shadow",
      $value: {
        color: black,
        offsetX: px(0),
        offsetY: px(0),
        blur: px(0),
        spread: px(0),
      },
    },
    link: { $type: "number", $value: "{size.md}" },
  })
  const SM = ["size", "sm"]
  const description = () =>
    screen.getByPlaceholderText<HTMLInputElement>("Optional $description")
  const number = (nth = 0) =>
    document.querySelectorAll<HTMLInputElement>(
      "aside.panel input[type=number]",
    )[nth]
  const ticked = () =>
    screen.getByLabelText<HTMLInputElement>("Mark as deprecated")
  const pause = () => act(() => vi.advanceTimersByTime(COMMIT_DELAY_MS))
  const text = (input: HTMLInputElement, value: string) => {
    act(() => input.focus())
    fireEvent.change(input, { target: { value } })
    pause()
  }
  const show = (path: string[], d = file()) => {
    vi.useFakeTimers()
    render(<App />)
    init(d, { selected: path, edited: 0 })
  }
  const open = (path: string[]) =>
    message({ type: "scope", path: [], select: path })
  /** Opens another token, then `path` again. */
  const leaveAndReturn = (path: string[]) => {
    open(["size", "md"])
    expect(panelName()).toBe("md")
    open(path)
  }
  /** Links the token to the first one the reference search offers. */
  const linkFirst = () => {
    fireEvent.click(screen.getByRole("button", { name: "Link to token" }))
    fireEvent.keyDown(
      screen.getByPlaceholderText("Search tokens to reference…"),
      { key: "Enter" },
    )
  }

  it.each([
    ["token", SM],
    ["group", ["size"]],
  ])("a %s's description typed back to the old one is written", (_, path) => {
    show(path)
    text(description(), "New")
    text(description(), "Old")
    expect(posts("setDescription").map(m => m.description)).toEqual([
      "New",
      "Old",
    ])
    init(file(), { edited: 2 })
    expect(description().value).toBe("Old")
  })

  it("a number typed back to the old one is written, after an update without it", () => {
    show(SM)
    text(number(), "85")
    init(file(), { edited: 0 })
    text(number(), "8")
    expect(posts("setValue").map(m => m.value)).toEqual([85, 8])
  })

  it.each([
    ["token", SM],
    ["group", ["size"]],
  ])("a %s's description shows on coming back", (_, path) => {
    show(path)
    text(description(), "New")
    leaveAndReturn(path)
    expect(description().value).toBe("New")
    // The file never got it.
    init(file(), { edited: 1 })
    expect(description().value).toBe("Old")
  })

  it("a value shows on coming back, and the next edit builds on it", () => {
    show(["drop"])
    text(number(2), "12")
    leaveAndReturn(["drop"])
    expect(number(2).value).toBe("12")
    text(number(0), "7")
    expect(posts("setValue").at(-1)!.value).toMatchObject({
      offsetX: px(7),
      blur: px(12),
    })
  })

  it("a reference picked, or unlinked, shows on coming back", () => {
    show(SM)
    linkFirst()
    expect(posts("setValue").at(-1)!.value).toBe("{size.md}")
    leaveAndReturn(SM)
    expect(screen.getByTitle("Pick a different token").textContent).toBe(
      "size.md",
    )
    // What it resolves to is not known yet.
    const unlink = () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Unlink from token",
      })
    expect(unlink().disabled).toBe(true)
    open(["link"])
    fireEvent.click(unlink())
    leaveAndReturn(["link"])
    expect(number().value).toBe("8")
  })

  it("a reference in part of a value unlinks to its own value on coming back", () => {
    const drop = {
      color: "{ink.red}",
      offsetX: "{size.md}",
      offsetY: px(0),
      blur: px(0),
      spread: px(0),
    }
    const ink = (hex: string) => ({ $type: "color", $value: hex })
    show(["drop"], {
      ...file(),
      drop: { $type: "shadow", $value: [drop] },
      ink: { red: ink("#ff0000"), blue: ink("#0000ff") },
    } as never)
    fireEvent.change(document.querySelector("aside.panel textarea")!, {
      target: { value: JSON.stringify([{ ...drop, color: "{ink.blue}" }]) },
    })
    fireEvent.click(screen.getByText("Save value"))
    leaveAndReturn(["drop"])
    const [color, offsetX] = screen.getAllByRole<HTMLButtonElement>("button", {
      name: "Unlink from token",
    })
    // What blue is comes with the update; what was not edited is known.
    expect(color.disabled).toBe(true)
    fireEvent.click(offsetX)
    expect(posts("setValue").at(-1)!.value).toMatchObject({
      color: "{ink.blue}",
      offsetX: 8,
    })
  })

  it.each([
    ["ticking", undefined, true],
    ["unticking", "Old.", false],
  ])("%s the deprecation shows on coming back", (_, was, now) => {
    show(SM, file({ $deprecated: was }))
    fireEvent.click(ticked())
    leaveAndReturn(SM)
    expect(ticked().checked).toBe(now)
    // The file never got it.
    init(file({ $deprecated: was }), { wrote: 1 })
    expect(ticked().checked).toBe(!now)
  })

  it.each([
    ["description", description, "New", "Old"],
    ["value", number, "85", "8"],
  ])("a refused %s goes when its box is left", (_, box, typed, was) => {
    show(SM)
    text(box(), typed)
    init(file(), { edited: 1 })
    expect(box().value).toBe(typed)
    act(() => box().blur())
    expect(box().value).toBe(was)
  })

  describe("a table edit or a new type still on its way (#231)", () => {
    const INK = ["ink"]
    const FRESH = ["fresh"]
    const all = {
      ...file(),
      ink: { $type: "color", $value: black },
      // As + Token adds one: no type, and the bare 0.
      fresh: { $value: 0 },
    }
    /** The row's cells that edit in place: name, value, description. */
    const cell = (key: string, nth: number) =>
      document.querySelectorAll<HTMLElement>(
        `tr[data-key="${key}"] .cell[tabindex]`,
      )[nth]
    const hex = () =>
      document.querySelector<HTMLInputElement>("aside.panel input.mono")!
    const chosen = () => screen.getByLabelText<HTMLSelectElement>("Token type")
    const choose = (value: string) =>
      fireEvent.change(chosen(), { target: { value } })
    const written = () => posts("setValue").at(-1)!.value

    it("shows a value edited in the table, and the next edit builds on it", () => {
      show(INK, all as never)
      editCell(cell("ink", 1), "#ff0000")
      expect(hex().value).toBe("#ff0000")
      text(number(3), "0.5")
      expect(posts("setValue").at(-1)!.value).toMatchObject({
        components: [1, 0, 0],
        alpha: 0.5,
      })
      // And the panel's own edit is the newer of the two.
      expect(number(3).value).toBe("0.5")
    })

    it("shows a value edited in the table over an older one of the panel's", () => {
      show(INK, all as never)
      text(number(0), "0.5")
      act(() => number(0).blur())
      editCell(cell("ink", 1), "#0000ff")
      expect(number(0).value).toBe("0")
      expect(hex().value).toBe("#0000ff")
    })

    it("shows a description edited in the table, until VS Code refuses it", () => {
      show(SM)
      editCell(cell("size.sm", 2), "New")
      expect(description().value).toBe("New")
      init(file(), { edited: 1 })
      expect(description().value).toBe("Old")
    })

    it("waits for the file to show a reference typed in the table", () => {
      show(SM)
      editCell(cell("size.sm", 1), "{size.md}")
      expect(posts("setValue").at(-1)!.value).toBe("{size.md}")
      expect(number().value).toBe("8")
    })

    it.each([
      ["token", SM, "number"],
      ["group", ["size"], ""],
    ])("shows a %s's new type, until VS Code refuses it", (_, path, was) => {
      show(path)
      choose("duration")
      expect(chosen().value).toBe("duration")
      leaveAndReturn(path)
      expect(chosen().value).toBe("duration")
      init(file(), { edited: 1 })
      expect(chosen().value).toBe(was)
    })

    it("shows a type taken off, keeping the value's editor", () => {
      show(SM)
      choose("")
      expect(chosen().value).toBe("")
      expect(number().value).toBe("8")
    })

    it("shows a new type's starting value, and the next edit builds on it", () => {
      show(FRESH, all as never)
      choose("dimension")
      expect(posts("setType").at(-1)!.starterValue).toEqual(px(16))
      text(number(), "4")
      expect(posts("setValue").at(-1)!.value).toEqual(px(4))
      // Another type then starts from that value, as it would from the file's.
      choose("number")
      expect(posts("setType").at(-1)!.starterValue).toBeUndefined()
    })

    it("starts a new type with no value over a reference just picked", () => {
      show(FRESH, all as never)
      linkFirst()
      expect(posts("setValue").at(-1)!.value).toMatch(/^\{.+\}$/)
      choose("dimension")
      expect(posts("setType").at(-1)!.starterValue).toBeUndefined()
    })

    it("starts a new type with a value once the old type is taken off", () => {
      show(FRESH, { fresh: { $type: "number", $value: 0 } } as never)
      choose("")
      choose("dimension")
      expect(posts("setType").at(-1)!.starterValue).toEqual(px(16))
    })

    it("shows a type picked for several rows", () => {
      show(FRESH, all as never)
      for (const key of ["ink", "fresh"])
        fireEvent.click(
          document.querySelector(`tr[data-key="${key}"] [role=checkbox]`)!,
        )
      fireEvent.click(screen.getByRole("button", { name: /type/i }))
      fireEvent.click(screen.getByRole("menuitem", { name: "dimension" }))
      expect(posts("setTypes")).toHaveLength(1)
      expect(chosen().value).toBe("dimension")
      expect(number().value).toBe("16")
      init(all, { edited: 1 })
      expect(chosen().value).toBe("")
    })

    describe("the table and the bar build on an edit still on its way (#237)", () => {
      const swatch = (key: string) =>
        document.querySelector<HTMLInputElement>(
          `tr[data-key="${key}"] input[type=color]`,
        )!
      const pickRow = (key: string) =>
        fireEvent.click(
          document.querySelector(`tr[data-key="${key}"] [role=checkbox]`)!,
        )
      const bulkType = (name: string) => {
        fireEvent.click(screen.getByRole("button", { name: /type/i }))
        fireEvent.click(screen.getByRole("menuitem", { name }))
        return posts("setTypes").at(-1)!.changes
      }

      it("a swatch keeps the alpha changed in the panel", () => {
        show(INK, all as never)
        text(number(3), "0.5")
        fireEvent.change(swatch("ink"), { target: { value: "#ff0000" } })
        expect(written()).toMatchObject({ components: [1, 0, 0], alpha: 0.5 })
      })

      it("a swatch keeps the file's alpha once VS Code refused the panel's", () => {
        show(INK, all as never)
        text(number(3), "0.5")
        init(all, { edited: 1 })
        fireEvent.change(swatch("ink"), { target: { value: "#ff0000" } })
        expect(written()).not.toHaveProperty("alpha")
      })

      it("a color typed in a cell keeps the color space changed in the panel", () => {
        show(INK, all as never)
        fireEvent.change(screen.getByDisplayValue("srgb"), {
          target: { value: "display-p3" },
        })
        editCell(cell("ink", 1), "#ff0000")
        expect(written()).toMatchObject({ colorSpace: "display-p3" })
      })

      it("a swatch reads the file's color under a reference just picked", () => {
        const half = { ...black, alpha: 0.5 }
        show(INK, { ...all, ink: { $type: "color", $value: half } } as never)
        linkFirst()
        expect(written()).toMatch(/^\{.+\}$/)
        fireEvent.change(swatch("ink"), { target: { value: "#ff0000" } })
        expect(written()).toMatchObject({ components: [1, 0, 0], alpha: 0.5 })
      })

      it("a value typed in a cell is read as the row's new type", () => {
        show(FRESH, all as never)
        choose("dimension")
        editCell(cell("fresh", 1), "8px")
        expect(written()).toEqual(px(8))
      })

      it.each([
        ["taken off in the panel", () => choose("")],
        ["taken off in the bar", () => bulkType("untyped")],
      ])(
        "a type %s leaves the group's, so 0 is no starting point",
        (_, off) => {
          const none = { $type: "number", $value: 0 }
          const at = ["opacity", "none"]
          show(at, { opacity: { $type: "number", none } } as never)
          pickRow("opacity.none")
          off()
          choose("dimension")
          expect(posts("setType").at(-1)!.starterValue).toBeUndefined()
          expect(bulkType("duration")).toEqual([
            { path: at, tokenType: "duration", starterValue: undefined },
          ])
        },
      )

      const opacity = { opacity: { $type: "number", none: { $value: 0 } } }
      const NONE_AT = ["opacity", "none"]

      it("a group type taken off leaves its tokens untyped for the bar", () => {
        show(["opacity"], opacity as never)
        choose("")
        pickRow("opacity.none")
        expect(bulkType("dimension")).toEqual([
          { path: NONE_AT, tokenType: "dimension", starterValue: px(16) },
        ])
      })

      it("a group type taken off leaves its tokens untyped for a cell", () => {
        show(["opacity"], opacity as never)
        choose("")
        editCell(cell("opacity.none", 1), "8px")
        expect(written()).toBe("8px")
      })

      it("a cell still reads a token's own type taken off as before", () => {
        show(NONE_AT, {
          opacity: { none: { $type: "number", $value: 0 } },
        } as never)
        choose("")
        editCell(cell("opacity.none", 1), "0.5")
        expect(written()).toBe(0.5)
      })

      it("a group type taken off leaves its tokens untyped for the panel", () => {
        show(["opacity"], opacity as never)
        choose("")
        open(NONE_AT)
        choose("dimension")
        expect(posts("setType").at(-1)!.starterValue).toEqual(px(16))
      })

      it("a value typed in a cell is read as its group's new type", () => {
        show(["size"], {
          size: { $type: "number", in: { sm: { $value: 8 } } },
        } as never)
        choose("dimension")
        editCell(cell("size.in.sm", 1), "8px")
        expect(written()).toEqual(px(8))
      })

      it("a swatch of a mode that follows Value keeps the panel's alpha", () => {
        vi.useFakeTimers()
        render(<App />)
        const cellOf = { value: black, resolved: black, fallback: true }
        init(all, {
          selected: INK,
          edited: 0,
          modes: {
            inline: true,
            modifier: "mode",
            contexts: ["$value", "dark"],
            own: "$value",
            active: "$value",
            values: { dark: { ink: cellOf } },
          } satisfies Modes,
          settings: { ...settings, modeView: "sideBySide" },
        })
        text(number(3), "0.5")
        const swatches = document.querySelectorAll(
          'tr[data-key="ink"] input[type=color]',
        )
        fireEvent.change(swatches[1], { target: { value: "#ff0000" } })
        expect(posts("setModeValue").at(-1)!.value).toMatchObject({
          components: [1, 0, 0],
          alpha: 0.5,
        })
      })

      it("a value typed in a cell is read as before once its own type is taken off", () => {
        const step = {
          $type: "dimension",
          sm: { $type: "dimension", $value: px(4) },
        }
        show(["step", "sm"], { step } as never)
        choose("")
        editCell(cell("step.sm", 1), "8px")
        expect(written()).toEqual(px(8))
      })

      it("a value typed in another mode's cell is read as the row's new type", () => {
        vi.useFakeTimers()
        render(<App />)
        const modes: Modes = {
          inline: true,
          modifier: "mode",
          contexts: ["$value", "dark"],
          own: "$value",
          active: "$value",
          values: { dark: { fresh: { value: 0, resolved: 0 } } },
        }
        init(all, {
          selected: FRESH,
          edited: 0,
          modes,
          settings: { ...settings, modeView: "sideBySide" },
        })
        choose("dimension")
        editCell(cell("fresh", 2), "8px")
        expect(posts("setModeValue").at(-1)!.value).toEqual(px(8))
      })

      it("a second type for the picked rows is written, the file's own included", () => {
        show(SM)
        pickRow("size.sm")
        bulkType("duration")
        expect(bulkType("number")).toEqual([
          { path: SM, tokenType: "number", starterValue: undefined },
        ])
      })

      it("a type for the picked rows keeps a value typed in the table", () => {
        show(SM, all as never)
        editCell(cell("fresh", 1), "12")
        pickRow("fresh")
        expect(bulkType("number")).toEqual([
          { path: FRESH, tokenType: "number", starterValue: undefined },
        ])
      })
    })

    describe("a table cell goes by the edits on their way (#245)", () => {
      const modeValue = () => posts("setModeValue").at(-1)!.value
      const swatches = () =>
        document.querySelectorAll<HTMLInputElement>(
          'tr[data-key="ink"] input[type=color]',
        )
      const pick = (nth: number, value: string) =>
        fireEvent.change(swatches()[nth], { target: { value } })
      /** Types `value` over a cell's text, a key at a time or pasted whole. */
      const retype = (at: HTMLElement, value: string, key = "Enter") => {
        act(() => at.focus())
        const input = document.activeElement as HTMLInputElement
        fireEvent.input(input, { target: { value } })
        if (key === "Enter") fireEvent.keyDown(input, { key })
        else act(() => input.blur())
      }
      const showModes = (
        dark: Modes["values"][string][string],
        inline = true,
        edited = 0,
      ) =>
        init(all, {
          edited,
          modes: {
            inline,
            modifier: "theme",
            contexts: ["light", "dark"],
            own: "light",
            active: "light",
            values: { dark: { ink: dark } },
          } satisfies Modes,
          settings: { ...settings, modeView: "sideBySide" },
        })
      const listed = (key: string) => {
        fireEvent.click(
          document.querySelector(`tr[data-key="${key}"] .alias-trigger`)!,
        )
        return [
          ...document.querySelectorAll(".alias-popover [role=option] .mono"),
        ].map(e => e.textContent)
      }

      it.each([
        ["a mode inside the tokens", { value: black, resolved: black }, true],
        [
          "a mode that is a file",
          { value: black, resolved: black, file: "dark.tokens.json" },
          false,
        ],
        [
          "a mode that followed Value until then",
          { value: black, resolved: black, fallback: true },
          true,
        ],
      ])("a second edit builds on the first in %s", (_, dark, inline) => {
        render(<App />)
        showModes(dark, inline)
        editCell(cell("ink", 2), "#00000040")
        pick(1, "#ff0000")
        expect(modeValue()).toMatchObject({
          components: [1, 0, 0],
          alpha: 0.251,
        })
        // The file's own column has had no edit.
        pick(0, "#ff0000")
        expect(posts("setValue").at(-1)!.value).toMatchObject({
          components: [1, 0, 0],
        })
        expect(posts("setValue").at(-1)!.value).not.toMatchObject({
          alpha: 0.251,
        })
      })

      it("an edit VS Code refused in another mode's column no longer counts", () => {
        const dark = { value: black, resolved: black }
        render(<App />)
        showModes(dark)
        editCell(cell("ink", 2), "#00000040")
        showModes(dark, true, 1)
        pick(1, "#ff0000")
        expect(modeValue()).not.toMatchObject({ alpha: 0.251 })
      })

      it("a swatch writes no color over a new type", () => {
        show(INK, all as never)
        choose("dimension")
        // Still shown, as the table waits for the file.
        expect(
          document.querySelector('tr[data-key="ink"] .swatch'),
        ).not.toBeNull()
        expect(swatches()).toHaveLength(0)
      })

      it("a swatch still picks once its type is taken off and none is left", () => {
        show(INK, all as never)
        choose("")
        pick(0, "#ff0000")
        expect(written()).toMatchObject({ components: [1, 0, 0] })
      })

      it("the reference list offers tokens of the new type", () => {
        show(INK, all as never)
        choose("number")
        expect(listed("ink")).toEqual(["size.sm", "size.md", "link"])
      })

      it.each(["Enter", "Tab"])(
        "a value typed back is the file's again, on %s",
        key => {
          show(SM)
          text(number(), "12")
          act(() => number().blur())
          retype(cell("size.sm", 1), "8", key)
          expect(posts("setValue").map(m => m.value)).toEqual([12, 8])
          expect(number().value).toBe("8")
        },
      )

      it("a color typed back keeps what its hex rounds", () => {
        const half = { ...black, alpha: 0.503 }
        show(INK, { ...all, ink: { $type: "color", $value: half } } as never)
        text(number(3), "0.25")
        retype(cell("ink", 1), "#00000080")
        expect(written()).toEqual(half)
      })

      it("a description typed back is written", () => {
        show(SM)
        text(description(), "New")
        retype(cell("size.sm", 2), "Old")
        expect(posts("setDescription").map(m => m.description)).toEqual([
          "New",
          "Old",
        ])
      })

      it("a value typed back under a new type is read as that type", () => {
        show(FRESH, all as never)
        choose("dimension")
        retype(cell("fresh", 1), "0")
        expect(posts("setValue")).toEqual([])
      })

      it("a token keeps the type $extends gave it while nothing is on its way", () => {
        const sheet = {
          ink: { $type: "color", $value: black },
          sm: { $type: "dimension", $value: px(4) },
          palette: { $type: "color", red: { $value: black } },
          theme: {
            $type: "dimension",
            brand: { $extends: "{palette}" },
          },
        }
        render(<App />)
        init(sheet, { edited: 0 })
        const at = "theme.brand.red"
        fireEvent.change(
          document.querySelector(`tr[data-key="${at}"] input[type=color]`)!,
          { target: { value: "#ff0000" } },
        )
        expect(written()).toMatchObject({ components: [1, 0, 0] })
        expect(listed(at)).toEqual(["ink", "palette.red"])
        editCell(cell(at, 1), "#00ff00")
        expect(written()).toMatchObject({ components: [0, 1, 0] })
      })

      it("a cell left as it was opened does not undo an update that came meanwhile", () => {
        show(SM)
        text(number(), "12")
        act(() => cell("size.sm", 1).focus())
        init(file({ $value: 12 }), { edited: 1 })
        act(() => (document.activeElement as HTMLElement).blur())
        expect(posts("setValue").map(m => m.value)).toEqual([12])
      })

      it("an empty cell typed back to empty writes nothing", () => {
        render(<App />)
        showModes({ value: undefined, resolved: undefined })
        editCell(cell("ink", 2), "#ff0000")
        retype(cell("ink", 2), "")
        expect(posts("setModeValue")).toHaveLength(1)
      })

      it("an empty cell typed back to empty after a keystroke closes, writing nothing", () => {
        render(<App />)
        showModes({ value: undefined, resolved: undefined })
        editCell(cell("ink", 2), "#ff0000")
        act(() => cell("ink", 2).focus())
        const input = document.activeElement as HTMLInputElement
        fireEvent.change(input, { target: { value: "#" } })
        fireEvent.change(input, { target: { value: "" } })
        fireEvent.keyDown(input, { key: "Enter" })
        expect(posts("setModeValue")).toHaveLength(1)
        expect(document.querySelector("input.inline")).toBeNull()
      })

      it("a value typed back under a new type on its way closes, writing nothing", () => {
        show(INK, all as never)
        editCell(cell("ink", 1), "#ff0000")
        choose("dimension")
        retype(cell("ink", 1), "#000000")
        expect(posts("setValue")).toHaveLength(1)
        expect(document.querySelector("input.inline")).toBeNull()
      })

      it.each(["Enter", "Tab"])(
        "a following cell typed back writes no override for Value's edit, on %s",
        key => {
          render(<App />)
          showModes({ value: black, resolved: black, fallback: true })
          editCell(cell("ink", 1), "#ff0000")
          retype(cell("ink", 2), "#000000", key)
          expect(posts("setModeValue")).toEqual([])
          expect(document.querySelector("input.inline")).toBeNull()
        },
      )

      it("a following cell typed back undoes its own edit on its way", () => {
        render(<App />)
        showModes({ value: black, resolved: black, fallback: true })
        editCell(cell("ink", 2), "#ff0000")
        retype(cell("ink", 2), "#000000")
        expect(posts("setModeValue").map(m => m.value)).toEqual([
          expect.objectContaining({ components: [1, 0, 0] }),
          black,
        ])
      })

      it("a cell opened and left, or typed back with nothing newer, writes nothing", () => {
        show(SM)
        retype(cell("size.md", 1), "8")
        text(number(), "12")
        act(() => cell("size.sm", 1).focus())
        act(() => (document.activeElement as HTMLElement).blur())
        expect(posts("setValue").map(m => m.value)).toEqual([12])
      })
    })
  })
})

describe("an edit in a mode built on another builds on one on its way (#254)", () => {
  const { resolver } = parseResolver(
    JSON.stringify({
      version: "2025.10",
      modifiers: {
        theme: {
          contexts: {
            light: [{ $ref: "light.json" }],
            dark: [{ $ref: "dark.json" }],
            dim: [{ $ref: "dark.json" }, { $ref: "dim.json" }],
            night: [
              { $ref: "dark.json" },
              { $ref: "dim.json" },
              { $ref: "night.json" },
            ],
            dusk: [{ $ref: "dark.json" }],
          },
        },
      },
      resolutionOrder: [{ $ref: "#/modifiers/theme" }],
    }),
  )
  const theme = resolver!.modifiers[0]
  const contexts = [...theme.contexts.keys()]
  const ink = { ink: { $type: "color", $value: black } }
  const half = { alpha: 0.502 }
  const quarter = { alpha: 0.251 }

  /** Opens the file of `own`, as the host has it once `edited` edits are done. */
  const show = (own = "light", dim: unknown = {}, edited = 0) => {
    const files: Record<string, unknown> = {
      "light.json": ink,
      "dark.json": ink,
      "dim.json": dim,
      "night.json": {},
    }
    const read = (file: string) => JSON.stringify(files[file])
    init(ink, {
      selected: ["ink"],
      edited,
      modes: {
        modifier: "theme",
        contexts,
        own,
        active: own,
        values: Object.fromEntries(
          contexts.map(c => [
            c,
            contextValues(resolver!, theme, c, read, ["ink"]),
          ]),
        ),
      } satisfies Modes,
      settings: { ...settings, modeView: "sideBySide" },
    })
  }
  const cellOf = (mode: string) =>
    rows()[0].querySelectorAll<HTMLElement>(".value-cell")[
      contexts.indexOf(mode)
    ]
  const typeIn = (mode: string, value: string) =>
    editCell(cellOf(mode).querySelector<HTMLElement>(".cell")!, value)
  /** Picks red with a mode's swatch, which keeps the alpha it builds on. */
  const pickRed = (mode: string, sentAs = "setModeValue") => {
    fireEvent.change(cellOf(mode).querySelector("input[type=color]")!, {
      target: { value: "#ff0000" },
    })
    const { value } = posts(sentAs).at(-1)!
    expect(value).toMatchObject({ components: [1, 0, 0] })
    return value as { alpha?: number }
  }
  const alphaBox = () =>
    screen.getAllByRole<HTMLInputElement>("spinbutton").at(-1)!

  beforeEach(() => render(<App />))

  it("in the mode beneath it", () => {
    show()
    typeIn("dark", "#00000080")
    expect(pickRed("dim")).toMatchObject(half)
    expect(pickRed("night")).toMatchObject(half)
  })

  it("in the nearest mode beneath it, though another's is newer", () => {
    show()
    typeIn("dim", "#00000080")
    typeIn("dark", "#00000040")
    expect(pickRed("night")).toMatchObject(half)
  })

  it("in its own column first", () => {
    show()
    typeIn("dim", "#00000080")
    typeIn("dark", "#00000040")
    expect(pickRed("dim")).toMatchObject(half)
  })

  it("not when it has a value of its own", () => {
    show("light", ink)
    typeIn("dark", "#00000080")
    expect(pickRed("dim")).not.toHaveProperty("alpha")
  })

  it("not in a mode it is not built on", () => {
    show()
    typeIn("light", "#00000080")
    typeIn("dim", "#00000080")
    expect(pickRed("dark")).not.toHaveProperty("alpha")
  })

  it("not once VS Code refused it", () => {
    show()
    typeIn("dark", "#00000080")
    show("light", {}, 1)
    expect(pickRed("dim")).not.toHaveProperty("alpha")
  })

  it.each([
    ["its column", () => typeIn("dark", "#00000080")],
    ["the panel", () => type(alphaBox(), "0.502")],
  ])("in the open file, from %s", (_, edit) => {
    show("dark")
    edit()
    expect(pickRed("dim")).toMatchObject(half)
  })

  it("in another mode that writes the same file", () => {
    show()
    typeIn("dark", "#00000080")
    expect(pickRed("dusk")).toMatchObject(half)
    typeIn("dusk", "#00000040")
    expect(pickRed("dark")).toMatchObject(quarter)
  })

  it("in another mode that writes the open file, which its panel shows", () => {
    show("dark")
    typeIn("dusk", "#00000080")
    expect(alphaBox().value).toBe("0.502")
    expect(pickRed("dark", "setValue")).toMatchObject(half)
  })

  it("typed back, writes nothing for an edit beneath it", () => {
    show()
    typeIn("dark", "#00000080")
    act(() => cellOf("dim").querySelector<HTMLElement>(".cell")!.focus())
    const input = document.activeElement as HTMLInputElement
    fireEvent.input(input, { target: { value: "#000000" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(posts("setModeValue").map(m => m.context)).toEqual(["dark"])
  })
})

describe("App panel resizer", () => {
  const handle = () => screen.getByRole("separator", { name: "Resize panel" })

  it("restores and saves the default width on double click", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    fireEvent.keyDown(handle(), { key: "ArrowLeft" })
    fireEvent.doubleClick(handle())
    expect(vi.mocked(setPanelWidthState).mock.calls.at(-1)).toEqual([440])
    expect(handle().getAttribute("aria-valuenow")).toBe("440")
  })

  it("ignores other keys and a release with no drag", () => {
    render(<App />)
    init(doc, { selected: ["color", "a"] })
    fireEvent.keyDown(handle(), { key: "x" })
    fireEvent.pointerUp(handle())
    expect(setPanelWidthState).not.toHaveBeenCalled()
  })
})
