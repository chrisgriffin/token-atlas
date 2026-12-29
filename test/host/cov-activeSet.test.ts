/**
 * The active token set (`src/host/activeSet.ts`): the status bar item that
 * names it, the picker behind `tokenAtlas.chooseActiveSet` (resolver
 * resolutions, then Tokens Studio themes, then files), the named-set and
 * `{ resolver, input }` arguments, and a rename keeping its place in the set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("vscode", () => import("./vscode-stub"))

import * as stub from "./vscode-stub"
import { registerActiveSet } from "../../src/host/activeSet"
import {
  activeResolution,
  activeSet,
  activeSetOrdered,
  buildWorkspaceIndex,
  invalidateWorkspaceIndex,
  registerIndexInvalidation,
} from "../../src/host/workspaceIndex"

const A = "/ws/brand-a.tokens.json"
const B = "/ws/brand-b.tokens.json"
const uri = (path: string) => stub.Uri.file(path).toString()
const ink = (hex: string) =>
  JSON.stringify({ color: { $type: "color", ink: { $value: hex } } })

/** A resolver with a `base` set (brand A) and each modifier's contexts on brand B. */
const resolver = (
  name: string | undefined,
  modifiers: Record<string, { contexts: string[]; default?: string }>,
) =>
  JSON.stringify({
    name,
    version: "2025.10",
    sets: { base: { sources: [{ $ref: "brand-a.tokens.json" }] } },
    modifiers: Object.fromEntries(
      Object.entries(modifiers).map(([m, { contexts, default: d }]) => [
        m,
        {
          contexts: Object.fromEntries(
            contexts.map(c => [c, [{ $ref: "brand-b.tokens.json" }]]),
          ),
          default: d,
        },
      ]),
    ),
    resolutionOrder: [
      { $ref: "#/sets/base" },
      ...Object.keys(modifiers).map(m => ({ $ref: `#/modifiers/${m}` })),
    ],
  })

const STUDIO = JSON.stringify({
  core: { color: { $type: "color", ink: { $value: "#000000" } } },
  light: { bg: { $type: "color", $value: "#ffffff" } },
  dark: { bg: { $type: "color", $value: "#111111" } },
  $themes: [
    {
      id: "l",
      name: "Light",
      selectedTokenSets: { core: "source", light: "enabled", dark: "disabled" },
    },
  ],
})

const flush = async () => {
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r))
}

let state: Map<string, unknown>
let subscriptions: Array<{ dispose(): unknown }>
let updates: number
/** Whether workspace state refuses to save a key. */
let refuses: (key: string) => boolean
/** What a refused save throws. */
let refusal: unknown
/** What a save waits for. */
let saving: Promise<void>

/** Registers against `stored` workspace state; returns the status bar item. */
async function register(stored: Record<string, unknown> = {}) {
  state = new Map(Object.entries(stored))
  updates = 0
  refuses = () => false
  refusal = new Error("Unable to save.")
  saving = Promise.resolve()
  registerActiveSet({
    subscriptions,
    workspaceState: {
      get: (key: string) => state.get(key),
      update: async (key: string, value: unknown) => {
        updates++
        const refused = refuses(key)
        if (value === undefined) state.delete(key)
        else state.set(key, value)
        await saving
        // As VS Code does: what it holds is new though the save failed.
        if (refused) throw refusal
      },
    },
  } as never)
  await flush()
  return stub.statusBarItems[0]
}

const choose = async (arg?: unknown) => {
  await stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
  await flush()
}

type Item = {
  label: string
  description?: string
  detail?: string
  uri?: string
  picked?: boolean
}

/** Answers each quick pick in turn with what `answer` returns for its items. */
function answerPicks(...answers: Array<(items: Item[]) => unknown>) {
  const asked: Array<{ items: Item[]; options: unknown }> = []
  vi.spyOn(stub.window, "showQuickPick").mockImplementation(
    async (items: unknown, options?: unknown) => {
      const list = (await items) as Item[]
      asked.push({ items: list, options })
      return answers.shift()?.(list)
    },
  )
  return asked
}
const renamed = (from: string, to: string) =>
  stub.emit("onDidRenameFiles", {
    files: [{ oldUri: stub.Uri.file(from), newUri: stub.Uri.file(to) }],
  })
const byLabel = (label: string) => (items: Item[]) =>
  items.find(i => i.label === label)
const tooltip = (item: stub.StubStatusBarItem) =>
  (item.tooltip as stub.MarkdownString).value

beforeEach(() => {
  stub.reset()
  subscriptions = []
  invalidateWorkspaceIndex()
})

afterEach(() => {
  for (const s of subscriptions) s.dispose()
  vi.restoreAllMocks()
})

describe("the status bar item", () => {
  it("is hidden while there is nothing to choose between", async () => {
    stub.disk.set(A, ink("#000000"))
    const item = await register()
    expect(item.visible).toBe(false)
    expect(item.command).toBe("tokenAtlas.chooseActiveSet")
    expect(item.name).toBe("Token Atlas token set")
    expect(item.alignment).toBe(stub.StatusBarAlignment.Right)
    expect(subscriptions).toHaveLength(4)
  })

  it("shows every file while nothing is chosen", async () => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    const item = await register()
    expect(item.visible).toBe(true)
    expect(item.text).toBe("$(symbol-color) All tokens")
    expect(tooltip(item)).toBe(
      "**Active token set** — what `{references}` resolve against.\n\n- brand-a.tokens.json\n- brand-b.tokens.json\n\nClick to change.",
    )
  })

  it("names a stored set that matches no file as nothing active", async () => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    const item = await register({
      "tokenAtlas.activeSet": [uri("/ws/gone.tokens.json")],
    })
    expect(item.text).toBe("$(symbol-color) Nothing active")
    expect(tooltip(item)).toContain("_none_")
  })

  it("follows the workspace index as files come and go", async () => {
    stub.disk.set(A, ink("#000000"))
    const item = await register()
    expect(item.visible).toBe(false)
    stub.disk.set(B, ink("#ffffff"))
    invalidateWorkspaceIndex()
    await flush()
    expect(item.visible).toBe(true)
  })
})

describe("chooseActiveSet with a list of files", () => {
  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
  })

  it("stores the files named, by their short names", async () => {
    const item = await register()
    await choose([uri(A)])
    expect(activeSet()).toEqual([uri(A)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(A)])
    expect(state.has("tokenAtlas.activeSetOrdered")).toBe(false)
    expect(state.has("tokenAtlas.activeSetLabel")).toBe(false)
    expect(item.text).toBe("$(symbol-color) brand-a")
    expect(tooltip(item)).toContain("\n\n- brand-a.tokens.json\n\n")
  })

  it("treats every file named as no choice at all", async () => {
    const item = await register({ "tokenAtlas.activeSet": [uri(A)] })
    expect(item.text).toBe("$(symbol-color) brand-a")
    await choose([uri(A), uri(B)])
    expect(activeSet()).toEqual([])
    expect(state.has("tokenAtlas.activeSet")).toBe(false)
    expect(item.text).toBe("$(symbol-color) All tokens")
  })
})

describe("a choice that could not be saved (#239)", () => {
  const R = "/ws/app.resolver.json"
  const pick = (theme: string) => choose({ resolver: uri(R), input: { theme } })

  it.each(["tokenAtlas.activeSet", "tokenAtlas.activeResolution"])(
    "changes nothing when %s is refused",
    async refused => {
      stub.disk.set(A, ink("#000000"))
      stub.disk.set(B, ink("#ffffff"))
      stub.disk.set(
        R,
        resolver("App", { theme: { contexts: ["light", "dark"] } }),
      )
      const item = await register()
      await pick("light")
      const stored = Object.fromEntries(state)
      const set = [...activeSet()]
      let left = 1 // the save fails; putting back what was stored does not
      refuses = key => key === refused && left-- > 0
      await expect(pick("dark")).rejects.toThrow("Unable to save.")
      invalidateWorkspaceIndex()
      await flush()
      expect(Object.fromEntries(state)).toEqual(stored)
      expect(activeSet()).toEqual(set)
      expect(activeResolution()).toEqual({
        resolver: uri(R),
        input: { theme: "light" },
      })
      expect(item.text).toBe("$(symbol-color) App — theme: light")
    },
  )
})

describe("a choice still being saved (#239)", () => {
  /** Holds every save until it is called. */
  const hold = () => {
    let release = () => {}
    saving = new Promise(r => (release = r))
    return release
  }
  const start = (arg: unknown) =>
    stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
  const C = "/ws/brand-c.tokens.json"

  beforeEach(() => {
    for (const path of [A, B, C]) stub.disk.set(path, ink("#000000"))
  })

  it("follows a file renamed meanwhile", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    const release = hold()
    const choice = start([uri(B)])
    await flush()
    renamed(B, "/ws/new.json")
    await flush()
    expect(activeSet()).toEqual([uri(A)])
    release()
    await choice
    await flush()
    expect(activeSet()).toEqual([uri("/ws/new.json")])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri("/ws/new.json")])
  })

  it("is not named in the status bar yet", async () => {
    const R = "/ws/app.resolver.json"
    const theme = { contexts: ["light", "dark"] }
    stub.disk.set(R, resolver("App", { theme }))
    const item = await register()
    await choose({ resolver: uri(R), input: { theme: "light" } })
    const release = hold()
    const choice = start({ resolver: uri(R), input: { theme: "dark" } })
    await flush()
    invalidateWorkspaceIndex()
    await flush()
    expect(item.text).toBe("$(symbol-color) App — theme: light")
    release()
    await choice
    expect(item.text).toBe("$(symbol-color) App — theme: dark")
  })

  it("keeps the next choice when it cannot be saved", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    const release = hold()
    refuses = key => key === "tokenAtlas.activeSet"
    const first = start([uri(B)])
    const refused = expect(first).rejects.toThrow("Unable to save.")
    await flush()
    refuses = () => false
    const second = start([uri(C)])
    release()
    await refused
    await second
    expect(activeSet()).toEqual([uri(C)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(C)])
  })
})

describe("a choice made before another change landed (#247)", () => {
  const C = "/ws/brand-c.tokens.json"
  const R = "/ws/app.resolver.json"

  beforeEach(() => {
    for (const path of [A, B, C]) stub.disk.set(path, ink("#000000"))
  })

  /** Opens the picker, makes `changes` while it is open, then answers it. */
  const pickAfter = async (
    changes: () => void,
    answer: (items: Item[]) => unknown,
  ) => {
    vi.spyOn(stub.window, "showQuickPick").mockImplementation(async items => {
      const list = (await items) as Item[]
      changes()
      await flush()
      return answer(list) as never
    })
    await choose()
  }

  it("follows a file renamed while the picker was open", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    await pickAfter(
      () => renamed(B, "/ws/new.json"),
      items => [items[1]],
    )
    expect(activeSet()).toEqual([uri("/ws/new.json")])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri("/ws/new.json")])
  })

  it("follows each rename once, though one takes another's old name", async () => {
    await register({ "tokenAtlas.activeSet": [uri(C)] })
    await pickAfter(
      () => {
        renamed(A, "/ws/old-a.json")
        renamed(B, A)
      },
      items => [items[1]],
    )
    expect(activeSet()).toEqual([uri(A)])
    renamed(C, "/ws/else.json")
    await flush()
    expect(activeSet()).toEqual([uri(A)])
  })

  it("names a choice by the renames its scan already holds", async () => {
    // Choose Active Set finds the index rescanning, and two files swap names
    // while it scans: the scan lists them as renamed, so neither moves again.
    stub.disk.delete(C)
    await register({ "tokenAtlas.activeSet": [uri(B)] })
    const tmp = "/ws/tmp.json"
    const findFiles = stub.workspace.findFiles.bind(stub.workspace)
    vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(
      async (...args) => {
        await new Promise(r => setImmediate(r))
        renamed(A, tmp)
        renamed(B, A)
        renamed(tmp, B)
        return findFiles(...args)
      },
    )
    invalidateWorkspaceIndex()
    const asked = answerPicks(items => [items.find(i => i.uri === uri(A))])
    await choose()
    expect(asked[0].items.map(i => i.uri)).toEqual([uri(A), uri(B)])
    expect(activeSet()).toEqual([uri(A)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(A)])
  })

  it("follows a resolver renamed while the picker was open", async () => {
    const theme = { contexts: ["light", "dark"] }
    stub.disk.set(R, resolver("App", { theme }))
    await register()
    await pickAfter(
      () => renamed(R, "/ws/new.resolver.json"),
      byLabel("$(symbol-color) App — theme: dark"),
    )
    expect(activeResolution()).toEqual({
      resolver: uri("/ws/new.resolver.json"),
      input: { theme: "dark" },
    })
  })

  it("follows a file renamed while the choice waits for its turn", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    let release = () => {}
    saving = new Promise(r => (release = r))
    const start = (arg: unknown) =>
      stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
    const both = [start([uri(C)]), start([uri(B)])]
    await flush()
    renamed(B, A)
    renamed(A, "/ws/new.json")
    await flush()
    release()
    await Promise.all(both)
    await flush()
    expect(activeSet()).toEqual([uri("/ws/new.json")])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri("/ws/new.json")])
  })

  const modifiers = {
    theme: { contexts: ["light", "dark"], default: "light" },
    size: { contexts: ["sm", "lg"], default: "sm" },
  }

  it("keeps the other modifiers of a resolver renamed while it waits", async () => {
    stub.disk.set(R, resolver("App", modifiers))
    await register()
    await choose({ resolver: uri(R), input: { size: "lg" } })
    let release = () => {}
    saving = new Promise(r => (release = r))
    const start = (theme: string) =>
      stub.commands.executeCommand("tokenAtlas.chooseActiveSet", {
        resolver: uri(R),
        input: { theme },
        keepOthers: true,
      })
    const both = [start("light"), start("dark")]
    await flush()
    renamed(R, "/ws/new.resolver.json")
    await flush()
    release()
    await Promise.all(both)
    await flush()
    expect(activeResolution()).toEqual({
      resolver: uri("/ws/new.resolver.json"),
      input: { theme: "dark", size: "lg" },
    })
  })

  it("keeps the other modifiers only when asked, and only of the same resolver", async () => {
    const other = "/ws/other.resolver.json"
    stub.disk.set(R, resolver("App", modifiers))
    stub.disk.set(other, resolver("Other", modifiers))
    await register()
    const dark = { input: { theme: "dark" } }
    const input = () => activeResolution()?.input
    await choose({ resolver: uri(R), input: { size: "lg" } })
    await choose({ resolver: uri(R), ...dark, keepOthers: true })
    expect(input()).toEqual({ theme: "dark", size: "lg" })
    await choose({ resolver: uri(other), ...dark, keepOthers: true })
    expect(input()).toEqual({ theme: "dark" })
    await choose({ resolver: uri(other), input: { size: "lg" } })
    expect(input()).toEqual({ size: "lg" })
  })
})

describe("a choice made as a file is renamed (#253)", () => {
  const NEW = "/ws/new.tokens.json"
  const R = "/ws/app.resolver.json"
  const NEW_R = "/ws/new.resolver.json"
  const theme = { contexts: ["light", "dark"], default: "light" }

  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    registerIndexInvalidation({ subscriptions } as never)
  })

  /** Renames a file or folder as VS Code does, which tells of it before the
   *  file watcher tells of the files gone and new. */
  const move = (from: string, to: string) => {
    stub.moveOnDisk(from, to)
    renamed(from, to)
  }
  /** Makes `change` while the next command scans the workspace. */
  const duringScan = (change: () => void) => {
    const findFiles = stub.workspace.findFiles.bind(stub.workspace)
    vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(
      async (...args) => {
        await new Promise(r => setImmediate(r))
        change()
        return findFiles(...args)
      },
    )
    invalidateWorkspaceIndex()
  }

  it("offers and stores the new name before the watcher reports it", async () => {
    await register()
    move(B, NEW)
    const asked = answerPicks(items => [items[1]])
    await choose()
    expect(asked[0].items.map(i => i.uri)).toEqual([uri(A), uri(NEW)])
    expect(activeSet()).toEqual([uri(NEW)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(NEW)])
  })

  it("does so for a file in a renamed folder", async () => {
    stub.disk.set("/ws/sub/c.tokens.json", ink("#ff0000"))
    await register()
    move("/ws/sub", "/ws/moved")
    const asked = answerPicks(items => [items[2]])
    await choose()
    expect(asked[0].items[2].uri).toBe(uri("/ws/moved/c.tokens.json"))
    expect(activeSet()).toEqual([uri("/ws/moved/c.tokens.json")])
  })

  it("does so when the scan it finds running listed the old name", async () => {
    await register()
    const findFiles = stub.workspace.findFiles.bind(stub.workspace)
    vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(
      async (...args) => {
        const listed = await findFiles(...args)
        move(B, NEW)
        return listed
      },
    )
    invalidateWorkspaceIndex()
    const asked = answerPicks(items => [items[1]])
    await choose()
    expect(asked[0].items.map(i => i.uri)).toEqual([uri(A), uri(NEW)])
    expect(activeSet()).toEqual([uri(NEW)])
  })

  it("does so when the scan listed the old name but could not read it", async () => {
    await register()
    const findFiles = stub.workspace.findFiles.bind(stub.workspace)
    vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(
      async (...args) => {
        const listed = await findFiles(...args)
        // The disk rename lands before the scan reads it; VS Code tells of it after.
        stub.disk.set(NEW, stub.disk.get(B)!)
        stub.disk.delete(B)
        return listed
      },
    )
    invalidateWorkspaceIndex()
    await choose([uri(A)])
    renamed(B, NEW)
    const asked = answerPicks(items => [items[1]])
    await choose()
    expect(asked[0].items.map(i => i.uri)).toEqual([uri(A), uri(NEW)])
    expect(activeSet()).toEqual([uri(NEW)])
  })

  it("scans no more for a renamed file that holds no tokens", async () => {
    stub.disk.set("/ws/notes.json", "{}")
    await register()
    const before = stub.stats.findFiles
    move("/ws/notes.json", "/ws/todo.json")
    await choose([uri(A)])
    expect(stub.stats.findFiles).toBe(before)
  })

  it.each([
    ["stored", undefined, { theme: "dark" }],
    ["stored with the others kept", true, { theme: "dark", size: "lg" }],
  ])(
    "a resolver named by the call follows its rename during the scan, %s",
    async (_, keepOthers, input) => {
      const size = { contexts: ["sm", "lg"], default: "sm" }
      stub.disk.set(R, resolver("App", { theme, size }))
      await register()
      await choose({ resolver: uri(R), input: { size: "lg" } })
      duringScan(() => move(R, NEW_R))
      await choose({ resolver: uri(R), input: { theme: "dark" }, keepOthers })
      const chosen = { resolver: uri(NEW_R), input }
      expect(activeResolution()).toEqual(chosen)
      expect(state.get("tokenAtlas.activeResolution")).toEqual(chosen)
    },
  )

  it("a file named by the call follows its rename during the scan", async () => {
    await register()
    duringScan(() => move(B, NEW))
    await choose([uri(B)])
    expect(activeSet()).toEqual([uri(NEW)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(NEW)])
  })

  it("shows the new name, though the scan it overtook ends last", async () => {
    stub.disk.set("/ws/brand-c.tokens.json", ink("#ff0000"))
    const item = await register({ "tokenAtlas.activeSet": [uri(B)] })
    const listed = await stub.workspace.findFiles("**/*.json")
    let release = () => {}
    vi.spyOn(stub.workspace, "findFiles").mockImplementationOnce(async () => {
      await new Promise<void>(r => (release = r))
      return listed
    })
    invalidateWorkspaceIndex()
    await flush()
    move(B, NEW)
    await flush()
    expect(item.text).toBe("$(symbol-color) new")
    release()
    await flush()
    expect(item.text).toBe("$(symbol-color) new")
  })

  it("follows each rename once, though one takes another's old name", async () => {
    stub.disk.set(R, resolver("App", { theme }))
    stub.disk.set(NEW_R, resolver("Other", { theme }))
    await register()
    duringScan(() => {
      move(R, "/ws/tmp.json")
      move(NEW_R, R)
      move("/ws/tmp.json", NEW_R)
    })
    await choose({ resolver: uri(R), input: { theme: "dark" } })
    expect(activeResolution()?.resolver).toBe(uri(NEW_R))
    expect(state.get("tokenAtlas.activeSetLabel")).toBe("App — theme: dark")
  })
})

describe("a renamed file of the active set, in the picker (#261)", () => {
  const NEW = "/ws/new.tokens.json"
  const move = (from: string, to: string) => {
    stub.disk.set(to, stub.disk.get(from)!)
    stub.disk.delete(from)
    renamed(from, to)
    invalidateWorkspaceIndex()
  }
  const ticked = (items: Item[]) => items.filter(i => i.picked)
  const names = (items: Item[]) => ticked(items).map(i => i.uri)

  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
  })

  it("is ticked while an earlier choice is still being saved, and kept", async () => {
    await register({ "tokenAtlas.activeSet": [uri(B)] })
    let release = () => {}
    saving = new Promise(r => (release = r))
    const start = (arg?: unknown) =>
      stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
    const earlier = start([uri(A)])
    await flush()
    move(B, NEW)
    const asked = answerPicks(ticked)
    const later = start()
    await flush()
    expect(names(asked[0].items)).toEqual([uri(NEW)])
    release()
    await Promise.all([earlier, later])
    await flush()
    expect(activeSet()).toEqual([uri(NEW)])
  })

  it("is ticked when it was renamed while the themes were on offer", async () => {
    stub.disk.set("/ws/studio.json", STUDIO)
    await register({ "tokenAtlas.activeSet": [uri(B)] })
    const asked = answerPicks(async items => {
      move(B, NEW)
      await flush()
      return items.find(i => i.label === "$(files) Choose files…")
    }, ticked)
    await choose()
    expect(names(asked[1].items)).toEqual([uri(B)])
    expect(activeSet()).toEqual([uri(NEW)])
  })

  it.each([
    ["while an earlier choice is still being saved", true],
    ["with no save pending", false],
  ])("is not ticked as a resolution's source %s", async (_, pending) => {
    const R = "/ws/app.resolver.json"
    const input = { theme: "light" }
    stub.disk.set(R, resolver("App", { theme: { contexts: ["light"] } }))
    await register()
    await choose({ resolver: uri(R), input })
    let release = () => {}
    if (pending) saving = new Promise(r => (release = r))
    const start = (arg?: unknown) =>
      stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
    const earlier = start({ resolver: uri(R), input })
    await flush()
    move(B, NEW)
    await flush()
    const asked = answerPicks(
      items => items.find(i => i.label === "$(files) Choose files…"),
      ticked,
    )
    const later = start()
    await flush()
    expect(names(asked[1].items)).toEqual([uri(A)])
    release()
    await Promise.all([earlier, later])
  })

  it("is ticked for the groups of it the set has", async () => {
    await register({ "tokenAtlas.activeSet": [`${uri(B)}#color`] })
    const asked = answerPicks(() => undefined)
    await choose()
    expect(names(asked[0].items)).toEqual([uri(B)])
  })
})

describe("a file renamed while the active set is being saved (#280)", () => {
  const NEW = "/ws/new.tokens.json"
  const R = "/ws/app.resolver.json"
  const theme = { contexts: ["light", "dark"], default: "light" }
  /** Holds every save until it is called. */
  const hold = () => {
    let release = () => {}
    saving = new Promise(r => (release = r))
    return release
  }
  const start = (arg: unknown) =>
    stub.commands.executeCommand("tokenAtlas.chooseActiveSet", arg)
  /** Renames a file or folder as VS Code does, which tells of it before the
   *  file watcher tells of the files gone and new. */
  const move = async (from: string, to: string) => {
    stub.moveOnDisk(from, to)
    renamed(from, to)
    await flush()
  }
  /** The file a reference to `color.ink` resolves to. */
  const inkFile = async () =>
    (await buildWorkspaceIndex()).get("color.ink")?.uri.toString()

  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    registerIndexInvalidation({ subscriptions } as never)
  })

  it.each([
    ["a file", B, B, NEW, NEW, "new"],
    ["a folder", "/ws/sub/c.json", "/ws/sub", "/ws/to", "/ws/to/c.json", "c"],
  ])(
    "has its new name at once, in the status bar and for references: %s",
    async (_, file, from, to, now, name) => {
      stub.disk.set(file, ink("#ffffff"))
      const item = await register({ "tokenAtlas.activeSet": [uri(file)] })
      const release = hold()
      const choice = start([uri(A)])
      await flush()
      await move(from, to)
      expect(item.text).toBe(`$(symbol-color) ${name}`)
      expect(activeSet()).toEqual([uri(now)])
      expect(await inkFile()).toBe(uri(now))
      release()
      await choice
      await flush()
      expect(activeSet()).toEqual([uri(A)])
      expect(state.get("tokenAtlas.activeSet")).toEqual([uri(A)])
    },
  )

  it("has its new name at once when it is the active resolver", async () => {
    stub.disk.set(R, resolver("App", { theme }))
    await register()
    await choose({ resolver: uri(R), input: { theme: "dark" } })
    const release = hold()
    const choice = start([uri(A)])
    await flush()
    await move(R, "/ws/new.resolver.json")
    expect(activeResolution()).toEqual({
      resolver: uri("/ws/new.resolver.json"),
      input: { theme: "dark" },
    })
    release()
    await choice
    await flush()
    expect(activeResolution()).toBeUndefined()
  })

  it("has its new name at once while an earlier rename is being saved", async () => {
    const item = await register({ "tokenAtlas.activeSet": [uri(B)] })
    const release = hold()
    await move(B, "/ws/tmp.tokens.json")
    await move("/ws/tmp.tokens.json", NEW)
    expect(item.text).toBe("$(symbol-color) new")
    expect(await inkFile()).toBe(uri(NEW))
    release()
    await flush()
    expect(activeSet()).toEqual([uri(NEW)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(NEW)])
  })

  it("is stored under its new name when the choice cannot be saved", async () => {
    await register({ "tokenAtlas.activeSet": [uri(B)] })
    const release = hold()
    let left = 1 // the save fails; putting back what was stored does not
    refuses = key => key === "tokenAtlas.activeSet" && left-- > 0
    const refused = expect(start([uri(A)])).rejects.toThrow("Unable to save.")
    await flush()
    await move(B, NEW)
    release()
    await refused
    await flush()
    expect(activeSet()).toEqual([uri(NEW)])
    expect(state.get("tokenAtlas.activeSet")).toEqual([uri(NEW)])
  })

  it("is not ticked in the picker as a source of the active resolution", async () => {
    stub.disk.set(R, resolver("App", { theme }))
    await register()
    const light = { resolver: uri(R), input: { theme: "light" } }
    await choose(light)
    const release = hold()
    const earlier = start(light)
    const asked = answerPicks(
      items => {
        stub.moveOnDisk(B, NEW)
        renamed(B, NEW)
        return items.find(i => i.label === "$(files) Choose files…")
      },
      () => undefined,
    )
    const later = start(undefined)
    await flush()
    const ticked = asked[1].items.filter(i => i.picked)
    expect(ticked.map(i => i.uri)).toEqual([uri(A)])
    release()
    await Promise.all([earlier, later])
  })

  it("stores nothing more when neither set has it", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    const release = hold()
    const choice = start([uri(A)])
    await flush()
    const before = updates
    await move(B, NEW)
    release()
    await choice
    await flush()
    expect(updates).toBe(before)
  })
})

describe("the picker", () => {
  it("says so when there are no token files", async () => {
    await register()
    await choose()
    expect(stub.shown).toEqual(["No token files in this workspace."])
  })

  it("lists files, ticking the active ones, and stores the pick", async () => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    const asked = answerPicks(items => [items[1]])
    await choose()
    expect(asked[0].items).toEqual([
      { label: "brand-a.tokens.json", uri: uri(A), picked: true },
      { label: "brand-b.tokens.json", uri: uri(B), picked: false },
    ])
    expect(asked[0].options).toMatchObject({ canPickMany: true })
    expect(activeSet()).toEqual([uri(B)])
  })

  it("stores nothing when the file pick is cancelled; all picked is all", async () => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    answerPicks(
      () => undefined,
      items => items,
    )
    await choose()
    expect(activeSet()).toEqual([uri(A)])
    await choose()
    expect(activeSet()).toEqual([])
  })
})

describe("Tokens Studio themes", () => {
  const STUDIO_PATH = "/ws/studio.json"
  const sets = (...names: string[]) =>
    names.map(n => `${uri(STUDIO_PATH)}#${n}`)

  beforeEach(() => stub.disk.set(STUDIO_PATH, STUDIO))

  it("offers each theme first, and names the set after the theme picked", async () => {
    const item = await register()
    expect(item.visible).toBe(true)
    const asked = answerPicks(byLabel("$(symbol-color) Light"))
    await choose()
    expect(asked[0].items.map(i => i.label)).toEqual([
      "$(symbol-color) Light",
      "$(list-selection) All tokens",
      "$(files) Choose files…",
    ])
    expect(asked[0].items[0]).toMatchObject({
      description: "studio.json",
      detail: "core, light",
    })
    expect(activeSet()).toEqual(sets("core", "light"))
    expect(item.text).toBe("$(symbol-color) Light")
    expect(tooltip(item)).toContain("- studio.json — core, light")
  })

  it("names a set no theme matches by its groups", async () => {
    const item = await register()
    await choose(sets("core", "dark"))
    expect(item.text).toBe("$(symbol-color) core · dark")
    await choose(sets("core"))
    expect(item.text).toBe("$(symbol-color) core")
  })

  it("All tokens clears the choice; cancelling keeps it", async () => {
    await register({ "tokenAtlas.activeSet": sets("core") })
    answerPicks(() => undefined, byLabel("$(list-selection) All tokens"))
    await choose()
    expect(activeSet()).toEqual(sets("core"))
    await choose()
    expect(activeSet()).toEqual([])
  })

  it("Choose files… goes on to the file picker", async () => {
    await register()
    const asked = answerPicks(byLabel("$(files) Choose files…"), () => [])
    await choose()
    expect(asked).toHaveLength(2)
    expect(asked[1].items.map(i => i.label)).toEqual(["studio.json"])
    // Nothing picked of one file: not everything, so an empty choice is kept.
    expect(activeSet()).toEqual([])
  })
})

describe("resolver documents", () => {
  const R = "/ws/app.resolver.json"

  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
  })

  it("offers each resolution, defaults first, and stores the one picked in order", async () => {
    stub.disk.set(
      R,
      resolver("App", {
        theme: { contexts: ["light", "dark"], default: "light" },
      }),
    )
    const item = await register()
    const asked = answerPicks(byLabel("$(symbol-color) App — theme: dark"))
    await choose()
    expect(asked[0].items.slice(0, 2)).toMatchObject([
      {
        label: "$(symbol-color) App — theme: light",
        description: "app.resolver.json",
      },
      { label: "$(symbol-color) App — theme: dark" },
    ])
    expect(activeSetOrdered()).toBe(true)
    expect(activeSet()).toEqual([uri(B), uri(A)])
    expect(activeResolution()).toEqual({
      resolver: uri(R),
      input: { theme: "dark" },
    })
    expect(state.get("tokenAtlas.activeSetLabel")).toBe("App — theme: dark")
    expect(item.text).toBe("$(symbol-color) App — theme: dark")
  })

  it("names a resolver with no name or modifiers after its file", async () => {
    stub.disk.set(R, resolver(undefined, {}))
    const item = await register()
    const asked = answerPicks(items => items[0])
    await choose()
    expect(asked[0].items[0].label).toBe("$(symbol-color) app")
    expect(item.text).toBe("$(symbol-color) app")
  })

  it("asks for one context per modifier when there are too many to list", async () => {
    const four = ["a", "b", "c", "d"]
    stub.disk.set(
      R,
      resolver("Big", {
        theme: { contexts: four, default: "c" },
        size: { contexts: four },
      }),
    )
    await register()
    const asked = answerPicks(
      items => items[0],
      items => items[0],
      items => items[3],
    )
    await choose()
    expect(asked[0].items[0].label).toBe(
      "$(symbol-color) Big — choose contexts…",
    )
    // The default leads; a modifier without one keeps its order.
    expect(asked[1].items).toEqual(["c", "a", "b", "d"])
    expect(asked[1].options).toEqual({
      title: "Big: theme",
      placeHolder: 'Context for "theme"',
    })
    expect(asked[2].items).toEqual(four)
    expect(activeResolution()?.input).toEqual({ theme: "c", size: "d" })
    expect(state.get("tokenAtlas.activeSetLabel")).toBe(
      "Big — theme: c · size: d",
    )
  })

  it("stores nothing when a context pick is cancelled", async () => {
    const four = ["a", "b", "c", "d"]
    stub.disk.set(
      R,
      resolver("Big", { theme: { contexts: four }, size: { contexts: four } }),
    )
    await register()
    answerPicks(
      items => items[0],
      () => undefined,
    )
    await choose()
    expect(activeResolution()).toBeUndefined()
    expect(activeSet()).toEqual([])
  })

  describe("named by { resolver, input }", () => {
    it("stores a valid resolution, defaults filled in", async () => {
      stub.disk.set(
        R,
        resolver("App", {
          theme: { contexts: ["light", "dark"], default: "light" },
        }),
      )
      await register()
      await choose({ resolver: uri(R) })
      expect(activeResolution()).toEqual({ resolver: uri(R), input: {} })
      expect(state.get("tokenAtlas.activeSetLabel")).toBe("App — theme: light")
    })

    it("rejects a resolver that is not there", async () => {
      await register()
      await expect(choose({ resolver: uri(R) })).rejects.toThrow(
        `No resolver document at ${uri(R)}.`,
      )
    })

    it("rejects a resolver too broken to read", async () => {
      stub.disk.set(R, '{"resolutionOrder": [')
      await register()
      await expect(choose({ resolver: uri(R) })).rejects.toThrow(
        `${uri(R)} is not a readable resolver document.`,
      )
    })

    it("rejects an input that names no resolution", async () => {
      stub.disk.set(R, resolver("App", { theme: { contexts: ["light"] } }))
      await register()
      await expect(
        choose({ resolver: uri(R), input: { theme: "dusk" } }),
      ).rejects.toThrow(
        `Not a resolution of ${uri(R)}: Modifier "theme" has no context "dusk".`,
      )
      expect(activeResolution()).toBeUndefined()
    })
  })
})

describe("a file renamed or moved", () => {
  beforeEach(() => {
    stub.disk.set(A, ink("#000000"))
    stub.disk.set(B, ink("#ffffff"))
  })

  it("keeps its place in the set, whole or by group, and inside a moved folder", async () => {
    await register({
      "tokenAtlas.activeSet": [
        uri(A),
        `${uri(B)}#color`,
        uri("/ws/sub/c.tokens.json"),
      ],
    })
    renamed(A, "/ws/brand-x.tokens.json")
    await flush()
    renamed(B, "/ws/brand-y.tokens.json")
    await flush()
    renamed("/ws/sub", "/ws/moved")
    await flush()
    expect(state.get("tokenAtlas.activeSet")).toEqual([
      uri("/ws/brand-x.tokens.json"),
      `${uri("/ws/brand-y.tokens.json")}#color`,
      uri("/ws/moved/c.tokens.json"),
    ])
  })

  it("stores nothing when the rename touches no file in the set", async () => {
    await register({ "tokenAtlas.activeSet": [uri(A)] })
    const before = updates
    renamed("/ws/other.json", "/ws/else.json")
    await flush()
    expect(updates).toBe(before)
  })

  it.each([
    ["an error", new Error("Unable to save."), "Unable to save."],
    ["anything else", "Unable to save.", "Unable to save."],
  ])(
    "a rename that could not be saved is followed, and %s says why (#246)",
    async (_, thrown, why) => {
      const item = await register({ "tokenAtlas.activeSet": [uri(A)] })
      refusal = thrown
      refuses = () => true
      const unhandled = vi.fn()
      process.on("unhandledRejection", unhandled)
      try {
        stub.disk.delete(A)
        stub.disk.set("/ws/moved.tokens.json", ink("#000000"))
        renamed(A, "/ws/moved.tokens.json")
        invalidateWorkspaceIndex()
        await flush()
      } finally {
        process.off("unhandledRejection", unhandled)
      }
      expect(unhandled).not.toHaveBeenCalled()
      expect(stub.shown).toEqual([
        `Could not save the active token set after the rename: ${why}`,
      ])
      expect(activeSet()).toEqual([uri("/ws/moved.tokens.json")])
      expect(state.get("tokenAtlas.activeSet")).toEqual([
        uri("/ws/moved.tokens.json"),
      ])
      expect(item.text).toBe("$(symbol-color) moved")
    },
  )

  it("follows a renamed resolver", async () => {
    const R = "/ws/app.resolver.json"
    stub.disk.set(R, resolver("App", { theme: { contexts: ["light"] } }))
    await register()
    await choose({ resolver: uri(R), input: { theme: "light" } })
    renamed(R, "/ws/renamed.resolver.json")
    await flush()
    expect(state.get("tokenAtlas.activeResolution")).toEqual({
      resolver: uri("/ws/renamed.resolver.json"),
      input: { theme: "light" },
    })
    expect(state.get("tokenAtlas.activeSetLabel")).toBe("App — theme: light")
  })
})
