// @vitest-environment node

import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

/**
 * Holds `.github/CODEOWNERS` to what it is for (#120): the one list of paths
 * whose changes wait for the owner. A `*` rule would hold every pull request for
 * him again; a rule without him would take a path out of his hands (the last
 * matching pattern wins on GitHub); a path that no longer exists guards nothing;
 * and the file must list itself, or a change to the list would merge unseen.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")

const OWNER = "@chrisgriffin"

const rules = readFileSync(join(ROOT, ".github/CODEOWNERS"), "utf8")
  .split("\n")
  .map(line => line.replace(/#.*/, "").trim())
  .filter(Boolean)
  .map(line => line.split(/\s+/))
const patterns = rules.map(([pattern]) => pattern)

test("CODEOWNERS has no `*` rule", () => {
  expect(patterns).not.toContain("*")
})

test(`every CODEOWNERS rule names ${OWNER}`, () => {
  for (const [pattern, ...owners] of rules)
    expect(owners, `owners of ${pattern}`).toContain(OWNER)
})

test("CODEOWNERS lists itself", () => {
  expect(patterns).toContain("/.github/CODEOWNERS")
})

test("every CODEOWNERS path exists", () => {
  for (const pattern of patterns)
    expect(existsSync(join(ROOT, pattern)), pattern).toBe(true)
})
