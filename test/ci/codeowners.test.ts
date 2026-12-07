// @vitest-environment node

import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

/**
 * Holds `.github/CODEOWNERS` to its shape (#120): the owner owns every path
 * through a first `*` rule, the unowned lines after it are exactly what the
 * merge lane may merge without him, and every other rule is his, comes after
 * those (the last matching pattern wins on GitHub) and, unless it is a glob,
 * names a path that exists.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const OWNER = "@chrisgriffin"

const rules = readFileSync(join(ROOT, ".github/CODEOWNERS"), "utf8")
  .split("\n")
  .map(line => line.replace(/#.*/, "").trim())
  .filter(Boolean)
  .map(line => line.split(/\s+/))
const unowned = rules.filter(([, ...owners]) => !owners.length)
const lastUnowned = rules.map(rule => rule.length).lastIndexOf(1)
const handedBack = rules.slice(1).filter(([, ...owners]) => owners.length)

test(`the first CODEOWNERS rule gives ${OWNER} every path`, () => {
  expect(rules[0]).toEqual(["*", OWNER])
})

test("the unowned CODEOWNERS rules are exactly the merge lane's exceptions", () => {
  expect(unowned.map(([pattern]) => pattern)).toEqual([
    "*.md",
    "/docs/",
    "/specs/",
    "package.json",
    "package-lock.json",
  ])
})

test(`every other CODEOWNERS rule is ${OWNER}'s and comes after the exceptions`, () => {
  for (const rule of handedBack) {
    expect(rule.slice(1), `owners of ${rule[0]}`).toEqual([OWNER])
    expect(rules.indexOf(rule), rule[0]).toBeGreaterThan(lastUnowned)
  }
})

test(`an unanchored CLAUDE.md rule gives ${OWNER} every CLAUDE.md, after the exceptions (#122)`, () => {
  const index = rules.findIndex(([pattern]) => pattern === "CLAUDE.md")
  expect(rules[index], "a `CLAUDE.md @chrisgriffin` rule").toEqual([
    "CLAUDE.md",
    OWNER,
  ])
  expect(index, "after `*.md`, or it frees every CLAUDE.md").toBeGreaterThan(
    lastUnowned,
  )
})

/** A glob (`*`, `?`, `[`) matches paths rather than naming one, so it has no path to check. */
const isGlob = (pattern: string) => /[*?[]/.test(pattern)

test("every non-glob path CODEOWNERS hands back exists", () => {
  for (const [pattern] of handedBack.filter(([pattern]) => !isGlob(pattern)))
    expect(existsSync(join(ROOT, pattern)), pattern).toBe(true)
})

test("a glob CODEOWNERS hands back is not checked for a path", () => {
  for (const pattern of ["/docs/**/adr-*.md", "src/?.ts", "src/[ab].ts"])
    expect(isGlob(pattern), pattern).toBe(true)
  for (const pattern of ["/docs/", "package.json", "src/core/"])
    expect(isGlob(pattern), pattern).toBe(false)
})
