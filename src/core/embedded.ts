/**
 * The code inside an HTML, Vue, Svelte or Astro file: its styles, its scripts,
 * its template expressions, and the markup around them, each with its own
 * language. The scanners in exportNames.ts and hardcoded.ts read a part as
 * they read a file of that language.
 *
 * ponytail: parts are found by their tags, not by parsing HTML. A `</style>`
 * written inside a CSS string ends the block early, as it does in a browser.
 */

/** The language of what is outside every block and expression: only `--name` can name a token there. */
export const MARKUP = "markup"
const SCRIPT = "typescript"

const MARKUP_LANGUAGES = new Set(["html", "htm", "vue", "svelte", "astro"])

/** Whether a language id, or a file extension, is one whose files hold other languages. */
export function isMarkup(languageId: string | undefined): boolean {
  return languageId !== undefined && MARKUP_LANGUAGES.has(languageId)
}

export interface CodePart {
  languageId: string | undefined
  /** As long as the whole file, with everything outside the part blanked: positions are the file's. */
  text: string
}

interface Region {
  start: number
  end: number
  /** Undefined for data, such as a JSON script: no token is named there. */
  languageId: string | undefined
}

/** `text` split by language; a file of one language is its own only part. */
export function codeParts(text: string, languageId?: string): CodePart[] {
  if (!isMarkup(languageId)) return [{ languageId, text }]
  const regions = regionsOf(text, languageId!)
  const languages = new Set(regions.map(r => r.languageId))
  languages.delete(undefined)
  return [MARKUP, ...languages].map(language => {
    let out = ""
    let at = 0
    for (const { start, end, languageId: own } of regions) {
      out += keep(text.slice(at, start), language === MARKUP)
      out += keep(text.slice(start, end), language === own)
      at = end
    }
    return {
      languageId: language,
      text: out + keep(text.slice(at), language === MARKUP),
    }
  })
}

/** The language at `offset` of a file in `languageId`; undefined in data. */
export function languageAt(
  text: string,
  languageId: string,
  offset: number,
): string | undefined {
  if (!isMarkup(languageId)) return languageId
  const region = regionsOf(text, languageId).find(
    r => r.start <= offset && offset <= r.end,
  )
  return region ? region.languageId : MARKUP
}

const keep = (text: string, wanted: boolean) =>
  wanted ? text : text.replace(/[^\n]/g, " ")

/**
 * An HTML name runs to whitespace, `/`, `>` or `=`, not to a word boundary: a
 * custom element (`script-editor`) or an attribute (`data-lang`) has a hyphen.
 */
const NAME_END = String.raw`(?=[\s/>])`
/** An attribute list up to its tag's `>`, which a quoted or braced value may hold. */
const ATTRIBUTES = String.raw`(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^>"'{])*`
const COMMENT_OR_BLOCK = new RegExp(
  String.raw`<!--[\s\S]*?(?:-->|$)|<(style|script)${NAME_END}(${ATTRIBUTES})>`,
  "gi",
)

/** Everything that is not markup, in order. */
function regionsOf(text: string, languageId: string): Region[] {
  const out: Region[] = []
  let at = 0
  /** The markup from `at` to `end`: its expressions. */
  const markup = (end: number) => {
    for (const [start, stop] of expressions(text.slice(at, end), languageId))
      out.push({ start: at + start, end: at + stop, languageId: SCRIPT })
  }
  const front =
    languageId === "astro" ? /^\s*---\r?\n[\s\S]*?\n---/.exec(text) : null
  if (front) {
    at = front[0].length
    out.push({ start: 0, end: at, languageId: SCRIPT })
  }
  const re = new RegExp(COMMENT_OR_BLOCK)
  re.lastIndex = at
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [whole, tag, attributes] = m
    // A component file may close the tag itself; HTML ignores that slash.
    if (!tag || (attributes.endsWith("/") && !/^html?$/.test(languageId)))
      continue
    const start = m.index + whole.length
    markup(start)
    const close = text.slice(start).search(new RegExp(`</${tag}\\s*>`, "i"))
    const end = close < 0 ? text.length : start + close
    out.push({ start, end, languageId: blockLanguage(tag, attributes) })
    re.lastIndex = at = end
  }
  markup(text.length)
  return out
}

function blockLanguage(tag: string, attributes: string): string | undefined {
  const value = (name: string) =>
    new RegExp(`(?:^|[\\s/])${name}\\s*=\\s*["']?([^"'\\s>]+)`, "i")
      .exec(attributes)?.[1]
      .toLowerCase()
  if (tag.toLowerCase() === "style") {
    const lang = value("lang") ?? "css"
    return ["scss", "sass", "less"].includes(lang) ? lang : "css"
  }
  const type = value("type")
  return !type || /module|script|babel|jsx/.test(type) ? SCRIPT : undefined
}

/** Where a template writes code: `[start, end]` pairs within `text`, in order. */
function expressions(text: string, languageId: string): [number, number][] {
  if (languageId === "vue")
    return [
      ...text.matchAll(
        /\{\{([\s\S]*?)\}\}|\s(?:[:@#]|v-)[^\s=>"']*\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      ),
    ].map(m => {
      const inner = m[1] ?? m[2] ?? m[3]
      const start = m.index + m[0].lastIndexOf(inner)
      return [start, start + inner.length]
    })
  if (languageId !== "svelte" && languageId !== "astro") return []
  const out: [number, number][] = []
  for (let open = text.indexOf("{"); open >= 0; ) {
    const close = closing(text, open)
    // Unclosed while it is being typed: text, not the rest of the file.
    if (close > 0) out.push([open + 1, close])
    open = text.indexOf("{", Math.max(close, open + 1))
  }
  return out
}

/** The `}` that closes the `{` at `open`, or -1. */
function closing(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return i
  }
  return -1
}
