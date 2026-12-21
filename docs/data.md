# Data

The document model and the file format of lööP. Behavior and code are in `docs/app.md`.

## Data model

A document is immutable. Every operation in `js/model.js` returns a new document that shares the unchanged parts.

```
document   { roots: [root], prefabs: [prefab], notes: [note] }
note       { id, x, y, w, h, title, text, color, scale } a comment; x, y is its upper left corner
root       { x, y, open, loop, scale }                 a free-standing loop; x, y is its center
loop       { id, label, color, pattern, gradient, lead, leadColor, anyOrder, kids: [loop], after, inside, fork, checkpoint, through, stretch, end, dir, lineColor }
placement  { id, prefab, after, inside, fork, dir }    a loop that takes its content from a prefab
prefab     { id, open, label, color, pattern, gradient, lead, leadColor, anyOrder, kids: [loop] }
```

- `checkpoint: true` marks a checkpoint: a loop whose kids are its exits, without lead or order, never inside or in a branch, free-standing only without exits. An exit's `inside` is its side, never a `fork` (`isCheckpoint`, `isExit`, `isLine`). `dir` is one of `DIRECTIONS`, left out for the usual way. `stretch` (only with `through`) is how much a line on the canvas grew where it was extended past the checkpoint, in radii of the line (see `lineSpan`); left out where it added nothing.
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
