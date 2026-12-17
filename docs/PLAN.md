# Plan

"Owner" marks what the owner asked for or confirmed. "Proposed" marks details Claude suggested in planning; the owner approved building with them, but they are open to change after use.

## Decisions

### Shapes and layout

- Owner: a drawing starts from a flat line (open) or a circle (closed).
- Owner: a loop covers any interaction, gameplay or menu, and can be nested practically without limit.
- Owner: sub-loops are a fraction of their parent's size. Adding more to the same parent scales all of them down. Size and spacing update constantly as loops are added or removed.
- Owner: the inside of a loop holds its label and background color.
- Owner: arrows show the direction of travel. Nesting levels alternate direction, which follows from one line curling outward.
- Proposed: users choose order, not position. Sub-loops spread evenly on the rim, and changes are animated.
- Proposed: size says nothing about duration.
- Proposed: labels and arrows appear when there is room for them on screen, so zooming in reveals them.

### Lines between loops

- Owner: connectors are implicit connective tissue, not loops. They can carry a label, and most do not need one.
- Owner: there must be a direct way to label them. In the sketch, clicking the line does this.
- Proposed: a label belongs to the loop before the line and moves with it. The stretch before the first sub-loop belongs to the parent.

### Workspace

- Owner: several open and closed loops stay on screen at once. Open loops can be used for designing, then become prefabs or be dragged onto other loops, open or closed.
- Owner: loops are rearranged by drag and drop.
- Owner: copy, cut and paste.
- Proposed: free-standing loops share one base size. Dragging a sub-loop to empty canvas makes it free-standing.
- Proposed: an open line dropped on a parent curls into a sub-loop. Its first and last stretches keep their labels. It can be given a color that shows only once it is curled.
- Proposed: a closed circle opens where it attaches. The stretch that splits keeps its label on the first half.
- Proposed: paste inserts at a selected line, appends to a selected loop, or makes a free-standing loop when nothing is selected. The whole subtree is always taken.

### Prefabs

- Owner: a loop can be saved as a prefab in a library, and dragged from there onto a parent.
- Owner: placements stay linked, with the option to make one its own thing.
- Proposed: label, color, sub-loops and inner line labels are shared. Position and the label on the line after a placement belong to the placement.
- Proposed: placements carry a small marker. Selecting one highlights the others and shows how many places use it.
- Proposed: "Make independent" unlinks that loop only; prefabs inside it stay linked.
- Proposed: deleting a prefab keeps its placements, which become independent.
- Proposed: a prefab can contain other prefabs but never itself, directly or indirectly.
- Proposed: pasting a linked placement keeps it linked.

### Technology

- Proposed: plain HTML, CSS, JavaScript and SVG with no build step, because Node is not installed and the app should open by double-click.

## Backlog: first version

1. Canvas with any number of open and closed loops, zoom and pan.
2. Nesting, reordering, moving loops in and out, automatic animated layout.
3. Loop labels, line labels, colors, direction arrows.
4. Copy, cut, paste, undo and redo.
5. Library with linked prefabs.
6. Saving and loading files.

## Parked

- Playhead that travels the line, with real durations to show pacing. The sketch has a simple constant-speed version.
- Repeats, and sequence versus weighted mix for sub-loops.
- Interruptions such as death or opening a menu at any time.
- Resources that loops produce and consume.
- Overrides on individual prefab placements.
- Wrapping selected loops in a new loop.
- Image export.
