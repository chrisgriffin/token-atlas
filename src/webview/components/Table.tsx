import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import type {
  GroupNode,
  TokenNode,
  TokenType,
  ValidationIssue,
} from "../../core/types"
import type { ColumnWidths, Modes } from "../../shared/protocol"
import { summarize } from "../lib/css"
import { Glyph } from "./Glyph"
import { parseInline } from "../lib/inline"
import { reorderSiblings } from "../lib/reorder"
import { findGroup } from "../lib/groups"
import { all, extend, NONE, toggle, type Picked } from "../lib/picked"
import { scopeOf, sectionsOf } from "../lib/sections"
import { rowWindow } from "../lib/rowWindow"
import { useBand, useRowHeights } from "../lib/useBand"
import { isRef } from "../editors/fields"
import { InlineCell } from "./InlineCell"
import { DeprecatedPill, InheritedPill } from "./shared"
import { AliasPicker } from "./AliasPicker"
import { wouldCycle } from "../../core/aliases"
import { tokenIn } from "../../core/inlineModes"
import { typeInModes } from "../../core/modes"
import { isReference, referenceTarget } from "../../core/parse"
import { deprecation } from "../../core/validate"
import {
  Check,
  ChevronDown,
  ErrorIcon,
  Grip,
  Pencil,
  TypeIcon,
  WarningIcon,
} from "../icons"

/** Below these table widths the Description, then the Type, column drops out
 *  so names and values keep their room when the editor group is narrow; each
 *  value column past the first needs `MODE_ROOM` more. */
const SHOW_DESCRIPTION_MIN = 720
const MODE_ROOM = 240
const SHOW_TYPE_MIN = 480

type Column = keyof ColumnWidths
const LABELS: Record<Column, string> = {
  name: "Name",
  value: "Value",
  type: "Type",
}
/** Narrowest a resized column may go. */
const MIN: Record<Column, number> = { name: 80, value: 80, type: 64 }
/** The edit column is fixed; the flexible column (Description, or Value when
 *  Description is hidden) keeps at least this much, so with one value column a
 *  resize never makes the table scroll sideways. */
const EDIT_WIDTH = 40
const TYPE_WIDTH = 110
const FLEX_MIN = 120
/** Side by side, the mode columns and Description keep this much each: room for
 *  a swatch and a reference. Past that the table scrolls sideways under the
 *  Name column, which is then no narrower than `SIDE_NAME_MIN` by default. */
const MODE_MIN = 180
const SIDE_NAME_MIN = 160
const KEY_STEP = 16

/** A column's default width in px in a view `w` wide, mirroring the
 *  percentages the colgroup falls back to. */
function defaultWidth(col: Column, w: number, narrowName: boolean): number {
  if (col === "name") return w * (narrowName ? 0.24 : 0.36)
  return col === "value" ? w * 0.34 : TYPE_WIDTH
}

interface TableEdits {
  /** False refuses the name (a sibling has it): the cell stays open. */
  rename: (path: string[], newName: string) => boolean | void
  setValue: (path: string[], value: unknown) => void
  setDescription: (path: string[], description: string) => void
  /** Full new order of the keys under `parentPath`. */
  reorder: (parentPath: string[], order: string[]) => void
}

/** Drag state: the row being dragged and where it would land. */
interface Drag {
  key: string
  parentKey: string
  overKey: string | null
  after: boolean
}

interface TableProps {
  root: GroupNode
  /** Every token an alias may point at: this file's plus external ones. */
  aliasCandidates: TokenNode[]
  query: string
  /** Show only this group's subtree; empty shows the whole document. */
  scopePath: string[]
  selectedKey: string | null
  /** Validation issues keyed by dotted path. */
  issues: Map<string, ValidationIssue[]>
  /** A row's token with the edits still on their way to the file; in another
   *  mode's column, with that mode's, or those to a value it `follows`. */
  latest?: (token: TokenNode, mode?: string, follows?: boolean) => TokenNode
  onSelect: (path: string[]) => void
  onOpen: (path: string[]) => void
  edits: TableEdits
  /** Saved column widths (px), shared by every token file. */
  columnWidths?: ColumnWidths
  /** A resize finished: the full new set of widths, to save. */
  onColumnWidths?: (widths: ColumnWidths) => void
  /** A mode file's modes: one value column per shown context. */
  modes?: TableModes
  /** The rows picked for a bulk edit (#177). */
  picked?: Picked
  onPick?: (picked: Picked) => void
}

/** The contexts to show, of a mode file's modes (`Modes`), and where an edit
 *  to another context's cell goes. */
export interface TableModes extends Pick<Modes, "own" | "values" | "inline"> {
  shown: string[]
  setValue: (context: string, path: string[], value: unknown) => void
}

/** One value cell: a token as one context has it, and where an edit goes;
 *  no `setValue` is read-only. */
interface Cell {
  token: TokenNode
  /** The token an edit here builds on, with the edits still on their way. */
  latest: TokenNode
  /** An edit of this cell's own is on its way, which typing back what it
   *  shows undoes; one to a value this cell only follows is not. */
  stale: boolean
  setValue?: (value: unknown) => void
  /** The mode this token writes no value for, so the cell shows its `$value`. */
  fallbackIn?: string
  /** What an alias here may point at, as this column's mode has each one. */
  aliases: Aliases
}

interface Aliases {
  list: TokenNode[]
  byKey: Map<string, TokenNode>
}

/** `list` has this file's tokens first, and the first at a path is the one a
 *  reference means (local-first resolution). */
const aliasesFrom = (list: TokenNode[]): Aliases => ({
  list,
  byKey: new Map([...list].reverse().map(t => [t.path.join("."), t])),
})

/** A mode column's heading: a mode's own name, or Value for the `$value` that
 *  modes inside the tokens sit beside. */
export const modeLabel = (
  modes: Pick<Modes, "own" | "inline">,
  context: string,
) => (modes.inline && context === modes.own ? LABELS.value : context)

/** `node` as `context` defines it, for a cell outside this file. */
function modeToken(
  node: TokenNode,
  values: Modes["values"],
  context: string,
): TokenNode {
  const key = node.path.join(".")
  const cell = values[context]?.[key]
  const reference = isReference(cell?.value)
    ? referenceTarget(cell.value)
    : undefined
  return {
    ...node,
    value: cell?.value,
    isAlias: reference !== undefined,
    reference,
    // A `$ref` value is this token's `$value` only, not another mode's.
    valueFromRef: cell?.fallback === false ? undefined : node.valueFromRef,
    resolvedValue: cell?.resolved,
    resolvedType: node.resolvedType ?? typeInModes(values, context, key),
  }
}

/** True when a mouse event started inside an inline-editable cell or the
 *  row's checkbox, so a double click there does not open the panel. */
const inEditableCell = (e: MouseEvent) =>
  !!(e.target as HTMLElement).closest(".cell, input.inline, .pick")

/** Cmd, Ctrl or Shift held: a click that picks the row instead of editing it.
 *  In a text box, or the alias picker, the keys keep their usual meaning. */
const picks = (e: MouseEvent) =>
  (e.metaKey || e.ctrlKey || e.shiftKey) &&
  !(e.target as HTMLElement).closest("input.inline, .pick, .alias-popover")

/** A click on a cell's empty space edits it, as a click on its text does.
 *  A control inside the cell keeps its own click; the focusable table
 *  wrapper around every cell does not count as one. */
const editCellAt = (e: MouseEvent) => {
  const target = e.target as HTMLElement
  const td = target.closest("td")
  const control = target.closest("button, input, label, [tabindex]")
  if (!td || (control && td.contains(control))) return
  td.querySelector<HTMLElement>(".cell[tabindex]")?.focus()
}

/** The main token table: a heading per group, one row per token. A filter
 *  query leaves the matching tokens under their groups. Only the rows on
 *  screen are drawn (`lib/rowWindow.ts`). */
export function Table({
  root,
  aliasCandidates,
  query,
  scopePath,
  selectedKey,
  issues,
  latest = token => token,
  onSelect,
  onOpen,
  edits,
  columnWidths = {},
  onColumnWidths = () => {},
  modes,
  picked = NONE,
  onPick = () => {},
}: TableProps) {
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  /** Whether the last input was a key press, not a pointer's. */
  const byKey = useRef(true)
  const [width, setWidth] = useState(Infinity)
  const valueColumns = modes?.shown.length ?? 1
  const sideBySide = valueColumns > 1
  const showDescription =
    width >= SHOW_DESCRIPTION_MIN + MODE_ROOM * (valueColumns - 1)
  const showType = width >= SHOW_TYPE_MIN
  // Names give up room to whatever else needs it: Description, or more values.
  const narrowName = showDescription || sideBySide
  // Name always resizes; Value and Type only while Description is there to
  // take up the slack, and Value only while it is one column. The rest keep
  // their defaults.
  const resizable: Column[] = !showDescription
    ? ["name"]
    : sideBySide
      ? ["name", "type"]
      : ["name", "value", "type"]
  /** A column being dragged: its live width, saved on release. */
  const [live, setLive] = useState<ColumnWidths>({})
  const saved = { ...columnWidths, ...live }
  const px = (col: Column) =>
    saved[col] ??
    Math.max(
      defaultWidth(col, width, narrowName),
      col === "name" && sideBySide ? SIDE_NAME_MIN : 0,
    )
  const maxWidth = (col: Column) => {
    const others = (["name", "value", "type"] as Column[])
      .filter(
        c => c !== col && (resizable.includes(c) || (c === "type" && showType)),
      )
      .reduce(
        (sum, c) =>
          sum + (resizable.includes(c) ? px(c) : defaultWidth(c, width, false)),
        0,
      )
    return width - EDIT_WIDTH - FLEX_MIN - others
  }
  const clamp = (col: Column, w: number) =>
    Math.round(Math.max(MIN[col], Math.min(w, maxWidth(col))))
  /** The width a `<col>` asks for: a saved one, clamped, or the default. */
  const colWidth = (col: Column, fallback: string | number | undefined) =>
    resizable.includes(col) && saved[col] !== undefined
      ? clamp(col, saved[col]!)
      : fallback
  const nameWidth = clamp("name", px("name"))
  /** What the columns need side by side; wider than the view, it scrolls. */
  const needed = !sideBySide
    ? 0
    : nameWidth +
      MODE_MIN * (valueColumns + Number(showDescription)) +
      (showType ? Number(colWidth("type", TYPE_WIDTH)) : 0) +
      EDIT_WIDTH
  const scrolls = needed > width
  const resize = (col: Column) => ({
    live: (w: number) => setLive({ [col]: clamp(col, w) }),
    commit: (w: number) => {
      setLive({})
      onColumnWidths({ ...columnWidths, [col]: clamp(col, w) })
    },
    cancel: () => setLive({}),
    reset: () => {
      setLive({})
      const { [col]: _, ...rest } = columnWidths
      onColumnWidths(rest)
    },
    current: clamp(col, px(col)),
    min: MIN[col],
    max: maxWidth(col),
  })
  const q = query.trim().toLowerCase()
  const aliases = useMemo(() => aliasesFrom(aliasCandidates), [aliasCandidates])
  // In a mode's column each token counts, and shows, as that mode has it.
  const aliasesIn = useMemo(
    () =>
      new Map(
        (modes?.inline ? modes.shown : [])
          .filter(mode => mode !== modes!.own)
          .map(mode => [
            mode,
            aliasesFrom(
              aliases.list.map(t =>
                tokenIn(t, mode, key => aliases.byKey.get(key)),
              ),
            ),
          ]),
      ),
    [aliases, modes],
  )

  const scopeRoot = useMemo(() => scopeOf(root, scopePath), [root, scopePath])
  const sections = useMemo(() => sectionsOf(scopeRoot, q), [scopeRoot, q])
  const rows = useMemo(() => sections.flatMap(s => s.rows), [sections])
  const places = useMemo(
    () =>
      new Map(
        sections.flatMap((s, section) =>
          s.rows.map(({ key }, row) => [key, { section, row }] as const),
        ),
      ),
    [sections],
  )

  /** The row a focused control is in: an edit or an open picker. */
  const [heldKey, setHeldKey] = useState<string | undefined>()
  const currentKey = focusKey ?? selectedKey
  const blocks = rowWindow(
    sections.map(s => ({ heading: s.heading, rows: s.rows.length })),
    useRowHeights(wrapRef),
    useBand(wrapRef),
    // Rows in use stay drawn wherever the table is scrolled.
    [selectedKey, focusKey, heldKey, drag?.key].flatMap(
      key => places.get(key ?? "") ?? [],
    ),
  )
  useEffect(() => {
    const drawn = wrapRef.current!.querySelectorAll<HTMLElement>("tr.token")
    const row = [...drawn].find(tr => tr.dataset.key === currentKey)
    row?.scrollIntoView?.({ block: "nearest" })
  }, [currentKey])

  // Drag and Alt+Arrow both reorder within a section, where the rows on
  // screen are the token's real neighbours; a filter breaks that up.
  const canReorder = !q

  // The wrapper element swaps between the table and the empty message, so
  // re-observe whichever one is mounted.
  const empty = sections.length === 0
  useEffect(() => {
    // Both the table and the empty message carry the ref.
    const el = wrapRef.current!
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [empty])

  const order = useMemo(() => rows.map(r => r.key), [rows])
  /** The current row's place, kept for when that row is deleted. */
  const place = useRef({ order, at: 0, view: "" })
  const view = JSON.stringify([scopePath, q])
  useEffect(() => {
    const at = order.indexOf(currentKey ?? "")
    if (at >= 0) place.current = { order, at, view }
  }, [order, currentKey, view])
  /** The row an arrow key goes to with no current row: on from where that was,
   *  or the top in another scope or filter. */
  const resume = (step: 1 | -1) => {
    const was = place.current
    if (was.view !== view) return 0
    // It or, once deleted, the first row left of those that followed it.
    const next = was.order.slice(was.at).find(key => places.has(key))
    const at = next === undefined ? rows.length : order.indexOf(next)
    return step === 1 && next !== was.order[was.at] ? at : at + step
  }
  // An inherited token has no key in this file, so no bulk edit takes one.
  const own = useMemo(
    () => new Set(rows.flatMap(r => (r.node.inheritedFrom ? [] : [r.key]))),
    [rows],
  )
  const extendTo = (key: string) =>
    onPick(extend(picked, order, k => own.has(k), currentKey, key))
  /** Picks a row, or with Shift every row from the current one to it, and
   *  makes it the current row. */
  const pickRow = (node: TokenNode, key: string, run: boolean) => {
    if (run) extendTo(key)
    else if (own.has(key)) onPick(toggle(picked, key))
    setFocusKey(key)
    onSelect(node.path)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = rows.findIndex(r => r.key === currentKey)
    const row = i >= 0 ? rows[i] : undefined
    // Alt+Arrow moves the token among its siblings, as Alt+Arrow moves a line
    // in VS Code. Same intent as drag and drop.
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault()
      if (!row || !canReorder) return
      const parentPath = row.node.path.slice(0, -1)
      // A row's parent is the group the table walked to list it.
      const children = findGroup(root, parentPath)!.children
      const siblings = children.map(c => c.name)
      // The neighbour on screen: subgroups are listed in sections of their own.
      const tokens = children.filter(c => c.kind === "token").map(c => c.name)
      const target =
        tokens[tokens.indexOf(row.node.name) + (e.key === "ArrowDown" ? 1 : -1)]
      const order =
        target === undefined
          ? null
          : reorderSiblings(
              siblings,
              row.node.name,
              target,
              e.key === "ArrowDown",
            )
      if (order) edits.reorder(parentPath, order)
      return
    }
    const move = (to: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))]
      if (!next) return
      setFocusKey(next.key)
      onSelect(next.node.path)
      if (e.shiftKey) extendTo(next.key)
    }
    switch (e.key) {
      case " ":
        // On a control, Space is that control's.
        if (e.target !== e.currentTarget || !row) return
        pickRow(row.node, row.key, false)
        break
      case "a":
        if (!e.metaKey && !e.ctrlKey) return
        // Let past, VS Code selects the page's text as well.
        e.stopPropagation()
        onPick(all(picked, [...own]))
        break
      case "ArrowDown":
        move(row ? i + 1 : resume(1))
        break
      case "ArrowUp":
        move(row ? i - 1 : resume(-1))
        break
      case "Home":
        move(0)
        break
      case "End":
        move(rows.length - 1)
        break
      case "Enter":
        if (row) onOpen(row.node.path)
        break
      default:
        return
    }
    e.preventDefault()
  }

  // Drag and drop reorders a row among its siblings (same parent). Dropping
  // into another group is not supported: that changes the token's path and
  // every reference to it. Disabled while filtering, since rows are then not
  // contiguous siblings.
  const parentKeyOf = (node: TokenNode) => node.path.slice(0, -1).join(".")
  const dragProps = (node: TokenNode, key: string) => {
    if (!canReorder) return {}
    const parentKey = parentKeyOf(node)
    return {
      onDragOver: (e: React.DragEvent<HTMLTableRowElement>) => {
        if (!drag || drag.parentKey !== parentKey || drag.key === key) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "move"
        const r = e.currentTarget.getBoundingClientRect()
        const after = e.clientY > r.top + r.height / 2
        if (drag.overKey !== key || drag.after !== after)
          setDrag({ ...drag, overKey: key, after })
      },
      onDrop: (e: React.DragEvent<HTMLTableRowElement>) => {
        e.preventDefault()
        if (!drag || drag.parentKey !== parentKey || drag.key === key) return
        const siblings = findGroup(root, node.path.slice(0, -1))!.children.map(
          c => c.name,
        )
        const order = reorderSiblings(
          siblings,
          drag.key.split(".").pop()!,
          key.split(".").pop()!,
          drag.after,
        )
        setDrag(null)
        if (order) edits.reorder(node.path.slice(0, -1), order)
      },
    }
  }
  const handleProps = (node: TokenNode, key: string) =>
    !canReorder
      ? { draggable: false }
      : {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = "move"
            e.dataTransfer.setData("text/plain", key)
            // Drag image = the whole row, not just the grip.
            e.dataTransfer.setDragImage(e.currentTarget.closest("tr")!, 0, 0)
            setDrag({
              key,
              parentKey: parentKeyOf(node),
              overKey: null,
              after: false,
            })
          },
          onDragEnd: () => setDrag(null),
        }
  const dropClass = (key: string) =>
    drag?.overKey === key ? (drag.after ? " drop-after" : " drop-before") : ""
  const dragClass = (key: string) => (drag?.key === key ? " dragging" : "")

  if (empty) {
    return (
      // Focusable, so the table still has focus once there are rows again.
      <div
        ref={wrapRef}
        tabIndex={-1}
        style={{ padding: 16, opacity: 0.6, outline: "none" }}
      >
        {q ? "No matching tokens." : "No tokens yet."}
      </div>
    )
  }

  const columns = 2 + valueColumns + Number(showType) + Number(showDescription)
  return (
    <div
      ref={wrapRef}
      className={`table-wrap${picked.keys.size ? " picking" : ""}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDownCapture={() => (byKey.current = false)}
      onKeyDownCapture={() => (byKey.current = true)}
      onFocus={e => {
        setHeldKey(e.target.closest<HTMLElement>("tr.token")?.dataset.key)
        // To the browser a control under the names is in view already. Not on a
        // press: the table would move between it and its release.
        if (
          scrolls &&
          byKey.current &&
          e.target.closest("td:not(:first-child)")
        )
          e.target.scrollIntoView?.({ block: "nearest", inline: "nearest" })
      }}
      onBlur={() => {
        setFocusKey(null)
        setHeldKey(undefined)
      }}
    >
      <table
        className={scrolls ? "tokens scrolls" : "tokens"}
        style={
          scrolls
            ? ({
                minWidth: needed,
                "--view-width": `${width}px`,
                "--name-width": `${nameWidth}px`,
              } as CSSProperties)
            : undefined
        }
        // The header, then every heading and token, drawn or not.
        aria-rowcount={1 + rows.length + sections.filter(s => s.heading).length}
      >
        <colgroup>
          <col
            style={{
              // A percentage would be of the whole table, not of the view.
              width: scrolls
                ? "var(--name-width)"
                : colWidth("name", narrowName ? "24%" : "36%"),
            }}
          />
          {sideBySide ? (
            modes!.shown.map(c => <col key={c} />)
          ) : (
            <col
              style={{
                width: colWidth("value", showDescription ? "34%" : undefined),
              }}
            />
          )}
          {showType && <col style={{ width: colWidth("type", TYPE_WIDTH) }} />}
          {showDescription && <col />}
          <col style={{ width: EDIT_WIDTH }} />
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {(["name", "value", "type"] as Column[])
              .filter(col => col !== "type" || showType)
              .flatMap(col =>
                col === "value" && modes
                  ? modes.shown.map(c => ({ col, label: modeLabel(modes, c) }))
                  : [{ col, label: LABELS[col] }],
              )
              .map(({ col, label }, i) => (
                <th
                  // Not the label: a mode may be named "Value" too.
                  key={i}
                  className={
                    col === "value" && label !== LABELS.value
                      ? "mode-head"
                      : undefined
                  }
                >
                  {label}
                  {resizable.includes(col) &&
                    !(col === "value" && sideBySide) && (
                      <ColumnResizer label={label} {...resize(col)} />
                    )}
                </th>
              ))}
            {showDescription && <th>Description</th>}
            <th aria-label="Edit" />
          </tr>
        </thead>
        {blocks.map((block, b) => {
          if ("gap" in block)
            return (
              <tbody key={`gap ${b}`}>
                <Gap height={block.gap} columns={columns} />
              </tbody>
            )
          const {
            group,
            rows: sectionRows,
            heading,
            index,
          } = sections[block.section]
          return (
            <tbody key={group.join(".")}>
              {heading && (
                <tr className="section" aria-rowindex={index}>
                  <th
                    scope="rowgroup"
                    // The whole heading is the innermost group's; each parent
                    // name's own context overrides it.
                    data-vscode-context={headingContext(root, [
                      ...scopeRoot.path,
                      ...group,
                    ])}
                    colSpan={columns}
                  >
                    <div className="section-path">
                      {group.map((seg, i) => {
                        // Each name opens its group's panel. Not a Tab stop, as
                        // the row controls outside the selected row are not.
                        const name = (
                          <button
                            className="section-name"
                            tabIndex={-1}
                            data-vscode-context={headingContext(root, [
                              ...scopeRoot.path,
                              ...group.slice(0, i + 1),
                            ])}
                            title={`Open ${[...scopeRoot.path, ...group.slice(0, i + 1)].join(".")}`}
                            onClick={() =>
                              onOpen([
                                ...scopeRoot.path,
                                ...group.slice(0, i + 1),
                              ])
                            }
                          >
                            {seg}
                          </button>
                        )
                        return i < group.length - 1 ? (
                          <span key={i} className="section-parent">
                            {name}
                            <span className="section-sep">/</span>
                          </span>
                        ) : (
                          <span key={i}>{name}</span>
                        )
                      })}
                    </div>
                  </th>
                </tr>
              )}
              {block.parts.map((part, p) => {
                if ("gap" in part)
                  return (
                    <Gap key={`gap ${p}`} height={part.gap} columns={columns} />
                  )
                const { node, key } = sectionRows[part.row]
                return (
                  <TokenRow
                    key={key}
                    rowIndex={index + Number(heading) + part.row}
                    token={node}
                    latest={latest(node)}
                    active={selectedKey === key}
                    focused={focusKey === key}
                    picked={picked.keys.has(key)}
                    onPick={run => pickRow(node, key, run)}
                    issues={issues.get(key)}
                    showType={showType}
                    showDescription={showDescription}
                    onClick={() => {
                      setFocusKey(key)
                      onSelect(node.path)
                    }}
                    onOpen={() => onOpen(node.path)}
                    edits={edits}
                    cells={
                      modes
                        ? modes.shown.map(c => {
                            if (c === modes.own)
                              return {
                                token: node,
                                latest: latest(node),
                                stale: latest(node).value !== node.value,
                                setValue: v => edits.setValue(node.path, v),
                                aliases,
                              }
                            const cell = modes.values[c]?.[key]
                            const token = modeToken(node, modes.values, c)
                            return {
                              token,
                              latest: latest(token, c),
                              stale:
                                latest(token, c, false).value !== token.value,
                              setValue:
                                modes.inline || cell?.file
                                  ? v => modes.setValue(c, node.path, v)
                                  : undefined,
                              fallbackIn: cell?.fallback ? c : undefined,
                              aliases: aliasesIn.get(c) ?? aliases,
                            }
                          })
                        : [
                            {
                              token: node,
                              latest: latest(node),
                              stale: latest(node).value !== node.value,
                              setValue: v => edits.setValue(node.path, v),
                              aliases,
                            },
                          ]
                    }
                    rowProps={dragProps(node, key)}
                    gripProps={handleProps(node, key)}
                    extraClass={dropClass(key) + dragClass(key)}
                  />
                )
              })}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}

/** Empty space as tall as the rows left out there. */
function Gap({ height, columns }: { height: number; columns: number }) {
  return (
    <tr className="gap" aria-hidden="true">
      <td colSpan={columns} style={{ height }} />
    </tr>
  )
}

/** Severity icon after a row's name; hover lists the messages, click opens the
 *  panel, which shows them too. Unlike the selected row's edit button it is not a tab
 *  stop: keyboard users reach the same Problems section with Enter on the row.
 *  The label is the count and `title` supplies the messages as its description,
 *  so screen readers announce them once. */
function IssueMark({
  issues,
  onOpen,
}: {
  issues?: ValidationIssue[]
  onOpen: () => void
}) {
  if (!issues?.length) return null
  const error = issues.some(i => i.severity === "error")
  const messages = issues.map(i => i.message).join("\n")
  return (
    <button
      className={`ghost issue-mark ${error ? "sev-error" : "sev-warning"}`}
      tabIndex={-1}
      title={messages}
      aria-label={`${issues.length} ${issues.length === 1 ? "problem" : "problems"}`}
      onClick={e => {
        e.stopPropagation()
        onOpen()
      }}
    >
      {error ? <ErrorIcon /> : <WarningIcon />}
    </button>
  )
}

function TokenRow({
  token,
  latest,
  rowIndex,
  active,
  focused,
  picked,
  onPick,
  issues,
  showType,
  showDescription,
  onClick,
  onOpen,
  edits,
  cells,
  rowProps,
  gripProps,
  extraClass,
}: {
  token: TokenNode
  /** `token` with the edits still on their way to the file. */
  latest: TokenNode
  /** Its place in the whole table, for a screen reader. */
  rowIndex: number
  active: boolean
  focused: boolean
  picked: boolean
  /** Picks this row; `run` takes in every row up to it. */
  onPick: (run: boolean) => void
  issues?: ValidationIssue[]
  showType: boolean
  showDescription: boolean
  onClick: () => void
  onOpen: () => void
  edits: TableEdits
  /** The value columns: this file's, or one per shown mode. */
  cells: Cell[]
  rowProps: React.HTMLAttributes<HTMLTableRowElement>
  gripProps: React.HTMLAttributes<HTMLSpanElement>
  extraClass: string
}) {
  const type = token.resolvedType ?? token.type
  return (
    <tr
      className={`token${active ? " active" : ""}${focused ? " focused" : ""}${picked ? " picked" : ""}${extraClass}`}
      {...rowProps}
      data-key={token.path.join(".")}
      aria-rowindex={rowIndex}
      data-vscode-context={rowContext(token)}
      onMouseDown={e => {
        if (!picks(e)) return
        // Focus would start the edit; the table takes it, for the arrow keys.
        e.preventDefault()
        e.currentTarget.closest<HTMLElement>(".table-wrap")!.focus()
      }}
      onClickCapture={e => {
        if (!picks(e)) return
        e.preventDefault()
        e.stopPropagation()
        onPick(e.shiftKey)
      }}
      onClick={e => {
        // Focus first: moving focus blurs the table wrapper, which clears the
        // row's focus, and onClick then sets it again.
        editCellAt(e)
        onClick()
      }}
      onDoubleClick={e => {
        if (!inEditableCell(e) && !picks(e)) onOpen()
      }}
    >
      <td>
        <div className="name-cell">
          <span
            className="grip"
            title="Drag, or Alt+↑/↓, to reorder"
            {...gripProps}
          >
            <Grip />
          </span>
          {token.inheritedFrom ? (
            <span className="pick-gap" />
          ) : (
            <button
              className="pick"
              role="checkbox"
              aria-checked={picked}
              aria-label={`Select ${token.name}`}
              tabIndex={active ? 0 : -1}
              onClick={e => {
                e.stopPropagation()
                // The table's keys go by the current row, not by the box.
                e.currentTarget.closest<HTMLElement>(".table-wrap")!.focus()
                onPick(e.shiftKey)
              }}
            >
              <Check />
            </button>
          )}
          <InlineCell
            grow
            text={token.name}
            title={token.path.join(".")}
            tabbable={active}
            commit={t => {
              const n = t.trim()
              // An inherited token has no key of its own to rename.
              if (token.inheritedFrom) return false
              if (!n || n.includes(".") || n.includes("{") || n.includes("}"))
                return false
              return edits.rename(token.path, n) !== false
            }}
          />
          <InheritedPill from={token.inheritedFrom} />
          <DeprecatedPill value={token.deprecated} />
          <IssueMark issues={issues} onOpen={onOpen} />
        </div>
      </td>
      {cells.map((cell, i) => (
        <td key={i}>
          <ValueCell {...cell} compact={cells.length > 1} tabbable={active} />
        </td>
      ))}
      {showType && (
        <td>
          <span className="cell type-cell">
            <TypeIcon type={type} />
            {type ?? "—"}
          </span>
        </td>
      )}
      {showDescription && (
        <td>
          <InlineCell
            className="dim"
            tabbable={active}
            text={token.description ?? ""}
            stale={latest.description !== token.description}
            placeholder="Description"
            commit={t => {
              edits.setDescription(token.path, t.trim())
              return true
            }}
          />
        </td>
      )}
      <td className="edit-cell">
        <button
          className="ghost edit"
          tabIndex={active ? 0 : -1}
          title="Edit"
          aria-label={`Edit ${token.name}`}
          onClick={e => {
            e.stopPropagation()
            onOpen()
          }}
        >
          <Pencil />
        </button>
      </td>
    </tr>
  )
}

/**
 * What a right-click on a group heading, or a name in one, tells the menu.
 * A group `$extends` alone gives (`inheritedFrom`) has no key of
 * its own to rename or delete, so it is the inherited section, as an
 * inherited token is.
 */
function headingContext(root: GroupNode, path: string[]): string {
  return JSON.stringify(
    findGroup(root, path)?.inheritedFrom
      ? { webviewSection: "inherited", path }
      : { webviewSection: "group", path },
  )
}

/**
 * What a right-click on the row tells VS Code's `webview/context` menu:
 * its section, its path, and whether it is deprecated. An
 * inherited token has no key of its own, so it is a section of its own.
 */
function rowContext(token: TokenNode): string {
  return JSON.stringify(
    token.inheritedFrom
      ? { webviewSection: "inherited", path: token.path }
      : {
          webviewSection: "token",
          path: token.path,
          tokenDeprecated: deprecation(token) !== undefined,
        },
  )
}

/** A token's value as one column shows it: inline edit, swatch picker and
 *  alias picker, or the value alone when `setValue` is unset (read-only).
 *  `compact`, for side-by-side mode columns, puts an alias's resolved swatch
 *  in front of its chip and its resolved value in the tooltip. */
function ValueCell({
  token,
  latest,
  stale,
  setValue,
  fallbackIn,
  aliases,
  compact,
  tabbable,
}: Cell & {
  compact: boolean
  tabbable: boolean
}) {
  const type = token.resolvedType ?? token.type
  const resolved = token.resolvedValue
  const resolvedText = resolved === undefined ? "" : summarize(resolved, type)
  // A `$ref` into another token's value (a property reference) holds the
  // pointer object as its value; what it stands for is the resolved value.
  const value = token.valueFromRef ? resolved : token.value
  // An edit here builds on the newest value, or on the one shown when that is
  // a reference, which has no color space or alpha of its own.
  const newest = latest.valueFromRef ? resolved : latest.value
  const base = isRef(newest) ? value : newest
  // Taken off with none in its place, a type leaves the cell as it was.
  const newType = latest.type === token.type ? undefined : latest.type
  const text = token.isAlias
    ? `{${token.reference}}`
    : summarize(value, token.type)
  const shown = token.isAlias ? (
    <>
      {compact && <Glyph value={resolved} type={type} />}
      <span className="chip">{text}</span>
    </>
  ) : value === undefined ? undefined : (
    <>
      <Glyph
        value={value}
        type={token.type}
        base={base}
        // A color would not fit a new type.
        onPick={token.type === "color" && !newType ? setValue : undefined}
        tabbable={tabbable}
      />
      {text}
    </>
  )
  const target = token.isAlias
    ? `${token.reference}${compact ? ` → ${resolvedText || "unresolved"}` : ""}`
    : undefined
  const title =
    fallbackIn === undefined
      ? target
      : [target, `Not set for ${fallbackIn}, so it follows Value`]
          .filter(Boolean)
          .join("\n")
  return (
    <div className={`value-cell${fallbackIn === undefined ? "" : " fallback"}`}>
      {setValue ? (
        <InlineCell
          mono
          text={text}
          placeholder="—"
          tabbable={tabbable}
          title={title ?? "Click to edit"}
          stale={stale}
          commit={t => {
            // Typed back to what it shows, it is the file's value again, whole;
            // with nothing shown or a new type on its way, it writes nothing.
            if (t.trim() === text.trim()) {
              if (text && !newType) setValue(token.value)
              return true
            }
            // With its own type just taken off and no other, it reads as
            // before; one a group gave goes with the group's.
            const was = token.typeIsInherited ? undefined : token.type
            // The one a value typed over a reference keeps, or takes from
            // another mode, comes before a group's, as the file has it. Over
            // a value, a type on its way is the open file's once it lands,
            // which the host takes before another mode's.
            const own =
              latest.typeIsInherited && token.isAlias ? undefined : newType
            const typed =
              own ??
              (token.isAlias || token.resolvedType !== token.type
                ? token.resolvedType
                : undefined) ??
              latest.type ??
              was
            const parsed = parseInline(t, typed, base, text)
            if (parsed === undefined) return false
            setValue(parsed)
            return true
          }}
        >
          {shown}
        </InlineCell>
      ) : (
        <span
          className="cell mono readonly"
          title={[title, "Read-only: this mode has no file of yours to write"]
            .filter(Boolean)
            .join("\n")}
        >
          {shown ?? "—"}
        </span>
      )}
      {token.isAlias &&
        !compact &&
        (resolved === undefined ? (
          <span className="resolved sev-error">unresolved</span>
        ) : (
          <span className="resolved mono" title={resolvedText}>
            <span className="arrow">→</span>
            <Glyph value={resolved} type={type} />
            {resolvedText}
          </span>
        ))}
      {setValue && (
        <AliasSelect
          token={token}
          newType={newType}
          aliases={aliases}
          tabbable={tabbable}
          onPick={ref => setValue(`{${ref}}`)}
        />
      )}
    </div>
  )
}

/** Chevron that opens a popover listing tokens this one may alias: same
 *  type (any type if this token is untyped), not itself, no cycles. Rows
 *  show a swatch and the monospace path, with a search box. */
function AliasSelect({
  token,
  newType,
  aliases,
  tabbable,
  onPick,
}: {
  token: TokenNode
  /** One still on its way to the file. */
  newType: TokenType | undefined
  aliases: Aliases
  /** In the Tab order: true for the selected row only. */
  tabbable: boolean
  onPick: (reference: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  })
  const wrap = useRef<HTMLSpanElement>(null)
  const type = newType ?? token.resolvedType ?? token.type
  const self = token.path.join(".")
  const fits = useCallback(
    (t: TokenNode) => {
      const key = t.path.join(".")
      if (key === self) return false
      if (type && (t.resolvedType ?? t.type) !== type) return false
      return !wouldCycle(aliases.byKey, self, key)
    },
    [aliases, self, type],
  )
  // One is enough to offer the picker; the whole list waits until it opens.
  const any = useMemo(() => aliases.list.some(fits), [aliases, fits])
  const options = useMemo(
    () => (open ? aliases.list.filter(fits) : []),
    [open, aliases, fits],
  )

  // The table cell clips overflow, so the popover is fixed to the viewport
  // below the trigger and follows it on scroll. Close on outside click.
  const place = () => {
    const r = wrap.current?.getBoundingClientRect()
    if (!r) return
    const width = Math.min(380, window.innerWidth * 0.8)
    setPos({
      top: r.bottom + 4,
      left: Math.max(
        8,
        Math.min(r.right - width, window.innerWidth - width - 8),
      ),
    })
  }
  useEffect(() => {
    if (!open) return
    // A mousedown inside never gets here: the wrapper stops it.
    const onDown = () => setOpen(false)
    document.addEventListener("mousedown", onDown)
    document.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [open])

  const toggle = () => {
    place()
    setOpen(o => !o)
  }

  if (!any) return null
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return (
    <span
      ref={wrap}
      className="alias-wrap"
      onMouseDown={stop}
      onDoubleClick={stop}
      onKeyDown={e => {
        if (e.key === "Escape") setOpen(false)
        e.stopPropagation()
      }}
    >
      <button
        className="ghost alias-trigger"
        tabIndex={tabbable ? 0 : -1}
        title={
          type ? `Alias to another ${type} token` : "Alias to another token"
        }
        aria-label="Alias to another token"
        aria-expanded={open}
        onClick={toggle}
      >
        <ChevronDown />
      </button>
      {open && (
        <div
          className="alias-popover"
          role="dialog"
          aria-label="Choose a token to alias"
          // The button's click goes on to the row, which it makes the current one.
          onClick={stop}
          style={{ top: pos.top, left: pos.left }}
        >
          <AliasPicker
            autoFocus
            tokens={options}
            currentPath={token.path}
            currentType={newType ?? token.type}
            selectedRef={token.reference}
            onPick={ref => {
              onPick(ref)
              setOpen(false)
            }}
          />
        </div>
      )}
    </span>
  )
}

/** Drag handle on a header cell's right border. Dragging resizes live and
 *  saves on release; a cancelled drag, or one that loses pointer capture,
 *  drops back to the saved width; ← / → resize by 16px and save; double-click
 *  resets the column to its default. The same shape as the side panel's
 *  resizer. */
function ColumnResizer({
  label,
  live,
  commit,
  cancel,
  reset,
  current,
  min,
  max,
}: {
  label: string
  live: (w: number) => void
  commit: (w: number) => void
  cancel: () => void
  reset: () => void
  current: number
  min: number
  max: number
}) {
  const start = useRef<{ x: number; w: number } | null>(null)
  // The header cell's rendered width: what a drag starts from when the
  // column still has its percentage default.
  const rendered = (el: HTMLElement) =>
    el.parentElement!.getBoundingClientRect().width
  const startWidth = (el: HTMLElement) =>
    Number.isFinite(current) ? current : rendered(el)
  // A release clears `start` first, so the capture it then loses ends nothing.
  const abort = () => {
    if (!start.current) return
    start.current = null
    cancel()
  }
  return (
    <div
      className="col-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      aria-valuenow={Number.isFinite(current) ? Math.round(current) : undefined}
      aria-valuemin={min}
      aria-valuemax={Number.isFinite(max) ? Math.round(max) : undefined}
      tabIndex={0}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, w: rendered(e.currentTarget) }
      }}
      onPointerMove={e => {
        if (start.current) live(start.current.w + e.clientX - start.current.x)
      }}
      onPointerUp={e => {
        if (!start.current) return
        const w = start.current.w + e.clientX - start.current.x
        start.current = null
        commit(w)
      }}
      onPointerCancel={abort}
      onLostPointerCapture={abort}
      onDoubleClick={reset}
      onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
        e.preventDefault()
        e.stopPropagation()
        commit(
          startWidth(e.currentTarget) +
            (e.key === "ArrowRight" ? KEY_STEP : -KEY_STEP),
        )
      }}
    />
  )
}
