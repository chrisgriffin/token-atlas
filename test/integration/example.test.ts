/**
 * The first-run guide's practice file in a real VS Code (#174): the command
 * the guide runs opens a copy outside the workspace, F2 there leaves the
 * workspace alone, and the last step shows the same copy as the table in the
 * pane it is already in.
 */
import * as assert from "node:assert/strict"
import { rmSync, writeFileSync } from "node:fs"
import * as vscode from "vscode"

const workspace = vscode.workspace.workspaceFolders![0].uri
// Uses the same names as the example, in a token file and in code.
const FIXTURES = {
  "example-user.json": `{ "mine": { "$value": "{semantic.color.action}" } }\n`,
  "example-user.css": `.a { color: var(--semantic-color-action); }\n`,
}
const at = (name: string) => vscode.Uri.joinPath(workspace, name)

describe("the first-run guide's example", () => {
  before(() => {
    for (const [name, text] of Object.entries(FIXTURES))
      writeFileSync(at(name).fsPath, text)
  })
  after(async () => {
    await vscode.commands.executeCommand(
      "workbench.action.revertAndCloseActiveEditor",
    )
    await vscode.commands.executeCommand("workbench.action.closeAllEditors")
    for (const name of Object.keys(FIXTURES)) rmSync(at(name).fsPath)
  })

  it("opens a copy outside the workspace, renames in it alone, and shows it as a table", async () => {
    await vscode.commands.executeCommand("tokenAtlas.openExample")
    const editor = vscode.window.activeTextEditor!
    const { document } = editor
    assert.ok(document.uri.path.endsWith("/example.tokens.json"))
    assert.equal(vscode.workspace.getWorkspaceFolder(document.uri), undefined)
    const word = document.getWordRangeAtPosition(editor.selection.active)
    assert.match(document.getText(word), /action/)

    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
      "vscode.executeDocumentRenameProvider",
      document.uri,
      editor.selection.active,
      "cta",
    )
    assert.deepEqual(
      edit.entries().map(([uri]) => uri.toString()),
      [document.uri.toString()],
    )
    assert.ok(await vscode.workspace.applyEdit(edit))
    assert.ok(document.getText().includes('"{semantic.color.cta}"'))

    // Focus elsewhere, as it is on the guide when the last step is clicked.
    await vscode.window.showTextDocument(at("example-user.css"), {
      viewColumn: vscode.ViewColumn.Two,
    })
    await vscode.commands.executeCommand("tokenAtlas.openExample", "table")
    const [first] = vscode.window.tabGroups.all
    const { input } = first.activeTab!
    assert.ok(input instanceof vscode.TabInputCustom)
    assert.equal(input.uri.toString(), document.uri.toString())
  })
})
