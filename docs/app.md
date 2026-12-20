# App

Describes how lööP behaves, how its data is built and where the code is. The reasons behind the model are in `docs/PLAN.md`.

## Behavior

### Canvas

- Free-standing loops are open (a line) or closed (a circle); the bar switches. New ones, checkpoints and comments get `scale` 1/zoom (`newScale`) to look as at zoom 1; moves keep it, pastes use 1. An empty circle is `EMPTY_RING` of its size until its first loop.
- Wheel and pinch zoom at the pointer (canvas only). Two fingers also pan. Background drag, middle button and Space pan. `0` fits all, `F` the selection.
- Sub-loops attach to points spread evenly on the rim (`evenStretches` on a line) and shrink as points are added. Changes animate unless reduced motion is set.
- An arrow's middle sits halfway between the points beside it; a sub-loop's lines count from its crossing, so side arrows are at its widest; an exit's where its switch looks straight (`EXIT_LEVEL`). Names, arrows and line labels show when there is room. A line label keeps off text (12 px beside), lines and dots, nearest its line; it slides, moves in or hides.

### Lines and color

- Curves join without visible corners.
- At a sub-loop's foot, the way in passes below the way out (gap 0.8 line widths, not under 12 px radius).
- The color of a loop reaches its line everywhere, up to the crossings; at a branch, up to the outside loop's line. A ring's covers the disc and the areas out to the crossings. An open line takes it on its line, arrows, dots and name.
- Clicking there takes the loop.

### Fills

- A loop has a color, and optionally a pattern and a gradient on top, which combine. A checkpoint or comment has a color only.
- There are 20 colors and none. A custom color keeps its hue and, within limits, its strength, but takes the palette's lightness in each mode, so labels stay readable.
- Patterns (dots, stripes, cross-hatching, grid, waves) are a slightly darker tone, lighter in dark mode, in 7 to 14 px tiles anchored at the loop's center. Loops under 22 px radius show neither pattern nor gradient.
- Gradients are a sheen, lighter at the middle, top or upper left.
- The selection bar shows the eight main colors, the current one, and "Fill" with all choices (Escape closes it). A change is one undo step for the whole selection and reaches all placements of a prefab.

### Clicking lines

- A click within 8 px of a line hits it, at every zoom; where a sub-loop's line runs along its parent's rim, it is the parent's. A loop under 8 px is hit 8 px from its center.
- A click on a line selects its loop, never starts typing, and marks a stretch that can carry a label, with a stronger glow; the bar offers "Label line" or "Edit line label". Rings and the gray part of an any-order line have none.
- Hovering glows faintly on what a click takes and shows "+ label"; over a label, the pointer is a text cursor.

### Checkpoints

- A checkpoint is a dot on a line for a moment that is no action, such as a start, a save point or an end; the line runs through it.
- It has an optional name and a color for the dot. Without a name it is just the dot.
- Checkpoints cut an open line into stretches. A marked one takes colors alone ("Whole line" for the line), with its arrows and end dots; exits and checkpoints keep theirs. Otherwise it shows the line's color. A new checkpoint keeps the colors; a removed one's part goes to the stretch before.
- The name sits below the dot, away from its loop. Line labels give way to it. Where a sub-loop or name would cover it, it slides up to half its width along the line, or moves out (`pointSpot`).
- The dot is 0.1 of its loop's radius, at least 3.2 line widths, taking 0.75 of a sub-loop's room. Plain line ends get a small dot.
- On an open line, a first checkpoint is the start dot; a last one is the end unless "Line goes on" (`through`). A lone checkpoint is the start, the end if dragged there (`end`), or mid-line if it goes on. A checkpoint at the start hides the `lead` label.
- A line dropped on a checkpoint continues there: its content goes after it, and the line passes it.
- It has no inside, side, branch or order, and is no prefab; its kids are its exits. On an any-order ring it is a moment passed in any order.
- It comes from the library tile or "Add checkpoint": at the selected or marked line, behind the selected sub-loop or checkpoint, at the end of a selected free-standing loop or exit, or alone with nothing selected. Alone it has no exits; a line dropped on it starts there (`startLine`).
- It is edited like a loop, also in prefabs; a marquee takes it from 2 px. The line after it is its own.

### Directions

- An open line on the canvas runs right, down, left or up: bar arrows or Shift+arrows (`dir`). With a stretch marked or a checkpoint selected, they turn it there (`bentRim`). Outside loops sit above a horizontal line, left of a vertical; its name is at its start, below or beside it, away from its loops (`nameSpot`).
- An exit with a direction turns to run that way: across its line it leaves forward and turns, backward it turns round below, and off a circle it passes around it. Its straight part grows until its loops clear. Choosing it again restores the usual way.
- Where an exit crosses a line, the later passes over; the earlier's gap ends parallel to it.

### Exits

- A checkpoint can have exits: lines that leave it like a railway switch, run alongside its line and never return. An exit holds loops, checkpoints (the last is its end), exits and line labels. Its name, if any, is at its start.
- Exits run along their line: below an open line (turning with it if it turns their way); off a circle outward, then right, above or below by the half they leave, or level at its right. "Other side" (`I`) flips. On an exit, outside loops and names face away from its line, labels and inside loops toward it, clear of it; "Add sub-loop" adds above, or left if vertical.
- Exits on one side fan out without crossing. Sub-loops never move for an exit; it moves away up to four times its distance, then crosses them. Its switch clears loops near the dot by steepening, then slanting. Its line does not grow. Off an open line, its length lines its first arrow up with a point or arrow there (`alignExit`). Sizes: `EXIT_`.
- "Add exit" (`E`) on a checkpoint adds one, ready to label. Taken out, an exit is an open line.
- Removing a checkpoint removes its exits.

### Comments

- A comment is a box with a bold title and text, on the canvas only, drawn behind loops; nothing moves or holds it. The "Comment" tile adds one where it covers no loop, or drags one out.
- Double-click, Enter or "Edit text" edits it in place: Enter goes from title to text, Ctrl+Enter or leaving keeps, Escape drops. Text wraps; overflow is clipped.
- Selected alone, its right and lower edges and corner resize it (`NOTE_MIN`). Dragging it moves selected comments and free-standing loops; a loop drag leaves comments. Shift-click, marquee and lasso (fully inside) select it. Delete, clipboard, duplicate, color only, undo and "Show all" include it. Prefabs refuse it.

### Name and logo

- The name is lööP, with a capital P only, also at the start of a sentence. Technical names stay `loop-tool` and `Loops`, so that files and autosaves keep opening.
- The logo, `assets/logo.svg`, is on the start screen and top bar, text-colored by a filter in `css/app.css`; its line ends in dots. The tab icon, `assets/favicon.svg`, is a single ö with two loops for dots; its line also ends in a dot at each end.
- Help ends with the copyright and `LICENSE`.

### Inside loops

- A sub-loop sits outside or inside its parent's rim. On an open line, inside means below. An inside loop turns the same way as its parent, an outside one the opposite way.
- Loops inside and outside a rim are the same size; with inside loops, at most 0.28 of its radius so its name fits, or 0.15 if an inside one has outside sub-loops (`INSIDE`).
- A name that does not fit beside one inside loop moves to the free side.

### Branches

- Two loops at the same point, one outside and one inside, are a branch: the player takes one of them per lap. A blue dot marks the point. More options come from branching again inside one of the two.
- The line after a branch has one label, which stays with the half that remains when the branch breaks up. A loop that joins a labeled line keeps its own label hidden until it leaves.
- "Split branch" makes two steps in a row, and "Branch with next" joins two. They are exact opposites, labels included.

### Any order

- "Any order" belongs to a loop, is shared by the placements of a prefab, and shows once the loop has sub-loops.
- The rim becomes a thinner, gray ring with small arrows, leading past each sub-loop and around again: sub-loops in any order, skipped or repeated.
- Each sub-loop leaves the ring, crosses itself once and rejoins it, further out than on an ordinary rim; the parent's line joins the same way. Their lines fill at most 72% of it. Inside loops use the inner side; a branch's halves share a point, its blue dot on the ring.
- A free-standing circle is the ring alone, with its first sub-loop at the top.
- On an open line, the part between the first and last sub-loop is a gray ring. First and last line keep arrow and label; "any order" follows the line's name.
- Switching animates the sub-loops. Labels between them are hidden and kept.

### Labels

- Labels are edited in the drawing: a line by double-click, Enter or F2 once marked, its label or "+ label", or the bar; a loop's name by double-clicking inside or Enter with no line marked. Enter or clicking elsewhere keeps it; Escape drops it.
- A line label belongs to the loop before the line; a loop's first line to the parent (`lead`). On a free-standing circle, last and first line are one, with the last sub-loop's label; with a `lead` too, each half has one. The label after a free-standing loop is kept, not shown.
- An open line's name is below its start and its inside loops.
- Labels have no length limit. A loop's name takes up to three lines as large as fits (11 px at least), else wraps to the circle, breaking long words, ending in "…" (`wrapName`); under 24 px radius it hides. Other labels wrap at `LABEL_WRAP`, away from their line or dot, up to four lines.

### Selecting several loops

- Shift+click or Ctrl+click adds or removes a loop, also on its line.
- Shift+drag draws a marquee, Ctrl+drag (Cmd on a Mac) a lasso, adding loops whose circle or whole line is inside, sub-loops too, none under 4 px radius.
- Escape or a click on empty canvas clears.
- Moving, clipboard, duplicating and removing act on the outermost selected loops; fills on all. Each action is one undo step; actions for one loop only are hidden.
- A loop in a prefab selected via two placements counts once.
- Dragging one moves all, in drawing order, changing sides together; they form no branches there, but a selected branch stays one. A slip within the first place does nothing. On the canvas they keep their distances; sub-loops among them find room nearby.
- If one loop cannot go somewhere, the whole drop or paste is refused.
- Paste puts a group where it would put one loop; with several selected, behind them if they share a parent, else onto the canvas.

### Dragging

- Any loop, placement or library item drags alike, a loop also by its line. Held over another loop (radius 14 px or more) for about a third of a second, it nests there, free-standing ones too, with their content; moved well away, it goes out, up to the canvas.
- The pointer decides the side: inside or outside the circle, above or below the line. A free-standing circle also takes a loop held just outside its rim.
- Directly opposite a single sub-loop, the dragged loop pairs with it.
- A quick drop on a loop nests too, once the pointer has clearly left the old parent. Taken out, a sub-loop is a circle, unless an open prefab's placement.
- An open line on a line or exit never becomes a loop (`joinLine`): on its later half it goes on past a checkpoint at the end, on its earlier half it is an exit from a checkpoint at the start. A checkpoint already there is used. Into a loop it is refused; over a loop on a line it takes the line.
- Escape cancels a drag; a drag is one undo step.

### Without dragging

For a selected sub-loop: "Add branch" (`B`) adds an empty loop opposite, "Move inside/outside" (on a line "Move" and the side, `I`) changes the side or swaps a branch's halves, "Any order" is `O`. "Branch with next" and "Split branch" are bar-only.

### Clipboard

- Paste goes to the selected or marked line, to the end of the selected loop, or to a free spot on the canvas if nothing is selected.
- While the copied loop or latest copy is selected, paste and Duplicate (Ctrl+D) put the copy beside it; beside half of a branch means behind the branch.
- A copy keeps its side. Half of a branch is copied as a single loop, without the label of the line after the branch.
- Copies go through the system clipboard as JSON with their prefabs, so they paste into another window; the Paste button knows only this window's.
- Text fields keep their own clipboard and undo, but a copied loop pasted there is inserted; Ctrl+Z in an unchanged field undoes the drawing.

### Library

- "Save as prefab", or dropping a loop on the library, creates a prefab and turns the loop into its first placement.
- Prefabs are dragged onto a loop or the canvas. Clicking one highlights its placements and offers renaming, color, placing and deleting.
- A prefab keeps its saved form, shown in its picture, for new placements on the canvas; nested, a placement is closed. Each placement on the canvas opens or closes by itself.
- An edit inside any placement reaches all of them; the line label after a placement is its own.
- Placements have a small diamond; selecting one highlights the others and counts the prefab's uses.
- "Make independent" unlinks one placement; prefabs inside it stay linked. Deleting a prefab makes its placements independent.
- A prefab cannot contain itself, directly or through other prefabs; such a drop or paste is refused.

### Files and autosave

- Save and Open use the browser's file dialogs, or else each save downloads a file.
- The workspace is kept in browser storage (`loop-tool.autosave`) on each change and close, restored without undo steps on start, else the splash.
- New and Open warn of unsaved changes. New shows the splash (Basic Scene, examples).

## Data model

A document is immutable. Every operation in `js/model.js` returns a new document that shares the unchanged parts.

```
document   { roots: [root], prefabs: [prefab], notes: [note] }
note       { id, x, y, w, h, title, text, color, scale } a comment; x, y is its upper left corner
root       { x, y, open, loop, scale }                 a free-standing loop; x, y is its center
loop       { id, label, color, pattern, gradient, lead, leadColor, anyOrder, kids: [loop], after, inside, fork, checkpoint, through, end, dir, lineColor }
placement  { id, prefab, after, inside, fork, dir }    a loop that takes its content from a prefab
prefab     { id, open, label, color, pattern, gradient, lead, leadColor, anyOrder, kids: [loop] }
```

- `checkpoint: true` marks a checkpoint: a loop whose kids are its exits, without lead or order, never inside or in a branch, free-standing only without exits. An exit's `inside` is its side, never a `fork` (`isCheckpoint`, `isExit`, `isLine`). `dir` is one of `DIRECTIONS`, left out for the usual way.
- `color` is `''`, a name from `COLORS`, or a custom `#rrggbb`. `pattern` and `gradient` are from `PATTERNS` and `GRADIENTS`, left out when not set; checkpoints never have them.
- Stretch colors: `leadColor` of a line for its first stretch, `lineColor` of a checkpoint for the one it begins; left out for the line's color (`setStretchColor`).
- A loop's **body** holds its label, color, lead, order and kids: the loop, or a placement's prefab. Edits go to bodies, reaching all placements.
- `open` of a root is its form, of a prefab the form for new placements. `opensFree` tells a loop's form on the canvas.
- `inside` is the side of the rim. `fork` marks a branch's second half, right after the first in `kids`, on the other side; the label after it is the first half's `after`. `pointsOf` groups kids into points. Only `insert`, `without`, `flipSide`, `pairWithNext`, `splitPair` change these, keeping branches valid.
- `after`, `inside`, `fork` and `dir` belong to the place of a loop, so placements of a prefab have their own.
- A loop in a prefab appears once per placement, so on screen a loop is identified by its **path** of loop IDs from the free-standing loop down.

## File format

JSON, by default named `*.loops.json`:

```
{ "format": "loop-tool", "version": 9, "roots": [...], "prefabs": [...], "notes": [...], "view": { "x", "y", "z" } }
```

A file gets the lowest version that holds it, so older copies open what they can show and refuse the rest: 2 plain, 3 checkpoints, 4 newer or custom colors, patterns or gradients, 5 exits, 6 directions or `through`, 7 comments (`notes`, left out when empty), 8 stretch colors, 9 `scale` (left out for 1; text scales with a comment). Clips (`loop-tool-clip`): 2 to 14, even, for one loop; 3 to 15, odd, for several or with comments.

`view` is optional. Version 1 opens with loops outside, in order, unpaired. A prefab without `open` is open if a canvas placement is. Loading fills missing fields, replaces duplicate IDs, drops unknown fills and damaged comments, makes impossible branches single loops, takes order, side, branch and checkpoints off checkpoints and their exits, and makes a free-standing one with exits a loop. Newer files, missing and self-containing prefabs are refused.

## Code

Classic scripts that share the global `Loops`, loaded by `index.html` in this order:

| File | Content |
| --- | --- |
| `js/model.js` | Document, editing, prefabs, clipboard content, file reading, undo history, example |
| `js/layout.js` | Geometry, animation state, and `buildScene`, which turns document and view into shapes in screen pixels |
| `js/render.js` | Draws a scene into SVG, fits and places text |
| `js/app.js` | Current state, selection and all actions |
| `js/storage.js` | Files and autosave |
| `js/editor.js` | The label field and comment fields in the drawing |
| `js/canvas.js` | View, frame loop, hit testing, dragging |
| `js/panels.js` | Top bar, library, selection bar, shortcuts, start of the app |

- Any-order proportions: `RING_LOOK` in `js/layout.js`, used by `arrange`; `walkRim` builds both kinds of rims, `drawRing` draws the ring.
- `arrange` in `js/layout.js` sizes checkpoints by `DOT_ROOM` and pins them to open lines' ends; they become records of kind `point`. Dragging assumes even slots, so the preview may differ a little.
- `exits` in `buildScene` puts exit lines on a `straightRim` (`exitSide`, `turnExit`, `circleExit`); `cutExits` cuts their crossings. Exits are records with `exit` set, children of their checkpoint. `WAYS` holds the directions.
- `drawFill` in `js/render.js` draws fill, gradient and pattern, with IDs prefixed per renderer. `hue` names a color's classes and adds a custom color's rules.
- `passUnder` in `js/layout.js` cuts the lower line at a crossing; each end is a small filled shape in `tips`, because masks would be slow.
- Loops under a pixel or off screen are not built. Coordinates become screen pixels in double precision before SVG and curves split only on screen: over twenty levels of nesting (`MAX_ZOOM`).
- Functions for several loops take IDs from `topLoops`, which leaves out what comes along with another. `beginGroup` starts a group drag.
- While dragging or typing, `app.preview` holds a shown, uncommitted document.
- `hitTest` in `js/canvas.js` decides what a click or hover takes, by distance to drawn lines (`distanceToLine`, `distanceToRim`), then comments. A marked line is the `line` of a loop selection; `app.markedLine` returns it or the selected line.
- Comments: `createNote`, `changeNotes`, `scene.notes`, `drawNotes` behind all loops, `Loops.noteEditor`, `beginNoteDrag`. A selection with comments has `notes`, or is `{ type: 'notes', ids }`.
- Stretch colors: a line record's `tones` and `paints` (a color per stroke, `toneAt`); `app.stretch` finds the marked stretch.

## Tests

`tests/model.html` runs the tests of model and layout in the browser and lists the results. They are also in `window.testResult`. Interaction has no automated tests.
