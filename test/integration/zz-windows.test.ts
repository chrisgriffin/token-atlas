/** One-off: what Windows paths do to the extension. Prints; asserts nothing. */
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import * as vscode from "vscode"

const root = vscode.workspace.workspaceFolders![0].uri
const at = (n: string) => vscode.Uri.joinPath(root, n)
const say = (what: string, got: unknown) => console.log(`PROBE ${what}: ${JSON.stringify(got)}`)
const flipCase = (s: string) => s.replace(/[a-z]/gi, c => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
const flipDrive = (p: string) => (p[1] === ":" ? flipCase(p[0]) + p.slice(1) : p)
const above = join(root.fsPath, "..", "node_modules")
const names = async (q: string) =>
  ((await vscode.commands.executeCommand<vscode.SymbolInformation[]>("vscode.executeWorkspaceSymbolProvider", q)) ?? []).filter(s => s.name === q).map(s => s.location.uri.toString())
const poll = async (q: string) => { for (let i = 0; i < 40; i++) { const n = await names(q); if (n.length) return n; await new Promise(r => setTimeout(r, 250)) } return [] }
const files = ["win-src.json", "win-user.json", "win-bom.json", "win-bom-user.json", "win.css", "win-pkg.json", "win-case.resolver.json"]

describe("windows probe", () => {
  before(() => {
    writeFileSync(at("win-src.json").fsPath, `{ "winp": { "$type": "color", "ink": { "$value": "#000000" }, "own": { "$value": "{winp.ink}" } } }\r\n`)
    writeFileSync(at("win-user.json").fsPath, `{ "winu": { "a": { "$value": "{winp.ink}" } } }\r\n`)
    writeFileSync(at("win-bom.json").fsPath, `\uFEFF{ "winbom": { "x": { "$type": "number", "$value": 1 } } }\r\n`)
    writeFileSync(at("win-bom-user.json").fsPath, `{ "winbomu": { "a": { "$value": "{winbom.x}" } } }\r\n`)
    writeFileSync(at("win.css").fsPath, `\uFEFF.a { color: var(--winp-ink); }\r\n`)
  })
  after(async () => {
    await vscode.workspace.getConfiguration("tokenAtlas").update("packages", undefined, vscode.ConfigurationTarget.Global)
    await vscode.commands.executeCommand("workbench.action.closeAllEditors")
    for (const f of files) rmSync(at(f).fsPath, { force: true })
    rmSync(above, { recursive: true, force: true })
  })
  it("probes", async () => {
    say("workspace", [root.toString(), root.path, root.fsPath])
    say("joinPath above the drive", vscode.Uri.joinPath(vscode.Uri.file(process.platform === "win32" ? "C:\\" : "/"), "..").toString())
    say("indexed", await poll("winp.ink"))
    say("indexed with a byte order mark", await names("winbom.x"))
    const bomUser = await vscode.workspace.openTextDocument(at("win-bom-user.json"))
    await vscode.window.showTextDocument(bomUser); await new Promise(r => setTimeout(r, 1500))
    say("reference into the marked file", vscode.languages.getDiagnostics(bomUser.uri).map(d => d.message))
    for (const [what, path] of [["as is", at("win-src.json").fsPath], ["other drive case", flipDrive(at("win-src.json").fsPath)], ["other name case", at("WIN-SRC.json").fsPath]] as const) {
      if (!existsSync(path)) { say(what, "no such file here"); continue }
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path))
      const pos = doc.positionAt(doc.getText().indexOf('"ink"') + 2)
      const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>("vscode.executeDocumentRenameProvider", doc.uri, pos, "text").then(e => e, (e: Error) => e.message as never)
      say(`rename, opened ${what}`, typeof edit === "string" ? edit : edit?.entries().map(([u, e]) => [u.toString().split("/").pop(), e.length]))
      const refs = await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeReferenceProvider", doc.uri, pos)
      say(`references, opened ${what}`, refs.map(l => l.uri.toString().split("/").pop()))
      say(`document uri, opened ${what}`, doc.uri.toString())
    }
    mkdirSync(join(above, "@acme/win/dist"), { recursive: true })
    writeFileSync(join(above, "@acme/win/dist/t.json"), `{ "winpkg": { "x": { "$type": "number", "$value": 1 } } }`)
    writeFileSync(join(above, ".package-lock.json"), "{}")
    await vscode.workspace.getConfiguration("tokenAtlas").update("packages", ["@acme/win"], vscode.ConfigurationTarget.Global)
    say("package above the workspace", await poll("winpkg.x"))
    writeFileSync(at("win-case.resolver.json").fsPath, JSON.stringify({ version: "2025.10", resolutionOrder: [{ type: "set", name: "a", sources: [{ $ref: "Win-Src.json" }] }] }))
    const resolver = await vscode.workspace.openTextDocument(at("win-case.resolver.json"))
    await vscode.window.showTextDocument(resolver); await new Promise(r => setTimeout(r, 1500))
    say("resolver naming a file in another case", vscode.languages.getDiagnostics(resolver.uri).map(d => d.message))
  }).timeout(120_000)
})
