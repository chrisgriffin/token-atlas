/** Lint `doc` with `config`, as the two lint suites both do. */
import { expect } from "vitest"
import { parseTokens } from "../../src/core/parse"
import { resolveAliases } from "../../src/core/resolve"
import { lintTokens, parseLintConfig } from "../../src/core/lint"
import type { ThemeSet } from "../../src/core/themes"
import type { TokenNode } from "../../src/core/types"

export function lintDoc(
  doc: object,
  config: object,
  external?: Map<string, TokenNode>,
  localScope?: (key: string) => boolean,
  contexts: ThemeSet[] = [],
) {
  const model = parseTokens(JSON.stringify(doc))
  resolveAliases(model, external, localScope)
  const parsed = parseLintConfig(JSON.stringify(config))
  expect(parsed.issues).toEqual([])
  return lintTokens(model, parsed.config, external, localScope, contexts)
}
