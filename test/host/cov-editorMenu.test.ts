/**
 * The visual editor's right-click menu (`editorMenu.ts`) against the stand-in
 * `vscode` module and the real Token Editor provider: Copy Reference, Show in
 * JSON, and each command run without a row, on a row whose key is gone, or
 * with no editor left to take it. Delete's prompts are pinned in
 * `editorMenu.test.ts`, Find All References' panel message in
 * `editor-references.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import {
  registerEditorMenu,
  setMenuDeletePrompt,
} from "../../src/host/editorMenu"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import { invalidateWorkspaceIndex } from "../../src/host/workspaceIndex"
import type { HostToWebview } from "../../src/shared/protocol"

const PATH = "/ws/colors.tokens.json"
const URI = stub.Uri.file(PATH).toString()
const TOKENS = JSON.stringify(
  {
    color: {
      $type: "color",
      ink: { $value: "#000000" },
      loose: { $value: "{nowhere}" },
    },
    untyped: { $value: "{nowhere}" },
    empty: {},
    "a.b": { c: { $type: "number", $value: 1 } },
  },
  null,
  2,
)

const context = {
  extensionUri: stub.Uri.file("/ext"),
  globalState: { get: <T>(_key: string, fallback: T) => fallback },
  subscriptions: [] as unknown[],
}

const closers: Array<() => void> = []
afterEach(() => closers.splice(0).forEach(close => close()))

/** Opens the Token Editor on the file; returns what the host posts to it. */
async function openEditor() {
  const { doc } = stub.openDocument(PATH, TOKENS)
  const posted: HostToWebview[] = []
  const disposers: Array<() => void> = []
  const panel = {
    webview: {
      options: {},
      html: "",
      cspSource: "",
      asWebviewUri: (uri: unknown) => uri,
      postMessage: async (msg: HostToWebview) => posted.push(msg),
      onDidReceiveMessage: () => ({ dispose: () => {} }),
    },
    onDidDispose: (listener: () => void) => {
      disposers.push(listener)
      return { dispose: () => {} }
    },
    reveal: () => {},
  }
  await new TokenEditorProvider(context as never).resolveCustomTextEditor(
    doc as never,
    panel as never,
  )
  closers.push(() => disposers.splice(0).forEach(d => d()))
  return { doc, posted }
}

const run = (id: string, ...args: unknown[]) =>
  stub.commands.executeCommand(`tokenAtlas.${id}`, ...args)
const row = (...path: string[]) => ({ uri: URI, path })
const NO_ROW = "Right-click a token or group in the Token Editor to use this."

beforeEach(() => {
  stub.reset()
  stub.disk.set(PATH, TOKENS)
  invalidateWorkspaceIndex()
  registerEditorMenu({ subscriptions: [] } as never)
})

describe("menu commands run without a row", () => {
  it("each says it needs a row and does nothing", async () => {
    expect(await run("copyReference")).toBeUndefined()
    expect(await run("findReferences", { uri: URI })).toEqual([])
    expect(await run("showInJson", "not a row")).toBeUndefined()
    expect(await run("renameNode")).toBeUndefined()
    expect(await run("deleteNode", null)).toBeUndefined()
    expect(stub.shown).toEqual(Array(5).fill(NO_ROW))
    expect(stub.clipboard.text).toBe("")
    expect(stub.textEditorsShown).toEqual([])
  })
})

describe("Copy Reference", () => {
  it("copies the row's {reference} and says so in the status bar", async () => {
    expect(await run("copyReference", row("color", "ink"))).toBe("{color.ink}")
    expect(stub.clipboard.text).toBe("{color.ink}")
    expect(stub.statusBarMessages).toEqual([
      { text: "Copied {color.ink}", hideAfter: 3000 },
    ])
  })
})

describe("Show in JSON", () => {
  it("opens the file beside the editor with the key selected, marked as wanting text", async () => {
    const preferText = vi.spyOn(TokenEditorProvider, "preferText")
    try {
      await run("showInJson", row("color", "ink"))
      expect(preferText).toHaveBeenCalledWith(stub.Uri.file(PATH))
    } finally {
      preferText.mockRestore()
    }
    const start = TOKENS.indexOf('"ink"')
    expect(stub.textEditorsShown).toEqual([
      {
        uri: stub.Uri.file(PATH),
        options: {
          viewColumn: stub.ViewColumn.Beside,
          selection: new stub.Range(
            new stub.Position(0, start),
            new stub.Position(0, start + '"ink"'.length),
          ),
        },
      },
    ])
  })

  it("does nothing for a row whose key is no longer in the file", async () => {
    expect(await run("showInJson", row("color", "gone"))).toBeUndefined()
    expect(stub.textEditorsShown).toEqual([])
    await run("showInJson", row("empty"))
    expect(stub.textEditorsShown).toHaveLength(1)
  })
})

describe("Find All References", () => {
  it("finds nothing for a row whose key is no longer in the file", async () => {
    expect(await run("findReferences", row("color", "gone"))).toEqual([])
  })

  it("treats no answer from the reference provider as none, and tells no closed editor", async () => {
    expect(await run("findReferences", row("color", "ink"))).toEqual([])
    expect(stub.shown).toEqual([
      'The Token Editor for this file was closed, so "color.ink" was not looked up.',
    ])
  })

  it("names an unresolved alias's own type, and none when it has none", async () => {
    const { posted } = await openEditor()
    const at = (needle: string) => new stub.Position(0, TOKENS.indexOf(needle))
    const found = [
      new stub.Location(
        stub.Uri.file(PATH),
        new stub.Range(at('"loose"'), at('"loose"')),
      ),
      new stub.Location(
        stub.Uri.file(PATH),
        new stub.Range(at('"untyped"'), at('"untyped"')),
      ),
      // A line past the end of the text: the offset clamps to its end.
      new stub.Location(
        stub.Uri.file(PATH),
        new stub.Range(new stub.Position(9999, 0), new stub.Position(9999, 0)),
      ),
    ]
    stub.commands.registerCommand(
      "vscode.executeReferenceProvider",
      () => found,
    )
    expect(await run("findReferences", row("color", "ink"))).toBe(found)
    const message = posted.find(m => m.type === "references")
    expect(message).toEqual({
      type: "references",
      path: ["color", "ink"],
      references: [
        {
          uri: URI,
          file: "colors.tokens.json",
          line: 1,
          character: TOKENS.indexOf('"loose"'),
          path: ["color", "loose"],
          value: undefined,
          type: "color",
        },
        {
          uri: URI,
          file: "colors.tokens.json",
          line: 1,
          character: TOKENS.indexOf('"untyped"'),
          path: ["untyped"],
          value: undefined,
          type: undefined,
        },
        {
          uri: URI,
          file: "colors.tokens.json",
          line: 10000,
          character: 0,
        },
      ],
    })
  })
})

describe("Find All References on a file that is not a token file", () => {
  it("lists each place found by line, with no token path", async () => {
    stub.disk.set("/ws/plain.json", '{"a": {"b": 1}}')
    const notify = vi.spyOn(TokenEditorProvider, "notify")
    const canReceive = vi
      .spyOn(TokenEditorProvider, "canReceive")
      .mockReturnValue(true)
    const found = [
      new stub.Location(
        stub.Uri.file("/ws/plain.json"),
        new stub.Range(new stub.Position(0, 1), new stub.Position(0, 1)),
      ),
    ]
    stub.commands.registerCommand(
      "vscode.executeReferenceProvider",
      () => found,
    )
    try {
      const uri = stub.Uri.file("/ws/plain.json").toString()
      await run("findReferences", { uri, path: ["a", "b"] })
      expect(notify).toHaveBeenCalledWith(stub.Uri.file("/ws/plain.json"), {
        type: "references",
        path: ["a", "b"],
        references: [{ uri, file: "plain.json", line: 1, character: 1 }],
      })
    } finally {
      notify.mockRestore()
      canReceive.mockRestore()
    }
  })
})

describe("Rename from the menu", () => {
  it("renames to a name it is given without asking", async () => {
    const receive = vi
      .spyOn(TokenEditorProvider, "receive")
      .mockResolvedValue(undefined)
    const canReceive = vi
      .spyOn(TokenEditorProvider, "canReceive")
      .mockReturnValue(true)
    try {
      await run("renameNode", row("color", "ink"), "  paper  ")
      expect(stub.prompts.inputBoxes).toEqual([])
      expect(receive).toHaveBeenCalledWith(stub.Uri.file(PATH), {
        type: "renameNode",
        path: ["color", "ink"],
        newName: "paper",
      })
    } finally {
      receive.mockRestore()
      canReceive.mockRestore()
    }
  })

  it("does nothing for a blank name, the same name, or a cancelled prompt", async () => {
    const receive = vi.spyOn(TokenEditorProvider, "receive")
    try {
      await run("renameNode", row("color", "ink"), "   ")
      await run("renameNode", row("color", "ink"), "ink")
      await run("renameNode", row("color", "ink"))
      expect(stub.prompts.inputBoxes).toEqual([
        { title: "Rename color.ink", value: "ink" },
      ])
      expect(receive).not.toHaveBeenCalled()
      expect(stub.shown).toEqual([])
    } finally {
      receive.mockRestore()
    }
  })
})

describe("Delete from the menu", () => {
  it("asks with VS Code's modal warning, and a dismissal deletes nothing", async () => {
    const receive = vi.spyOn(TokenEditorProvider, "receive")
    try {
      await run("deleteNode", row("color", "ink"))
      expect(stub.shown).toEqual(['Delete "color.ink"?'])
      expect(receive).not.toHaveBeenCalled()
    } finally {
      receive.mockRestore()
    }
  })

  it("#181 the keys return to the table: focuses the editor once the warning closes", async () => {
    const focused = vi.fn()
    const command = stub.commands.registerCommand(
      "workbench.action.focusActiveEditorGroup",
      focused,
    )
    await run("deleteNode", row("color", "ink"))
    command.dispose()
    expect(focused).toHaveBeenCalledTimes(1)
  })

  it("asks only about the group of a group with no tokens", async () => {
    const asked: string[] = []
    const restore = setMenuDeletePrompt(async message => {
      asked.push(message)
      return false
    })
    try {
      await run("deleteNode", row("empty"))
    } finally {
      restore()
    }
    expect(asked).toEqual(['Delete group "empty"?'])
  })

  it("names $extends for rows under a dotted key no group holds", async () => {
    await run("deleteNode", row("a", "b"))
    expect(stub.shown).toEqual([
      '"a.b" is inherited through $extends and has no key in this file to delete.',
    ])
  })
})
