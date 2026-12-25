/**
 * Which files hold tokens and which are code that uses them. The extension and
 * the `token-atlas` command search with the same defaults and the same check,
 * so a rename from either reaches the same files.
 */
import { looksLikeResolver } from "./resolver"

/** `tokenAtlas.include` when it is unset. */
export const DEFAULT_GLOBS = ["**/*.json", "**/*.tokens"]
/** `tokenAtlas.exclude` when it is unset. */
export const DEFAULT_EXCLUDE = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/out/**",
  "**/coverage/**",
  "**/.next/**",
  "**/.vscode-test/**",
  "**/package.json",
  "**/package-lock.json",
  "**/tsconfig*.json",
]
/** Code that can use a token by an exported name. */
export const CODE_GLOB =
  "**/*.{css,scss,sass,less,js,jsx,mjs,cjs,ts,tsx,mts,cts,html,htm,vue,svelte,astro}"
/** Discovery never reads a file bigger than this from disk: data dumps, not tokens. */
export const MAX_SCAN_BYTES = 2 * 1024 * 1024

/** Cheap DTCG fingerprint — avoids parsing every JSON file in the workspace. */
export function looksLikeTokens(text: string): boolean {
  return text.includes('"$value"') || text.includes('"$type"')
}

/**
 * Named with the DTCG format's own extension, `.tokens` or `.tokens.json`: a
 * token file by declaration, even before it holds a `$value` (a file "New
 * Token File" just created is `{}`).
 */
export function hasTokenExtension(path: string): boolean {
  return path.endsWith(".tokens") || path.endsWith(".tokens.json")
}

/** What a file the include globs matched is, if it holds tokens at all. */
export function classify(
  path: string,
  text: string,
): "tokens" | "resolver" | undefined {
  if (hasTokenExtension(path)) return "tokens"
  if (looksLikeResolver(text)) return "resolver"
  if (looksLikeTokens(text)) return "tokens"
  return undefined
}

/**
 * A `tokenAtlas.packages` entry: `@acme/tokens`, or a folder or a file in it,
 * `@acme/tokens/dist/web`. Undefined for anything that is not a package.
 */
export function packageEntry(
  entry: string,
): { name: string; inside: string } | undefined {
  const [, name, inside = ""] =
    /^((?:@[^./\\][^/\\]*\/)?[^@./\\][^/\\]*)(?:\/(.*))?$/.exec(entry.trim()) ??
    []
  return name && !inside.split(/[/\\]/).includes("..")
    ? { name, inside }
    : undefined
}

/** Whether the file at `path` belongs to an installed package, which an install rewrites. */
export function isInstalled(path: string): boolean {
  return path.includes("/node_modules/")
}
