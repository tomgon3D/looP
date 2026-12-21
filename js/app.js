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
     *   { type: 'loop', path, line }  line, if given: { path, key } of a
     *                                 stretch on this loop's rim that was
     *                                 clicked, which Enter labels
     *   { type: 'loops', paths }      several loops; with `notes`, the IDs
     *                                 of comments selected with them
     *   { type: 'notes', ids }        comments only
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

  // Comments selected with loops make it a selection of several things, even
  // with one loop, so that whatever acts on one loop alone leaves them be.
  const selectionOf = (paths, notes) => {
    const unique = [...new Map(paths.map(path => [path.join('/'), path])).values()], ids = [...new Set(notes || [])];
    if (ids.length) return unique.length ? { type: 'loops', paths: unique, notes: ids } : { type: 'notes', ids };
    return unique.length > 1 ? { type: 'loops', paths: unique } : unique.length ? { type: 'loop', path: unique[0] } : null;
  };

  // Falls back to the closest loop that still exists.
  function validSelection(selection) {
    if (!selection) return null;
    if (selection.type === 'prefab') return M.findPrefab(app.doc, selection.id) ? selection : null;
    const notes = (selection.type === 'notes' ? selection.ids : selection.notes || []).filter(id => M.findNote(app.doc, id));
    if (selection.type === 'notes') return selectionOf([], notes);
    if (selection.type === 'loops') return selectionOf(selection.paths.filter(path => M.resolvePath(app.doc, path)), notes);
    if (M.resolvePath(app.doc, selection.path)) {
      // A line can disappear while its loops stay, for example in a new branch.
      if (selection.type === 'line' && !M.hasLine(app.doc, selection.path, selection.key)) return { type: 'loop', path: selection.path };
      const line = selection.line;
      if (line && !(M.hasLine(app.doc, line.path, line.key) && M.holderOf(line.path, line.key).join('/') === selection.path.join('/'))) {
        return { type: 'loop', path: selection.path };
      }
      return selection;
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

  // The line that Enter labels: the selected line, or the line that was clicked
  // to select its loop. Given like a selection, or null.
  app.markedLine = () => {
    const s = app.selection;
    if (s && s.type === 'line') return s;
    return s && s.type === 'loop' && s.line ? { type: 'line', path: s.line.path, key: s.line.key } : null;
  };

  // The paths of all selected loops. A selected line is no loop.
  app.selectedPaths = () => {
    const s = app.selection;
    return s && s.type === 'loops' ? s.paths : s && s.type === 'loop' ? [s.path] : [];
  };
  app.selectLoops = paths => app.select(selectionOf(paths));
  // The IDs of the selected comments.
  app.selectedNotes = () => {
    const s = app.selection;
    return s && s.type === 'notes' ? s.ids : s && s.type === 'loops' && s.notes ? s.notes : [];
  };
  app.selectItems = (paths, notes) => app.select(selectionOf(paths, notes));
  app.selectNote = id => app.select(selectionOf([], [id]));
  app.toggleNote = id => {
    const notes = app.selectedNotes(), rest = notes.filter(one => one !== id);
    app.selectItems(app.selectedPaths(), rest.length < notes.length ? rest : notes.concat(id));
  };
  app.toggleLoop = path => {
    const key = path.join('/'), paths = app.selectedPaths(), rest = paths.filter(p => p.join('/') !== key);
    app.selectLoops(rest.length < paths.length ? rest : paths.concat([path]));
  };
  const severalSelected = () => !!app.selection && app.selection.type === 'loops';
  // The selected loops that have to be moved, copied or removed, as paths.
  const topPaths = () => M.topLoops(app.doc, app.selectedPaths());
  const lastOf = path => path[path.length - 1];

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
    if (!s || !s.path) return null;
    const chain = M.resolvePath(app.doc, s.path);
    const loop = chain[chain.length - 1];
    return { path: s.path, loop, body: M.bodyOf(app.doc, loop), root: s.path.length === 1 ? M.findRoot(app.doc, loop.id) : null, chain };
  };
  const selectedLoop = () => (app.selection && app.selection.type === 'loop' ? app.current() : null);

  // --------------------------------------------------------------- placing

  // Finds the place closest to a point where a box is free of other loops. The
  // box is given like the bounds of a loop, relative to the place. Loops take
  // the room they are drawn with, exits and all.
  function freePlace(doc, box, near) {
    const others = doc.roots.map(root => layout.drawnBounds(doc, root));
    const free = (x, y) => others.every(o =>
      x + box.left > o.right || x + box.right < o.left || y + box.top > o.bottom || y + box.bottom < o.top);
    // The steps follow the size of the box, which is small for things made
    // while zoomed in. Whole numbers keep files tidy where that is fine.
    const step = Math.min(40, Math.max(box.right - box.left, box.bottom - box.top) / 3), round = v => (step >= 20 ? Math.round(v) : v);
    for (let ring = 0; ring < 200; ring++) {
      for (let i = 0; i < (ring ? 16 : 1); i++) {
        const a = i * Math.PI / 8, x = near.x + ring * step * Math.cos(a), y = near.y + ring * step * Math.sin(a);
        if (free(x, y)) return { x: round(x), y: round(y) };
      }
    }
    return { x: near.x, y: near.y };
  }

  const freeSpot = (doc, loop, open, near, scale) =>
    Object.assign(freePlace(doc, layout.drawnBounds(doc, M.withScale({ x: 0, y: 0, open, loop }, scale)), near), { open, scale });

  // The scale of something new on the canvas, so that it looks the same size
  // on the screen at any zoom: 1 at the usual zoom of 1.
  // An empty canvas is always at zoom 1, so the first thing is the usual size.
  app.newScale = () => (Loops.canvas.empty() ? 1 : M.readScale(1 / Loops.canvas.view.z) || 1);

  // Gives every loop of a group a position. Those that have one keep it; the
  // others, which were sub-loops, find room next to them.
  app.spreadOut = (doc, items) => {
    const start = items.find(item => item.x !== undefined) || { x: 0, y: 0 };
    let group = { roots: items.filter(item => item.x !== undefined), prefabs: doc.prefabs };
    return items.map(item => {
      if (item.x !== undefined) return item;
      const placed = Object.assign({}, item, freeSpot(group, item.loop, item.open, start));
      group = { roots: group.roots.concat(placed), prefabs: doc.prefabs };
      return placed;
    });
  };

  /*
   * Where a pasted or new loop goes: in place of the selected line, at the end
   * of the selected loop, or onto the canvas near a point. `beside` puts it next
   * to the selected loop instead of into it. Nothing can go into several loops
   * at once, so next to them is the only place.
   */
  function targetFor(doc, beside) {
    if (severalSelected()) {
      const entries = topPaths().map(path => M.findLoop(doc, lastOf(path))), { parent, pos } = entries[entries.length - 1];
      if (parent !== null && entries.every(entry => entry.parent === parent)) return { target: { parent, index: pos + 1 }, parentPath: topPaths().pop().slice(0, -1) };
      return { near: entries.map(entry => M.findRoot(doc, entry.loop.id)).find(Boolean) || Loops.canvas.center() };
    }
    const here = app.current();
    if (!here) return { near: Loops.canvas.center() };
    // Nothing goes into a checkpoint, so next to it is the only place.
    if (M.isCheckpoint(here.loop)) beside = true;
    // A clicked line counts like a selected one, so that a loop pasted after
    // clicking a line goes there.
    const marked = app.markedLine(), line = !!marked;
    if ((beside && !line) || (line && marked.key === 'after')) {
      const path = line ? marked.path : here.path;
      if (path.length === 1) return { near: M.findRoot(doc, path[0]) };
      // The model moves this behind the whole branch, if there is one.
      const entry = M.findLoop(doc, lastOf(path));
      return { target: { parent: entry.parent, index: entry.pos + 1 }, parentPath: path.slice(0, -1) };
    }
    return { target: { parent: here.body.id, index: line ? 0 : here.body.kids.length }, parentPath: here.path };
  }

  app.SELF = 'A prefab cannot contain itself';

  // Places one or more loops, each given as { loop, open } and, if it has one,
  // a position. On the canvas, a group keeps its distances.
  // Comments in `notes` are added in the same step, already in their place.
  function place(doc, items, beside, notes) {
    const extra = notes || [], ids = extra.map(note => note.id), withNotes = next => M.addNotes(next, extra);
    if (!items.length) {
      if (!extra.length) return null;
      app.commit(withNotes(doc), selectionOf([], ids));
      return [];
    }
    const { target, near, parentPath } = targetFor(doc, beside), paths = items.map(({ loop }) => (parentPath || []).concat(loop.id));
    if (!target && items.some(({ loop }) => M.isCheckpoint(loop) && loop.kids.length)) { app.toast(M.CHECKPOINT_FREE + '. Select a loop or a line first.'); return null; }
    if (target && M.isCheckpoint(M.findBody(doc, target.parent)) && items.some(({ loop }) => M.isCheckpoint(loop))) { app.toast(M.EXIT_POINT + '. Select the exit itself to add one on it.'); return null; }
    if (target) {
      if (!items.every(({ loop }) => M.canInsert(doc, loop, target.parent))) { app.toast(app.SELF + '.'); return null; }
      app.commit(withNotes(M.insertGroup(doc, items.map(item => item.loop), target)), selectionOf(paths, ids));
      Loops.canvas.reveal(paths[0]);
      return paths;
    }
    if (items.length === 1) {
      const [{ loop, open, scale }] = items;
      app.commit(withNotes(M.insert(doc, loop, freeSpot(doc, loop, open, near, scale))), selectionOf(paths, ids));
    } else {
      const group = app.spreadOut(doc, items), all = group.map(item => layout.drawnBounds(doc, item));
      const box = { left: Math.min(...all.map(b => b.left)), right: Math.max(...all.map(b => b.right)), top: Math.min(...all.map(b => b.top)), bottom: Math.max(...all.map(b => b.bottom)) };
      const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2;
      const at = freePlace(doc, { left: box.left - x, right: box.right - x, top: box.top - y, bottom: box.bottom - y }, near);
      app.commit(withNotes(group.reduce((next, item) => M.insert(next, item.loop, { x: item.x + at.x - x, y: item.y + at.y - y, open: item.open }), doc)), selectionOf(paths, ids));
    }
    paths.forEach(path => Loops.canvas.reveal(path));
    return paths;
  }

  // ---------------------------------------------------------------- adding

  app.addFree = (open, at) => {
    // Lines are always the usual size; circles suit the view.
    const loop = M.createLoop(), scale = open ? 1 : app.newScale();
    const target = at ? { x: at.x, y: at.y, open, scale } : freeSpot(app.doc, loop, open, Loops.canvas.center(), scale);
    app.commit(M.insert(app.doc, loop, target), { type: 'loop', path: [loop.id] });
    Loops.canvas.reveal([loop.id]);
    Loops.editor.open(app.selection);
  };

  // Adds a comment, centered at a point, or else near the middle of the view
  // where it covers no loop, and opens it for typing.
  app.addNote = at => {
    const scale = app.newScale(), note = M.withScale(M.createNote({ w: M.NOTE_SIZE.w * scale, h: M.NOTE_SIZE.h * scale }), scale), half = { w: note.w / 2, h: note.h / 2 };
    const center = at || freePlace(app.doc, { left: -half.w, right: half.w, top: -half.h, bottom: half.h }, Loops.canvas.center());
    note.x = center.x - half.w;
    note.y = center.y - half.h;
    app.commit(M.addNotes(app.doc, [note]), selectionOf([], [note.id]));
    Loops.noteEditor.open(note.id);
  };

  // Comments that are pasted or duplicated land a little away from where they
  // were copied, so that the copies do not hide the originals. Pasted into a
  // view that has moved on, they go to its middle.
  function landNotes(doc, notes, shift) {
    if (!notes.length) return notes;
    const left = Math.min(...notes.map(n => n.x)), top = Math.min(...notes.map(n => n.y));
    const right = Math.max(...notes.map(n => n.x + n.w)), bottom = Math.max(...notes.map(n => n.y + n.h));
    const view = Loops.canvas.view, size = Loops.canvas.size(), half = { w: size.w / 2 / view.z, h: size.h / 2 / view.z };
    const seen = left < view.x + half.w && right > view.x - half.w && top < view.y + half.h && bottom > view.y - half.h;
    let dx = seen ? 0 : view.x - (left + right) / 2, dy = seen ? 0 : view.y - (top + bottom) / 2;
    const taken = new Set(M.notesOf(doc).map(n => Math.round(n.x) + ',' + Math.round(n.y)));
    while (shift && notes.some(n => taken.has(Math.round(n.x + dx) + ',' + Math.round(n.y + dy)))) { dx += 24; dy += 24; }
    return notes.map(n => Object.assign({}, n, { x: n.x + dx, y: n.y + dy }));
  }

  // Adds an empty sub-loop and asks for its name. Afterwards the parent is
  // selected again, so that several can be added in a row.
  app.addSub = () => {
    if (!app.current()) return;
    const before = app.selection, after = before.type === 'loop' ? before : null;
    const { parentPath } = targetFor(app.doc), loop = M.createLoop();
    // On an exit, a new loop goes where loops sit on any line: above it when
    // it runs across the screen, left of it when it runs up or down.
    if (parentPath && M.isExit(app.doc, lastOf(parentPath))) loop.inside = screenInside(parentPath);
    if (place(app.doc, [{ loop }])) Loops.editor.open(app.selection, after);
  };

  // Whether a loop on the line at this path has to be inside to sit above it,
  // or left of it, as seen on the screen. An exit has its outside away from the
  // line it leaves, which can be either.
  function screenInside(path) {
    const rec = Loops.canvas.scene && Loops.canvas.scene.byKey.get(path.join('/'));
    if (!rec || !rec.flat) return false;
    const { t, o } = rec.rim.at(0), up = Math.abs(t[0]) > 0.5 ? [0, -1] : [-1, 0];
    return o[0] * up[0] + o[1] * up[1] < 0;
  }

  // Adds a checkpoint and asks for its name: at the selected or marked line,
  // behind the selected sub-loop or checkpoint, at the end of the selected
  // free-standing loop, or on its own with nothing selected.
  app.addCheckpoint = () => {
    const here = app.current();
    if (severalSelected()) { app.toast('Select one loop or line first, or drag the checkpoint onto a line.'); return; }
    const before = app.selection;
    // On a selected exit it goes at its end, as on a line on the canvas.
    const into = !here || here.root || M.isExit(app.doc, here.loop.id);
    if (place(app.doc, [{ loop: M.createCheckpoint(), scale: app.newScale() }], !into)) Loops.editor.open(app.selection, before && before.type === 'loop' ? before : null);
  };

  // Adds an exit line to the selected checkpoint: a way that leaves here and
  // ends elsewhere, such as losing. It is selected with its first line marked,
  // ready to be labeled.
  app.addExit = () => {
    const here = selectedLoop();
    if (!here || !M.isCheckpoint(here.loop)) { app.toast('Select a checkpoint first, or drag a line onto one.'); return; }
    if (M.isAlone(app.doc, here.loop)) { app.toast(M.ALONE_EXIT + '.'); return; }
    const exit = M.createLoop(), path = here.path.concat(exit.id);
    app.commit(M.insert(app.doc, exit, { parent: here.loop.id }), { type: 'loop', path, line: { path, key: 'lead' } });
    Loops.canvas.reveal(path);
    Loops.editor.open({ type: 'line', path, key: 'lead' }, app.selection);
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
    if (M.isCheckpoint(here.loop)) { app.toast('A checkpoint cannot be part of a branch.'); return; }
    if (M.isExit(app.doc, here.loop.id)) { app.toast('An exit cannot be part of a branch. Add another exit to the checkpoint instead.'); return; }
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
    if (body && !M.isCheckpoint(body)) app.commit(M.setBody(app.doc, body.id, { anyOrder: !body.anyOrder }));
  };

  app.placePrefab = id => {
    place(app.doc, [{ loop: M.createPlacement(id), open: M.findPrefab(app.doc, id).open }]);
  };

  // ------------------------------------------------------------- clipboard

  app.copy = () => {
    const paths = topPaths(), notes = app.selectedNotes();
    if (!paths.length && !notes.length) return null;
    app.clip = M.copyGroup(app.doc, paths.map(lastOf), notes);
    app.pasted = paths.length === 1 ? lastOf(paths[0]) : null;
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
    const { doc, items, loop, notes } = M.unpackClip(app.doc, source);
    if (place(doc, items, !!here && here.loop.id === app.pasted, landNotes(doc, notes, true))) app.pasted = items.length === 1 ? loop.id : null;
  };

  app.duplicate = () => {
    const paths = topPaths(), ids = app.selectedNotes();
    if (!paths.length && !ids.length) return;
    const { doc, items, notes } = M.unpackClip(app.doc, M.copyGroup(app.doc, paths.map(lastOf), ids));
    place(doc, items, true, landNotes(doc, notes, true));
  };

  // --------------------------------------------------------------- editing

  /*
   * The checkpoint that goes when the marked stretch of the selected loop's
   * line is removed, or null. A stretch runs from one point to the next, so
   * removing it joins them: the checkpoint where it begins goes, with its label
   * and color, which are the stretch's; if only the one where it ends is a
   * checkpoint, that one goes. One without exits is preferred. Returns the
   * checkpoint and the line's path.
   */
  app.stretchGone = () => {
    const s = app.selection;
    if (!s || s.type !== 'loop' || !s.line) return null;
    const { path, key } = s.line, linePath = key === 'lead' ? path : path.slice(0, -1);
    const chain = linePath.length && M.resolvePath(app.doc, linePath);
    if (!chain) return null;
    const points = M.pointsOf(M.bodyOf(app.doc, chain[chain.length - 1]).kids);
    const at = key === 'lead' ? -1 : points.findIndex(point => point.loops.some(k => k.id === lastOf(path)));
    const dot = point => (point && M.isCheckpoint(point.loops[0]) ? point.loops[0] : null);
    const first = at >= 0 ? dot(points[at]) : null, next = dot(points[at + 1]);
    const loop = first && !(first.kids.length && next && !next.kids.length) ? first : next;
    return loop ? { loop, path: linePath } : null;
  };

  app.remove = () => {
    const s = app.selection;
    if (!s) return;
    if (s.type === 'prefab') { app.deletePrefab(s.id); return; }
    // With a stretch of its line marked, that stretch goes, not the loop.
    const stretch = app.stretchGone();
    if (stretch) {
      app.commit(M.remove(app.doc, stretch.loop.id), { type: 'loop', path: stretch.path });
      if (stretch.loop.kids.length) app.toast('The stretch was removed with the exits of its checkpoint. Undo brings them back (Ctrl+Z).');
      return;
    }
    if (s.type === 'line') { app.commit(app.withLabel(app.doc, s, '')); return; }
    if (s.type === 'notes') { app.commit(M.removeNotes(app.doc, s.ids), null); return; }
    if (severalSelected()) {
      // If they all have the same parent, it is selected next, like for one loop.
      const paths = topPaths(), above = paths[0].slice(0, -1), together = paths.every(path => path.slice(0, -1).join('/') === above.join('/'));
      app.commit(M.removeNotes(M.removeGroup(app.doc, paths.map(lastOf)), app.selectedNotes()), together && above.length ? { type: 'loop', path: above } : null);
      return;
    }
    const gone = app.current().loop, exits = M.isCheckpoint(gone) ? gone.kids.length : 0;
    app.commit(M.remove(app.doc, gone.id), s.path.length > 1 ? { type: 'loop', path: s.path.slice(0, -1) } : null);
    // Exits go with their checkpoint, like sub-loops with their loop.
    if (exits) app.toast('The checkpoint was removed with ' + (exits === 1 ? 'its exit' : 'its ' + exits + ' exits') + '. Undo brings them back (Ctrl+Z).');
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

  app.selectedBodies = () => app.selectedPaths().map(path => M.bodyOf(app.doc, M.resolvePath(app.doc, path).pop()));

  /*
   * The stretch of an open line that a color goes to: on a line with
   * checkpoints, the marked stretch reaches from the checkpoint before it, or
   * the start, to the next one. Returns { body, point } with the line's body
   * and that checkpoint, null for the start, or null without such a stretch.
   */
  app.stretch = () => {
    const marked = app.markedLine();
    if (!marked) return null;
    // A line's first stretch is labeled by the line itself, the others by the
    // loop before them.
    const path = marked.key === 'lead' ? marked.path : marked.path.slice(0, -1);
    if (!path.length || !M.isLine(app.doc, path)) return null;
    const chain = M.resolvePath(app.doc, path), body = chain && M.bodyOf(app.doc, chain[chain.length - 1]);
    if (!body) return null;
    const kids = body.kids;
    if (!kids.some(M.isCheckpoint)) return null;
    let point = null;
    if (marked.key === 'after') {
      for (let i = kids.findIndex(k => k.id === lastOf(marked.path)); i >= 0 && !point; i--) if (M.isCheckpoint(kids[i])) point = kids[i];
    }
    return { body, point };
  };
  // The color that the stretch shows: its own, or its line's.
  app.stretchColor = stretch => {
    const own = M.ownStretchColor(stretch.body, stretch.point);
    return own === undefined ? stretch.body.color || '' : own;
  };

  // `fill` holds any of color, pattern and gradient. All selected loops change
  // in one step of undo. Checkpoints take only the color, and so does a marked
  // stretch of a line with checkpoints, which takes it for itself alone.
  // Comments take only the color.
  app.setFill = fill => {
    const s = app.selection, here = selectedLoop(), notes = app.selectedNotes();
    const noteFill = doc => ('color' in fill ? M.setNotes(doc, notes, { color: fill.color }) : doc);
    const stretch = app.stretch();
    if (stretch) { if ('color' in fill) app.commit(M.setStretchColor(app.doc, stretch.body.id, stretch.point && stretch.point.id, fill.color)); return; }
    if (s && s.type === 'prefab') app.commit(M.setBody(app.doc, s.id, fill));
    else if (s && s.type === 'notes') app.commit(noteFill(app.doc));
    // Setting the same fill twice changes nothing, so loops that share a body
    // need no special care.
    else if (severalSelected()) app.commit(noteFill(app.selectedBodies().reduce((doc, body) => M.setBody(doc, body.id, fill), app.doc)));
    else if (here) app.commit(M.setBody(app.doc, here.body.id, fill));
  };
  app.setColor = color => app.setFill({ color });

  // The selected open line: one on the canvas or an exit.
  const selectedLine = () => {
    const here = selectedLoop();
    return here && !severalSelected() && ((here.root && here.root.open) || M.isExit(app.doc, here.loop.id)) ? here : null;
  };
  /*
   * What a direction applies to: the checkpoint where the marked stretch of a
   * line begins, so that the line turns there, a selected checkpoint on a
   * line, or else the selected line as a whole. `way` is the way it runs now,
   * '' for the usual way of an exit.
   */
  app.turning = () => {
    const here = selectedLoop();
    if (!here || severalSelected()) return null;
    const onLine = here.path.length > 1 && M.isLine(app.doc, here.path.slice(0, -1));
    if (M.isCheckpoint(here.loop)) return onLine ? { point: here.loop, line: here.path.slice(0, -1) } : null;
    const line = selectedLine();
    if (!line) return null;
    const marked = app.markedLine(), kids = here.body.kids;
    let point = null;
    if (marked && marked.key === 'after' && marked.path.length === here.path.length + 1) {
      const last = kids.findIndex(k => k.id === marked.path[marked.path.length - 1]);
      for (let i = last; i >= 0 && !point; i--) if (M.isCheckpoint(kids[i])) point = kids[i];
    }
    return point ? { point, line: here.path } : { whole: here };
  };
  app.canTurn = () => !!app.turning();

  // The way that the stretch after a checkpoint runs: the last turn before it,
  // or the way of its line.
  app.wayAt = turn => {
    if (turn.whole) return turn.whole.loop.dir || (turn.whole.root ? 'right' : '');
    const chain = M.resolvePath(app.doc, turn.line), line = chain[chain.length - 1], kids = M.bodyOf(app.doc, line).kids;
    let way = line.dir || (turn.line.length === 1 ? 'right' : '');
    for (const kid of kids) {
      if (M.isCheckpoint(kid) && kid.dir) way = kid.dir;
      if (kid.id === turn.point.id) break;
    }
    return way;
  };

  // Lets the selected line, or its marked stretch from the checkpoint where it
  // begins, run another way. Choosing the way a turn or an exit already has
  // gives back the usual way.
  app.setDirection = dir => {
    const turn = app.turning();
    if (!turn) { app.toast('Select a line, a stretch of it or a checkpoint on it to turn it.'); return; }
    if (turn.point) {
      app.commit(M.setDirection(app.doc, turn.point.id, turn.point.dir === dir ? '' : dir));
      return;
    }
    const here = turn.whole, exit = !here.root;
    app.commit(M.setDirection(app.doc, here.loop.id, exit && here.loop.dir === dir ? '' : dir === 'right' && !exit ? '' : dir));
  };

  // Lets the line go on past the selected checkpoint at its end, or end there.
  app.toggleThrough = () => {
    const here = selectedLoop();
    if (here && M.endsLine(app.doc, here.path)) app.commit(M.setThrough(app.doc, here.loop.id, !here.loop.through));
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
    if (M.isCheckpoint(here.loop)) { app.toast('A checkpoint cannot be a prefab. Save the loop it is on instead.'); return; }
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
    // From several loops, the way goes on from the one selected last.
    if (severalSelected()) app.selectLoop(app.selection.paths[app.selection.paths.length - 1]);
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
