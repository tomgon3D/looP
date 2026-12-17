# App

Describes how lööP behaves, how its data is built and where the code is. The reasons behind the model are in `docs/PLAN.md`.

## Behavior

### Canvas

- Any number of free-standing loops, each open (a line) or closed (a circle). They share one base size. The selection bar switches between open and closed.
- Wheel zooms at the pointer. Dragging the background pans; the middle button or Space pans anywhere, and so does dragging a loop that is larger than the window. "Show all" or `0` fits everything, `F` fits the selection.
- Sub-loops attach to points that spread evenly on the rim, and shrink as more points are added. Changes are animated, unless the system asks for reduced motion.
- Loop names, arrows and line labels appear when there is room. A line label that would cover other text slides along its line or moves inward, and is hidden only if no place is free.

### Lines and color

- Curves join without visible corners: position, direction and curvature match at each joint.
- Where a line crosses itself at the foot of a sub-loop, the way in passes below the way out. It ends along the outline of the line above it, with a narrow gap of even width, 0.8 times the line width. Loops smaller than 12 pixels in radius have no gap. Selection and drop highlights pass under themselves in the same way.
- The color of a loop reaches its line everywhere, up to the crossings. At a branch, the area ends at the line of the outside loop. On a ring, it covers the whole disc and the areas between the ring and the crossings outside it. Open lines have no color.
- Clicking or dragging anywhere on that area takes the loop.

### Clicking lines

- A click within 8 pixels of a line counts as a click on it, at every zoom. Where the line of a sub-loop still runs along the rim of its parent, it is the parent's line. A click inside a small loop never takes its parent's line, and the inside of a loop smaller than 8 pixels reaches 8 pixels from its center.
- A click on a line selects the loop that the line belongs to: the open line, the circle or the sub-loop. It never starts typing.
- If the click is on a stretch that can carry a label, or close to one where a stretch meets the foot of a sub-loop, that stretch is marked. It has a stronger glow than its loop, and the selection bar offers "Label line" or "Edit line label". The ring of an any-order loop and the gray part of an open any-order line have no stretches to mark.
- Hovering shows what a click would select: a faint glow on the loop, and on the stretch with "+ label" if there is one. Over a label or "+ label", the pointer is a text cursor, because a click there edits the label.

### Checkpoints

- A checkpoint is a filled dot on a line for a moment that is no action, such as a start, a save point or an end. It sits on an open line or a rim, and the line runs through it.
- It has an optional name and a color for the dot. Without a name it is just the dot.
- The name sits below the dot, away from its loop: below an open line, outside a circle. Line labels give way to it. Where a sub-loop would cover it, it slides along the line by up to half its width, or else moves out past that loop (`pointSpot` in `js/render.js`).
- The dot is 0.05 of its loop's radius, at least 1.6 line widths. It takes half the room of a sub-loop on the rim.
- On an open line, a checkpoint in the first place is the start and replaces the start dot; one in the last place is the end. The `lead` label is kept but hidden while a checkpoint is at the start.
- It has no sub-loops, inside, side, branch or order, and is no prefab. On an any-order ring it is a moment passed in any order.
- It comes from the library tile, dragged onto a line or clicked, or from "Add checkpoint" in the selection bar. A click adds it at the selected or marked line, behind the selected sub-loop or checkpoint, or at the end of a selected free-standing loop.
- It is edited like a loop, alone or with others, also inside prefabs. A marquee or lasso catches it from a radius of 2 pixels.
- It never stands on the canvas alone: such a drop or paste is refused with a message, also for a group that holds one.
- The line after it belongs to it, like the line after a loop.

### Name and logo

- The name is lööP, with a capital P only, also at the start of a sentence. Technical names stay `loop-tool` and `Loops`, so that files and autosaves keep opening.
- The logo is on the start screen and in the top bar. The page shows `assets/logo.svg` as an image, and a filter in `css/app.css` gives it the color of the text in light and dark mode. In the top bar, a tight shadow strengthens its line.
- The icon of the browser tab is a simplified ö with two loops for dots. It is written directly into `index.html`.
- The help ends with the copyright and a pointer to `LICENSE`.

### Inside loops

- A sub-loop sits outside or inside its parent's rim. On an open line, inside means below. An inside loop turns the same way as its parent, an outside one the opposite way.
- Inside loops are at most 0.22 of the parent's radius, so the parent's name fits in the middle. If any of them has outside sub-loops, which reach further in, the limit is 0.15 for all inside loops of that parent. There is no such limit below an open line.
- If the name does not fit in the middle and there is only one inside loop, the name moves to the free side.

### Branches

- Two loops at the same point, one outside and one inside, are a branch: the player takes one of them per lap. A blue dot marks the point. More options come from branching again inside one of the two.
- The line after a branch has one label. It belongs to the point: when the branch breaks up, the label stays with the half that remains. A loop that joins a labeled line keeps its own label hidden until it leaves; if the line has no label, the loop brings its own.
- "Split branch" makes two steps in a row, and "Branch with next" joins two. They are exact opposites, labels included.

### Any order

- The "Any order" switch belongs to a loop and is shared by all placements of a prefab. It shows as soon as the loop has sub-loops.
- The rim becomes a ring: a closed circle, thinner than other lines and gray, with small arrows. It shows that the line leads past each sub-loop and around again, so sub-loops can be taken in any order, skipped or repeated.
- Each sub-loop leaves the ring in its direction, crosses itself once, and rejoins it in the same direction. Sub-loops sit further out than on an ordinary rim, so that the ring stays visible below them. The line of the parent joins and leaves the ring in the same way, crossing itself at the foot of the loop.
- With many sub-loops, their lines take up at most 72% of the ring, and the rest shows between them. The arrows get smaller, down to 65%.
- Inside loops leave and rejoin the ring on its inner side and have the same size limits as on an ordinary rim. Both halves of a branch leave and rejoin the ring at the same point, where the blue dot sits on the ring.
- A free-standing circle is the ring alone, with its first sub-loop at the top.
- On an open line, the part between the first and last sub-loop, including the line below them, is gray and drawn like a ring. The first and last line stay as they are, with arrow and label, because start and end are fixed. This line does not lead back by itself, so "any order" follows its name. Circles do not show the text.
- Switching animates the sub-loops to their new places; the ring appears or disappears at once.
- Labels of the lines between the sub-loops are hidden, kept, and return when the loop is switched back.

### Labels

- Labels are edited in the drawing. A line is labeled by double-clicking it, by pressing Enter or F2 after a click has marked it, by clicking its label or "+ label", or with the button in the selection bar. Double-clicking the inside of a loop, or pressing Enter while no line is marked, names it. Enter or clicking elsewhere keeps the text, Escape drops it.
- Hovering an unlabeled line, or selecting its loop, shows "+ label" on it.
- A line label belongs to the loop before the line. The first line of an open loop or sub-loop belongs to the parent (`lead`).
- On a free-standing circle, the last and first line are one. It shows the label of the last sub-loop. If the circle also has a `lead`, for example because it was open before, the line splits into two halves with one label each, so no label disappears.
- The name of an open line is below its start, and below any inside loops that hang there.
- The label after a loop is kept, but not shown, while the loop is free-standing.

### Selecting several loops

- Shift+click adds a loop to the selection or takes it out. Ctrl+click does the same. Both work on the line of a loop too.
- Shift+drag draws a marquee and Ctrl+drag a lasso (Cmd on a Mac). Both work anywhere, also on top of a loop, and add to the selection. Dragging without a key pans or moves loops as usual.
- They catch loops whose circle is completely inside, and open lines whose whole length is inside. Sub-loops are caught as loops of their own. Loops smaller than 4 pixels in radius are left out, because nobody could see that they are selected.
- Escape or a click on empty canvas clears the selection. Escape while drawing only drops the outline.
- Moving, copying, cutting, duplicating and removing act on the outermost selected loops, since their sub-loops come along. Color applies to every selected loop. Each action is one undo step. Everything that only makes sense for one loop is not offered.
- A loop inside a prefab that is selected through two placements counts once.
- Dragging one of the selected loops moves all of them. On a rim they line up in drawing order. They change sides together, so an inside loop among outside ones goes outside when the others go inside. They do not form branches with loops that are there, but a branch whose halves are both selected stays one. A slip within the first place does nothing.
- On the canvas, free-standing loops keep their distances. Sub-loops among them find room next to the others.
- If one of the loops cannot go somewhere, the whole drop or paste is refused.
- Paste puts a group where it would put one loop. While several loops are selected, it goes behind them if they have the same parent, and onto the canvas otherwise.

### Dragging

- Any loop can be dragged; dragging a line drags the loop it belongs to. Holding a loop over another one for about a third of a second nests it. Moving well away from a parent takes it out, up to the canvas.
- Where the pointer is decides the side: inside or outside the circle, above or below the line. A free-standing circle also takes a loop that is held just outside its rim.
- Directly opposite a single sub-loop, the dragged loop pairs with it. Elsewhere it gets a point of its own.
- Dropping quickly on a loop also nests, if the pointer has clearly left the old parent.
- An open line nested in a loop becomes a sub-loop. Taken out again in a later drag, it is a circle, unless it is a placement of an open prefab.
- Escape cancels a drag. A drag is one undo step.

### Without dragging

The selection bar and the keys offer the same for a selected sub-loop: "Add branch" (`B`) adds an empty loop on the other side, "Move inside" or "Move outside" (`I`) changes the side, or swaps the halves of a branch, and "Any order" is `O`. "Branch with next" and "Split branch" are in the bar only.

### Clipboard

- Paste goes to the selected or marked line, to the end of the selected loop, or to a free spot on the canvas if nothing is selected.
- While the copied loop or the latest copy is still selected, paste puts the next copy beside it instead of inside it. Duplicate (Ctrl+D) does the same. Beside half of a branch means behind the whole branch, as a step of its own.
- A copy keeps its side. Half of a branch is copied as a single loop, without the label of the line after the branch.
- Copies go through the system clipboard as JSON and bring the prefabs they use, so they can be pasted into another window. The toolbar's Paste button only knows loops copied in the same window.
- Text fields keep their own copy, paste and undo. Two exceptions: pasting a copied loop while a label field is open inserts the loop, and Ctrl+Z in a field that was not changed undoes the last change in the drawing.

### Library

- "Save as prefab", or dropping a loop on the library, creates a prefab and turns the loop into its first placement.
- Prefabs are dragged onto a loop or the canvas. Clicking one highlights its placements and offers renaming, color, placing and deleting in the selection bar.
- A prefab keeps the form it was saved in, open or closed, and its picture in the library shows it. New placements on the canvas have this form, however they get there. Nested in a loop, a placement of an open prefab is closed like any sub-loop, with all its labels, and it is an open line again when it is taken out.
- Each placement on the canvas can be opened or closed by itself. The same button for a prefab chosen in the library changes the form of its next placements only.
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
loop       { id, label, color, lead, anyOrder, kids: [loop], after, inside, fork, checkpoint }
placement  { id, prefab, after, inside, fork }         a loop that takes its content from a prefab
prefab     { id, open, label, color, lead, anyOrder, kids: [loop] }
```

- `checkpoint` is `true` for a checkpoint, which is stored like a loop without kids, lead or order, and never inside, half of a branch or free-standing. Loops leave the field out. `createCheckpoint` and `isCheckpoint` in `js/model.js` make and recognize them.
- `color` is `''` or one of `red`, `orange`, `yellow`, `green`, `aqua`, `blue`, `violet`, `magenta`.
- The **body** of a loop is the object that holds its label, color, lead, order and kids: the loop itself, or the prefab of a placement. Edits are addressed to bodies. This is why an edit reaches all placements and undo reverts them together.
- `open` of a root is its form now, `open` of a prefab the form for new placements. `opensFree` in `js/model.js` tells which form a loop gets on the canvas.
- `inside` is the side of the rim. `fork` marks the second half of a branch, which directly follows the first half in `kids` and is on the other side. The label after the branch is the `after` of the first half. `pointsOf` in `js/model.js` groups kids into points. Only `insert`, `without`, `flipSide`, `pairWithNext` and `splitPair` change these fields, and they keep branches valid.
- `after`, `inside` and `fork` belong to the place of a loop, so placements of a prefab have their own.
- A loop inside a prefab has one ID but appears once per placement. On screen a loop is therefore identified by its **path**, the list of loop IDs from the free-standing loop down to it. Selection and animation use paths.
- Undo is a list of earlier documents.

## File format

JSON, by default named `*.loops.json`:

```
{ "format": "loop-tool", "version": 3, "roots": [...], "prefabs": [...], "view": { "x", "y", "z" } }
```

Version 3 added checkpoints. A file without checkpoints is still written as version 2, so that older copies of the app keep opening it; one with checkpoints is version 3, which they refuse instead of showing the checkpoints as loops.

A copied loop on the clipboard has the format `loop-tool-clip`. With one loop it has version 2, with several version 3, which older copies of the app refuse. With checkpoints, the versions are 4 and 5.

`view` is optional. Version 1 files open with all loops outside, in order and unpaired. Prefabs without `open` are open if one of their placements is an open line on the canvas. Loading fills in missing fields, replaces duplicate loop IDs and turns impossible branches into single loops. A checkpoint in a file loses any kids, lead, order, side and branch, and a free-standing one becomes a loop. It refuses files of a newer version, placements of missing prefabs and prefabs that contain themselves. A change that older versions cannot read needs a higher `VERSION` in `js/model.js` and a conversion in `parse`.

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

- The proportions of any-order loops are in `RING_LOOK` in `js/layout.js`. `arrange` places the sub-loops with them, `walkRim` in `buildScene` draws both kinds of rims, and `drawRing` in `js/render.js` draws the ring and its arrows.
- `arrange` in `js/layout.js` gives checkpoints `DOT_ROOM` of a slot and pins them to the ends of an open line. They become scene records of kind `point` without a line, drawn by `drawPoint` in `js/render.js`. Dragging still finds places as if all slots were even, so near checkpoints the preview may differ slightly from the pointer.
- `passUnder` in `js/layout.js` cuts the lower line at a crossing. SVG lines cannot have slanted ends, so each end is a small filled shape, kept in `tips`. This avoids masks, which would be slow with many loops.
- Coordinates are converted to screen pixels in double precision before they reach SVG, which only keeps about seven digits. Curves are split only where they are on screen. This allows more than twenty levels of nesting; the zoom limit is `MAX_ZOOM` in `js/canvas.js`.
- The functions for several loops in `js/model.js` work on lists of IDs from `topLoops`, which leaves out what comes along with another loop. `beginGroup` in `js/canvas.js` describes a drag of several loops.
- Loops smaller than a pixel or off screen are not built, so heavily nested prefabs stay cheap.
- While dragging or typing, `app.preview` holds a document that is shown but not committed.
- `hitTest` in `js/canvas.js` decides what a click or hover takes. It measures the distance to the drawn lines with `distanceToLine` and `distanceToRim` in `js/layout.js`. A marked line is the `line` of a loop selection, and `app.markedLine` returns it, or the selected line.

## Tests

`tests/model.html` runs the tests of model and layout in the browser and lists the results. They are also in `window.testResult`. Interaction has no automated tests.
