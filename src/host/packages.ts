/**
 * The token files of the installed packages `tokenAtlas.packages` names. The
 * workspace index reads them after every file of the workspace's own; nothing
 * that visits the workspace's files does, because an install would undo an edit.
 *
 * Folders are read through `workspace.fs` rather than searched: a search does
 * not reach above the workspace folder, where a monorepo keeps its packages,
 * and walks all of `node_modules` to find one of them.
 */
import * as vscode from "vscode"
import { packageEntry } from "../core"

/** What a package manager writes in `node_modules` as an install ends: npm, pnpm, then Yarn. */
const INSTALLED =
  "{.package-lock.json,.modules.yaml,.yarn-state.yml,.yarn-integrity}"

/** Entries already warned about, so a window says it once. */
const warned = new Set<string>()

function listed(folder: vscode.WorkspaceFolder): string[] {
  return (
    vscode.workspace
      .getConfiguration("tokenAtlas", folder.uri)
      .get<string[]>("packages") ?? []
  )
}

/** Every token-file candidate of every listed package, in the order listed. */
export async function packageFiles(): Promise<vscode.Uri[]> {
  const files = new Map<string, vscode.Uri>()
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const entries = listed(folder)
    if (!entries.length) continue
    const places = await modulesFolders(folder)
    for (const entry of entries) {
      const hit = await locate(entry, places)
      if (hit) for (const uri of hit) files.set(uri.toString(), uri)
      else if (!warned.has(entry)) {
        warned.add(entry)
        void vscode.window.showWarningMessage(
          `Token Atlas did not find "${entry}" from tokenAtlas.packages in node_modules, so its tokens are missing.`,
        )
      }
    }
  }
  return [...files.values()]
}

/** `folder` and each folder above it. */
function upFrom(folder: vscode.Uri): vscode.Uri[] {
  const up = vscode.Uri.joinPath(folder, "..")
  return up.path === folder.path ? [folder] : [folder, ...upFrom(up)]
}

const modulesIn = (folder: vscode.Uri) =>
  vscode.Uri.joinPath(folder, "node_modules")

/**
 * Where Node would look: `node_modules` of the workspace folder and of each
 * folder above it, then beside each `package.json` in the workspace.
 */
async function modulesFolders(
  folder: vscode.WorkspaceFolder,
): Promise<vscode.Uri[]> {
  let manifests: vscode.Uri[] = []
  try {
    manifests = await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, "**/package.json"),
      "**/node_modules/**",
    )
  } catch {
    /* the search failed: the folders above it are still there to look in */
  }
  const nested = manifests
    .map(uri => vscode.Uri.joinPath(uri, ".."))
    .sort((a, b) => (a.path < b.path ? -1 : 1))
  return [...upFrom(folder.uri), ...nested].map(modulesIn)
}

/** The entry's files in the first place that has it; undefined when none does, or it cannot be read. */
async function locate(
  entry: string,
  places: vscode.Uri[],
): Promise<vscode.Uri[] | undefined> {
  const wanted = packageEntry(entry)
  if (!wanted) return undefined
  for (const modules of places) {
    const home = vscode.Uri.joinPath(modules, wanted.name)
    if (!(await typeOf(home))) continue
    const target = vscode.Uri.joinPath(home, wanted.inside)
    const type = await typeOf(target)
    if (!type) return undefined
    if (type & vscode.FileType.File) return [target]
    try {
      return await filesIn(target)
    } catch {
      return undefined // an install is replacing it, or it is not ours to read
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
  const entries = await vscode.workspace.fs.readDirectory(folder)
  for (const [name, type] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (name === "node_modules" || name === "package.json") continue
    const uri = vscode.Uri.joinPath(folder, name)
    if (type === vscode.FileType.Directory) out.push(...(await filesIn(uri)))
    else if (type === vscode.FileType.File && /\.(json|tokens)$/.test(name))
      out.push(uri)
  }
  return out
}

/** Calls `read` when an install ends, wherever a listed package may be, or when the list changes. */
export function watchInstalls(read: () => void): vscode.Disposable {
  let watchers: vscode.Disposable[] = []
  const watch = () => {
    for (const w of watchers) w.dispose()
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(
      f => listed(f).length,
    )
    const above = new Map(
      folders
        .flatMap(f => upFrom(f.uri).slice(1))
        .map(up => [up.path, up] as const),
    )
    const patterns = [
      ...folders.map(
        f => new vscode.RelativePattern(f, `**/node_modules/${INSTALLED}`),
      ),
      // Outside the workspace only a folder's own entries are watched, and one
      // that is not there yet has none: hence `node_modules` as an entry too.
      ...[...above.values()].flatMap(up => [
        new vscode.RelativePattern(up, "node_modules"),
        new vscode.RelativePattern(modulesIn(up), INSTALLED),
      ]),
    ]
    watchers = patterns.flatMap(pattern => {
      const w = vscode.workspace.createFileSystemWatcher(pattern)
      return [w, w.onDidChange(read), w.onDidCreate(read)]
    })
  }
  watch()
  const subscriptions = [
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
