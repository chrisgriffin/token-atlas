import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Preview } from "../../src/webview/components/Preview"
import type { TokenType } from "../../src/core/types"
import { token } from "./fixtures"

// `wcagContrast` answers null when colorjs cannot compute a ratio; no colour
// this suite can build makes it fail, so it is stubbed to.
vi.mock("../../src/core/color", async importOriginal => ({
  ...(await importOriginal<typeof import("../../src/core/color")>()),
  wcagContrast: () => null,
}))

afterEach(cleanup)

describe("Preview contrast", () => {
  it("shows a dash, and no verdict, for a ratio it cannot compute", () => {
    const { container } = render(
      <Preview
        token={token(["t"], "#3b82f6", { type: "color" as TokenType })}
      />,
    )
    const entries = [...container.querySelectorAll(".contrast > span")].map(
      e => e.textContent,
    )
    expect(entries).toEqual(["on white —", "on black —"])
    expect(container.querySelector(".level")).toBeNull()
  })
})
