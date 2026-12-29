# Visual editor decisions

Design choices already made for the visual editor (`src/webview/`). Keep them when you change it.

## The table

- **Rows never nest.** The Design Tokens view on the left does the navigating, so the table stays flat.
- **One section per group, as in Figma's variables table.** The heading shows the parent path dimmed and the group's own name in full, and sticks under the column header. A row shows only the token's own name.
- **A group's own tokens come before its subgroups.** Each group then has one heading, so the order can differ from the file's.
- **Group names keep their own case and can be edited.** They are never uppercased. Clicking a name in a heading opens the group's panel, where it is renamed.
- **The Name column stays in place while the table scrolls sideways.** It scrolls only when there are more mode columns than fit: each keeps at least 180px, room for a swatch and a reference, instead of shrinking until neither can be read. Headings stay in view in both directions. A table that fits, and any table with one value column, looks as it did.
- **A click anywhere in an editable cell starts the edit.** The text alone is too small a target.
- **The dropdown arrow in a value cell sits right after the content**, not at the cell's far edge.

How it is built:

- **A pinned heading needs a fixed header height.** Chrome sticks a table cell within the whole table, not within its `<tbody>`, so a group's heading does not leave with its group. Every heading sticks at the header's height instead (`top: 28px`), and each later one covers the one before.
- **The table uses `border-collapse: separate`.** A pinned cell then draws the divider as its own border. Under `collapse`, that border stays behind with the rows, and a group's first row is half a pixel shorter than the rest.
- **A click on a cell's empty space goes through `editCellAt`** (`Table.tsx`), which focuses the cell's `.cell[tabindex]` unless the click hit a control. A control counts only inside the clicked `<td>`: `.table-wrap` around every cell has `tabIndex={0}`, so an unbounded `closest("[tabindex]")` matches every click and nothing is ever edited.
- **Only a cell that holds an alias chip is a flex row** (`.cell:has(> .chip)` in `styles.ts`), so in a narrow mode column the chip shortens inside its own pill. Without it the cell cuts the chip off whole, because `text-overflow` treats an inline-block as one piece. The other cells stay blocks, because bare text in a flex row gets no ellipsis. It is a `:has` rule rather than a class in the markup so that one rule covers editable and read-only cells.

## Changing several rows

- **Each row has a checkbox**, because a click in the row's cells starts an edit. Cmd or Ctrl-click and Shift-click pick a row from anywhere on it, and those never start one.
- **The picked rows and the current row are separate.** A plain click or an arrow key moves the current row and leaves the picked ones alone. Shift counts from the current row.
- **The checkbox shows on hover, on the current row, and on every row once one is picked.** It sits in space the row already had, so names keep their place under the group's heading.
- **The bar of actions sits under the table.** Above it, every row would move as the first one is picked.
- **The types are a menu, not a select.** An arrow key on a closed select picks the next option on Windows and Linux, which here would write it to every picked row.
- **An action covers only the picked rows on show.** The count leaves out a row the filter hides, so what the bar says is what changes.
- **An inherited token has no checkbox.** It has no key in the file to change.
- **The arrow keys carry on in the table** after a prompt, finished or canceled, and when the control with focus goes away, as with a deleted row or the bar, the panel or the alias picker closing. Changing the type asks nothing, so focus stays on its button.
- **After the current row is deleted, the arrow keys go on from its place**: down to the row that followed it, up to the one before. A new filter or group starts at the top.
- **Each action is one undo step**, and runs the same code as the action on one row.
- **No move to another group.** A row alone cannot make one either: it changes the token's path, so every reference and code use has to follow.

## Values and aliases

- **A color you can edit has a color picker**, wherever it appears: a table cell, the detail panel, or a color inside a shadow, border or gradient.
- **The alias picker shows a swatch and the token's path in monospace.** A token that is not a color gets its type's icon.
- **No Value and Alias tabs.** The detail panel has one Value section, which shows whichever the token holds.
- **A value in place of a reference keeps the token's type**, written with it when the file does not give it.
- **A color typed without alpha keeps the alpha it had**, in the panel's hex boxes and in a table cell, and so does one picked with a swatch. Eight digits set it, `ff` for opaque, and so does alpha in `rgb()` or other color text. A short hex sets it only in a cell, which writes once the edit is done: in the panel `#ff00` is also a pause on the way to `#ff0000`.
- **An edit over color text is written in the text's own space**, from every control: sRGB for a hex, HSL for `hsl()`, and sRGB for a space the format does not have. `tokenAtlas.defaultColorSpace` is only for a color with nothing to keep: a new one, or one in place of a value that is no color.
- **An alpha that is not a number shows as an empty box in the panel**, and any edit to the color there drops or replaces it. A reference shows the number it resolves to, and an edit writes that number. The hex box and swatch there go by the same alpha.
- **A color no hex can show, as with a channel that is not a number, is black in the hex box**, and `#000000` typed there is written.
- **Color channels show the numbers the file holds.** sRGB red, green and blue stay 0 to 1, not 0 to 255.

## The detail panel

**Its text and number fields write as you type**, once typing pauses, and closing the panel with Escape writes what is left. Escape discards only an unfinished rename, and raw JSON waits for its _Save value_. Text a field cannot use writes nothing, and the field shows its value again once you leave it.

**An edit shows in the panel before the file has it**: one made there, a value or description edited in the table, and a new type from the bar under it. It also shows when the panel goes to another token and comes back. Only a reference just picked or unlinked waits for the file, while the panel stays on its token. The table shows an edit made in the panel only once the file has it, but an edit made there or from the bar builds on it. That includes a new type, which decides what a cell's swatch and reference list offer, and an edit in another mode's column. A mode built on another builds on an edit there too, while it has no value of its own. Typing back the value a cell still shows undoes a newer edit of its own on its way, and writes nothing in a mode that only follows the value being edited, whether that is Value or the mode beneath it. When an edit is refused, the field goes back to what the file has, or does so once you leave it if you are in it.

The header is still open to a better design. Until it gets one:

- **Its actions look like buttons, never bare icons.** Without a button's shape they read as loose icons.
- **Close sits alone in the top right corner, outlined.** It acts on the panel, so it stays out of the token's actions.
- **No token action sits beside the breadcrumb**, which can grow long. The space under it keeps a short one clear of the buttons.
- **No color swatch tile in the header.** It does not suit every token type.
- **Focus in the panel stays in it.** When the control with focus goes away or is disabled, as after Unlink, Remove or Reload, focus goes to the control before it, so Tab goes on from there. A held Enter does not press that one. When the panel moves to another node, as from a breadcrumb, the panel itself takes it. Escape then closes the panel.
- **Enter in a value or description field writes it and stays there**, so Escape and Tab still work.

## Modes

- **The mode switch is a dropdown, never a segmented control.** There is no telling how many themes a file has.
- **Side by side, each mode gets a column**, and a cell that holds an alias still shows the alias.
- **Every mode's cells can be edited**, not only the open file's. An edit never changes the mode beneath it, but an edit to a lower mode changes every mode built on it too, as does an edit to a file another context or a set also lists. A mode with nowhere of its own to write is read-only.
- **A mode built from several files writes to its last one.** Editing `darkHighContrast` adds an override there and never changes the `dark` file under it. A value there brings the token's type when that file does not give it: the open file's, or another mode's when the open file has none.
- **The component tier has no modes.** A resolver gives mode columns only to a file that is the last whole file of one of its contexts. A file only a set lists gets none from it.
- **Tokens Studio `$themes` get no mode columns.** They are sets inside one file, not a file per mode.
- **A mode whose last file is an installed package's is read-only beside your own file.** The next install would discard an edit there, and it never goes to a file beneath instead, where the package's value would still win.
- **A file whose own tokens hold `$extensions.mode` values gets the switch and the columns too.** An edit writes that mode's entry in the same file. When a resolver also lists the file as a mode, the resolver's modes show instead.
- **A resolver's modes also switch from the status bar**, or with **Token Atlas: Choose Active Token Files** (`src/host/activeSet.ts`). Modes inside the tokens switch only in the editor.
- **A mode's file that will not open leaves the editor open**, as anything else that fails does. A message says why, and the cell goes back to what the file has.

## Resizing

- **A canceled drag goes back to the width it started from and saves nothing**, for columns and for the panel. The width shown is the width saved.
- **Both resizers end the drag on `pointercancel` and `lostpointercapture`**, and a new one must too. A drag that ends only on `pointerup` keeps resizing as the pointer moves after an interruption.

## Prompts

The boxes that ask for a name or a reason are VS Code's `showInputBox`, which limits what they can show (checked in VS Code 1.142):

- **The line under the field is VS Code's.** It adds "(Press 'Enter' to confirm or 'Escape' to cancel)" to a `prompt`, and that cannot be turned off. With no `prompt` it shows a default sentence of its own.
- **Only a validation message replaces that line**, and an info one is drawn on a blue highlight. Both take a plain string, so a key name cannot be set in monospace.
- **A box that needs explaining has a `prompt`, with VS Code's words after it, and a short placeholder.** What matters goes in the `prompt`, because the placeholder disappears once typing starts. A screen reader's label for the box is the placeholder and the title, not the `prompt`.
- **Settle new wording from a screenshot of the real box**, since VS Code adds words of its own.

## Recorded elsewhere

- Editing a token a group inherits: [design.md § 4.3](./design.md#43-aliases--references).
- Deprecation, inlay hints, lint and rename in code: [design.md § 11](./design.md#11-language-features-and-checks).
- The setting behind one mode or side by side: `tokenAtlas.modeView` in the [README](../README.md#settings).
