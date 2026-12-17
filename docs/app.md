# App

Describes how lööP behaves, how its data is built and where the code is. The reasons behind the model are in `docs/PLAN.md`.

## Behavior

### Canvas

- Any number of free-standing loops, each open (a line) or closed (a circle). They share one base size. The selection bar switches between open and closed.
- Wheel zooms at the pointer. Dragging the background pans, as do the middle button, Space, and dragging a loop larger than the window. `0` ("Show all") fits everything, `F` the selection.
- Sub-loops attach to points spread evenly on the rim and shrink as points are added. Changes are animated, unless the system asks for reduced motion.
- Loop names, arrows and line labels appear when there is room. A line label that would cover other text slides along its line or moves inward, and is hidden only if no place is free.

### Lines and color

- Curves join without visible corners: position, direction and curvature match at each joint.
- Where a line crosses itself at the foot of a sub-loop, the way in passes below the way out. It ends along the outline of the line above it, with an even gap of 0.8 line widths, except on loops under 12 pixels in radius. Selection and drop highlights pass under themselves in the same way.
- The color of a loop reaches its line everywhere, up to the crossings. At a branch, the area ends at the line of the outside loop. On a ring, it covers the whole disc and the areas between the ring and the crossings outside it. Open lines have no color.
- Clicking or dragging anywhere on that area takes the loop.

### Fills

- A loop has a color, and optionally a pattern and a gradient on top. All three are separate choices and combine. A checkpoint has a color only.
- There are 20 colors and none; the first eight look as before. A custom color keeps its hue and, up to a limit, its strength, but takes the palette's lightness in each mode, so labels stay readable.
- Patterns (dots, stripes, cross-hatching, grid, waves) are a slightly darker tone of the color in light mode, lighter in dark mode. A tile is 7 to 14 pixels, growing with the loop and anchored at its center, so it moves with the loop. Loops under 22 pixels in radius show neither pattern nor gradient.
- Gradients are a sheen, lighter in the middle, top or upper left of the circle.
- The selection bar shows the eight main colors, the current one if it is another, and "Fill", which opens all choices; Escape closes it. A change is one undo step for all selected loops, and reaches all placements of a prefab.

### Clicking lines

- A click within 8 pixels of a line counts as a click on it, at every zoom. Where a sub-loop's line still runs along its parent's rim, it is the parent's line. A click inside a small loop never takes its parent's line, and the inside of a loop under 8 pixels reaches 8 pixels from its center.
- A click on a line selects the loop that the line belongs to: the open line, the circle or the sub-loop. It never starts typing.
- A click on or near a stretch that can carry a label marks it, with a stronger glow than its loop, and the bar offers "Label line" or "Edit line label". Rings and the gray part of an open any-order line have none.
- Hovering shows what a click would select: a faint glow on the loop, and on the stretch with "+ label". Over a label or "+ label", whose click edits it, the pointer is a text cursor.

### Checkpoints

- A checkpoint is a filled dot on a line for a moment that is no action, such as a start, a save point or an end. It sits on an open line or a rim, and the line runs through it.
- It has an optional name and a color for the dot. Without a name it is just the dot.
- The name sits below the dot, away from its loop: below an open line, outside a circle. Line labels give way to it. Where a sub-loop or another checkpoint's name would cover it, it slides along the line by up to half its width, or else moves further out (`pointSpot` in `js/render.js`).
- The dot is 0.1 of its loop's radius, at least 3.2 line widths, and takes 0.75 of a sub-loop's room on the rim. The plain start and end dots of lines stay small.
- On an open line, a checkpoint in the first place is the start and replaces the start dot; one in the last place is the end. The `lead` label is kept but hidden while a checkpoint is at the start.
- It has no inside, side, branch or order, and is no prefab; its kids are its exits. On an any-order ring it is a moment passed in any order.
- It comes from the library tile, dragged onto a line or clicked, or from "Add checkpoint", which adds it at the selected or marked line, behind the selected sub-loop or checkpoint, or at the end of a selected free-standing loop or exit.
- It is edited like a loop, alone or with others, also inside prefabs. A marquee or lasso catches it from a radius of 2 pixels.
- It never stands on the canvas alone; such a drop or paste is refused.
- The line after it belongs to it, as after a loop.

### Exits

- A checkpoint can have exits: open lines that leave it like a railway switch, run alongside its line, end in an end dot and never come back. An exit holds loops, checkpoints (the last one is its end) and exits, and has line labels. Its name, if any, stands after its end.
- Exits run left to right: below an open line, and off a circle outward, then above or below it by the half they leave, or level on its right. "Other side" (`I`) flips one. On an exit, outside loops and checkpoint names face away from the line it left, line labels toward it.
- Exits on one side fan out without crossing. Sub-loops never move for an exit: it moves away from them and other exits, up to four times its usual distance, then passes under them with a gap. The line it leaves does not grow. Sizes: `EXIT_` in `js/layout.js`.
- "Add exit" (`E`) on a selected checkpoint adds one and opens the label of its first line. An open line dropped on a checkpoint becomes an exit; an exit taken out is an open line.
- Removing a checkpoint removes its exits with a message; undo restores them.

### Name and logo

- The name is lööP, with a capital P only, also at the start of a sentence. Technical names stay `loop-tool` and `Loops`, so that files and autosaves keep opening.
- The logo, `assets/logo.svg`, is on the start screen and in the top bar. A filter in `css/app.css` gives it the text color in both modes; in the top bar a tight shadow strengthens its line.
- The icon of the browser tab is a simplified ö with two loops for dots, in `assets/favicon.svg`.
- The help ends with the copyright and `LICENSE`.

### Inside loops

- A sub-loop sits outside or inside its parent's rim. On an open line, inside means below. An inside loop turns the same way as its parent, an outside one the opposite way.
- Inside loops are at most 0.22 of the parent's radius, so its name fits in the middle, or 0.15 for all if any has outside sub-loops, which reach further in. Below an open line there is no limit.
- If the name does not fit in the middle beside a single inside loop, it moves to the free side.

### Branches

- Two loops at the same point, one outside and one inside, are a branch: the player takes one of them per lap. A blue dot marks the point. More options come from branching again inside one of the two.
- The line after a branch has one label, which stays with the half that remains when the branch breaks up. A loop that joins a labeled line keeps its own label hidden until it leaves.
- "Split branch" makes two steps in a row, and "Branch with next" joins two. They are exact opposites, labels included.

### Any order

- "Any order" belongs to a loop, is shared by the placements of a prefab, and shows once the loop has sub-loops.
- The rim becomes a ring: a thinner, gray closed circle with small arrows. It leads past each sub-loop and around again, so sub-loops can be taken in any order, skipped or repeated.
- Each sub-loop leaves the ring in its direction, crosses itself once and rejoins it, further out than on an ordinary rim; the parent's line joins the ring the same way. Their lines take up at most 72% of the ring, and the arrows shrink down to 65%. Inside loops use the inner side with the usual size limits; both halves of a branch share a point, with the blue dot on the ring.
- A free-standing circle is the ring alone, with its first sub-loop at the top.
- On an open line, the part between the first and last sub-loop is gray and drawn like a ring. The first and last line keep arrow and label, because start and end are fixed, and "any order" follows the line's name.
- Switching animates the sub-loops; the ring appears at once. Labels between the sub-loops are hidden and kept.

### Labels

- Labels are edited in the drawing. A line is labeled by double-clicking it, Enter or F2 after a click marked it, a click on its label or "+ label", or the selection bar. Double-clicking inside a loop, or Enter with no line marked, names it. Enter or a click elsewhere keeps the text, Escape drops it.
- An unlabeled line shows "+ label" on hover or when its loop is selected.
- A line label belongs to the loop before the line; the first line of a loop belongs to the parent (`lead`).
- On a free-standing circle, the last and first line are one, with the last sub-loop's label; with a `lead` too, each half has one.
- The name of an open line is below its start, and below any inside loops that hang there.
- The label after a loop is kept, but not shown, while the loop is free-standing.

### Selecting several loops

- Shift+click or Ctrl+click adds a loop to the selection or takes it out, also on its line.
- Shift+drag draws a marquee and Ctrl+drag (Cmd on a Mac) a lasso, anywhere, adding to the selection. They catch loops whose circle or whole open line is inside, sub-loops as loops of their own, but none under 4 pixels in radius.
- Escape or a click on empty canvas clears the selection, or drops an outline being drawn.
- Moving, copying, cutting, duplicating and removing act on the outermost selected loops, since their sub-loops come along. Fills apply to every selected loop. Each action is one undo step. Everything that only makes sense for one loop is not offered.
- A loop inside a prefab that is selected through two placements counts once.
- Dragging one of the selected loops moves all of them. On a rim they line up in drawing order. They change sides together, so an inside loop among outside ones goes outside when the others go inside. They do not form branches with loops that are there, but a branch whose halves are both selected stays one. A slip within the first place does nothing.
- On the canvas, free-standing loops keep their distances. Sub-loops among them find room next to the others.
- If one of the loops cannot go somewhere, the whole drop or paste is refused.
- Paste puts a group where it would put one loop. While several loops are selected, it goes behind them if they have the same parent, and onto the canvas otherwise.

### Dragging

- Any loop can be dragged, also by its line. Held over another loop for about a third of a second, it nests there; moved well away from its parent, it goes out, up to the canvas.
- Where the pointer is decides the side: inside or outside the circle, above or below the line. A free-standing circle also takes a loop that is held just outside its rim.
- Directly opposite a single sub-loop, the dragged loop pairs with it. Elsewhere it gets a point of its own.
- A quick drop on a loop nests too, once the pointer has clearly left the old parent.
- An open line nested in a loop becomes a sub-loop, and a circle when taken out again, unless it is a placement of an open prefab.
- Escape cancels a drag. A drag is one undo step.

### Without dragging

The selection bar and the keys offer the same for a selected sub-loop: "Add branch" (`B`) adds an empty loop on the other side, "Move inside" or "Move outside" (`I`) changes the side, or swaps the halves of a branch, and "Any order" is `O`. "Branch with next" and "Split branch" are in the bar only.

### Clipboard

- Paste goes to the selected or marked line, to the end of the selected loop, or to a free spot on the canvas if nothing is selected.
- While the copied loop or the latest copy is still selected, paste puts the next copy beside it instead of inside it. Duplicate (Ctrl+D) does the same. Beside half of a branch means behind the whole branch, as a step of its own.
- A copy keeps its side. Half of a branch is copied as a single loop, without the label of the line after the branch.
- Copies go through the system clipboard as JSON with the prefabs they use, so they paste into another window. The toolbar's Paste button knows only copies from the same window.
- Text fields keep their own copy, paste and undo, but a copied loop pasted into a label field is inserted, and Ctrl+Z in an unchanged field undoes the last change in the drawing.

### Library

- "Save as prefab", or dropping a loop on the library, creates a prefab and turns the loop into its first placement.
- Prefabs are dragged onto a loop or the canvas. Clicking one highlights its placements and offers renaming, color, placing and deleting.
- A prefab keeps the form it was saved in, open or closed, shown in its picture, and new placements on the canvas get it. Nested, a placement is closed like any sub-loop, and open again when taken out. Each placement on the canvas can be opened or closed by itself; the button of a prefab in the library changes its next placements only.
- An edit inside any placement reaches all of them; the line label after a placement is its own.
- Placements have a small diamond. Selecting one highlights the others and counts the prefab's uses, also in other prefabs.
- "Make independent" unlinks one placement; prefabs inside it stay linked. Deleting a prefab makes its placements independent.
- A prefab cannot contain itself, directly or through other prefabs; such a drop or paste is refused.

### Files and autosave

- Save and Open use the browser's file dialogs; Save then writes to the same file. Without the File System Access API each save downloads a file.
- The workspace is also kept in browser storage (`loop-tool.autosave`) after each change and on closing, and restored on the next start, without undo steps.
- New and Open ask first if there are changes that were not saved to a file.

## Data model

A document is immutable. Every operation in `js/model.js` returns a new document that shares the unchanged parts.

```
document   { roots: [root], prefabs: [prefab] }
root       { x, y, open, loop }                        a free-standing loop; x, y is its center
loop       { id, label, color, pattern, gradient, lead, anyOrder, kids: [loop], after, inside, fork, checkpoint }
placement  { id, prefab, after, inside, fork }         a loop that takes its content from a prefab
prefab     { id, open, label, color, pattern, gradient, lead, anyOrder, kids: [loop] }
```

- `checkpoint` is `true` for a checkpoint, stored like a loop whose kids are its exits, without lead or order, and never inside, half of a branch or free-standing. An exit's `inside` is its side; it is never a `fork`. `isCheckpoint`, `isExit` and `isLine` in `js/model.js` recognize them.
- `color` is `''`, a name from `COLORS` in `js/model.js`, or a custom `#rrggbb`. `pattern` and `gradient` are names from `PATTERNS` and `GRADIENTS` there, left out when not set; checkpoints never have them.
- The **body** of a loop is the object that holds its label, color, lead, order and kids: the loop itself, or the prefab of a placement. Edits are addressed to bodies. This is why an edit reaches all placements and undo reverts them together.
- `open` of a root is its form now, `open` of a prefab the form for new placements. `opensFree` in `js/model.js` tells which form a loop gets on the canvas.
- `inside` is the side of the rim. `fork` marks the second half of a branch, which directly follows the first half in `kids` and is on the other side. The label after the branch is the `after` of the first half. `pointsOf` in `js/model.js` groups kids into points. Only `insert`, `without`, `flipSide`, `pairWithNext` and `splitPair` change these fields, and they keep branches valid.
- `after`, `inside` and `fork` belong to the place of a loop, so placements of a prefab have their own.
- A loop inside a prefab has one ID but appears once per placement, so on screen a loop is identified by its **path**, the loop IDs from the free-standing loop down to it.
- Undo is a list of earlier documents.

## File format

JSON, by default named `*.loops.json`:

```
{ "format": "loop-tool", "version": 5, "roots": [...], "prefabs": [...], "view": { "x", "y", "z" } }
```

A file gets the lowest version that holds it, so older copies of the app open what they can show and refuse the rest: 2 for plain content, 3 with checkpoints, 4 with a newer or custom color, a pattern or a gradient, 5 with exits. Clips (`loop-tool-clip`) are versions 2, 4, 6 and 8 for one loop and 3, 5, 7 and 9 for several.

`view` is optional. Version 1 files open with all loops outside, in order and unpaired. Prefabs without `open` are open if a placement is an open line on the canvas. Loading fills in missing fields, replaces duplicate IDs, drops unknown colors, patterns and gradients, and turns impossible branches into single loops. A checkpoint loses any lead, order, side, branch and checkpoints among its exits; a free-standing one becomes a loop. Files of a newer version, placements of missing prefabs and prefabs that contain themselves are refused. A change that older versions cannot read needs a higher `VERSION` in `js/model.js`.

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
- `arrange` in `js/layout.js` gives checkpoints `DOT_ROOM` of a slot and pins them to open lines' ends; they become scene records of kind `point`. Dragging still assumes even slots, so near checkpoints the preview may differ slightly from the pointer.
- `exits` in `buildScene` places exit lines on a `straightRim` after their checkpoint's rim is drawn, and `cutExits` cuts their crossings. Exits are records with `exit` set, children of their checkpoint.
- `drawFill` in `js/render.js` draws a fill, gradient and pattern, with a `<pattern>` and gradient per loop whose IDs carry a prefix per renderer. `hue` names a color's classes and adds a custom color's rules.
- `passUnder` in `js/layout.js` cuts the lower line at a crossing. SVG lines cannot have slanted ends, so each end is a small filled shape, kept in `tips`. This avoids masks, which would be slow with many loops.
- Coordinates become screen pixels in double precision before they reach SVG, which keeps about seven digits, and curves are split only on screen, which allows over twenty levels of nesting (`MAX_ZOOM` in `js/canvas.js`).
- Functions for several loops in `js/model.js` take IDs from `topLoops`, which leaves out what comes along with another loop. `beginGroup` in `js/canvas.js` starts a group drag.
- Loops smaller than a pixel or off screen are not built, so heavily nested prefabs stay cheap.
- While dragging or typing, `app.preview` holds a document that is shown but not committed.
- `hitTest` in `js/canvas.js` decides what a click or hover takes. It measures the distance to the drawn lines with `distanceToLine` and `distanceToRim` in `js/layout.js`. A marked line is the `line` of a loop selection, and `app.markedLine` returns it, or the selected line.

## Tests

`tests/model.html` runs the tests of model and layout in the browser and lists the results. They are also in `window.testResult`. Interaction has no automated tests.
