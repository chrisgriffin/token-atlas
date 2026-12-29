/**
 * Choosing the active token set: which files — and which sets within them — a
 * `{reference}` resolves against.
 *
 * A workspace can hold several definitions of the same paths: one per brand,
 * per theme, per platform, as separate files or as the top-level sets of a
 * Tokens Studio export. Without a choice the index is first-file-wins and a
 * shared file silently resolves to whichever was found first. This makes the
 * choice explicit and switchable from the status bar: pick a theme, or pick
 * the files yourself, and hovers, swatches, the table and diagnostics follow.
 *
 * A DTCG resolver document (`.resolver.json`) is the spec's own answer to the
 * same question, so its resolutions are offered first: choosing one makes its
 * sources active in the resolver's order, later sources winning. A resolver
 * with more combinations than fit in a list is offered once, and picking it
 * asks for one context per modifier instead.
 *
 * The choice is per workspace and personal (workspace state, not a setting):
 * which brand you are looking at right now is not a fact about the repo.
 */
import * as vscode from "vscode"
import {
  inputIssues,
  parseResolver,
  readThemes,
  resolutionCount,
  resolutions,
  type Resolver,
  type TokenTheme,
} from "../core"
import {
  activeGroupsFor,
  activeResolution,
  activeSet,
  activeSetOrdered,
  entriesFor,
  findResolverFiles,
  findTokenFiles,
  isActive,
  onDidInvalidateWorkspaceIndex,
  setActiveSet,
  type ResolutionArg,
} from "./workspaceIndex"

const STORAGE_KEY = "tokenAtlas.activeSet"
/** Set when the stored set is a resolver resolution, in precedence order. */
const ORDERED_KEY = "tokenAtlas.activeSetOrdered"
/** The chosen resolution's label, for the status bar. */
const LABEL_KEY = "tokenAtlas.activeSetLabel"
/** The chosen resolution itself, so the visual editor can show its modes. */
const RESOLUTION_KEY = "tokenAtlas.activeResolution"
/** Past this many combinations a resolver is picked one modifier at a time. */
const MAX_LISTED = 12

/** A resolver document in the workspace, read. */
interface ResolverDoc {
  uri: vscode.Uri
  resolver: Resolver
  name: string
}

/** A Tokens Studio theme, with the file that declares it. */
interface FileTheme extends TokenTheme {
  uri: vscode.Uri
  /** The sets this theme selects, as index entries. */
  entries: string[]
}

type TokenFile = { uri: vscode.Uri; text: string }

/** The files a set names: its entries, and the resolver of a resolution. */
interface Files {
  entries: string[]
  chosen?: ResolutionArg
}

/** What to make active: the files, and for a resolution the rest. */
interface Choice extends Files {
  inOrder?: boolean
  label?: string
}

export function registerActiveSet(context: vscode.ExtensionContext): void {
  setActiveSet(
    context.workspaceState.get<string[]>(STORAGE_KEY) ?? [],
    context.workspaceState.get<boolean>(ORDERED_KEY) ?? false,
    context.workspaceState.get<ResolutionArg>(RESOLUTION_KEY),
  )

  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  )
  statusBar.command = "tokenAtlas.chooseActiveSet"
  statusBar.name = "Token Atlas token set"

  /** The active resolution's label. Not read back from workspace state, which
   *  has a new one before it is saved. */
  let activeLabel = context.workspaceState.get<string>(LABEL_KEY)

  /** What workspace state holds for a set, by key. */
  const entriesOf = (
    entries: string[],
    inOrder: boolean,
    label?: string,
    chosen?: ResolutionArg,
  ): Array<[string, unknown]> => [
    [STORAGE_KEY, entries.length ? entries : undefined],
    [ORDERED_KEY, inOrder || undefined],
    [LABEL_KEY, (inOrder && label) || undefined],
    [RESOLUTION_KEY, chosen],
  ]
  const write = async ([key, value]: [string, unknown]) =>
    context.workspaceState.update(key, value)

  /** Saves the set one change at a time: a save takes a moment, and what
   *  comes next, such as a rename, must find what it leaves stored. */
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = (change: () => Promise<void>): Promise<void> => {
    const done = last.then(change)
    last = done.catch(() => {})
    return done
  }

  /** Each rename so far, as what it makes of an entry. */
  const renames: Array<(entry: string) => string> = []
  /** `entry`, as named after the first `known` renames, by its name now, or
   *  after the first `upTo`. */
  const nameNow = (entry: string, known: number, upTo?: number) =>
    renames.slice(known, upTo).reduce((name, move) => move(name), entry)
  /** `set` with its files as named after the first `known` renames, by their
   *  names now; itself when they have those. A resolution's sources are what
   *  its $refs name, so a rename moves them only with their resolver. */
  const follow = (set: Files, known: number): Files => {
    const at = (entry: string) => nameNow(entry, known)
    const { entries, chosen } = set
    if ((chosen ? [chosen.resolver] : entries).every(e => at(e) === e))
      return set
    return {
      entries: entries.map(at),
      chosen: chosen && { ...chosen, resolver: at(chosen.resolver) },
    }
  }
  /** How many of them what is stored has followed. The active set itself
   *  follows each one at once. */
  let stored = 0

  /** The token and resolver files, with how many renames their names hold:
   *  scanned again while a rename lands during the scan, since the scan may
   *  or may not carry it, and naming it twice moves an entry too far. */
  const scan = async () => {
    for (;;) {
      const known = renames.length
      const files = await findTokenFiles()
      const found = await findResolverFiles()
      if (renames.length === known) return { known, files, found }
    }
  }

  /** Makes a choice the active set once it is saved. One that cannot be puts
   *  back what was stored, as VS Code holds the new values even then. The
   *  choice is worked out in its turn, from the set it finds, and follows the
   *  files renamed since it was begun, when `known` renames had been made. */
  const store = (known: number, choose: () => Choice) =>
    inTurn(async () => {
      const choice = choose()
      const { inOrder = false, label } = choice
      const { entries, chosen } = follow(choice, known)
      const upTo = renames.length
      const next = entriesOf(entries, inOrder, label, chosen)
      const was = next.map(([key]): [string, unknown] => [
        key,
        context.workspaceState.get(key),
      ])
      try {
        await Promise.all(next.map(write))
      } catch (err) {
        await Promise.allSettled(was.map(write))
        throw err
      }
      activeLabel = label
      stored = upTo
      // By the names a rename during the save has given them.
      const now = follow({ entries, chosen }, upTo)
      setActiveSet(now.entries, inOrder, now.chosen)
      await refresh()
    })

  /** One resolution of `doc`. */
  const resolutionOf = (
    doc: ResolverDoc,
    input: Record<string, string>,
  ): Choice => {
    // Named in full, defaults included, as the picker lists it.
    const label = doc.resolver.modifiers
      .map(m => `${m.name}: ${input[m.name] ?? m.default}`)
      .join(" · ")
    return {
      entries: entriesFor(doc.uri, doc.resolver, input),
      inOrder: true,
      label: label ? `${doc.name} — ${label}` : doc.name,
      chosen: { resolver: doc.uri.toString(), input },
    }
  }

  /** Show the set only where there is a choice to make. */
  const refresh = async () => {
    const resolvers = resolversIn(await findResolverFiles())
    // Read last: a scan that a rename overtook has the old names, once.
    const files = await findTokenFiles()
    const themes = themesIn(files)
    if (files.length < 2 && themes.length === 0 && resolvers.length === 0) {
      statusBar.hide()
      return
    }
    const chosen = files.filter(f => isActive(f.uri))
    // A resolution or theme the set matches exactly is what the author would call it.
    const themeName = activeSetOrdered()
      ? activeLabel
      : themes.find(t => sameSet(t.entries, activeSet()))?.name
    const parts = chosen.flatMap(
      f => activeGroupsFor(f.uri) ?? [shortName(f.uri)],
    )
    statusBar.text = `$(symbol-color) ${
      activeSet().length === 0
        ? "All tokens"
        : (themeName ?? (parts.join(" · ") || "Nothing active"))
    }`
    const list = chosen.length
      ? chosen
          .map(f => {
            const groups = activeGroupsFor(f.uri)
            const path = vscode.workspace.asRelativePath(f.uri)
            return groups ? `- ${path} — ${groups.join(", ")}` : `- ${path}`
          })
          .join("\n")
      : "_none_"
    statusBar.tooltip = new vscode.MarkdownString(
      `**Active token set** — what \`{references}\` resolve against.\n\n${list}\n\nClick to change.`,
    )
    statusBar.show()
  }

  context.subscriptions.push(
    statusBar,
    // `uris` skips the picker — for tests, tasks and keybindings that want a
    // named set. Undefined opens the picker. A `{ resolver, input }` that names
    // no resolution rejects with the reason. With `keepOthers`, for the visual
    // editor's own mode switch, a modifier the input leaves out stays as the
    // active resolution of that resolver has it.
    vscode.commands.registerCommand(
      "tokenAtlas.chooseActiveSet",
      async (uris?: string[] | (ResolutionArg & { keepOthers?: boolean })) => {
        const asked = renames.length
        const { known, files, found } = await scan()
        const resolvers = resolversIn(found)
        if (uris && !Array.isArray(uris)) {
          // Written by hand in a task or keybinding, so checked: a bad one
          // stores nothing rather than a partial set (§6.1).
          // Named when it was called, so it follows a rename since.
          const named = nameNow(uris.resolver, asked, known)
          if (!found.some(r => r.uri.toString() === named))
            throw new Error(`No resolver document at ${named}.`)
          const doc = resolvers.find(r => r.uri.toString() === named)
          if (!doc)
            throw new Error(`${named} is not a readable resolver document.`)
          await store(known, () => {
            const active = activeResolution()
            const input =
              uris.keepOthers && active?.resolver === nameNow(named, known)
                ? { ...active.input, ...uris.input }
                : (uris.input ?? {})
            const issues = inputIssues(doc.resolver, input)
            if (issues.length)
              throw new Error(
                `Not a resolution of ${named}: ${issues.join(" ")}`,
              )
            return resolutionOf(doc, input)
          })
          return
        }
        if (uris) {
          // "Everything" means every file, whole — a list of set entries is a
          // scoped choice however many there are.
          const everything =
            uris.every(u => !u.includes("#")) && uris.length === files.length
          await store(asked, () => ({ entries: everything ? [] : uris }))
          return
        }
        if (files.length === 0) {
          void vscode.window.showInformationMessage(
            "No token files in this workspace.",
          )
          return
        }

        // A resolver document, then a Tokens Studio file, names its own
        // themes; offer those first, since they are the choice its author
        // already made. A resolver is the DTCG spec's way, so it leads.
        const themes = themesIn(files)
        if (themes.length || resolvers.length) {
          const BY_FILE = "$(files) Choose files…"
          type Item = vscode.QuickPickItem & {
            run?: () => Promise<Choice | undefined>
          }
          const choice = await vscode.window.showQuickPick<Item>(
            [
              ...resolvers.flatMap((doc): Item[] => {
                const description = vscode.workspace.asRelativePath(doc.uri)
                if (resolutionCount(doc.resolver) > MAX_LISTED)
                  return [
                    {
                      label: `$(symbol-color) ${doc.name} — choose contexts…`,
                      description,
                      run: async () => {
                        const input = await pickContexts(doc)
                        return input && resolutionOf(doc, input)
                      },
                    },
                  ]
                return resolutions(doc.resolver).map(r => ({
                  label: `$(symbol-color) ${r.label ? `${doc.name} — ${r.label}` : doc.name}`,
                  description,
                  run: async () => resolutionOf(doc, r.input),
                }))
              }),
              ...themes.map(theme => ({
                label: `$(symbol-color) ${theme.name}`,
                description: vscode.workspace.asRelativePath(theme.uri),
                detail: theme.sets.join(", "),
                run: async () => ({ entries: theme.entries }),
              })),
              {
                label: "$(list-selection) All tokens",
                run: async () => ({ entries: [] }),
              },
              { label: BY_FILE },
            ],
            {
              title: "Active token set",
              placeHolder: "Pick a theme, or choose files yourself",
            },
          )
          if (!choice) return // cancelled
          if (choice.run) {
            const made = await choice.run()
            if (made) await store(known, () => made)
            return
          }
        }

        const picked = await vscode.window.showQuickPick(
          files.map(f => ({
            label: vscode.workspace.asRelativePath(f.uri),
            uri: f.uri.toString(),
            // The set has each file by its name now, the scan by its name then.
            picked: isActive(nameNow(f.uri.toString(), known)),
          })),
          {
            canPickMany: true,
            title: "Active token files",
            placeHolder: "References resolve against the files you pick",
          },
        )
        if (!picked) return // cancelled
        // Picking everything is the same as making no choice, and keeps meaning
        // "all" as files come and go.
        await store(known, () => ({
          entries: picked.length === files.length ? [] : picked.map(p => p.uri),
        }))
      },
    ),
    // Files appearing, vanishing or being excluded changes what "all" covers.
    onDidInvalidateWorkspaceIndex(() => void refresh()),
    // A file renamed or moved keeps its place in the set, under its new name.
    vscode.workspace.onDidRenameFiles(({ files }) => {
      renames.push(entry => {
        for (const { oldUri, newUri } of files) {
          const from = oldUri.toString()
          if (
            entry === from ||
            entry.startsWith(`${from}#`) ||
            entry.startsWith(`${from}/`)
          ) {
            return newUri.toString() + entry.slice(from.length)
          }
        }
        return entry
      })
      // At once: the files have their new names, whatever is still being saved.
      const was = { entries: [...activeSet()], chosen: activeResolution() }
      const now = follow(was, renames.length - 1)
      if (now !== was) setActiveSet(now.entries, activeSetOrdered(), now.chosen)
      return inTurn(async () => {
        const known = stored
        stored = renames.length
        const saved = {
          entries: context.workspaceState.get<string[]>(STORAGE_KEY) ?? [],
          chosen: context.workspaceState.get<ResolutionArg>(RESOLUTION_KEY),
        }
        if (follow(saved, known) === saved) return
        try {
          await Promise.all(
            entriesOf(
              [...activeSet()],
              activeSetOrdered(),
              activeLabel,
              activeResolution(),
            ).map(write),
          )
        } catch (err) {
          // Nobody asked for this save, so nobody else would say it failed.
          void vscode.window.showErrorMessage(
            `Could not save the active token set after the rename: ${err instanceof Error ? err.message : String(err)}`,
          )
        }
      })
    }),
  )

  void refresh()
}

/** Every readable resolver document of `found`, in workspace order. */
function resolversIn(found: ReadonlyArray<TokenFile>): ResolverDoc[] {
  return found.flatMap(({ uri, text }) => {
    const { resolver } = parseResolver(text)
    return resolver
      ? [{ uri, resolver, name: resolver.name ?? shortName(uri) }]
      : []
  })
}

/** One context per modifier, default first; undefined if cancelled. */
async function pickContexts(
  doc: ResolverDoc,
): Promise<Record<string, string> | undefined> {
  const input: Record<string, string> = {}
  for (const modifier of doc.resolver.modifiers) {
    const contexts = [...modifier.contexts.keys()].sort(
      (a, b) => +(b === modifier.default) - +(a === modifier.default),
    )
    const picked = await vscode.window.showQuickPick(contexts, {
      title: `${doc.name}: ${modifier.name}`,
      placeHolder: `Context for "${modifier.name}"`,
    })
    if (!picked) return undefined
    input[modifier.name] = picked
  }
  return input
}

/** Every theme declared by every token file, in workspace order. */
function themesIn(files: ReadonlyArray<TokenFile>): FileTheme[] {
  return files.flatMap(f =>
    readThemes(f.text).map(theme => ({
      ...theme,
      uri: f.uri,
      entries: theme.sets.map(set => `${f.uri.toString()}#${set}`),
    })),
  )
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join()
}

/** `brand-a.tokens.json` reads as `brand-a` in a status bar. */
function shortName(uri: vscode.Uri): string {
  const base = uri.path.slice(uri.path.lastIndexOf("/") + 1)
  return base.replace(/\.tokens\.json$|\.resolver\.json$|\.tokens$|\.json$/, "")
}
