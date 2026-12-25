/**
 * The token files of the installed packages `tokenAtlas.packages` names. The
 * workspace index reads them after every file of the workspace's own; nothing
 * else does, and nothing edits one, because an install would undo the edit.
 *
 * Folders are read through `workspace.fs` rather than searched: a search does
 * not reach above the workspace folder, where a monorepo keeps its packages,
 * and walks all of `node_modules` to find one of them.
 */
import * as vscode from "vscode"
import { isInstalled, packageEntry } from "../core"

/** What a package manager writes in `node_modules` as an install ends: npm, pnpm, then Yarn. */
const INSTALLED =
  "{.package-lock.json,.modules.yaml,.yarn-state.yml,.yarn-integrity}"

/** Entries already warned about, so a window says it once. */
const warned = new Set<string>()

/** The folders `packageFiles` last found a package in, for `watchInstalls`. */
let foundIn = new Map<string, vscode.Uri>()
const moved = new vscode.EventEmitter<void>()

function listed(folder: vscode.WorkspaceFolder): string[] {
  return (
    vscode.workspace
      .getConfiguration("tokenAtlas", folder.uri)
      .get<string[]>("packages") ?? []
  )
}

/**
 * Whether `uri` is an installed package's file, said in a warning when it is:
 * Token Atlas never edits one, since the next install would undo the edit.
 */
export function refusePackageEdit(uri: vscode.Uri): boolean {
  if (!isInstalled(uri.path)) return false
  void vscode.window.showWarningMessage(
    `${vscode.workspace.asRelativePath(uri)} is in an installed package, so Token Atlas does not edit it.`,
  )
  return true
}

/** Every token-file candidate of every listed package, in the order listed. */
export async function packageFiles(): Promise<vscode.Uri[]> {
  const files = new Map<string, vscode.Uri>()
  const found = new Map<string, vscode.Uri>()
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const entries = listed(folder)
    if (!entries.length) continue
    const places = await modulesFolders(folder)
    for (const entry of entries) {
      const hit = await locate(entry, places)
      if (hit) {
        found.set(hit.modules.toString(), hit.modules)
        for (const uri of hit.files) files.set(uri.toString(), uri)
      } else if (!warned.has(entry)) {
        warned.add(entry)
        void vscode.window.showWarningMessage(
          `Token Atlas did not find "${entry}" from tokenAtlas.packages in node_modules, so its tokens are missing.`,
        )
      }
    }
  }
  const changed = [...found.keys()].join() !== [...foundIn.keys()].join()
  foundIn = found
  if (changed) moved.fire()
  return [...files.values()]
}

/**
 * Where Node would look: `node_modules` of the workspace folder and of each
 * folder above it, then beside each `package.json` in the workspace.
 */
async function modulesFolders(
  folder: vscode.WorkspaceFolder,
): Promise<vscode.Uri[]> {
  const bases = [folder.uri, ...above(folder)]
  let manifests: vscode.Uri[] = []
  try {
    manifests = await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, "**/package.json"),
      "**/node_modules/**",
    )
  } catch {
    /* a failed search finds none nested; the folders above still count */
  }
  const nested = manifests
    .map(uri => vscode.Uri.joinPath(uri, ".."))
    .sort((a, b) => (a.path < b.path ? -1 : 1))
  return [...bases, ...nested].map(b => vscode.Uri.joinPath(b, "node_modules"))
}

/** Each folder above the workspace folder, nearest first. */
function above(folder: vscode.WorkspaceFolder): vscode.Uri[] {
  const out: vscode.Uri[] = []
  for (let at = folder.uri; ; ) {
    const up = vscode.Uri.joinPath(at, "..")
    if (up.path === at.path) return out
    out.push((at = up))
  }
}

/** The first place that has the entry, and its files there. */
async function locate(
  entry: string,
  places: vscode.Uri[],
): Promise<{ modules: vscode.Uri; files: vscode.Uri[] } | undefined> {
  const wanted = packageEntry(entry)
  if (!wanted) return undefined
  for (const modules of places) {
    const home = vscode.Uri.joinPath(modules, wanted.name)
    if (!(await typeOf(home))) continue
    const target = vscode.Uri.joinPath(home, wanted.inside)
    const type = await typeOf(target)
    if (!type) return undefined
    return {
      modules,
      files: type & vscode.FileType.File ? [target] : await filesIn(target),
    }
  }
  return undefined
}

async function typeOf(uri: vscode.Uri): Promise<vscode.FileType> {
  try {
    return (await vscode.workspace.fs.stat(uri)).type
  } catch {
    return vscode.FileType.Unknown // not there
  }
}

/** Links inside a package are not followed: one may lead back out, or round. */
async function filesIn(folder: vscode.Uri): Promise<vscode.Uri[]> {
  const out: vscode.Uri[] = []
  let entries: [string, vscode.FileType][]
  try {
    entries = await vscode.workspace.fs.readDirectory(folder)
  } catch {
    return out // removed mid-install or unreadable: as if not there
  }
  for (const [name, type] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (name === "node_modules" || name === "package.json") continue
    const uri = vscode.Uri.joinPath(folder, name)
    if (type === vscode.FileType.Directory) out.push(...(await filesIn(uri)))
    else if (type === vscode.FileType.File && /\.(json|tokens)$/.test(name))
      out.push(uri)
  }
  return out
}

/**
 * Calls `read` when an install ends where `modulesFolders` looks (in the
 * workspace, above it, and wherever a listed package was found) or when the
 * list changes.
 */
export function watchInstalls(read: () => void): vscode.Disposable {
  let watchers: vscode.Disposable[] = []
  const watch = () => {
    for (const w of watchers) w.dispose()
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(
      f => listed(f).length,
    )
    const patterns = [
      ...folders.map(
        f => new vscode.RelativePattern(f, `**/node_modules/${INSTALLED}`),
      ),
      ...folders
        .flatMap(above)
        .map(
          up =>
            new vscode.RelativePattern(
              vscode.Uri.joinPath(up, "node_modules"),
              INSTALLED,
            ),
        ),
      ...[...foundIn.values()].map(
        uri => new vscode.RelativePattern(uri, INSTALLED),
      ),
    ]
    watchers = patterns.flatMap(pattern => {
      const w = vscode.workspace.createFileSystemWatcher(pattern)
      return [w, w.onDidChange(read), w.onDidCreate(read)]
    })
  }
  watch()
  const subscriptions = [
    moved.event(watch),
    vscode.workspace.onDidChangeWorkspaceFolders(watch),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration("tokenAtlas.packages")) return
      warned.clear()
      watch()
      read()
    }),
  ]
  return {
    dispose: () => {
      for (const d of [...watchers, ...subscriptions]) d.dispose()
    },
  }
}
