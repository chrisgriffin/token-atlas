import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ReactNode } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  COMMIT_DELAY_MS,
  ColorSwatchInput,
  ModelRead,
  NumberInput,
  TextInput,
} from "../../src/webview/editors/fields"

/**
 * Text and number inputs commit while typing, once typing pauses, instead of
 * only on blur — so the table and the JSON follow the detail panel live.
 */

afterEach(cleanup)
beforeEach(() => {
  vi.useFakeTimers()
  return () => vi.useRealTimers()
})

const pause = () => act(() => vi.advanceTimersByTime(COMMIT_DELAY_MS))

describe("TextInput", () => {
  it("commits once typing pauses, not on every keystroke", () => {
    const onCommit = vi.fn()
    render(<TextInput value="" onCommit={onCommit} />)
    const input = screen.getByRole("textbox")
    fireEvent.focus(input)
    for (const v of ["P", "Pr", "Pri", "Primary"])
      fireEvent.change(input, { target: { value: v } })
    expect(onCommit).not.toHaveBeenCalled()
    pause()
    expect(onCommit.mock.calls).toEqual([["Primary"]])
  })

  it("commits at once on blur, without waiting for the pause", () => {
    const onCommit = vi.fn()
    render(<TextInput value="" onCommit={onCommit} />)
    const input = screen.getByRole("textbox")
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "Primary" } })
    fireEvent.blur(input)
    expect(onCommit.mock.calls).toEqual([["Primary"]])
    pause()
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it("keeps the draft while focused when the value changes underneath it", () => {
    const { rerender } = render(<TextInput value="a" onCommit={() => {}} />)
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "abc" } })
    rerender(<TextInput value="ab" onCommit={() => {}} />)
    expect(input.value).toBe("abc")
  })

  it("follows the value when not focused", () => {
    const { rerender } = render(<TextInput value="a" onCommit={() => {}} />)
    rerender(<TextInput value="from JSON" onCommit={() => {}} />)
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe(
      "from JSON",
    )
  })

  it("flushes a pending commit when it unmounts, so switching tokens mid-word keeps the word", () => {
    const onCommit = vi.fn()
    const { unmount } = render(<TextInput value="" onCommit={onCommit} />)
    const input = screen.getByRole("textbox")
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "half" } })
    unmount()
    expect(onCommit.mock.calls).toEqual([["half"]])
  })

  it("#185 after Enter follows the value, but not the answer to what was typed before", () => {
    const onCommit = vi.fn()
    const { rerender } = render(<TextInput value="" onCommit={onCommit} />)
    const input = screen.getByRole("textbox") as HTMLInputElement
    const answer = (value: string) =>
      rerender(<TextInput value={value} onCommit={onCommit} />)
    act(() => input.focus())
    fireEvent.change(input, { target: { value: "ab" } })
    pause()
    fireEvent.change(input, { target: { value: "abc" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onCommit.mock.calls).toEqual([["ab"], ["abc"]])
    expect(document.activeElement).toBe(input)
    answer("ab")
    expect(input.value).toBe("abc")
    answer("abc")
    answer("undone")
    expect(input.value).toBe("undone")
  })

  it("does not commit an unchanged value", () => {
    const onCommit = vi.fn()
    render(<TextInput value="same" onCommit={onCommit} />)
    const input = screen.getByRole("textbox")
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "same" } })
    fireEvent.blur(input)
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe("NumberInput", () => {
  it("commits the number once typing pauses", () => {
    const onCommit = vi.fn()
    render(<NumberInput value={0} onCommit={onCommit} />)
    const input = screen.getByRole("spinbutton")
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "1" } })
    fireEvent.change(input, { target: { value: "16" } })
    pause()
    expect(onCommit.mock.calls).toEqual([[16]])
  })

  it("skips a half-typed number and restores the value if left that way", () => {
    const onCommit = vi.fn()
    render(<NumberInput value={8} onCommit={onCommit} />)
    const input = screen.getByRole("spinbutton") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "" } })
    pause()
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(onCommit).not.toHaveBeenCalled()
    expect(input.value).toBe("8")
  })
})

describe("ColorSwatchInput", () => {
  it("writes once when a pick is made, not on every step of a drag (#8)", () => {
    const onPick = vi.fn()
    render(<ColorSwatchInput hex="#000000" size={12} onPick={onPick} />)
    const swatch = screen.getByLabelText("Pick color") as HTMLInputElement
    for (const v of ["#110000", "#220000", "#330000"])
      fireEvent.input(swatch, { target: { value: v } })
    expect(onPick).not.toHaveBeenCalled()
    expect(swatch.value).toBe("#330000")
    fireEvent.change(swatch, { target: { value: "#440000" } })
    expect(onPick.mock.calls).toEqual([["#440000"]])
  })
})

describe("Enter that confirms an IME composition", () => {
  it("commits nothing in a text or number field, and keeps it focused (#8)", () => {
    for (const [role, v] of [
      ["textbox", "にほ"],
      ["spinbutton", "12"],
    ] as const) {
      const onCommit = vi.fn()
      const { unmount } = render(
        role === "textbox" ? (
          <TextInput value="" onCommit={onCommit} />
        ) : (
          <NumberInput value={0} onCommit={onCommit} />
        ),
      )
      const field = screen.getByRole(role)
      field.focus()
      fireEvent.focus(field)
      fireEvent.change(field, { target: { value: v } })
      fireEvent.keyDown(field, { key: "Enter", isComposing: true })
      expect(document.activeElement, role).toBe(field)
      expect(onCommit, role).not.toHaveBeenCalled()
      unmount()
    }
  })
})

/**
 * A refused edit is answered by a model whose value is the one the input
 * already had: each model read puts the draft back to what the file has, for
 * every input that keeps a draft (#223).
 */
describe("a model that answers with the value unchanged", () => {
  const read = (n: number, field: ReactNode) => (
    <ModelRead.Provider value={n}>{field}</ModelRead.Provider>
  )

  it("puts a TextInput's draft back to the value", () => {
    const onCommit = vi.fn()
    const field = <TextInput value="" onCommit={onCommit} />
    const { rerender } = render(read(1, field))
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "Body text" } })
    fireEvent.blur(input)
    expect(onCommit.mock.calls).toEqual([["Body text"]])
    rerender(read(2, field))
    expect(input.value).toBe("")
  })

  it("puts a NumberInput's draft back to the value", () => {
    const onCommit = vi.fn()
    const field = <NumberInput value={8} onCommit={onCommit} />
    const { rerender } = render(read(1, field))
    const input = screen.getByRole("spinbutton") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "16" } })
    fireEvent.blur(input)
    expect(onCommit.mock.calls).toEqual([[16]])
    rerender(read(2, field))
    expect(input.value).toBe("8")
  })

  // The pause commits while typing, so the answer lands before the blur.
  it("puts a TextInput's paused-commit draft back when typing ends", () => {
    const onCommit = vi.fn()
    const field = <TextInput value="" onCommit={onCommit} />
    const { rerender } = render(read(1, field))
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "Body text" } })
    pause()
    expect(onCommit.mock.calls).toEqual([["Body text"]])
    rerender(read(2, field))
    fireEvent.blur(input)
    expect(input.value).toBe("")
  })

  it("puts a NumberInput's paused-commit draft back on Enter", () => {
    const onCommit = vi.fn()
    const field = <NumberInput value={8} onCommit={onCommit} />
    const { rerender } = render(read(1, field))
    const input = screen.getByRole("spinbutton") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "16" } })
    pause()
    expect(onCommit.mock.calls).toEqual([[16]])
    rerender(read(2, field))
    fireEvent.keyDown(input, { key: "Enter" })
    expect(input.value).toBe("8")
  })

  it("keeps the draft on blur while its pause commit is unanswered", () => {
    const field = <TextInput value="" onCommit={() => {}} />
    render(read(1, field))
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "Body text" } })
    pause()
    fireEvent.blur(input)
    expect(input.value).toBe("Body text")
  })

  it("leaves the draft alone while typing", () => {
    const field = <TextInput value="" onCommit={() => {}} />
    const { rerender } = render(read(1, field))
    const input = screen.getByRole("textbox") as HTMLInputElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: "Bod" } })
    pause()
    rerender(read(2, field))
    expect(input.value).toBe("Bod")
  })
})
