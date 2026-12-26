import { describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"

// App.tsx imports vscodeApi, which calls acquireVsCodeApi() at load.
vi.mock("../../src/webview/vscodeApi", () => ({
  post: vi.fn(),
  getPanelWidth: vi.fn(),
  getSelectedPath: vi.fn(() => null),
  setPanelWidthState: vi.fn(),
  setSelectedPathState: vi.fn(),
}))

import { post } from "../../src/webview/vscodeApi"

/** The bundle's entry: it mounts the app into the editor HTML's #root. */
describe("webview entry", () => {
  it("mounts the app into #root, which then asks the host for its state", async () => {
    const root = document.createElement("div")
    root.id = "root"
    document.body.append(root)
    await act(async () => {
      await import("../../src/webview/index")
    })
    expect(root.textContent).toBe("Loading tokens…")
    expect(post).toHaveBeenCalledWith({ type: "ready" })
    // The entry never unmounts, so nothing may change once the page is gone.
    await act(async () => root.remove())
  })
})
