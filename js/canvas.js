/*
 * The drawing area: the view with zoom and pan, the animation loop, and
 * everything the pointer does. Dragging never changes the document. Each step
 * shows a preview made from the document as it was when the drag began, and
 * only dropping commits it, so a drag is always a single undo step.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const M = Loops.model, app = Loops.app, layout = Loops.layout, { clamp } = layout;
  const { Renderer, hasRoom } = Loops.render;
  const svg = document.getElementById('canvas');

  // How long a dragged loop rests on another one before it is nested there, so
  // that passing over loops does not pull it in.
  const DWELL = 350;
  // The height that the selection bar takes up at the bottom, in pixels.
  const BAR = 70;
  const MIN_ZOOM = 0.03;
  // Double precision keeps positions exact to a fraction of a pixel up to
  // here, which is more than twenty levels of nesting.
  const MAX_ZOOM = 1e11;
  // Loops smaller than this many pixels are too small to see whether they are
  // selected, so a marquee or lasso leaves them out.
  const CATCH = 4;
  // On a Mac, pressing the button with Ctrl opens the context menu.
  const lassoKey = /Mac|iP/.test(navigator.platform) ? 'metaKey' : 'ctrlKey';

  const renderer = new Renderer(svg), motion = new layout.Motion();
  const canvas = Loops.canvas = { view: { x: 0, y: 0, z: 1 }, scene: null };

  let request = 0, lastTime = 0, flight = null, press = null, drag = null, area = null, hover = null, spaceDown = false;
  // A comment being moved or resized, see beginNoteDrag().
  let noteDrag = null;

  canvas.size = () => ({ w: svg.clientWidth || 1, h: svg.clientHeight || 1 });
  // The app moves the focus here after most actions. Only focus that arrives
  // with the Tab key gets a visible ring.
  canvas.focus = () => {
    svg.classList.add('quiet');
    svg.focus({ preventScroll: true });
  };
  svg.addEventListener('blur', () => svg.classList.remove('quiet'));
  canvas.center = () => ({ x: canvas.view.x, y: canvas.view.y });
  canvas.empty = () => !app.doc.roots.length && !M.notesOf(app.doc).length;
  canvas.kick = () => { if (!request) request = requestAnimationFrame(frame); };
  Object.defineProperty(canvas, 'dragging', { get: () => !!drag || !!area || !!noteDrag });

  // ----------------------------------------------------------------- frame

  function frame(time) {
    request = 0;
    const dt = lastTime ? (time - lastTime) / 1000 : 1 / 60;
    fly(time);
    // An empty canvas has no zoom: with nothing on it to compare with, a zoom
    // would only make the first thing put on it larger or smaller than usual.
    if (canvas.empty() && canvas.view.z !== 1) {
      flight = null;
      canvas.view = { x: canvas.view.x, y: canvas.view.y, z: 1 };
    }
    if (drag) steer(time);
    draw(dt);
    const busy = canvas.scene.moving || flight || (drag && drag.over);
    // After a pause, the next movement must not jump by the time that passed.
    lastTime = busy ? time : 0;
    if (busy) canvas.kick();
  }

  function draw(dt) {
    const size = canvas.size(), s = app.selection, here = app.current();
    const nested = drag && (drag.parentPath || drag.zone);
    const scene = canvas.scene = layout.buildScene(app.shown, canvas.view, size, motion, {
      dt, held: nested ? drag.ids : null, steady: drag && !nested ? drag.ids : null
    });
    const chosen = drag ? [] : area ? caught() : app.selectedPaths();
    const notes = drag ? [] : area ? caughtNotes() : app.selectedNotes();
    const line = s && s.type === 'line' ? s : s && s.type === 'loop' && s.line;
    const showHover = !drag && !press && !area && hover;
    renderer.draw(scene, size, {
      selected: new Set(chosen.map(p => p.join('/'))),
      notes: new Set(notes),
      // The handle that resizes a comment, while one alone is selected.
      handles: !area && !noteDrag && notes.length === 1 && !chosen.length,
      editingNote: Loops.noteEditor.key,
      hoverNote: showHover && hover.note ? hover.note : null,
      area: area && area.points.length > 1 ? outline() : null,
      line: line && !drag ? line.path.join('/') + ':' + line.key : null,
      hover: showHover && hover.stretch ? hover.stretch.id : null,
      // What a click would select, unless the click edits a label.
      hoverLoop: showHover && hover.rec && !hover.label ? hover.rec.key : null,
      linked: drag || area ? null : s && s.type === 'prefab' ? s.id : s && s.type === 'loop' && here.loop.prefab,
      target: drag ? (drag.over || (drag.parentPath && !drag.zone && drag.parentPath.join('/'))) : null,
      editing: Loops.editor.key,
      ghost: drag && (nested || drag.blocked) ? {
        at: drag.at, r: drag.r, label: drag.group ? drag.ids.size + ' loops' : drag.body.label, color: drag.group ? '' : drag.body.color, blocked: drag.blocked ? drag.reason || app.SELF : ''
      } : null
    });
    Loops.editor.position(scene);
    Loops.noteEditor.position(scene);
  }

  // ------------------------------------------------------------------ view

  const smooth = t => t * t * (3 - 2 * t);

  function fly(time) {
    if (!flight) return;
    if (flight.start === undefined) flight.start = time;
    const { from, to } = flight, t = motion.calm.matches ? 1 : Math.min(1, (time - flight.start) / 450);
    if (t === 1) { canvas.view = to; flight = null; return; }
    const z = from.z * Math.pow(to.z / from.z, smooth(t));
    // Zooming around the one point that has the same place on screen before
    // and after keeps the goal in sight, even across a huge change of scale.
    const share = Math.abs(to.z / from.z - 1) < 1e-3 ? smooth(t) : (to.z / z) * (z - from.z) / (to.z - from.z);
    canvas.view = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z };
  }

  function flyTo(view) {
    flight = { from: canvas.view, to: { x: view.x, y: view.y, z: clamp(view.z, MIN_ZOOM, MAX_ZOOM) } };
    canvas.kick();
  }

  function zoomAt(at, factor) {
    flight = null;
    const size = canvas.size(), before = layout.toWorld(canvas.view, size, at), z = clamp(canvas.view.z * factor, MIN_ZOOM, MAX_ZOOM);
    canvas.view = { x: before[0] - (at[0] - size.w / 2) / z, y: before[1] - (at[1] - size.h / 2) / z, z };
    canvas.kick();
  }

  canvas.zoom = factor => {
    const base = flight ? flight.to : canvas.view;
    flyTo({ x: base.x, y: base.y, z: base.z * factor });
  };

  function viewOfAll(doc) {
    const notes = M.notesOf(doc).map(n => ({ left: n.x - 20, right: n.x + n.w + 20, top: n.y - 20, bottom: n.y + n.h + 20 }));
    if (!doc.roots.length && !notes.length) return { x: 0, y: 0, z: 1 };
    const size = canvas.size(), all = doc.roots.map(root => layout.drawnBounds(doc, root)).concat(notes);
    const left = Math.min(...all.map(b => b.left)), right = Math.max(...all.map(b => b.right));
    const top = Math.min(...all.map(b => b.top)), bottom = Math.max(...all.map(b => b.bottom));
    const z = Math.min(size.w / (right - left + 60), (size.h - BAR) / (bottom - top + 60), 1.6);
    return { x: (left + right) / 2, y: (top + bottom) / 2 + BAR / 2 / z, z };
  }

  // A checkpoint is shown with the loop whose line it is on, since a dot alone
  // says nothing.
  function framed(path) {
    const chain = M.resolvePath(app.doc, path);
    return chain && path.length > 1 && M.isCheckpoint(chain[chain.length - 1]) ? path.slice(0, -1) : path;
  }

  function viewOf(path) {
    path = framed(path);
    const size = canvas.size(), spot = layout.spotOf(app.doc, path);
    // A line's radius stands for its scale, and its length grows with it.
    if (spot.flat) return { x: spot.x, y: spot.y - 60, z: Math.min(size.w / (Math.max(layout.LINE, spot.L / spot.r * layout.LINE_SCALE) + 80), size.h / 360) };
    return { x: spot.x, y: spot.y, z: Math.min(size.w, size.h) / (spot.r * 4.6) };
  }

  canvas.fitAll = () => flyTo(viewOfAll(app.doc));
  canvas.fitSelection = () => {
    const several = app.selectedPaths();
    if (several.length > 1) {
      // Fit the box around all of them, with some room for their sub-loops.
      const size = canvas.size(), spots = several.map(path => layout.spotOf(app.doc, path));
      // A line's radius stands for its scale.
      const reach = (spot, axis) => (spot.flat ? (axis === 'x' ? spot.L / 2 : spot.r) : spot.r) * 1.2;
      const low = axis => Math.min(...spots.map(spot => spot[axis] - reach(spot, axis))), high = axis => Math.max(...spots.map(spot => spot[axis] + reach(spot, axis)));
      const z = Math.min(size.w / (high('x') - low('x')), (size.h - BAR) / (high('y') - low('y'))) * 0.85;
      flyTo({ x: (low('x') + high('x')) / 2, y: (low('y') + high('y')) / 2 + BAR / 2 / z, z });
    } else if (app.selection && app.selection.path) flyTo(viewOf(app.selection.path)); else canvas.fitAll();
  };

  // Jumps to a view without animation, for a newly opened workspace.
  canvas.reset = view => {
    flight = null;
    motion.settle();
    canvas.view = view ? { x: view.x, y: view.y, z: clamp(view.z, MIN_ZOOM, MAX_ZOOM) } : viewOfAll(app.doc);
    canvas.kick();
  };

  // Moves the view only if a loop is out of sight or too small to make out, and
  // then no further than needed, so that its surroundings stay visible.
  canvas.reveal = path => {
    const size = canvas.size(), view = flight ? flight.to : canvas.view;
    // A checkpoint in sight needs nothing, even where its line runs off the
    // screen, and one out of sight is brought in at the same zoom.
    if (path.length > 1 && path !== framed(path)) {
      const dot = layout.spotOf(app.doc, path);
      if (!dot) return;
      const [x, y] = layout.toScreen(view, size, dot.x, dot.y);
      if (dot.r * view.z >= 2) {
        if (!(x > 0 && x < size.w && y > 20 && y < size.h - BAR)) flyTo({ x: dot.x, y: dot.y, z: view.z });
        return;
      }
    }
    path = framed(path);
    const spot = layout.spotOf(app.doc, path);
    if (!spot) return;
    const [x, y] = layout.toScreen(view, size, spot.x, spot.y), r = spot.r * view.z;
    const half = spot.flat ? spot.L / 2 * view.z : Math.min(r, size.w / 2);
    const inside = x - half > -2 && x + half < size.w + 2 && y > 20 && y < size.h - BAR;
    if (r < 5) flyTo({ x: spot.x, y: spot.y, z: 20 / spot.r });
    else if (!inside) {
      if (path.length === 1) flyTo(viewOfAll(app.doc)); else flyTo({ x: spot.x, y: spot.y, z: view.z });
    }
  };

  // --------------------------------------------------------------- hitting

  const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

  // How many pixels from a line a click still counts as on it, at every zoom.
  // The lines themselves are at most a little over two pixels wide.
  const REACH = 8;
  // A label or a name wins over a line, unless the line is this close.
  const SHARP = 3;
  // How much closer than the rim of a loop the line of one of its sub-loops has
  // to be to win.
  const RIM = 1.5;

  // The stretch of line at a point near the rim of a loop. Stretches stop short
  // of the feet of sub-loops, where the line still runs along the rim for a
  // while, so a point there counts for the closest stretch next to it.
  function stretchAt(rec, p) {
    if (!hasRoom(rec) || layout.distanceToRim(rec, p) > REACH) return null;
    const T = 2 * Math.PI * rec.r;
    const q = rec.flat ? layout.lineCoords(rec, p).x + rec.rim.L / 2
      : (((rec.rim.turn * (Math.atan2(p[1] - rec.C[1], p[0] - rec.C[0]) - rec.rim.a0)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * rec.r;
    // The line where a circle closes runs past the end of its rim.
    const away = s => Math.min(...(rec.flat ? [q] : [q, q + T, q - T]).map(at => (at < s.a ? s.a - at : at > s.b ? at - s.b : 0)));
    let best = null, gap = 0.3 * rec.r;
    rec.stretches.forEach(s => {
      const d = away(s);
      if (d <= gap) { gap = d; best = s; }
    });
    return best;
  }

  // Whether a point is on the area of a loop outside its circle, which reaches up
  // to the crossings at its sub-loops. The second look, a little closer to the
  // center, includes the line around the area.
  function onFoot(rec, p) {
    const d = distance(p, rec.C);
    if (rec.flat || !rec.fill || !d || d > rec.r * 2.5) return false;
    const within = q => rec.fill.reduce((is, a, i) => {
      const b = rec.fill[(i + 1) % rec.fill.length];
      return (a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) ? !is : is;
    }, false);
    return within(p) || within([0, 1].map(i => p[i] + (rec.C[i] - p[i]) * Math.min(1, 4 / d)));
  }

  /*
   * What is under a point:
   *   { rec }                  a loop: its inside, its area or its line
   *   { rec, stretch }         the line of a loop, on a stretch that can carry a
   *                            label; a click selects the loop all the same
   *   { rec, stretch, label }  the label of a stretch, or its "+ label"
   *   null
   * Free-standing loops drawn later lie on top.
   */
  //   { note, edge }           a comment, which lies below all loops; `edge`
  //                            is 'e', 's' or 'se' near the right or lower
  //                            edge of a selected one, which resizes it
  const hitTest = p => hitLoop(p) || hitNote(p);

  // How many pixels around the edge of a selected comment grab it to resize.
  const EDGE = 6;

  function hitNote(p) {
    const notes = (canvas.scene && canvas.scene.notes) || [], chosen = app.selectedNotes();
    for (let i = notes.length - 1; i >= 0; i--) {
      const { key, x, y, w, h } = notes[i], sizable = chosen.includes(key) && !app.selectedPaths().length;
      const reach = sizable ? EDGE : 0;
      if (p[0] < x || p[1] < y || p[0] > x + w + reach || p[1] > y + h + reach) continue;
      if (!sizable) return { note: key, edge: null };
      // The corner handle is larger than the edges, so that it is easy to hit.
      const right = p[0] > x + w - EDGE, bottom = p[1] > y + h - EDGE, corner = p[0] > x + w - 14 && p[1] > y + h - 14;
      return { note: key, edge: corner || (right && bottom) ? 'se' : right ? 'e' : bottom ? 's' : null };
    }
    return null;
  }

  function hitLoop(p) {
    const scene = canvas.scene;
    if (!scene) return null;
    const box = renderer.boxes.find(b => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h);
    for (let i = scene.roots.length - 1; i >= 0; i--) {
      const { id, loops } = scene.roots[i];
      let inside = null, line = null, gap = Infinity;
      loops.forEach(rec => {
        // Tiny loops are hard to hit, so their inside reaches a little further.
        if (!rec.flat && distance(p, rec.C) < Math.max(rec.r + 3, REACH) && (!inside || rec.r < inside.r)) inside = rec;
      });
      loops.forEach(rec => {
        // Inside a small loop, the parent's line close by must not win.
        if (inside && inside !== rec && inside.r < rec.r) return;
        // Where the line of a sub-loop still runs along the rim of its parent,
        // the rim wins: a little extra distance keeps it from winning there.
        const d = Math.min(layout.distanceToLine(rec, p), layout.distanceToRim(rec, p) - RIM);
        // Of two lines equally close, the one drawn later lies on top, unless it
        // is a sub-loop of the other.
        const better = line && rec.path.length > line.path.length ? d < gap : d <= gap;
        if (d <= REACH && better) { gap = d; line = rec; }
      });
      const owner = box && (box.rec || box.stretch.rec);
      if (owner && owner.path[0] === id && (!inside || inside === owner || box.stretch) && !(line && gap <= SHARP)) {
        return box.stretch ? { rec: owner, stretch: box.stretch, label: true } : { rec: owner };
      }
      if (line) {
        const stretch = stretchAt(line, p);
        return stretch ? { rec: line, stretch } : { rec: line };
      }
      if (inside) return { rec: inside };
      const foot = loops.find(rec => onFoot(rec, p));
      if (foot) return { rec: foot };
    }
    return null;
  }
  canvas.hitTest = hitTest;

  const pointOf = event => {
    const box = svg.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const lineOf = s => ({ type: 'line', path: s.path, key: s.key });

  // A click on a line selects its loop and marks the stretch, so that Enter or
  // a double click labels it. A click on a label edits it, as before.
  function clickOn(hit) {
    if (hit && hit.note) {
      app.selectNote(hit.note);
    } else if (hit && hit.label) {
      app.select(lineOf(hit.stretch));
      Loops.editor.open(app.selection);
    } else if (hit && hit.stretch) {
      app.select({ type: 'loop', path: hit.rec.path, line: { path: hit.stretch.path, key: hit.stretch.key } });
    } else app.selectLoop(hit && hit.rec.path);
  }

  // ---------------------------------------------------- marquee and lasso

  // Selecting loops by drawing around them: { kind, points, base }, with the
  // points on screen and the paths that were selected before.
  function outline() {
    const first = area.points[0], last = area.points[area.points.length - 1];
    return area.kind === 'lasso' ? area.points : [first, [last[0], first[1]], last, [first[0], last[1]]];
  }

  // Both add to what is selected, like a click with the same key.
  function caught() {
    // A checkpoint is a solid dot, which is easy to see even when it is small.
    const shape = outline(), found = canvas.scene.loops.filter(rec => (rec.point ? 2 * rec.r : rec.r) >= CATCH && layout.encloses(shape, rec));
    return area.base.concat(found.map(rec => rec.path));
  }

  // The comments that lie completely inside the outline.
  function caughtNotes() {
    const shape = outline(), within = q => shape.reduce((is, a, i) => {
      const b = shape[(i + 1) % shape.length];
      return (a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) ? !is : is;
    }, false);
    const found = canvas.scene.notes.filter(({ x, y, w, h }) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].every(within));
    return [...new Set(area.baseNotes.concat(found.map(one => one.key)))];
  }

  /*
   * Moving or resizing comments. Like a drag of loops, it shows a preview made
   * from the document as it was at the start, and dropping commits it.
   *   base     the document at the start, with a new comment already in it
   *   start    the pointer then, on the canvas
   *   ids      the comments that move: the one at the pointer, and the others
   *            that are selected with it
   *   roots    free-standing loops selected with them, which move along
   *   edge     'e', 's' or 'se' when resizing the comment `ids[0]`
   *   fresh    a comment dragged from the library, not in the document yet
   */
  function beginNoteDrag(id, edge, event, fresh) {
    const base = fresh ? M.addNotes(app.doc, [fresh]) : app.doc, chosen = app.selectedNotes().includes(id);
    const roots = chosen && !edge ? M.topLoops(app.doc, app.selectedPaths()).filter(path => path.length === 1).map(path => path[0]) : [];
    flight = null;
    noteDrag = {
      base, start: layout.toWorld(canvas.view, canvas.size(), fresh ? pointOf(event) : press.start),
      ids: fresh ? [fresh.id] : chosen && !edge ? app.selectedNotes() : [id], roots, edge, fresh: !!fresh, chosen, zone: null
    };
    svg.classList.add('grab');
    moveNotes(event);
  }

  function moveNotes(event) {
    const { base, start, ids, roots, edge } = noteDrag, w = layout.toWorld(canvas.view, canvas.size(), pointOf(event));
    const dx = w[0] - start[0], dy = w[1] - start[1];
    noteDrag.zone = zoneAt([event.clientX, event.clientY]);
    if (edge) {
      const note = M.findNote(base, ids[0]);
      app.preview = M.setNote(base, note.id, { w: edge === 's' ? note.w : note.w + dx, h: edge === 'e' ? note.h : note.h + dy });
    } else {
      app.preview = roots.reduce((doc, id) => {
        const root = M.findRoot(doc, id);
        return M.setRoot(doc, id, { x: root.x + dx, y: root.y + dy });
      }, M.moveNotes(base, ids, dx, dy));
    }
    canvas.kick();
  }

  // Comments dropped outside the canvas stay where they were, and a new one
  // is not added. Prefabs hold loops only, so the library takes no comment.
  // One that was not selected is selected after it moved; a selection that
  // moved stays as it was.
  function dropNotes() {
    const { ids, fresh, chosen, zone } = noteDrag, done = app.preview;
    endNoteDrag();
    if (zone) {
      if (zone === 'library' && !fresh) app.toast('A comment cannot be part of a prefab. Prefabs hold loops only.');
      app.changed();
      return;
    }
    app.commit(done || app.doc, chosen ? app.selection : { type: 'notes', ids: [ids[0]] });
    if (fresh) Loops.noteEditor.open(ids[0]);
  }

  function endNoteDrag() {
    noteDrag = null;
    app.preview = null;
    svg.classList.remove('grab');
    canvas.kick();
  }

  // -------------------------------------------------------------- dragging

  /*
   * A drag in progress:
   *   base         the document when the drag began
   *   loop, body   what is dragged; `fresh` when it is not in `base` yet
   *   parentPath   the loop on screen that it is nested in right now, or null
   *                when it is free-standing
   *   spot         its place there: { index, inside } for a point of its own,
   *                where index counts the other points, or { pair, at } for
   *                the free side opposite a sub-loop; `at` is where the
   *                pointer was when the two were paired
   *   over, since  a loop that the pointer rests on, but is not nested in yet
   *   zone         'library' or 'outside' when the pointer left the canvas
   *   ids          the IDs of everything that moves: the loop, and the others
   *                that are selected with it
   *   chosen       the selected paths, to select the same loops afterwards
   *   group        only for several loops, see beginGroup()
   */
  function beginDrag(loop, path, event, open) {
    const chosen = path && app.selectedPaths().some(p => p.join('/') === path.join('/')) ? app.selectedPaths() : null;
    const top = chosen ? M.topLoops(app.doc, chosen) : [], ids = new Set(top.map(p => p[p.length - 1]));
    if (chosen) {
      // Dragging a sub-loop of a selected loop drags that loop.
      path = path.slice(0, path.findIndex(id => ids.has(id)) + 1);
      loop = M.findLoop(app.doc, path[path.length - 1]).loop;
    }
    const entry = path && M.findLoop(app.doc, loop.id), root = path && M.findRoot(app.doc, loop.id);
    const rec = path && canvas.scene.byKey.get(path.join('/'));
    flight = null;
    drag = {
      base: app.doc, loop, body: M.bodyOf(app.doc, loop), fresh: !path, from: path,
      open: !!open || M.opensFree(app.doc, loop), grab: [0, 0],
      parentPath: path && path.length > 1 ? path.slice(0, -1) : null, spot: null,
      over: null, since: 0, zone: null, blocked: false, reason: '',
      r: M.isCheckpoint(loop) ? 12 : rec && !rec.flat ? clamp(rec.r, 18, 48) : 30, client: [event.clientX, event.clientY], at: pointOf(event),
      ids: chosen ? ids : new Set([loop.id]), chosen: chosen || (path ? [path] : null), group: null
    };
    if (root) {
      const p = layout.toWorld(canvas.view, canvas.size(), press.start);
      drag.grab = [p[0] - root.x, p[1] - root.y];
    }
    if (drag.parentPath) {
      const kids = M.findBody(app.doc, entry.parent).kids, points = M.pointsOf(kids);
      const own = points.findIndex(p => p.loops.includes(loop)), partner = M.partnerOf(kids, loop.id);
      drag.spot = partner ? { pair: partner.id, at: null } : { index: own, inside: loop.inside };
    }
    if (ids.size > 1) beginGroup([...ids]);
    svg.classList.add('grab');
  }

  /*
   * Several loops move together, in the order of the drawing:
   *   ids       their IDs in this order
   *   offsets   where each one is on the canvas, from the pointer
   *   size      how many points they take up on a rim, and `lead`, which of them
   *             is the loop at the pointer
   *   home      the place of that loop at the beginning. Until it leaves this
   *             place, the others stay where they are.
   */
  function beginGroup(ids) {
    const doc = app.doc, p = layout.toWorld(canvas.view, canvas.size(), press.start), own = drag.loop.id;
    const items = M.lift(doc, ids).map(loop => {
      const root = M.findRoot(doc, loop.id), at = root || (loop.id === own ? { x: p[0], y: p[1] } : null);
      return Object.assign({ loop, open: M.opensFree(doc, loop) }, at ? { x: at.x, y: at.y } : null);
    });
    const points = M.pointsOf(items.map(item => item.loop)), lead = points.findIndex(point => point.loops.some(loop => loop.id === own));
    const offsets = new Map(app.spreadOut(doc, items).map(item => [item.loop.id, { x: item.x - p[0], y: item.y - p[1], open: item.open }]));
    drag.group = { ids, offsets, size: points.length, lead, home: null };
    if (!drag.parentPath) return;
    const kids = M.findBody(doc, M.findLoop(doc, own).parent).kids, all = M.pointsOf(kids);
    drag.group.home = { index: all.findIndex(point => point.loops.some(loop => loop.id === own)), count: all.length };
    drag.spot = { index: drag.group.home.index, inside: drag.loop.inside };
  }

  // Has the pointer moved so far away that the dragged loop leaves this one?
  // A checkpoint holds a line that continues from it while the pointer stays
  // close.
  function isOutside(rec, p) {
    if (rec.point) return distance(p, rec.C) > Math.max(6 * rec.r, 60);
    if (!rec.flat) return distance(p, rec.C) > 2.3 * rec.r;
    // A line that a dragged line could join holds it anywhere in its join
    // zone, which on an exit's bend can reach further back than the margin
    // below.
    if (joins(rec) && layout.joinGap(rec, p, END_REACH) < Infinity) return false;
    const z = rec.r / layout.LINE_SCALE, { x, y } = layout.lineCoords(rec, p);
    return Math.abs(x) > rec.rim.L / 2 + 70 * z || Math.abs(y) > 250 * z;
  }

  // Only a single open line can continue the line at a checkpoint.
  const exitable = () => !drag.group && drag.open && !M.isCheckpoint(drag.loop);
  // A line on another line extends it or branches off it (`joinLine`).
  const joins = rec => exitable() && rec.flat;
  // How far past its end, in units of its size, a line takes another line that
  // extends it. isOutside lets go at 70.
  const END_REACH = 60;
  // Loops are made from circles, so a line never goes into one.
  const LINE_IN_LOOP = 'A line goes onto a line, a checkpoint or the canvas, not into a loop';
  const intoLoop = rec => exitable() && !rec.flat && !rec.point;

  // The loop under the pointer that could take the dragged one. A band along the
  // outer side of a free-standing circle counts too, so that a loop can be put
  // there directly. Sub-loops have no such band, it would get in the way of
  // loops that move along their parent's rim.
  function loopUnder(p) {
    // For a line that joins lines, `line` is the nearest line rather than the
    // smallest, so that a drop past one line's end is not taken by a nearby
    // exit whose zone also reaches the pointer.
    let best = null, beside = null, line = null, lineGap = Infinity;
    const scene = canvas.scene;
    for (let i = scene.roots.length - 1; i >= 0 && !best; i--) {
      scene.roots[i].loops.forEach(rec => {
        if (rec.path.some(id => drag.ids.has(id))) return;
        // A line dropped on a checkpoint continues the line there. Nothing else
        // goes onto a checkpoint.
        if (rec.point) {
          if (exitable() && distance(p, rec.C) < Math.max(3 * rec.r, 14) && (!best || !best.point)) best = rec;
          return;
        }
        if (rec.r < 14 || (best && best.point)) return;
        // A line dropped a little past the end of another line extends it, so
        // that a drop that overshoots the end dot does not land on the canvas.
        // isOutside does not let go within this zone. On the bend where an exit
        // leaves, the gap is measured to the drawn exit.
        // Equal gaps keep the line found first, which is the line before its
        // exits.
        const z = rec.r / layout.LINE_SCALE, c = rec.flat && layout.lineCoords(rec, p);
        const gap = joins(rec) ? layout.joinGap(rec, p, END_REACH) : Infinity;
        const inside = joins(rec) ? gap < Infinity
          : rec.flat ? c.x > -rec.rim.L / 2 - 10 && c.x < rec.rim.L / 2 + 10 && Math.abs(c.y) < 110 * z
          : distance(p, rec.C) < rec.r;
        if (inside && (!best || rec.r < best.r)) best = rec;
        if (inside && rec.flat) {
          const closer = joins(rec) ? gap < lineGap : !line || rec.r < line.r;
          if (closer) { line = rec; lineGap = gap; }
        }
        if (!rec.parent && !rec.flat && !beside && distance(p, rec.C) < 1.3 * rec.r) beside = rec;
      });
    }
    // A line cannot go into a loop, so over a loop on a line it takes the line.
    // A line that joins lines takes the nearest one.
    if (line && best && (intoLoop(best) || (joins(line) && !best.point))) return line;
    return best || beside;
  }

  function mayEnter(rec) {
    if (rec.point && !exitable()) return false;
    if (intoLoop(rec)) return false;
    if (rec.point && !rec.parent) return true;
    if (drag.group) return M.canMoveGroup(drag.base, drag.group.ids, rec.body.id);
    return drag.fresh ? M.canInsert(drag.base, drag.loop, rec.body.id) : M.canMove(drag.base, drag.loop.id, rec.body.id);
  }

  // How close to a sub-loop's point, along the rim, the pointer must be to pair
  // with it: never more than a part of the way to the next point.
  const PAIR = { line: 0.1, ring: 0.07, curl: 0.1 };

  // The same for several loops. They take up points next to each other, and
  // never pair with a loop that is there.
  function settleGroup(rec, p, isNew) {
    const { group } = drag, n = M.pointsOf(group.ids.reduce(M.without, M.findBody(drag.base, rec.body.id).kids)).length;
    const { v, depth } = layout.pointerOn(rec, p);
    const inside = !isNew && Math.abs(depth * rec.r) < 4 ? drag.spot.inside : depth > 0;
    if (isNew) group.home = null;
    if (group.home) {
      if (inside === drag.loop.inside && layout.nearestPoint(rec, v, group.home.count) === group.home.index) return;
      group.home = null;
    }
    const index = isNew ? layout.gapAt(rec, v, n) : clamp(layout.nearestPoint(rec, v, n + group.size) - group.lead, 0, n);
    drag.spot = { index: Math.min(index, n), inside };
  }

  // Finds the place for the dragged loop on a rim that it has just entered or
  // is already on.
  function settle(rec, p, isNew) {
    // What goes on past a checkpoint has no place to choose.
    if (rec.point) {
      if (isNew) drag.spot = { index: M.without(M.findBody(drag.base, rec.body.id).kids, drag.loop.id).length, inside: false };
      return;
    }
    if (drag.group) { settleGroup(rec, p, isNew); return; }
    // The half of the line under the pointer decides between end and start.
    if (joins(rec)) { drag.spot = { join: true, start: layout.pointerOn(rec, p).v < 0.5 }; return; }
    settleOne(rec, p, isNew);
    // A checkpoint that lands first on a line is its start, and one that lands
    // last its end, only when dropped near there, within one radius of the
    // line; elsewhere it stays on the line: first, it is marked as no start
    // (`end`), and last, the line goes on past it (`through`). Alone, it is
    // the start or the end near those, and mid-line in between.
    if (M.isCheckpoint(drag.loop) && rec.flat && !rec.exit && drag.spot && !drag.spot.pair) {
      const n = M.pointsOf(M.without(M.findBody(drag.base, rec.body.id).kids, drag.loop.id)).length;
      const along = layout.pointerOn(rec, p).v * rec.rim.L, first = drag.spot.index === 0, last = drag.spot.index === n;
      const nearStart = along < rec.r, nearEnd = along > rec.rim.L - rec.r;
      drag.spot.end = first && !nearStart;
      drag.spot.through = last && !nearEnd && !(n === 0 && nearStart);
    }
  }

  function settleOne(rec, p, isNew) {
    const points = M.pointsOf(M.without(M.findBody(drag.base, rec.body.id).kids, drag.loop.id)), n = points.length;
    const { v, depth } = layout.pointerOn(rec, p);
    const old = isNew ? null : drag.spot;
    // On the line itself, the side does not change with every pixel.
    const before = old && (old.pair ? !points.find(q => q.loops[0].id === old.pair).loops[0].inside : old.inside);
    // A checkpoint stays on the line and is never half of a branch.
    const dot = M.isCheckpoint(drag.loop), inside = dot ? false : old && Math.abs(depth * rec.r) < 4 ? before : depth > 0;
    const free = point => !dot && point.loops.length === 1 && !M.isCheckpoint(point.loops[0]) && point.loops[0].inside !== inside;
    const way = (i, count) => layout.wayTo(rec, layout.pointAt(rec, i, count), v);

    if (old && old.pair) {
      // Pairing spreads the points out again, which moves the partner away from
      // the pointer. The pair holds until the pointer leaves the whole way
      // between where they met and where the partner is now.
      const i = points.findIndex(q => q.loops[0].id === old.pair), here = layout.pointAt(rec, i, n);
      const at = old.at === null ? here : old.at, whole = layout.wayTo(rec, at, here), done = layout.wayTo(rec, at, v);
      const margin = Math.min(0.35 / n, 1.5 * PAIR[rec.kind]);
      if (free(points[i]) && done > Math.min(0, whole) - margin && done < Math.max(0, whole) + margin) return;
    }
    if (old && !old.pair) {
      // The drawing shows the dragged loop at a point of its own.
      const i = layout.nearestPoint(rec, v, n + 1);
      if (i !== old.index) {
        const other = points[i < old.index ? i : i - 1];
        if (free(other)) {
          if (Math.abs(way(i, n + 1)) < Math.min(0.35 / (n + 1), PAIR[rec.kind])) { drag.spot = { pair: other.loops[0].id, at: v }; return; }
          // Opposite the other loop, but not close: wait before trading places,
          // or the two would never meet.
          drag.spot = { index: old.index, inside };
          return;
        }
      }
      drag.spot = { index: i, inside };
    } else {
      // Here the drawing shows only the other loops at points of their own.
      const i = n ? layout.nearestPoint(rec, v, n) : 0;
      if (n && depth < 0.7 && free(points[i]) && Math.abs(way(i, n)) < Math.min(0.3 / n, PAIR[rec.kind])) {
        drag.spot = { pair: points[i].loops[0].id, at: v };
      } else drag.spot = { index: layout.gapAt(rec, v, n), inside };
    }
  }

  function enter(rec, p) {
    drag.parentPath = rec.path;
    drag.over = null;
    settle(rec, p, true);
  }

  function steer(time) {
    const p = drag.at = [drag.client[0] - svg.getBoundingClientRect().left, drag.client[1] - svg.getBoundingClientRect().top];
    drag.zone = zoneAt(drag.client);
    drag.blocked = false;
    drag.reason = '';
    if (drag.zone) {
      drag.over = null;
    } else {
      const under = loopUnder(p), allowed = under && mayEnter(under);
      const parent = drag.parentPath && canvas.scene.byKey.get(drag.parentPath.join('/'));
      drag.blocked = !!under && !allowed;
      if (drag.blocked && intoLoop(under)) drag.reason = LINE_IN_LOOP;
      if (allowed && under !== parent) {
        if (drag.over !== under.key) { drag.over = under.key; drag.since = time; }
        else if (time - drag.since > DWELL) enter(under, p);
      } else {
        drag.over = null;
        let rec = parent;
        while (rec && isOutside(rec, p)) rec = rec.parent;
        if (rec && rec === parent) settle(rec, p, false);
        else if (rec && mayEnter(rec)) enter(rec, p);
        else {
          drag.parentPath = null;
          if (drag.group) drag.group.home = null;
        }
      }
      // A checkpoint only means something on a line.
      if (!drag.parentPath && carriesCheckpoint()) { drag.blocked = true; drag.reason = M.CHECKPOINT_FREE; }
    }
    preview();
  }

  // A checkpoint with exits only goes on a line; one without can stand alone.
  const withExits = loop => M.isCheckpoint(loop) && loop.kids.length > 0;
  const carriesCheckpoint = () => (drag.group ? drag.group.ids.some(id => withExits(M.findLoop(drag.base, id).loop)) : withExits(drag.loop));

  function preview() {
    const { base, loop } = drag;
    let target;
    if (drag.zone || drag.reason) { app.preview = null; return; }
    if (drag.group) { previewGroup(); return; }
    drag.continues = false;
    drag.starts = null;
    drag.joined = null;
    if (drag.parentPath) {
      const chain = M.resolvePath(base, drag.parentPath);
      if (M.isCheckpoint(chain[chain.length - 1])) {
        drag.continues = true;
        const point = chain[chain.length - 1], root = chain.length === 1 && M.findRoot(base, point.id);
        if (root) {
          // A line dropped on a checkpoint on its own starts there.
          const t = layout.WAYS[loop.dir] || layout.WAYS.right;
          drag.starts = loop.id;
          const own = !drag.fresh && M.findRoot(base, loop.id), half = layout.LINE / 2 * (own ? M.scaleOf(own) : 1);
          app.preview = M.startLine(base, point.id, loop, drag.fresh, { x: root.x + t[0] * half, y: root.y + t[1] * half });
        } else app.preview = M.continueLine(base, point.id, loop, drag.fresh);
        return;
      }
      if (drag.spot && drag.spot.join) {
        // The checkpoint keeps its ID while the pointer moves, or it would grow
        // in from nothing again on every move and hardly show.
        drag.joinPoint = drag.joinPoint || M.createCheckpoint().id;
        // Only a free-standing line is at the top of its path; a line further
        // down is an exit, also when it is a placement of a prefab.
        const joined = M.joinLine(base, M.bodyOf(base, chain[chain.length - 1]).id, loop, drag.fresh, drag.spot.start, drag.joinPoint, chain.length > 1);
        app.preview = joined.doc;
        // Afterwards the line that was extended, or the new exit, is selected.
        drag.joined = drag.spot.start ? drag.parentPath.concat(joined.point, joined.holder) : drag.parentPath;
        return;
      }
      const body = M.bodyOf(base, chain[chain.length - 1]), kids = M.without(body.kids, loop.id), point = M.pointsOf(kids)[drag.spot.index];
      target = drag.spot.pair ? { parent: body.id, pair: drag.spot.pair }
        : { parent: body.id, index: point ? point.index : kids.length, inside: drag.spot.inside };
    } else {
      const w = layout.toWorld(canvas.view, canvas.size(), drag.at);
      // Something new, or a sub-loop taken out, gets the size that suits the
      // view; a free-standing loop keeps its own. Lines are always the usual
      // size, so that their length means the same at any zoom.
      target = { x: w[0] - drag.grab[0], y: w[1] - drag.grab[1], open: drag.open };
      if (!drag.open && (drag.fresh || !M.findRoot(base, loop.id))) target.scale = app.newScale();
    }
    app.preview = drag.fresh ? M.insert(base, loop, target) : M.move(base, loop.id, target);
    if (drag.parentPath && drag.spot && drag.spot.end !== undefined) {
      app.preview = M.setThrough(M.setEnd(app.preview, loop.id, drag.spot.end), loop.id, drag.spot.through);
    }
  }

  function previewGroup() {
    const { base, group, spot } = drag;
    app.preview = null;
    if (group.home) return;
    if (drag.parentPath) {
      const chain = M.resolvePath(base, drag.parentPath), body = M.bodyOf(base, chain[chain.length - 1]);
      // The parent that the loop at the pointer comes from may not be allowed for
      // the others.
      if (!M.canMoveGroup(base, group.ids, body.id)) { drag.blocked = true; return; }
      const kids = group.ids.reduce(M.without, body.kids), point = M.pointsOf(kids)[spot.index];
      app.preview = M.moveGroup(base, group.ids, { parent: body.id, index: point ? point.index : kids.length, flip: spot.inside !== drag.loop.inside });
    } else {
      const w = layout.toWorld(canvas.view, canvas.size(), drag.at);
      app.preview = M.moveGroup(base, group.ids, {
        spots: new Map([...group.offsets].map(([id, at]) => [id, { x: w[0] + at.x, y: w[1] + at.y, open: at.open }]))
      });
    }
  }

  function zoneAt([x, y]) {
    const inside = element => {
      const b = element.getBoundingClientRect();
      return x >= b.left && x < b.right && y >= b.top && y < b.bottom;
    };
    if (inside(document.getElementById('library'))) return 'library';
    return inside(svg) ? null : 'outside';
  }

  function drop() {
    steer(performance.now());
    // A quick drop does not wait for the dwell time, if the pointer has
    // clearly left the place where the loop came from.
    // A checkpoint that is not on a line yet is blocked only until it enters one.
    const under = !drag.zone && (!drag.blocked || drag.reason) && loopUnder(drag.at);
    const parent = drag.parentPath && canvas.scene.byKey.get(drag.parentPath.join('/'));
    // A checkpoint sits on the line that may hold the drag, so it is taken
    // without leaving that line first.
    // A line that joins lines goes to the nearest one, even from inside the
    // zone of the line it was on.
    const nearer = under && parent && joins(under) && joins(parent);
    if (under && under !== parent && mayEnter(under) && (!parent || under.point || nearer || isOutside(parent, drag.at))) {
      drag.blocked = false;
      drag.reason = '';
      enter(under, drag.at);
      preview();
    }
    const { zone, blocked, reason, loop, from, ids, chosen, group } = drag, done = app.preview, above = drag.parentPath || [], path = above.concat(loop.id);
    // Loops that were selected stay selected, also those inside of what moved.
    // A line that continues another is gone, and the line it continues is
    // selected instead.
    const selected = drag.joined ? [drag.joined] : drag.starts ? [[drag.starts]] : drag.continues ? [above.slice(0, -1)] : (chosen || [path]).map(p => above.concat(p.slice(Math.max(0, p.findIndex(id => ids.has(id))))));
    endDrag();
    if (zone === 'library' && from && !group) {
      app.selectLoop(from);
      app.savePrefab();
    } else if (blocked) {
      app.toast((reason || app.SELF) + '.');
      app.changed();
    } else if (zone || !done) {
      app.changed();
    } else {
      app.commit(done);
      app.selectLoops(selected);
      // Curling in can carry the loop out of sight, at the top of an open line
      // for example.
      canvas.reveal(selected[0]);
    }
  }

  function endDrag() {
    drag = null;
    app.preview = null;
    svg.classList.remove('grab');
    document.getElementById('library').classList.remove('drop');
    canvas.kick();
  }

  function endArea() {
    area = null;
    svg.classList.remove('mark');
    canvas.kick();
  }

  canvas.cancelDrag = () => {
    if (area) { press = null; endArea(); return true; }
    if (noteDrag) { press = null; endNoteDrag(); return true; }
    if (!drag) return false;
    press = null;
    endDrag();
    return true;
  };

  // Starts dragging something from the library. `make` creates the loop once
  // the pointer has really moved; `click` runs when it has not.
  canvas.pressNew = (event, make, open, click) => {
    if (event.button || press) return;
    Loops.editor.commit();
    Loops.noteEditor.commit();
    press = { id: event.pointerId, client: [event.clientX, event.clientY], make, open, click };
  };

  // The same for a comment: `make` gives it, and dragging it holds it by its
  // middle.
  canvas.pressNote = (event, make, click) => {
    if (event.button || press) return;
    Loops.editor.commit();
    Loops.noteEditor.commit();
    press = { id: event.pointerId, client: [event.clientX, event.clientY], makeNote: make, click };
  };

  // --------------------------------------------------------------- pointer

  /*
   * Two fingers on the canvas pinch: the view zooms by how far they spread,
   * around the point between them, and moves with that point, within the
   * limits of the other ways to zoom. A second finger that lands during a
   * press ends that press as if it had been cancelled, so no drop, selection
   * or undo step is left from it. The view holds still until both fingers lift.
   */
  const touches = new Map();
  let pinch = null;
  const between = () => {
    const [a, b] = [...touches.values()], box = svg.getBoundingClientRect();
    return { mid: [(a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top], spread: Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1) };
  };
  function startPinch() {
    if (press) {
      press = null;
      svg.classList.remove('pan');
      if (drag) endDrag();
      if (noteDrag) endNoteDrag();
      endArea();
      app.changed();
    }
    flight = null;
    pinch = between();
  }
  function movePinch() {
    const next = between(), size = canvas.size(), view = canvas.view;
    const at = layout.toWorld(view, size, pinch.mid), z = clamp(view.z * next.spread / pinch.spread, MIN_ZOOM, MAX_ZOOM);
    canvas.view = { x: at[0] - (next.mid[0] - size.w / 2) / z, y: at[1] - (next.mid[1] - size.h / 2) / z, z };
    pinch = next;
    canvas.kick();
  }
  function liftTouch(event) {
    if (!touches.delete(event.pointerId) || !pinch) return false;
    if (touches.size < 2) pinch = null;
    return true;
  }
  // Pinching must never zoom the page: only the canvas zooms. Safari sends
  // its own gesture events, which pointer events do not stop, and touchpad
  // pinching arrives as a wheel with Ctrl held. The canvas handles its own
  // wheel, so only the rest of the page is stopped here. Ctrl with plus and
  // minus still zooms the page from the keyboard.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
    document.addEventListener(type, event => event.preventDefault(), { passive: false });
  document.addEventListener('wheel', event => {
    if (event.ctrlKey && !svg.contains(event.target)) event.preventDefault();
  }, { passive: false });

  svg.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size === 2) {
        event.preventDefault();
        startPinch();
        return;
      }
      if (touches.size > 2 || pinch) return;
    }
    if (press || event.button === 2) return;
    event.preventDefault();
    Loops.editor.commit();
    Loops.noteEditor.commit();
    canvas.focus();
    const start = pointOf(event), hit = hitTest(start), size = canvas.size();
    // A loop larger than the window cannot sensibly be dragged, so there the
    // pointer moves the view instead.
    const huge = hit && hit.rec && (hit.rec.flat ? hit.rec.rim.L > 1.6 * size.w : hit.rec.r > 0.55 * Math.min(size.w, size.h));
    // With a key held down, the pointer selects, also on top of a loop. Zoomed in,
    // there may be no empty canvas left to start from.
    const mode = event.button || spaceDown ? null : event.shiftKey ? 'marquee' : event[lassoKey] ? 'lasso' : null;
    press = { id: event.pointerId, client: [event.clientX, event.clientY], start, hit, mode, pan: event.button === 1 || spaceDown || !hit || huge };
    svg.setPointerCapture(event.pointerId);
  });

  global.addEventListener('pointermove', event => {
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (pinch) { if (touches.size === 2) movePinch(); return; }
    }
    if (!press) {
      // The pointer is often over a drawn line or area, which is inside the canvas.
      const next = svg.contains(event.target) ? hitTest(pointOf(event)) : null;
      const id = hit => hit && (hit.note ? 'note|' + hit.note + '|' + hit.edge : hit.rec.key + (hit.stretch ? '|' + hit.stretch.id : '') + (hit.label ? '|label' : ''));
      if (id(next) !== id(hover)) {
        hover = next;
        // Only a label promises typing; lines and loops are selected.
        const edge = next && next.note && next.edge;
        svg.classList.toggle('text', !!(next && next.label));
        svg.classList.toggle('over', !!(next && !next.label && !edge));
        ['se', 'e', 's'].forEach(one => svg.classList.toggle('resize-' + one, edge === one));
        canvas.kick();
      }
      return;
    }
    if (event.pointerId !== press.id) return;
    const dx = event.clientX - press.client[0], dy = event.clientY - press.client[1];
    if (!press.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      press.moved = true;
      if (press.makeNote) beginNoteDrag(null, null, event, press.makeNote(layout.toWorld(canvas.view, canvas.size(), pointOf(event))));
      else if (press.make) beginDrag(press.make(), null, event, press.open);
      else if (press.mode) {
        area = { kind: press.mode, points: [press.start], base: app.selectedPaths(), baseNotes: app.selectedNotes() };
        svg.classList.add('mark');
        app.changed();
      } else if (press.pan) svg.classList.add('pan');
      else if (press.hit.note) beginNoteDrag(press.hit.note, press.hit.edge, event);
      else beginDrag(press.hit.rec.loop, press.hit.rec.path, event);
    }
    if (noteDrag) { moveNotes(event); return; }
    if (area) {
      const p = pointOf(event), last = area.points[area.points.length - 1];
      if (area.kind === 'marquee') area.points[1] = p;
      else if (distance(p, last) > 3) area.points.push(p);
    } else if (drag) {
      drag.client = [event.clientX, event.clientY];
      const zone = zoneAt(drag.client);
      document.getElementById('library').classList.toggle('drop', zone === 'library' && !drag.fresh && !drag.group && !drag.loop.prefab);
    } else if (press.pan) {
      flight = null;
      const view = canvas.view;
      canvas.view = { x: view.x - dx / view.z, y: view.y - dy / view.z, z: view.z };
      press.client = [event.clientX, event.clientY];
    }
    canvas.kick();
  });

  global.addEventListener('pointerup', event => {
    if (liftTouch(event)) return;
    if (!press || event.pointerId !== press.id) return;
    const done = press;
    press = null;
    svg.classList.remove('pan');
    if (noteDrag) {
      dropNotes();
    } else if (drag) {
      drag.client = [event.clientX, event.clientY];
      drop();
    } else if (area) {
      const paths = caught(), notes = caughtNotes();
      endArea();
      app.selectItems(paths, notes);
    } else if (done.mode) {
      if (!done.moved && done.hit && done.hit.note) app.toggleNote(done.hit.note);
      else if (!done.moved && done.hit) app.toggleLoop(done.hit.rec.path);
    } else if (done.click) {
      done.click();
    } else if (!done.moved && !done.make && event.button === 0) {
      clickOn(done.hit);
    }
    canvas.kick();
  });

  global.addEventListener('pointercancel', event => {
    if (liftTouch(event)) return;
    if (!press || event.pointerId !== press.id) return;
    press = null;
    svg.classList.remove('pan');
    if (drag) endDrag();
    if (noteDrag) endNoteDrag();
    endArea();
    app.changed();
  });

  svg.addEventListener('dblclick', event => {
    // Two quick clicks with a key held down select, like one.
    if (event.shiftKey || event[lassoKey]) return;
    const p = pointOf(event), hit = hitTest(p);
    if (hit && hit.note) {
      app.selectNote(hit.note);
      Loops.noteEditor.open(hit.note);
    } else if (hit && hit.stretch) {
      // The first click selected the loop and marked the line; the second one
      // labels the line.
      app.select(lineOf(hit.stretch));
      Loops.editor.open(app.selection);
    } else if (hit) {
      app.selectLoop(hit.rec.path);
      Loops.editor.open(app.selection);
    } else {
      const w = layout.toWorld(canvas.view, canvas.size(), p);
      app.addFree(false, { x: w[0], y: w[1] });
    }
  });

  svg.addEventListener('wheel', event => {
    event.preventDefault();
    // The outline is drawn on the screen, so the view must hold still.
    if (area) return;
    // Wheels report pixels, lines or pages. Pinching on a touchpad arrives as
    // a wheel with Ctrl held and much smaller steps.
    const unit = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? 300 : 1;
    const step = clamp(event.deltaY * unit, -300, 300);
    zoomAt(pointOf(event), Math.exp(-step * (event.ctrlKey ? 0.01 : 0.0018)));
  }, { passive: false });

  // Without this, pressing the middle button starts the browser's own scrolling.
  svg.addEventListener('mousedown', event => { if (event.button === 1) event.preventDefault(); });

  canvas.holdSpace = down => { spaceDown = down; };
  global.addEventListener('blur', () => { spaceDown = false; });
  new ResizeObserver(canvas.kick).observe(svg);
  app.on(canvas.kick);
})(window);
