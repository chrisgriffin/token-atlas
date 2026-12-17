/** The suite fails below 100% coverage of `src/`, and no code hides from it behind an ignore comment (#133). */
import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import config from "../../vitest.config"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap(name => {
    const rel = join(dir, name)
    return statSync(join(ROOT, rel)).isDirectory() ? files(rel) : [rel]
  })
}

describe("coverage gate (#133)", () => {
  const coverage = config.test?.coverage as Record<string, unknown>

  it("measures every run, over every module in src/", () => {
    expect(coverage.enabled).toBe(true)
    expect(coverage.provider).toBe("v8")
    expect(coverage.include).toEqual(["src/**"])
  })

  it("fails below 100% statements, branches, functions and lines", () => {
    expect(coverage.thresholds).toEqual({
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
    })
  })

  it("has no coverage ignore comment in src/ or test/", () => {
    const hint = new RegExp(`(${["istanbul", "c8", "v8"].join("|")}) ignore`)
    const offenders = [...files("src"), ...files("test")].filter(f =>
      hint.test(readFileSync(join(ROOT, f), "utf8")),
    )
    expect(offenders).toEqual([])
  })
})
