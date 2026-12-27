# Plan

Decisions, the backlog and parked plans. "Owner" marks what the owner asked for or confirmed. "Proposed" marks details Claude suggested; the owner approved building with them, but they are open to change after use. How each decision is implemented is in `docs/app.md`, the file format in `docs/data.md`.

## Decisions

### Name, logo and license

- Owner: the tool is called lööP, with a capital P at the end. In the logo every letter is a loop, and so are the dots of the ö.
- Owner: the logo is `assets/logo.svg`, with a regular l and a p as tall as the l. A version with a mirrored p, `assets/logo-mirrored.svg`, exists; where it is used is open.
- Owner: in the logo, a line that passes below another looks like it crosses, not cut off hard.
- Owner: the lines of the logo and the tab icon end in a dot at each end. Proposed: radius 7 in the logo, radius 2 in the icon's 32-unit frame.
- Proposed: the tab icon is a single simplified ö, because the whole word is too detailed. The logo does not draw itself on the start screen. New files are still called `workspace.loops.json`.
- Owner: anyone may use lööP, also commercially, and modify it; nobody may sell the tool itself. This is MIT with the Commons Clause ("source available"). The licensor is Thomas Wellmann (tomgon3D).
- Proposed: the license does not cover the name and the logo (`assets/NOTICE.md`). Help names the copyright and points to `LICENSE`.

### Shapes and layout

- Owner: a drawing starts from a flat line (open) or a circle (closed). A loop covers any interaction, gameplay or menu, and nests practically without limit.
- Owner: sub-loops are a fraction of their parent's size; on a circle, adding more scales all of them down, and size and spacing update as loops come and go.
- Owner: the inside of a loop holds its label and background color. Arrows show the direction of travel; nesting levels alternate direction.
- Owner: inner and outer loops are the same size. Proposed: with inside loops, outside ones take the size that fits inside (`INSIDE`).
- Proposed: users choose order, not position; changes are animated. Size says nothing about duration. Labels and arrows appear when there is room, so zooming in reveals them.
- Owner: lines on the canvas and exits grow with their points instead of shrinking their loops; loops stay full size. Points, arrows and exits sit on an invisible grid, and exits that turn run in lanes below the line.
- Owner: the stretches between a line's start, its points and its end are equally long, and arrows and checkpoints line up with the grid.
- Owner: sub-loops are centered about their loop's middle.
- Owner: circles dragged onto the canvas look the same size on screen at any zoom (`scale`), and an empty circle starts small (`EMPTY_RING`) until its first loop.

### Inside loops, branches and any order

- Owner: loops can sit inside a parent instead of outside. Proposed: on an open line inside means below; an inside loop turns like its parent; inside loops are limited in size so the parent's name keeps its place.
- Owner: paths can branch; a branch has a loop outside and one inside. Lines that split and rejoin were rejected as ugly.
- Proposed: a branch is two loops at one point, one taken per lap, marked by a blue dot; more options come from nesting. The label after a branch stays with the half that remains when it breaks up.
- Owner: apart from start and finish, everything in a level can happen in any order, and the drawing must not suggest a set order.
- Owner: an any-order loop is a closed ring, weaker than other lines; its sub-loops leave it, cross themselves once and rejoin it. It must be clear that its lines lead back and can repeat. A dashed rim and a fan with a stem were rejected.
- Proposed: any order is a switch per loop; labels on its rim are hidden and kept. On an open line the first and last stretch stay as they are, and only open lines say "any order" in words.
- Proposed: the side is chosen by dragging, and a drop directly opposite a loop pairs the two. Buttons and keys do the same without dragging.

### Drawing of lines

- Owner: curves continue smoothly into each other, without sharp corners.
- Owner: where lines cross, the lower one has a visible cut that shows the flow. Proposed: the earlier pass is lower, ending along the upper line's outline with an even gap.
- Owner: lines that come later in the chain go over older ones; crossings are at an angle, not cut off perpendicular. Proposed: where an exit passes over a line, the gap ends parallel to the exit.
- Owner: a line must not cut through a loop; an exit's straight part extends to clear it.
- Owner: a loop's color also fills the wedges next to a crossing.
- Owner: every open line ends in a small dot at both ends, unless a checkpoint ends it.

### Lines between loops and labels

- Owner: connectors are implicit connective tissue, not loops. They can carry a label, and there is a direct way to label them.
- Owner: a click on a line must not start labeling. Proposed: a click selects the loop it belongs to and marks the stretch; labeling is a deliberate step (double-click, Enter or F2, "+ label", the bar).
- Proposed: a click counts within 8 px of a line at every zoom; hover shows what a click takes.
- Proposed: a line label belongs to the loop before the line; the first stretch belongs to the parent. On a free-standing circle first and last stretch are one line, and with two labels each gets half.
- Owner: labels have no length limit. Proposed: a loop's name wraps to its circle and ends in "…" rather than growing the loop; other labels wrap on up to four lines.
- Owner: a label must not overlap others. Proposed: a line label keeps 12 px from text, lines and dots and hides where nothing is free.
- Owner: a line's name sits under it when horizontal and beside it when vertical. Proposed: every line has its name at its start, shown only while the line beside it is in sight.

### Workspace and dragging

- Owner: several open and closed loops stay on screen at once; open loops can become prefabs or be dragged onto other loops.
- Owner: loops are rearranged by drag and drop, and there is copy, cut and paste.
- Owner: prefabs and lines can be dragged and inserted anywhere.
- Owner: a Line dropped on the earlier half of a line branches (an exit from a checkpoint at the start); on the later half, or up to 60 units past its end (`END_REACH`), it adds a checkpoint and extends the line. It never creates a loop; circles are for that. The nearest line wins. Prefab exits use their own start and end checkpoints.
- Owner: a line dropped on a checkpoint continues the line past it. Exits come only from "Add exit".
- Owner: the library calls a circle "Loop"; the docs keep "circle" for the closed form.
- Proposed: a dropped line is refused on a loop, and over a loop on a line it joins that line.
- Proposed: paste goes to the marked line, the end of the selected loop, or the canvas; while the copy is selected, paste puts the next copy beside it. The whole subtree is always taken.
- Proposed: new and pasted things go to the nearest free spot as drawn, and Show all fits what is drawn.
- Owner: pinch zoom works only on the canvas, not on menus. Proposed: outside the canvas a pinch and Ctrl+wheel do nothing; Ctrl+plus/minus still zoom the page.
- Owner: the first start and New show the splash; its Basic Scene button gives the start scene (the line Basic Gameplay with Start, Loop with Sub Loop and Branched Sub Loop, a checkpoint with an exit to Alternate End, and End).
- Owner: the example scenes show the newer features (checkpoints, exits, turns, patterns, gradients).

### Selecting several loops

- Owner: several loops can be selected with Shift+click, a marquee or a lasso.
- Proposed: Shift+drag is the marquee, Ctrl+drag (Cmd) the lasso, because a plain drag pans and Shift+Alt switches the keyboard layout on Windows. Both start on top of loops too, add to the selection and catch what is completely inside.
- Proposed: a sub-loop comes along with its selected parent. A group keeps its order, changes sides together and keeps its distances on the canvas; if one cannot go somewhere, none does.

### Checkpoints

- Owner: a checkpoint is an item of its own, a filled circle for a start, mid or end point or anything else, not a loop that describes an action. It can carry an optional label below the dot, and a color.
- Owner: checkpoints are bigger than a joint of the line (0.1 of the loop's radius, at least 3.2 line widths).
- Owner: checkpoints can stand on the canvas by themselves.
- Owner: dragging a checkpoint from the start of a line to its end works. A dropped checkpoint stays in the middle of a line unless dropped within about 100 units of an end.
- Owner: "Line goes on" on a lone checkpoint at the end keeps it there instead of flipping the line.
- Owner: turning the stretch after a checkpoint turns only that stretch. Proposed: the line bends there and keeps its outside loops on the same side of the screen.
- Owner: stretches between checkpoints take colors independently. Proposed: "Whole line" colors the line; a stretch's color is stored where it begins, so removing a checkpoint lets the stretch before take over; stretch colors are a color only.
- Owner: Delete with a marked stretch removes only that stretch.
- Proposed: removing a checkpoint removes its exits, with a message and undo instead of a question. A hollow dot or a flag for start and end are ideas for later.

### Exits and directions

- Owner: a checkpoint can branch off as an exit: a second line leaving like a railway switch, with its own end, never coming back; its stretches carry labels such as "Lose".
- Proposed: an exit is a full open line stored as a kid of its checkpoint, so loops, checkpoints, further exits, selection, prefabs, undo and saving all work on it.
- Owner: exits run left to right, not off in any direction. Lines and exits can run up, down, left or right.
- Owner: a sub-loop added to an exit goes above it by default, and "Move above/below" names the screen side it goes to.
- Proposed: exits leave below an open line and outward off a circle, then run right; "Other side" flips. Several on one side fan out like railway tracks and never cross. Sub-loops never move for an exit; the exit moves away and, past four times its distance, passes under.
- Proposed: an exit without its own direction, on a line that turns toward its side further on, turns with it.

### Comments

- Owner: a comment box has a title, is scalable and attaches to nothing.
- Proposed: comments are their own list in the document, drawn behind loops, never in prefabs, colored with a color only. Text wraps and is clipped. Selected with loops they move, copy and delete together; a loop drag leaves them.

### Fills

- Owner: more colors, plus subtle patterns and gradients.
- Proposed: 20 colors and none (the first eight unchanged) and a custom color that keeps its hue but takes the palette's lightness per mode. Color, pattern and gradient combine. Checkpoints, stretches and comments take colors only.
- Proposed: pattern tiles grow with the loop between 7 and 14 px from its center; loops under 22 px show neither. The bar keeps eight colors and opens the rest with "Fill".

### Prefabs

- Owner: a loop can be saved as a prefab in a library and dragged from there onto a parent. Placements stay linked, with the option to make one independent.
- Owner: a prefab made from an open line is placed on the canvas as an open line. Proposed: nested, a placement closes and opens again when taken out; the form can be changed in the library for new placements.
- Owner: prefab pictures fit what is drawn.
- Proposed: label, color, order, sub-loops and inner labels are shared; position, side and the label after a placement are its own. Placements carry a marker, and selecting one highlights the others.
- Proposed: dropping a loop on the library saves it. Deleting a prefab makes its placements independent. A prefab never contains itself, even indirectly. A pasted placement stays linked.

### Technology

- Proposed: plain HTML, CSS, JavaScript and SVG with no build step, because Node is not installed and the app opens by double-click.

## Built

Everything in `docs/app.md`: the canvas with open lines and circles, zoom and pan (also pinch on the canvas); nesting, inside loops, branches and any order; labels, colors, patterns and gradients, stretch colors; checkpoints, exits and directions on a grid; comments; copy, paste, undo and redo; selecting several loops; the library of linked prefabs; files and autosave. `tests/model.html` holds 117 model and layout tests.

## Backlog

Open issues and gaps, roughly by weight.

- Touch: not tried on a real touch device. iOS Safari ignores `user-scalable`, so a pinch outside the canvas may still zoom the page there. Ctrl+wheel outside the canvas no longer zooms the page. The view does not scroll while dragging at the edge.
- Drops: a line dropped just before a line's start, or on the curve where an exit leaves the line, goes to the canvas or the main line instead.
- Layout: points shift slightly when a line or exit is extended. A big length change takes about 2 s to settle. Show all for a line that turns at a checkpoint ignores how long its exits are.
- Exits: loops two levels below one beside an exit can reach past the room it keeps; exits off a circle turned to its inner side run back through the circle.
- Comments: dragging a loop leaves selected comments behind. Comment text is clipped, not scrolled.
- Stretch colors: a dragged checkpoint carries its stretch color with it.
- Labels: on rings with more than about ten sub-loops, and in small loops with several inside loops, names and arrows show only after zooming in.
- Nesting: a line that was nested and taken out later is a circle until opened again (open prefab placements excepted).
- Storage: two tabs share one autosave, so the last to change wins. Undo steps are lost on reload. Copies of the app from before file version 2 refuse files saved now.
- Tests: no automated tests for the nearest-line pick, Delete of a stretch, prefab pictures, or long exits next to other exits; interaction has none at all.
- Not verified: the native file dialogs (tested with stand-ins), Ctrl+C, X and V with a physical keyboard (tested with simulated events), and browsers other than Chrome and Edge.

## Parked

- A playhead that travels the line with real durations, to show pacing (the sketch has a constant-speed version).
- Repeats, and sequence versus weighted mix for sub-loops.
- Interruptions such as death or opening a menu at any time.
- Resources that loops produce and consume.
- Overrides on individual prefab placements.
- Wrapping selected loops in a new loop.
- Image export.
