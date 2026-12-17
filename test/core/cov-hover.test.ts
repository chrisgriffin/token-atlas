/**
 * The hover card's value section for the shapes the main hover tests do not
 * reach: single and malformed shadow layers, gradient stops, untyped arrays,
 * and the header lines for an untyped or inherited token.
 */
import { describe, expect, it } from "vitest"
import { hoverMarkdown } from "../../src/core/hover"

const base = { rootPx: 16, isAlias: false, name: "n", path: ["a", "n"] }
/** The card below its `---` rule: the value section only. */
const body = (md: string) => md.split("\n\n---\n\n")[1]
const label = (s: string) =>
  `<td><span style="color:var(--vscode-descriptionForeground);">${s}</span></td>`
const chip = (hex: string) =>
  `<span style="background-color:${hex};border-radius:3px;">&nbsp;&nbsp;&nbsp;&nbsp;</span>`

describe("hoverMarkdown composite rows", () => {
  it("labels a single shadow layer Shadow, with inset and its color reference", () => {
    const md = hoverMarkdown({
      ...base,
      type: "shadow",
      value: {
        color: "{c.x}",
        offsetY: { value: 2, unit: "px" },
        inset: true,
      },
      resolvedComposite: {
        color: "#zzz",
        offsetY: { value: 2, unit: "px" },
        inset: true,
      },
    })
    expect(body(md)).toBe(
      `<table><tr>${label("Shadow")}<td>&nbsp;&nbsp;${chip("transparent")}&nbsp;` +
        `<code>inset 0 2px 0 0 transparent</code>&nbsp;` +
        `<span style="color:var(--vscode-descriptionForeground);">{c.x}</span></td></tr></table>`,
    )
  })

  it("formats each shadow offset on its own: reference, hex, object, missing", () => {
    const md = hoverMarkdown({
      ...base,
      type: "shadow",
      value: [
        {
          offsetX: "{d.x}",
          offsetY: "#fff",
          blur: { a: 1 },
          spread: null,
          color: { colorSpace: "srgb", components: [0, 0, 0] },
        },
        "junk",
      ],
    })
    expect(body(md)).toBe(
      `<table><tr>${label("Layer 1")}<td>&nbsp;&nbsp;${chip("#000000")}&nbsp;` +
        `<code>{d.x} #ffffff {"a":1} 0 #000000</code></td></tr>` +
        `<tr>${label("Layer 2")}<td>&nbsp;&nbsp;${chip("transparent")}&nbsp;` +
        `<code>0 0 0 0 transparent</code></td></tr></table>`,
    )
  })

  it("rows a gradient by stop position, or by number when it has none", () => {
    const md = hoverMarkdown({
      ...base,
      type: "gradient",
      value: [{ color: "{c.a}", position: 0.5 }, { color: "#00ff00" }],
      resolvedComposite: [
        { color: "#ff0000", position: 0.5 },
        { color: "#00ff00" },
      ],
    })
    expect(body(md)).toBe(
      `<table><tr>${label("50%")}<td>&nbsp;&nbsp;<code>{c.a}</code> → ${chip("#ff0000")}&nbsp;<code>#ff0000</code></td></tr>` +
        `<tr>${label("2")}<td>&nbsp;&nbsp;${chip("#00ff00")}&nbsp;<code>#00ff00</code></td></tr></table>`,
    )
  })

  it("reads a gradient's stops from the resolved array when the raw value is no array", () => {
    const md = hoverMarkdown({
      ...base,
      type: "gradient",
      value: { x: 1 },
      resolvedComposite: [{ color: "#ff0000", position: 0 }],
    })
    expect(body(md)).toBe(
      `<table><tr>${label("0%")}<td>&nbsp;&nbsp;${chip("#ff0000")}&nbsp;<code>#ff0000</code></td></tr></table>`,
    )
  })

  it("numbers an untyped array's items, each in its compact form", () => {
    const md = hoverMarkdown({
      ...base,
      value: [
        1,
        "a",
        null,
        ["x", "y"],
        { colorSpace: "srgb", components: ["bad"] },
        { k: 1 },
      ],
    })
    expect(body(md)).toBe(
      "<table>" +
        `<tr>${label("1")}<td>&nbsp;&nbsp;<code>1</code></td></tr>` +
        `<tr>${label("2")}<td>&nbsp;&nbsp;<code>a</code></td></tr>` +
        `<tr>${label("3")}<td>&nbsp;&nbsp;<code>null</code></td></tr>` +
        `<tr>${label("4")}<td>&nbsp;&nbsp;<code>x, y</code></td></tr>` +
        `<tr>${label("5")}<td>&nbsp;&nbsp;<code>[object Object]</code></td></tr>` +
        `<tr>${label("6")}<td>&nbsp;&nbsp;<code>{"k":1}</code></td></tr>` +
        "</table>",
    )
  })
})

describe("hoverMarkdown scalar values", () => {
  it("chips an untyped hex string", () => {
    expect(body(hoverMarkdown({ ...base, value: "#ff0000" }))).toBe(
      `${chip("#ff0000")}&nbsp;<code>#ff0000</code>`,
    )
  })

  it("prints a hex-looking string that is no color as it is", () => {
    expect(body(hoverMarkdown({ ...base, value: "#zzz" }))).toBe(
      "<code>#zzz</code>",
    )
  })

  it("marks an untyped token and names the token it was inherited from", () => {
    const md = hoverMarkdown({ ...base, value: 3, inheritedFrom: "base.x" })
    expect(md).toContain(
      `<span style="color:var(--vscode-descriptionForeground);">untyped</span>`,
    )
    expect(md).toContain(
      "$(type-hierarchy-sub) Inherited from <code>base.x</code>",
    )
    expect(body(md)).toBe("<code>3</code>")
  })

  it("shows an alias with no chain as an empty hop list, then its value", () => {
    const md = hoverMarkdown({
      ...base,
      isAlias: true,
      value: "{a.b}",
      final: 4,
    })
    expect(md.split("\n\n---\n\n")[1]).toBe("\n\n<code>4</code>")
  })
})
