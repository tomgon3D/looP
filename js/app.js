/*
 * The state of the running app and the actions that change it. Panels, canvas
 * and shortcuts all go through these actions and are told about changes
 * through app.on().
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const M = Loops.model, layout = Loops.layout;

  const app = Loops.app = {
    history: new M.History(M.createDoc()),
    // A document that is shown but not committed yet, while dragging or typing.
    preview: null,
    /*
     * One of:
     *   null
     *   { type: 'loop', path }
     *   { type: 'line', path, key }   key 'after': the line after the loop at
     *                                 path; 'lead': the first line inside it
     *   { type: 'prefab', id }        a prefab chosen in the library
     */
    selection: null,
    clip: null,
    fileName: '',
    // The document as it was last saved to or opened from a file.
    savedDoc: null,
    listeners: []
  };
  app.savedDoc = app.history.doc;

  app.on = listener => app.listeners.push(listener);
  app.changed = () => app.listeners.forEach(listener => listener());
  Object.defineProperties(app, {
    doc: { get: () => app.history.doc },
    shown: { get: () => app.preview || app.history.doc },
    dirty: { get: () => app.history.doc !== app.savedDoc }
  });

  // Replaced by the panels once there is a place to show messages.
  app.toast = () => {};

  // ------------------------------------------------------------- selection

  // Falls back to the closest loop that still exists.
  function validSelection(selection) {
    if (!selection) return null;
    if (selection.type === 'prefab') return M.findPrefab(app.doc, selection.id) ? selection : null;
    if (M.resolvePath(app.doc, selection.path)) {
      // A line can disappear while its loops stay, for example in a new branch.
      return selection.type === 'line' && !M.hasLine(app.doc, selection.path, selection.key)
        ? { type: 'loop', path: selection.path } : selection;
    }
    for (let length = selection.path.length - 1; length > 0; length--) {
      const path = selection.path.slice(0, length);
      if (M.resolvePath(app.doc, path)) return { type: 'loop', path };
    }
    return null;
  }

  app.select = selection => {
    app.selection = validSelection(selection);
    app.changed();
  };
  app.selectLoop = path => app.select(path && path.length ? { type: 'loop', path } : null);

  app.commit = (doc, selection) => {
    app.preview = null;
    app.history.commit(doc);
    app.select(selection === undefined ? app.selection : selection);
  };

  app.undo = () => { if (app.history.undo()) app.commitless(); };
  app.redo = () => { if (app.history.redo()) app.commitless(); };
  app.commitless = () => { app.preview = null; app.select(app.selection); };

  // Starts over with another document, for a new or opened file.
  app.load = (doc, fileName, saved) => {
    app.preview = null;
    app.history.reset(doc);
    app.savedDoc = saved === false ? null : doc;
    app.fileName = fileName || '';
    app.pasted = null;
    app.select(null);
  };

  // The selected loop with its context, or null. For a line this is the loop
  // that the label belongs to.
  app.current = () => {
    const s = app.selection;
    if (!s || s.type === 'prefab') return null;
    const chain = M.resolvePath(app.doc, s.path);
    const loop = chain[chain.length - 1];
    return { path: s.path, loop, body: M.bodyOf(app.doc, loop), root: s.path.length === 1 ? M.findRoot(app.doc, loop.id) : null, chain };
  };
  const selectedLoop = () => (app.selection && app.selection.type === 'loop' ? app.current() : null);

  // --------------------------------------------------------------- placing

  // Finds room for a free-standing loop as close as possible to a point.
  function freeSpot(doc, loop, open, near) {
    const size = layout.rootBounds(doc, { x: 0, y: 0, open, loop });
    const others = doc.roots.map(root => layout.rootBounds(doc, root));
    const free = (x, y) => others.every(o =>
      x + size.left > o.right || x + size.right < o.left || y + size.top > o.bottom || y + size.bottom < o.top);
    for (let ring = 0; ring < 200; ring++) {
      for (let i = 0; i < (ring ? 16 : 1); i++) {
        const a = i * Math.PI / 8, x = near.x + ring * 40 * Math.cos(a), y = near.y + ring * 40 * Math.sin(a);
        if (free(x, y)) return { x: Math.round(x), y: Math.round(y), open };
      }
    }
    return { x: near.x, y: near.y, open };
  }

  /*
   * Where a pasted or new loop goes: in place of the selected line, at the end
   * of the selected loop, or onto the canvas. `beside` puts it next to the
   * selected loop instead of into it.
   */
  function targetFor(doc, loop, open, beside) {
    const here = app.current();
    if (!here) return { target: freeSpot(doc, loop, open, Loops.canvas.center()), parentPath: [] };
    const line = app.selection.type === 'line';
    if ((beside && !line) || (line && app.selection.key === 'after')) {
      if (here.root) return { target: freeSpot(doc, loop, open, here.root), parentPath: [] };
      // The model moves this behind the whole branch, if there is one.
      const entry = M.findLoop(doc, here.loop.id);
      return { target: { parent: entry.parent, index: entry.pos + 1 }, parentPath: here.path.slice(0, -1) };
    }
    return { target: { parent: here.body.id, index: line ? 0 : here.body.kids.length }, parentPath: here.path };
  }

  app.SELF = 'A prefab cannot contain itself';

  function place(doc, loop, open, beside) {
    const { target, parentPath } = targetFor(doc, loop, open, beside);
    if (target.parent && !M.canInsert(doc, loop, target.parent)) { app.toast(app.SELF + '.'); return null; }
    const path = parentPath.concat(loop.id);
    app.commit(M.insert(doc, loop, target), { type: 'loop', path });
    Loops.canvas.reveal(path);
    return path;
  }

  // ---------------------------------------------------------------- adding

  app.addFree = (open, at) => {
    const loop = M.createLoop();
    const target = at ? { x: at.x, y: at.y, open } : freeSpot(app.doc, loop, open, Loops.canvas.center());
    app.commit(M.insert(app.doc, loop, target), { type: 'loop', path: [loop.id] });
    Loops.canvas.reveal([loop.id]);
    Loops.editor.open(app.selection);
  };

  // Adds an empty sub-loop and asks for its name. Afterwards the parent is
  // selected again, so that several can be added in a row.
  app.addSub = () => {
    if (!app.current()) return;
    const before = app.selection, after = before.type === 'loop' ? before : null;
    if (place(app.doc, M.createLoop())) Loops.editor.open(app.selection, after);
  };

  // The branch that the selected sub-loop is part of, as its partner, or null.
  app.partner = () => {
    const here = selectedLoop(), entry = here && M.findLoop(app.doc, here.loop.id);
    return entry && entry.parent !== null ? M.partnerOf(M.findBody(app.doc, entry.parent).kids, here.loop.id) || null : null;
  };
  const selectedSub = () => { const here = selectedLoop(); return here && !here.root ? here : null; };

  // Adds an empty loop on the other side of the same point.
  app.addBranch = () => {
    const here = selectedSub();
    if (!here) return;
    if (app.partner()) { app.toast('This point already has a loop on each side. Branch again inside one of them.'); return; }
    const loop = M.createLoop(), before = app.selection, path = here.path.slice(0, -1).concat(loop.id);
    app.commit(M.insert(app.doc, loop, { parent: M.findLoop(app.doc, here.loop.id).parent, pair: here.loop.id }), { type: 'loop', path });
    Loops.canvas.reveal(path);
    Loops.editor.open(app.selection, before);
  };

  app.joinNext = () => {
    const here = selectedSub();
    if (here && M.nextToPair(app.doc, here.loop.id)) app.commit(M.pairWithNext(app.doc, here.loop.id));
    else if (here) app.toast('There is no single next loop to branch with.');
  };

  app.splitBranch = () => {
    const here = selectedSub();
    if (here) app.commit(M.splitPair(app.doc, here.loop.id));
  };

  app.flipSide = () => {
    const here = selectedSub();
    if (here) app.commit(M.flipSide(app.doc, here.loop.id));
  };

  app.toggleOrder = () => {
    const s = app.selection, body = s && (s.type === 'prefab' ? M.findPrefab(app.doc, s.id) : selectedLoop() && selectedLoop().body);
    if (body) app.commit(M.setBody(app.doc, body.id, { anyOrder: !body.anyOrder }));
  };

  app.placePrefab = id => {
    place(app.doc, M.createPlacement(id), M.findPrefab(app.doc, id).open);
  };

  // ------------------------------------------------------------- clipboard

  app.copy = () => {
    const here = selectedLoop();
    if (!here) return null;
    app.clip = M.copyLoop(app.doc, here.loop.id);
    app.pasted = here.loop.id;
    return JSON.stringify(app.clip);
  };

  app.cut = () => {
    const data = app.copy();
    if (data) app.remove();
    return data;
  };

  /*
   * Pasting while the copied loop, or the copy pasted last, is still selected
   * puts the new copy next to it. Nesting a loop in itself is rarely wanted,
   * and for a linked placement it would not even be possible.
   */
  app.paste = clip => {
    const source = clip || app.clip;
    if (!source) { app.toast('There is no copied loop. To paste from another window, press Ctrl+V.'); return; }
    const here = selectedLoop();
    const { doc, loop } = M.unpackClip(app.doc, source);
    if (place(doc, loop, source.open, !!here && here.loop.id === app.pasted)) app.pasted = loop.id;
  };

  app.duplicate = () => {
    const here = selectedLoop();
    if (!here) return;
    const clip = M.copyLoop(app.doc, here.loop.id), { doc, loop } = M.unpackClip(app.doc, clip);
    place(doc, loop, clip.open, true);
  };

  // --------------------------------------------------------------- editing

  app.remove = () => {
    const s = app.selection;
    if (!s) return;
    if (s.type === 'prefab') { app.deletePrefab(s.id); return; }
    if (s.type === 'line') { app.commit(app.withLabel(app.doc, s, '')); return; }
    app.commit(M.remove(app.doc, app.current().loop.id), s.path.length > 1 ? { type: 'loop', path: s.path.slice(0, -1) } : null);
  };

  // The document with a new label for a loop or line, given like a selection.
  app.withLabel = (doc, target, text) => {
    const chain = M.resolvePath(doc, target.path), loop = chain[chain.length - 1];
    if (target.type === 'line' && target.key === 'after') return M.setAfter(doc, loop.id, text);
    return M.setBody(doc, M.bodyOf(doc, loop).id, target.type === 'line' ? { lead: text } : { label: text });
  };

  app.labelOf = target => {
    const chain = M.resolvePath(app.doc, target.path), loop = chain[chain.length - 1];
    if (target.type === 'line') return target.key === 'after' ? loop.after : M.bodyOf(app.doc, loop).lead;
    return M.bodyOf(app.doc, loop).label;
  };

  app.setColor = color => {
    const s = app.selection, here = selectedLoop();
    if (s && s.type === 'prefab') app.commit(M.setBody(app.doc, s.id, { color }));
    else if (here) app.commit(M.setBody(app.doc, here.body.id, { color }));
  };

  // For a prefab, this is the form of its next placements on the canvas. Those
  // that are there already keep their own.
  app.toggleOpen = () => {
    const s = app.selection, here = selectedLoop();
    if (s && s.type === 'prefab') app.commit(M.setBody(app.doc, s.id, { open: !M.findPrefab(app.doc, s.id).open }));
    else if (here && here.root) app.commit(M.setRoot(app.doc, here.loop.id, { open: !here.root.open }));
  };

  app.savePrefab = () => {
    const here = selectedLoop();
    if (!here || here.loop.prefab) return;
    app.commit(M.createPrefab(app.doc, here.loop.id));
    app.toast('Saved to the library. This loop is now linked to the prefab.');
  };

  app.makeIndependent = () => {
    const here = selectedLoop();
    if (here) app.commit(M.makeIndependent(app.doc, here.loop.id));
  };

  app.deletePrefab = id => {
    const used = M.prefabUsage(app.doc).get(id);
    app.commit(M.deletePrefab(app.doc, id));
    app.toast(used.onCanvas || used.within.length ? 'Prefab deleted. The loops that used it are now independent.' : 'Prefab deleted.');
  };

  // Moves the selection through the tree: 'parent', 'child', or by a number of
  // neighbors. Free-standing loops are neighbors of each other.
  app.step = where => {
    const here = app.current();
    if (!here) {
      if (app.doc.roots.length) app.selectLoop([app.doc.roots[0].loop.id]);
    } else if (where === 'parent') {
      if (here.path.length > 1) app.selectLoop(here.path.slice(0, -1));
    } else if (where === 'child') {
      if (here.body.kids.length) app.selectLoop(here.path.concat(here.body.kids[0].id));
    } else {
      const above = here.path.slice(0, -1);
      const row = above.length ? M.bodyOf(app.doc, here.chain[here.chain.length - 2]).kids : app.doc.roots.map(r => r.loop);
      app.selectLoop(above.concat(row[(row.indexOf(here.loop) + where + row.length) % row.length].id));
    }
    if (app.selection) Loops.canvas.reveal(app.selection.path);
  };
})(window);
