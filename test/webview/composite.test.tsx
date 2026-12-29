import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  BorderEditor,
  GradientEditor,
  ShadowEditor,
  StrokeStyleEditor,
  TransitionEditor,
  TypographyEditor,
} from "../../src/webview/editors/composite"
import { ColorEditor } from "../../src/webview/editors/primitive"

/**
 * The composite editors each own a small shape decision — what a sub-field
 * writes back, and what the whole value becomes. These pin those; the field
 * controls themselves are covered by `fields.test.tsx`.
 */

afterEach(cleanup)

/** Text inputs commit on blur as well as on a pause; blur keeps tests exact. */
const type = (input: HTMLElement, value: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

const labelled = (label: string) => screen.getByLabelText(label)

/** The hex text field, not the native colour swatch beside it. */
const hexField = (value: string) =>
  screen.getAllByDisplayValue(value).find(el => el.classList.contains("mono"))!

describe("TypographyEditor", () => {
  const render1 = (value: unknown) => {
    const onChange = vi.fn()
    render(<TypographyEditor value={value} onChange={onChange} />)
    return onChange
  }

  it("writes one font family as a string", () => {
    const onChange = render1({ fontSize: { value: 16, unit: "px" } })
    type(screen.getByPlaceholderText("Inter, sans-serif"), "Inter")
    expect(onChange).toHaveBeenCalledWith({
      fontSize: { value: 16, unit: "px" },
      fontFamily: "Inter",
    })
  })

  it("writes a comma-separated stack as an array, trimmed", () => {
    const onChange = render1({})
    type(
      screen.getByPlaceholderText("Inter, sans-serif"),
      " Inter , system-ui ,, sans-serif ",
    )
    expect(onChange).toHaveBeenCalledWith({
      fontFamily: ["Inter", "system-ui", "sans-serif"],
    })
  })

  it("shows an existing array as a comma-separated list", () => {
    render1({ fontFamily: ["Inter", "sans-serif"] })
    expect(
      (screen.getByPlaceholderText("Inter, sans-serif") as HTMLInputElement)
        .value,
    ).toBe("Inter, sans-serif")
  })

  it("keeps the other fields when one changes", () => {
    const onChange = render1({ fontFamily: "Inter", lineHeight: 1.5 })
    type(screen.getByPlaceholderText("Inter, sans-serif"), "Georgia")
    expect(onChange).toHaveBeenCalledWith({
      fontFamily: "Georgia",
      lineHeight: 1.5,
    })
  })
})

describe("BorderEditor", () => {
  it("merges a style change into the rest of the value", () => {
    const onChange = vi.fn()
    render(
      <BorderEditor
        value={{ color: "#ff0000", width: { value: 1, unit: "px" } }}
        onChange={onChange}
      />,
    )
    fireEvent.change(labelled("Style"), { target: { value: "dashed" } })
    expect(onChange).toHaveBeenCalledWith({
      color: "#ff0000",
      width: { value: 1, unit: "px" },
      style: "dashed",
    })
  })

  it("writes the colour a colour sub-field commits as a colour object", () => {
    const onChange = vi.fn()
    render(<BorderEditor value={{ style: "solid" }} onChange={onChange} />)
    type(hexField("#000000"), "#3b82f6")
    expect(onChange).toHaveBeenCalledWith({
      style: "solid",
      color: expect.objectContaining({ colorSpace: "srgb", hex: "#3b82f6" }),
    })
  })
})

describe("StrokeStyleEditor", () => {
  it("reads a string as keyword mode and an object as custom", () => {
    const { unmount } = render(
      <StrokeStyleEditor value="dashed" onChange={() => {}} />,
    )
    expect((labelled("Mode") as HTMLSelectElement).value).toBe("keyword")
    expect((labelled("Keyword") as HTMLSelectElement).value).toBe("dashed")
    unmount()

    render(
      <StrokeStyleEditor
        value={{ dashArray: [], lineCap: "round" }}
        onChange={() => {}}
      />,
    )
    expect((labelled("Mode") as HTMLSelectElement).value).toBe("custom")
  })

  it("switching to custom writes a usable starting object", () => {
    const onChange = vi.fn()
    render(<StrokeStyleEditor value="solid" onChange={onChange} />)
    fireEvent.change(labelled("Mode"), { target: { value: "custom" } })
    expect(onChange).toHaveBeenCalledWith({
      dashArray: [{ value: 4, unit: "px" }],
      lineCap: "butt",
    })
  })

  it("switching back to keyword writes solid", () => {
    const onChange = vi.fn()
    render(
      <StrokeStyleEditor
        value={{ dashArray: [], lineCap: "butt" }}
        onChange={onChange}
      />,
    )
    fireEvent.change(labelled("Mode"), { target: { value: "keyword" } })
    expect(onChange).toHaveBeenCalledWith("solid")
  })
})

describe("StrokeStyleEditor, custom mode", () => {
  const custom = { dashArray: [{ value: 4, unit: "px" }], lineCap: "butt" }

  it("adds a dash length, keeping the ones already there", () => {
    const onChange = vi.fn()
    render(<StrokeStyleEditor value={custom} onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: "+ Add dash" }))
    expect(onChange).toHaveBeenCalledWith({
      ...custom,
      dashArray: [
        { value: 4, unit: "px" },
        { value: 4, unit: "px" },
      ],
    })
  })

  it("removes the dash length that was clicked", () => {
    const onChange = vi.fn()
    render(
      <StrokeStyleEditor
        value={{
          ...custom,
          dashArray: [
            { value: 4, unit: "px" },
            { value: 2, unit: "px" },
          ],
        }}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Remove dash 1" }))
    expect(onChange).toHaveBeenCalledWith({
      ...custom,
      dashArray: [{ value: 2, unit: "px" }],
    })
  })

  it("changes the line cap without disturbing the dashes", () => {
    const onChange = vi.fn()
    render(<StrokeStyleEditor value={custom} onChange={onChange} />)
    fireEvent.change(labelled("Line cap"), { target: { value: "round" } })
    expect(onChange).toHaveBeenCalledWith({ ...custom, lineCap: "round" })
  })
})

describe("ShadowEditor", () => {
  it("edits a single shadow object without wrapping it in an array", () => {
    const onChange = vi.fn()
    render(
      <ShadowEditor
        value={{ color: "#000000", inset: false }}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByLabelText("Inset", { selector: "input" }))
    expect(onChange).toHaveBeenCalledWith({ color: "#000000", inset: true })
  })

  it("adding a layer turns the value into an array", () => {
    const onChange = vi.fn()
    render(<ShadowEditor value={{ color: "#000000" }} onChange={onChange} />)
    fireEvent.click(screen.getByRole("button", { name: "+ Add shadow layer" }))
    const written = onChange.mock.calls[0][0]
    expect(Array.isArray(written)).toBe(true)
    expect(written).toHaveLength(2)
    expect(written[0]).toEqual({ color: "#000000" })
  })

  it("removing the second layer collapses back to a single object", () => {
    const onChange = vi.fn()
    render(
      <ShadowEditor
        value={[{ color: "#111111" }, { color: "#222222" }]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Remove layer 2" }))
    expect(onChange).toHaveBeenCalledWith({ color: "#111111" })
  })

  it("offers no Remove button while there is only one layer", () => {
    render(<ShadowEditor value={{ color: "#000000" }} onChange={() => {}} />)
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull()
  })
})

describe("GradientEditor", () => {
  it("starts the first stop at 0 and later ones at 1", () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <GradientEditor value={[]} onChange={onChange} />,
    )
    fireEvent.click(screen.getByRole("button", { name: "+ Add stop" }))
    expect(
      onChange.mock.lastCall![0].map((s: { position: number }) => s.position),
    ).toEqual([0])

    rerender(
      <GradientEditor
        value={[{ color: "#000000", position: 0 }]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "+ Add stop" }))
    expect(
      onChange.mock.lastCall![0].map((s: { position: number }) => s.position),
    ).toEqual([0, 1])
  })

  it("removes the stop that was clicked, keeping the rest in order", () => {
    const onChange = vi.fn()
    render(
      <GradientEditor
        value={[
          { color: "#000000", position: 0 },
          { color: "#888888", position: 0.5 },
          { color: "#ffffff", position: 1 },
        ]}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Remove stop 2" }))
    expect(onChange).toHaveBeenCalledWith([
      { color: "#000000", position: 0 },
      { color: "#ffffff", position: 1 },
    ])
  })

  it("writes a stop's colour without disturbing its position", () => {
    const onChange = vi.fn()
    render(
      <GradientEditor
        value={[{ color: "#000000", position: 0.25 }]}
        onChange={onChange}
      />,
    )
    type(hexField("#000000"), "#3b82f6")
    expect(onChange).toHaveBeenCalledWith([
      { color: expect.objectContaining({ hex: "#3b82f6" }), position: 0.25 },
    ])
  })
})

describe("TransitionEditor", () => {
  it("keeps the other fields when the delay changes", () => {
    const onChange = vi.fn()
    render(
      <TransitionEditor
        value={{
          duration: { value: 200, unit: "ms" },
          timingFunction: [0, 0, 1, 1],
        }}
        onChange={onChange}
      />,
    )
    const delay = screen.getAllByRole("spinbutton")[1]
    fireEvent.focus(delay)
    fireEvent.change(delay, { target: { value: "50" } })
    fireEvent.blur(delay)
    expect(onChange).toHaveBeenCalledWith({
      duration: { value: 200, unit: "ms" },
      timingFunction: [0, 0, 1, 1],
      delay: { value: 50, unit: "ms" },
    })
  })
})

describe("Remove buttons", () => {
  it("share one style across the composite editors and name what each removes", () => {
    const dash = { value: 4, unit: "px" }
    render(
      <>
        <StrokeStyleEditor
          value={{ dashArray: [dash, dash], lineCap: "butt" }}
          onChange={vi.fn()}
        />
        <ShadowEditor
          value={[{ color: "#111111" }, { color: "#222222" }]}
          onChange={vi.fn()}
        />
        <GradientEditor
          value={[
            { color: "#000000", position: 0 },
            { color: "#ffffff", position: 1 },
          ]}
          onChange={vi.fn()}
        />
      </>,
    )
    const buttons = screen.getAllByRole("button", { name: /^Remove / })
    expect(buttons.map(b => b.getAttribute("aria-label"))).toEqual([
      "Remove dash 1",
      "Remove dash 2",
      "Remove layer 1",
      "Remove layer 2",
      "Remove stop 1",
      "Remove stop 2",
    ])
    expect(new Set(buttons.map(b => b.className))).toEqual(
      new Set(["secondary"]),
    )
    expect(buttons.every(b => b.textContent === "Remove")).toBe(true)
  })
})

describe("Composite sub-values that reference another token", () => {
  const border = (width: unknown) => ({
    color: { colorSpace: "srgb", components: [0, 0, 0] },
    width,
    style: "solid",
  })
  const unlink = () => screen.getByRole("button", { name: "Unlink from token" })

  it("shows a curly reference read-only, with no control that rewrites it (#8)", () => {
    const onChange = vi.fn()
    render(
      <BorderEditor
        value={border("{border.width.thin}")}
        onChange={onChange}
      />,
    )
    expect(screen.getByText("border.width.thin")).toBeTruthy()
    // The width's unit select is gone: only the colour and style controls are left.
    expect(screen.queryByRole("spinbutton")).toBeNull()
    expect(screen.getAllByRole("combobox")).toHaveLength(1)
    fireEvent.change(labelled("Style"), { target: { value: "dashed" } })
    expect(onChange.mock.calls[0][0].width).toBe("{border.width.thin}")
  })

  it("shows a $ref sub-value the same way (#8)", () => {
    render(
      <BorderEditor
        value={border({ $ref: "#/border/thin/$value/width" })}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByText("#/border/thin/$value/width")).toBeTruthy()
    expect(screen.queryByRole("spinbutton")).toBeNull()
  })

  it("unlinks to the value the reference resolves to (#8)", () => {
    const onChange = vi.fn()
    render(
      <BorderEditor
        value={border("{border.width.thin}")}
        resolved={border({ value: 1, unit: "px" })}
        onChange={onChange}
      />,
    )
    fireEvent.click(unlink())
    expect(onChange).toHaveBeenCalledWith(border({ value: 1, unit: "px" }))
  })

  it("disables Unlink when the reference does not resolve (#8)", () => {
    render(
      <BorderEditor
        value={border("{missing}")}
        resolved={border("{missing}")}
        onChange={vi.fn()}
      />,
    )
    expect((unlink() as HTMLButtonElement).disabled).toBe(true)
  })

  it("covers shadow, typography, transition, gradient and dash sub-values (#8)", () => {
    const ref = "{ref.elsewhere}"
    render(
      <>
        <ShadowEditor value={{ color: ref, offsetX: ref }} onChange={vi.fn()} />
        <TypographyEditor
          value={{ fontFamily: ref, lineHeight: ref }}
          onChange={vi.fn()}
        />
        <TransitionEditor
          value={{ duration: ref, timingFunction: ref }}
          onChange={vi.fn()}
        />
        <GradientEditor
          value={[{ color: ref, position: ref }, ref]}
          onChange={vi.fn()}
        />
        <StrokeStyleEditor
          value={{ dashArray: [ref], lineCap: "butt" }}
          onChange={vi.fn()}
        />
      </>,
    )
    expect(screen.getAllByText("ref.elsewhere")).toHaveLength(10)
  })

  it("never spreads a dimension that is not a {value, unit} object (#8)", () => {
    const onChange = vi.fn()
    render(<BorderEditor value={border("1px")} onChange={onChange} />)
    const unit = screen
      .getAllByRole("combobox")
      .find(s =>
        [...(s as HTMLSelectElement).options].some(o => o.value === "rem"),
      )!
    fireEvent.change(unit, { target: { value: "rem" } })
    expect(onChange.mock.calls[0][0].width).toEqual({ value: 0, unit: "rem" })
  })
})

describe("Composite colour sub-fields", () => {
  const black = { colorSpace: "srgb", components: [0, 0, 0] }

  it("writes nothing for text that is not a colour, typed or paused on (#8)", () => {
    const onChange = vi.fn()
    render(<BorderEditor value={{ color: black }} onChange={onChange} />)
    type(hexField("#000000"), "not a colour")
    type(hexField("#000000"), "#ab")
    expect(onChange).not.toHaveBeenCalled()
  })

  it("writes a typed colour as a colour object in the field's own space (#8)", () => {
    const onChange = vi.fn()
    render(
      <BorderEditor
        value={{ color: { colorSpace: "display-p3", components: [0, 0, 0] } }}
        onChange={onChange}
      />,
    )
    type(hexField("#000000"), "#ff0000")
    expect(onChange.mock.calls[0][0].color).toMatchObject({
      colorSpace: "display-p3",
    })
    expect(onChange.mock.calls[0][0].color.components).toHaveLength(3)
  })

  it("keeps the colour's exact alpha when the picker sets its hue (#8)", () => {
    const onChange = vi.fn()
    render(
      <BorderEditor
        value={{ color: { ...black, alpha: 0.25 } }}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByLabelText("Pick color"), {
      target: { value: "#ff0000" },
    })
    expect(onChange.mock.calls[0][0].color).toMatchObject({
      colorSpace: "srgb",
      components: [1, 0, 0],
      alpha: 0.25,
    })
  })

  const own = (value: unknown, onChange: (v: unknown) => void) => (
    <ColorEditor value={value} onChange={onChange} />
  )
  const boxes: Array<
    [string, typeof own, (written: never) => { alpha?: number }]
  > = [
    ["a color token", own, w => w],
    [
      "a border",
      (color, onChange) => (
        <BorderEditor value={{ color }} onChange={onChange} />
      ),
      w => (w as { color: object }).color,
    ],
    [
      "a shadow",
      (color, onChange) => (
        <ShadowEditor value={{ color }} onChange={onChange} />
      ),
      w => (w as { color: object }).color,
    ],
    [
      "a gradient",
      (color, onChange) => (
        <GradientEditor value={[{ color, position: 0 }]} onChange={onChange} />
      ),
      w => (w as Array<{ color: object }>)[0].color,
    ],
  ]
  describe.each(boxes)(
    "alpha typed in a hex box: %s (#238)",
    (_, box, read) => {
      const lime = { ...black, alpha: 0.503 }
      it.each<[string, string, unknown, number | undefined]>([
        ["six digits keep the exact alpha", "#00ff00", lime, 0.503],
        [
          "six digits keep a legacy string's alpha",
          "#00ff00",
          "#00000080",
          0.502,
        ],
        ["the digits shown keep the exact alpha", "#00ff0080", lime, 0.503],
        ["other digits are written", "#00ff0040", lime, 0.251],
        ["ff makes it opaque", "#00ff00ff", lime, undefined],
        ["a pause on a short hex keeps it", "#0f00", lime, 0.503],
        ["a function's alpha is written", "rgb(0 255 0 / 0.25)", lime, 0.25],
        ["so is a comma one's", "rgba(0, 255, 0, 0.25)", lime, 0.25],
        ["so is a full one", "rgb(0 255 0 / 1)", lime, undefined],
        ["so is a full comma one", "rgba(0, 255, 0, 1)", lime, undefined],
        ["so is one after spaces alone", "rgba(0 255 0 0.25)", lime, 0.25],
        ["so is color()'s", "color(srgb 0 1 0 / 0.25)", lime, 0.25],
        [
          "so is a full one in color()",
          "color(srgb 0 1 0 / 1)",
          lime,
          undefined,
        ],
        ["one not typed yet keeps it", "rgb(0 255 0 / )", lime, 0.503],
        ["color() without one keeps it", "color(srgb 0 1 0)", lime, 0.503],
        [
          "an opaque legacy one stays so",
          "#00ff00",
          "rgba(0, 0, 0, 1)",
          undefined,
        ],
        ["so is transparent's", "transparent", lime, 0],
        ["a function without one keeps it", "rgb(0, 255, 0)", lime, 0.503],
        ["a name keeps it", "lime", lime, 0.503],
        ["an opaque color stays opaque", "#00ff00", black, undefined],
      ])("%s", (_, typed, was, alpha) => {
        const onChange = vi.fn()
        render(box(was, onChange))
        type(document.querySelector<HTMLElement>("input.mono")!, typed)
        const written = read(onChange.mock.lastCall![0] as never)
        expect(written.alpha).toBe(alpha)
        // In the order every other control writes them, for a clean diff.
        const keys = ["colorSpace", "components", "alpha", "hex"]
        expect(Object.keys(written)).toEqual(
          keys.filter(k => k !== "alpha" || alpha !== undefined),
        )
      })
    },
  )

  it("starts a new shadow layer and gradient stop with colour objects (#8)", () => {
    const onChange = vi.fn()
    render(
      <>
        <ShadowEditor value={{ color: black }} onChange={onChange} />
        <GradientEditor value={[]} onChange={onChange} />
      </>,
    )
    fireEvent.click(screen.getByRole("button", { name: "+ Add shadow layer" }))
    fireEvent.click(screen.getByRole("button", { name: "+ Add stop" }))
    expect(onChange.mock.calls[0][0][1].color).toMatchObject({
      colorSpace: "srgb",
    })
    expect(onChange.mock.calls[1][0][0].color).toMatchObject({
      colorSpace: "srgb",
    })
  })
})

describe("black typed over a color no hex can show (#279)", () => {
  const bad = { colorSpace: "srgb", components: ["x", 0, 0] }
  const black = { colorSpace: "srgb", components: [0, 0, 0], hex: "#000000" }
  /** Types "#000000" as a person does, over what the box shows. */
  const typeBlack = () => {
    const input = hexField("#000000")
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "#00000" } })
    fireEvent.change(input, { target: { value: "#000000" } })
    fireEvent.blur(input)
  }
  const width = { value: 1, unit: "px" }
  const editors: Array<
    [string, typeof ColorEditor, (color: unknown) => unknown]
  > = [
    ["a color token", ColorEditor, color => color],
    ["a shadow", ShadowEditor, color => ({ color })],
    ["a border", BorderEditor, color => ({ color, width, style: "solid" })],
    ["a gradient", GradientEditor, color => [{ color, position: 0 }]],
  ]

  it.each(editors)("is written in %s", (_, Editor, holding) => {
    const onChange = vi.fn()
    render(<Editor value={holding(bad)} onChange={onChange} />)
    fireEvent.focus(hexField("#000000"))
    fireEvent.blur(hexField("#000000"))
    expect(onChange).not.toHaveBeenCalled()
    typeBlack()
    expect(onChange.mock.calls).toEqual([[holding(black)]])
    expect(hexField("#000000")).toBeTruthy()
  })

  it.each(editors)(
    "writes nothing over a channel that is a reference: %s",
    (_, Editor, holding) => {
      const onChange = vi.fn()
      const components = [0.8, { $ref: "#/blue/$value/components/0" }, 0.2]
      const color = { colorSpace: "srgb", components }
      render(<Editor value={holding(color)} onChange={onChange} />)
      typeBlack()
      expect(onChange).not.toHaveBeenCalled()
    },
  )

  it.each(editors)(
    "writes nothing where it is black: %s",
    (_, Editor, holding) => {
      const onChange = vi.fn()
      render(<Editor value={holding(black)} onChange={onChange} />)
      typeBlack()
      expect(onChange).not.toHaveBeenCalled()
    },
  )
})
