import { afterEach, describe, expect, it, vi } from "vitest"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import {
  ColorEditor,
  FontFamilyEditor,
} from "../../src/webview/editors/primitive"
import {
  ColorSwatchInput,
  DimensionField,
  DurationField,
  NumberInput,
  TextInput,
} from "../../src/webview/editors/fields"
import {
  GradientEditor,
  ShadowEditor,
  StrokeStyleEditor,
  TransitionEditor,
  TypographyEditor,
} from "../../src/webview/editors/composite"

/**
 * The editor paths the per-editor suites leave out: values that are not
 * their type's shape, every sub-field's own write, and the references a
 * composite's parts can hold.
 */

afterEach(cleanup)

/** Text and number inputs commit on blur as well as on a pause. */
const type = (input: HTMLElement, value: string) => {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

/** The labelled block a sub-field sits in. */
const field = (label: string) => screen.getByText(label).closest("label")!
const numberIn = (label: string, i = 0) =>
  within(field(label)).getAllByRole("spinbutton")[i]
const unlinks = () =>
  screen.getAllByRole("button", { name: "Unlink from token" })

describe("ColorEditor with a value that is not a colour", () => {
  it("starts something unreadable at black in sRGB", () => {
    render(<ColorEditor value={5} onChange={vi.fn()} />)
    expect(screen.getAllByDisplayValue("#000000")).toHaveLength(2)
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe(
      "srgb",
    )
  })

  it("labels channels of an unknown space by number, and writes nothing it cannot build", () => {
    const onChange = vi.fn()
    // A colour object no colour library reads: four components, unknown space.
    render(
      <ColorEditor
        value={{ colorSpace: "weird", components: [0, 0, 0, 0] }}
        onChange={onChange}
      />,
    )
    expect(screen.getAllByDisplayValue("#000000")).toHaveLength(2)
    for (const l of ["1", "2", "3", "c4"])
      expect(screen.getByText(l, { selector: ".field-label" })).toBeTruthy()
    type(numberIn("c4"), "1")
    type(numberIn("Alpha"), "0.5")
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "display-p3" },
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it.each([
    ["srgb", "R", [1, 0]],
    ["hsl", "H", [120, 50]],
    ["oklch", "L", [0.5, 0.1, 120, 0]],
  ])(
    "writes no channel of a color without three channels, and repairs it from the hex box (#276): %s",
    (colorSpace, label, components) => {
      const onChange = vi.fn()
      render(
        <ColorEditor value={{ colorSpace, components }} onChange={onChange} />,
      )
      type(numberIn(label), "0.7")
      expect(onChange).not.toHaveBeenCalled()
      expect((numberIn(label) as HTMLInputElement).value).toBe(
        String(components[0]),
      )
      type(
        screen
          .getAllByDisplayValue("#000000")
          .find(el => el.classList.contains("mono"))!,
        "#ff0000",
      )
      expect(onChange).toHaveBeenCalledTimes(1)
      const [written] = onChange.mock.lastCall!
      expect(written).toMatchObject({ colorSpace, hex: "#ff0000" })
      expect(written.components).toHaveLength(3)
    },
  )
})

describe("FontFamilyEditor", () => {
  it("shows a value that is not text as empty, and writes a blank stack as an empty string", () => {
    const onChange = vi.fn()
    render(<FontFamilyEditor value={5} onChange={onChange} />)
    const input = screen.getByPlaceholderText("Inter, system-ui, sans-serif")
    expect((input as HTMLInputElement).value).toBe("")
    type(input, " , ")
    expect(onChange).toHaveBeenCalledWith("")
  })
})

describe("fields", () => {
  it("keeps a mousedown on the colour swatch from reaching the row", () => {
    const onRow = vi.fn()
    render(
      <div onMouseDown={onRow}>
        <ColorSwatchInput hex="#000000" size={12} onPick={vi.fn()} />
      </div>,
    )
    fireEvent.mouseDown(screen.getByLabelText("Pick color"))
    expect(onRow).not.toHaveBeenCalled()
  })

  it("commits a text field on Enter, but not on the Enter that ends an IME composition or another key", () => {
    const onCommit = vi.fn()
    render(<TextInput value="a" onCommit={onCommit} />)
    const input = screen.getByDisplayValue("a")
    act(() => input.focus())
    fireEvent.change(input, { target: { value: "b" } })
    fireEvent.keyDown(input, { key: "Enter", isComposing: true })
    fireEvent.keyDown(input, { key: "x" })
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onCommit).toHaveBeenCalledWith("b")
  })

  it("commits a number field on Enter, but not on the Enter that ends an IME composition or another key", () => {
    const onCommit = vi.fn()
    render(<NumberInput value={1} onCommit={onCommit} />)
    const input = screen.getByDisplayValue("1")
    act(() => input.focus())
    fireEvent.change(input, { target: { value: "2" } })
    fireEvent.keyDown(input, { key: "Enter", isComposing: true })
    fireEvent.keyDown(input, { key: "x" })
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onCommit).toHaveBeenCalledWith(2)
  })

  it("steps rem by a quarter and seconds by a tenth", () => {
    render(
      <>
        <DimensionField value={{ value: 1, unit: "rem" }} onChange={vi.fn()} />
        <DurationField value={{ value: 1, unit: "s" }} onChange={vi.fn()} />
      </>,
    )
    const [rem, s] = screen.getAllByRole("spinbutton")
    expect(rem.getAttribute("step")).toBe("0.25")
    expect(s.getAttribute("step")).toBe("0.1")
  })
})

describe("TypographyEditor sub-fields", () => {
  const value = {
    fontFamily: "Inter",
    fontSize: { value: 16, unit: "px" },
    fontWeight: 400,
    letterSpacing: { value: 0, unit: "px" },
    lineHeight: 1.5,
  }

  it("writes each sub-field into the rest of the value", () => {
    const onChange = vi.fn()
    render(<TypographyEditor value={value} onChange={onChange} />)
    type(numberIn("Font size"), "20")
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      fontSize: { value: 20, unit: "px" },
    })
    type(numberIn("Font weight"), "700")
    expect(onChange).toHaveBeenLastCalledWith({ ...value, fontWeight: 700 })
    type(numberIn("Letter spacing"), "1")
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      letterSpacing: { value: 1, unit: "px" },
    })
    type(numberIn("Line height (number)"), "2")
    expect(onChange).toHaveBeenLastCalledWith({ ...value, lineHeight: 2 })
  })

  it("writes a blank font family as an empty string", () => {
    const onChange = vi.fn()
    render(<TypographyEditor value={value} onChange={onChange} />)
    type(screen.getByPlaceholderText("Inter, sans-serif"), " , ")
    expect(onChange).toHaveBeenCalledWith({ ...value, fontFamily: "" })
  })
})

describe("TransitionEditor sub-fields", () => {
  it("writes the duration and the timing function into the rest of the value", () => {
    const value = {
      duration: { value: 200, unit: "ms" },
      delay: { value: 0, unit: "ms" },
      timingFunction: [0.25, 0.1, 0.25, 1],
    }
    const onChange = vi.fn()
    render(<TransitionEditor value={value} onChange={onChange} />)
    type(numberIn("Duration"), "300")
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      duration: { value: 300, unit: "ms" },
    })
    type(
      screen.getByText("x1").closest("label")!.querySelector("input")!,
      "0.5",
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      timingFunction: [0.5, 0.1, 0.25, 1],
    })
  })
})

describe("StrokeStyleEditor", () => {
  it("shows a keyword it does not know as solid, and writes a picked keyword", () => {
    const onChange = vi.fn()
    render(<StrokeStyleEditor value="wavy" onChange={onChange} />)
    const keyword = within(field("Keyword")).getByRole("combobox")
    expect((keyword as HTMLSelectElement).value).toBe("solid")
    fireEvent.change(keyword, { target: { value: "dashed" } })
    expect(onChange).toHaveBeenCalledWith("dashed")
  })

  it("edits one dash length in place and shows an unknown line cap as butt", () => {
    const value = {
      dashArray: [
        { value: 4, unit: "px" },
        { value: 2, unit: "px" },
      ],
      lineCap: "weird",
    }
    const onChange = vi.fn()
    render(<StrokeStyleEditor value={value} onChange={onChange} />)
    expect(
      (within(field("Line cap")).getByRole("combobox") as HTMLSelectElement)
        .value,
    ).toBe("butt")
    type(screen.getAllByRole("spinbutton")[1], "6")
    expect(onChange).toHaveBeenCalledWith({
      ...value,
      dashArray: [
        { value: 4, unit: "px" },
        { value: 6, unit: "px" },
      ],
    })
  })

  it("unlinks a referenced dash length, and a referenced whole dash array", () => {
    const onChange = vi.fn()
    const { unmount } = render(
      <StrokeStyleEditor
        value={{ dashArray: ["{dash.a}", { value: 2, unit: "px" }] }}
        resolved={{ dashArray: [{ value: 8, unit: "px" }] }}
        onChange={onChange}
      />,
    )
    fireEvent.click(unlinks()[0])
    expect(onChange).toHaveBeenLastCalledWith({
      dashArray: [
        { value: 8, unit: "px" },
        { value: 2, unit: "px" },
      ],
    })
    unmount()
    render(
      <StrokeStyleEditor
        value={{ dashArray: "{dash.all}" }}
        resolved={{ dashArray: [{ value: 1, unit: "px" }] }}
        onChange={onChange}
      />,
    )
    fireEvent.click(unlinks()[0])
    expect(onChange).toHaveBeenLastCalledWith({
      dashArray: [{ value: 1, unit: "px" }],
    })
  })
})

describe("ShadowEditor", () => {
  const layer = (x: number) => ({
    color: { colorSpace: "srgb", components: [0, 0, 0], hex: "#000000" },
    offsetX: { value: x, unit: "px" },
    offsetY: { value: 0, unit: "px" },
    blur: { value: 0, unit: "px" },
    spread: { value: 0, unit: "px" },
  })

  it("edits a starter layer when there is no value yet", () => {
    const onChange = vi.fn()
    render(<ShadowEditor value={undefined} onChange={onChange} />)
    expect(screen.getByText("Layer 1")).toBeTruthy()
    type(numberIn("Offset X"), "3")
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ offsetX: { value: 3, unit: "px" } }),
    )
  })

  it("edits the second layer's offset and colour, keeping the first", () => {
    const onChange = vi.fn()
    render(<ShadowEditor value={[layer(1), layer(2)]} onChange={onChange} />)
    type(
      screen
        .getAllByText("Offset X")[1]
        .closest("label")!
        .querySelector("input")!,
      "5",
    )
    expect(onChange).toHaveBeenLastCalledWith([
      layer(1),
      { ...layer(2), offsetX: { value: 5, unit: "px" } },
    ])
    const hexes = screen
      .getAllByDisplayValue("#000000")
      .filter(el => el.classList.contains("mono"))
    type(hexes[1], "#ff0000")
    expect(onChange).toHaveBeenLastCalledWith([
      layer(1),
      {
        ...layer(2),
        color: expect.objectContaining({ colorSpace: "srgb", hex: "#ff0000" }),
      },
    ])
  })

  it("unlinks a referenced layer to what it resolves to", () => {
    const onChange = vi.fn()
    render(
      <ShadowEditor
        value={["{shadow.a}", layer(2)]}
        resolved={[layer(9), layer(2)]}
        onChange={onChange}
      />,
    )
    fireEvent.click(unlinks()[0])
    expect(onChange).toHaveBeenCalledWith([layer(9), layer(2)])
  })
})

describe("GradientEditor", () => {
  const stop = (p: number) => ({
    color: { colorSpace: "srgb", components: [0, 0, 0], hex: "#000000" },
    position: p,
  })

  it("edits the second stop's position, keeping the first", () => {
    const onChange = vi.fn()
    render(<GradientEditor value={[stop(0), stop(1)]} onChange={onChange} />)
    type(screen.getAllByRole("spinbutton")[1], "0.5")
    expect(onChange).toHaveBeenCalledWith([stop(0), stop(0.5)])
  })

  it("unlinks a referenced stop, a referenced stop colour and a referenced position", () => {
    const onChange = vi.fn()
    const white = { colorSpace: "srgb", components: [1, 1, 1] }
    render(
      <GradientEditor
        value={["{stop.a}", { color: "{color.white}", position: "{pos.half}" }]}
        resolved={[stop(0), { color: white, position: 0.5 }]}
        onChange={onChange}
      />,
    )
    const [whole, color, position] = unlinks()
    fireEvent.click(whole)
    expect(onChange).toHaveBeenLastCalledWith([
      stop(0),
      { color: "{color.white}", position: "{pos.half}" },
    ])
    fireEvent.click(color)
    expect(onChange).toHaveBeenLastCalledWith([
      "{stop.a}",
      { color: white, position: "{pos.half}" },
    ])
    fireEvent.click(position)
    expect(onChange).toHaveBeenLastCalledWith([
      "{stop.a}",
      { color: "{color.white}", position: 0.5 },
    ])
  })
})
