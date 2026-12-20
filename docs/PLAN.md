# Plan

"Owner" marks what the owner asked for or confirmed. "Proposed" marks details Claude suggested in planning; the owner approved building with them, but they are open to change after use.

## Decisions

### Name and logo

- Owner: the tool is called lööP, with a capital P at the end. In the logo, every letter is a loop, and so are the dots of the ö.
- Owner: the logo in `assets/logo.svg`, with a regular l and a p as tall as the l.
- Owner: there is also a version with a mirrored p, `assets/logo-mirrored.svg`. Where it is used is open.
- Owner: in the logo, a line that passes below another must look like it crosses, not like it is cut off hard.
- Owner: and add those dots also to the logo (after "Dots on all ends" of lines). Proposed: both ends of each logo's line get a dot of radius 7, about twice the line width across, which fits the existing margins; the app's 1.6 line widths would stick out of the frame.
- Proposed: the icon of the browser tab is a single simplified ö, because the whole word is too detailed for it. Like the logo, its line ends in a filled dot at each end (radius 2 in the 32-unit frame, so the dots touch the edges).
- Proposed: the logo does not draw itself on the start screen. Its crossings would need their own timing.
- Proposed: new files are still called `workspace.loops.json`, which names the content and not the tool.

### License

- Owner: anyone may use lööP, also commercially, and modify it. Nobody may sell the tool itself. This is the MIT License with the Commons Clause, so lööP is "source available" and not "open source".
- Owner: the licensor is named as Thomas Wellmann (tomgon3D).
- Proposed: the license does not cover the name and the logo. Unmodified copies may keep them, and modified versions need their own.
- Proposed: the help of the app names the copyright and points to `LICENSE`.

### Shapes and layout

- Owner: a drawing starts from a flat line (open) or a circle (closed).
- Owner: a loop covers any interaction, gameplay or menu, and can be nested practically without limit.
- Owner: sub-loops are a fraction of their parent's size. Adding more to the same parent scales all of them down. Size and spacing update constantly as loops are added or removed.
- Owner: the inside of a loop holds its label and background color.
- Owner: arrows show the direction of travel. Nesting levels alternate direction, which follows from one line curling outward.
- Proposed: users choose order, not position. Sub-loops spread evenly on the rim, and changes are animated.
- Proposed: size says nothing about duration.
- Proposed: labels and arrows appear when there is room for them on screen, so zooming in reveals them.

### Inside loops, branches and order

- Owner: loops can also be on the inside of a parent instead of the outside.
- Owner: paths can branch. A branch has both, a loop outside and one inside.
- Owner: lines that split and rejoin were rejected because they look ugly. Branches with both sides cover it.
- Owner: apart from start and finish, everything in a level can happen in any order, and the drawing must not suggest a set order.
- Proposed: on an open line, inside means below. An inside loop turns the same way as its parent.
- Proposed: a branch is two loops at the same point, and the player takes one per lap. A blue dot marks it. More than two options are made by nesting.
- Proposed: the label after a branch belongs to the point and stays with the half that remains when the branch breaks up.
- Proposed: any order is a switch per loop. Line labels on its rim are hidden and kept. On an open line, the first and last stretch stay as they are.
- Owner: an any-order loop is a closed ring, weaker than the other lines. Its sub-loops leave it, cross themselves once and rejoin it.
- Owner: it must be clear that the lines of an any-order loop also lead back and can even repeat.
- Owner: two other looks were rejected. A dashed rim was unclear. In a fan with a stem, sub-loops looked like balloons rather than loops, and lines pointed only one way.
- Proposed: the proportions of the ring, which are the height of its sub-loops, how much of it stays free between them, its gray and its width.
- Proposed: only open lines say "any order" in words, because their gray part does not lead back by itself.
- Proposed: the side is chosen by dragging, and a drop directly opposite a loop pairs the two. Buttons and keys do the same without dragging.
- Proposed: inside loops are limited in size so that the parent's name keeps its place.

### Drawing of lines

- Owner: curves continue smoothly into each other, without sharp corners (G1 or G2).
- Owner: where a line crosses another, the lower one has a visible cut, to show the flow.
- Proposed: the earlier pass is the lower one, so the line into a sub-loop is cut and the line out of it runs over it.
- Proposed: the lower line ends along the outline of the upper one with an even gap, like in the logo.
- Owner: the color of a loop also fills the wedges next to a crossing, up to the line.

### Lines between loops

- Owner: connectors are implicit connective tissue, not loops. They can carry a label, and most do not need one.
- Owner: there must be a direct way to label them.
- Owner: a click on a line must not start labeling. Clicking lines to select them was finicky, because a click often opened the label instead.
- Proposed: a click on a line selects the loop it belongs to, like a click on the loop, and marks the stretch that was clicked. Lines of open loops are selected this way, which makes the open line itself easy to select.
- Proposed: a line is labeled with a deliberate step: a double click on it, Enter or F2 while it is marked, a click on its label or "+ label", or the button in the selection bar. A click on a label still edits it. Double-click keeps naming a loop on its inside and adding a circle on empty canvas, so the line, the inside and the background each have their own meaning and nothing clashes.
- Proposed: a click counts within 8 pixels of any drawn line at every zoom, and hovering shows the loop a click would select. Shift+click and Ctrl+click on a line add its loop. Dragging from a line drags its loop as before.
- Proposed: a pasted loop goes to the marked line, as it went to a selected line before.
- Proposed: a label belongs to the loop before the line and moves with it. The stretch before the first sub-loop belongs to the parent.
- Proposed: on a free-standing circle, the first and last stretch are one line. If both have a label, each gets half of the line, so none disappears.

### Workspace

- Owner: several open and closed loops stay on screen at once. Open loops can be used for designing, then become prefabs or be dragged onto other loops, open or closed.
- Owner: loops are rearranged by drag and drop.
- Owner: copy, cut and paste.
- Proposed: free-standing loops share one base size. Dragging a sub-loop to empty canvas makes it free-standing.
- Proposed: an open line dropped on a parent curls into a sub-loop. Its first and last stretches keep their labels. Its color shows on its line, and fills it once it is curled.
- Proposed: a closed circle opens where it attaches. The stretch that splits keeps its label on the first half.
- Proposed: paste inserts at a selected line, appends to a selected loop, or makes a free-standing loop when nothing is selected. The whole subtree is always taken.
- Proposed: while the copied loop or its latest copy is still selected, paste puts the copy next to it instead of inside it. A linked placement could not be pasted into itself.

### Selecting several loops

- Owner: several loops can be selected with Shift+click, with a marquee or with a lasso.
- Proposed: Shift+drag is the marquee and Ctrl+drag (Cmd on a Mac) the lasso, because a plain drag pans. Shift+Alt was considered for the lasso, but it switches the keyboard layout on Windows.
- Proposed: both also start on top of a loop, because a large loop can fill the window. Both add to the selection.
- Proposed: they catch what is completely inside.
- Proposed: a sub-loop comes along with its selected parent, and only color applies to both. A loop selected through two placements counts once.
- Proposed: a group keeps its order on a rim, changes sides together and keeps its distances on the canvas.
- Proposed: if one loop of a group cannot go somewhere, none of them does.

### Checkpoints

- Owner: a checkpoint is an item of its own, a filled circle that can act as start point, mid point, end point or anything else. It is not a loop that describes an action.
- Owner: a checkpoint can also be a point that branches off, as exit lines ("look B" of three sketched looks): a second line leaves the checkpoint like a railway switch, ends in its own end dot and never comes back. Its stretch can carry a label, such as "Lose".
- Proposed: an exit is a full open line, stored as a kid of its checkpoint: loops, checkpoints and further exits go on it, its stretches are labeled, and a checkpoint last on it is its end. This reuses selection, moving, copying, prefabs, undo and saving unchanged. Its name, if any, stands after its end.
- Owner: exits run left to right, not off in any direction.
- Owner: options for the direction any line runs: up, down, left, right.
- Proposed: a direction is set on a line on the canvas or an exit with arrows in the selection bar and Shift+arrow keys. A vertical line has its outside loops on its left; an exit without a direction runs along its line, or right off a circle.
- Owner: picking a color for a line must show.
- Proposed: an open line takes its color on its line, arrows, dots and name, in the tone that text of that color has.
- Owner: lines that come later in the chain go over older ones; a line must not cut through a loop, and an exit's straight part extends to clear it.
- Proposed: at a crossing with an exit, the line recorded later passes over; an exit that turns grows its straight part until its loops are clear of the rims it comes from (`clearOf`).
- Owner: turning the stretch after a checkpoint turns only that stretch, not the whole line.
- Proposed: a checkpoint's `dir` is the way its line runs after it; the line bends there and keeps its outside loops on the same side of the screen (Owner: "keep loops on the same side after a turn"). A marked stretch or a selected checkpoint sets it; a turn back is ignored.
- Owner: dragging a checkpoint from the beginning of a line to its end did not work.
- Proposed: a checkpoint alone on a line sits at its start, or at its end when it has `end`; a drag sets that from the end nearer the pointer. The flag is unused while other loops share the line.
- Owner: checkpoints also cannot be on the canvas by themselves.
- Proposed: a checkpoint without exits can stand on its own: from the library with nothing selected, or dragged off a line. It has no exits or checkpoints of its own; a line dropped on it starts there. Files with one need version 6, because older versions turn it into a loop.
- Owner: the start-up scene should be a line with checkpoints Start and End, a loop named Loop in the middle and a sub-loop named Sub Loop.
- Proposed: shown when there is no workspace to restore; New still starts empty.
- Owner: this checkpoint seems to have two labels and one disappears when zooming in unless there is a mouse over.
- Proposed: the name of an exit that ends in a checkpoint stands past that dot's actual size, which grows with the zoom, instead of a fixed distance that let the dot cover it. 
- Owner: added a sub loop (on an exit) and it appeared facing down; "Move below" moved it up and "Move above" moved it back down, which is backwards. And the loop cuts through the other line when it shouldn't.
- Proposed: on a line the button names the screen side the loop goes to (above, below, left or right), read from the drawn line, so exits and turned lines get it right. An exit runs far enough from its line for loops on its near side to stay clear.
- Owner: fix the Lose label overlapping Next level and enable pinching to zoom on touch screens.
- Proposed: a line label also keeps clear of lines and checkpoint dots, stays nearer its own line than any other, and keeps 12 px from text beside it; where no place is free it hides until zoomed in. Two fingers on the canvas zoom around the point between them and pan with it, within the usual zoom limits; a second finger cancels a drag, marquee or pan in progress. Trackpad pinch was already handled.
- Owner: pinch zoom should only work in the workspace area, not on menus.
- Proposed: outside the canvas a pinch does nothing: the page allows only one-finger scrolling, the viewport does not scale, Safari's gesture events and Ctrl+wheel (trackpad pinch) are stopped. Ctrl+plus/minus from the keyboard still zoom the page, for accessibility.
- Owner: the arrow and checkpoint should align vertically and the arrows and center of the loop should space evenly horizontally.
- Proposed: an arrow sits halfway between the middles of the points on either side (a loop's crossing, a dot, a line end), pushed back only to stay on visible line. An exit beside an open line stretches or shrinks, up to a factor of two, so its first arrow lines up with the nearest point or arrow of that line; the stretches between its points stay even.
- Owner: add a comment box item. it should have a title and be scalable. it does not attach to anything.
- Proposed: comments are a list of their own in the document (`notes`), never in loops or prefabs, drawn behind all loops. Title and text edited in place; text wraps and is clipped. Resized by the corner and the right and lower edges, with a minimum size. They take a color only. Selected with loops, they move, copy and delete together; a loop drag leaves them. File version 7, clip versions 12 and 13.
- Owner: trying to change the first line's color also changes the second one's and vice versa. they should be colorable independantly
- Proposed: checkpoints cut an open line into stretches, and a marked stretch takes a color of its own; a "Whole line" button in the bar colors the line. A stretch without its own shows the line's color, and a new line color leaves own colors alone, so that a deliberate choice is never lost. The color is stored at the checkpoint where the stretch begins (the line's `leadColor` for the first), so removing a checkpoint lets the stretch before it take over. Stretch colors take a color only, no pattern or gradient, and live in the prefab like everything else on the line. File version 8.
- Owner: uncap the character limit
- Proposed: labels and prefab names have no length limit. A loop's name keeps its fitting (up to three balanced lines, shrinking to 11 px); what still does not fit wraps to the circle's shape, breaks long words and ends in an ellipsis, so it never spills out, and the loop does not grow, because sizes come from the structure, not the text. Line labels and checkpoint, exit and line names wrap at a fixed width on up to four lines. The selection bar cuts long names with an ellipsis.
- Owner: those arrows should align horizontally / those should be the same length
- Proposed: an arrow's middle, not its tip, sits on its place, so arrows pointing opposite ways look level and evenly spaced. A sub-loop's first and last line count from its crossing, below the gap in its rim, so its side arrows sit halfway between the crossing and its own sub-loops: at its widest. A loop without sub-loops keeps its one arrow opposite the crossing. An exit's first stretch counts from where its switch already looks straight (the last `EXIT_LEVEL` of it), so the part before its arrow equals the part after it, and the exit grows to keep the arrow below the mark on the line beside it.
- Owner: circles are much too big when dragging them onto the canvas
- Proposed: an empty circle on the canvas is `EMPTY_RING` (0.4) of the usual size, about a loop on a line, and grows to full size with its first loop, which needs the room. Circles that hold loops, lines and checkpoints keep their sizes; empty circles in older files shrink the same way.
- Owner: dragging in circles should be relative to the zoom level, not absolute. and it should be possivle to drag them onto loops to make sub loops
- Proposed: a free-standing loop or comment stores a `scale`, 1/zoom when it is made from the library or by double-click, so it looks the same on screen at any zoom. Its whole drawing, bounds and growth are multiplied by it: an empty circle is `EMPTY_RING` of it, and its first loop makes it grow by the same factor. Moving keeps the scale; a sub-loop dragged out to the canvas takes the view's; pastes keep 1 and clips carry none. A comment's text grows with it. Files with any scale are version 9. Dragging a free-standing loop onto a loop already nested it with its content; the drop needs the target to be at least 14 px in radius on screen, so far out a loop is too small to aim at, as before.
- Owner: prefabs should also be able to dragged and inserted anywhere if theyre not already. same goes for lines
- Found: they already were. Prefabs from the library, placements on the canvas, new lines and free lines all share one drag and drop onto the canvas, loops, lines, between loops, exits and into other placements, with the usual indicator and one undo step. A prefab still never goes into itself. A line dropped on a checkpoint keeps the earlier rule: it continues the line there, and exits come only from "Add exit".
- Owner: adding a line to the end of one should extend it and add a checkpoint between them by default. adding one to the beginning should add a checkpoint and make a branch. beginning and end are determined by which half of the line the new one is being dragged onto. what should not happen is it creating a new loop. those what circles are for. and while youre at it, rename circlles to loops
- Proposed: an open line (new, free-standing or an open placement) dropped on a line or an exit joins it instead of nesting. On the later half, a checkpoint goes at the end and the line goes on past it with the dropped line's content, as a drop on a checkpoint does. On the earlier half, the dropped line becomes an exit of a checkpoint at the start; a placement stays linked. A checkpoint already at that end is used. Dropped on a loop, a line is refused with a message ("Refuse that drop"); over a loop that sits on a line, it joins that line. The library tile, help and bar say "Loop" for a circle; the docs keep "circle" for the closed form.
- Owner: dragging a line onto another line does not work as expected. at the beginning it creates a branch which is good but at the end it should create a checkpoint and extend the line and it does not
- Found: a drop on the later half already extended the line, but a line only took a drop up to 10 px past its end, so a drop just past the end dot made a separate line on the canvas, and the preview's new checkpoint got a new ID on every move and hardly showed. Decided: a line takes a line dropped up to 60 units of its size past its end (`END_REACH`; leaving it takes 70), and the preview keeps one checkpoint ID. The checkpoint goes at the end, not at the drop point, as the owner first described extending ("adding a line to the end of one should extend it and add a checkpoint between them").
- Found later: past a line's end, a nearby exit took the drop, because the smallest line under the pointer won. Decided: a line being dropped goes to the nearest line, measured to the line or beyond its end, also on a quick drop from inside another line's zone. A checkpoint at an edge is reused only if it is that edge: an exit's only checkpoint is its end, a lone one on a line its start unless marked as the end, and a last one that goes on is not the end.
- Owner: lines crossing should be at an angle instead of being cut off perpendicular / loops should not be crossing lines like that
- Owner: one end has a dot and the other does not. whats the deal here? Decided: "Dots on all ends". Every open line now ends in a small dot like its start, unless a checkpoint ends it.
- Proposed: where an exit passes over a line, the gap ends parallel to the exit, found along the lower line's curve so near-tangent crossings leave no slivers. An exit off a line also keeps its switch clear of loops on its side near the checkpoint: the switch gets steeper (to 0.6 of its distance), then leaves the dot at up to 60 degrees, then the exit moves further out. Still open: loops two levels below one beside the exit can reach past the room it allows for, and exits off a circle turned to its inner side run back through the circle.
- Owner: the first start should also show the splash screen.
- Proposed: with nothing stored, the tool starts on the empty canvas and its splash.
- Owner: New should (show) the splash screen, but remove the circle and new line buttons and instead add a Basic Scene button which will be this scene.
- Proposed: New stays an empty workspace, whose splash offers Basic Scene, the example and the level example; circles and lines come from the library.
- Owner: make this the new start scene (screenshot: the line Basic Gameplay with Start, Loop with Sub Loop and Branched Sub Loop, a checkpoint with an exit to Alternate End, and End).
- Proposed: `startDoc` builds that scene, colors matched to the palette by eye: Start green, Loop aqua, Sub Loop yellow, Branched Sub Loop sky, Alternate End red, End blue.
- Owner: these two lines (from the start to a loop, and from the loop to the next checkpoint) should be the same length.
- Proposed: on an open line, the stretches of line that show between the start, its points and its end are all equally long, counting the foot of each loop's curl and each dot. Where the points need more than the line has, the weighted places stay.
- Owner: the loop appearing above (on the exit) should be the default.
- Proposed: "Add sub-loop" on an exit puts the new loop where loops sit on any line, above it across the screen and left of it along it, whichever side of the exit that is. A drag still puts it where the pointer is.
- Owner: hitting "Line goes on" on this checkpoint (alone at the end of a line) completely flips the whole thing, which is wrong.
- Proposed: a lone checkpoint at the end that the line goes on past stays on the line, in its middle, instead of jumping to the start.
- Owner: a line's label should sit next to it when vertical and under it when horizontal.
- Proposed: every line, exits included, has its name at its start: under it across the screen, beside it on the side away from its outside loops along it. An exit's name no longer stands at the checkpoint it ends at.
- Owner (on an exit drawn across its line where the line turns after it): fix it.
- Proposed: an exit without a way of its own, on a line that turns towards its side further on, turns that same way right away and runs parallel to the line.
- Owner: update the example scenes with all the new additions that were made since they were created.
- Proposed: the level example gets Start, Midway with a "Fall in a pit" exit, a turn down at Castle gate, and Clear, plus a pattern and a gradient. The adventure example gets a checkpoint on its circle, patterns and gradients, a checkpoint "New game" on its own, and a dungeon line with Enter, a turn down at Stairs, a Bonfire with a "Defeat" exit, and Victory.
- Owner: inner and outer loops should be the same size.
- Proposed: where a rim has inside loops, its outside loops take the size that fits inside, at most 0.28 of its radius; without inside loops they keep their full size.
- Owner: a line added to a checkpoint should continue the line, not branch.
- Proposed: a line dropped on a checkpoint hands its content to the line after the checkpoint and lets the line go on past it (`through`, toggled with "Line goes on"); branches come only from "Add exit".
- Proposed: exits leave below an open line. Off a circle they leave outward and turn to run right, above the circle from its upper half and below it otherwise, stacked past each other. They can be flipped. On an exit, outside loops and checkpoint names are away from the line it left and line labels toward it, as in the sketch.
- Proposed: several exits on one side fan out like the tracks of a railway fan: each further one runs further away, and the length of its switch grows only with the fourth root of the distance, so the switches never cross. Sub-loops never move for an exit and the line it leaves does not grow; the exit moves away, up to four times its usual distance, and beyond that passes under other lines with a gap.
- Proposed: "Add exit" (E) on a selected checkpoint. Removing a checkpoint removes its exits, like a loop's sub-loops, with a message and undo instead of a question, because nothing else in the app asks before removing.
- Proposed: files with exits are version 5 and clips 8 and 9; content without exits keeps its older version.
- Proposed: it sits on a line between loops or other checkpoints, and the line runs through it. It has no sub-loops other than its exits, and no inside, side, branch, order or arrows of its own, and it is never free-standing or a prefab.
- Proposed: on an open line, the first checkpoint is the start and the last one the end. On a circle it sits anywhere on the rim. On an any-order ring it is a moment the player can pass in any order.
- Owner: a checkpoint can hold a label below the dot. The label is optional.
- Proposed: "below" is the side away from its loop, so outside a circle. Line labels give way to it; where a sub-loop is in the way, it slides along the line or moves further out.
- Owner: make checkpoints bigger.
- Proposed: it has a color. The dot is twice its first size, 0.1 of its loop's radius and at least 3.2 line widths, so it reads as an item and not as a joint of the line while staying well below a small sub-loop. It takes 0.75 of a loop's room.
- Proposed: it comes from the library or from "Add checkpoint" in the selection bar, and is edited like a loop. Dropping it on empty canvas is refused.
- Proposed: it is stored as a loop with `checkpoint: true`, so that selection, moving, copying, prefabs and undo work unchanged. Files with checkpoints are version 3 and clips 4 and 5; content without checkpoints keeps the older versions.
- Proposed: all three uses keep the filled dot for now. A hollow dot or a flag for start and end are ideas for later.

### Fills

- Owner: more color options, and also subtle patterns and gradients.
- Proposed: 20 colors and none, the first eight unchanged so old files look the same, plus a custom color. A custom color keeps its hue but takes the palette's lightness in each mode, so labels stay readable.
- Proposed: patterns are dots, stripes, cross-hatching, a grid and waves, in a darker or lighter tone of the loop's own color. Gradients are a light sheen in the middle, at the top or at the upper left. Color, pattern and gradient are separate choices and combine; together they still look calm, so they are not exclusive. Checkpoints get colors only.
- Proposed: a pattern's tile grows with its loop between 7 and 14 pixels and is anchored at the loop's center. Fixed on screen, patterns slid under moving loops; fully relative to the loop, they became noise on small loops and coarse on large ones. Loops under 22 pixels show no pattern or gradient.
- Proposed: the selection bar keeps the eight main colors and opens the rest with "Fill". Files and clips with newer fills get the next versions (4, and 6 and 7), so older copies refuse them instead of dropping the fills.

### Prefabs

- Owner: a loop can be saved as a prefab in a library, and dragged from there onto a parent.
- Owner: placements stay linked, with the option to make one its own thing.
- Owner: a prefab made from an open line is placed on the canvas as an open line.
- Proposed: in a parent, a placement of an open prefab closes. The prefab keeps its form, so the placement is open again when it is taken out.
- Proposed: the form of a prefab can be changed in the library. This affects new placements only, and it repairs prefabs that were saved before they kept their form.
- Proposed: dropping a loop on the library saves it as a prefab.
- Proposed: label, color, order, sub-loops and inner line labels are shared. Position, side and the label on the line after a placement belong to the placement.
- Proposed: placements carry a small marker. Selecting one highlights the others and shows how many places use it.
- Proposed: "Make independent" unlinks that loop only; prefabs inside it stay linked.
- Proposed: deleting a prefab keeps its placements, which become independent.
- Proposed: a prefab can contain other prefabs but never itself, directly or indirectly.
- Proposed: pasting a linked placement keeps it linked.

### Technology

- Proposed: plain HTML, CSS, JavaScript and SVG with no build step, because Node is not installed and the app should open by double-click.

## Built

The first version:

1. Canvas with any number of open and closed loops, zoom and pan.
2. Nesting, reordering, moving loops in and out, automatic animated layout.
3. Loop labels, line labels, colors, direction arrows.
4. Copy, cut, paste, undo and redo.
5. Library with linked prefabs.
6. Saving and loading files.

After it: inside loops, branches, any-order loops and selecting several loops.

## Parked

- Playhead that travels the line, with real durations to show pacing. The sketch has a simple constant-speed version.
- Repeats, and sequence versus weighted mix for sub-loops.
- Interruptions such as death or opening a menu at any time.
- Resources that loops produce and consume.
- Overrides on individual prefab placements.
- Wrapping selected loops in a new loop.
- Image export.
