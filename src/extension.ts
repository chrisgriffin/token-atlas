import * as vscode from "vscode"
import { TokenEditorProvider } from "./host/tokenEditorProvider"
import { registerDiagnostics } from "./host/diagnostics"
import { registerColorProvider } from "./host/colorProvider"
import { registerLanguageFeatures } from "./host/languageFeatures"
import { registerExportFeatures } from "./host/exportFeatures"
import { registerCodeUsageInvalidation } from "./host/codeUsages"
import {
  codeSwatches,
  registerCodeColorSwatches,
} from "./host/codeColorSwatches"
import { registerHardcodedValues } from "./host/hardcodedValues"
import { registerRename, setAliasNotice } from "./host/rename"
import { registerTokenTree, type TokenTreeHandle } from "./host/tokenTree"
import { registerActiveSet } from "./host/activeSet"
import { openInVisualEditor, registerDefaultEditor } from "./host/defaultEditor"
import {
  isTokenDocument,
  registerIndexInvalidation,
} from "./host/workspaceIndex"
import { registerNewTokenFile } from "./host/newTokenFile"
import { registerExample } from "./host/example"
import { registerEditorMenu, setMenuDeletePrompt } from "./host/editorMenu"
import { registerLegacyFix } from "./host/legacyFix"
import {
  registerDeprecation,
  setDeletePrompt,
  setRemovalPrompt,
} from "./host/deprecate"

/**
 * Not a public API. Returned only so `test/integration/` can see the Tokens
 * panel's contents and visibility, the group a visual editor is scoped to,
 * and a way to send the visual editor an intent the way its webview would,
 * none of which VS Code exposes any other way.
 */
export interface TokenAtlasTestHooks {
  tokenTree: TokenTreeHandle
  tokenEditor: {
    receive: typeof TokenEditorProvider.receive
    scopeOf: typeof TokenEditorProvider.scopeOf
    /** The saved table column widths every editor opens with. */
    columnWidths: () => unknown
  }
  /** The color swatches last drawn in a code document. */
  codeSwatches: typeof codeSwatches
  /** Answers the prompt before a still-used deprecated token is removed. */
  setRemovalPrompt: typeof setRemovalPrompt
  /** Answers the delete prompt for a used token, with the workflow on. */
  setDeletePrompt: typeof setDeletePrompt
  /** Answers the right-click menu's Delete prompt. */
  setMenuDeletePrompt: typeof setMenuDeletePrompt
  /** Answers the notification after a rename that kept the old name. */
  setAliasNotice: typeof setAliasNotice
}

export function activate(
  context: vscode.ExtensionContext,
): TokenAtlasTestHooks {
  // Text-editor language features (the primary experience).
  registerLanguageFeatures(context)
  // Hovers + go-to-definition on exported identifiers in CSS/Sass/Less/JS/TS.
  registerExportFeatures(context)
  registerHardcodedValues(context)
  // F2 rename: key + every {reference} across the workspace in one edit, and
  // with the deprecation workflow on, the old name kept as an alias.
  registerRename(context)
  registerIndexInvalidation(context)
  // Token usages in exported code, for Find References and the unused hint.
  registerCodeUsageInvalidation(context)
  // Swatches beside color tokens used in that code.
  registerCodeColorSwatches(context)
  // Which files a {reference} resolves against, when several define the same
  // paths (multi-brand, multi-theme).
  registerActiveSet(context)
  registerDiagnostics(context)
  // Lightbulb: rewrite a pre-2025.10 "#hex" / "16px" / "200ms" $value.
  registerLegacyFix(context)
  // Carry a deprecation out, behind `tokenAtlas.deprecationWorkflow`:
  // deprecate with a replacement, move each use by quick fix, list what is
  // left, and warn before removing a used token.
  registerDeprecation(context)
  // "Tokens" tree in its own activity-bar container: navigation without
  // spending editor width.
  const tokenTree = registerTokenTree(context)
  registerColorProvider(context)
  // Visual editor — opt-in via "Reopen Editor With… → Token Atlas", or by
  // default when `tokenAtlas.defaultEditor` says so.
  context.subscriptions.push(TokenEditorProvider.register(context))
  registerDefaultEditor(context)
  // Its right-click menu: copy, find, show, rename and delete on a row; the
  // deprecation commands there read the same row (spec 022).
  registerEditorMenu(context)

  // Context key behind the editor-title "open in Token Atlas" button: true only
  // while the active editor is a token document (same check every provider uses).
  const updateContext = (editor = vscode.window.activeTextEditor) => {
    void vscode.commands.executeCommand(
      "setContext",
      "tokenAtlas.isTokenDocument",
      editor !== undefined && isTokenDocument(editor.document),
    )
  }
  updateContext()
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(updateContext),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document === vscode.window.activeTextEditor?.document)
        updateContext()
    }),
  )

  context.subscriptions.push(
    // The editor-title button passes the file of the editor it sits on, which
    // with split editors need not be the active one; the palette passes none.
    vscode.commands.registerCommand(
      "tokenAtlas.openCurrent",
      async (target?: vscode.Uri) => {
        const uri =
          target instanceof vscode.Uri
            ? target
            : vscode.window.activeTextEditor?.document.uri
        if (!uri) {
          void vscode.window.showInformationMessage(
            "Open a JSON token file first, then run this command.",
          )
          return
        }
        await openInVisualEditor(uri)
      },
    ),
  )

  registerNewTokenFile(context)
  // The practice file behind the first-run guide (`contributes.walkthroughs`).
  registerExample(context)

  return {
    tokenTree,
    tokenEditor: {
      receive: TokenEditorProvider.receive,
      scopeOf: TokenEditorProvider.scopeOf,
      columnWidths: () =>
        context.globalState.get(TokenEditorProvider.columnWidthsKey),
    },
    codeSwatches,
    setRemovalPrompt,
    setDeletePrompt,
    setMenuDeletePrompt,
    setAliasNotice,
  }
}

export function deactivate(): void {
  /* nothing to clean up */
}
