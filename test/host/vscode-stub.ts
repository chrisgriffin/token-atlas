/**
 * A stand-in for the `vscode` module, just big enough to load the host's
 * workspace index under vitest: `vi.mock("vscode", () => import("./vscode-stub"))`.
 * Files live in `disk`, open documents in `workspace.textDocuments`, and
 * `stats` counts what the index asks the file system for, so a test can pin
 * how much work an event costs. `emit` fires the workspace events the index
 * subscribes to. `commands` and `applyEdit` are enough to run a command the
 * host registers and see the edit it makes, with `applyEditRefuses` standing
 * in for VS Code turning an edit down; `renameProviders` holds what F2 calls.
 */
import { minimatch } from "minimatch"

export class EventEmitter<T> {
  private listeners: Array<(e: T) => void> = []
  event = (listener: (e: T) => void) => {
    this.listeners.push(listener)
    return {
      dispose: () =>
        (this.listeners = this.listeners.filter(l => l !== listener)),
    }
  }
  fire(e: T): void {
    for (const l of this.listeners) l(e)
  }
  dispose(): void {
    this.listeners = []
  }
}

export class Uri {
  readonly scheme = "file"
  constructor(readonly path: string) {}
  get fsPath(): string {
    return this.path
  }
  toString(): string {
    return `file://${this.path}`
  }
  static file(path: string): Uri {
    return new Uri(path)
  }
  static parse(value: string): Uri {
    return new Uri(value.replace(/^file:\/\//, ""))
  }
  static joinPath(base: Uri, ...parts: string[]): Uri {
    const segments: string[] = []
    for (const s of [
      ...base.path.split("/"),
      ...parts.flatMap(p => p.split("/")),
    ]) {
      if (s === "..") segments.pop()
      else if (s && s !== ".") segments.push(s)
    }
    return new Uri(`/${segments.join("/")}`)
  }
}

export class RelativePattern {
  readonly baseUri: Uri
  constructor(
    base: Uri | { uri: Uri },
    readonly pattern: string,
  ) {
    this.baseUri = base instanceof Uri ? base : base.uri
  }
}

export class Position {
  constructor(
    readonly line: number,
    readonly character: number,
  ) {}
  translate(lines = 0, characters = 0) {
    return new Position(this.line + lines, this.character + characters)
  }
}

export class Range {
  readonly start: unknown
  readonly end: unknown
  constructor(start: unknown, end: unknown, ...rest: unknown[]) {
    // VS Code's `(startLine, startCharacter, endLine, endCharacter)` form.
    if (rest.length === 2) {
      this.start = new Position(start as number, end as number)
      this.end = new Position(rest[0] as number, rest[1] as number)
    } else {
      this.start = start
      this.end = end
    }
  }
  /** Whether `p` lies within this range, ends included, as in VS Code. */
  contains(p: Position): boolean {
    const [s, e] = [this.start as Position, this.end as Position]
    return comparePositions(s, p) <= 0 && comparePositions(p, e) <= 0
  }
  /** The overlap with `other`, or undefined when they do not touch. */
  intersection(other: Range): Range | undefined {
    const [s1, e1] = [this.start as Position, this.end as Position]
    const [s2, e2] = [other.start as Position, other.end as Position]
    const start = comparePositions(s1, s2) >= 0 ? s1 : s2
    const end = comparePositions(e1, e2) <= 0 ? e1 : e2
    return comparePositions(start, end) > 0 ? undefined : new Range(start, end)
  }
  /** Same start and same end, as in VS Code. */
  isEqual(other: Range): boolean {
    return (
      comparePositions(this.start as Position, other.start as Position) === 0 &&
      comparePositions(this.end as Position, other.end as Position) === 0
    )
  }
}

function comparePositions(a: Position, b: Position): number {
  return a.line - b.line || a.character - b.character
}

/** A selection in an editor: a range, anchored at `start`. */
export class Selection extends Range {}

export class Location {
  constructor(
    readonly uri: Uri,
    readonly range: Range,
  ) {}
}

/** Replacements by document; offsets are a stub document's `positionAt` characters. */
export class WorkspaceEdit {
  readonly replacements: Array<{ uri: Uri; range: Range; content: string }> = []
  replace(uri: Uri, range: Range, content: string): void {
    this.replacements.push({ uri, range, content })
  }
  /** The text edits for `uri`, as VS Code's `WorkspaceEdit.get` returns them. */
  get(uri: Uri): Array<{ range: Range; newText: string }> {
    return this.replacements
      .filter(r => r.uri.toString() === uri.toString())
      .map(r => ({ range: r.range, newText: r.content }))
  }
}

export class Diagnostic {
  source?: string
  code?: string
  tags?: number[]
  constructor(
    readonly range: Range,
    readonly message: string,
    readonly severity: number,
  ) {}
}

export class MarkdownString {
  supportHtml = false
  constructor(
    readonly value: string,
    readonly supportThemeIcons = false,
  ) {}
}

export class Hover {
  readonly contents: MarkdownString[]
  constructor(
    contents: MarkdownString,
    readonly range?: Range,
  ) {
    this.contents = [contents]
  }
}

export const CodeActionKind = { QuickFix: "quickfix" }

/** A quick fix: `edit` and `command` are set after construction, as in VS Code. */
export class CodeAction {
  edit?: WorkspaceEdit
  command?: { command: string; title: string; arguments?: unknown[] }
  diagnostics?: Diagnostic[]
  isPreferred?: boolean
  constructor(
    readonly title: string,
    readonly kind?: string,
  ) {}
}

/** One text replacement, as `TextEdit.replace` builds it. */
export class TextEdit {
  constructor(
    readonly range: Range,
    readonly newText: string,
  ) {}
  static replace(range: Range, newText: string): TextEdit {
    return new TextEdit(range, newText)
  }
}

/** RGBA, each channel 0–1. */
export class Color {
  constructor(
    readonly red: number,
    readonly green: number,
    readonly blue: number,
    readonly alpha: number,
  ) {}
}

export class ColorInformation {
  constructor(
    readonly range: Range,
    readonly color: Color,
  ) {}
}

export class ColorPresentation {
  textEdit?: TextEdit
  constructor(readonly label: string) {}
}

export class ThemeColor {
  constructor(readonly id: string) {}
}

export const DiagnosticSeverity = {
  Error: 0,
  Warning: 1,
  Information: 2,
  Hint: 3,
}
export const DiagnosticTag = { Unnecessary: 1, Deprecated: 2 }
export const ConfigurationTarget = {
  Global: 1,
  Workspace: 2,
  WorkspaceFolder: 3,
}

/** VS Code's own values: `Beside` is -2, `Active` -1. */
export const ViewColumn = { Beside: -2, Active: -1, One: 1, Two: 2 }

/** Every status bar message `window.setStatusBarMessage` showed, newest last. */
/** What each output channel holds, by name, and whether it was brought up. */
export const outputs = new Map<string, { text: string; shown: boolean }>()
export const statusBarMessages: Array<{ text: string; hideAfter?: number }> = []

/** The clipboard: `env.clipboard.writeText` replaces `text`. */
export const clipboard = { text: "" }
export const env = {
  clipboard: {
    async writeText(value: string) {
      clipboard.text = value
    },
    async readText() {
      return clipboard.text
    },
  },
}

export interface StubDocument {
  uri: Uri
  languageId: string
  version: number
  isClosed: boolean
  getText(): string
  positionAt(offset: number): Position
  offsetAt(position: Position): number
}

/** An open document over `path`: `edit` replaces its text, `close` closes it. */
export function openDocument(path: string, text: string, languageId = "json") {
  let current = text
  const doc: StubDocument = {
    uri: Uri.file(path),
    languageId,
    version: 1,
    isClosed: false,
    getText: () => current,
    positionAt: offset => new Position(0, offset),
    offsetAt: position => position.character,
  }
  /** Replace the text and fire the change event, as typing does. */
  const edit = (next: string) => {
    current = next
    doc.version++
    emit("onDidChangeTextDocument", { document: doc, contentChanges: [{}] })
  }
  workspace.textDocuments.push(doc)
  editors.set(doc.uri.toString(), edit)
  emit("onDidOpenTextDocument", doc)
  return {
    doc,
    edit,
    close() {
      doc.isClosed = true
      workspace.textDocuments.splice(workspace.textDocuments.indexOf(doc), 1)
      emit("onDidCloseTextDocument", doc)
    },
  }
}

/** A code document with real lines, as much of `TextDocument` as the providers read. */
export function codeDocument(
  text: string,
  languageId: string,
  path = "/ws/app.css",
) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map(m => m.index + 1)]
  const offsetAt = (p: Position) => starts[p.line] + p.character
  const positionAt = (offset: number) => {
    const line = starts.filter(s => s <= offset).length - 1
    return new Position(line, offset - starts[line])
  }
  return {
    uri: Uri.file(path),
    languageId,
    getText: (range?: Range) =>
      range
        ? text.slice(
            offsetAt(range.start as Position),
            offsetAt(range.end as Position),
          )
        : text,
    lineAt: (line: number) => ({ text: text.split("\n")[line] }),
    offsetAt,
    positionAt,
    getWordRangeAtPosition(position: Position, regex: RegExp) {
      const at = offsetAt(position)
      for (const m of text.matchAll(new RegExp(regex.source, "g"))) {
        const end = m.index + m[0].length
        if (m.index <= at && at <= end)
          return new Range(positionAt(m.index), positionAt(end))
      }
      return undefined
    },
  }
}

/** How `applyEdit` changes each open document's text, by URI. */
const editors = new Map<string, (next: string) => void>()

/** Every diagnostic collection created, by name, keyed by document URI. */
export const collections = new Map<string, Map<string, Diagnostic[]>>()

export const languages = {
  createDiagnosticCollection(name: string) {
    const entries = new Map<string, Diagnostic[]>()
    collections.set(name, entries)
    return {
      set: (uri: Uri, diagnostics: Diagnostic[]) =>
        entries.set(uri.toString(), diagnostics),
      delete: (uri: Uri) => entries.delete(uri.toString()),
      clear: () => entries.clear(),
      dispose: () => entries.clear(),
    }
  },
  registerCodeActionsProvider: () => ({ dispose: () => {} }),
  registerRenameProvider(_selector: unknown, provider: unknown) {
    renameProviders.push(provider)
    return { dispose: () => {} }
  },
  registerColorProvider(_selector: unknown, provider: unknown) {
    colorProviders.push(provider)
    return { dispose: () => {} }
  },
  registerCompletionItemProvider: (
    selector: unknown,
    provider: unknown,
    ...triggers: string[]
  ) => provide("completion", selector, provider, triggers),
  registerHoverProvider: (selector: unknown, provider: unknown) =>
    provide("hover", selector, provider),
  registerDefinitionProvider: (selector: unknown, provider: unknown) =>
    provide("definition", selector, provider),
  registerReferenceProvider: (selector: unknown, provider: unknown) =>
    provide("references", selector, provider),
  registerDocumentSymbolProvider: (selector: unknown, provider: unknown) =>
    provide("documentSymbols", selector, provider),
  registerWorkspaceSymbolProvider: (provider: unknown) =>
    provide("workspaceSymbols", undefined, provider),
  registerInlayHintsProvider: (selector: unknown, provider: unknown) =>
    provide("inlayHints", selector, provider),
}

/**
 * Every completion, hover, definition, references, symbol and inlay-hint
 * provider registered, newest last, so a test can call one as VS Code would.
 */
export const providers: Array<{
  kind: string
  selector: unknown
  provider: unknown
  triggers: string[]
}> = []
function provide(
  kind: string,
  selector: unknown,
  provider: unknown,
  triggers: string[] = [],
) {
  providers.push({ kind, selector, provider, triggers })
  return { dispose: () => {} }
}

/** Every color provider registered, so a test can ask it for swatches. */
export const colorProviders: unknown[] = []

/** Every rename provider registered, so a test can run F2 by hand. */
export const renameProviders: unknown[] = []

/**
 * Every command registered, by id, each as its own registration so a disposer
 * can tell it from a later one holding the same handler. `executeCommand`
 * runs one; an id nothing registered resolves when it is in `BUILT_INS` and
 * otherwise fails, as VS Code does, so a renamed id cannot pass silently.
 */
const registered = new Map<string, { run: (...args: unknown[]) => unknown }>()

/**
 * The VS Code built-in commands `src/` runs, which VS Code always has: each
 * resolves to `undefined` unless a test registered a handler for it. That
 * includes `<view id>.focus`, which VS Code generates for every contributed
 * view. Add an id here when the host starts running another built-in.
 */
const BUILT_INS = new Set([
  "editor.action.showReferences",
  "setContext",
  "tokenAtlas.tokens.focus",
  "vscode.executeReferenceProvider",
  "vscode.openWith",
  "workbench.action.focusActiveEditorGroup",
])

export const commands = {
  registerCommand(id: string, run: (...args: unknown[]) => unknown) {
    const registration = { run }
    registered.set(id, registration)
    return {
      // Only while this registration is still the live one for `id`, even
      // when a newer registration holds the very same handler.
      dispose: () =>
        registered.get(id) === registration && registered.delete(id),
    }
  },
  async executeCommand(id: string, ...args: unknown[]) {
    const registration = registered.get(id)
    if (registration) return registration.run(...args)
    if (BUILT_INS.has(id)) return undefined
    throw new Error(`command '${id}' not found`)
  },
}

/** Messages the host showed, newest last. */
export const shown: string[] = []
const show = async (message: string) => {
  shown.push(message)
  return undefined
}

/** Every `showTextDocument`, newest last: the document and its options. */
export const textEditorsShown: Array<{ uri: Uri; options: unknown }> = []

/** A text tab, as `window.tabGroups` lists it. */
export class TabInputText {
  constructor(readonly uri: Uri) {}
}
export class TabInputCustom {
  constructor(
    readonly uri: Uri,
    readonly viewType: string,
  ) {}
}
type Tab = { input: unknown; isDirty: boolean }
/** The active group's tabs, and every tab `tabGroups.close` closed. */
export const tabs: Tab[] = []
export const closedTabs: Tab[] = []

/** Every input box and quick pick shown, newest last, and what each answers. */
export const prompts = {
  inputBoxes: [] as unknown[],
  quickPicks: [] as Array<{ items: unknown; options: unknown }>,
  inputAnswer: undefined as string | undefined,
  pickAnswer: undefined as unknown,
}

export const StatusBarAlignment = { Left: 1, Right: 2 }
/** Every status bar item and tree view the host created, newest last. */
export interface StubStatusBarItem {
  alignment?: number
  priority?: number
  text: string
  tooltip: unknown
  command: unknown
  name: string | undefined
  visible: boolean
  show(): void
  hide(): void
  dispose(): void
}
export const statusBarItems: StubStatusBarItem[] = []
export interface StubTreeView {
  id: string
  treeDataProvider: unknown
  visible: boolean
  description: string | undefined
  reveals: Array<{ item: unknown; options: unknown }>
  reveal(item: unknown, options?: unknown): Promise<void>
  dispose(): void
}
export const treeViews: StubTreeView[] = []

export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 }
export class TreeItem {
  id?: string
  description?: string
  tooltip?: unknown
  contextValue?: string
  iconPath?: unknown
  command?: { command: string; title: string; arguments?: unknown[] }
  /** A label, or the resource a file item is named from. */
  constructor(
    readonly label: string | Uri,
    readonly collapsibleState?: number,
  ) {}
}
export class ThemeIcon {
  constructor(readonly id: string) {}
}
export const TextEditorRevealType = {
  Default: 0,
  InCenter: 1,
  InCenterIfOutsideViewport: 2,
  AtTop: 3,
}

export const CompletionItemKind = {
  Text: 0,
  Field: 4,
  Variable: 5,
  Color: 15,
  Reference: 17,
  EnumMember: 19,
}
export const CompletionItemTag = { Deprecated: 1 }
export class CompletionItem {
  detail?: string
  documentation?: string
  insertText?: string
  filterText?: string
  sortText?: string
  range?: Range
  tags?: number[]
  constructor(
    readonly label: string | { label: string; description?: string },
    readonly kind?: number,
  ) {}
}

export const SymbolKind = { Namespace: 2, Field: 7, Variable: 12 }
export class DocumentSymbol {
  children: DocumentSymbol[] = []
  constructor(
    readonly name: string,
    readonly detail: string,
    readonly kind: number,
    readonly range: Range,
    readonly selectionRange: Range,
  ) {}
}
export class SymbolInformation {
  constructor(
    readonly name: string,
    readonly kind: number,
    readonly containerName: string,
    readonly location: Location,
  ) {}
}

export class InlayHint {
  paddingLeft?: boolean
  tooltip?: unknown
  constructor(
    readonly position: Position,
    readonly label: string,
  ) {}
}

export const window = {
  tabGroups: {
    activeTabGroup: { tabs, activeTab: undefined as Tab | undefined },
    /** Every group: the stub has the active one only. */
    get all() {
      return [window.tabGroups.activeTabGroup]
    },
    async close(closing: Tab | Tab[]) {
      for (const tab of [closing].flat()) {
        closedTabs.push(tab)
        const i = tabs.indexOf(tab)
        if (i !== -1) tabs.splice(i, 1)
      }
      return true
    },
    /** Fired by `emit("onDidChangeTabs", { opened, closed, changed })`. */
    onDidChangeTabs: (listener: (e: unknown) => void) =>
      on("onDidChangeTabs")(listener),
  },
  /** What a channel holds is in `outputs`. */
  createOutputChannel(name: string) {
    const channel = { text: "", shown: false }
    outputs.set(name, channel)
    return {
      replace: (text: string) => void (channel.text = text),
      show: () => void (channel.shown = true),
      dispose: () => {},
    }
  },
  /** Each status bar item created, newest last, in `statusBarItems`. */
  createStatusBarItem(alignment?: number, priority?: number) {
    const item: StubStatusBarItem = {
      alignment,
      priority,
      text: "",
      tooltip: undefined,
      command: undefined,
      name: undefined,
      visible: false,
      show: () => void (item.visible = true),
      hide: () => void (item.visible = false),
      dispose: () => {},
    }
    statusBarItems.push(item)
    return item
  },
  /** Each tree view created, newest last, in `treeViews`; `reveals` logs `reveal`. */
  createTreeView(id: string, options: { treeDataProvider: unknown }) {
    const view: StubTreeView = {
      id,
      treeDataProvider: options.treeDataProvider,
      visible: false,
      description: undefined,
      reveals: [],
      async reveal(item: unknown, revealOptions?: unknown) {
        view.reveals.push({ item, options: revealOptions })
      },
      dispose: () => {},
    }
    treeViews.push(view)
    return view
  },
  /** Cancelled unless a test spies on it. */
  showWorkspaceFolderPick: async (_options?: unknown) =>
    undefined as { uri: Uri } | undefined,
  /** Cancelled unless a test spies on it. */
  showOpenDialog: async (_options?: unknown) => undefined as Uri[] | undefined,
  /** Cancelled unless a test spies on it. */
  showSaveDialog: async (_options?: unknown) => undefined as Uri | undefined,
  showInformationMessage: show,
  async showTextDocument(doc: { uri: Uri }, options?: unknown) {
    textEditorsShown.push({ uri: doc.uri, options })
    return { document: doc }
  },
  showWarningMessage: show,
  showErrorMessage: show,
  showInputBox: async (options?: unknown) => {
    prompts.inputBoxes.push(options)
    return prompts.inputAnswer
  },
  showQuickPick: async (items: unknown, options?: unknown) => {
    prompts.quickPicks.push({ items: await items, options })
    return prompts.pickAnswer
  },
  activeTextEditor: undefined,
  onDidChangeActiveTextEditor: (listener: (e: unknown) => void) =>
    on("onDidChangeActiveTextEditor")(listener),
  /** The editors on screen; a test pushes `{ document, setDecorations }` here. */
  visibleTextEditors: [] as unknown[],
  onDidChangeVisibleTextEditors: (listener: (e: unknown) => void) =>
    on("onDidChangeVisibleTextEditors")(listener),
  createTextEditorDecorationType: (options: unknown) => ({
    options,
    dispose: () => {},
  }),
  /** Every status bar message, newest last: its text and how long it shows. */
  setStatusBarMessage: (text: string, hideAfter?: number) => {
    statusBarMessages.push({ text, hideAfter })
    return { dispose: () => {} }
  },
  registerCustomEditorProvider(
    viewType: string,
    provider: unknown,
    options?: unknown,
  ) {
    customEditorProviders.push({ viewType, provider, options })
    return { dispose: () => {} }
  },
}

/** Every custom editor provider registered, by view type. */
export const customEditorProviders: Array<{
  viewType: string
  provider: unknown
  options: unknown
}> = []

export const disk = new Map<string, string>()
/** Every `workspace.openTextDocument`, by path, newest last. */
export const opened: string[] = []
export const stats = {
  findFiles: 0,
  readFile: 0,
  findFilesArgs: [] as unknown[],
}
/** Set to make `applyEdit` refuse, as VS Code does an edit on a stale version. */
export const applyEditRefuses = { value: false }
/** `tokenAtlas.*` values: `global`, then one set per workspace folder path. */
export const settings: {
  global: Record<string, unknown>
  folders: Record<string, Record<string, unknown>>
} = {
  global: {},
  folders: {},
}

const listeners = new Map<string, Array<(e: unknown) => void>>()
const on =
  (name: string) =>
  (listener: (e: unknown) => void): { dispose(): void } => {
    listeners.set(name, [...(listeners.get(name) ?? []), listener])
    return { dispose: () => {} }
  }

export function emit(name: string, payload?: unknown): void {
  for (const l of listeners.get(name) ?? []) l(payload)
}

/** Back to an empty workspace with one folder at `/ws`. */
export function reset(): void {
  disk.clear()
  listeners.clear()
  editors.clear()
  registered.clear()
  renameProviders.length = 0
  colorProviders.length = 0
  statusBarMessages.length = 0
  outputs.clear()
  clipboard.text = ""
  window.visibleTextEditors.length = 0
  shown.length = 0
  textEditorsShown.length = 0
  tabs.length = 0
  closedTabs.length = 0
  opened.length = 0
  prompts.inputBoxes.length = 0
  prompts.quickPicks.length = 0
  prompts.inputAnswer = undefined
  prompts.pickAnswer = undefined
  applyEditRefuses.value = false
  collections.clear()
  workspace.textDocuments.length = 0
  workspace.workspaceFolders = [{ uri: Uri.file("/ws"), name: "ws", index: 0 }]
  settings.global = {}
  settings.folders = {}
  stats.findFiles = 0
  stats.readFile = 0
  stats.findFilesArgs = []
  providers.length = 0
  statusBarItems.length = 0
  treeViews.length = 0
  window.tabGroups.activeTabGroup.activeTab = undefined
}

const tick = () => new Promise(r => setImmediate(r))

/** As VS Code reads a glob: a brace around one pattern is that pattern. */
const matches = (path: string, glob: string) =>
  minimatch(path, glob.replace(/^\{([^,]*)\}$/, "$1"), { dot: true })

export enum FileType {
  Unknown = 0,
  File = 1,
  Directory = 2,
}

export const workspace = {
  textDocuments: [] as StubDocument[],
  workspaceFolders: [] as
    | Array<{ uri: Uri; name: string; index: number }>
    | undefined,
  getConfiguration(_section?: string, scope?: Uri | { uri: Uri }) {
    const uri = scope instanceof Uri ? scope : scope?.uri
    const folder =
      uri &&
      workspace.workspaceFolders?.find(f => uri.path.startsWith(f.uri.path))
    const values = {
      ...settings.global,
      ...(folder ? settings.folders[folder.uri.path] : {}),
    }
    return {
      get: <T>(key: string): T | undefined => values[key] as T | undefined,
    }
  },
  async findFiles(include: string | RelativePattern, exclude?: string | null) {
    stats.findFiles++
    stats.findFilesArgs.push({ include, exclude })
    await tick()
    const base = typeof include === "string" ? "/" : `${include.baseUri.path}/`
    const glob = typeof include === "string" ? include : include.pattern
    return [...disk.keys()]
      .filter(p => {
        const inside = p.startsWith(base) && p.slice(base.length)
        return (
          inside &&
          matches(inside, glob) &&
          !(exclude && matches(inside, exclude))
        )
      })
      .map(p => Uri.file(p))
  },
  fs: {
    async stat(uri: Uri) {
      const text = disk.get(uri.path)
      if (text !== undefined) return { size: text.length, type: FileType.File }
      if ([...disk.keys()].some(p => p.startsWith(`${uri.path}/`)))
        return { size: 0, type: FileType.Directory }
      throw new Error(`ENOENT ${uri.path}`)
    },
    /** The files and folders directly in `uri`, as `disk` holds them. */
    async readDirectory(uri: Uri): Promise<[string, FileType][]> {
      const base = `${uri.path}/`
      const inside = [...disk.keys()].filter(p => p.startsWith(base))
      return [
        ...new Set(inside.map(p => p.slice(base.length).split("/")[0])),
      ].map(name => [
        name,
        disk.has(base + name) ? FileType.File : FileType.Directory,
      ])
    },
    async readFile(uri: Uri) {
      stats.readFile++
      await tick()
      const text = disk.get(uri.path)
      if (text === undefined) throw new Error(`ENOENT ${uri.path}`)
      return Buffer.from(text)
    },
    /** Writes `content` to `disk`, as text. */
    async writeFile(uri: Uri, content: Uint8Array) {
      disk.set(uri.path, Buffer.from(content).toString("utf8"))
    },
  },
  async openTextDocument(uri: Uri) {
    opened.push(uri.path)
    const open = workspace.textDocuments.find(
      d => d.uri.toString() === uri.toString(),
    )
    if (open) return open
    const text = disk.get(uri.path)
    if (text === undefined) throw new Error(`ENOENT ${uri.path}`)
    return openDocument(uri.path, text).doc
  },
  /** Applies each document's replacements back to front, so offsets hold. */
  async applyEdit(edit: WorkspaceEdit) {
    if (applyEditRefuses.value) return false
    const byDoc = new Map<string, typeof edit.replacements>()
    for (const r of edit.replacements)
      byDoc.set(r.uri.toString(), [...(byDoc.get(r.uri.toString()) ?? []), r])
    for (const [key, replacements] of byDoc) {
      const doc = workspace.textDocuments.find(d => d.uri.toString() === key)
      if (!doc) return false
      let text = doc.getText()
      const at = (p: unknown) => (p as Position).character
      for (const r of replacements.sort(
        (a, b) => at(b.range.start) - at(a.range.start),
      ))
        text =
          text.slice(0, at(r.range.start)) +
          r.content +
          text.slice(at(r.range.end))
      editors.get(key)!(text)
    }
    return true
  },
  asRelativePath: (uri: Uri) => uri.path.replace(/^\/ws\//, ""),
  getWorkspaceFolder: (uri: Uri) =>
    workspace.workspaceFolders?.find(f =>
      uri.path.startsWith(`${f.uri.path}/`),
    ),
  createFileSystemWatcher: () => ({
    onDidChange: on("watcher.change"),
    onDidCreate: on("watcher.create"),
    onDidDelete: on("watcher.delete"),
    dispose: () => {},
  }),
  onDidChangeTextDocument: on("onDidChangeTextDocument"),
  onDidCloseTextDocument: on("onDidCloseTextDocument"),
  onDidOpenTextDocument: on("onDidOpenTextDocument"),
  onDidChangeWorkspaceFolders: on("onDidChangeWorkspaceFolders"),
  onDidChangeConfiguration: on("onDidChangeConfiguration"),
  onDidRenameFiles: on("onDidRenameFiles"),
}
