# Handover

## What this is

A tool for visualizing gameplay loops as literal loops. A drawing is one continuous line, either open or closed into a circle, that curls outward into sub-loops, which can have sub-loops of their own.

## Where things are

- Main branch: `master`. Remote: `origin`, https://github.com/tomgon3d/l-p.git
- `CLAUDE.md`: how to run and test.
- `docs/PLAN.md`: decisions, backlog and parked plans.
- `docs/BRIEF_TEMPLATE.md`: the form for build briefs.
- `docs/reference/sketch.html`: the prototype from the planning conversation.
- `sourceFiles/`: the owner's own folder. Ignore it completely; git ignores it too.

## State

- Built: nothing yet besides the reference sketch. The first version is specified in `docs/PLAN.md`.
- Not verified: Claude wrote the sketch without seeing it rendered. The owner used an earlier revision and said it looked good; line labels were added after that.

## Known gaps

The sketch has no copy and paste, undo, prefabs, files or multiple roots.

## Next step

Build the first version from `docs/PLAN.md`.

## Working agreement

Planning happens in one session and building in separate ones, each on its own branch and worktree. Build sessions commit to their own branch. `master` changes only when the owner asks, and nothing is ever forced.
