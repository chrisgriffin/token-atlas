import { useEffect, useMemo, useRef, useState } from "react"
import type {
  ColumnWidths,
  HostToWebview,
  Modes,
  ModeView,
  TokenReference,
  TypeChange,
} from "../shared/protocol"
import type {
  GroupNode,
  TokenDocumentModel,
  TokenNode,
  TokenType,
  ValidationIssue,
  ValidationResult,
} from "../core/types"
import {
  post,
  getPanelWidth,
  getSelectedPath,
  setPanelWidthState,
  setSelectedPathState,
} from "./vscodeApi"
import { nodePath } from "../core/parse"
import { setSettings, settings } from "./lib/settings"
import { modeLabel, Table, type TableModes } from "./components/Table"
import { Detail } from "./components/Detail"
import { isRef, ModelRead } from "./editors/fields"
import { GroupDetail } from "./components/GroupDetail"
import { Issues } from "./components/Issues"
import { reasonWritten, type Sent, type Waiting } from "./components/shared"
import { Braces, Close, ModeColumns, ModeSingle } from "./icons"
import { findGroup, listGroups } from "./lib/groups"
import { keep, NONE } from "./lib/picked"
import { scopeOf, sectionsOf } from "./lib/sections"
import { focusTable, useTableFocus } from "./lib/useTableFocus"
import { starterFor } from "./lib/defaults"
import { SelectionBar } from "./components/SelectionBar"

const PANEL_DEFAULT = 440
export const PANEL_MIN = 300
export const PANEL_MAX_SHARE = 0.45

export function clampPanelWidth(w: number, viewportWidth: number): number {
  return Math.round(
    Math.max(PANEL_MIN, Math.min(w, viewportWidth * PANEL_MAX_SHARE)),
  )
}

/** Whether `path` is `node` or lies inside it. */
const isWithin = (path: string[], node: string[]) =>
  node.length <= path.length && node.every((seg, i) => path[i] === seg)

/** A write kept until the file has it, for the token or group at `key`; one
 *  to a value of another mode has the `place` it goes to (`placesOf`). */
type Kept = Sent<unknown> & {
  key: string
  field: keyof Waiting
  place?: string
}

/** The places whose value the token at `key` can have in the `mode` column:
 *  first the one an edit there writes, which it builds on before any other,
 *  then those it `follows`. A place is a mode inside the token or a mode's
 *  file; undefined is the token's own value, also as another mode's file. */
const placesOf = (modes: Modes, mode: string, key: string) => {
  const cell = modes.values[mode]?.[key]
  if (!cell?.file) return cell?.fallback ? [mode, undefined] : [mode]
  const own = modes.values[modes.own]?.[key]?.file
  return [cell.file, ...(cell.follows ?? [])].map(file =>
    file === own ? undefined : file,
  )
}

export function App() {
  const [uri, setUri] = useState("")
  const [model, setModel] = useState<TokenDocumentModel | null>(null)
  const [validation, setValidation] = useState<ValidationResult>({ issues: [] })
  const [externalTokens, setExternalTokens] = useState<TokenNode[]>([])
  const [selectedPath, setSelectedPath] = useState<string[] | null>(() =>
    getSelectedPath(),
  )
  // The message handler is bound once, so it reads the selection from here.
  const selectedRef = useRef(selectedPath)
  selectedRef.current = selectedPath
  const [panelOpen, setPanelOpen] = useState(false)
  // A rename posted and not yet in the file: the panel's token is missing
  // from the model meanwhile, but the panel has not gone.
  const [renaming, setRenaming] = useState(false)
  // The rows picked for a bulk edit, beside the one row the panel shows.
  const [picked, setPicked] = useState(NONE)
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [columnWidths, setColumnWidths] = useState<ColumnWidths>({})
  const [modes, setModes] = useState<Modes | undefined>()
  const [modeView, setModeView] = useState<ModeView>("sideBySide")
  // The last Find All References answer, for the token it was asked on.
  const [references, setReferences] = useState<{
    key: string
    list: TokenReference[]
  } | null>(null)
  // The deprecation writes posted, and the last the host was done with when it
  // read this model, so the reason box knows which ones the file answers.
  const writes = useRef(0)
  const [wrote, setWrote] = useState(0)
  // The same for every edit of a value, a description or a type, the table's
  // included.
  const edits = useRef(0)
  const [edited, setEdited] = useState(0)
  // The writes no model has answered yet, kept here because the panel's fields
  // go when it moves to another token: those opened again start from them.
  const [waiting, setWaiting] = useState<Kept[]>([])
  // Each model read, so a field's draft goes back to what the file has.
  const [reads, setReads] = useState(0)
  // Names + Token and + Group have posted that no model has shown yet, by
  // parent path, so a second click before the host answers picks a new one.
  const pendingNames = useRef(new Map<string, Set<string>>())

  useEffect(() => {
    const handler = (event: MessageEvent<HostToWebview>) => {
      const msg = event.data
      if (msg.type === "scope") {
        setScope(msg.path.join("."))
        // The panel clicked a token, not a group: show it.
        if (msg.select) {
          setSelectedPath(msg.select)
          setPanelOpen(true)
        }
      } else if (msg.type === "init" || msg.type === "update") {
        setSettings(msg.settings)
        setScope(msg.scope.join("."))
        // Only ever sent on `init`, so a later update cannot re-open a panel
        // the user has closed.
        if (msg.selected) {
          setSelectedPath(msg.selected)
          setPanelOpen(true)
        }
        // From `init` only: an `update` landing mid-drag must not snap a
        // column back to the width saved before it.
        if (msg.type === "init") setColumnWidths(msg.columnWidths ?? {})
        pendingNames.current.clear()
        setRenaming(false)
        setUri(msg.uri)
        setModel(msg.model)
        setWrote(msg.wrote)
        setEdited(msg.edited)
        setWaiting(was =>
          was.filter(
            w => w.write > (w.field === "reason" ? msg.wrote : msg.edited),
          ),
        )
        setReads(n => n + 1)
        setValidation(msg.validation)
        setExternalTokens(msg.externalTokens)
        // Which of its own tokens' modes shows is this editor's state, and holds.
        setModes(was =>
          msg.modes?.inline &&
          was?.inline &&
          msg.modes.contexts.includes(was.active)
            ? { ...msg.modes, active: was.active }
            : msg.modes,
        )
        setModeView(msg.settings.modeView)
        setError(null)
      } else if (msg.type === "renamed" || msg.type === "deleted") {
        // From the right-click menu, which skips the panel's own handlers:
        // the panel follows a renamed node and closes on a deleted one.
        const p = selectedRef.current
        if (!p || !isWithin(p, msg.path)) return
        if (msg.type === "deleted") {
          setSelectedPath(null)
          setPanelOpen(false)
        } else
          setSelectedPath([
            ...msg.path.slice(0, -1),
            msg.newName,
            ...p.slice(msg.path.length),
          ])
      } else if (msg.type === "references") {
        setReferences({ key: msg.path.join("."), list: msg.references })
        setSelectedPath(msg.path)
        setPanelOpen(true)
      } else if (msg.type === "error") {
        setError(msg.message)
        setRenaming(false)
      }
    }
    window.addEventListener("message", handler)
    post({ type: "ready" })
    return () => window.removeEventListener("message", handler)
  }, [])

  useEffect(() => {
    setSelectedPathState(selectedPath)
  }, [selectedPath])
  // The list holds until the panel moves to another token (#83),
  // then goes: coming back must not show it again, out of date.
  const selectedKey = selectedPath?.join(".") ?? null
  useEffect(() => {
    setReferences(r => (r && r.key !== selectedKey ? null : r))
  }, [selectedKey])

  const selected = useMemo(
    () => (model && selectedPath ? findNode(model.root, selectedPath) : null),
    [model, selectedPath],
  )

  const allTokens = useMemo(
    () => (model ? flattenTokens(model.root) : []),
    [model],
  )
  // A row that is gone, or inherited now, is no longer picked.
  useEffect(() => {
    const own = new Set(
      allTokens.filter(t => !t.inheritedFrom).map(t => t.path.join(".")),
    )
    setPicked(was => keep(was, key => own.has(key)))
  }, [allTokens])
  const groups = useMemo(() => (model ? listGroups(model.root) : []), [model])
  const scopeExists = groups.some(g => g.key === scope)
  const activeScope = scopeExists ? scope : ""
  const scopePath = useMemo(
    () => (activeScope ? activeScope.split(".") : []),
    [activeScope],
  )
  // What a bulk edit covers: the picked rows on show, not those a filter hides.
  const pickedTokens = useMemo(() => {
    if (!model || !picked.keys.size) return []
    return sectionsOf(
      scopeOf(model.root, scopePath),
      query.trim().toLowerCase(),
    )
      .flatMap(s => s.rows)
      .filter(r => picked.keys.has(r.key))
      .map(r => r.node)
  }, [model, picked, scopePath, query])
  useTableFocus(panelOpen && !selected && renaming)
  const aliasCandidates = useMemo(
    () => [...allTokens, ...externalTokens],
    [allTokens, externalTokens],
  )
  const issuesByPath = useMemo(() => {
    const m = new Map<string, ValidationIssue[]>()
    for (const issue of validation.issues) {
      // One on a property (`$type`, a mode) belongs to its token or group.
      const key = nodePath(issue.path).join(".")
      m.set(key, [...(m.get(key) ?? []), issue])
    }
    return m
  }, [validation])

  const tableModes = useMemo(
    (): TableModes | undefined =>
      modes && {
        inline: modes.inline,
        own: modes.own,
        values: modes.values,
        shown: modeView === "sideBySide" ? modes.contexts : [modes.active],
        setValue: (mode, path, value) => {
          post({ type: "setModeValue", context: mode, path, value })
          const [place] = placesOf(modes, mode, path.join("."))
          const live = !isRef(value) // as the open file's own column has it
          keepWaiting(path, "value", ++edits.current, value, live, place)
        },
      },
    [modes, modeView],
  )

  const [panelWidth, setPanelWidth] = useState(
    () => getPanelWidth() ?? PANEL_DEFAULT,
  )
  // The cap keeps the table usable however wide the panel was dragged.
  const panelCss = `clamp(${PANEL_MIN}px, ${panelWidth}px, ${PANEL_MAX_SHARE * 100}vw)`

  /** Keeps a write until the file has it. */
  const keepWaiting = (
    path: string[],
    field: keyof Waiting,
    write: number,
    to: unknown,
    live = false,
    place?: string,
  ) => {
    const kept = { key: path.join("."), field, write, to, live, place }
    setWaiting(was => [...was, kept])
    return write
  }
  const setValue = (path: string[], value: unknown, live = false) => {
    post({ type: "setValue", path, value })
    return keepWaiting(path, "value", ++edits.current, value, live)
  }
  const setDescription = (
    path: string[],
    description: string,
    live = false,
  ) => {
    post({ type: "setDescription", path, description })
    return keepWaiting(path, "description", ++edits.current, description, live)
  }
  /** Keeps the new types one message writes, and the values they start with. */
  const keepTypes = (changes: TypeChange[]) => {
    const write = ++edits.current
    const kept = changes.flatMap(({ path, tokenType, starterValue }) => {
      const at = { key: path.join("."), write, live: true }
      const type: Kept = { ...at, field: "type", to: tokenType }
      return starterValue === undefined
        ? [type]
        : [type, { ...at, field: "value" as const, to: starterValue }]
    })
    setWaiting(was => [...was, ...kept])
  }
  const setType = (change: TypeChange) => {
    post({ type: "setType", ...change })
    keepTypes([change])
  }
  const writeDeprecated = (
    path: string[],
    deprecated: boolean | string | undefined,
    replacement?: string,
  ) => {
    const write = ++writes.current
    post({ type: "setDeprecated", path, deprecated, replacement, write })
    // "" still deprecates: a replacement picked with no reason is a reason.
    const reason =
      deprecated !== undefined && deprecated !== false
        ? reasonWritten(deprecated, replacement)
        : undefined
    return keepWaiting(path, "reason", write, reason)
  }
  const waitingFor = (key: string | null, place?: string) => {
    const of = (field: keyof Waiting) =>
      waiting.filter(
        w => w.key === key && w.field === field && w.place === place,
      )
    return {
      value: of("value"),
      description: of("description"),
      type: of("type"),
      reason: of("reason"),
    } as Waiting
  }
  const waitingHere = waitingFor(selectedKey)

  const open = (path: string[]) => {
    setSelectedPath(path)
    setPanelOpen(true)
  }

  if (error) {
    return (
      <div style={{ padding: 16 }}>
        <p
          style={{ margin: "0 0 12px", color: "var(--vscode-errorForeground)" }}
        >
          Could not read tokens: {error}
        </p>
        <button
          className="secondary"
          onClick={() => post({ type: "openAsText" })}
        >
          <Braces />
          Open as JSON
        </button>
      </div>
    )
  }

  if (!model) {
    return <div style={{ padding: 16, opacity: 0.7 }}>Loading tokens…</div>
  }

  // Below the early returns, so these act on a loaded model.
  /** The type the groups above `path` give, new ones and removals on their
   *  way included unless `asRead`, which is the file's own. */
  const givenType = (path: string[], asRead = false): TokenType | undefined => {
    if (!path.length) return undefined
    const above = path.slice(0, -1)
    const sent = asRead ? undefined : waitingFor(above.join(".")).type.at(-1)
    const own = sent ? sent.to : findGroup(model.root, above)?.type
    return own ?? givenType(above, asRead)
  }
  /** `token` once the type, value and description on their way land, a
   *  reference just picked included: what an edit made meanwhile builds on.
   *  In another mode's column the value is that mode's, or the one it
   *  `follows`: the token's own, or that of a mode beneath it. */
  const latest = (
    token: TokenNode,
    mode?: string,
    follows = true,
  ): TokenNode => {
    const key = token.path.join(".")
    const sent = waitingFor(key)
    const newType = sent.type.at(-1)
    const places =
      modes && mode !== undefined ? placesOf(modes, mode, key) : [undefined]
    const newValue = (follows ? places : places.slice(0, 1))
      .map(place => waitingFor(key, place).value.at(-1))
      .find(Boolean)
    const own = newType
      ? newType.to
      : token.typeIsInherited
        ? undefined
        : token.type
    // With no change to it on its way, the model's type stands: $extends may
    // have given it, and not a group above.
    const given = givenType(token.path)
    const stands = !newType && given === givenType(token.path, true)
    const type = stands ? token.type : (own ?? given)
    return {
      ...token,
      type,
      typeIsInherited: !own && !!type,
      description: sent.description.at(-1)?.to ?? token.description,
      ...(newValue && {
        value: newValue.to,
        isAlias: isRef(newValue.to),
        valueFromRef: undefined,
      }),
    }
  }

  const addNode = (kind: "token" | "group") => {
    // Add inside a selected group, beside a selected token, else in the
    // group the table is scoped to, else at the root.
    const parentPath =
      selected?.kind === "group"
        ? selected.path
        : selected
          ? selected.path.slice(0, -1)
          : activeScope
            ? activeScope.split(".")
            : []
    const parentKey = parentPath.join(".")
    const pending = pendingNames.current.get(parentKey) ?? new Set<string>()
    const name = uniqueName(
      kind,
      new Set([...siblingNames(model.root, parentPath), ...pending]),
    )
    pendingNames.current.set(parentKey, pending.add(name))
    post({ type: kind === "token" ? "addToken" : "addGroup", parentPath, name })
    // Opens once the host's update shows it; a new group has no row to click.
    open([...parentPath, name])
  }

  /** Renames a node from the table or a panel, keeping it selected; false,
   *  posting nothing, when a sibling already has the name. */
  const rename = (path: string[], newName: string) => {
    const parentPath = path.slice(0, -1)
    if (
      newName !== path[path.length - 1] &&
      siblingNames(model.root, parentPath).has(newName)
    )
      return false
    post({ type: "renameNode", path, newName })
    setSelectedPath([...parentPath, newName])
    setRenaming(true)
    return true
  }

  const view = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        overflow: "hidden",
      }}
      // The right-click menu's commands act on this document; each row and
      // group heading adds its own section and path.
      data-vscode-context={JSON.stringify({ uri })}
      onKeyDown={e => {
        if (e.key !== "Escape") return
        if (panelOpen) setPanelOpen(false)
        else setPicked(NONE)
      }}
    >
      <div className="toolbar">
        <input
          placeholder="Filter tokens…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          style={{ width: 240 }}
        />
        {activeScope && (
          <span className="scope-chip" title={`Showing ${activeScope}`}>
            {activeScope}
            <button
              className="ghost"
              onClick={() => {
                setScope("")
                post({ type: "setScope", path: [] })
              }}
              title="Show all tokens"
              aria-label="Show all tokens"
            >
              <Close />
            </button>
          </span>
        )}
        <button className="secondary" onClick={() => addNode("token")}>
          + Token
        </button>
        <button className="secondary" onClick={() => addNode("group")}>
          + Group
        </button>
        {modes && (
          <div className="mode-bar">
            {modeView === "single" && (
              <label className="mode-label">
                {modes.modifier}
                <select
                  className="mode-select"
                  value={modes.active}
                  onChange={e => {
                    // Shown at once; the host makes it the active resolution.
                    setModes({ ...modes, active: e.target.value })
                    if (!modes.inline)
                      post({ type: "setMode", context: e.target.value })
                  }}
                >
                  {modes.contexts.map(c => (
                    <option key={c} value={c}>
                      {modeLabel(modes, c)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="seg" role="radiogroup" aria-label="Mode view">
              {(
                [
                  ["single", "One mode at a time", <ModeSingle key="s" />],
                  [
                    "sideBySide",
                    "Every mode side by side",
                    <ModeColumns key="c" />,
                  ],
                ] as const
              ).map(([view, label, icon]) => (
                <button
                  key={view}
                  role="radio"
                  aria-checked={modeView === view}
                  aria-label={label}
                  title={label}
                  className={modeView === view ? "on" : ""}
                  onClick={() => {
                    setModeView(view)
                    post({ type: "setModeView", view })
                  }}
                >
                  {icon}
                </button>
              ))}
            </div>
          </div>
        )}
        <button
          className="ghost"
          style={{ marginLeft: modes ? undefined : "auto" }}
          onClick={() => post({ type: "openAsText" })}
          title="Open as JSON"
          aria-label="Open as JSON"
        >
          <Braces />
        </button>
      </div>

      <div
        style={{
          flex: 1,
          display: "flex",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <main style={{ flex: 1, overflow: "auto", minWidth: 0 }}>
          <Table
            root={model.root}
            aliasCandidates={aliasCandidates}
            query={query}
            scopePath={scopePath}
            selectedKey={selectedPath?.join(".") ?? null}
            issues={issuesByPath}
            latest={latest}
            onSelect={setSelectedPath}
            onOpen={open}
            edits={{
              rename,
              // Shown at once in a panel open on the token, except a
              // reference: that waits for the file, as one picked there does.
              setValue: (path, value) => setValue(path, value, !isRef(value)),
              setDescription: (path, description) =>
                setDescription(path, description, true),
              reorder: (parentPath, order) =>
                post({ type: "reorderNodes", parentPath, order }),
            }}
            columnWidths={columnWidths}
            onColumnWidths={widths => {
              setColumnWidths(widths)
              post({ type: "setColumnWidths", widths })
            }}
            modes={tableModes}
            picked={picked}
            onPick={setPicked}
          />
        </main>
        {panelOpen && selected && (
          <PanelResizer
            right={panelCss}
            width={panelWidth}
            onResize={setPanelWidth}
            onCommit={w => setPanelWidthState(w)}
          />
        )}
        {panelOpen && selected?.kind === "group" && (
          <aside
            className="panel"
            aria-label={selected.path.join(".")}
            tabIndex={-1}
            style={{ width: panelCss }}
          >
            <GroupDetail
              key={selected.path.join(".")}
              group={selected}
              issues={issuesByPath.get(selected.path.join("."))}
              onClose={() => setPanelOpen(false)}
              onOpenPath={open}
              onChangeDescription={description =>
                setDescription(selected.path, description)
              }
              onRename={newName => rename(selected.path, newName)}
              onDelete={() => {
                post({ type: "deleteNode", path: selected.path })
                setSelectedPath(null)
                setPanelOpen(false)
              }}
              onMove={direction =>
                post({ type: "moveNode", path: selected.path, direction })
              }
              wrote={wrote}
              edited={edited}
              waiting={waitingHere}
              onChangeDeprecated={deprecated =>
                writeDeprecated(selected.path, deprecated)
              }
              onChangeType={(tokenType, starterValue) =>
                setType({ path: selected.path, tokenType, starterValue })
              }
            />
          </aside>
        )}
        {panelOpen && selected?.kind === "token" && (
          <aside
            className="panel"
            aria-label={selected.path.join(".")}
            tabIndex={-1}
            style={{ width: panelCss }}
          >
            <Detail
              key={selected.path.join(".")}
              token={selected}
              issues={issuesByPath.get(selected.path.join("."))}
              allTokens={allTokens}
              externalTokens={externalTokens}
              references={
                references?.key === selected.path.join(".")
                  ? references.list
                  : undefined
              }
              // This file's tokens open here, as a breadcrumb does.
              onOpenReference={reference =>
                reference.path && reference.uri === uri
                  ? open(reference.path)
                  : post({ type: "openReference", reference })
              }
              onClose={() => setPanelOpen(false)}
              onOpenPath={open}
              onChangeValue={value => setValue(selected.path, value)}
              onChangeDescription={description =>
                setDescription(selected.path, description)
              }
              onRename={newName => rename(selected.path, newName)}
              onDelete={() => {
                post({ type: "deleteNode", path: selected.path })
                setSelectedPath(null)
                setPanelOpen(false)
              }}
              onMove={direction =>
                post({ type: "moveNode", path: selected.path, direction })
              }
              wrote={wrote}
              edited={edited}
              waiting={waitingHere}
              latest={latest(selected)}
              onChangeDeprecated={(deprecated, replacement) =>
                writeDeprecated(selected.path, deprecated, replacement)
              }
              onChangeType={(tokenType, starterValue) =>
                setType({ path: selected.path, tokenType, starterValue })
              }
            />
          </aside>
        )}
      </div>

      {pickedTokens.length > 0 && (
        <SelectionBar
          tokens={pickedTokens}
          onChangeType={tokenType => {
            const changes = pickedTokens
              .map(t => latest(t))
              .filter(
                t => tokenType !== (t.typeIsInherited ? undefined : t.type),
              )
              .map(t => ({
                path: t.path,
                tokenType,
                starterValue: starterFor(t, tokenType),
              }))
            post({ type: "setTypes", changes })
            keepTypes(changes)
          }}
          onDeprecate={
            settings().deprecationWorkflow
              ? tokens => {
                  focusTable()
                  post({
                    type: "deprecateNodes",
                    paths: tokens.map(t => t.path),
                  })
                }
              : undefined
          }
          onDelete={() => {
            // The system's own dialog gives focus back to where it was.
            focusTable()
            post({ type: "deleteNodes", paths: pickedTokens.map(t => t.path) })
          }}
          onClear={() => setPicked(NONE)}
        />
      )}
      <Issues validation={validation} onSelect={path => open(nodePath(path))} />
    </div>
  )
  return <ModelRead.Provider value={reads}>{view}</ModelRead.Provider>
}

/** Drag handle on the panel's left edge. Dragging and arrow keys resize;
 *  double-click restores the default. The width is saved when a drag is
 *  released; a cancelled drag, or one that loses pointer capture, drops back
 *  to the width it started from. */
function PanelResizer({
  right,
  width,
  onResize,
  onCommit,
}: {
  /** The panel's CSS width: the handle sits on its left edge. */
  right: string
  width: number
  onResize: (w: number) => void
  onCommit: (w: number) => void
}) {
  const [dragging, setDragging] = useState(false)
  // The width a drag started from; null when no drag is in progress.
  const start = useRef<number | null>(null)
  const clamp = (w: number) => clampPanelWidth(w, window.innerWidth)
  const set = (w: number) => {
    const next = clamp(w)
    onResize(next)
    return next
  }
  // A release clears `start` first, so the capture it then loses ends nothing.
  const abort = () => {
    if (start.current === null) return
    onResize(start.current)
    start.current = null
    setDragging(false)
  }
  return (
    <div
      className={`panel-resizer${dragging ? " dragging" : ""}`}
      style={{ right }}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={clamp(width)}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={clamp(Infinity)}
      tabIndex={0}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = width
        setDragging(true)
      }}
      onPointerMove={e => {
        if (start.current !== null) set(window.innerWidth - e.clientX)
      }}
      onPointerUp={e => {
        if (start.current === null) return
        start.current = null
        setDragging(false)
        onCommit(set(window.innerWidth - e.clientX))
      }}
      onPointerCancel={abort}
      onLostPointerCapture={abort}
      onDoubleClick={() => onCommit(set(PANEL_DEFAULT))}
      onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
        e.preventDefault()
        onCommit(set(clamp(width) + (e.key === "ArrowLeft" ? 16 : -16)))
      }}
    />
  )
}

export function siblingNames(
  root: GroupNode,
  parentPath: string[],
): Set<string> {
  let current: GroupNode = root
  for (const segment of parentPath) {
    const next = current.children.find(
      c => c.kind === "group" && c.name === segment,
    )
    if (!next || next.kind !== "group") return new Set()
    current = next
  }
  return new Set(current.children.map(c => c.name))
}

export function uniqueName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  let i = 1
  while (taken.has(`${base}${i}`)) i++
  return `${base}${i}`
}

/** All tokens in document order (the alias picker shows this order). */
export function flattenTokens(node: GroupNode): TokenNode[] {
  const out: TokenNode[] = []
  for (const child of node.children) {
    if (child.kind === "token") out.push(child)
    else out.push(...flattenTokens(child))
  }
  return out
}

export function findNode(
  node: GroupNode,
  path: string[],
): GroupNode | TokenNode | null {
  let current: GroupNode | TokenNode = node
  for (const segment of path) {
    if (current.kind !== "group") return null
    const next: GroupNode | TokenNode | undefined = current.children.find(
      c => c.name === segment,
    )
    if (!next) return null
    current = next
  }
  return current === node ? null : current
}
