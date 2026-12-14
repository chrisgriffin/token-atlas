/**
 * "New Token File" (`src/host/newTokenFile.ts`): ask for a name, write an
 * empty `<name>.tokens.json`, open it in the Token Editor; never overwrite.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerNewTokenFile } from "../../src/host/newTokenFile"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"

let openWith: Array<unknown[]>
beforeEach(() => {
  stub.reset()
  openWith = []
  const execute = stub.commands.executeCommand
  vi.spyOn(stub.commands, "executeCommand").mockImplementation(
    async (id: string, ...args: unknown[]) => {
      if (id === "vscode.openWith") {
        openWith.push(args)
        return undefined
      }
      return execute(id, ...args)
    },
  )
  const subscriptions: unknown[] = []
  registerNewTokenFile({ subscriptions } as never)
  expect(subscriptions).toHaveLength(1)
})

afterEach(() => vi.restoreAllMocks())

const run = (name?: unknown) =>
  stub.commands.executeCommand("tokenAtlas.newTokenFile", name) as Promise<
    stub.Uri | undefined
  >

type InputOptions = {
  value: string
  validateInput(value: string): Promise<string | undefined>
}

describe("in the only workspace folder", () => {
  it("asks for a name, writes an empty file and opens it visually", async () => {
    stub.prompts.inputAnswer = "brand"
    const uri = await run()
    expect(uri?.path).toBe("/ws/brand.tokens.json")
    expect(stub.disk.get("/ws/brand.tokens.json")).toBe("{}\n")
    expect(openWith).toEqual([[uri, TokenEditorProvider.viewType]])
    const options = stub.prompts.inputBoxes[0] as InputOptions
    expect(options.value).toBe("tokens")
  })

  it("checks the name as it is typed", async () => {
    stub.disk.set("/ws/taken.tokens.json", "{}")
    await run()
    const { validateInput } = stub.prompts.inputBoxes[0] as InputOptions
    expect(await validateInput("")).toBe("Enter a name for the token file.")
    expect(await validateInput("taken")).toBe(
      "taken.tokens.json already exists.",
    )
    expect(await validateInput("fresh")).toBeUndefined()
  })

  it("does nothing when the prompt is cancelled", async () => {
    expect(await run()).toBeUndefined()
    expect(openWith).toEqual([])
  })

  it("takes a name from the command's argument, skipping the prompt", async () => {
    const uri = await run("colors")
    expect(uri?.path).toBe("/ws/colors.tokens.json")
    expect(stub.prompts.inputBoxes).toEqual([])
  })

  it("ignores an argument that is not a name", async () => {
    stub.prompts.inputAnswer = "x"
    expect((await run(42))?.path).toBe("/ws/x.tokens.json")
  })

  it("refuses an invalid name", async () => {
    expect(await run("a/b")).toBeUndefined()
    expect(stub.shown).toEqual([
      "A file name can't contain / \\ : * ? \" < > | or control characters.",
    ])
  })

  it("never overwrites a file that exists by write time", async () => {
    stub.disk.set("/ws/colors.tokens.json", '{"keep":1}')
    expect(await run("colors")).toBeUndefined()
    expect(stub.disk.get("/ws/colors.tokens.json")).toBe('{"keep":1}')
    expect(stub.shown).toEqual([
      "colors.tokens.json already exists; nothing was overwritten.",
    ])
  })
})

describe("with several workspace folders", () => {
  beforeEach(() => {
    stub.workspace.workspaceFolders = [
      { uri: stub.Uri.file("/ws"), name: "ws", index: 0 },
      { uri: stub.Uri.file("/other"), name: "other", index: 1 },
    ]
  })

  it("creates the file in the folder picked", async () => {
    const pick = vi
      .spyOn(stub.window, "showWorkspaceFolderPick")
      .mockResolvedValue({ uri: stub.Uri.file("/other") })
    expect((await run("t"))?.path).toBe("/other/t.tokens.json")
    expect(pick).toHaveBeenCalledWith({
      placeHolder: "Create the token file in which folder?",
    })
  })

  it("does nothing when no folder is picked", async () => {
    expect(await run("t")).toBeUndefined()
    expect(stub.disk.size).toBe(0)
  })
})

describe("with no workspace folder", () => {
  beforeEach(() => {
    stub.workspace.workspaceFolders = undefined
  })

  it("asks where to save, then names the file the token way", async () => {
    const save = vi
      .spyOn(stub.window, "showSaveDialog")
      .mockResolvedValue(stub.Uri.file("/home/brand"))
    expect((await run())?.path).toBe("/home/brand.tokens.json")
    expect(stub.disk.get("/home/brand.tokens.json")).toBe("{}\n")
    expect(save.mock.calls[0][0]).toEqual({
      defaultUri: stub.Uri.file("tokens.tokens.json"),
      filters: { "Design tokens": ["tokens.json"] },
      saveLabel: "Create",
    })
  })

  it("suggests the name it was given, or the default for a bad one", async () => {
    const save = vi.spyOn(stub.window, "showSaveDialog")
    await run("brand")
    await run("con")
    expect(
      save.mock.calls.map(
        c => (c[0] as { defaultUri: stub.Uri }).defaultUri.path,
      ),
    ).toEqual(["brand.tokens.json", "tokens.tokens.json"])
  })

  it("does nothing when the dialog is cancelled", async () => {
    expect(await run()).toBeUndefined()
  })

  it("refuses a name the dialog let through", async () => {
    vi.spyOn(stub.window, "showSaveDialog").mockResolvedValue(
      stub.Uri.file("/home/con.json"),
    )
    expect(await run()).toBeUndefined()
    expect(stub.shown).toEqual([
      '"con" is a name Windows reserves for a device.',
    ])
  })

  it("does not replace a file the dialog offered to replace", async () => {
    stub.disk.set("/home/a.tokens.json", "{}")
    vi.spyOn(stub.window, "showSaveDialog").mockResolvedValue(
      stub.Uri.file("/home/a.tokens.json"),
    )
    expect(await run()).toBeUndefined()
    expect(stub.shown).toEqual([
      "/home/a.tokens.json already exists; nothing was overwritten.",
    ])
  })
})
