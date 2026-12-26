/**
 * The bulk edits (spec 177) through the visual editor's own handler: each is
 * one `WorkspaceEdit`, which is one undo step, and what the prompts say.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import type * as vscode from "vscode"
import * as stub from "./vscode-stub"
import { registerCodeUsageInvalidation } from "../../src/host/codeUsages"
import { setDeletePrompt, type DeleteAnswer } from "../../src/host/deprecate"
import { TokenEditorProvider } from "../../src/host/tokenEditorProvider"
import {
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"
import type { HostToWebview, WebviewToHost } from "../../src/shared/protocol"

const PATH = "/ws/colors.tokens.json"
const OTHER = "/ws/brand.tokens.json"
const SCSS = "/ws/app.scss"
const json = (v: unknown) => JSON.stringify(v, null, 2)
const TOKENS = json({
  color: {
    $type: "color",
    ink: { $value: "#000000" },
    paper: { $value: "#ffffff" },
    line: { $value: "{color.ink}" },
    old: { $value: "#999999", $deprecated: "Too light." },
    spare: { $value: "#123456" },
  },
  copy: { $extends: "{color}" },
  size: { fresh: { $value: 0 }, sm: { $value: 4 } },
})
const BRAND = json({
  brand: {
    $type: "color",
    text: { $value: "{color.ink}" },
    faint: { $value: "{color.old}" },
  },
})

const subscriptions: Array<{ dispose(): unknown }> = []
let restore: (() => void) | undefined
let asked: Array<[message: string, buttons?: string[]]>
/** Answers the delete prompt, and records what it says. */
const answer = (with_: DeleteAnswer) => {
  restore = setDeletePrompt(async (...said) => {
    asked.push(said)
    return with_
  })
}

/** The Token Editor on the file: what it takes and what it posts back. */
async function open() {
  const { doc, edit } = stub.openDocument(PATH, TOKENS)
  const posted: HostToWebview[] = []
  let send!: (msg: WebviewToHost) => Promise<void>
  await new TokenEditorProvider({
    subscriptions,
    extensionUri: stub.Uri.file("/ext"),
    globalState: { get: (_: string, fallback: unknown) => fallback },
  } as never).resolveCustomTextEditor(
    doc as never,
    {
      webview: {
        options: {},
        html: "",
        cspSource: "",
        asWebviewUri: (uri: stub.Uri) => uri,
        postMessage: async (msg: HostToWebview) => posted.push(msg),
        onDidReceiveMessage: (l: typeof send) => {
          send = l
          return { dispose: () => {} }
        },
      },
      onDidDispose: (dispose: () => void) => {
        subscriptions.push({ dispose })
        return { dispose: () => {} }
      },
    } as never,
  )
  const edits = vi.spyOn(stub.workspace, "applyEdit")
  return {
    doc,
    edit,
    send,
    edits,
    tokens: () => JSON.parse(doc.getText()),
    deleted: () =>
      posted.flatMap(m => (m.type === "deleted" ? [m.path.join(".")] : [])),
    settings: () => posted.flatMap(m => (m.type === "init" ? m.settings : [])),
  }
}
const paths = (...keys: string[]) => keys.map(key => key.split("."))

beforeEach(() => {
  stub.reset()
  asked = []
  stub.disk.set(PATH, TOKENS)
  stub.disk.set(OTHER, BRAND)
  stub.disk.set(SCSS, "a { color: $color-paper; fill: $color-ink }")
  registerIndexInvalidation({ subscriptions } as never)
  registerCodeUsageInvalidation({ subscriptions } as never)
  invalidateWorkspaceIndex()
})
afterEach(() => {
  restore?.()
  restore = undefined
  vi.restoreAllMocks()
  for (const s of subscriptions.splice(0)) s.dispose()
})

describe("Change type", () => {
  it("writes every type and starting value in one edit", async () => {
    const { send, edits, tokens } = await open()
    await send({
      type: "setTypes",
      changes: [
        { path: ["size", "fresh"], tokenType: "number", starterValue: 1 },
        { path: ["size", "sm"], tokenType: "number" },
      ],
    })
    expect(edits).toHaveBeenCalledTimes(1)
    expect(tokens().size).toEqual({
      fresh: { $value: 1, $type: "number" },
      sm: { $value: 4, $type: "number" },
    })
  })

  it("the single change writes its type and starting value in one edit too", async () => {
    const { send, edits, tokens } = await open()
    await send({
      type: "setType",
      path: ["size", "fresh"],
      tokenType: "number",
      starterValue: 1,
    })
    expect(edits).toHaveBeenCalledTimes(1)
    expect(tokens().size.fresh).toEqual({ $value: 1, $type: "number" })
  })

  it("leaves out a token that is gone, and one a group inherits", async () => {
    const { doc, send, edits } = await open()
    await send({
      type: "setTypes",
      changes: [
        { path: ["size", "gone"], tokenType: "number" },
        { path: ["copy", "ink"], tokenType: "number" },
      ],
    })
    expect(edits).not.toHaveBeenCalled()
    expect(doc.getText()).toBe(TOKENS)
  })
})

describe("Delete", () => {
  it("asks once with the count, then takes them all out in one edit", async () => {
    answer({ action: "delete" })
    const { send, edits, tokens, deleted } = await open()
    await send({
      type: "deleteNodes",
      paths: paths("color.paper", "color.spare", "color.gone"),
    })
    expect(asked).toEqual([["Delete 2 tokens?", ["Delete"]]])
    expect(edits).toHaveBeenCalledTimes(1)
    expect(Object.keys(tokens().color)).toEqual(["$type", "ink", "line", "old"])
    expect(deleted()).toEqual(["color.paper", "color.spare"])
  })

  it("changes nothing when dismissed, or when every token is gone", async () => {
    answer(undefined)
    const { doc, send, deleted } = await open()
    await send({ type: "deleteNodes", paths: paths("color.paper") })
    expect(asked).toEqual([['Delete "color.paper"?', ["Delete"]]])
    await send({ type: "deleteNodes", paths: paths("color.gone") })
    expect(asked).toHaveLength(1)
    expect(doc.getText()).toBe(TOKENS)
    expect(deleted()).toEqual([])
  })

  it("tells the panel nothing when VS Code refuses the edit", async () => {
    answer({ action: "delete" })
    const { send, deleted } = await open()
    stub.applyEditRefuses.value = true
    await send({ type: "deleteNodes", paths: paths("color.paper") })
    expect(deleted()).toEqual([])
  })

  it("says how many uses a deprecated token still has, with the workflow off", async () => {
    answer(undefined)
    const { send } = await open()
    await send({ type: "deleteNodes", paths: paths("color.old", "color.ink") })
    await send({ type: "deleteNodes", paths: paths("color.old") })
    expect(asked).toEqual([
      ["Delete 2 tokens? 1 of them still has 1 use.", ["Delete anyway"]],
      ['Delete "color.old"? It still has 1 use.', ["Delete anyway"]],
    ])
  })

  it("with the workflow on, counts every use but one in a token going too", async () => {
    stub.settings.global.deprecationWorkflow = true
    answer(undefined)
    const { send } = await open()
    const buttons = ["Deprecate instead", "Delete anyway"]
    // color.ink: color.line, brand.text and the stylesheet.
    await send({ type: "deleteNodes", paths: paths("color.ink") })
    await send({
      type: "deleteNodes",
      paths: paths("color.ink", "color.line", "color.old"),
    })
    await send({ type: "deleteNodes", paths: paths("color.spare") })
    expect(asked).toEqual([
      ['Delete "color.ink"? It still has 3 uses.', buttons],
      ["Delete 3 tokens? 2 of them still have 3 uses.", buttons],
      ['Delete "color.spare"?', ["Delete"]],
    ])
    await send({ type: "deleteNodes", paths: paths("color.old") })
    expect(asked.at(-1)).toEqual([
      'Delete "color.old"? It still has 1 use.',
      ["Delete anyway"],
    ])
  })

  it("Deprecate instead needs no replacement, for one row as for several", async () => {
    stub.settings.global.deprecationWorkflow = true
    answer({ action: "deprecate", reason: "Retired." })
    const { send, tokens } = await open()
    await send({ type: "deleteNode", path: ["color", "ink"] })
    await send({ type: "deleteNodes", paths: paths("color.paper") })
    expect(tokens().color).toMatchObject({
      ink: { $deprecated: "Retired." },
      paper: { $deprecated: "Retired." },
    })
  })

  it("Deprecate instead deprecates them all and deletes none", async () => {
    stub.settings.global.deprecationWorkflow = true
    answer({ action: "deprecate", reason: "Retired." })
    const { send, edits, tokens, deleted } = await open()
    await send({
      type: "deleteNodes",
      paths: paths("color.ink", "color.old", "color.spare"),
    })
    expect(edits).toHaveBeenCalledTimes(1)
    expect(tokens().color).toMatchObject({
      ink: { $deprecated: "Retired." },
      old: { $deprecated: "Too light." },
      spare: { $deprecated: "Retired." },
    })
    expect(deleted()).toEqual([])
  })

  it("asks with VS Code's own warning when no test answers it", async () => {
    const warn = vi.spyOn(stub.window, "showWarningMessage")
    warn.mockResolvedValueOnce("Delete" as never)
    const { send, tokens } = await open()
    await send({ type: "deleteNodes", paths: paths("color.spare") })
    expect(warn).toHaveBeenCalledWith(
      'Delete "color.spare"?',
      { modal: true },
      "Delete",
    )
    expect(tokens().color.spare).toBeUndefined()
  })

  it("#181 the keys return to the table: focuses the editor once VS Code's own warning closes", async () => {
    const order: string[] = []
    const answers = [undefined, "Deprecate instead"]
    vi.spyOn(stub.window, "showWarningMessage").mockImplementation(async () => {
      order.push("asked")
      return answers.shift() as never
    })
    const run = vi
      .spyOn(stub.commands, "executeCommand")
      .mockImplementation(async id => void order.push(id))
    const { send } = await open()
    await send({ type: "deleteNodes", paths: paths("color.spare") })
    expect(order).toEqual(["asked", "workbench.action.focusActiveEditorGroup"])
    // The setting off: Deprecate instead goes on to ask nothing.
    await send({ type: "deleteNodes", paths: paths("color.spare") })
    expect(order.slice(2)).toEqual([
      "asked",
      "workbench.action.focusActiveEditorGroup",
    ])
    run.mockRestore()
  })

  it("#181 the keys return to the table after Deprecate instead asks nothing, and stay where a reason box left them", async () => {
    stub.settings.global.deprecationWorkflow = true
    const order: string[] = []
    const { send, doc, edit } = await open()
    vi.spyOn(stub.window, "showWarningMessage").mockImplementation(async () => {
      order.push("asked")
      return "Deprecate instead" as never
    })
    vi.spyOn(stub.window, "showInputBox").mockImplementation(async () => {
      order.push("reason")
      return undefined
    })
    vi.spyOn(stub.commands, "executeCommand").mockImplementation(
      async id => void order.push(id),
    )
    const focus = "workbench.action.focusActiveEditorGroup"
    // A reason box closed, by Escape or by a click into the side bar: focus
    // stays where it went, for the bulk Delete and the panel's alike.
    await send({ type: "deleteNodes", paths: paths("color.ink") })
    expect(order.splice(0)).toEqual(["asked", "reason"])
    await send({ type: "deleteNode", path: ["color", "ink"] })
    expect(order.splice(0)).toEqual(["asked", "reason"])
    // Deprecated while the warning was open: no reason box, focus all the same.
    vi.mocked(stub.window.showWarningMessage).mockImplementationOnce(
      async () => {
        order.push("asked")
        edit(
          doc.getText().replace('"#000000"', '"#000000", "$deprecated": true'),
        )
        return "Deprecate instead" as never
      },
    )
    await send({ type: "deleteNodes", paths: paths("color.ink") })
    expect(order.splice(0)).toEqual(["asked", focus])
    // The panel's Delete, the setting turned off while the warning was open.
    vi.mocked(stub.window.showWarningMessage).mockImplementationOnce(
      async () => {
        order.push("asked")
        stub.settings.global.deprecationWorkflow = false
        return "Deprecate instead" as never
      },
    )
    await send({ type: "deleteNode", path: ["color", "paper"] })
    expect(order.splice(0)).toEqual(["asked", focus])
  })
})

describe("Deprecate", () => {
  type Pick = {
    items: Array<{ label: string }>
    options: vscode.QuickPickOptions
  }

  it("tells the table whether the workflow is on, and does nothing while it is off", async () => {
    const { doc, send, settings } = await open()
    await send({ type: "deprecateNodes", paths: paths("color.ink") })
    expect(doc.getText()).toBe(TOKENS)
    await send({ type: "ready" })
    stub.settings.global.deprecationWorkflow = true
    await send({ type: "ready" })
    expect(settings().map(s => s.deprecationWorkflow)).toEqual([false, true])
  })

  it("asks for one reason and one replacement, and writes both on each in one edit", async () => {
    stub.settings.global.deprecationWorkflow = true
    stub.prompts.inputAnswer = "Retired"
    stub.prompts.pickAnswer = { label: "color.paper", key: "color.paper" }
    const { send, edits, tokens } = await open()
    await send({
      type: "deprecateNodes",
      paths: paths("color.ink", "color.spare", "color.old"),
    })
    expect(stub.prompts.inputBoxes).toMatchObject([
      { title: "Deprecate 2 tokens", value: "" },
    ])
    const [{ items, options }] = stub.prompts.quickPicks as Pick[]
    expect(options.title).toBe("Replace 2 tokens with")
    // Neither one going, nor color.line and brand.text, which refer to one.
    expect(items.map(i => i.label)).toEqual([
      "No replacement",
      "brand.faint",
      "color.paper",
      "color.old",
    ])
    expect(edits).toHaveBeenCalledTimes(1)
    expect(tokens().color).toMatchObject({
      ink: { $deprecated: "Retired; use {color.paper} instead" },
      old: { $deprecated: "Too light." },
      spare: { $deprecated: "Retired; use {color.paper} instead" },
    })
  })

  it("keeps a reason one of them was given while the prompts were open", async () => {
    stub.settings.global.deprecationWorkflow = true
    stub.prompts.pickAnswer = { label: "No replacement", key: "" }
    const { doc, edit, send, tokens } = await open()
    // While the reason box is open, color.spare is deprecated in a text editor.
    vi.spyOn(stub.window, "showInputBox").mockImplementationOnce(async () => {
      const text = JSON.parse(doc.getText())
      text.color.spare.$deprecated = "use C"
      edit(json(text))
      return "Retired"
    })
    await send({
      type: "deprecateNodes",
      paths: paths("color.ink", "color.spare"),
    })
    expect(tokens().color).toMatchObject({
      ink: { $deprecated: "Retired" },
      spare: { $deprecated: "use C" },
    })
  })

  it("changes nothing when a prompt is dismissed, or when all are deprecated", async () => {
    stub.settings.global.deprecationWorkflow = true
    const { doc, send } = await open()
    await send({ type: "deprecateNodes", paths: paths("color.old") })
    expect(stub.prompts.inputBoxes).toEqual([])
    await send({ type: "deprecateNodes", paths: paths("color.ink") })
    expect(stub.prompts.inputBoxes).toHaveLength(1)
    expect(stub.prompts.quickPicks).toEqual([])
    stub.prompts.inputAnswer = ""
    await send({ type: "deprecateNodes", paths: paths("color.ink") })
    expect(stub.prompts.quickPicks).toHaveLength(1)
    expect(doc.getText()).toBe(TOKENS)
  })
})
