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

  const renderer = new Renderer(svg), motion = new layout.Motion();
  const canvas = Loops.canvas = { view: { x: 0, y: 0, z: 1 }, scene: null };

  let request = 0, lastTime = 0, flight = null, press = null, drag = null, hover = null, spaceDown = false;

  canvas.size = () => ({ w: svg.clientWidth || 1, h: svg.clientHeight || 1 });
  // The app moves the focus here after most actions. Only focus that arrives
  // with the Tab key gets a visible ring.
  canvas.focus = () => {
    svg.classList.add('quiet');
    svg.focus({ preventScroll: true });
  };
  svg.addEventListener('blur', () => svg.classList.remove('quiet'));
  canvas.center = () => ({ x: canvas.view.x, y: canvas.view.y });
  canvas.kick = () => { if (!request) request = requestAnimationFrame(frame); };
  Object.defineProperty(canvas, 'dragging', { get: () => !!drag });

  // ----------------------------------------------------------------- frame

  function frame(time) {
    request = 0;
    const dt = lastTime ? (time - lastTime) / 1000 : 1 / 60;
    fly(time);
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
      dt, held: nested ? drag.loop.id : null, steady: drag && !nested ? drag.loop.id : null
    });
    const path = s && s.path ? s.path.join('/') : null;
    renderer.draw(scene, size, {
      selected: s && s.type === 'loop' && !drag ? path : null,
      line: s && s.type === 'line' && !drag ? path + ':' + s.key : null,
      hover: !drag && !press && hover && hover.stretch ? hover.stretch.id : null,
      linked: drag ? null : s && s.type === 'prefab' ? s.id : s && s.type === 'loop' && here.loop.prefab,
      target: drag ? (drag.over || (drag.parentPath && !drag.zone && drag.parentPath.join('/'))) : null,
      editing: Loops.editor.key,
      ghost: drag && (nested || drag.blocked) ? {
        at: drag.at, r: drag.r, label: drag.body.label, color: drag.body.color, blocked: drag.blocked ? app.SELF : ''
      } : null
    });
    Loops.editor.position(scene);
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
    if (!doc.roots.length) return { x: 0, y: 0, z: 1 };
    const size = canvas.size(), all = doc.roots.map(root => layout.rootBounds(doc, root));
    const left = Math.min(...all.map(b => b.left)), right = Math.max(...all.map(b => b.right));
    const top = Math.min(...all.map(b => b.top)), bottom = Math.max(...all.map(b => b.bottom));
    const z = Math.min(size.w / (right - left + 60), (size.h - BAR) / (bottom - top + 60), 1.6);
    return { x: (left + right) / 2, y: (top + bottom) / 2 + BAR / 2 / z, z };
  }

  function viewOf(path) {
    const size = canvas.size(), spot = layout.locate(app.doc, path);
    if (spot.flat) return { x: spot.x, y: spot.y - 60, z: Math.min(size.w / (layout.LINE + 80), size.h / 360) };
    return { x: spot.x, y: spot.y, z: Math.min(size.w, size.h) / (spot.r * 4.6) };
  }

  canvas.fitAll = () => flyTo(viewOfAll(app.doc));
  canvas.fitSelection = () => {
    if (app.selection && app.selection.path) flyTo(viewOf(app.selection.path)); else canvas.fitAll();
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
    const size = canvas.size(), spot = layout.locate(app.doc, path), view = flight ? flight.to : canvas.view;
    if (!spot) return;
    const [x, y] = layout.toScreen(view, size, spot.x, spot.y), r = spot.r * view.z;
    const half = spot.flat ? layout.LINE / 2 * view.z : Math.min(r, size.w / 2);
    const inside = x - half > -2 && x + half < size.w + 2 && y > 20 && y < size.h - BAR;
    if (r < 5) flyTo({ x: spot.x, y: spot.y, z: 20 / spot.r });
    else if (!inside) {
      if (path.length === 1) flyTo(viewOfAll(app.doc)); else flyTo({ x: spot.x, y: spot.y, z: view.z });
    }
  };

  // --------------------------------------------------------------- hitting

  const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

  // Is the point on the stretch of line, give or take a few pixels?
  function onStretch(rec, s, p) {
    if (rec.flat) {
      const x = p[0] - rec.rim.at(0).p[0];
      return Math.abs(p[1] - rec.C[1]) < 9 && x >= s.a && x <= s.b;
    }
    if (Math.abs(distance(p, rec.C) - rec.r) >= 8) return false;
    const T = 2 * Math.PI, along = rec.rim.turn * (Math.atan2(p[1] - rec.C[1], p[0] - rec.C[0]) - rec.rim.a0);
    let q = (((along % T) + T) % T) * rec.r;
    // The line where a circle closes runs past the end of its rim.
    if (q < s.a) q += T * rec.r;
    return q >= s.a && q <= s.b;
  }

  /*
   * What is under a point: { rec } for a loop, { rec, stretch } for a line, or
   * null. Free-standing loops drawn later lie on top.
   */
  function hitTest(p) {
    const scene = canvas.scene;
    if (!scene) return null;
    const box = renderer.boxes.find(b => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h);
    for (let i = scene.roots.length - 1; i >= 0; i--) {
      const { id, loops } = scene.roots[i];
      let inside = null, line = null;
      loops.forEach(rec => {
        if (!rec.flat && distance(p, rec.C) < rec.r + 3 && (!inside || rec.r < inside.r)) inside = rec;
      });
      loops.forEach(rec => {
        // Inside a small loop, the parent's line close by must not win.
        if (!hasRoom(rec) || (inside && inside !== rec && inside.r < rec.r)) return;
        line = line || rec.stretches.find(s => onStretch(rec, s, p));
      });
      if (line) return { rec: line.rec, stretch: line };
      const owner = box && (box.rec || box.stretch.rec);
      if (owner && owner.path[0] === id && (!inside || inside === owner)) return { rec: owner, stretch: box.stretch };
      if (inside) return { rec: inside };
      // An open line too small for labels can still be grabbed.
      const root = loops[0];
      if (root && root.flat && Math.abs(p[1] - root.C[1]) < 9 && Math.abs(p[0] - root.C[0]) < root.rim.L / 2) return { rec: root };
    }
    return null;
  }
  canvas.hitTest = hitTest;

  const pointOf = event => {
    const box = svg.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const selectionOf = s => ({ type: 'line', path: s.path, key: s.key });

  // -------------------------------------------------------------- dragging

  /*
   * A drag in progress:
   *   base         the document when the drag began
   *   loop, body   what is dragged; `fresh` when it is not in `base` yet
   *   parentPath   the loop on screen that it is nested in right now, or null
   *                when it is free-standing, with its place in `index`
   *   over, since  a loop that the pointer rests on, but is not nested in yet
   *   zone         'library' or 'outside' when the pointer left the canvas
   */
  function beginDrag(loop, path, event, open) {
    const entry = path && M.findLoop(app.doc, loop.id), root = path && M.findRoot(app.doc, loop.id);
    const rec = path && canvas.scene.byKey.get(path.join('/'));
    flight = null;
    drag = {
      base: app.doc, loop, body: M.bodyOf(app.doc, loop), fresh: !path, from: path,
      open: root ? root.open : !!open, grab: [0, 0],
      parentPath: path && path.length > 1 ? path.slice(0, -1) : null, index: entry ? entry.pos : 0,
      over: null, since: 0, zone: null, blocked: false,
      r: rec && !rec.flat ? clamp(rec.r, 18, 48) : 30, client: [event.clientX, event.clientY], at: pointOf(event)
    };
    if (root) {
      const p = layout.toWorld(canvas.view, canvas.size(), press.start);
      drag.grab = [p[0] - root.x, p[1] - root.y];
    }
    svg.classList.add('grab');
  }

  // Has the pointer moved so far away that the dragged loop leaves this one?
  function isOutside(rec, p) {
    if (!rec.flat) return distance(p, rec.C) > 2.3 * rec.r;
    const z = rec.r / layout.LINE_SCALE, x = Math.abs(p[0] - rec.C[0]), y = rec.C[1] - p[1];
    return x > rec.rim.L / 2 + 70 * z || y > 250 * z || y < -130 * z;
  }

  // The loop under the pointer that could take the dragged one. An open line
  // has no inside, so the band around it counts.
  function loopUnder(p) {
    let best = null;
    const scene = canvas.scene;
    for (let i = scene.roots.length - 1; i >= 0 && !best; i--) {
      scene.roots[i].loops.forEach(rec => {
        if (rec.path.includes(drag.loop.id) || rec.r < 14) return;
        const z = rec.r / layout.LINE_SCALE, y = rec.C[1] - p[1];
        const inside = rec.flat
          ? Math.abs(p[0] - rec.C[0]) < rec.rim.L / 2 + 10 && y < 120 * z && y > -50 * z
          : distance(p, rec.C) < rec.r;
        if (inside && (!best || rec.r < best.r)) best = rec;
      });
    }
    return best;
  }

  function mayEnter(rec) {
    return drag.fresh ? M.canInsert(drag.base, drag.loop, rec.body.id) : M.canMove(drag.base, drag.loop.id, rec.body.id);
  }

  function enter(rec, p) {
    const others = rec.body.kids.filter(k => k.id !== drag.loop.id).length;
    drag.parentPath = rec.path;
    drag.index = layout.slotUnder(rec, p, others + 1);
    drag.over = null;
  }

  function steer(time) {
    const p = drag.at = [drag.client[0] - svg.getBoundingClientRect().left, drag.client[1] - svg.getBoundingClientRect().top];
    drag.zone = zoneAt(drag.client);
    drag.blocked = false;
    if (drag.zone) {
      drag.over = null;
    } else {
      const under = loopUnder(p), allowed = under && mayEnter(under);
      const parent = drag.parentPath && canvas.scene.byKey.get(drag.parentPath.join('/'));
      drag.blocked = !!under && !allowed;
      if (allowed && under !== parent) {
        if (drag.over !== under.key) { drag.over = under.key; drag.since = time; }
        else if (time - drag.since > DWELL) enter(under, p);
      } else {
        drag.over = null;
        let rec = parent;
        while (rec && isOutside(rec, p)) rec = rec.parent;
        if (rec && rec === parent) drag.index = layout.slotUnder(rec, p, rec.body.kids.length);
        else if (rec && mayEnter(rec)) enter(rec, p);
        else drag.parentPath = null;
      }
    }
    preview();
  }

  function preview() {
    const { base, loop } = drag;
    let target;
    if (drag.zone) { app.preview = null; return; }
    if (drag.parentPath) {
      const chain = M.resolvePath(base, drag.parentPath);
      target = { parent: M.bodyOf(base, chain[chain.length - 1]).id, index: drag.index };
    } else {
      const w = layout.toWorld(canvas.view, canvas.size(), drag.at);
      target = { x: w[0] - drag.grab[0], y: w[1] - drag.grab[1], open: drag.open };
    }
    app.preview = drag.fresh ? M.insert(base, loop, target) : M.move(base, loop.id, target);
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
    const under = !drag.zone && !drag.blocked && loopUnder(drag.at);
    const parent = drag.parentPath && canvas.scene.byKey.get(drag.parentPath.join('/'));
    if (under && under !== parent && mayEnter(under) && (!parent || isOutside(parent, drag.at))) {
      enter(under, drag.at);
      preview();
    }
    const { zone, blocked, loop, from } = drag, done = app.preview, path = (drag.parentPath || []).concat(loop.id);
    endDrag();
    if (zone === 'library' && from) {
      app.selectLoop(from);
      app.savePrefab();
    } else if (blocked) {
      app.toast(app.SELF + '.');
      app.changed();
    } else if (zone || !done) {
      app.changed();
    } else {
      app.commit(done, { type: 'loop', path });
      // Curling in can carry the loop out of sight, at the top of an open line
      // for example.
      canvas.reveal(path);
    }
  }

  function endDrag() {
    drag = null;
    app.preview = null;
    svg.classList.remove('grab');
    document.getElementById('library').classList.remove('drop');
    canvas.kick();
  }

  canvas.cancelDrag = () => {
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
    press = { id: event.pointerId, client: [event.clientX, event.clientY], make, open, click };
  };

  // --------------------------------------------------------------- pointer

  svg.addEventListener('pointerdown', event => {
    if (press || event.button === 2) return;
    event.preventDefault();
    Loops.editor.commit();
    canvas.focus();
    const start = pointOf(event), hit = hitTest(start), size = canvas.size();
    // A loop larger than the window cannot sensibly be dragged, so there the
    // pointer moves the view instead.
    const huge = hit && (hit.rec.flat ? hit.rec.rim.L > 1.6 * size.w : hit.rec.r > 0.55 * Math.min(size.w, size.h));
    press = { id: event.pointerId, client: [event.clientX, event.clientY], start, hit, pan: event.button === 1 || spaceDown || !hit || huge };
    svg.setPointerCapture(event.pointerId);
  });

  global.addEventListener('pointermove', event => {
    if (!press) {
      const next = event.target === svg ? hitTest(pointOf(event)) : null, id = hit => hit && (hit.stretch ? hit.stretch.id : hit.rec.key);
      if (id(next) !== id(hover)) {
        hover = next;
        svg.classList.toggle('text', !!(next && next.stretch));
        svg.classList.toggle('over', !!(next && !next.stretch));
        canvas.kick();
      }
      return;
    }
    if (event.pointerId !== press.id) return;
    const dx = event.clientX - press.client[0], dy = event.clientY - press.client[1];
    if (!press.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      press.moved = true;
      if (press.make) beginDrag(press.make(), null, event, press.open);
      else if (press.pan) svg.classList.add('pan');
      else beginDrag(press.hit.rec.loop, press.hit.rec.path, event);
    }
    if (drag) {
      drag.client = [event.clientX, event.clientY];
      const zone = zoneAt(drag.client);
      document.getElementById('library').classList.toggle('drop', zone === 'library' && !drag.fresh && !drag.loop.prefab);
    } else if (press.pan) {
      flight = null;
      const view = canvas.view;
      canvas.view = { x: view.x - dx / view.z, y: view.y - dy / view.z, z: view.z };
      press.client = [event.clientX, event.clientY];
    }
    canvas.kick();
  });

  global.addEventListener('pointerup', event => {
    if (!press || event.pointerId !== press.id) return;
    const done = press;
    press = null;
    svg.classList.remove('pan');
    if (drag) {
      drag.client = [event.clientX, event.clientY];
      drop();
    } else if (done.click) {
      done.click();
    } else if (!done.moved && !done.make && event.button === 0) {
      const hit = done.hit;
      if (hit && hit.stretch) {
        app.select(selectionOf(hit.stretch));
        Loops.editor.open(app.selection);
      } else app.selectLoop(hit && hit.rec.path);
    }
    canvas.kick();
  });

  global.addEventListener('pointercancel', event => {
    if (!press || event.pointerId !== press.id) return;
    press = null;
    svg.classList.remove('pan');
    if (drag) { endDrag(); app.changed(); }
  });

  svg.addEventListener('dblclick', event => {
    const p = pointOf(event), hit = hitTest(p);
    if (hit && !hit.stretch) {
      app.selectLoop(hit.rec.path);
      Loops.editor.open(app.selection);
    } else if (!hit) {
      const w = layout.toWorld(canvas.view, canvas.size(), p);
      app.addFree(false, { x: w[0], y: w[1] });
    }
  });

  svg.addEventListener('wheel', event => {
    event.preventDefault();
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
