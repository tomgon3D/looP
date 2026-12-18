<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-on-dark.svg">
    <img src="assets/logo-on-light.svg" alt="lööP" width="280">
  </picture>
</p>

https://tomgon3d.github.io/looP/

lööP draws gameplay loops as actual loops. It is a tool for game developers: one continuous line curls into a loop for each thing the player does, and every loop can hold smaller loops.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/app-dark.png">
  <img src="docs/images/app-light.png" alt="lööP with three drawings: an adventure as a circle, and a level and a dungeon run as open lines, all with nested loops">
</picture>

## Open it

Download the repository and double-click `index.html`. There is nothing to install, and it works offline.

## What it does

- Nest loops in each other, practically without limit. Sizes and spacing adjust by themselves.
- Start from a closed circle or from an open line with a start and an end.
- Put loops outside or inside another one, or opposite each other as a branch where the player takes one of two.
- Mark loops that can happen in any order, as often as the player likes.
- Put checkpoints on the lines for moments that are no actions, such as a start, a save point or an end, and let exit lines leave them for ways out, such as losing.
- Let any line or exit run right, down, left or up.
- Name loops, give them one of 20 colors or your own, a subtle pattern or a gradient, and label the lines between them.
- Rearrange by drag and drop, copy and paste, and undo.
- Select several loops with Shift+click, a marquee or a lasso, and move, copy, color or delete them together.
- Save a loop as a prefab. A change to it reaches every place that uses it.
- Save your work as a file. It is also kept in the browser between visits.

The `?` button in the app lists all gestures and shortcuts.

## What is not tested

lööP was tested in Chrome and Edge on Windows. Firefox, Safari and the browser's own dialogs for opening and saving files have not been tested yet.

## License

lööP is source available under the MIT License with the Commons Clause. In plain words:

- You may use it for free, also for commercial work.
- You may modify it and share it.
- You may not sell it, or a product or service that is mostly lööP.

What you make with lööP belongs to you, and you may sell it.

This is only a summary. The [LICENSE](LICENSE) file is what counts.

The license does not cover the name lööP and the logo. Unmodified copies may keep them, and modified versions need their own. See the [notice](assets/NOTICE.md).

© 2026 Thomas Wellmann (tomgon3D)
