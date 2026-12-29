/** Prettier, ESLint and TypeScript read the fleet's shared configs from @chrisgriffinio/config, not copies of this repo's own (#32), installed from the npm registry (#194). */
import { describe, it, expect } from "vitest"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const read = (file: string) => readFileSync(join(ROOT, file), "utf8")
const pkg = JSON.parse(read("package.json"))

describe("shared configs", () => {
  it("installs @chrisgriffinio/config from the npm registry, at 1.3.0 or later (#194)", () => {
    expect(pkg.devDependencies["@chrisgriffinio/config"]).toMatch(
      /^\^\d+\.\d+\.\d+$/,
    )
    const lock = JSON.parse(read("package-lock.json"))
    // npm 12 refuses a dependency fetched from git without allow-git.
    const fromGit = Object.entries(
      lock.packages as Record<string, { resolved?: string }>,
    )
      .filter(([, p]) => p.resolved?.startsWith("git"))
      .map(([name]) => name)
    expect(fromGit).toEqual([])
    const entry = lock.packages["node_modules/@chrisgriffinio/config"]
    expect(entry.resolved).toMatch(
      /^https:\/\/registry\.npmjs\.org\/@chrisgriffinio\/config\//,
    )
    const [major, minor] = entry.version.split(".").map(Number)
    expect(major > 1 || (major === 1 && minor >= 3)).toBe(true)
  })

  it("formats with the shared Prettier config and carries no config of its own", () => {
    expect(pkg.prettier).toBe("@chrisgriffinio/config/prettier")
    const own = readdirSync(ROOT).filter(
      f => /^\.prettierrc/.test(f) || /^prettier\.config\./.test(f),
    )
    expect(own).toEqual([])
  })

  it("lints from eslint.config.mjs, spreading the shared base first", () => {
    expect(existsSync(join(ROOT, "eslint.config.mjs"))).toBe(true)
    const text = read("eslint.config.mjs")
    expect(text).toMatch(
      /^import base from "@chrisgriffinio\/config\/eslint"$/m,
    )
    const entries = text.slice(text.indexOf("export default ["))
    const spread = entries.indexOf("...base")
    expect(spread).toBeGreaterThan(-1)
    // Only `ignores`, which configure no rules, may come before the base.
    const before = entries.slice(0, spread)
    expect(before.match(/\b(rules|files|languageOptions|plugins)\b/)).toBeNull()
    expect(pkg.scripts.lint).toBe("eslint .")
  })

  it("type-checks with a tsconfig that extends the shared one", () => {
    expect(JSON.parse(read("tsconfig.json")).extends).toBe(
      "@chrisgriffinio/config/tsconfig.json",
    )
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit")
  })
})
