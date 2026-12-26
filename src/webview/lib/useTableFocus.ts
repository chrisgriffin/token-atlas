import { useEffect, useState } from "react"

/** In place: the table's own box may be scrolled out of view. */
const focusOn = (el: HTMLElement | null) => el?.focus({ preventScroll: true })

export const focusTable = () =>
  focusOn(document.querySelector<HTMLElement>(".table-wrap"))

const CONTROLS = "button, input, select, textarea, summary, [tabindex]"

/** Whether no control has focus, or the one that has it was just disabled. */
const unfocused = () =>
  document.activeElement === document.body ||
  !!document.activeElement?.matches(":disabled")

/**
 * Keeps focus off nothing, where neither the arrow keys nor Escape work:
 * - when the window gets it back with none of its controls focused, as after a
 *   prompt (#181);
 * - when the control that had it is removed or disabled, whatever did that
 *   (#185).
 * In the panel it goes to the control before the lost one, so Tab goes on from
 * there, or to the panel itself once that shows another node. Elsewhere it
 * goes to the table. `waiting` is true while the panel is gone only until a
 * rename reaches the file.
 */
export function useTableFocus(waiting: boolean) {
  const [keeper] = useState(focusKeeper)
  keeper.waiting = waiting
  useEffect(keeper.start, [keeper])
  // A rename the file never gets ends the wait with nothing removed.
  useEffect(keeper.settle, [keeper, waiting])
}

function focusKeeper() {
  /** The control that has focus, or had it until it was lost. */
  let last: Element | null = null
  let lost = false
  let inPanel = false
  /** The panel's controls before it, the nearest first. */
  let before: HTMLElement[] = []

  const place = () => {
    if (!unfocused()) return
    if (lost)
      for (const el of before) {
        focusOn(el)
        // Not one that has gone too, is disabled, or is folded away.
        if (document.activeElement === el) return
      }
    const panel = document.querySelector<HTMLElement>(".panel")
    if (inPanel && panel) focusOn(panel)
    else focusTable()
  }
  const focused = (e: FocusEvent) => {
    last = e.target as Element
    lost = false
    const panel = last.closest(".panel")
    inPanel = !!panel
    const all = [...(panel?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])]
    before = all.slice(0, Math.max(0, all.indexOf(last as HTMLElement)))
    before.reverse()
    // Not before a control has been used: Tab then starts at the toolbar.
    window.addEventListener("focus", place)
  }
  /** A box that closes as focus moves on has not lost it. */
  const moving = (e: FocusEvent) => {
    if (e.relatedTarget) last = null
  }
  const observer = new MutationObserver(records => {
    lost ||=
      unfocused() &&
      records.some(
        r =>
          (r.type === "attributes" && r.target === last) ||
          [...r.removedNodes].some(node => node.contains(last)),
      )
    keeper.settle()
  })

  const keeper = {
    waiting: false,
    start() {
      document.addEventListener("focusin", focused, true)
      document.addEventListener("focusout", moving, true)
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributeFilter: ["disabled"],
      })
      return () => {
        document.removeEventListener("focusin", focused, true)
        document.removeEventListener("focusout", moving, true)
        window.removeEventListener("focus", place)
        observer.disconnect()
      }
    },
    settle() {
      // Not while another editor has focus: that would take it from there.
      if (lost && !keeper.waiting && document.hasFocus()) place()
    },
  }
  return keeper
}
