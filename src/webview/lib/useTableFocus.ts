import { useEffect, useLayoutEffect } from "react"

/** In place: the table's own box may be scrolled out of view. */
export function focusTable() {
  document
    .querySelector<HTMLElement>(".table-wrap")
    ?.focus({ preventScroll: true })
}

/** Focus left on nothing goes to the table, so the arrow keys carry on there. */
function catchFocus() {
  if (document.activeElement === document.body) focusTable()
}

/** Hands the keys back to the table when the window gets focus back with none
 *  of its controls focused, as after a prompt (#181), and when the panel or
 *  the selection bar closes, or goes with its token, with the focused control
 *  in it. */
export function useTableFocus(panelShown: boolean, barShown: boolean) {
  useEffect(() => {
    const back = () => window.addEventListener("focus", catchFocus)
    // Not before a control has been used: Tab then starts at the toolbar.
    document.addEventListener("focusin", back, { once: true })
    return () => {
      document.removeEventListener("focusin", back)
      window.removeEventListener("focus", catchFocus)
    }
  }, [])
  useHandBack(panelShown)
  useHandBack(barShown)
}

function useHandBack(shown: boolean) {
  useLayoutEffect(() => {
    if (!shown) return
    return () => {
      // Not while another editor has focus: that would take it from there.
      if (document.hasFocus()) catchFocus()
    }
  }, [shown])
}
