import { describe, it, expect } from "vitest"
import "../../src/webview/styles"

/**
 * The column header and group headings stick while the rows scroll, and their
 * lines stick with them: each is a shadow drawn inside its cell.
 */
describe("sticky table header line", () => {
  it("draws the column header and group heading lines as inset shadows", () => {
    document.body.innerHTML = `<table class="tokens"><thead><tr><th>Name</th></tr></thead>
      <tbody><tr class="section"><th>color</th></tr></tbody></table>`
    for (const th of document.querySelectorAll("th")) {
      const style = getComputedStyle(th)
      expect(style.position).toBe("sticky")
      expect(style.borderBottomStyle || "none").toBe("none")
      expect(style.boxShadow).toContain("inset")
    }
  })

  it("keeps row borders separate, so every row is the same height", () => {
    document.body.innerHTML = `<table class="tokens"></table>`
    const table = getComputedStyle(document.querySelector("table")!)
    expect(table.borderCollapse).toBe("separate")
  })
})
