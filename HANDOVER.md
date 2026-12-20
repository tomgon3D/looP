# Handover

## What this is

lööP is a tool for visualizing gameplay loops as literal loops. A drawing is one continuous line, either open or closed into a circle, that curls into sub-loops outside or inside its rim, which can have sub-loops of their own.

## Where things are

- Main branch: `master`. Remote: `origin`, https://github.com/tomgon3d/looP.git
- `index.html`: the app. Opens by double-click.
- `assets/logo.svg`: the logo, used by the app.
- `assets/logo-on-light.svg` and `assets/logo-on-dark.svg`: copies of the logo with fixed colors, for the README. They change together with `assets/logo.svg`.
- `assets/logo-mirrored.svg`: a second version, in which the l is the mirror image of the p. The app does not use it.
- `assets/favicon.svg`: the icon of the browser tab, linked from `index.html`.
- `README.md`: the front page of the repository, with screenshots from `docs/images/`.
- `LICENSE`: MIT with the Commons Clause. `assets/NOTICE.md` excludes the name and the logo.
- `CLAUDE.md`: how to run and test.
- `docs/app.md`: behavior and code structure.
- `docs/data.md`: data model and file format.
- `docs/PLAN.md`: decisions, backlog and parked plans.
- `docs/BRIEF_TEMPLATE.md`: the form for build briefs.
- `docs/reference/sketch.html`: the prototype from the planning conversation.
- `tests/model.html`: tests of model and layout, run in the browser.
- `sourceFiles/`: the owner's own folder. Ignore it completely; git ignores it too.

## State

- Built: everything listed under "Built" in `docs/PLAN.md`, which is the first version plus inside loops, branches and any-order loops.
- Not verified: the native file dialogs (tested with stand-ins), Ctrl+C, X and V with a physical keyboard (tested with simulated clipboard events), and any browser other than Chrome and Edge.

## Known gaps

- Two tabs share one autosave, so the last one to change wins. Files are not affected.
- Undo steps are lost when the page is reloaded.
- No pinch zoom on touch screens, and the view does not scroll while dragging at the edge. Zooming with the wheel during a drag works.
- A line that was nested and is taken out later is a circle until the user opens it again. Placements of open prefabs are an exception.
- On rings with more than about ten sub-loops, names and arrows of the sub-loops show only after zooming in.
- A label longer than its room ends in “…” on the canvas; the whole text shows only in its editor.
- Copies of the app from before file version 2 refuse files saved now.
- In a small loop with several inside loops, the name shows only after zooming in.

## Next step

Let the owner use inside loops, branches and any order, then decide which of the "Proposed" points and parked plans in `docs/PLAN.md` to take up.

## Working agreement

Planning happens in one session and building in separate ones, each on its own branch and worktree. Build sessions commit to their own branch. `master` changes only when the owner asks, and nothing is ever forced.
