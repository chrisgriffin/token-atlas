/**
 * The host adapter — the only vscode-aware code in Token Atlas.
 *
 * Registers a Custom Text Editor for `*.tokens.json`. The TextDocument remains
 * the single source of truth: we parse it into a model for the webview, apply
 * the webview's edit intents as *surgical* WorkspaceEdits (clean diffs, native
 * undo/redo), and re-push the model whenever the document changes — including
 * external edits (raw JSON, git checkout, etc.).
 */
import * as path from "node:path"
import { applyEdits } from "jsonc-parser"
import * as vscode from "vscode"
import {
  combineEdits,
  computeAddEdits,
  contextValues,
  indexTokens,
  isInstalled,
  inlineModeValues,
  inlineModes,
  modeNames,
  scopedLookup,
  typeInModes,
  modeOf,
  parseResolver,
  computeDeleteEdits,
  computeDeprecateEdits,
  computeModeEdits,
  computeSetEdits,
  computeSwapEdits,
  computeReorderEdits,
  RefusedEditError,
  parseTokens,
  resolveAliases,
  validate,
  type Edit,
  type GroupNode,
  type Lookup,
  type TokenNode,
  type TokenType,
} from "../core"
import type {
  ColumnWidths,
  EditorSettings,
  HostToWebview,
  Modes,
  ModeView,
  TypeChange,
  WebviewToHost,
} from "../shared/protocol"
import { COLOR_SPACES, type ContrastTarget } from "../core/color"
import { openInVisualEditor } from "./defaultEditor"
import {
  deprecateAll,
  deprecationWorkflow,
  mayDelete,
  mayDeleteAll,
} from "./deprecate"
import {
  activeResolution,
  externalIndexFor,
  findPackageFiles,
  findPackageTokens,
  findResolverFiles,
  findTokenFiles,
  isTokenDocument,
  localScopeFor,
  onDidInvalidateWorkspaceIndex,
} from "./workspaceIndex"
import { applyRename } from "./rename"

/** The context a token's own `$value` is, beside modes written inside it. */
const VALUE = "$value"

export class TokenEditorProvider implements vscode.CustomTextEditorProvider {
  /**
   * The one opt-in editor (Reopen With…), offered on any *.json or *.tokens.
   * The id keeps its `.any` suffix: "Set Default" stores it in user settings.
   */
  public static readonly viewType = "tokenAtlas.tokenEditor.any"

  /** Live panels by document, so the Tokens panel can scope an open editor. */
  private static readonly panels = new Map<string, Set<vscode.WebviewPanel>>()
  /** Group each open document is scoped to, replayed into `init`, with the
   *  token the Tokens panel asked to open (consumed by the first `init`). */
  private static readonly scopes = new Map<
    string,
    { path: string[]; select?: string[] }
  >()

  /** Each open editor's intent queue, by document, newest last: one per
   *  panel, so closing one editor leaves the others' queues in place. A test
   *  hook too: VS Code has no way to post a message *from* a webview, so
   *  `test/integration/` sends an intent through here to reach the same
   *  handler the webview does. */
  private static readonly receivers = new Map<
    string,
    Array<(msg: WebviewToHost) => Promise<void>>
  >()

  /** The token table's column widths, one set for every token file. */
  public static readonly columnWidthsKey = "tokenAtlas.columnWidths"

  /** Run `msg` as if the editor showing `uri` had received it from its webview. */
  public static receive(uri: vscode.Uri, msg: WebviewToHost): Promise<void> {
    const receive = TokenEditorProvider.receivers.get(uri.toString())?.at(-1)
    if (!receive)
      throw new Error(`No Token Atlas editor is open on ${uri.toString()}`)
    return receive(msg)
  }

  /**
   * Ask in a modal about a token in the active editor, and focus that editor
   * again once it closes. VS Code itself often focuses only the frame around
   * the editor's page, and the page, told nothing, would leave the arrow keys
   * dead (#181); its `useTableFocus` does the rest. After the answer `next`
   * the caller goes on, and calls `focusEditor` only if it asks nothing more:
   * focus coming late would close a prompt it opens, or take focus from where
   * the user moved it as that prompt closed.
   */
  public static async ask<T extends string>(
    message: string,
    buttons: T[],
    next?: T,
  ): Promise<T | undefined> {
    const picked = await vscode.window.showWarningMessage(
      message,
      { modal: true },
      ...buttons,
    )
    if (picked === undefined || picked !== next)
      await TokenEditorProvider.focusEditor()
    return picked
  }

  /** Focus the active editor, for its page to take the keys back (#181). */
  public static async focusEditor() {
    await vscode.commands.executeCommand(
      "workbench.action.focusActiveEditorGroup",
    )
  }

  /** Whether `receive` on `uri` has an editor to take the intent: the state
   *  `receive` itself reads, so a check of it cannot disagree with a send. */
  public static canReceive(uri: vscode.Uri): boolean {
    return (TokenEditorProvider.receivers.get(uri.toString())?.length ?? 0) > 0
  }

  /** Files sent back to JSON with "Open as JSON": the `defaultEditor` setting
   *  must not immediately drag them into the visual editor again. */
  private static readonly textPreferred = new Set<string>()

  /** "Open as JSON" / "Reopen With… → Text Editor" beats the setting. */
  public static preferText(uri: vscode.Uri): void {
    TokenEditorProvider.textPreferred.add(uri.toString())
  }

  public static prefersText(uri: vscode.Uri): boolean {
    return TokenEditorProvider.textPreferred.has(uri.toString())
  }

  public static forgetText(uri: vscode.Uri): void {
    TokenEditorProvider.textPreferred.delete(uri.toString())
  }

  /** True when a Token Atlas editor is already showing this document. */
  public static isOpen(uri: vscode.Uri): boolean {
    return (TokenEditorProvider.panels.get(uri.toString())?.size ?? 0) > 0
  }

  /** The group the editor on `uri` is scoped to: `[]` is the whole file,
   *  `undefined` no scope held. A test hook, for `test/integration/`. */
  public static scopeOf(uri: vscode.Uri): string[] | undefined {
    return TokenEditorProvider.scopes.get(uri.toString())?.path
  }

  /** Scope every open editor for `uri` to `path`, and bring one forward.
   *  `select` opens that token's detail panel — the panel clicked a token. */
  public static scopeTo(
    uri: vscode.Uri,
    path: string[],
    select?: string[],
  ): void {
    const key = uri.toString()
    TokenEditorProvider.scopes.set(key, { path, select })
    let revealed = false
    for (const panel of TokenEditorProvider.panels.get(key) ?? []) {
      void panel.webview.postMessage({ type: "scope", path, select })
      // Otherwise a background editor re-scopes where nobody can see it.
      if (!revealed) {
        panel.reveal(panel.viewColumn, false)
        revealed = true
      }
    }
  }

  /** Tell every editor open on `uri` about an edit made outside its intent
   *  queue — a command's, or F2's rename provider's — so the detail panel
   *  follows it. */
  public static notify(uri: vscode.Uri, message: HostToWebview): void {
    for (const panel of TokenEditorProvider.panels.get(uri.toString()) ?? [])
      void panel.webview.postMessage(message)
  }

  constructor(private readonly context: vscode.ExtensionContext) {}

  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new TokenEditorProvider(context)
    const options = {
      supportsMultipleEditorsPerDocument: false,
    }
    return vscode.window.registerCustomEditorProvider(
      TokenEditorProvider.viewType,
      provider,
      options,
    )
  }

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
  ): Promise<void> {
    // The menu offers this editor on any *.json (VS Code matches filenames
    // only), so a file that is not tokens gets a way back instead of an
    // empty table. Decided once, at open.
    if (!isTokenDocument(document)) {
      webviewPanel.webview.options = { enableCommandUris: true }
      webviewPanel.webview.html = notTokensHtml(webviewPanel.webview)
      return
    }
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    }
    webviewPanel.webview.html = this.getHtml(webviewPanel.webview)

    const key = document.uri.toString()
    const forDoc =
      TokenEditorProvider.panels.get(key) ?? new Set<vscode.WebviewPanel>()
    forDoc.add(webviewPanel)
    TokenEditorProvider.panels.set(key, forDoc)
    let disposed = false
    webviewPanel.onDidDispose(() => {
      disposed = true
      forDoc.delete(webviewPanel)
      if (forDoc.size === 0) {
        TokenEditorProvider.panels.delete(key)
        TokenEditorProvider.scopes.delete(key)
      }
    })

    // A model push awaits the workspace index, so it can finish after its
    // panel has closed, and reading `webview` on a disposed panel throws.
    const post = (message: HostToWebview) => {
      if (!disposed) void webviewPanel.webview.postMessage(message)
    }

    // The panel's last `setDeprecated` write done with (`State.wrote`).
    let wrote = 0
    // How many edits of a value, in any mode, a description or a type are done
    // with (`State.edited`).
    let edited = 0
    const pushModel = async (type: "init" | "update") => {
      try {
        const external = await externalIndexFor(document.uri)
        const model = parseTokens(document.getText())
        const read = { wrote, edited } // with the text, before anything is awaited
        const scope = localScopeFor(document.uri)
        const tokens = resolveAliases(model, external, scope)
        const validation = validate(model, external, scope)
        post({
          type,
          uri: key,
          model,
          validation,
          externalTokens: [...external.values()],
          ...read,
          settings: editorSettings(document.uri),
          scope: TokenEditorProvider.scopes.get(key)?.path ?? [],
          selected: type === "init" ? takeSelection(key) : undefined,
          columnWidths: this.context.globalState.get<ColumnWidths>(
            TokenEditorProvider.columnWidthsKey,
            {},
          ),
          modes:
            (await modesFor(document))?.modes ??
            inlineModesOf(tokens, scopedLookup(tokens, external, scope)),
        })
      } catch (err) {
        post({ type: "error", message: String(err) })
      }
    }

    // Settings feed defaults and conversions in the webview, so re-send on change.
    const configSub = vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration("tokenAtlas", document.uri))
        void pushModel("update")
    })
    webviewPanel.onDidDispose(() => configSub.dispose())

    // Re-render when this document or any other token or resolver file
    // changes, and when the active set does: each invalidates the index.
    const changeSub = onDidInvalidateWorkspaceIndex(
      () => void pushModel("update"),
    )
    webviewPanel.onDidDispose(() => changeSub.dispose())

    // Intents mutate the document and compute edits from its current text,
    // so they must run one at a time: a second intent must not be dispatched
    // until the first's applyEdit has resolved.
    let queue: Promise<void> = Promise.resolve()
    const receive = (msg: WebviewToHost) =>
      (queue = queue
        .then(() => handle(msg))
        .catch(err => {
          // A refused name, or a change that failed, leaves things as they were:
          // say why, and keep the editor on what holds.
          void vscode.window.showErrorMessage(
            err instanceof RefusedEditError ? err.message : String(err),
          )
          return pushModel("update")
        }))
    webviewPanel.webview.onDidReceiveMessage(receive)
    const queues = TokenEditorProvider.receivers.get(key) ?? []
    queues.push(receive)
    TokenEditorProvider.receivers.set(key, queues)
    webviewPanel.onDidDispose(() => {
      // Only its own entry: another editor on the same document keeps its own.
      const left = TokenEditorProvider.receivers
        .get(key)!
        .filter(r => r !== receive)
      if (left.length) TokenEditorProvider.receivers.set(key, left)
      else TokenEditorProvider.receivers.delete(key)
    })

    /** Makes an edit for a panel, or a table cell, that goes by it before the
     *  file has it. Refused, or with nothing to change, it may be followed by
     *  no update, so it gets one of its own. */
    const writeAs = async (write: () => Promise<boolean>, done: () => void) => {
      let written = false
      try {
        written = await write()
      } finally {
        done()
      }
      if (!written) await pushModel("update")
    }

    /** `writeAs` for the node at `path`, or for several with none. */
    const writeField = (
      path: string[] | undefined,
      edits: () => Edit[] | Promise<Edit[]>,
      done: () => void,
    ) =>
      writeAs(
        async () =>
          (!path || (await this.materialize(document, path))) &&
          (await this.applyEdits(document, await edits())),
        done,
      )

    /** Writes the value a token has in another mode; false when nothing was. */
    const writeMode = async ({
      context,
      path,
      value,
    }: Extract<WebviewToHost, { type: "setModeValue" }>): Promise<boolean> => {
      const found = await modesFor(document)
      if (!found) {
        // The columns pushModel shows: inherited tokens' modes included.
        const tokens = await resolvedTokens(document)
        return (
          modeNames(tokens.values()).includes(context) &&
          (await this.materialize(document, path)) &&
          (await this.applyEdits(
            document,
            computeModeEdits(document.getText(), path, context, value),
          ))
        )
      }
      const file = found.modes.values[context]?.[path.join(".")]?.file
      if (!file) return false
      const dir = vscode.Uri.joinPath(vscode.Uri.parse(found.resolver), "..")
      const target = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(dir, file),
      )
      const token = (await resolvedTokens(document)).get(path.join("."))
      const external = await externalIndexFor(target.uri)
      return this.applyEdits(
        target,
        valueEdits(
          target.getText(),
          external,
          path,
          value,
          token?.resolvedType ??
            typeInModes(found.modes.values, context, path.join(".")),
        ),
      )
    }

    const handle = async (msg: WebviewToHost): Promise<void> => {
      switch (msg.type) {
        case "ready":
          wrote = edited = 0 // a page that loads again counts from the start
          await pushModel("init")
          break
        case "setValue":
          await writeField(
            msg.path,
            async () => {
              const key = msg.path.join(".")
              const text = document.getText()
              // Only a reference can take the token's type with it.
              if (!indexTokens(parseTokens(text)).get(key)?.isAlias)
                return computeSetEdits(text, msg.path, "$value", msg.value)
              const token = (await resolvedTokens(document)).get(key)
              const external = await externalIndexFor(document.uri)
              return valueEdits(
                document.getText(),
                external,
                msg.path,
                msg.value,
                token?.resolvedType,
              )
            },
            () => edited++,
          )
          break
        case "setDescription":
          await writeField(
            msg.path,
            () =>
              computeSetEdits(
                document.getText(),
                msg.path,
                "$description",
                msg.description.length ? msg.description : undefined,
              ),
            () => edited++,
          )
          break
        case "setType":
          await writeField(
            msg.path,
            () => combineEdits(document.getText(), typeSteps(msg)),
            () => edited++,
          )
          break
        case "setDeprecated":
          await writeField(
            msg.path,
            () =>
              msg.deprecated === undefined || msg.deprecated === false
                ? computeSetEdits(
                    document.getText(),
                    msg.path,
                    "$deprecated",
                    msg.deprecated,
                  )
                : computeDeprecateEdits(
                    document.getText(),
                    msg.path,
                    typeof msg.deprecated === "string" ? msg.deprecated : "",
                    msg.replacement,
                  ),
            () => (wrote = msg.write ?? wrote),
          )
          break
        case "addToken":
          await this.applyEdits(
            document,
            computeAddEdits(document.getText(), msg.parentPath, msg.name, {
              $value: 0,
            }),
          )
          break
        case "addGroup":
          await this.applyEdits(
            document,
            computeAddEdits(document.getText(), msg.parentPath, msg.name, {}),
          )
          break
        case "deleteNode":
          // A deprecated token still in use says how many uses remain first;
          // with the deprecation workflow on, so does any other.
          if (!(await mayDelete(document, msg.path))) break
          // The right-click menu deletes from here, not from the panel; a
          // delete that changed nothing leaves the panel on the node.
          if (
            await this.applyEdits(
              document,
              computeDeleteEdits(document.getText(), msg.path),
            )
          )
            post({ type: "deleted", path: msg.path })
          break
        case "setTypes":
          await writeField(
            undefined,
            () => {
              const text = document.getText()
              return combineEdits(
                text,
                inFile(text, msg.changes).flatMap(typeSteps),
              )
            },
            () => edited++,
          )
          break
        case "deprecateNodes":
          await deprecateAll(document, msg.paths)
          break
        case "deleteNodes": {
          if (!(await mayDeleteAll(document, msg.paths))) break
          const text = document.getText()
          const going = inFile(
            text,
            msg.paths.map(path => ({ path })),
          )
          const steps = going.map(
            ({ path }) =>
              (was: string) =>
                computeDeleteEdits(was, path),
          )
          if (await this.applyEdits(document, combineEdits(text, steps)))
            for (const { path } of going) post({ type: "deleted", path })
          break
        }
        case "renameNode":
          // Key + every reference to it, in this file and across the workspace,
          // keeping the old name as an alias when the workflow is on.
          if (await applyRename(document, msg.path, msg.newName))
            post({ type: "renamed", path: msg.path, newName: msg.newName })
          // The panel closed as it asked, and waits to hear.
          else await pushModel("update")
          break
        case "moveNode":
          await this.applyEdits(
            document,
            this.computeMoveEdits(document.getText(), msg.path, msg.direction),
          )
          break
        case "reorderNodes":
          await this.applyEdits(
            document,
            computeReorderEdits(document.getText(), msg.parentPath, msg.order),
          )
          break
        case "setScope":
          // The webview owns this change; storing it keeps the next `update`
          // from replaying a stale scope over it.
          TokenEditorProvider.scopes.set(key, { path: msg.path })
          break
        case "setColumnWidths":
          await this.context.globalState.update(
            TokenEditorProvider.columnWidthsKey,
            msg.widths,
          )
          break
        case "setMode": {
          // A scan that a rename overtakes has the old names, and only the
          // reads that waited for it get those, so it is waited for first.
          await findResolverFiles()
          const found = await modesFor(document)
          if (!found) break
          await vscode.commands.executeCommand("tokenAtlas.chooseActiveSet", {
            resolver: found.resolver,
            input: { [found.modes.modifier]: msg.context },
            keepOthers: true,
          })
          break
        }
        case "setModeValue":
          await writeAs(
            () => writeMode(msg),
            () => edited++,
          )
          break
        case "setModeView": {
          // Where a value already decides it: a workspace value beats a user
          // one. Window-scoped, so no folder can hold its own.
          const config = vscode.workspace.getConfiguration("tokenAtlas")
          await config.update(
            "modeView",
            msg.view,
            config.inspect("modeView")?.workspaceValue !== undefined
              ? vscode.ConfigurationTarget.Workspace
              : vscode.ConfigurationTarget.Global,
          )
          break
        }
        case "openAsText":
          TokenEditorProvider.textPreferred.add(key)
          await vscode.commands.executeCommand(
            "vscode.openWith",
            document.uri,
            "default",
          )
          // Swap, don't duplicate: without this the file is left open twice,
          // once per editor.
          webviewPanel.dispose()
          break
        case "openReference": {
          // A Referenced by entry (#83): a token in another token file
          // opens there in the Token Editor on it, through the Tokens panel's
          // reveal helper (which also folds a clean text tab on that file into
          // it); a use in code opens as text at the use. Caught here, not by
          // the queue, to name the file that moved or will not open.
          const { reference } = msg
          const target = vscode.Uri.parse(reference.uri)
          try {
            if (reference.path) {
              if (!TokenEditorProvider.isOpen(target))
                await openInVisualEditor(target)
              TokenEditorProvider.scopeTo(
                target,
                reference.path.slice(0, -1),
                reference.path,
              )
            } else {
              const at = new vscode.Position(
                reference.line - 1,
                reference.character,
              )
              await vscode.window.showTextDocument(
                await vscode.workspace.openTextDocument(target),
                { selection: new vscode.Range(at, at) },
              )
            }
          } catch (err) {
            void vscode.window.showErrorMessage(
              `Could not open ${reference.file}: ${err instanceof Error ? err.message : String(err)}`,
            )
          }
          break
        }
      }
    }
  }

  /**
   * A token a group has through `$extends` has no key in the text. Its first
   * edit writes an override in the extending group — the inherited `$value`
   * and its modes, copied as written — so the edit lands on a token of the
   * group's own, as typing the override by hand would (DTCG §6.4.3: local
   * wins, whole). Copied as one edit, so one VS Code refuses copies nothing:
   * false then, and the edit it was for must not be made.
   */
  private async materialize(
    document: vscode.TextDocument,
    nodePath: string[],
  ): Promise<boolean> {
    const model = parseTokens(document.getText())
    const token = resolveAliases(
      model,
      await externalIndexFor(document.uri),
    ).get(nodePath.join("."))
    if (!token?.inheritedFrom) return true
    return this.applyEdits(
      document,
      combineEdits(document.getText(), [
        was => computeSetEdits(was, nodePath, "$value", token.value),
        ...inlineModes(token).map(
          ({ mode, value }) =>
            (was: string) =>
              computeModeEdits(was, nodePath, mode, value),
        ),
      ]),
    )
  }

  /** Compute a sibling-swap for move up/down based on document order. */
  private computeMoveEdits(
    text: string,
    path: string[],
    direction: "up" | "down",
  ): Edit[] {
    const model = parseTokens(text)
    const parentPath = path.slice(0, -1)
    const parent = findGroup(model.root, parentPath)
    if (!parent) return []
    const names = parent.children.map(c => c.name)
    const index = names.indexOf(path[path.length - 1])
    const neighbor = direction === "up" ? index - 1 : index + 1
    if (index < 0 || neighbor < 0 || neighbor >= names.length) return []
    return computeSwapEdits(text, parentPath, names[index], names[neighbor])
  }

  /** Translate core edits into a ranged WorkspaceEdit (good undo + clean
   *  diffs). Returns whether the document changed. */
  private async applyEdits(
    document: vscode.TextDocument,
    edits: Edit[],
  ): Promise<boolean> {
    if (edits.length === 0) return false
    const workspaceEdit = new vscode.WorkspaceEdit()
    for (const edit of edits) {
      const start = document.positionAt(edit.offset)
      const end = document.positionAt(edit.offset + edit.length)
      workspaceEdit.replace(
        document.uri,
        new vscode.Range(start, end),
        edit.content,
      )
    }
    return vscode.workspace.applyEdit(workspaceEdit)
  }

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"),
    )
    const nonce = makeNonce()
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
      `font-src ${webview.cspSource}`,
    ].join("; ")

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Token Atlas</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`
  }
}

/** Shown in place of the editor for a file that holds no tokens. */
function notTokensHtml(webview: vscode.Webview): string {
  const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'`
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <title>Token Atlas</title>
</head>
<body style="font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 2rem;">
  <p>This file has no design tokens, so the Token Editor has nothing to show.</p>
  <p><a href="command:workbench.action.reopenTextEditor">Reopen in Text Editor</a></p>
</body>
</html>`
}

/**
 * The modes of `document` when a resolver modifier lists it as one of its
 * contexts' last file, with that resolver's URI. Undefined for any other file,
 * a component tier included.
 */
async function modesFor(
  document: vscode.TextDocument,
): Promise<{ resolver: string; modes: Modes } | undefined> {
  for (const { uri, text } of await findResolverFiles()) {
    const { resolver } = parseResolver(text)
    if (!resolver) continue
    const dir = vscode.Uri.joinPath(uri, "..")
    const found = modeOf(
      resolver,
      path.posix.relative(dir.path, document.uri.path),
    )
    if (!found) continue
    const files = [...(await findTokenFiles()), ...(await findPackageFiles())]
    const packages = await findPackageTokens()
    const read = (file: string) => {
      if (!file) return text
      const key = vscode.Uri.joinPath(dir, file).toString()
      return files.find(f => f.uri.toString() === key)?.text
    }
    const keys = [...indexTokens(parseTokens(document.getText())).keys()]
    const { modifier, context } = found
    const chosen = activeResolution()
    const ours = chosen?.resolver === uri.toString()
    const input = (ours && chosen.input) || {}
    const picked = ours ? (input[modifier.name] ?? modifier.default) : undefined
    const contexts = [...modifier.contexts.keys()]
    // Another mode's cells are read-only when their file is an installed
    // package's, which the next install writes over.
    const cellsOf = (c: string) => {
      const cells = contextValues(
        resolver,
        modifier,
        c,
        read,
        keys,
        input,
        packages,
      )
      for (const cell of c === context ? [] : Object.values(cells))
        if (cell.file && isInstalled(vscode.Uri.joinPath(dir, cell.file).path))
          cell.file = cell.follows = undefined
      return cells
    }
    return {
      resolver: uri.toString(),
      modes: {
        modifier: modifier.name,
        contexts,
        own: context,
        active:
          picked !== undefined && modifier.contexts.has(picked)
            ? picked
            : context,
        values: Object.fromEntries(contexts.map(c => [c, cellsOf(c)])),
      },
    }
  }
  return undefined
}

/** The modes the document's own tokens write, when any does: `$value` first,
 *  then each mode. A file a resolver lists as a mode has that instead. */
function inlineModesOf(
  tokens: Map<string, TokenNode>,
  lookup: Lookup,
): Modes | undefined {
  const values = inlineModeValues(tokens, lookup)
  const names = Object.keys(values)
  return names.length
    ? {
        inline: true,
        modifier: "mode",
        contexts: [VALUE, ...names],
        own: VALUE,
        active: VALUE,
        values,
      }
    : undefined
}

/** A pending selection is for the first render only; later updates must not
 *  re-open a panel the user has closed. */
function takeSelection(key: string): string[] | undefined {
  const entry = TokenEditorProvider["scopes"].get(key)
  if (!entry?.select) return undefined
  TokenEditorProvider["scopes"].set(key, { path: entry.path })
  return entry.select
}

function findGroup(root: GroupNode, path: string[]): GroupNode | undefined {
  let current: GroupNode = root
  for (const segment of path) {
    const next = current.children.find(
      (c): c is GroupNode => c.kind === "group" && c.name === segment,
    )
    if (!next) return undefined
    current = next
  }
  return current
}

function makeNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  let text = ""
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return text
}

/** The bulk edits' targets that are tokens of `text`: not one that has gone
 *  since the click, nor one a group inherits (#177). */
function inFile<T extends { path: string[] }>(text: string, targets: T[]): T[] {
  const tokens = indexTokens(parseTokens(text))
  return targets.filter(({ path }) => tokens.has(path.join(".")))
}

/** `document`'s tokens, inherited ones included, resolved in the workspace. */
const resolvedTokens = async (document: vscode.TextDocument) =>
  resolveAliases(
    parseTokens(document.getText()),
    await externalIndexFor(document.uri),
    localScopeFor(document.uri),
  )

/** The edits that write a token's value in `text`, the open file or a mode's.
 *  The first one there, or one in place of a reference, would have only the
 *  type the file gives it, so it brings `type`: the token's in the open file,
 *  or in another mode when it has none there. */
function valueEdits(
  text: string,
  external: Map<string, TokenNode>,
  path: string[],
  value: unknown,
  type: TokenType | undefined,
): Edit[] {
  const key = path.join(".")
  const edits = computeSetEdits(text, path, "$value", value)
  const was = indexTokens(parseTokens(text)).get(key)
  if (!type || (was && !was.isAlias)) return edits
  const token = resolveAliases(
    parseTokens(applyEdits(text, edits)),
    external,
  ).get(key)
  // Not there in a file that does not parse, which may well give it a type.
  if (!token || token.isAlias || token.type === type) return edits
  if (token.type && !token.typeIsInherited) return edits
  return combineEdits(
    text,
    typeSteps({ path, tokenType: type, starterValue: value }),
  )
}

/** A type change as edits to make in turn: `$type`, then a starting value. */
const typeSteps = ({ path, tokenType, starterValue }: TypeChange) => [
  (text: string) => computeSetEdits(text, path, "$type", tokenType),
  ...(starterValue === undefined
    ? []
    : [(text: string) => computeSetEdits(text, path, "$value", starterValue)]),
]

/** Resource-scoped settings for the visual editor. Defaults here must match
 *  `contributes.configuration` in package.json. */
function editorSettings(uri: vscode.Uri): EditorSettings {
  const cfg = vscode.workspace.getConfiguration("tokenAtlas", uri)
  const space = cfg.get<string>("defaultColorSpace") ?? "srgb"
  return {
    rootFontSize: cfg.get<number>("rootFontSize") ?? 16,
    // `get()` hands back a hand-typed "p3" unchecked.
    defaultColorSpace: COLOR_SPACES.find(s => s === space) ?? "srgb",
    defaultDimensionUnit: cfg.get<"px" | "rem">("defaultDimensionUnit") ?? "px",
    contrastTarget: cfg.get<ContrastTarget>("contrastTarget") ?? "AA",
    modeView: cfg.get<ModeView>("modeView") ?? "sideBySide",
    deprecationWorkflow: deprecationWorkflow(),
  }
}
