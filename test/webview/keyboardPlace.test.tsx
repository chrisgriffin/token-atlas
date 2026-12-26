/**
 * #185: the keyboard's place in the visual editor, after the control with
 * focus goes away or is disabled, and after the current row goes.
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

/** Runs `f`, then lets the page notice what it removed. */
const does = (f: () => unknown) => act(async () => void f())
const receive = (data: unknown) =>
  does(() => window.dispatchEvent(new MessageEvent("message", { data })))
/** What the host sends for `json`. */
async function show(json: unknown, type: HostToWebview["type"] = "update") {
  const model = parseTokens(JSON.stringify(json))
  resolveAliases(model)
  await receive({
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
async function remove(...names: string[]) {
  await show(file(COLORS.filter(name => !names.includes(name))))
  for (const name of names)
    await receive({ type: "deleted", path: ["brand", "color", name] })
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
const goTo = async (name: string) => {
  act(() => wrap().focus())
  await does(() => fireEvent.click(row(name).querySelector(".type-cell")!))
}
const press = (key: string) =>
  does(() => fireEvent.keyDown(document.activeElement!, { key }))
/** A click with the mouse or Enter: the control has focus when it acts. */
const use = (control: HTMLElement) => {
  act(() => control.focus())
  return does(() => fireEvent.click(control))
}
const type = (text: string) =>
  fireEvent.change(document.activeElement!, { target: { value: text } })

beforeEach(async () => {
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
  await show(file(), "init")
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("#185 keeps the keyboard's place: the alias picker", () => {
  const openPicker = async () => {
    await goTo("green")
    await use(
      within(row("green")).getByRole("button", {
        name: "Alias to another token",
      }),
    )
    expect(document.activeElement).toBe(picker())
  }

  it.each(["Escape", "Enter"])("in the table, closed with %s", async key => {
    await openPicker()
    await press(key)
    expect(picker()).toBeNull()
    expect(document.activeElement).toBe(wrap())
    await press("ArrowDown")
    expect(current()).toBe("blue")
  })

  it("on the row it was opened on, though another was the current one", async () => {
    await goTo("gray")
    await use(
      within(row("red")).getByRole("button", {
        name: "Alias to another token",
      }),
    )
    expect(current()).toBe("red")
    await press("Escape")
    await press("ArrowDown")
    expect(current()).toBe("green")
  })

  it("in the panel, after a pick", async () => {
    await goTo("green")
    await press("Enter")
    await use(within(panel()).getByRole("button", { name: "Link to token" }))
    await press("Enter")
    expect(picker()).toBeNull()
    expect(panel().contains(document.activeElement)).toBe(true)
    // Once the file has the reference, on the button that opened it.
    const { color } = file().brand
    await show({
      brand: { color: { ...color, green: { $value: "{brand.color.red}" } } },
    })
    expect(document.activeElement).toBe(
      within(panel()).getByRole("button", { name: "Unlink from token" }),
    )
  })

  it("not while another editor has focus", async () => {
    await openPicker()
    const input = picker()!
    vi.mocked(document.hasFocus).mockReturnValue(false)
    await does(() => fireEvent.keyDown(input, { key: "Escape" }))
    expect(document.activeElement).toBe(document.body)
  })
})

describe("#185 keeps the keyboard's place: the panel", () => {
  const crumb = (name: string) => within(panel()).getByRole("button", { name })
  const openRed = async () => {
    await goTo("red")
    await press("Enter")
  }

  it("a breadcrumb leaves focus in the panel, and Escape then closes it", async () => {
    await openRed()
    await use(crumb("color"))
    expect(title()).toBe("color")
    expect(document.activeElement).toBe(panel())
    await use(crumb("brand"))
    expect(title()).toBe("brand")
    expect(document.activeElement).toBe(panel())
    await press("Escape")
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(wrap())
  })

  it("a rename does too, once the file has it", async () => {
    await openRed()
    await use(crumb("red"))
    type("ruby")
    await press("Enter")
    expect(panel()).toBeNull()
    await show(file(["ruby", ...COLORS.slice(1)]))
    expect(title()).toBe("ruby")
    expect(document.activeElement).toBe(panel())
  })

  it("the rename box closing as Tab moves on does not call focus back", async () => {
    await openRed()
    await use(crumb("red"))
    // A browser closes the box between the two controls' focus.
    await does(() =>
      fireEvent.focusOut(document.activeElement!, {
        relatedTarget: crumb("Move up"),
      }),
    )
    expect(crumb("red")).toBeTruthy()
    expect(document.activeElement).toBe(document.body)
  })

  it("a rename that Tab leaves the box with does too", async () => {
    await openRed()
    await use(crumb("red"))
    type("ruby")
    await does(() =>
      fireEvent.focusOut(document.activeElement!, {
        relatedTarget: crumb("Move up"),
      }),
    )
    expect(panel()).toBeNull()
    await show(file(["ruby", ...COLORS.slice(1)]))
    expect(title()).toBe("ruby")
    expect(document.activeElement).toBe(panel())
  })

  it("the rename box, closed by a visit to another editor, gives the name focus", async () => {
    await openRed()
    await use(crumb("red"))
    vi.mocked(document.hasFocus).mockReturnValue(false)
    await does(() => (document.activeElement as HTMLElement).blur())
    expect(document.activeElement).toBe(document.body)
    vi.mocked(document.hasFocus).mockReturnValue(true)
    fireEvent.focus(window)
    expect(document.activeElement).toBe(crumb("red"))
  })

  it("the Enter that closes the rename box does not press the name", async () => {
    await openRed()
    await use(crumb("red"))
    await press("Enter")
    expect(document.activeElement).toBe(crumb("red"))
    // False: the browser is told not to go on to the click.
    expect(fireEvent.keyPress(crumb("red"), { key: "Enter" })).toBe(false)
    await press("Enter")
    expect(fireEvent.keyPress(crumb("red"), { key: "Enter" })).toBe(true)
  })

  it("a rename the file never gets gives the keys back to the table", async () => {
    await openRed()
    await use(crumb("red"))
    type("ruby")
    await press("Enter")
    expect(document.activeElement).toBe(document.body)
    await show(file())
    expect(document.activeElement).toBe(wrap())
  })

  it("a canceled rename goes back to the name", async () => {
    await openRed()
    await use(crumb("red"))
    await press("Escape")
    expect(title()).toBe("red")
    expect(document.activeElement).toBe(crumb("red"))
  })

  it("coming back to the window from another editor does too", async () => {
    await openRed()
    act(() => crumb("Move down").focus())
    act(() => (document.activeElement as HTMLElement).blur())
    fireEvent.focus(window)
    expect(document.activeElement).toBe(panel())
  })

  it("moving through the rows with the panel open leaves focus in the table", async () => {
    await openRed()
    await press("ArrowDown")
    expect(title()).toBe("green")
    expect(document.activeElement).toBe(wrap())
  })

  it("one that opens before the editor is used takes no focus", async () => {
    await receive({
      type: "scope",
      path: [],
      select: ["brand", "color", "red"],
    })
    expect(title()).toBe("red")
    expect(document.activeElement).toBe(document.body)
  })
})

describe("#185 keeps the keyboard's place: a deleted row", () => {
  it.each([
    ["ArrowDown", "pink"],
    ["ArrowUp", "green"],
  ])("%s goes on from where it was", async (key, to) => {
    await goTo("blue")
    await remove("blue")
    expect(current()).toBeUndefined()
    await press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "gray"],
    ["ArrowUp", "red"],
  ])("%s does when its neighbors went with it", async (key, to) => {
    await goTo("blue")
    await remove("green", "blue", "pink")
    await press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "gray"],
    ["ArrowUp", "gray"],
  ])("%s at the end goes to the last row left", async (key, to) => {
    await goTo("teal")
    await remove("teal")
    await press(key)
    expect(current()).toBe(to)
  })

  it.each([
    ["ArrowDown", "blue"],
    ["ArrowUp", "red"],
  ])(
    "%s goes on from a row still there after a group was shown",
    async (key, to) => {
      await goTo("green")
      await press("Enter")
      await use(within(panel()).getByRole("button", { name: "color" }))
      await press("Escape")
      expect(current()).toBeUndefined()
      await press(key)
      expect(current()).toBe(to)
    },
  )

  it("a filter still starts at its first match", async () => {
    await goTo("pink")
    fireEvent.change(screen.getByPlaceholderText("Filter tokens…"), {
      target: { value: "re" },
    })
    act(() => wrap().focus())
    await press("ArrowDown")
    expect(current()).toBe("red")
  })
})

describe("#185 keeps the keyboard's place: a control that goes away", () => {
  const button = (name: string) => within(panel()).getByRole("button", { name })
  const px = (value: number) => ({ value, unit: "px" })
  const stop = (position: number) => ({ color: "#f00", position })
  const MISC = {
    ...file(),
    misc: {
      raw: { $value: { a: 1 } },
      size: { $type: "number", $value: 4 },
      border: {
        $type: "border",
        $value: { color: "#f00", width: "{misc.width}", style: "solid" },
      },
      width: { $type: "dimension", $value: px(1) },
      fade: { $type: "gradient", $value: [stop(0), stop(0.5), stop(1)] },
    },
  }
  const withRaw = (value: unknown) => ({
    ...MISC,
    misc: { ...MISC.misc, raw: { $value: value } },
  })
  /** Opens the panel on one of MISC's tokens. */
  const open = async (name: string) => {
    await show(MISC)
    await receive({ type: "scope", path: [], select: ["misc", name] })
  }
  const json = () => panel().querySelector<HTMLElement>("textarea")!

  it.each(["Edit blue", "Select blue"])(
    "%s, with its row deleted",
    async name => {
      await goTo("blue")
      const control = row("blue").querySelector<HTMLElement>(
        `[aria-label="${name}"]`,
      )!
      act(() => control.focus())
      await remove("blue")
      expect(document.activeElement).toBe(wrap())
      await press("ArrowDown")
      expect(current()).toBe("pink")
    },
  )

  it("Reload, which goes on to the JSON it loaded", async () => {
    await open("raw")
    act(() => json().focus())
    type('{"a": 9')
    await show(withRaw({ a: 2 }))
    await use(button("Reload"))
    expect(document.activeElement).toBe(json())
    await press("Escape")
    expect(panel()).toBeNull()
  })

  it("Save value, disabled by a change to the file", async () => {
    await open("raw")
    act(() => json().focus())
    type('{"a": 9')
    act(() => button("Save value").focus())
    await show(withRaw({ a: 2 }))
    expect(button("Save value").matches(":disabled")).toBe(true)
    expect(document.activeElement).toBe(json())
  })

  it("Save value, once it has made the token a reference", async () => {
    await open("raw")
    act(() => button("Save value").focus())
    await show(withRaw("{misc.size}"))
    expect(document.activeElement).toBe(button("Unlink from token"))
  })

  it("Unlink in a field, where Tab goes on to the field's own control", async () => {
    await open("border")
    const color = panel().querySelector("input.mono")
    await use(button("Unlink from token"))
    expect(document.activeElement).toBe(color)
  })

  it("Remove on the last stop, which goes to the one before", async () => {
    await open("fade")
    await press("Enter")
    await use(button("Remove stop 3"))
    expect(document.activeElement).toBe(button("Remove stop 2"))
    // Enter still held down repeats, and removes no other.
    const held = { key: "Enter", repeat: true }
    fireEvent.keyDown(button("Remove stop 2"), held)
    expect(fireEvent.keyPress(button("Remove stop 2"), held)).toBe(false)
  })

  it.each([
    [
      "a text field",
      () => screen.getByPlaceholderText("Optional $description"),
    ],
    ["a number field", () => screen.getByRole("spinbutton")],
  ])("Enter in %s keeps focus there", async (_, field) => {
    await open("size")
    act(() => field().focus())
    type("7")
    await press("Enter")
    expect(document.activeElement).toBe(field())
    await press("Escape")
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(wrap())
  })

  it("the next cell, when Tab out of a new name moves on before the file has it", async () => {
    await goTo("red")
    act(() => row("red").querySelector<HTMLElement>(".cell")!.focus())
    type("ruby")
    act(() => row("red").querySelector<HTMLElement>(".cell.mono")!.focus())
    await show(file(["ruby", ...COLORS.slice(1)]))
    expect(document.activeElement).toBe(wrap())
    await press("ArrowDown")
    expect(current()).toBe("green")
  })

  it("the scope's Show all tokens", async () => {
    await receive({ type: "scope", path: ["brand"] })
    await use(screen.getByRole("button", { name: "Show all tokens" }))
    expect(document.activeElement).toBe(wrap())
  })

  it("the problems bar, once the last problem is fixed", async () => {
    await show({ size: { $type: "number", $value: "x" } })
    act(() => screen.getByTitle("Show problems").focus())
    await show({ size: { $type: "number", $value: 4 } })
    expect(document.activeElement).toBe(wrap())
  })

  it("every row, once there are some again", async () => {
    await goTo("red")
    await show({})
    // A browser takes focus from an element that can no longer have it.
    expect(document.activeElement!.matches("[tabindex]")).toBe(true)
    await show(file())
    expect(document.activeElement).toBe(wrap())
  })

  it("a control in a row, though no row is left until later", async () => {
    await goTo("red")
    act(() => row("red").querySelector<HTMLElement>(".edit")!.focus())
    await show({})
    expect(document.activeElement).toBe(document.body)
    await show(file())
    expect(document.activeElement).toBe(wrap())
  })
})
