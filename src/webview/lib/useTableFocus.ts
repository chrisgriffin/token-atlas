import { useEffect, useLayoutEffect } from "react"

/** Focus left on nothing goes to the table, so the arrow keys carry on there.
 *  In place: the table's own box may be scrolled out of view. */
function focusTable() {
  if (document.activeElement === document.body)
    document
      .querySelector<HTMLElement>(".table-wrap")
      ?.focus({ preventScroll: true })
}

/** Hands the keys back to the table when the window gets focus back with none
 *  of its controls focused, as after a prompt (#181), and when the panel or
 *  the selection bar goes with the focused control in it. */
export function useTableFocus(panelShown: boolean, barShown: boolean) {
  useEffect(() => {
    const back = () => window.addEventListener("focus", focusTable)
    // Not before a control has been used: Tab then starts at the toolbar.
    document.addEventListener("focusin", back, { once: true })
    return () => {
      document.removeEventListener("focusin", back)
      window.removeEventListener("focus", focusTable)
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
      if (document.hasFocus()) focusTable()
    }
  }, [shown])
}
