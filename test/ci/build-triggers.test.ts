import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"

// The build runs on a PR, never again on the push that lands it. A release
// PR's own run already tested the tree that merges into main, so a push run
// repeated the whole build on that tree (#118; ops#2870 measured the same repeat in
// ops). FILES lists every workflow that had that push trigger.
const onBlock = (text: string): string => {
  const start = text.indexOf("\non:")
  const rest = text.slice(start + 1)
  const end = rest.slice(1).search(/\n[a-z_]+:/)
  return end === -1 ? rest : rest.slice(0, end + 1)
}
const FILES = ["build-check.yml"]

describe("build triggers", () => {
  it.each(FILES)("%s runs on pull requests, not on a push", f => {
    const on = onBlock(readFileSync(`.github/workflows/${f}`, "utf8"))
    expect(on).toMatch(/\n {2}pull_request:/)
    expect(on).not.toMatch(/\n {2}push:/)
  })
})
