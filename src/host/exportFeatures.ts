/**
 * Token hovers, go-to-definition and completion inside *exported* code — CSS,
 * Sass, Less, JS, TS. The identifier under the cursor (`--color-brand-primary`,
 * `$color-brand-primary`, `colorBrandPrimary`, `tokens.color.brand.primary`)
 * is matched back to a token path in the workspace index (see
 * core/exportNames.ts); a miss returns nothing, so ordinary CSS/JS stays quiet.
 * In CSS, Sass and Less, each `var(--token)` also gets an inlay hint with the
 * value the token resolves to, labelled as the JSON hint is.
 */
import * as vscode from "vscode"
import {
  canNameToken,
  cssVarUsages,
  describeValue,
  EXPORT_IDENTIFIER,
  exportCompletionContext,
  exportName,
  findTokenForIdentifier,
  inlayValue,
  isReference,
  languageAt,
  learnPrefix,
  memberCompletions,
  tokenMatcher,
  type TokenNode,
} from "../core"
import { toHex } from "../core/color"
import { buildTokenHover } from "./languageFeatures"
import {
  buildWorkspaceIndex,
  definitionLocation,
  onDidInvalidateWorkspaceIndex,
  type IndexedToken,
} from "./workspaceIndex"

const STYLESHEETS = ["css", "scss", "sass", "less"]
const MARKUP = ["html", "vue", "svelte", "astro"]
const SCRIPTS = [
  "javascript",
  "javascriptreact",
  "typescript",
  "typescriptreact",
]

/**
 * VS Code knows a component file's language only once an extension for it is
 * installed. Until then its extension says what it is.
 */
const COMPONENT = /\.(vue|svelte|astro)$/

/** The language Token Atlas reads `document` as, or undefined for one it does not read as code. */
export function codeLanguage(
  document: vscode.TextDocument,
): string | undefined {
  const { languageId, uri } = document
  return [...STYLESHEETS, ...MARKUP, ...SCRIPTS].includes(languageId)
    ? languageId
    : COMPONENT.exec(uri.path)?.[1]
}

/** The same for a document that can hold styles: a stylesheet or a markup file. */
export function styleLanguage(
  document: vscode.TextDocument,
): string | undefined {
  const language = codeLanguage(document)
  return language && SCRIPTS.includes(language) ? undefined : language
}

// No scheme filter — see TOKEN_SELECTOR in workspaceIndex.ts.
export const STYLE_SELECTOR: vscode.DocumentFilter[] = [
  ...[...STYLESHEETS, ...MARKUP].map(language => ({ language })),
  { pattern: "**/*.{vue,svelte,astro}" },
]
export const CODE_SELECTOR: vscode.DocumentFilter[] = [
  ...STYLE_SELECTOR,
  ...SCRIPTS.map(language => ({ language })),
]

/** The language at `position`: a part's own in a file that holds several. */
function languageHere(
  document: vscode.TextDocument,
  position: vscode.Position,
): string | undefined {
  return languageAt(
    document.getText(),
    codeLanguage(document)!, // the selector registers these documents only
    document.offsetAt(position),
  )
}

const NO_LOCAL = new Map<string, TokenNode>()

async function tokenAt(
  document: vscode.TextDocument,
  position: vscode.Position,
  cancel: vscode.CancellationToken,
): Promise<{ hit: IndexedToken; range: vscode.Range } | undefined> {
  const range = document.getWordRangeAtPosition(position, EXPORT_IDENTIFIER)
  if (!range) return
  const { line, character } = range.start
  const before = document.lineAt(line).text[character - 1]
  const language = languageHere(document, range.start)
  if (!language || !canNameToken(document.getText(range), language, before))
    return
  const ws = await buildWorkspaceIndex()
  if (cancel.isCancellationRequested || ws.size === 0) return
  const key = findTokenForIdentifier(document.getText(range), ws.keys())
  const hit = key ? ws.get(key) : undefined
  return hit ? { hit, range } : undefined
}

class ExportHoverProvider implements vscode.HoverProvider {
  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    cancel: vscode.CancellationToken,
  ) {
    const found = await tokenAt(document, position, cancel)
    if (!found) return
    const ws = await buildWorkspaceIndex()
    if (cancel.isCancellationRequested) return
    return buildTokenHover(
      found.hit.token,
      NO_LOCAL,
      ws,
      document.uri,
      found.range,
      found.hit.uri,
    )
  }
}

class ExportDefinitionProvider implements vscode.DefinitionProvider {
  async provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position,
    cancel: vscode.CancellationToken,
  ) {
    const found = await tokenAt(document, position, cancel)
    return found ? definitionLocation(found.hit) : undefined
  }
}

/**
 * Token names as you type them: `--` / `$` / `@` offers every token in the
 * file's own export spelling (prefix learnt from the names already there), and
 * `tokens.color.` in JS/TS offers the paths under that group.
 */
class ExportCompletionProvider implements vscode.CompletionItemProvider {
  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    cancel: vscode.CancellationToken,
  ) {
    const line = document
      .lineAt(position.line)
      .text.slice(0, position.character)
    const language = languageHere(document, position)
    const ctx = language && exportCompletionContext(line, language)
    if (!ctx) return
    const ws = await buildWorkspaceIndex()
    if (cancel.isCancellationRequested || ws.size === 0) return

    let entries: { key: string; insert: string }[]
    if (ctx.kind === "member") {
      entries = memberCompletions(ctx.chain, ws.keys())
    } else {
      const prefix = learnPrefix(document.getText(), ctx.sigil, ws.keys())
      entries = [...ws.keys()].map(key => ({
        key,
        insert: exportName(key, ctx.sigil, prefix),
      }))
    }
    const range = new vscode.Range(
      position.line,
      ctx.start,
      position.line,
      position.character,
    )
    return entries.map(({ key, insert }) => {
      const token = ws.get(key)!.token
      const type = token.resolvedType ?? token.type
      const shown = token.resolvedValue ?? token.value
      const hex = type === "color" ? toHex(shown) : null
      const item = new vscode.CompletionItem(
        { label: insert, description: [type, key].filter(Boolean).join(" · ") },
        hex
          ? vscode.CompletionItemKind.Color
          : vscode.CompletionItemKind.Variable,
      )
      item.detail = describeValue(shown)
      // The suggest widget draws a swatch for Color items whose documentation is #rrggbb.
      if (hex) item.documentation = hex.slice(0, 7)
      item.insertText = insert
      item.filterText = insert
      item.range = range
      return item
    })
  }
}

/**
 * `= #0055ff` after each `var(--token)` in a stylesheet: the value the token
 * resolves to in the active set, labelled by core/inlay.ts as the JSON hint
 * is. A name that is no token, or a token that does not resolve, gets nothing.
 * The tooltip is the hover card, built only for the hint you point at.
 */
class CodeInlayHintsProvider implements vscode.InlayHintsProvider {
  private readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeInlayHints = this.changed.event
  private readonly tooltips = new WeakMap<
    vscode.InlayHint,
    () => Promise<vscode.Hover>
  >()

  refresh(): void {
    this.changed.fire()
  }

  dispose(): void {
    this.changed.dispose()
  }

  async provideInlayHints(
    document: vscode.TextDocument,
    range: vscode.Range,
    cancel: vscode.CancellationToken,
  ): Promise<vscode.InlayHint[]> {
    if (
      !(
        vscode.workspace
          .getConfiguration("tokenAtlas")
          .get<boolean>("inlayHints") ?? true
      )
    ) {
      return []
    }
    const usages = cssVarUsages(document.getText(), codeLanguage(document))
    if (!usages.length) return []
    const ws = await buildWorkspaceIndex()
    if (cancel.isCancellationRequested || ws.size === 0) return []
    const match = tokenMatcher(ws.keys())
    const hints: vscode.InlayHint[] = []
    for (const { name, end } of usages) {
      const position = document.positionAt(end)
      if (!range.contains(position)) continue
      const key = match(name)
      const hit = key ? ws.get(key) : undefined
      if (!hit) continue
      const value = hit.token.resolvedValue ?? hit.token.value
      if (isReference(value)) continue // dangling or a cycle
      const hint = new vscode.InlayHint(
        position,
        `= ${inlayValue(value, hit.token.resolvedType ?? hit.token.type)}`,
      )
      hint.paddingLeft = true
      this.tooltips.set(hint, () =>
        buildTokenHover(
          hit.token,
          NO_LOCAL,
          ws,
          document.uri,
          undefined,
          hit.uri,
        ),
      )
      hints.push(hint)
    }
    return hints
  }

  async resolveInlayHint(hint: vscode.InlayHint): Promise<vscode.InlayHint> {
    const hover = await this.tooltips.get(hint)?.()
    if (hover) hint.tooltip = hover.contents[0] as vscode.MarkdownString
    return hint
  }
}

export function registerExportFeatures(context: vscode.ExtensionContext): void {
  const inlayHints = new CodeInlayHintsProvider()
  context.subscriptions.push(
    vscode.languages.registerHoverProvider(
      CODE_SELECTOR,
      new ExportHoverProvider(),
    ),
    vscode.languages.registerDefinitionProvider(
      CODE_SELECTOR,
      new ExportDefinitionProvider(),
    ),
    vscode.languages.registerCompletionItemProvider(
      CODE_SELECTOR,
      new ExportCompletionProvider(),
      "-",
      "$",
      "@",
      ".",
    ),
    vscode.languages.registerInlayHintsProvider(STYLE_SELECTOR, inlayHints),
    inlayHints,
    // Token edits, writes on disk and active-set changes all invalidate the index.
    onDidInvalidateWorkspaceIndex(() => inlayHints.refresh()),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration("tokenAtlas")) inlayHints.refresh()
    }),
  )
}
