/**
 * The first-run guide's practice file. The guide's steps are
 * `contributes.walkthroughs` in package.json; this opens the file they work
 * on: a copy of an example the package ships, kept in the extension's own
 * storage, so trying a rename never touches the workspace (`reachOf`).
 */
import * as vscode from "vscode"
import { openInVisualEditor } from "./defaultEditor"
import { exists } from "./newTokenFile"
import { TokenEditorProvider } from "./tokenEditorProvider"
import { keyRange } from "./workspaceIndex"

const EXAMPLE = "examples/02-tiered/tokens.json"
/** The token the guide says to rename, with the reference it says to hover as its value. */
const TOKEN = ["semantic", "color", "action"]

/** The practice copy, made the first time and never overwritten. */
async function practiceCopy(
  context: vscode.ExtensionContext,
): Promise<vscode.Uri> {
  const copy = vscode.Uri.joinPath(
    context.globalStorageUri,
    "example.tokens.json",
  )
  // Read and written, not copied: a copy keeps the mode of an install the
  // user may only read.
  if (!(await exists(copy)))
    await vscode.workspace.fs.writeFile(
      copy,
      await vscode.workspace.fs.readFile(
        vscode.Uri.joinPath(context.extensionUri, EXAMPLE),
      ),
    )
  return copy
}

/**
 * The editor group the example is already open in. The guide's `toSide:` links
 * open beside it only while its own pane is wide, which it is not once the
 * window is split, so without this the table would open on top of the guide.
 */
function groupOf(uri: vscode.Uri): vscode.TabGroup | undefined {
  return vscode.window.tabGroups.all.find(group =>
    group.tabs.some(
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
  const uri = await practiceCopy(context)
  const group = groupOf(uri)
  if (view === "table") return openInVisualEditor(uri, group)
  // Whatever tokenAtlas.defaultEditor says: hover and F2 are the text editor's.
  TokenEditorProvider.preferText(uri)
  const document = await vscode.workspace.openTextDocument(uri)
  const key = keyRange(document, TOKEN)
  const cursor = key?.start.translate(0, 1)
  await vscode.window.showTextDocument(document, {
    selection: cursor && new vscode.Range(cursor, cursor),
    preview: false,
    viewColumn: group?.viewColumn,
  })
}

export function registerExample(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "tokenAtlas.openExample",
      (view?: unknown) => openExample(context, view),
    ),
  )
}
