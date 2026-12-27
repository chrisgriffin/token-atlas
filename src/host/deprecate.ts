/**
 * Carrying a deprecation out (#28), the write side of what diagnostics.ts
 * reads: deprecate a token with a reason and a replacement, move one use at a
 * time onto that replacement with a quick fix, list every use that is left,
 * and say how many remain before removing the token.
 *
 * The replacement is the first `{reference}` in the `$deprecated` reason
 * (docs/adr/ADR-003-deprecation-replacement.md). Every use offered or counted
 * here is one the existing readers already report — `deprecatedReferences`
 * in token files, `tokenUsages` (as the strike-through does) in code — so no
 * third matcher decides what counts. A quick fix is per use on purpose: a
 * replacement need not be value-identical, so nothing here sweeps a workspace.
 *
 * The write side is behind `tokenAtlas.deprecationWorkflow`, off by default:
 * with it off the commands refuse and the quick fix is not
 * offered. Reading `$deprecated` — the hover, the strike-through — is not,
 * and neither is the visual editor's removal guard on an already-deprecated
 * token: `mayDelete` runs `mayRemove` before it reads the setting.
 * With it on, deleting a token that is still used offers to deprecate it
 * instead, and rename keeps the old name (rename.ts).
 */
import * as vscode from "vscode"
import {
  findNodeAtLocation,
  getLocation,
  parseTree,
  type Node,
} from "jsonc-parser"
import {
  aliasCandidates,
  combineEdits,
  computeDeleteEdits,
  computeDeprecateEdits,
  computeRetargetEdits,
  deprecatedReferences,
  deprecation,
  deprecationReplacement,
  indexTokens,
  inlineSources,
  isGeneratedCode,
  nodePath,
  parseTokens,
  replacementKey,
  retargetIdentifier,
  tokenReferences,
  tokenUsages,
  type Edit,
  type Fragment,
  type TokenDocumentModel,
  type TokenNode,
} from "../core"
import { codeUsages } from "./codeUsages"
import { codeLanguage, CODE_SELECTOR } from "./exportFeatures"
import { TokenEditorProvider } from "./tokenEditorProvider"
import {
  TOKEN_SELECTOR,
  buildWorkspaceIndex,
  isResolverDocument,
  isTokenDocument,
  keyRange,
  reachOf,
  localScopeFor,
  rowTarget,
  type IndexedToken,
  type Reach,
} from "./workspaceIndex"

/** Whether the deprecation workflow is on: `tokenAtlas.deprecationWorkflow`, off by default. */
export function deprecationWorkflow(): boolean {
  return (
    vscode.workspace
      .getConfiguration("tokenAtlas")
      .get<boolean>("deprecationWorkflow") ?? false
  )
}

/** Says why a workflow command did nothing while the setting is off. */
function workflowOff(): boolean {
  if (deprecationWorkflow()) return false
  void vscode.window.showInformationMessage(
    "The deprecation workflow is off. Turn on the tokenAtlas.deprecationWorkflow setting to use it.",
  )
  return true
}

/** Every token in the workspace index, except those from `uri` — as diagnostics resolves. */
function externalFor(
  ws: Map<string, IndexedToken>,
  uri?: vscode.Uri,
): Map<string, TokenNode> {
  const here = uri?.toString()
  const out = new Map<string, TokenNode>()
  for (const [key, hit] of ws)
    if (hit.uri.toString() !== here) out.set(key, hit.token)
  return out
}

/** The reference string at `path`, quotes excluded: where diagnostics strikes it through. */
function stringRange(
  document: vscode.TextDocument,
  root: Node | undefined,
  path: Array<string | number>,
  base = 0,
): vscode.Range | undefined {
  const node = root && findNodeAtLocation(root, path)
  if (!node) return undefined
  return new vscode.Range(
    document.positionAt(base + node.offset + 1),
    document.positionAt(base + node.offset + node.length - 1),
  )
}

/** The fragments of `document` that hold tokens: the whole file, or a resolver's inline sources. */
function fragmentsOf(document: vscode.TextDocument): Fragment[] {
  if (isTokenDocument(document))
    return [{ text: document.getText(), path: [], offset: 0 }]
  return isResolverDocument(document) ? inlineSources(document.getText()) : []
}

type Reader<R> = (
  model: TokenDocumentModel,
  external?: Map<string, TokenNode>,
  localScope?: (key: string) => boolean,
) => R[]

/**
 * The references in one token document or resolver that `read` reports —
 * `deprecatedReferences` or `tokenReferences` — each with its range in `document`. A
 * whole token file resolves against the index minus itself and its
 * active-set scope, as its diagnostics do; an inline resolver source against
 * the whole index.
 */
function usesIn<R extends { path: Array<string | number>; reference: string }>(
  document: vscode.TextDocument,
  ws: Map<string, IndexedToken>,
  read: Reader<R>,
): Array<{ ref: R; range: vscode.Range; fragment: Fragment }> {
  const out: Array<{ ref: R; range: vscode.Range; fragment: Fragment }> = []
  const whole = isTokenDocument(document)
  const external = externalFor(ws, whole ? document.uri : undefined)
  const scope = whole ? localScopeFor(document.uri) : undefined
  for (const fragment of fragmentsOf(document)) {
    const root = parseTree(fragment.text)
    for (const ref of read(parseTokens(fragment.text), external, scope)) {
      const range = stringRange(document, root, ref.path, fragment.offset)
      if (range) out.push({ ref, range, fragment })
    }
  }
  return out
}

/** Whether `key` is deprecated in the workspace index — what a code use is judged against. */
function deprecatedInIndex(
  ws: Map<string, IndexedToken>,
  key: string,
): boolean {
  const token = ws.get(key)?.token
  return token !== undefined && deprecation(token) !== undefined
}

/** One place a token is used, and which token. */
interface Use {
  key: string
  location: vscode.Location
}

/**
 * Every remaining use of the deprecated tokens `keys` of `document`: each
 * `{reference}` or `$ref` to it in a token file or a resolver's inline tokens,
 * and each use of its exported name in code. Read from
 * the workspace's files rather than its open editors, so a file nobody has
 * opened counts. A declaration in exported code defines the name, and a
 * comment mentions it; neither is a use. The list and the removal guard both
 * count with this, so they cannot disagree about "unused".
 */
async function deprecatedUses(
  document: vscode.TextDocument,
  keys: string[],
): Promise<Use[]> {
  if (!keys.length) return []
  const ws = await buildWorkspaceIndex()
  const wanted = new Set(keys)
  const reach = await reachOf(document)
  const out = await fileUses(reach, doc =>
    usesIn(doc, ws, deprecatedReferences).filter(({ ref }) =>
      wanted.has(ref.reference),
    ),
  )
  if (!reach.code) return out
  const inCode = keys.filter(key => deprecatedInIndex(ws, key))
  return [...out, ...(await codeUses(ws, inCode))]
}

/**
 * Every use of the tokens `keys` defined in `document`, deprecated or not: the
 * delete prompt's count. The same readers as deprecatedUses, with
 * every reference rather than only the deprecated ones; a file that defines
 * a key itself resolves its references to its own token (invariant 4), so
 * they are not uses of this one.
 */
async function tokenUses(
  document: vscode.TextDocument,
  keys: string[],
): Promise<Use[]> {
  if (!keys.length) return []
  const ws = await buildWorkspaceIndex()
  const wanted = new Set(keys)
  const self = document.uri.toString()
  const reach = await reachOf(document)
  const out = await fileUses(reach, doc => {
    const own = new Map<Fragment, Map<string, TokenNode>>()
    const defines = (fragment: Fragment, key: string) => {
      const tokens =
        own.get(fragment) ?? indexTokens(parseTokens(fragment.text))
      own.set(fragment, tokens)
      return tokens.has(key)
    }
    return usesIn(doc, ws, tokenReferences).filter(
      ({ ref, fragment }) =>
        wanted.has(ref.reference) &&
        (doc.uri.toString() === self || !defines(fragment, ref.reference)),
    )
  })
  return reach.code ? [...out, ...(await codeUses(ws, keys))] : out
}

/** The uses `pick` finds in the token files and resolvers of `reach`, read from the workspace's files. */
async function fileUses(
  { files, resolvers }: Reach,
  pick: (
    doc: vscode.TextDocument,
  ) => Array<{ ref: { reference: string }; range: vscode.Range }>,
): Promise<Use[]> {
  const out: Use[] = []
  for (const { uri } of [...files, ...resolvers]) {
    let doc: vscode.TextDocument
    try {
      doc = await vscode.workspace.openTextDocument(uri)
    } catch {
      continue // unreadable file — skip
    }
    for (const { ref, range } of pick(doc))
      out.push({
        key: ref.reference,
        location: new vscode.Location(uri, range),
      })
  }
  return out
}

/**
 * The uses of each key's exported name in code: the files
 * Find References has a use in, each confirmed by the reader the
 * strike-through uses, which skips comments and declarations.
 */
async function codeUses(
  ws: Map<string, IndexedToken>,
  wanted: string[],
): Promise<Use[]> {
  if (!wanted.length) return []
  const out: Use[] = []
  const keys = [...ws.keys()]
  const byFile = new Map<string, vscode.Uri>()
  const usages = await codeUsages(keys)
  for (const usage of wanted.flatMap(key => usages.get(key) ?? [])) {
    if (!usage.declaration)
      byFile.set(usage.location.uri.toString(), usage.location.uri)
  }
  const among = new Set(wanted)
  for (const uri of byFile.values()) {
    let doc: vscode.TextDocument
    try {
      doc = await vscode.workspace.openTextDocument(uri)
    } catch {
      continue
    }
    const pick = (k: string) => (among.has(k) ? k : undefined)
    for (const u of tokenUsages(doc.getText(), keys, pick, codeLanguage(doc))) {
      const range = new vscode.Range(
        u.line,
        u.character,
        u.line,
        u.character + u.length,
      )
      out.push({ key: u.value, location: new vscode.Location(uri, range) })
    }
  }
  return out
}

/** The token whose key (or anything inside it) is at `position`, with the fragment it is in. */
function tokenAt(
  document: vscode.TextDocument,
  position: vscode.Position,
): { path: string[]; fragment: Fragment } | undefined {
  const offset = document.offsetAt(position)
  const fragment = fragmentsOf(document).find(
    f => offset >= f.offset && offset <= f.offset + f.text.length,
  )
  if (!fragment) return undefined
  const at = getLocation(document.getText(), offset).path.slice(
    fragment.path.length,
  )
  const names = nodePath(at)
  const local = indexTokens(parseTokens(fragment.text))
  for (let i = names.length; i > 0; i--) {
    if (local.has(names.slice(0, i).join(".")))
      return { path: names.slice(0, i), fragment }
  }
  return undefined
}

/**
 * Where a deprecate or remove command acts: the visual editor row it was
 * right-clicked on, its arguments, else the token under the cursor.
 */
async function targetOf(
  uri: unknown,
  path: unknown,
): Promise<
  | { document: vscode.TextDocument; path: string[]; fragment: Fragment }
  | undefined
> {
  const row = rowTarget(uri)
  if (row) ({ uri, path } = row)
  if (uri instanceof vscode.Uri && Array.isArray(path)) {
    const document = await vscode.workspace.openTextDocument(uri)
    const fragment = fragmentsOf(document).find(f =>
      indexTokens(parseTokens(f.text)).has(path.join(".")),
    )
    return fragment ? { document, path: path.map(String), fragment } : undefined
  }
  const editor = vscode.window.activeTextEditor
  const found = editor && tokenAt(editor.document, editor.selection.active)
  return found && editor ? { document: editor.document, ...found } : undefined
}

function applyIn(
  edit: vscode.WorkspaceEdit,
  document: vscode.TextDocument,
  edits: Edit[],
  base = 0,
) {
  for (const e of edits) {
    edit.replace(
      document.uri,
      new vscode.Range(
        document.positionAt(base + e.offset),
        document.positionAt(base + e.offset + e.length),
      ),
      e.content,
    )
  }
}

/** Asks before removing a token that is still used; replaceable by the integration tests. */
let confirmRemoval = async (message: string): Promise<boolean> =>
  (await TokenEditorProvider.ask(message, ["Remove"])) === "Remove"

/** Not a public API: lets `test/integration/` answer the removal prompt and see its text. */
export function setRemovalPrompt(
  prompt: (message: string) => Promise<boolean>,
): () => void {
  const previous = confirmRemoval
  confirmRemoval = prompt
  return () => {
    confirmRemoval = previous
  }
}

/**
 * Whether removing the token at `path` may go ahead: always for one that is
 * not deprecated, silently for a deprecated one nothing uses, and only after
 * a warning naming the count for one still in use.
 */
async function mayRemove(
  document: vscode.TextDocument,
  path: string[],
  text = document.getText(),
) {
  const key = path.join(".")
  const token = indexTokens(parseTokens(text)).get(key)
  if (!token || !deprecation(token)) return true
  const uses = (await deprecatedUses(document, [key])).length
  if (!uses) return true
  return confirmRemoval(
    `"${key}" is deprecated and still has ${uses} ${uses === 1 ? "use" : "uses"}. Remove it anyway?`,
  )
}

const INSTEAD = "Deprecate instead"
const ANYWAY = "Delete anyway"

/** The delete prompt's answer: deprecate (with a reason and replacement when given), or delete. */
export type DeleteAnswer =
  | { action: "deprecate"; reason?: string; replacement?: string }
  | { action: "delete" }
  | undefined

/** Asks before deleting a token that is still used; replaceable by the integration tests. */
let askDelete = async (
  message: string,
  buttons: string[] = [INSTEAD, ANYWAY],
): Promise<DeleteAnswer> => {
  const picked = await TokenEditorProvider.ask(message, buttons, INSTEAD)
  if (picked === INSTEAD) return { action: "deprecate" }
  return picked === undefined ? undefined : { action: "delete" }
}

/** Not a public API: lets `test/integration/` answer the delete prompt and see its text. */
export function setDeletePrompt(
  prompt: (message: string, buttons?: string[]) => Promise<DeleteAnswer>,
): () => void {
  const previous = askDelete
  askDelete = prompt
  return () => {
    askDelete = previous
  }
}

/** How many reason boxes askDeprecation has opened. */
let reasonBoxes = 0

/**
 * Run the deprecate flow after the delete prompt's Deprecate instead, then
 * focus the editor only if it asked nothing: a reason box hands focus back as
 * it closes, or leaves it where the user moved it, as in the side bar (#181).
 */
async function focusUnlessAsked(run: () => Promise<unknown>) {
  const before = reasonBoxes
  await run()
  if (reasonBoxes === before) await TokenEditorProvider.focusEditor()
}

/**
 * Whether deleting the node at `path` from the visual editor may go ahead. A
 * deprecated token still in use asks as mayRemove does, setting or not. With
 * the deprecation workflow on, a token that is not deprecated and still has
 * uses offers Deprecate instead / Delete anyway / Cancel; Cancel,
 * and Deprecate instead, leave it in place.
 */
export async function mayDelete(
  document: vscode.TextDocument,
  path: string[],
): Promise<boolean> {
  if (!(await mayRemove(document, path))) return false
  if (!deprecationWorkflow()) return true
  const key = path.join(".")
  const token = indexTokens(parseTokens(document.getText())).get(key)
  if (!token || deprecation(token)) return true
  const uses = (await tokenUses(document, [key])).length
  if (!uses) return true
  const answer = await askDelete(
    `"${key}" still has ${uses} ${uses === 1 ? "use" : "uses"}. Deprecate it instead?`,
  )
  if (answer?.action === "delete") return true
  if (answer?.action === "deprecate") {
    await focusUnlessAsked(() =>
      deprecate(document.uri, path, answer.reason, answer.replacement),
    )
  }
  return false
}

/** The tokens of `document` at `paths`, by key; one that has gone is left out. */
function tokensAt(document: vscode.TextDocument, paths: string[][]) {
  const all = indexTokens(parseTokens(document.getText()))
  return new Map(
    paths.flatMap(path => {
      const key = path.join(".")
      const token = all.get(key)
      return token ? [[key, token] as const] : []
    }),
  )
}

/** What a prompt calls the tokens it is about: the one by name, or how many. */
const named = (keys: string[]) =>
  keys.length === 1 ? keys[0] : `${keys.length} tokens`

/**
 * Whether deleting the tokens at `paths` from the visual editor's table may go
 * ahead (#177). It always asks, once, with the number going and the uses
 * mayDelete would name, leaving out a use inside a token that is going too.
 * Where mayDelete offers to deprecate instead, so does this, for all of them.
 */
export async function mayDeleteAll(
  document: vscode.TextDocument,
  paths: string[][],
): Promise<boolean> {
  const tokens = tokensAt(document, paths)
  const keys = [...tokens.keys()]
  if (!keys.length) return false
  const old = keys.filter(key => deprecation(tokens.get(key)!))
  const current = keys.filter(key => !old.includes(key))
  const going = tokenRanges(document, [...tokens.values()])
  const here = document.uri.toString()
  const left = ({ location }: Use) =>
    location.uri.toString() !== here ||
    !going.some(range => range.contains(location.range.start))
  const oldUses = (await deprecatedUses(document, old)).filter(left)
  const uses = deprecationWorkflow()
    ? (await tokenUses(document, current)).filter(left)
    : []
  const n = oldUses.length + uses.length
  const used = new Set([...oldUses, ...uses].map(use => use.key)).size
  const which =
    keys.length === 1
      ? "It still has"
      : `${used} of them still ${used === 1 ? "has" : "have"}`
  const answer = await askDelete(
    `Delete ${keys.length === 1 ? `"${keys[0]}"` : named(keys)}?` +
      (n ? ` ${which} ${n} ${n === 1 ? "use" : "uses"}.` : ""),
    !n ? ["Delete"] : uses.length ? [INSTEAD, ANYWAY] : [ANYWAY],
  )
  if (answer?.action === "deprecate") {
    await focusUnlessAsked(() =>
      deprecateAll(document, paths, answer.reason, answer.replacement),
    )
  }
  return answer?.action === "delete"
}

/** Where each of `tokens` is in `document`, its key included. */
function tokenRanges(document: vscode.TextDocument, tokens: TokenNode[]) {
  const root = parseTree(document.getText())!
  return tokens.map(token => {
    const { offset, length } = findNodeAtLocation(root, token.path)!.parent!
    return new vscode.Range(
      document.positionAt(offset),
      document.positionAt(offset + length),
    )
  })
}

/**
 * Deprecate every token at `paths` with one reason and one replacement, as one
 * undo step (#177). One already deprecated keeps the reason it has.
 */
export async function deprecateAll(
  document: vscode.TextDocument,
  paths: string[][],
  reason?: string,
  replacement?: string,
): Promise<boolean> {
  if (workflowOff()) return false
  const tokens = new Map(
    [...tokensAt(document, paths)].filter(([, token]) => !deprecation(token)),
  )
  if (!tokens.size) return false
  const asked =
    reason === undefined
      ? await askDeprecation(
          document,
          indexTokens(parseTokens(document.getText())),
          tokens,
        )
      : { reason, replacement }
  if (!asked) return false
  // The prompts leave the file open to change: only what is still there and
  // still not deprecated, so a reason written meanwhile is kept.
  const still = [...tokensAt(document, paths)].filter(
    ([key, token]) => tokens.has(key) && !deprecation(token),
  )
  const edit = new vscode.WorkspaceEdit()
  applyIn(
    edit,
    document,
    combineEdits(
      document.getText(),
      still.map(
        ([, { path }]) =>
          text =>
            computeDeprecateEdits(text, path, asked.reason, asked.replacement),
      ),
    ),
  )
  return vscode.workspace.applyEdit(edit)
}

/**
 * Asks for the reason, then the replacement: one of the tokens every one of
 * `tokens` could be replaced by, `local` being the tokens beside them.
 */
async function askDeprecation(
  document: vscode.TextDocument,
  local: Map<string, TokenNode>,
  tokens: Map<string, TokenNode>,
  current = "",
): Promise<{ reason: string; replacement: string } | undefined> {
  const what = named([...tokens.keys()])
  reasonBoxes++
  const reason = await vscode.window.showInputBox({
    title: `Deprecate ${what}`,
    placeHolder: "Deprecation reason (optional)…",
    // VS Code appends "(Press 'Enter' to confirm or 'Escape' to cancel)" to the prompt.
    prompt: "Optional. Shown wherever the token is used.",
    value: current,
  })
  if (reason === undefined) return undefined
  const ws = await buildWorkspaceIndex()
  const all = new Map([...externalFor(ws, document.uri), ...local])
  let candidates = [...all.values()]
  for (const [key, token] of tokens)
    candidates = aliasCandidates(candidates, key, token.type, all)
  // The list opens on its first item (`picked` counts only in a multi-select
  // list), so the token the reason names leads: Enter keeps what was typed.
  const own = replacementKey(reason)
  const item = (key: string, type?: string) => ({
    label: key,
    description: type,
    key,
  })
  const items: Array<vscode.QuickPickItem & { key: string }> = [
    ...(own === undefined ? [] : [item(own, all.get(own)?.type)]),
    { label: "No replacement", key: "" },
    ...candidates
      .map(t => item(t.path.join("."), t.type))
      .filter(i => i.key !== own),
  ]
  const picked = await vscode.window.showQuickPick(items, {
    title: `Replace ${what} with`,
    placeHolder: "Replacement token",
  })
  return picked && { reason, replacement: picked.key }
}

/**
 * Deprecate a token with a reason and an optional replacement. From the
 * editor it asks for both; `test/integration/` passes them as arguments. The
 * edit is the core's `$deprecated` line alone (invariant 1).
 */
async function deprecate(
  uri?: unknown,
  path?: unknown,
  reason?: unknown,
  replacement?: unknown,
) {
  if (workflowOff()) return false
  const target = await targetOf(uri, path)
  if (!target) {
    void vscode.window.showInformationMessage(
      "Put the cursor on a token to deprecate it.",
    )
    return false
  }
  const { document, fragment } = target
  const key = target.path.join(".")
  const local = indexTokens(parseTokens(fragment.text))
  const token = local.get(key)!
  const current = typeof token.deprecated === "string" ? token.deprecated : ""
  const asked =
    typeof reason === "string"
      ? {
          reason,
          replacement:
            typeof replacement === "string" ? replacement : undefined,
        }
      : await askDeprecation(document, local, new Map([[key, token]]), current)
  if (!asked) return false
  const edit = new vscode.WorkspaceEdit()
  applyIn(
    edit,
    document,
    computeDeprecateEdits(
      fragment.text,
      target.path,
      asked.reason,
      asked.replacement,
    ),
    fragment.offset,
  )
  return vscode.workspace.applyEdit(edit)
}

/** List the remaining uses of a deprecated token in the references view; returns them too. */
async function findUses(uri?: unknown, path?: unknown) {
  if (workflowOff()) return []
  const target = await targetOf(uri, path)
  if (!target) {
    void vscode.window.showInformationMessage(
      "Put the cursor on a deprecated token first.",
    )
    return []
  }
  const key = target.path.join(".")
  const token = indexTokens(parseTokens(target.fragment.text)).get(key)!
  if (!deprecation(token)) {
    void vscode.window.showInformationMessage(`"${key}" is not deprecated.`)
    return []
  }
  const uses = (await deprecatedUses(target.document, [key])).map(
    use => use.location,
  )
  if (!uses.length) {
    void vscode.window.showInformationMessage(
      `"${key}" has no remaining uses: it can be removed.`,
    )
    return uses
  }
  const at = keyRange(target.document, [
    ...target.fragment.path,
    ...target.path,
  ])
  // The peek opens the file as text; from a visual editor row, mark it so
  // `tokenAtlas.defaultEditor` does not swap that tab straight back.
  if (rowTarget(uri)) TokenEditorProvider.preferText(target.document.uri)
  void vscode.commands.executeCommand(
    "editor.action.showReferences",
    target.document.uri,
    at?.start ?? new vscode.Position(0, 0),
    uses,
  )
  return uses
}

/** Remove a deprecated token, warning first while it is still used. Returns whether it went. */
async function remove(uri?: unknown, path?: unknown) {
  if (workflowOff()) return false
  const target = await targetOf(uri, path)
  if (!target) {
    void vscode.window.showInformationMessage(
      "Put the cursor on a deprecated token to remove it.",
    )
    return false
  }
  const { document, fragment } = target
  const key = target.path.join(".")
  if (!deprecation(indexTokens(parseTokens(fragment.text)).get(key)!)) {
    void vscode.window.showInformationMessage(
      `"${key}" is not deprecated. Deprecate it first, move its uses, then remove it.`,
    )
    return false
  }
  if (!(await mayRemove(document, target.path, fragment.text))) return false
  const edit = new vscode.WorkspaceEdit()
  applyIn(
    edit,
    document,
    computeDeleteEdits(fragment.text, target.path),
    fragment.offset,
  )
  const removed = await vscode.workspace.applyEdit(edit)
  // Outside the editor's intent queue, so its detail panel is told here.
  if (removed)
    TokenEditorProvider.notify(document.uri, {
      type: "deleted",
      path: [...fragment.path.map(String), ...target.path],
    })
  return removed
}

/**
 * The lightbulb on a struck-through use whose deprecated token names a
 * replacement that resolves: switch that one use to it. Attached to the
 * `deprecated-token` hint diagnostics.ts already reports there.
 */
class ReplacementFixProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix]

  async provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range,
    context: vscode.CodeActionContext,
  ): Promise<vscode.CodeAction[]> {
    const hints = context.diagnostics.filter(
      d =>
        d.source === "Token Atlas" &&
        d.code === "deprecated-token" &&
        d.range.intersection(range),
    )
    if (!hints.length || !deprecationWorkflow()) return []
    const ws = await buildWorkspaceIndex()
    const actions: vscode.CodeAction[] = []
    const offer = (
      from: string,
      to: string,
      at: vscode.Range,
      build: (e: vscode.WorkspaceEdit) => void,
    ) => {
      const action = new vscode.CodeAction(
        `Replace {${from}} with {${to}}`,
        vscode.CodeActionKind.QuickFix,
      )
      action.edit = new vscode.WorkspaceEdit()
      build(action.edit)
      action.diagnostics = hints.filter(d => d.range.intersection(at))
      // Not isPreferred, like the legacy fix: Auto Fix would apply it unasked.
      actions.push(action)
    }

    const language = codeLanguage(document)
    if (language) {
      if (isGeneratedCode(document.getText())) return [] // the export tool's to rewrite, as rename leaves it
      const lookup = (k: string) => ws.get(k)?.token
      const pick = (k: string) => {
        const token = lookup(k)
        const next = token && deprecationReplacement(token, lookup)
        return next?.token ? { key: k, next: next.key } : undefined
      }
      for (const u of tokenUsages(
        document.getText(),
        ws.keys(),
        pick,
        language,
      )) {
        const at = new vscode.Range(
          u.line,
          u.character,
          u.line,
          u.character + u.length,
        )
        if (!at.intersection(range)) continue
        const text = retargetIdentifier(
          document.getText(at),
          u.value.key,
          u.value.next,
        )
        if (text !== undefined)
          offer(u.value.key, u.value.next, at, e =>
            e.replace(document.uri, at, text),
          )
      }
      return actions
    }

    for (const { ref, range: at, fragment } of usesIn(
      document,
      ws,
      deprecatedReferences,
    )) {
      if (!ref.replacement || !at.intersection(range)) continue
      const edits = computeRetargetEdits(
        fragment.text,
        ref.path,
        ref.reference,
        ref.replacement,
      )
      if (edits.length)
        offer(ref.reference, ref.replacement, at, e =>
          applyIn(e, document, edits, fragment.offset),
        )
    }
    return actions
  }
}

export function registerDeprecation(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      [...(TOKEN_SELECTOR as vscode.DocumentFilter[]), ...CODE_SELECTOR],
      new ReplacementFixProvider(),
      { providedCodeActionKinds: ReplacementFixProvider.kinds },
    ),
    vscode.commands.registerCommand("tokenAtlas.deprecateToken", deprecate),
    vscode.commands.registerCommand("tokenAtlas.findDeprecatedUses", findUses),
    vscode.commands.registerCommand("tokenAtlas.removeDeprecatedToken", remove),
  )
}
