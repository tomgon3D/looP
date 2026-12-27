# Handover

## What this is

lööP is a tool for visualizing gameplay loops as literal loops. A drawing is one continuous line, either open or closed into a circle, that curls into sub-loops outside or inside its rim, which can have sub-loops of their own.

## Where things are

- Branch: only `master` is active; the old worktree branches (`claude/...`) are merged. Remote: `origin`, https://github.com/tomgon3d/looP.git
- `js/`, `css/`: the app's scripts and styles; `docs/app.md` says which script does what.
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

- Built: everything in `docs/app.md`, summarized under "Built" in `docs/PLAN.md`: lines and circles, nesting, inside loops, branches, any order, checkpoints, exits and directions on a grid, comments, fills and stretch colors, prefabs, files and autosave.
- Tests: `tests/model.html` runs 117 model and layout tests; interaction is checked by hand in the browser.

## Known gaps

Open issues, unverified parts and missing tests are listed in the backlog of `docs/PLAN.md`.

## Suggested next steps

1. Try touch and pinch on a real touch device, including iOS Safari.
2. Fix drops just before a line's start or on an exit's switch curve, which go to the canvas or main line.
3. Keep points from shifting when a line or exit is extended, and speed up settling after big length changes.
4. Add tests for the nearest-line pick, Delete of a stretch, prefab pictures and long exits beside other exits.

## Working agreement

- The planning session plans, investigates and merges. Builds run in their own worktree sessions from a brief written with `docs/BRIEF_TEMPLATE.md`.
- Build sessions commit only to their own branch. `master` changes only when the owner asks, and nothing is ever forced.
- Tests are written before the change.
- Every build is reviewed by two fresh reviewer subagents that see only the diff and `CLAUDE.md`, for up to three rounds.
- Docs over 20 KB get condensed. Docs describe current behavior; history goes in commit messages.
- Ignore `sourceFiles/` completely.
