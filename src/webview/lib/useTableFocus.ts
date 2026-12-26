import { useEffect, useLayoutEffect } from "react"

/** Whether the control that last had focus was in the detail panel. */
let inPanel = false

/** In place: the table's own box may be scrolled out of view. */
const focusOn = (selector: string) =>
  document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })

export const focusTable = () => focusOn(".table-wrap")

/** Focus left on nothing goes back where it was: to the panel while that is
 *  open, or else to the table, so the arrow keys carry on there. */
function catchFocus() {
  if (document.activeElement !== document.body) return
  if (inPanel && document.querySelector(".panel")) focusOn(".panel")
  else focusTable()
}

/** Not while another editor has focus: that would take it from there. */
const catchIfHere = () => {
  if (document.hasFocus()) catchFocus()
}

/**
 * Catches focus when the window gets it back with none of its controls
 * focused, as after a prompt (#181); when the panel or the selection bar
 * closes, or goes with its token, with the focused control in it; and when the
 * panel moves to another node, which replaces every control in it (#185).
 * `panelNode` is the node the panel shows, null while it waits for a rename to
 * reach the file.
 */
export function useTableFocus(
  panelShown: boolean,
  panelNode: string | null,
  barShown: boolean,
) {
  useEffect(() => {
    inPanel = false
    const note = (e: FocusEvent) => {
      inPanel = !!(e.target as Element).closest(".panel")
      // Not before a control has been used: Tab then starts at the toolbar.
      window.addEventListener("focus", catchFocus)
    }
    document.addEventListener("focusin", note)
    return () => {
      document.removeEventListener("focusin", note)
      window.removeEventListener("focus", catchFocus)
    }
  }, [])
  useHandBack(panelShown)
  useHandBack(barShown)
  useLayoutEffect(() => {
    if (panelNode !== null && inPanel) catchIfHere()
  }, [panelNode])
}

/** Catches the focus that goes with something `shown` when it closes. */
export function useHandBack(shown: boolean) {
  useLayoutEffect(() => (shown ? catchIfHere : undefined), [shown])
}
