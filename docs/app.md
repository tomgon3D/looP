# App

Describes how the app behaves, how its data is built and where the code is. The reasons behind the model are in `docs/PLAN.md`.

## Behavior

### Canvas

- Any number of free-standing loops, each open (a line) or closed (a circle). They share one base size. The selection bar switches between open and closed.
- Wheel zooms at the pointer. Dragging the background pans; the middle button or Space pans anywhere, and so does dragging a loop that is larger than the window. "Show all" or `0` fits everything, `F` fits the selection.
- Sub-loops spread evenly on the rim and shrink as more are added. Changes are animated, unless the system asks for reduced motion.
- Loop names, arrows and line labels appear when there is room. A line label that would cover other text slides along its line or moves inward, and is hidden only if no place is free.

### Labels

- Labels are edited in the drawing. Clicking a line selects it and opens its field. Double-clicking a loop or pressing Enter names it. Enter or clicking elsewhere keeps the text, Escape drops it.
- Hovering an unlabeled line, or selecting its loop, shows "+ label" on it.
- A line label belongs to the loop before the line. The first line of an open loop or sub-loop belongs to the parent (`lead`).
- On a free-standing circle, the last and first line are one. It shows the label of the last sub-loop. If the circle also has a `lead`, for example because it was open before, the line splits into two halves with one label each, so no label disappears.
- The label after a loop is kept, but not shown, while the loop is free-standing.

### Dragging

- Any loop can be dragged; dragging a line drags the loop it belongs to. Holding a loop over another one for about a third of a second nests it. Moving well away from a parent takes it out, up to the canvas.
- Dropping quickly on a loop also nests, if the pointer has clearly left the old parent.
- An open line nested in a loop becomes a sub-loop. Taken out again in a later drag, it is a circle.
- Escape cancels a drag. A drag is one undo step.

### Clipboard

- Paste goes to the selected line, to the end of the selected loop, or to a free spot on the canvas if nothing is selected.
- While the copied loop or the latest copy is still selected, paste puts the next copy beside it instead of inside it. Duplicate (Ctrl+D) does the same.
- Copies go through the system clipboard as JSON and bring the prefabs they use, so they can be pasted into another window. The toolbar's Paste button only knows loops copied in the same window.
- Text fields keep their own copy, paste and undo. Two exceptions make clicking a line useful: pasting a copied loop while a label field is open inserts the loop, and Ctrl+Z in a field that was not changed undoes the last change in the drawing.

### Library

- "Save as prefab", or dropping a loop on the library, creates a prefab and turns the loop into its first placement.
- Prefabs are dragged onto a loop or the canvas. Clicking one highlights its placements and offers renaming, color, placing and deleting in the selection bar.
- An edit inside any placement reaches all of them. The line label after a placement belongs to that placement.
- Placements have a small diamond. Selecting one highlights the others and shows how often the prefab appears on the canvas, counting appearances inside other prefabs.
- "Make independent" unlinks one placement; prefabs inside it stay linked. Deleting a prefab makes its placements independent.
- A prefab cannot contain itself, directly or through other prefabs. Such a drop or paste is refused with a message.

### Files and autosave

- Save and Open use the browser's file dialogs, and Save then writes to the same file again. Browsers without the File System Access API download a file on each save.
- The workspace is also kept in the browser's storage (`loop-tool.autosave`) shortly after each change and when the page closes, and is restored on the next start. Undo steps are not kept.
- New and Open ask first if there are changes that were not saved to a file.

## Data model

A document is immutable. Every operation in `js/model.js` returns a new document that shares the unchanged parts.

```
document   { roots: [root], prefabs: [prefab] }
root       { x, y, open, loop }                        a free-standing loop; x, y is its center
loop       { id, label, color, lead, kids: [loop], after }
placement  { id, prefab, after }                       a loop that takes its content from a prefab
prefab     { id, label, color, lead, kids: [loop] }
```

- `color` is `''` or one of `red`, `orange`, `yellow`, `green`, `aqua`, `blue`, `violet`, `magenta`.
- The **body** of a loop is the object that holds its label, color, lead and kids: the loop itself, or the prefab of a placement. Edits are addressed to bodies. This is why an edit reaches all placements and undo reverts them together.
- A loop inside a prefab has one ID but appears once per placement. On screen a loop is therefore identified by its **path**, the list of loop IDs from the free-standing loop down to it. Selection and animation use paths.
- Undo is a list of earlier documents.

## File format

JSON, by default named `*.loops.json`:

```
{ "format": "loop-tool", "version": 1, "roots": [...], "prefabs": [...], "view": { "x", "y", "z" } }
```

`view` is optional. Loading fills in missing fields and replaces duplicate loop IDs. It refuses files of a newer version, placements of missing prefabs and prefabs that contain themselves. A change that older versions cannot read needs a higher `VERSION` in `js/model.js` and a conversion in `parse`.

## Code

Classic scripts that share the global `Loops`, loaded by `index.html` in this order:

| File | Content |
| --- | --- |
| `js/model.js` | Document, editing, prefabs, clipboard content, file reading, undo history, example |
| `js/layout.js` | Geometry, animation state, and `buildScene`, which turns document and view into shapes in screen pixels |
| `js/render.js` | Draws a scene into SVG, fits and places text |
| `js/app.js` | Current state, selection and all actions |
| `js/storage.js` | Files and autosave |
| `js/editor.js` | The label field in the drawing |
| `js/canvas.js` | View, frame loop, hit testing, dragging |
| `js/panels.js` | Top bar, library, selection bar, shortcuts, start of the app |

- Coordinates are converted to screen pixels in double precision before they reach SVG, which only keeps about seven digits. Curves are split only where they are on screen. This allows more than twenty levels of nesting; the zoom limit is `MAX_ZOOM` in `js/canvas.js`.
- Loops smaller than a pixel or off screen are not built, so heavily nested prefabs stay cheap.
- While dragging or typing, `app.preview` holds a document that is shown but not committed.

## Tests

`tests/model.html` runs the tests of model and layout in the browser and lists the results. They are also in `window.testResult`. Interaction has no automated tests.
