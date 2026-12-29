import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { contextValues, modeOf, typeInModes } from "../../src/core/modes"
import { parseResolver } from "../../src/core/resolver"

const DIR = "examples/09-resolver/"
const text = readFileSync(`${DIR}tokens.resolver.json`, "utf8")
const { resolver } = parseResolver(text)
const read = (file: string) => (file ? readFileSync(DIR + file, "utf8") : text)
const hex = (v: unknown) => (v as { hex?: string } | undefined)?.hex

describe("modeOf", () => {
  it("finds the modifier and context a mode file stands for", () => {
    const light = modeOf(resolver!, "theme/light.tokens.json")
    expect(light?.modifier.name).toBe("theme")
    expect(light?.context).toBe("light")
    expect(modeOf(resolver!, "./theme/dark.tokens.json")?.context).toBe("dark")
    expect(modeOf(resolver!, "theme/high-contrast.tokens.json")?.context).toBe(
      "darkHighContrast",
    )
  })

  it("gives a file only a set lists no modes", () => {
    expect(modeOf(resolver!, "components.tokens.json")).toBeUndefined()
    expect(modeOf(resolver!, "base.tokens.json")).toBeUndefined()
  })
})

describe("contextValues", () => {
  const theme = modeOf(resolver!, "theme/light.tokens.json")!.modifier
  const keys = ["theme.background", "theme.accent"]

  it("reads each context's authored and resolved value, and the file it writes", () => {
    const dark = contextValues(resolver!, theme, "dark", read, keys)
    expect(dark["theme.background"].value).toBe("{color.slate-900}")
    expect(hex(dark["theme.background"].resolved)).toBe("#0f172a")
    expect(dark["theme.background"].file).toBe("theme/dark.tokens.json")
    const light = contextValues(resolver!, theme, "light", read, keys)
    expect(hex(light["theme.accent"].resolved)).toBe("#2563eb")
    expect(light["theme.accent"].file).toBe("theme/light.tokens.json")
  })

  it("writes a layered mode to its own last file, never the mode beneath it", () => {
    const hc = contextValues(resolver!, theme, "darkHighContrast", read, keys)
    expect(hex(hc["theme.background"].resolved)).toBe("#000000")
    expect(hc["theme.background"].file).toBe("theme/high-contrast.tokens.json")
    // Inherited from dark: an edit adds a high-contrast override rather
    // than changing dark too.
    expect(hex(hc["theme.accent"].resolved)).toBe("#60a5fa")
    expect(hc["theme.accent"].file).toBe("theme/high-contrast.tokens.json")
  })

  describe("the files a mode built on another takes its value from (#254)", () => {
    const { resolver } = parseResolver(
      JSON.stringify({
        version: "2025.10",
        sets: {
          base: { sources: [{ $ref: "base.json" }, { $ref: "part.json#/in" }] },
          last: { sources: [{ $ref: "last.json" }] },
        },
        modifiers: {
          theme: {
            contexts: {
              dark: [{ $ref: "dark.json" }],
              dim: [{ $ref: "./dark.json" }, { $ref: "./dim.json" }],
              night: [
                { $ref: "dark.json" },
                { $ref: "dim.json" },
                { $ref: "night.json" },
              ],
              none: [],
            },
          },
        },
        resolutionOrder: [
          { $ref: "#/sets/base" },
          { $ref: "#/modifiers/theme" },
          { $ref: "#/sets/last" },
        ],
      }),
    )
    const tokens = (...names: string[]) =>
      Object.fromEntries(names.map(n => [n, { $type: "number", $value: 1 }]))
    const files: Record<string, string> = {
      "base.json": JSON.stringify(tokens("base", "dark", "dim", "last")),
      "part.json": JSON.stringify({ in: tokens("part") }),
      "dark.json": JSON.stringify(tokens("dark", "dim")),
      "dim.json": JSON.stringify(tokens("dim")),
      "night.json": "{}",
      "last.json": JSON.stringify(tokens("last")),
    }
    const follows = (context: string, key: string) =>
      contextValues(resolver!, resolver!.modifiers[0], context, f => files[f], [
        key,
      ])[key].follows

    it.each([
      ["dim", "dark", ["last.json", "dark.json"]],
      ["night", "dark", ["last.json", "dim.json", "dark.json"]],
      ["night", "dim", ["last.json", "dim.json"]],
      // Its own value stands over the mode beneath it.
      ["dim", "dim", ["last.json"]],
      ["dim", "last", ["last.json"]],
      ["dim", "base", ["last.json", "dark.json", "base.json"]],
      // Part of a file is under another path there, where no column writes.
      ["dim", "part", ["last.json", "dark.json"]],
      // One no file has yet would come from any of them.
      ["dim", "new", ["last.json", "dark.json", "base.json"]],
      ["none", "base", undefined],
    ])("%s, %s", (context, key, files) => {
      expect(follows(context, key)).toEqual(files)
    })
  })

  it("takes another mode's type for a value only a pointer gives a mode, not its own file (#278)", () => {
    const { resolver } = parseResolver(
      JSON.stringify({
        version: "2025.10",
        modifiers: {
          theme: {
            contexts: {
              light: [{ $ref: "light.json" }],
              lightHC: [{ $ref: "base.json#/theme" }, { $ref: "lightHC.json" }],
            },
          },
        },
        resolutionOrder: [{ $ref: "#/modifiers/theme" }],
      }),
    )
    const files: Record<string, string> = {
      "light.json": JSON.stringify({
        g: { bg: { $type: "color", $value: "#ffffff" } },
      }),
      "base.json": JSON.stringify({ theme: { g: { bg: { $value: "#000" } } } }),
      "lightHC.json": "{}",
    }
    const values = Object.fromEntries(
      ["light", "lightHC"].map(c => [
        c,
        contextValues(resolver!, resolver!.modifiers[0], c, f => files[f], [
          "g.bg",
        ]),
      ]),
    )
    expect(values.lightHC["g.bg"].held).toBeUndefined()
    expect(values.light["g.bg"].held).toBe(true)
    expect(typeInModes(values, "lightHC", "g.bg")).toBe("color")
  })

  it("leaves a token the context does not define without a value", () => {
    const cell = contextValues(resolver!, theme, "dark", read, [
      "theme.missing",
    ])["theme.missing"]
    expect(cell.value).toBeUndefined()
    expect(cell.file).toBe("theme/dark.tokens.json")
  })
})

describe("core model fixes — mode columns and $extends", () => {
  it("shows a token a mode file has only through $extends", () => {
    const { resolver } = parseResolver(
      JSON.stringify({
        version: "2025.10",
        modifiers: {
          theme: {
            contexts: {
              light: [{ $ref: "light.json" }],
              dark: [{ $ref: "dark.json" }],
            },
          },
        },
        resolutionOrder: [{ $ref: "#/modifiers/theme" }],
      }),
    )
    const mode = (gap: number) =>
      JSON.stringify({
        base: { $type: "number", gap: { $value: gap } },
        button: { $extends: "{base}" },
      })
    const files: Record<string, string> = {
      "light.json": mode(1),
      "dark.json": mode(2),
    }
    const cells = contextValues(
      resolver!,
      resolver!.modifiers[0],
      "dark",
      f => files[f],
      ["base.gap", "button.gap"],
    )
    expect(cells["button.gap"]).toEqual({
      value: 2,
      resolved: 2,
      type: "number",
      file: "dark.json",
      held: true,
    })
    expect(cells["base.gap"]).toEqual({
      value: 2,
      resolved: 2,
      type: "number",
      file: "dark.json",
      held: true,
    })
  })
})
