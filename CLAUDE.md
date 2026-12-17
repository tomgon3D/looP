# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A browser tool for game developers that draws gameplay loops as actual nested loops on one continuous line. Start with `HANDOVER.md`; the rules of the model and the decisions behind them are in `docs/PLAN.md`.

## Running

- Node is not installed on this machine, so there is no build step, package manager or linter.
- The app is planned as plain HTML, CSS and JavaScript loaded with classic `<script>` tags. ES modules do not load from `file://`, and the app must open by double-clicking `index.html`.
- For testing in the browser pane, start the `loop-tool` server from `.claude/launch.json` (Python, port 8321).

## Reference

`docs/reference/sketch.html` is the prototype from the planning conversation. It is an HTML fragment that relied on styles of the chat app, so it looks unstyled when opened directly. It is a reference for geometry and motion, not code to extend.
