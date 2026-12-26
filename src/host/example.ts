/**
 * The first-run guide's practice file. The guide's steps are
 * `contributes.walkthroughs` in package.json; this opens the file they work
 * on: a copy of an example the package ships, kept in the extension's own
 * storage, so trying a rename never touches the workspace (`reachOf`).
 */
import * as vscode from "vscode"
import { tokenReferenceAtOffset } from "../core"
import { openInVisualEditor } from "./defaultEditor"
import { exists } from "./newTokenFile"
import { TokenEditorProvider } from "./tokenEditorProvider"
import { keyRange } from "./workspaceIndex"

const EXAMPLE = "examples/02-tiered/tokens.json"
const COPY = "example.tokens.json"
/** The token the guide says to rename, with the reference it says to hover as its value. */
const TOKEN = ["semantic", "color", "action"]

const copyIn = (context: vscode.ExtensionContext) =>
  vscode.Uri.joinPath(context.globalStorageUri, COPY)

const shipped = (context: vscode.ExtensionContext) =>
  vscode.workspace.fs.readFile(
    vscode.Uri.joinPath(context.extensionUri, EXAMPLE),
  )

/**
 * The editor group the example can be seen in, or could be behind another
 * file. The guide's `toSide:` links open beside it only while its own pane is
 * wide, which it is not once the window is split, so without this the table
 * would open on top of the guide. A group showing the guide is never the one:
 * VS Code gives its page no `input`.
 */
function groupOf(uri: vscode.Uri): vscode.TabGroup | undefined {
  return vscode.window.tabGroups.all.find(
    ({ activeTab, tabs }) =>
      activeTab?.input !== undefined &&
      tabs.some(
        ({ input }) =>
          (input instanceof vscode.TabInputText ||
            input instanceof vscode.TabInputCustom) &&
          input.uri.toString() === uri.toString(),
      ),
  )
}

/** Open the example as text with the cursor on TOKEN, or as the table. */
async function openExample(
  context: vscode.ExtensionContext,
  view?: unknown,
): Promise<void> {
  const uri = copyIn(context)
  // Read and written, not copied: a copy keeps the mode of an install the
  // user may only read. Never overwritten: the user's changes stay.
  if (!(await exists(uri)))
    await vscode.workspace.fs.writeFile(uri, await shipped(context))
  const group = groupOf(uri)
  if (view === "table") return openInVisualEditor(uri, group)
  // Whatever tokenAtlas.defaultEditor says: hover and F2 are the text editor's.
  TokenEditorProvider.preferText(uri)
  const document = await vscode.workspace.openTextDocument(uri)
  if (!keyRange(document, TOKEN)) void offerFreshCopy(context, document)
  await show(document, group?.viewColumn)
}

async function show(
  document: vscode.TextDocument,
  viewColumn?: vscode.ViewColumn,
): Promise<void> {
  const cursor = keyRange(document, TOKEN)?.start.translate(0, 1)
  await vscode.window.showTextDocument(document, {
    selection: cursor && new vscode.Range(cursor, cursor),
    preview: false,
    viewColumn,
  })
}

const START_OVER = "Start Over"

/** The token the guide names is gone, as after its rename step: offer the file as it shipped, as one edit to undo. */
async function offerFreshCopy(
  context: vscode.ExtensionContext,
  document: vscode.TextDocument,
): Promise<void> {
  const answer = await vscode.window.showInformationMessage(
    `This example no longer has the "${TOKEN.at(-1)}" token. Start over with a fresh copy?`,
    START_OVER,
  )
  if (answer !== START_OVER) return
  const edit = new vscode.WorkspaceEdit()
  edit.replace(
    document.uri,
    new vscode.Range(
      document.positionAt(0),
      document.positionAt(document.getText().length),
    ),
    Buffer.from(await shipped(context)).toString("utf8"),
  )
  if (await vscode.workspace.applyEdit(edit))
    await show(document, groupOf(document.uri)?.viewColumn)
}

/** Checks a step of the guide off: its `completionEvents` name this context key. */
const done = (step: "hovered" | "renamed") =>
  void vscode.commands.executeCommand(
    "setContext",
    `tokenAtlas.example.${step}`,
    true,
  )

export function registerExample(context: vscode.ExtensionContext): void {
  const copy = copyIn(context).toString()
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "tokenAtlas.openExample",
      (view?: unknown) => openExample(context, view),
    ),
    // Adds nothing to the card languageFeatures.ts shows; it only sees it asked for.
    vscode.languages.registerHoverProvider(
      { pattern: new vscode.RelativePattern(context.globalStorageUri, COPY) },
      {
        provideHover(document, position) {
          const offset = document.offsetAt(position)
          if (tokenReferenceAtOffset(document.getText(), offset))
            done("hovered")
          return undefined
        },
      },
    ),
    vscode.workspace.onDidChangeTextDocument(({ document }) => {
      if (document.uri.toString() !== copy) return
      // The references move whether or not the rename keeps the old name as an alias.
      if (!document.getText().includes(`{${TOKEN.join(".")}}`)) done("renamed")
    }),
  )
}
