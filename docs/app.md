# App

How lööP behaves and where the code is. Data and file format: `docs/data.md`; reasons: `docs/PLAN.md`.

## Behavior

### Canvas

- Free-standing loops are open (a line) or closed (a circle); the bar switches. New circles, checkpoints and comments get `scale` 1/zoom (`newScale`) to look as at zoom 1; new lines always get 1, so a line is equally long at any zoom. An empty canvas has no zoom (view at 1, zooming does nothing). Moves keep the scale, pastes use 1. An empty circle is `EMPTY_RING` of its size until its first loop.
- Wheel and pinch zoom at the pointer (canvas only); two fingers, background drag, middle button and Space pan. `0` fits all, as drawn (`drawnBounds`, kept per root record), `F` the selection. New and pasted things go to the nearest spot clear of others as drawn (`freePlace`). After an edit the view moves only if the new or selected item is out of sight (a checkpoint by its own dot); where things are comes from a layout of their free-standing loop (`spotOf`), since `locate` only estimates exits as if alone on their side.
- Changes animate unless reduced motion is set.

### Points, grid and arrows

- On a circle, sub-loops sit at points spread evenly and shrink as loops are added (checkpoints count only where they would not fit, so sub-loops look alike); on a sub-loop's own loop they sit symmetrically about its middle, as if the crossing took a slot (`slotAt`).
- An open line spreads its points evenly, so all its stretches are equally long, each arrow in the middle of its stretch. A line on the canvas is 600 long with room for two points between start and end (checkpoints there do not count): one sits in the middle, two or more on an invisible grid (`GRID`, 200), each further point (loop, checkpoint or extension) adding a step (`lineSpan`); removing points shrinks it. Its loops are radius 50 (`FULL_LOOP`). An exit grows the same way (`exitPlan`), sized like its line (`EXIT_LINE`).
- Elsewhere arrows sit halfway between points; a sub-loop's lines count from its crossing, so side arrows are at its widest. Names, arrows and line labels show when there is room. A line label keeps 12 px off text, lines and dots; it slides, moves in or hides.

### Lines and color

- Curves join without visible corners. At a sub-loop's foot, the way in passes below the way out (gap 0.8 line widths, radius at least 12 px).
- A loop's color reaches its line up to the crossings; at a branch, up to the outside loop's line. A ring's covers the disc and out to the crossings; an open line's its line, arrows, dots and name. Clicking there takes the loop.

### Fills

- A loop has a color, optionally with a pattern and a gradient on top; a checkpoint or comment a color only.
- 20 colors and none. A custom color keeps its hue and, within limits, its strength, but takes the palette's lightness per mode, so labels stay readable.
- Patterns (dots, stripes, cross-hatching, grid, waves) are a slightly darker tone (lighter in dark mode), in 7 to 14 px tiles anchored at the loop's center. Gradients are a sheen, lighter at the middle, top or upper left. Loops under 22 px radius show neither.
- The selection bar shows the eight main colors, the current one, and "Fill" with all choices (Escape closes). A change is one undo step for the whole selection and reaches all placements of a prefab.

### Clicking lines

- A click within 8 px of a line hits it at every zoom; where a sub-loop's line runs along its parent's rim, it is the parent's. A loop under 8 px is hit 8 px from its center.
- A click on a line selects its loop and marks a stretch, with a stronger glow, which can carry a label ("Label line" in the bar); rings and the gray part of an any-order line have none.
- Hover glows faintly on what a click takes and shows "+ label"; over a label the pointer is a text cursor.

### Checkpoints

- A dot on a line for a moment that is no action (start, save point, end), with optional name and color.
- Checkpoints cut an open line into stretches. A marked stretch takes colors alone ("Whole line" for all), with its arrows and end dots, not exits or checkpoints. A new checkpoint keeps the colors; a removed one's part goes to the stretch before.
- Delete with a stretch marked removes that stretch (`app.stretchGone`): the checkpoint where it begins (with label, color and exits), or the one where it ends if only that is one; with neither, the loop.
- Its name sits below the dot, away from its loop; line labels give way. Covered, it slides up to half its width or moves out (`pointSpot`).
- The dot is 0.1 of its loop's radius, at least 3.2 line widths, taking 0.75 of a sub-loop's room. Plain line ends get a small dot.
- On an open line a first checkpoint is the start dot, a last one the end unless "Line goes on" (`through`). A first checkpoint marked `end` is never the start, so a line extended past it keeps the stretch before it. A dragged one becomes start or end only dropped within 100 of there; elsewhere it gets `end` or `through` and stays mid-line, also alone. When a line's first point goes and was no start, a checkpoint that becomes first gets `end`, so the start stays free (`remove`). A checkpoint at the start hides the `lead` label.
- A line dropped on a checkpoint continues there: its content goes after it.
- It has no inside, side, branch or order, is no prefab, and its kids are its exits.
- The library tile or "Add checkpoint" adds one at the selected or marked line, behind the selected sub-loop or checkpoint, at the end of a selected free-standing loop or exit, or alone. A line dropped on a lone one starts there (`startLine`).
- It is edited like a loop, also in prefabs; a marquee takes it from 2 px. The line after it is its own.

### Directions

- An open line on the canvas runs right, down, left or up: bar arrows or Shift+arrows (`dir`); with a stretch marked or a checkpoint selected, it turns there (`bentRim`). Outside loops sit above a horizontal line, left of a vertical; its name is at its start, below it and its inside loops or beside, away from its loops (`nameSpot`); it shows only while the line beside it is on screen, and follows it along.
- An exit with a direction runs that way: across its line it leaves forward and turns, backward it turns round below, off a circle it passes around it. Its straight part grows until its loops clear. Choosing it again restores the usual way.
- Where an exit crosses a line, the later passes over; the earlier's gap ends parallel to it.

### Exits

- A checkpoint's exits leave it like a railway switch, run alongside its line and never return. An exit holds loops, checkpoints (the last is its end), exits and line labels; its name is at its start.
- Exits run below an open line (turning with it if it turns their way); off a circle outward, then right, above or below by the half they leave, or level at its right. "Other side" (`I`) flips. On an exit, outside loops and names face away from its line, labels and inside loops toward it; "Add sub-loop" adds above, or left if vertical.
- Exits on one side fan out without crossing; off an open line, later checkpoints' exits go nearest the line, so a long earlier exit runs below them, below all of a checkpoint's exits once it reaches past where they leave the line. Off an open line exits run on a grid across it too, half a step (100) apart (`laneOf`), and the next one, of the same checkpoint or an earlier one, needs only room for the labels and loops between them, so they are spaced alike; turning exits too, across the line on odd half steps so they pass between its points (`turnExit`). Of several turning one way, later ones drop into lanes below the line on the grid, farther ones shallower, and all turn down below the deepest; the first leaves the dot slanted below them. Where loops hang below the line ahead, the lanes run below them: the first exit bends down tightly and the others bend down one after the other before the nearest loop, nested outside it. An exit keeps room on each side for its own exits and for its loops' outside sub-loops, at every depth (`exitPlan`), so they run clear of other lines. Sub-loops never move for an exit: it moves away up to four times its distance, then crosses them; past other exits it moves as far as it must. Its switch clears loops near the dot by steepening, then slanting.
- Off an open line an exit steps as far as that line's points are apart (`exitGap`, at most 300) and sits on its grid along whichever way it runs, turning or not (`gridExit`, `gridTurn`): its switch ends before the first grid arrow however deep it runs, so everything parallel lines up; a switch steeper than `MIN_SWITCH` leaves the dot tilted (`steepLean`), so that deep exits fan out from it. Off a circle it starts `EXIT_HEAD` from its switch, its arrows counting from where the switch looks straight (`EXIT_LEVEL`). A line's bounds include its exits. Sizes: `EXIT_`.
- "Add exit" (`E`) on a checkpoint adds one, ready to label. Taken out, an exit is an open line. Removing a checkpoint removes its exits.

### Comments

- A box with a bold title and text, on the canvas only, behind loops; nothing moves or holds it. The "Comment" tile adds one where it covers no loop, or drags one out.
- Double-click, Enter or "Edit text" edits in place: Enter goes from title to text, Ctrl+Enter or leaving keeps, Escape drops. Text wraps; overflow is clipped.
- Selected alone, its right and lower edges and corner resize it (`NOTE_MIN`). Dragging it moves selected comments and free-standing loops; a loop drag leaves comments. Shift-click, marquee and lasso (fully inside) select it. Delete, clipboard, duplicate, color, undo and "Show all" include it; prefabs refuse it.

### Name and logo

- The name is lööP, with a capital P only, also starting a sentence. Technical names stay `loop-tool` and `Loops`, so files and autosaves keep opening.
- The logo (`assets/logo.svg`, colored by a filter in `css/app.css`) is on the start screen and top bar; the tab icon (`assets/favicon.svg`) is an ö with loops for dots; both lines end in a dot at each end. Help ends with the copyright and `LICENSE`.

### Inside loops

- A sub-loop sits outside or inside its parent's rim; on an open line inside means below. Inside loops turn like their parent, outside ones the opposite way.
- Both are the same size; with inside loops, at most 0.28 of the radius so the name fits, or 0.15 if an inside one has outside sub-loops (`INSIDE`). A name that does not fit beside one inside loop moves to the free side.

### Branches

- One loop outside and one inside at the same point are a branch: one is taken per lap. A blue dot marks the point; more options come from branching again inside one half.
- The line after a branch has one label, which stays with the half that remains when it breaks up. A loop joining a labeled line hides its own label until it leaves.
- "Split branch" makes two steps in a row, "Branch with next" joins two; they are exact opposites, labels included.

### Any order

- "Any order" belongs to a loop, is shared by a prefab's placements, and shows once the loop has sub-loops.
- The rim becomes a thinner gray ring with small arrows: sub-loops in any order, skipped or repeated. Each leaves the ring, crosses itself and rejoins it further out than on an ordinary rim, as does the parent's line; their lines fill at most 72% of it. Inside loops use the inner side; a branch's halves share a point, its blue dot on the ring.
- A free-standing circle is the ring alone, its first sub-loop at the top. On an open line, the part between first and last sub-loop is a gray ring; first and last line keep arrow and label; "any order" follows the line's name.
- Switching animates the sub-loops. Labels between them are hidden and kept.

### Labels

- Edited in the drawing: a line by double-click, Enter or F2 once marked, its label or "+ label", or the bar; a loop's name by double-clicking inside or Enter with no line marked. Enter or clicking elsewhere keeps, Escape drops.
- A line label belongs to the loop before the line; a loop's first line to the parent (`lead`). On a free-standing circle last and first line are one, with the last sub-loop's label; with a `lead` too, each half has one. The label after a free-standing loop is kept, not shown.
- No length limit. A loop's name takes up to three lines as large as fits (at least 11 px), else wraps to the circle, breaking long words, ending in "…" (`wrapName`); under 24 px radius it hides. Other labels wrap at `LABEL_WRAP`, away from their line or dot, up to four lines.

### Selecting several loops

- Shift- or Ctrl-click toggles a loop. Shift+drag is a marquee, Ctrl+drag (Cmd) a lasso, taking loops wholly inside, none under 4 px radius. Escape or empty canvas clears.
- Moving, clipboard, duplicating and removing act on the outermost selected loops, fills on all; each action is one undo step; single-loop actions are hidden. A prefab loop selected via two placements counts once.
- Dragging one moves all, in drawing order, changing sides together; they form no branches, but a selected branch stays one. A slip within the first place does nothing. On the canvas they keep their distances; sub-loops among them find room nearby. If one cannot go somewhere, the whole drop or paste is refused.
- Paste puts a group where it would put one loop; with several selected, behind them if they share a parent, else onto the canvas.

### Dragging

- Loops, placements and library items drag alike, a loop also by its line. Held a third of a second over a loop of 14 px radius or more, or dropped there once clearly out of the old parent, it nests; moved well away, it goes out, up to the canvas. Taken out, a sub-loop is a circle, unless an open prefab's placement.
- The pointer decides the side: inside or outside the circle, above or below the line. A free-standing circle also takes a loop held just outside its rim. Directly opposite a single sub-loop, the dragged loop pairs with it.
- An open line on a line or exit never becomes a loop (`joinLine`): on its later half, or up to `END_REACH` past its end, it goes on past a checkpoint at the end (on an empty line one marked `end`); on its earlier half it is an exit from a checkpoint at the start. The nearest line takes it, reusing a start or end checkpoint there; an exit's first checkpoint is not its start, also for a prefab placement (the caller tells `joinLine`). The drag previews the result. Into a loop it is refused; over a loop on a line it takes the line.
- Escape cancels a drag; a drag is one undo step.

### Without dragging

For a selected sub-loop: "Add branch" (`B`) adds an empty loop opposite, "Move inside/outside" (on a line "Move" and the side, `I`) changes the side or swaps a branch's halves, "Any order" is `O`. "Branch with next" and "Split branch" are bar-only.

### Clipboard

- Paste goes to the selected or marked line, the end of the selected loop, or a free spot on the canvas.
- While the copied loop or latest copy is selected, paste and Duplicate (Ctrl+D) put the copy beside it; beside half of a branch means behind the branch.
- A copy keeps its side. Half of a branch is copied as a single loop, without the label after the branch.
- Copies go through the system clipboard as JSON with their prefabs, also into another window (the Paste button knows only this window's). A loop pasted into a text field is inserted; Ctrl+Z in an unchanged field undoes the drawing.

### Library

- "Save as prefab", or dropping a loop on the library, makes the loop a prefab's first placement. Its picture there fills the square as drawn (`drawnBounds` without room for names). Clicking a prefab highlights its placements and offers renaming, color, placing and deleting.
- A prefab keeps its saved form, shown in its picture, for new placements on the canvas; nested, a placement is closed. Each placement on the canvas opens or closes by itself.
- An edit inside any placement reaches all; the line label after a placement is its own. Placements have a small diamond; selecting one highlights the others and counts the uses.
- "Make independent" unlinks one placement (prefabs inside stay linked); deleting a prefab makes its placements independent. A prefab cannot contain itself, even indirectly; such a drop or paste is refused.

### Files and autosave

- Save and Open use the browser's file dialogs, or else each save downloads a file.
- The workspace is kept in browser storage (`loop-tool.autosave`) on each change and close, restored without undo steps on start, else the splash. New and Open warn of unsaved changes; New shows the splash (Basic Scene, examples).

## Code

Classic scripts sharing the global `Loops`, loaded by `index.html` in this order: `js/model.js` (document, editing, prefabs, clipboard content, file reading, undo, examples), `js/layout.js` (geometry, animation, `buildScene`: document and view to shapes in screen pixels), `js/render.js` (scene to SVG, text fitting), `js/app.js` (state, selection, actions), `js/storage.js` (files, autosave), `js/editor.js` (label and comment fields), `js/canvas.js` (view, frame loop, hit testing, dragging), `js/panels.js` (top bar, library, selection bar, shortcuts, startup).

- `arrange` in `layout.js` places points (`RING_LOOK` for any order), sizes checkpoints by `DOT_ROOM` and pins them to open lines' ends; they become records of kind `point`. Dragging assumes even slots, so its preview may differ a little. `walkRim` builds both kinds of rims, `drawRing` draws the ring.
- `exits` in `buildScene` puts exits on a `straightRim` (`exitSide`, `turnExit`, `circleExit`); `cutExits` cuts their crossings. Exits are records with `exit` set, children of their checkpoint. `WAYS` holds the directions.
- `passUnder` cuts the lower line at a crossing; each end is a small filled shape in `tips`, because masks would be slow.
- Loops under a pixel or off screen are not built. Coordinates become screen pixels in double precision before SVG, and curves split only on screen, for over twenty levels of nesting (`MAX_ZOOM`).
- `drawFill` in `render.js` draws fill, gradient and pattern, with IDs prefixed per renderer; `hue` names a color's classes and adds a custom color's rules.
- Actions on several loops take IDs from `topLoops`, which leaves out what comes along with another; `beginGroup` starts a group drag. While dragging or typing, `app.preview` holds a shown, uncommitted document.
- `hitTest` in `canvas.js` decides what a click or hover takes, by distance to drawn lines (`distanceToLine`, `distanceToRim`), then comments. A marked line is the `line` of a loop selection; `app.markedLine` returns it or the selected line.
- Comments: `createNote`, `changeNotes`, `scene.notes`, `drawNotes`, `Loops.noteEditor`, `beginNoteDrag`. A selection with comments has `notes`, or is `{ type: 'notes', ids }`.
- Stretch colors: a line record's `tones` and `paints` (a color per stroke, `toneAt`); `app.stretch` finds the marked stretch.

## Tests

`tests/model.html` runs the model and layout tests in the browser and lists the results, also in `window.testResult`. Interaction has no automated tests.
