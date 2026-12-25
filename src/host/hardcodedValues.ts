/**
 * `tokenAtlas.hardcodedValues`: in CSS, SCSS, Sass and Less, and the style
 * blocks of a markup file, a colour or px/rem literal equal to a token in the
 * active set is reported, and the lightbulb replaces it with the token's
 * exported name (core/hardcoded.ts). A primitive tier no stylesheet names is
 * not offered: the project inlines it, so it has no variable
 * (`shippedTokens`). Off by default, and silent in a workspace without token
 * files, so ordinary stylesheets are never touched unless asked (CLAUDE.md
 * invariant 3).
 */
import * as vscode from "vscode"
import {
  findLiterals,
  isInstalled,
  indexTokenValues,
  languageAt,
  matchingTokens,
  learnPrefix,
  replacementFor,
  shippedTokens,
  sigilFor,
  type TokenValueIndex,
} from "../core"
import { codeUsages, onDidChangeCodeUsages } from "./codeUsages"
import { diagnosable } from "./diagnostics"
import { styleLanguage, STYLE_SELECTOR } from "./exportFeatures"
import {
  buildWorkspaceIndex,
  onDidInvalidateWorkspaceIndex,
} from "./workspaceIndex"

const CODE = "hardcoded-value"

/** Each reported range at the last refresh, with what each token it matched is written as there, for the quick fix. */
const found = new Map<
  string,
  Array<{ range: vscode.Range; replacements: string[] }>
>()

function severity(): vscode.DiagnosticSeverity | undefined {
  const setting = vscode.workspace
    .getConfiguration("tokenAtlas")
    .get<string>("hardcodedValues")
  if (setting === "warning") return vscode.DiagnosticSeverity.Warning
  if (setting === "hint") return vscode.DiagnosticSeverity.Hint
  return undefined
}

let cached:
  | { from: unknown; code: number; rootPx: number; index: TokenValueIndex }
  | undefined
/** Counts code-file changes, any of which can change what ships. */
let codeVersion = 0

/** Every token some stylesheet names; a token path in a script proves no variable exists. */
async function namedInStylesheets(keys: Iterable<string>) {
  return new Set(
    [...(await codeUsages(keys))]
      .filter(([, usages]) => usages.some(u => u.variable))
      .map(([key]) => key),
  )
}

/**
 * The active set's shipped values, rebuilt only when the workspace index, the
 * code files or the root size change. The root size is `uri`'s folder's: each root of a multi-root
 * workspace may set its own.
 */
async function valueIndex(
  uri: vscode.Uri,
): Promise<TokenValueIndex | undefined> {
  const ws = await buildWorkspaceIndex()
  if (ws.size === 0) return undefined
  const rootPx =
    vscode.workspace
      .getConfiguration("tokenAtlas", uri)
      .get<number>("rootFontSize") ?? 16
  const code = codeVersion
  if (cached?.from !== ws || cached.code !== code || cached.rootPx !== rootPx) {
    const tokens = shippedTokens(
      [...ws].map(([key, hit]) => [key, hit.token, hit.uri.toString()]),
      await namedInStylesheets(ws.keys()),
    )
    const index = indexTokenValues(tokens, rootPx)
    cached = { from: ws, code, rootPx, index }
    return index
  }
  return cached.index
}

export function registerHardcodedValues(
  context: vscode.ExtensionContext,
): void {
  const collection = vscode.languages.createDiagnosticCollection(
    "token-atlas-hardcoded",
  )
  context.subscriptions.push(collection)

  const clear = (uri: vscode.Uri) => {
    collection.delete(uri)
    found.delete(uri.toString())
  }

  const refresh = async (document: vscode.TextDocument) => {
    const language = styleLanguage(document)
    if (!language || !diagnosable(document)) return
    const level = severity()
    const index =
      level === undefined ? undefined : await valueIndex(document.uri)
    if (document.isClosed) return // closed while the index was read
    if (level === undefined || !index) return clear(document.uri)
    const text = document.getText()
    const matched: Array<{
      range: vscode.Range
      keys: string[]
      language: string
    }> = []
    const diagnostics: vscode.Diagnostic[] = []
    for (const literal of findLiterals(text, language)) {
      const keys = matchingTokens(literal, index)
      if (!keys.length) continue
      const range = new vscode.Range(
        document.positionAt(literal.start),
        document.positionAt(literal.end),
      )
      const d = new vscode.Diagnostic(
        range,
        keys.length === 1
          ? `${literal.text} matches token ${keys[0]}`
          : `${literal.text} matches ${keys.length} tokens: ${keys.join(", ")}`,
        level,
      )
      d.source = "Token Atlas"
      d.code = CODE
      diagnostics.push(d)
      matched.push({
        range,
        keys,
        // A literal is only ever found in a stylesheet or a style block.
        language: languageAt(text, language, literal.start)!,
      })
    }
    const prefixes = new Map<string, string>()
    for (const { language: own } of matched)
      if (!prefixes.has(own))
        prefixes.set(
          own,
          learnPrefix(
            text,
            sigilFor(own),
            (await buildWorkspaceIndex()).keys(),
          ),
        )
    if (document.isClosed) return
    // Fixes before diagnostics: a lightbulb asked for between the two would
    // otherwise find the diagnostic but no fix for it.
    found.set(
      document.uri.toString(),
      matched.map(({ range, keys, language: own }) => ({
        range,
        replacements: keys.map(key =>
          replacementFor(key, own, prefixes.get(own)),
        ),
      })),
    )
    collection.set(document.uri, diagnostics)
  }

  const refreshAll = () => {
    for (const doc of vscode.workspace.textDocuments) void refresh(doc)
  }

  const timers = new Map<string, NodeJS.Timeout>()
  const schedule = (doc: vscode.TextDocument) => {
    const key = doc.uri.toString()
    clearTimeout(timers.get(key))
    timers.set(
      key,
      setTimeout(() => void refresh(doc), 250),
    )
  }

  refreshAll()
  context.subscriptions.push(
    { dispose: () => timers.forEach(clearTimeout) },
    vscode.workspace.onDidOpenTextDocument(doc => void refresh(doc)),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (styleLanguage(e.document)) schedule(e.document)
    }),
    vscode.workspace.onDidCloseTextDocument(doc => clear(doc.uri)),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration("tokenAtlas")) refreshAll()
    }),
    onDidInvalidateWorkspaceIndex(() => refreshAll()),
    // What ships depends on every stylesheet, so a usage change anywhere
    // refreshes each open one, debounced like an edit.
    onDidChangeCodeUsages(() => {
      codeVersion++
      for (const doc of vscode.workspace.textDocuments) schedule(doc)
    }),
    vscode.languages.registerCodeActionsProvider(
      STYLE_SELECTOR,
      new ReplaceWithToken(),
      {
        providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
      },
    ),
  )
}

class ReplaceWithToken implements vscode.CodeActionProvider {
  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    if (isInstalled(document.uri.path)) return []
    const entries = found.get(document.uri.toString()) ?? []
    const actions: vscode.CodeAction[] = []
    for (const diagnostic of context.diagnostics) {
      if (diagnostic.code !== CODE) continue
      const entry = entries.find(e => e.range.isEqual(diagnostic.range))
      for (const name of entry?.replacements ?? []) {
        const action = new vscode.CodeAction(
          `Replace with ${name}`,
          vscode.CodeActionKind.QuickFix,
        )
        action.edit = new vscode.WorkspaceEdit()
        action.edit.replace(document.uri, diagnostic.range, name)
        action.diagnostics = [diagnostic]
        // Never isPreferred: Auto Fix would then apply it unasked, and the fix
        // is meant to be strictly opt-in.
        actions.push(action)
      }
    }
    return actions
  }
}
