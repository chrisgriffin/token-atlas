import { describe, it, expect } from "vitest"
import { parseTokens } from "../../src/core/parse"
import { resolveAliases } from "../../src/core/resolve"
import { lintTokens, parseLintConfig } from "../../src/core/lint"

const config = (raw: Record<string, unknown>) => {
  const parsed = parseLintConfig(JSON.stringify(raw))
  expect(parsed.issues).toEqual([])
  return parsed.config
}
const lint = (doc: Record<string, unknown>, raw: Record<string, unknown>) => {
  const model = parseTokens(JSON.stringify(doc))
  resolveAliases(model)
  return lintTokens(model, config(raw))
}
const color = (components: number[]) => ({
  $type: "color",
  $value: { colorSpace: "srgb", components },
})
const srgb = (v: number) => color([v, v, v])

describe("parseLintConfig: what it cannot read", () => {
  it("falls back to a general wording for a syntax error it has no plain words for", () => {
    const { issues } = parseLintConfig('{"tiers": "\\x"}')
    expect(issues).toEqual([
      {
        message:
          "token-atlas.lint.json is not valid JSON, so no lint rule runs: it is malformed.",
        path: [],
        offset: 10,
      },
    ])
  })

  it("rejects a vocabulary that is not an object, silencing its readers", () => {
    const { config, issues } = parseLintConfig(
      JSON.stringify({ vocabularies: [1] }),
    )
    expect(issues).toEqual([
      {
        message: `Each vocabulary must be an object with "paths" and "values".`,
        path: ["vocabularies", 0],
      },
    ])
    expect(config.vocabularies).toBeUndefined()
    expect([...config.silenced]).toEqual([
      "token-atlas/vocabulary-invalid",
      "token-atlas/name-case",
    ])
  })

  it("rejects an unknown key in a vocabulary, but not a documentary one", () => {
    const { config, issues } = parseLintConfig(
      JSON.stringify({
        vocabularies: [
          { paths: ["size"], values: ["sm"], _why: "ok", extra: 1 },
        ],
      }),
    )
    expect(issues).toEqual([
      {
        message: `Unknown key "extra" in a vocabulary; it takes "paths" and "values".`,
        path: ["vocabularies", 0, "extra"],
      },
    ])
    expect(config.vocabularies).toBeUndefined()
  })
})

describe("lint: ramp-not-monotonic edge cases", () => {
  const rampPaths = ["color.neutral"]

  it("names a step lighter than the one before it in a ramp that darkens", () => {
    const issues = lint(
      {
        color: {
          neutral: {
            "100": srgb(0.9),
            "200": srgb(0.7),
            "300": srgb(0.8),
            "400": srgb(0.3),
          },
        },
      },
      { rampPaths },
    )
    expect(issues.map(i => i.message)).toEqual([
      `"color.neutral.300" is lighter than the step before it, "color.neutral.200", reversing the ramp.`,
    ])
  })

  it("leaves out a step whose lightness is not a finite number", () => {
    const issues = lint(
      {
        color: {
          neutral: {
            "100": srgb(0.1),
            "200": srgb(0.5),
            "250": color([1, 1e308, 360]),
            "300": srgb(0.3),
          },
        },
      },
      { rampPaths },
    )
    expect(issues.map(i => i.message)).toEqual([
      `"color.neutral.300" is darker than the step before it, "color.neutral.200", reversing the ramp.`,
    ])
  })

  it("reads the authored type and value of a model whose aliases are not resolved", () => {
    const model = parseTokens(
      JSON.stringify({
        color: {
          neutral: {
            $type: "color",
            "100": { $value: srgb(0.1).$value },
            "200": { $value: srgb(0.5).$value },
            "300": { $value: srgb(0.3).$value },
          },
        },
      }),
    )
    expect(
      lintTokens(model, config({ rampPaths })).map(i => i.path.join(".")),
    ).toEqual(["color.neutral.300"])
  })
})

describe("lint: name-case and $extends", () => {
  it("checks an inherited name once, where it is written", () => {
    const issues = lint(
      {
        base: { Bad_Name: { $type: "number", $value: 1 } },
        copy: { $extends: "{base}" },
      },
      { naming: { case: "kebab-case" } },
    )
    expect(issues.map(i => i.path.join("."))).toEqual(["base.Bad_Name"])
  })
})
