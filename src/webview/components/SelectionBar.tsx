import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, Close, Trash, TypeIcon } from "../icons"
import {
  COMPOSITE_TYPES,
  PRIMITIVE_TYPES,
  type TokenNode,
  type TokenType,
} from "../../core/types"
import { deprecation } from "../../core/validate"

/** What can be done to the picked rows (spec 177). It sits under the table,
 *  so no row moves when it comes and goes. */
export function SelectionBar({
  tokens,
  onChangeType,
  onDeprecate,
  onDelete,
  onClear,
}: {
  /** The picked rows on show. */
  tokens: TokenNode[]
  onChangeType: (type: TokenType | undefined) => void
  /** Unset while the deprecation workflow is off. */
  onDeprecate?: (tokens: TokenNode[]) => void
  onDelete: () => void
  onClear: () => void
}) {
  // One already deprecated keeps the reason it has.
  const current = tokens.filter(t => deprecation(t) === undefined)
  const ref = useRef<HTMLDivElement>(null)
  // The bar goes when nothing is picked; the arrow keys carry on in the table.
  useLayoutEffect(() => {
    const bar = ref.current!
    return () => {
      // Not while another editor has focus: that would take it from there.
      if (document.hasFocus() && bar.contains(document.activeElement))
        document.querySelector<HTMLElement>(".table-wrap")!.focus()
    }
  }, [])
  return (
    <div
      ref={ref}
      className="selection-bar"
      role="toolbar"
      aria-label="Selected tokens"
    >
      <span className="selection-count" role="status">
        {tokens.length} selected
      </span>
      <TypeMenu onPick={onChangeType} />
      {onDeprecate && (
        <button
          className="secondary"
          disabled={!current.length}
          title={current.length ? undefined : "Already deprecated"}
          onClick={() => onDeprecate(current)}
        >
          Deprecate…
        </button>
      )}
      <button className="secondary" onClick={onDelete}>
        <Trash />
        Delete…
      </button>
      <button
        className="ghost"
        title="Clear selection (Esc)"
        aria-label="Clear selection"
        onClick={onClear}
      >
        <Close />
      </button>
    </div>
  )
}

/** The types to change to. A menu, not a select: on Windows and Linux an arrow
 *  key on a closed select picks the next option, which here would write it. */
function TypeMenu({
  onPick,
}: {
  onPick: (type: TokenType | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  const items = () => [
    ...wrap.current!.querySelectorAll<HTMLElement>("[role=menuitem]"),
  ]
  useEffect(() => {
    if (open) items()[0].focus()
  }, [open])
  const close = () => {
    setOpen(false)
    wrap.current!.querySelector("button")!.focus()
  }
  const item = (type: TokenType | undefined) => (
    <button
      key={type ?? ""}
      role="menuitem"
      tabIndex={-1}
      onClick={() => {
        close()
        onPick(type)
      }}
    >
      <TypeIcon type={type} />
      {type ?? "untyped"}
    </button>
  )
  return (
    <span
      ref={wrap}
      className="type-menu"
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={e => {
        if (!open) return
        const all = items()
        const i = all.indexOf(document.activeElement as HTMLElement)
        const to = {
          ArrowDown: (i + 1) % all.length,
          ArrowUp: (i - 1 + all.length) % all.length,
          Home: 0,
          End: all.length - 1,
        }[e.key]
        if (to !== undefined) all[to].focus()
        else if (e.key === "Escape") close()
        else return
        // Its own Escape: the rows stay picked.
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <button
        className="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Change type…
        <ChevronDown />
      </button>
      {open && (
        <div className="type-list" role="menu" aria-label="Change type">
          {item(undefined)}
          <hr />
          {PRIMITIVE_TYPES.map(item)}
          <hr />
          {COMPOSITE_TYPES.map(item)}
        </div>
      )}
    </span>
  )
}
