import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { AliasPicker } from "../../src/webview/components/AliasPicker"
import { Detail } from "../../src/webview/components/Detail"
import { Glyph } from "../../src/webview/components/Glyph"
import { GroupDetail } from "../../src/webview/components/GroupDetail"
import { InlineCell } from "../../src/webview/components/InlineCell"
import { Issues } from "../../src/webview/components/Issues"
import { Preview } from "../../src/webview/components/Preview"
import { NodeHeader } from "../../src/webview/components/shared"
import { defaultValueFor } from "../../src/webview/lib/defaults"
import type { TokenNode, TokenType } from "../../src/core/types"
import { group, token } from "./fixtures"

/**
 * The panel and table pieces' remaining paths: values missing a part, the
 * type picker's starter value, the raw JSON box's refusals, and the keys an
 * in-place edit lets through.
 */

afterEach(cleanup)

const black = { colorSpace: "srgb", components: [0, 0, 0] }
const typed = (type: string, value: unknown, extra: Partial<TokenNode> = {}) =>
  token(["t"], value, { type: type as TokenType, ...extra })

describe("Glyph fallbacks", () => {
  it("draws a border with no width or colour at 1px in the text colour", () => {
    const { container } = render(<Glyph type="border" value={{}} />)
    const card = container.querySelector<HTMLElement>(".glyph-card")!
    expect(card.style.borderColor).toBe("currentcolor")
    expect(card.style.borderStyle).toBe("solid")
  })

  it("reads a curve point that is not a number as 0", () => {
    const { container } = render(
      <Glyph type="cubicBezier" value={[0.5, "x", 1, 1]} />,
    )
    expect(container.querySelector("path")!.getAttribute("d")).toBe(
      "M0 12 C 6 12, 12 0, 12 0",
    )
  })
})

describe("AliasPicker rows", () => {
  it("marks the current reference and names a token's source file", () => {
    render(
      <AliasPicker
        tokens={[
          token(["a"], 1),
          token(["b"], 2, { sourceFile: "base.tokens.json" }),
        ]}
        currentPath={["self"]}
        selectedRef="a"
        onPick={vi.fn()}
      />,
    )
    expect(
      screen.getByText("a", { selector: ".mono" }).closest(".row")!.className,
    ).toContain("active")
    expect(
      screen.getByText("· base.tokens.json", { exact: false }),
    ).toBeTruthy()
  })
})

describe("InlineCell keys and clicks", () => {
  it("keeps a click in the input from the row, lets Tab through, and stays open on other keys", () => {
    const onRowClick = vi.fn()
    const onRowKey = vi.fn()
    const commit = vi.fn(() => true)
    const { container } = render(
      <div onClick={onRowClick} onKeyDown={onRowKey}>
        <InlineCell text="a" commit={commit} />
      </div>,
    )
    fireEvent.focus(container.querySelector(".cell")!)
    const input = screen.getByRole("textbox")
    fireEvent.click(input)
    expect(onRowClick).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: "x" })
    expect(onRowKey).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox")).toBe(input)
    fireEvent.keyDown(input, { key: "Tab" })
    expect(onRowKey).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
  })
})

describe("Issues", () => {
  it("says warning for one and warnings for more", () => {
    const warning = { severity: "warning" as const, path: ["a"], message: "m" }
    const { rerender } = render(
      <Issues validation={{ issues: [warning] }} onSelect={vi.fn()} />,
    )
    expect(screen.getByRole("button").textContent!.trim()).toBe("1 warning")
    rerender(
      <Issues validation={{ issues: [warning, warning] }} onSelect={vi.fn()} />,
    )
    expect(screen.getByRole("button").textContent!.trim()).toBe("2 warnings")
  })
})

const groupHandlers = () => ({
  onChangeDescription: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onMove: vi.fn(),
  onClose: vi.fn(),
  wrote: 0,
  onChangeDeprecated: vi.fn(),
  onChangeType: vi.fn(),
})

describe("GroupDetail", () => {
  it("names a type the group only inherits as inherited from an ancestor", () => {
    const g = { ...group(["color", "brand"], []), inheritedType: "color" }
    render(<GroupDetail group={g as never} {...groupHandlers()} />)
    expect(screen.getByText("$type color").parentElement!.textContent).toBe(
      "$type color inherited from an ancestor",
    )
  })
})

describe("NodeHeader rename keys", () => {
  const start = (onRename = vi.fn()) => {
    render(
      <NodeHeader
        name="a"
        path={["a"]}
        onRename={onRename}
        onMove={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByTitle("Click to rename"))
    const input = document.querySelector(".node-header-name input")!
    fireEvent.change(input, { target: { value: "b" } })
    return { input, onRename }
  }

  it("keeps the box open on a key that is neither Enter nor Escape", () => {
    const { input, onRename } = start()
    fireEvent.keyDown(input, { key: "x" })
    expect(document.querySelector(".node-header-name input")).toBe(input)
    expect(onRename).not.toHaveBeenCalled()
  })

  it("does not rename on the blur that follows an Escape", () => {
    const { input, onRename } = start()
    // The browser blurs the box as Escape removes it, before React re-renders.
    act(() => {
      fireEvent.keyDown(input, { key: "Escape" })
      fireEvent.blur(input)
    })
    expect(onRename).not.toHaveBeenCalled()
    expect(screen.getByTitle("Click to rename").textContent).toBe("a")
  })
})

const detailHandlers = () => ({
  onChangeValue: vi.fn(),
  onChangeDescription: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onMove: vi.fn(),
  onClose: vi.fn(),
  wrote: 0,
  onChangeDeprecated: vi.fn(),
  onChangeType: vi.fn(),
})

function renderDetail(node: TokenNode) {
  const props = detailHandlers()
  const result = render(
    <Detail token={node} allTokens={[node]} externalTokens={[]} {...props} />,
  )
  return { ...props, ...result }
}

const pickType = (t: string) =>
  fireEvent.change(screen.getByLabelText("Token type"), {
    target: { value: t },
  })

describe("Detail type picker", () => {
  it("gives a fresh untyped token the new type's starter value", () => {
    const { onChangeType } = renderDetail(token(["t"], 0))
    pickType("color")
    expect(onChangeType).toHaveBeenCalledWith("color", defaultValueFor("color"))
  })

  it("keeps the value of an untyped token that holds a real one, and of an alias", () => {
    const real = renderDetail(token(["t"], "abc"))
    pickType("color")
    expect(real.onChangeType).toHaveBeenCalledWith("color", undefined)
    cleanup()
    const alias = renderDetail(token(["t"], "{a}"))
    pickType("color")
    expect(alias.onChangeType).toHaveBeenCalledWith("color", undefined)
  })

  it("changes or clears a typed token's type without a starter value", () => {
    const { onChangeType } = renderDetail(typed("color", black))
    pickType("dimension")
    expect(onChangeType).toHaveBeenLastCalledWith("dimension", undefined)
    pickType("")
    expect(onChangeType).toHaveBeenLastCalledWith(undefined, undefined)
  })

  it("shows an untyped alias's type as coming from the token it references", () => {
    renderDetail(
      token(["t"], "{a}", { resolvedType: "color", resolvedValue: black }),
    )
    const select = screen.getByLabelText("Token type") as HTMLSelectElement
    expect(select.title).toBe(
      "$type color, from the referenced token — pick one to set it here",
    )
    expect(select.options[0].textContent).toBe("color (via alias)")
  })
})

describe("Detail raw JSON editor", () => {
  it("refuses to save text that is not JSON, and says so", () => {
    const { onChangeValue } = renderDetail(token(["t"], { a: 1 }))
    const textarea = document.querySelector("textarea")!
    expect(textarea.value).toBe('{\n  "a": 1\n}')
    fireEvent.change(textarea, { target: { value: "{" } })
    fireEvent.click(screen.getByText("Save value"))
    expect(onChangeValue).not.toHaveBeenCalled()
    expect(screen.getByText("Not valid JSON — fix before saving.")).toBeTruthy()
  })

  it("flags unparseable text as stale when the value changes underneath it", () => {
    const props = detailHandlers()
    const node = token(["t"], { a: 1 })
    const { rerender } = render(
      <Detail token={node} allTokens={[node]} externalTokens={[]} {...props} />,
    )
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "{" },
    })
    const next = token(["t"], { a: 2 })
    rerender(
      <Detail token={next} allTokens={[next]} externalTokens={[]} {...props} />,
    )
    expect(
      screen.getByText("The value changed since you started editing."),
    ).toBeTruthy()
    expect(document.querySelector("textarea")!.value).toBe("{")
    expect((screen.getByText("Save value") as HTMLButtonElement).disabled).toBe(
      true,
    )
  })
})

describe("Preview fallbacks", () => {
  const stage = (c: HTMLElement) => c.querySelector<HTMLElement>(".stage")!

  it("previews typography without a size or a numeric line height", () => {
    const { container } = render(
      <Preview
        token={typed("typography", { fontFamily: "Inter", lineHeight: "x" })}
      />,
    )
    const p = stage(container).querySelector("p")!
    expect(p.style.fontSize).toBe("")
    expect(p.style.lineHeight).toBe("")
    expect(p.style.fontFamily).toContain("Inter")
    cleanup()
    const set = render(
      <Preview
        token={typed("typography", { fontSize: 20, lineHeight: 1.5 })}
      />,
    ).container
    const q = stage(set).querySelector("p")!
    expect(q.style.fontSize).toBe("20px")
    expect(q.style.lineHeight).toBe("1.5")
  })

  it("draws a border from its parts, and a default one from none", () => {
    const { container } = render(
      <Preview
        token={typed("border", {
          width: { value: 2, unit: "px" },
          style: "dashed",
          color: black,
        })}
      />,
    )
    expect(stage(container).querySelector("div")!.style.border).toBe(
      "2px dashed rgb(0, 0, 0)",
    )
    cleanup()
    const empty = render(<Preview token={typed("border", {})} />).container
    expect(stage(empty).querySelector("div")!.style.border).toBe(
      "1px solid transparent",
    )
  })

  it("draws a gradient, and nothing for one that is not a list", () => {
    const { container } = render(
      <Preview
        token={typed("gradient", [
          { color: black, position: 0 },
          { color: black, position: 1 },
        ])}
      />,
    )
    expect(
      container.querySelector<HTMLElement>(".swatch > span")!.style.background,
    ).toContain("linear-gradient")
    cleanup()
    expect(
      render(<Preview token={typed("gradient", {})} />).container.innerHTML,
    ).toBe("")
  })

  it("shows a dimension in px and rem, a unit it cannot convert as written, and nothing for text", () => {
    const { container } = render(
      <Preview token={typed("dimension", { value: 8, unit: "px" })} />,
    )
    expect(container.querySelector("code")!.textContent).toBe("8px · 0.5rem")
    cleanup()
    const em = render(
      <Preview token={typed("dimension", { value: 2, unit: "em" })} />,
    ).container
    expect(em.querySelector("code")!.textContent).toBe("2em")
    cleanup()
    expect(
      render(<Preview token={typed("dimension", "8px")} />).container.innerHTML,
    ).toBe("")
  })

  it("plots a cubic Bézier, reading a point that is not a number as 0", () => {
    const { container } = render(
      <Preview token={typed("cubicBezier", [0.5, "x", 1, 1])} />,
    )
    expect(container.querySelector("code")!.textContent).toBe(
      "cubic-bezier(0.5, 0, 1, 1)",
    )
    expect(container.querySelector("path")!.getAttribute("d")).toBe(
      "M0 64 C 32 64, 64 0, 64 0",
    )
    expect(container.querySelector(".meta span")).toBeNull()
    cleanup()
    expect(
      render(<Preview token={typed("cubicBezier", [1, 2])} />).container
        .innerHTML,
    ).toBe("")
    cleanup()
    expect(
      render(<Preview token={typed("cubicBezier", "ease")} />).container
        .innerHTML,
    ).toBe("")
  })

  it("adds a transition's duration and delay under its curve", () => {
    const { container } = render(
      <Preview
        token={typed("transition", {
          duration: { value: 200, unit: "ms" },
          delay: { value: 50, unit: "ms" },
          timingFunction: [0, 0, 1, 1],
        })}
      />,
    )
    expect(container.querySelector(".meta span")!.textContent).toBe(
      "200ms · delay 50ms",
    )
    cleanup()
    const bare = render(
      <Preview token={typed("transition", { timingFunction: [0, 0, 1, 1] })} />,
    ).container
    expect(bare.querySelector(".meta span")!.textContent).toBe("—")
    cleanup()
    expect(
      render(<Preview token={typed("transition", { duration: 1 })} />).container
        .innerHTML,
    ).toBe("")
  })
})
