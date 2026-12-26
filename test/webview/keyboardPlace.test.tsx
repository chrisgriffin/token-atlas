/**
 * #185: the keyboard's place in the visual editor, after a control with focus
 * goes away and after the current row does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"

// Before the editor's modules load: VS Code gives its page this function.
vi.hoisted(() =>
  vi.stubGlobal("acquireVsCodeApi", () => ({
    postMessage: () => {},
    getState: () => undefined,
    setState: () => {},
  })),
)

import { validate } from "../../src/core"
import { parseTokens } from "../../src/core/parse"
import { resolveAliases } from "../../src/core/resolve"
import type { HostToWebview } from "../../src/shared/protocol"
import { App } from "../../src/webview/App"
import { DEFAULT_SETTINGS } from "../../src/webview/lib/settings"

const COLORS = ["red", "green", "blue", "pink", "gray", "teal"]
const file = (names = COLORS) => ({
  brand: {
    color: {
      $type: "color",
      ...Object.fromEntries(names.map(name => [name, { $value: "#f00" }])),
    },
  },
})

const receive = (data: unknown) =>
  act(() => void window.dispatchEvent(new MessageEvent("message", { data })))
/** What the host sends for `json`. */
function show(json: unknown, type: HostToWebview["type"] = "update") {
  const model = parseTokens(JSON.stringify(json))
  resolveAliases(model)
  receive({
    type,
    uri: "file:///t.json",
    model,
    validation: validate(model),
    externalTokens: [],
    settings: DEFAULT_SETTINGS,
    scope: [],
    columnWidths: {},
  })
}
/** The host has deleted `names`: the new file, then what went. */
function remove(...names: string[]) {
  show(file(COLORS.filter(name => !names.includes(name))))
  for (const name of names)
    receive({ type: "deleted", path: ["brand", "color", name] })
}

const row = (name: string) =>
  document.querySelector<HTMLElement>(`tr[data-key="brand.color.${name}"]`)!
const wrap = () => document.querySelector<HTMLElement>(".table-wrap")!
const panel = () => document.querySelector<HTMLElement>(".panel")!
const title = () => panel()?.querySelector("h2")?.textContent
const picker = () =>
  screen.queryByPlaceholderText("Search tokens to reference…")
const current = () =>
  document
    .querySelector<HTMLElement>("tr.token.active")
    ?.dataset.key!.split(".")
    .pop()
/** Makes a row the current one, with focus on the table, as a click does. */
const goTo = (name: string) => {
  act(() => wrap().focus())
  fireEvent.click(row(name).querySelector(".type-cell")!)
}
const press = (key: string) =>
  fireEvent.keyDown(document.activeElement!, { key })
/** A click with the mouse or Enter: the control has focus when it acts. */
const use = (control: HTMLElement) => {
  act(() => control.focus())
  fireEvent.click(control)
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    vi.fn(
      class {
        observe = vi.fn()
        disconnect = vi.fn()
      },
    ),
  )
  // jsdom says no when nothing is focused; a browser goes by the window.
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  render(<App />)
  show(file(), "init")
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("#185 keeps the keyboard's place: the alias picker", () => {
  const openPicker = () => {
    goTo("green")
    use(
      within(row("green")).getByRole("button", {
        name: "Alias to another token",
      }),
    )
    expect(document.activeElement).toBe(picker())
  }

  it.each(["Escape", "Enter"])("in the table, closed with %s", key => {
    openPicker()
    press(key)
    expect(picker()).toBeNull()
    expect(document.activeElement).toBe(wrap())
    press("ArrowDown")
    expect(current()).toBe("blue")
  })

  it("on the row it was opened on, though another was the current one", () => {
    goTo("gray")
    use(
      within(row("red")).getByRole("button", {
        name: "Alias to another token",
      }),
    )
    expect(current()).toBe("red")
    press("Escape")
    press("ArrowDown")
    expect(current()).toBe("green")
  })

  it("in the panel, after a pick", () => {
    goTo("green")
    press("Enter")
    use(within(panel()).getByRole("button", { name: "Link to token" }))
    press("Enter")
    expect(picker()).toBeNull()
    expect(document.activeElement).toBe(panel())
  })

  it("not while another editor has focus", () => {
    openPicker()
    const input = picker()!
    vi.mocked(document.hasFocus).mockReturnValue(false)
    fireEvent.keyDown(input, { key: "Escape" })
    expect(document.activeElement).toBe(document.body)
  })
})

describe("#185 keeps the keyboard's place: the panel", () => {
  const crumb = (name: string) => within(panel()).getByRole("button", { name })
  const openRed = () => {
    goTo("red")
    press("Enter")
  }

  it("a breadcrumb leaves focus in the panel, and Escape then closes it", () => {
    openRed()
    use(crumb("color"))
    expect(title()).toBe("color")
    expect(document.activeElement).toBe(panel())
    use(crumb("brand"))
    expect(title()).toBe("brand")
    expect(document.activeElement).toBe(panel())
    press("Escape")
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(wrap())
  })

  it("a rename does too, once the file has it", () => {
    openRed()
    use(crumb("red"))
    fireEvent.change(document.activeElement!, { target: { value: "ruby" } })
    press("Enter")
    expect(panel()).toBeNull()
    show(file(["ruby", ...COLORS.slice(1)]))
    expect(title()).toBe("ruby")
    expect(document.activeElement).toBe(panel())
  })

  it("a canceled rename does too", () => {
    openRed()
    use(crumb("red"))
    press("Escape")
    expect(title()).toBe("red")
    expect(document.activeElement).toBe(panel())
  })

  it("coming back to the window from another editor does too", () => {
    openRed()
    act(() => crumb("Move down").focus())
    act(() => (document.activeElement as HTMLElement).blur())
    fireEvent.focus(window)
    expect(document.activeElement).toBe(panel())
  })

  it("moving through the rows with the panel open leaves focus in the table", () => {
    openRed()
    press("ArrowDown")
    expect(title()).toBe("green")
    expect(document.activeElement).toBe(wrap())
  })

  it("one that opens before the editor is used takes no focus", () => {
    receive({ type: "scope", path: [], select: ["brand", "color", "red"] })
    expect(title()).toBe("red")
    expect(document.activeElement).toBe(document.body)
  })
})

describe("#185 keeps the keyboard's place: a deleted row", () => {
  it.each([
    ["ArrowDown", "pink"],
    ["ArrowUp", "green"],
  ])("%s goes on from where it was", (key, to) => {
    goTo("blue")
    remove("blue")
    expect(current()).toBeUndefined()
    press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "gray"],
    ["ArrowUp", "red"],
  ])("%s does when its neighbors went with it", (key, to) => {
    goTo("blue")
    remove("green", "blue", "pink")
    press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "gray"],
    ["ArrowUp", "gray"],
  ])("%s at the end goes to the last row left", (key, to) => {
    goTo("teal")
    remove("teal")
    press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "blue"],
    ["ArrowUp", "red"],
  ])("%s goes on from a row still there after a group was shown", (key, to) => {
    goTo("green")
    press("Enter")
    use(within(panel()).getByRole("button", { name: "color" }))
    press("Escape")
    expect(current()).toBeUndefined()
    press(key)
    expect(current()).toBe(to)
  })

  it("a filter still starts at its first match", () => {
    goTo("pink")
    fireEvent.change(screen.getByPlaceholderText("Filter tokens…"), {
      target: { value: "re" },
    })
    act(() => wrap().focus())
    press("ArrowDown")
    expect(current()).toBe("red")
  })
})
