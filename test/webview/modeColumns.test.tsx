import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import type { ComponentProps } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

vi.mock("../../src/webview/vscodeApi", () => ({
  post: vi.fn(),
  getPanelWidth: vi.fn(),
  getSelectedPath: vi.fn(),
  setPanelWidthState: vi.fn(),
  setSelectedPathState: vi.fn(),
}))

import { post } from "../../src/webview/vscodeApi"
import { App } from "../../src/webview/App"
import { Table, type TableModes } from "../../src/webview/components/Table"
import { inlineModeValues } from "../../src/core/inlineModes"
import { parseTokens } from "../../src/core/parse"
import { resolveAliases } from "../../src/core/resolve"
import { DEFAULT_SETTINGS } from "../../src/webview/lib/settings"
import type { Modes } from "../../src/shared/protocol"
import { group, token } from "./fixtures"
import type { GroupNode, TokenNode, TokenType } from "../../src/core/types"
import "../../src/webview/styles"

/** A mode file's value columns, one per shown mode, and the
 *  toolbar's mode dropdown and view toggle. */

/** The width the table reports when it mounts. */
let tableWidth = 1000
beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(private readonly report: (e: unknown[]) => void) {}
    observe() {
      this.report([{ contentRect: { width: tableWidth } }])
    }
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  tableWidth = 1000
  cleanup()
  vi.clearAllMocks()
})

const color = "color" as TokenType
const dimension = "dimension" as TokenType
const root = () =>
  group(
    [],
    [
      group(
        ["theme"],
        [token(["theme", "accent"], "#2563eb", { type: color })],
      ),
    ],
  )
const values: Modes["values"] = {
  light: { "theme.accent": { value: "#2563eb", file: "light.tokens.json" } },
  dark: { "theme.accent": { value: "#60a5fa", file: "dark.tokens.json" } },
  remote: { "theme.accent": { value: "#000000" } },
}
const edits = {
  rename: vi.fn(),
  setValue: vi.fn(),
  setDescription: vi.fn(),
  reorder: vi.fn(),
}

/** The table over `tree`, with these edits, modes and pending changes. */
const renderWith = (
  tree: GroupNode,
  props: Pick<ComponentProps<typeof Table>, "edits" | "modes" | "latest">,
) =>
  render(
    <Table
      root={tree}
      aliasCandidates={[]}
      query=""
      scopePath={[]}
      selectedKey={null}
      issues={new Map()}
      onSelect={vi.fn()}
      onOpen={vi.fn()}
      {...props}
    />,
  )

function renderTable(shown: string[]) {
  const modes: TableModes = { own: "light", values, shown, setValue: vi.fn() }
  renderWith(root(), { edits, modes })
  return modes
}

const headers = () =>
  [...document.querySelectorAll("thead th")].map(th => th.textContent)
const cells = () => [
  ...document.querySelectorAll<HTMLElement>("tr.token .value-cell"),
]

describe("mode columns", () => {
  it("side by side, gives every mode a column, and Description one when there is room", () => {
    tableWidth = 1200
    renderTable(["light", "dark", "remote"])
    expect(headers()).toContain("Description")
    // Name and Type still resize; the mode columns share what is left.
    expect(
      screen.getAllByRole("separator").map(s => s.getAttribute("aria-label")),
    ).toEqual(["Resize Name column", "Resize Type column"])
    cleanup()
    tableWidth = 1199
    renderTable(["light", "dark", "remote"])
    expect(headers()).toEqual(["Name", "light", "dark", "remote", "Type", ""])
    expect(cells().map(c => c.textContent)).toEqual([
      "#2563eb",
      "#60a5fa",
      "#000000",
    ])
  })

  it("writes this file's own mode through setValue, another mode through its own file", () => {
    const modes = renderTable(["light", "dark"])
    const [light, dark] = cells()
    fireEvent.focus(light.querySelector(".cell")!)
    fireEvent.change(screen.getByDisplayValue("#2563eb"), {
      target: { value: "#ff0000" },
    })
    fireEvent.keyDown(screen.getByDisplayValue("#ff0000"), { key: "Enter" })
    expect(edits.setValue).toHaveBeenCalledWith(
      ["theme", "accent"],
      expect.anything(),
    )
    fireEvent.focus(dark.querySelector(".cell")!)
    fireEvent.change(screen.getByDisplayValue("#60a5fa"), {
      target: { value: "#00ff00" },
    })
    fireEvent.keyDown(screen.getByDisplayValue("#00ff00"), { key: "Enter" })
    expect(modes.setValue).toHaveBeenCalledWith(
      "dark",
      ["theme", "accent"],
      expect.anything(),
    )
  })

  const blue = {
    colorSpace: "srgb",
    components: [0, 0, 1],
    hex: "#0000ff",
  }
  /** Types `#0000ff` in the last cell of a table whose one token is `node`. */
  const typeBlue = (
    node: TokenNode,
    modes?: Partial<TableModes>,
    latest?: (t: TokenNode) => TokenNode,
  ) => {
    const setValue = vi.fn()
    renderWith(group([], [node]), {
      edits: { ...edits, setValue },
      latest,
      modes: modes && {
        own: "light",
        shown: ["dark"],
        values: {},
        setValue,
        ...modes,
      },
    })
    fireEvent.focus(cells().at(-1)!.querySelector(".cell")!)
    const input = document.querySelector("input.inline")!
    fireEvent.change(input, { target: { value: "#0000ff" } })
    fireEvent.keyDown(input, { key: "Enter" })
    return setValue
  }

  it.each([
    ["none of its own", {}],
    ["another from its group", { type: dimension, typeIsInherited: true }],
  ])(
    "reads text typed over a reference by the reference's type, with %s (#277)",
    (_, given) => {
      const bg = token(["bg"], "{ink}", { resolvedType: color, ...given })
      expect(typeBlue(bg)).toHaveBeenCalledWith(["bg"], blue)
      cleanup()
      const dark = { bg: { value: undefined, file: "dark.tokens.json" } }
      expect(typeBlue(bg, { values: { dark } })).toHaveBeenCalledWith(
        "dark",
        ["bg"],
        blue,
      )
    },
  )

  it("reads text typed in a mode by the type a mode gives it, when the open file has none (#278)", () => {
    const file = "dark.tokens.json"
    const values = {
      light: { bg: { value: 1 } },
      dark: { bg: { value: undefined, file } },
      dim: { bg: { value: blue, type: color } },
    }
    const setValue = typeBlue(token(["bg"], 1), { values })
    expect(setValue).toHaveBeenCalledWith("dark", ["bg"], blue)
  })

  it("reads text typed over a mode's own value with no type as before (#278)", () => {
    const file = "dark.tokens.json"
    const values = {
      dark: { bg: { value: 1, file, held: true } },
      dim: { bg: { value: blue, type: color } },
    }
    const setValue = typeBlue(token(["bg"], 1), { values })
    expect(setValue).toHaveBeenCalledWith("dark", ["bg"], "#0000ff")
  })

  it("reads text typed in a mode by the type its group is getting, before another mode's (#278)", () => {
    const file = "dark.tokens.json"
    const values = {
      dark: { bg: { value: undefined, file } },
      dim: { bg: { value: blue, type: color } },
    }
    const latest = (t: TokenNode) => ({
      ...t,
      type: dimension,
      typeIsInherited: true,
    })
    // Read as a dimension, as the host will write it, a color is refused.
    expect(
      typeBlue(token(["bg"], 1), { values }, latest),
    ).not.toHaveBeenCalled()
  })

  it("reads text typed over a reference by its type, whatever type its group is getting (#277)", () => {
    const bg = token(["bg"], "{ink}", { resolvedType: color })
    const latest = (t: TokenNode) => ({
      ...t,
      type: dimension,
      typeIsInherited: true,
    })
    expect(typeBlue(bg, undefined, latest)).toHaveBeenCalledWith(["bg"], blue)
  })

  it("makes a mode with no file of its own read-only", () => {
    renderTable(["light", "remote"])
    const remote = cells()[1]
    expect(remote.querySelector(".cell.readonly")).not.toBeNull()
    expect(remote.querySelector(".alias-trigger")).toBeNull()
  })

  it("in single view, shows the chosen mode under its own name", () => {
    renderTable(["dark"])
    expect(headers()).toContain("dark")
    expect(cells().map(c => c.textContent)).toEqual(["#60a5fa"])
  })
})

/** In a narrow mode column the alias chip shrinks and ellipsizes
 *  inside its own pill. As an inline-block in a block cell it was atomic to
 *  the cell's ellipsis, so the whole chip turned into "…". jsdom has no
 *  layout, so this pins the computed styles that give the chip its room. */
describe("mode column alias chip", () => {
  it("lays the swatch and chip out as a row the chip can shrink in", () => {
    const aliased = () =>
      group(
        [],
        [
          group(
            ["theme"],
            [
              token(["theme", "accent"], "{color.blue-600}", {
                type: color,
                resolvedValue: {
                  colorSpace: "srgb",
                  components: [0.15, 0.39, 0.92],
                  hex: "#2563eb",
                },
              }),
            ],
          ),
        ],
      )
    const aliasValues: Modes["values"] = {
      light: {
        "theme.accent": {
          value: "{color.blue-600}",
          resolved: {
            colorSpace: "srgb",
            components: [0.15, 0.39, 0.92],
            hex: "#2563eb",
          },
          file: "light.tokens.json",
        },
      },
      dark: {
        "theme.accent": {
          value: "{color.blue-400}",
          resolved: {
            colorSpace: "srgb",
            components: [0.38, 0.65, 0.98],
            hex: "#60a5fa",
          },
          file: "dark.tokens.json",
        },
      },
    }
    const modes: TableModes = {
      own: "light",
      values: aliasValues,
      shown: ["light", "dark"],
      setValue: vi.fn(),
    }
    renderWith(aliased(), { edits, modes })
    for (const cell of cells().map(
      c => c.querySelector<HTMLElement>(".cell")!,
    )) {
      const [glyph, chip] = [...cell.children] as HTMLElement[]
      expect(glyph.classList).toContain("glyph")
      expect(chip.classList).toContain("chip")
      expect(getComputedStyle(cell).display).toBe("flex")
      expect(getComputedStyle(glyph).flexShrink).toBe("0")
      expect(parseFloat(getComputedStyle(chip).minWidth)).toBe(0)
    }
  })
})

describe("mode toolbar", () => {
  const init = (modes?: Modes, modeView = DEFAULT_SETTINGS.modeView) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type: "init",
            model: parseTokens(
              '{"theme":{"$type":"color","accent":{"$value":"#2563eb"}}}',
            ),
            validation: { issues: [] },
            externalTokens: [],
            settings: { ...DEFAULT_SETTINGS, modeView },
            scope: [],
            columnWidths: {},
            modes,
          },
        }),
      )
    })
  const modes: Modes = {
    modifier: "theme",
    contexts: ["light", "dark", "remote"],
    own: "light",
    active: "light",
    values,
  }

  it("offers every mode in a dropdown that makes the pick the active one", () => {
    render(<App />)
    init(modes, "single")
    const select = screen.getByRole("combobox") as HTMLSelectElement
    expect([...select.options].map(o => o.value)).toEqual([
      "light",
      "dark",
      "remote",
    ])
    fireEvent.change(select, { target: { value: "dark" } })
    expect(post).toHaveBeenCalledWith({ type: "setMode", context: "dark" })
    expect(headers()).toContain("dark")
  })

  it("saves the view toggle as the setting, and hides the dropdown side by side", () => {
    render(<App />)
    init(modes, "single")
    fireEvent.click(
      screen.getByRole("radio", { name: "Every mode side by side" }),
    )
    expect(post).toHaveBeenCalledWith({
      type: "setModeView",
      view: "sideBySide",
    })
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(headers()).toEqual(["Name", "light", "dark", "remote", "Type", ""])
  })

  it("opens side by side by default", () => {
    render(<App />)
    init(modes)
    expect(headers()).toEqual(["Name", "light", "dark", "remote", "Type", ""])
  })

  it("shows none of it on a file that is not a mode file", () => {
    render(<App />)
    init(undefined)
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(screen.queryByRole("radiogroup")).toBeNull()
  })
})

/** Modes written inside the tokens (#155): the same columns, from the file's
 *  own `$extensions.mode`. */
describe("modes inside tokens (#155)", () => {
  const doc = JSON.stringify({
    white: { $type: "color", $value: "#ffffff" },
    black: { $type: "color", $value: "#000000" },
    bg: {
      $type: "color",
      $value: "{white}",
      $extensions: { mode: { dark: "{black}" } },
    },
    page: { $type: "color", $value: "{bg}" },
  })
  const open = (
    view: "single" | "sideBySide",
    type = "init",
    externalTokens: unknown[] = [],
  ) => {
    const model = parseTokens(doc)
    const tokens = resolveAliases(model)
    const modes: Modes = {
      inline: true,
      modifier: "mode",
      contexts: ["$value", "dark"],
      own: "$value",
      active: "$value",
      values: inlineModeValues(tokens, key => tokens.get(key)),
    }
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            type,
            model,
            validation: { issues: [] },
            externalTokens,
            settings: { ...DEFAULT_SETTINGS, modeView: view },
            scope: [],
            columnWidths: {},
            modes,
          },
        }),
      )
    })
  }
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLElement>("tr.token")].find(tr =>
      tr.textContent!.startsWith(name),
    )!
  const cellsOf = (name: string) => [
    ...row(name).querySelectorAll<HTMLElement>(".value-cell"),
  ]

  it("has a Value column and one per mode, a mode the token leaves out dimmed", () => {
    render(<App />)
    open("sideBySide")
    expect(headers().slice(0, 3)).toEqual(["Name", "Value", "dark"])
    // Only a mode's name keeps the case it is written in.
    expect(
      [...document.querySelectorAll("th.mode-head")].map(h => h.textContent),
    ).toEqual(["dark"])
    expect(document.querySelector("col")!.style.width).toBe("24%")
    expect(cellsOf("bg").map(c => c.textContent)).toEqual([
      "{white}",
      "{black}",
    ])
    expect(cellsOf("bg")[1].classList).not.toContain("fallback")
    // An alias it does not override still shows what it comes to in dark.
    const [, dark] = cellsOf("page")
    expect(dark.classList).toContain("fallback")
    expect(dark.querySelector(".cell")!.getAttribute("title")).toBe(
      "bg → #000000\nNot set for dark, so it follows Value",
    )
    expect(
      cellsOf("white")[1].querySelector(".cell")!.getAttribute("title"),
    ).toBe("Not set for dark, so it follows Value")
    expect(
      getComputedStyle(dark.querySelector<HTMLElement>(".cell")!).opacity,
    ).toBe("0.6")
  })

  it("sends an edit with the mode it is for", () => {
    render(<App />)
    open("sideBySide")
    fireEvent.focus(cellsOf("page")[1].querySelector(".cell")!)
    const input = screen.getByDisplayValue("{bg}")
    fireEvent.change(input, { target: { value: "{black}" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(post).toHaveBeenCalledWith({
      type: "setModeValue",
      context: "dark",
      path: ["page"],
      value: "{black}",
    })
  })

  it("offers aliases as the column's mode has them", () => {
    render(<App />)
    open("sideBySide")
    fireEvent.click(cellsOf("white")[1].querySelector(".alias-trigger")!)
    // `bg` is black in dark, so white may point at it there and not in light.
    const options = screen.getAllByRole("option").map(o => o.textContent)
    expect(options.some(o => o!.includes("bg"))).toBe(true)
    fireEvent.mouseDown(document.body)
    fireEvent.click(cellsOf("white")[0].querySelector(".alias-trigger")!)
    expect(
      screen.getAllByRole("option").some(o => o.textContent!.includes("bg")),
    ).toBe(false)
  })

  it("follows this file's token when another file has one at the same path", () => {
    render(<App />)
    // Another file's `bg` leads back to white in dark; this file's does not.
    const other = parseTokens(
      '{ "bg": { "$type": "color", "$value": "{white}" } }',
    )
    open("sideBySide", "init", other.root.children)
    fireEvent.click(cellsOf("white")[1].querySelector(".alias-trigger")!)
    expect(
      screen.getAllByRole("option").some(o => o.textContent!.includes("page")),
    ).toBe(true)
  })

  it("shows the picked mode alone, keeps it over an update, and sets no active set", () => {
    render(<App />)
    open("single")
    const select = screen.getByRole("combobox") as HTMLSelectElement
    expect([...select.options].map(o => o.text)).toEqual(["Value", "dark"])
    fireEvent.change(select, { target: { value: "dark" } })
    expect(headers()).toContain("dark")
    open("single", "update")
    expect(headers()).toContain("dark")
    expect(headers()).not.toContain("Value")
    expect(post).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "setMode" }),
    )
  })
})
