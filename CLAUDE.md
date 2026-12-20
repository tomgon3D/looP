# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

lööP is a browser tool for game developers that draws gameplay loops as actual nested loops on one continuous line. Start with `HANDOVER.md`; behavior and code structure are in `docs/app.md`, the data model and file format in `docs/data.md`, and the decisions behind them in `docs/PLAN.md`.

## Running

- Node is not installed on this machine, so there is no build step, package manager or linter.
- The app is plain HTML, CSS and JavaScript loaded with classic `<script>` tags that share the global `Loops`. ES modules do not load from `file://`, and the app must open by double-clicking `index.html`.
- For testing in the browser pane, start the `loop-tool` server from `.claude/launch.json` (Python, port 8321).
- The browser caches scripts from that server. After an edit, reload without the cache, for example with `fetch(file, { cache: 'reload' })` for each changed file and then a normal reload.
- Run the tests by opening `tests/model.html`; `window.testResult` holds the result. They cover the model and layout, so check interaction in the browser.
- Simulated Ctrl+C, X and V in the browser pane send no clipboard events. Dispatch a `ClipboardEvent` to test that path.

## Reference

`docs/reference/sketch.html` is the prototype from the planning conversation. It is an HTML fragment that relied on styles of the chat app, so it looks unstyled when opened directly. It is a reference for geometry and motion, not code to extend.
