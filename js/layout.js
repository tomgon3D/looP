/*
 * Turns a document into shapes. Every drawing is one continuous line: a circle
 * or a straight line that curls into each sub-loop and comes back, and every
 * sub-loop does the same on its own rim. Curls go outward or, for an inside
 * loop, inward. On an open line, inside means below.
 *
 * All coordinates leave this file in screen pixels. The browser stores SVG
 * coordinates with only about seven digits, which falls apart a few levels
 * deep, so the zoom is applied here, in double precision.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const PI = Math.PI;

  // World sizes of free-standing loops.
  const RING = 122;
  const LINE = 620;
  // An open line has no radius. This stands in for one when sizing its sub-loops.
  const LINE_SCALE = 100;
  // Half the angle of the gap at the foot of a sub-loop, where the line enters
  // and leaves it.
  const FOOT = 50 * PI / 180;
  // In units of a sub-loop's radius: how far its line takes off and lands from
  // the middle of its slot, and how far its center sits above the rim.
  const NECK = 1.1;
  const LIFT = 1.3;
  // A loop with everything nested in it stays within this many radii.
  const REACH = 2.6;
  // Below this many pixels a loop is not worth drawing. This is also what ends
  // the recursion in very deep trees.
  const TINY = 0.6;

  const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ----------------------------------------------------------------- slots

  // Three kinds of rim: 'line' for an open loop, 'ring' for a free-standing
  // circle, and 'curl' for a sub-loop, which keeps its foot free of sub-loops.
  function slotSize(count, kind) {
    if (kind === 'line') return Math.min(0.7, 6.2 / (4.5 * count));
    const q = Math.sin(PI / Math.max(kind === 'curl' ? count * 1.5 : count, 2));
    return Math.min(1 / (2.6 + 0.35 * count), 0.95 * q / (2 - q));
  }

  // Inside loops close in on each other and on the parent's name, so they are
  // smaller. Those with outside sub-loops of their own reach further in and
  // have to be smaller still. An open line has the same room on both sides.
  const INSIDE = 0.22;
  const INSIDE_FULL = 0.15;
  function insideSize(count, kind, full) {
    if (kind === 'line') return slotSize(count, kind);
    const q = Math.sin(PI / Math.max(kind === 'curl' ? count * 1.5 : count, 2));
    return Math.min(full ? INSIDE_FULL : INSIDE, 0.95 * q / (2.2 + 1.3 * q));
  }

  // The point of the rim and the size of each sub-loop. Both halves of a branch
  // share a point.
  function arrange(doc, kids, kind) {
    const M = Loops.model, points = M.pointsOf(kids), count = points.length;
    const full = kids.some(k => k.inside && M.bodyOf(doc, k).kids.some(sub => !sub.inside));
    const outer = slotSize(count, kind), inner = insideSize(count, kind, full), goals = new Map();
    points.forEach((point, i) => point.loops.forEach(k => goals.set(k.id, { f: slotAt(i, count, kind), s: k.inside ? inner : outer })));
    // How far inside loops reach toward the middle, in units of their radius.
    return { points, goals, depth: full ? 3.5 : 1 + LIFT };
  }

  // The position of a slot as a fraction of the rim's length.
  function slotAt(i, count, kind) {
    return kind === 'curl' ? (60 + (i + 0.5) * 240 / count - 50) / 260 : (i + 0.5) / count;
  }

  // Turns a ring so that its first sub-loop is at the top.
  const ringStart = count => -PI / 2 - (count ? PI / count : 0);

  // ------------------------------------------------------------------ rims

  // A rim maps a distance q along the line to a point p, the outward direction
  // o and the direction of travel t.
  function circleRim(C, r, a0, turn, L) {
    return {
      C, r, a0, turn, L,
      at(q) {
        const a = a0 + turn * q / r, o = [Math.cos(a), Math.sin(a)];
        return { p: add(C, o, r), o, t: [-turn * o[1], turn * o[0]] };
      }
    };
  }

  function lineRim(C, z) {
    const x = C[0] - LINE / 2 * z;
    return { C, r: LINE_SCALE * z, flat: true, L: LINE * z, at: q => ({ p: [x + q, C[1]], o: [0, -1], t: [1, 0] }) };
  }

  function rootRim(C, z, open, angle) {
    return open ? lineRim(C, z) : circleRim(C, RING * z, angle, 1, 2 * PI * RING * z);
  }

  // The sub-loop of radius r whose slot is at distance q on a rim, with the two
  // curves that lead the line into and out of it.
  function curl(rim, q, r, inside) {
    const foot = rim.at(q), B = inside ? { p: foot.p, o: [-foot.o[0], -foot.o[1]], t: foot.t } : foot, A = rim.at(q - NECK * r), Z = rim.at(q + NECK * r);
    const C = add(B.p, B.o, LIFT * r), c = Math.cos(FOOT), s = Math.sin(FOOT);
    const mix = (x, y) => [x * B.o[0] + y * B.t[0], x * B.o[1] + y * B.t[1]];
    const d1 = mix(-c, s), d2 = mix(-c, -s), t1 = mix(s, c), t2 = mix(-s, c);
    const Q1 = add(C, d1, r), Q2 = add(C, d2, r), k = 0.8 * r;
    // Crossing over at the foot is what makes an outside loop turn the other
    // way than its parent. An inside loop turns the same way.
    const turn = dot([-d1[1], d1[0]], t1) > 0 ? 1 : -1;
    return {
      foot: B, rim: circleRim(C, r, Math.atan2(d1[1], d1[0]), turn, (2 * PI - 2 * FOOT) * r),
      entry: [A.p, add(A.p, A.t, k), add(Q1, t1, -k), Q1],
      exit: [Q2, add(Q2, t2, k), add(Z.p, Z.t, -k), Z.p]
    };
  }

  // ---------------------------------------------------------------- curves

  /*
   * Curves are split only as finely as the screen shows and only where they
   * cross it. A rim millions of pixels wide costs no more than a small one.
   */
  const nearScreen = (x, y, reach, size) =>
    x + reach > -20 && y + reach > -20 && x - reach < size.w + 20 && y - reach < size.h + 20;

  function arcPoints(rim, from, to, size) {
    if (rim.flat) return [rim.at(from).p, rim.at(to).p];
    const r = rim.r, out = [rim.at(from).p];
    const split = (a, p, b, u, depth) => {
      const span = Math.abs(b - a) / r;
      const far = span < 0.8 && !nearScreen((p[0] + u[0]) / 2, (p[1] + u[1]) / 2, Math.abs(b - a) / 2, size);
      if (depth > 40 || far || (span < 0.8 && r * span * span / 8 < 0.08)) { out.push(u); return; }
      const m = (a + b) / 2, v = rim.at(m).p;
      split(a, p, m, v, depth + 1);
      split(m, v, b, u, depth + 1);
    };
    split(from, out[0], to, rim.at(to).p, 0);
    return out;
  }

  function splitBezier(b, t) {
    const mid = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const p1 = mid(b[0], b[1]), m = mid(b[1], b[2]), q2 = mid(b[2], b[3]), p2 = mid(p1, m), q1 = mid(m, q2), c = mid(p2, q1);
    return [[b[0], p1, p2, c], [c, q1, q2, b[3]]];
  }

  function bezierPoints(curve, size) {
    const out = [curve[0]];
    const split = (b, depth) => {
      const x = (b[0][0] + b[3][0]) / 2, y = (b[0][1] + b[3][1]) / 2;
      let reach = 0;
      b.forEach(p => { reach = Math.max(reach, Math.hypot(p[0] - x, p[1] - y)); });
      const bend = Math.max(
        Math.hypot(b[0][0] - 2 * b[1][0] + b[2][0], b[0][1] - 2 * b[1][1] + b[2][1]),
        Math.hypot(b[1][0] - 2 * b[2][0] + b[3][0], b[1][1] - 2 * b[2][1] + b[3][1]));
      if (depth > 40 || bend < 0.1 || !nearScreen(x, y, reach, size)) { out.push(b[3]); return; }
      splitBezier(b, 0.5).forEach(half => split(half, depth + 1));
    };
    split(curve, 0);
    return out;
  }

  // Where the entry curve crosses the middle axis of its sub-loop. The fill
  // ends there, the two ends of the line below it belong to the parent.
  function crossing(c) {
    const side = p => (p[0] - c.foot.p[0]) * c.foot.t[0] + (p[1] - c.foot.p[1]) * c.foot.t[1];
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if (side(splitBezier(c.entry, m)[0][3]) < 0) lo = m; else hi = m;
    }
    return hi;
  }

  // Points far outside the screen would overflow the browser's coordinates, so
  // lines and areas are cut off a little way beyond its edge.
  const MARGIN = 400;
  const wild = pts => pts.some(p => Math.abs(p[0]) > 8000 || Math.abs(p[1]) > 8000);
  const edges = size => [[0, -MARGIN, 1], [0, size.w + MARGIN, -1], [1, -MARGIN, 1], [1, size.h + MARGIN, -1]];

  function cut(p, q, axis, at) {
    const t = (at - p[axis]) / (q[axis] - p[axis]), r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    r[axis] = at;
    return r;
  }

  function clipArea(pts, size) {
    if (!wild(pts)) return pts;
    for (const [axis, at, sign] of edges(size)) {
      const out = [];
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length], pin = (p[axis] - at) * sign >= 0, qin = (q[axis] - at) * sign >= 0;
        if (pin) out.push(p);
        if (pin !== qin) out.push(cut(p, q, axis, at));
      });
      pts = out;
      if (!pts.length) break;
    }
    return pts;
  }

  function clipStroke(pts, size) {
    if (!wild(pts)) return [pts];
    const pieces = [];
    let piece = null;
    for (let i = 1; i < pts.length; i++) {
      let p = pts[i - 1], q = pts[i], seen = true;
      for (const [axis, at, sign] of edges(size)) {
        const pin = (p[axis] - at) * sign >= 0, qin = (q[axis] - at) * sign >= 0;
        if (!pin && !qin) { seen = false; break; }
        if (!pin) p = cut(p, q, axis, at); else if (!qin) q = cut(p, q, axis, at);
      }
      if (!seen) { piece = null; continue; }
      if (piece && piece[piece.length - 1] === p) piece.push(q); else pieces.push(piece = [p, q]);
    }
    return pieces;
  }

  // ------------------------------------------------------------- animation

  /*
   * Animated values live here, keyed by the path of a loop, and never in the
   * document. Values of loops that are not on screen are dropped, so they
   * appear settled the next time they come into view.
   */
  class Motion {
    constructor() {
      this.states = new Map();
      this.calm = global.matchMedia('(prefers-reduced-motion: reduce)');
    }

    begin(dt) {
      this.next = new Map();
      this.step = this.calm.matches ? 1 : 1 - Math.exp(-9 * Math.min(dt, 0.1));
      this.moving = false;
    }

    end() { this.states = this.next; }

    settle() { this.states = new Map(); }

    // Moves one value a step toward its goal. Differences below `close` are
    // invisible and end the movement.
    ease(state, key, goal, close) {
      const d = goal - state[key];
      if (Math.abs(d) <= close) { state[key] = goal; return; }
      state[key] += d * this.step;
      this.moving = true;
    }
  }

  // Returns the current place and size of each sub-loop on its parent's rim.
  function placeKids(motion, key, kids, goals) {
    if (!motion) return kids.map(kid => goals.get(kid.id));
    const old = motion.states.get(key), known = old && old.kids;
    // When a placement is made independent, all its sub-loops get new IDs. They
    // take over the places of the old ones instead of growing in again.
    const heirs = known && known.size === kids.length && !kids.some(k => known.has(k.id)) ? [...known.values()] : null;
    const state = { kids: new Map() };
    // A loop that joins a branch grows right at its point instead of sliding
    // there from its goal.
    const twin = (kid, i) => {
      const mate = known && (kid.fork ? kids[i - 1] : kids[i + 1] && kids[i + 1].fork && kids[i + 1]);
      return mate && known.has(mate.id) ? { f: known.get(mate.id).f, s: 0.001 } : null;
    };
    motion.next.set(key, Object.assign(state, old && old.root ? { root: old.root } : null));
    return kids.map((kid, i) => {
      const { f, s: size } = goals.get(kid.id);
      // A loop seen for the first time grows in, unless its parent is new on
      // screen as well.
      const place = (known && known.get(kid.id)) || (heirs && heirs[i]) || twin(kid, i) || (known ? { f, s: 0.001 } : { f, s: size });
      motion.ease(place, 'f', f, 1e-4);
      motion.ease(place, 's', size, 1e-4);
      state.kids.set(kid.id, place);
      return place;
    });
  }

  // ----------------------------------------------------------------- scene

  const toScreen = (view, size, x, y) => [(x - view.x) * view.z + size.w / 2, (y - view.y) * view.z + size.h / 2];
  const toWorld = (view, size, p) => [(p[0] - size.w / 2) / view.z + view.x, (p[1] - size.h / 2) / view.z + view.y];

  /*
   * Builds everything visible. `motion` may be null for a still picture.
   * `options.steady` names a free-standing loop that follows the pointer and
   * must not lag behind it; `options.held` names a loop that is being dragged.
   */
  function buildScene(doc, view, size, motion, options) {
    const M = Loops.model, opts = options || {};
    const scene = { roots: [], loops: [], byKey: new Map(), moving: false };

    const record = (data, parent) => {
      data.parent = parent;
      data.key = data.path.join('/');
      data.held = !!(parent && parent.held) || data.loop.id === opts.held;
      data.body = M.bodyOf(doc, data.loop);
      data.strokes = [];
      data.dashes = [];
      data.forks = [];
      data.subs = [];
      // The radius that inside loops leave for the name in the middle, and a
      // larger free circle off the middle, if there is one.
      data.clear = data.r;
      data.spare = null;
      if (parent) parent.subs.push(data);
      data.arrows = [];
      data.stretches = [];
      data.group.loops.push(data);
      scene.loops.push(data);
      scene.byKey.set(data.key, data);
      return data;
    };
    const stroke = (rec, pts) => { rec.strokes.push(...clipStroke(pts, size)); };

    // PLACEHOLDER: the shapes that make a loop look like it has no order, for
    // the part of its rim between two positions. The final look is undecided.
    // Only this function and drawAnyOrder() in render.js know about it.
    const anyOrderLook = (rec, first, last) => {
      rec.dashes = clipStroke(arcPoints(rec.rim, first, last, size), size);
    };

    // Returns the outline of the loop's area, which follows the line around the
    // foot of each sub-loop.
    const walk = rec => {
      const { rim, r, body } = rec, kids = body.kids, loose = body.anyOrder;
      const { points, goals, depth } = arrange(doc, kids, rec.kind), count = points.length;
      const placed = placeKids(motion, rec.key, kids, goals), L = rim.L, outline = [];
      const stretch = (a, b, key, i) => {
        const owner = key === 'after' ? points[i].loops[0] : rec.loop;
        const path = key === 'after' ? rec.path.concat(owner.id) : rec.path;
        rec.stretches.push({
          id: path.join('/') + ':' + key, key, path, rec, a, b, mid: rim.at((a + b) / 2),
          text: key === 'after' ? owner.after : body.lead
        });
      };
      const line = (a, b) => {
        const pts = arcPoints(rim, a, b, size);
        if (!loose) stroke(rec, pts);
        outline.push(...pts);
      };
      // The part of the rim that each point takes up.
      const gaps = [];
      let from = 0;
      points.forEach(point => {
        const places = point.loops.map((k, j) => placed[point.index + j]);
        const q = places[0].f * L, widest = NECK * r * Math.max(...places.map(p => p.s));
        gaps.push([q - widest, q + widest]);
        point.loops.forEach((k, j) => { if (k.inside && !rec.flat) rec.clear = Math.min(rec.clear, r * (1 - depth * places[j].s)); });
        // A loop too small to draw leaves no gap in the rim.
        const drawn = point.loops.map((loop, j) => ({ loop, r: places[j].s * r, q: places[j].f * L })).filter(d => d.r >= TINY);
        if (!drawn.length) return;
        // Of two loops, the smaller one takes off last and lands first.
        const neck = NECK * Math.min(...drawn.map(d => d.r));
        line(from, q - neck);
        from = q + neck;
        const foot = rim.at(q), feet = drawn.map(d => {
          const seen = nearScreen(foot.p[0], foot.p[1], (LIFT + REACH) * d.r, size);
          return seen ? sub(rec, d.loop, curl(rim, d.q, d.r, d.loop.inside), d.r) : null;
        });
        if (drawn.length > 1) rec.forks.push({ p: foot.p, r: neck });
        if (drawn.length === 1 && feet[0]) outline.push(...feet[0]);
        else outline.push(...arcPoints(rim, q - neck, q + neck, size));
      });
      line(from, L);
      const inner = rec.subs.filter(one => one.loop.inside);
      if (inner.length === 1 && !rec.flat) {
        const o = [inner[0].C[0] - rec.C[0], inner[0].C[1] - rec.C[1]], half = (r - rec.clear) / 2;
        rec.spare = { C: add(rec.C, o, -half / Math.hypot(o[0], o[1])), r: r - half };
      }

      const whole = rec.kind === 'ring' && count > 0;
      if (loose) {
        // The rim runs straight past its sub-loops and shows no direction. Only
        // the start and the end of an open line stay fixed.
        const ends = rec.flat && count > 0;
        const first = ends ? gaps[0][0] : 0, last = ends ? gaps[count - 1][1] : L;
        anyOrderLook(rec, first, last);
        if (ends) {
          stroke(rec, arcPoints(rim, 0, first, size));
          stroke(rec, arcPoints(rim, last, L, size));
          stretch(0, first, 'lead');
          stretch(last, L, 'after', count - 1);
        }
      } else {
        if (count && !whole) stretch(0, gaps[0][0], 'lead');
        for (let i = 1; i < count; i++) stretch(gaps[i - 1][1], gaps[i][0], 'after', i - 1);
        if (whole) {
          // The end and the start of a circle meet in one line. It belongs to
          // the last sub-loop; a label of its own for the start, left over from
          // when the loop was open, gets the second half.
          const a = gaps[count - 1][1], b = L + gaps[0][0];
          if (body.lead) {
            stretch(a, (a + b) / 2, 'after', count - 1);
            stretch((a + b) / 2, b, 'lead');
          } else stretch(a, b, 'after', count - 1);
        } else if (count) {
          stretch(gaps[count - 1][1], L, 'after', count - 1);
        } else if (rec.flat || body.lead) {
          stretch(0, L, 'lead');
        }
      }
      if (rec.stretches.length) rec.arrows = rec.stretches.map(s => ({ at: s.mid, len: s.b - s.a }));
      else if (!loose) rec.arrows = [{ at: rim.at(L / 2), len: L }];
      return outline;
    };

    // Returns the line at the foot of the sub-loop, which bounds the parent.
    const sub = (parent, loop, c, r) => {
      const rec = record({ loop, path: parent.path.concat(loop.id), group: parent.group, kind: 'curl', C: c.rim.C, r, rim: c.rim }, parent);
      const t = crossing(c);
      const [entryFoot, entryTop] = splitBezier(c.entry, t), [exitTop, exitFoot] = splitBezier(c.exit, 1 - t);
      const into = bezierPoints(entryTop, size), out = bezierPoints(exitTop, size);
      const up = bezierPoints(entryFoot, size), down = bezierPoints(exitFoot, size);
      // The line is drawn in the order of travel, the area once its outline is
      // known.
      stroke(rec, up.concat(into.slice(1)));
      const outline = walk(rec);
      stroke(rec, out.concat(down.slice(1)));
      rec.fill = clipArea(into.concat(outline, out), size);
      return up.concat(down);
    };

    if (motion) motion.begin(opts.dt === undefined ? 1 : opts.dt);
    // Without any known states this is the first picture, which starts settled.
    const first = motion && !motion.states.size;
    doc.roots.forEach(root => {
      const id = root.loop.id, count = M.pointsOf(M.bodyOf(doc, root.loop).kids).length, angle = ringStart(count);
      let place = { x: root.x, y: root.y, scale: 1, angle };
      if (motion) {
        const old = motion.states.get(id);
        if (old && old.root) place = old.root;
        else if (!first) place.scale = 0.2;
        if (opts.steady === id) { place.x = root.x; place.y = root.y; }
        motion.ease(place, 'x', root.x, 0.1 / view.z);
        motion.ease(place, 'y', root.y, 0.1 / view.z);
        motion.ease(place, 'scale', 1, 1e-3);
        motion.ease(place, 'angle', angle, 1e-4);
        motion.states.set(id, Object.assign({}, old, { root: place }));
      }
      const C = toScreen(view, size, place.x, place.y), z = view.z * place.scale;
      // Keeping the state of an unseen free-standing loop keeps it from
      // growing in when the user pans back to it.
      if (!nearScreen(C[0], C[1], 4.2 * LINE_SCALE * z, size)) {
        if (motion) motion.next.set(id, { root: place });
        return;
      }
      const group = { id, loops: [] };
      const rim = rootRim(C, z, root.open, place.angle);
      const rec = record({ loop: root.loop, path: [id], group, kind: root.open ? 'line' : 'ring', flat: root.open, C, r: rim.r, rim }, null);
      scene.roots.push(group);
      const outline = walk(rec);
      if (!root.open && rim.r >= TINY) rec.fill = clipArea(outline, size);
    });
    if (motion) { motion.end(); scene.moving = motion.moving; }
    return scene;
  }

  // ------------------------------------------------------------- positions

  // The settled world position of a loop, whether or not it is on screen.
  function locate(doc, path) {
    const M = Loops.model, chain = M.resolvePath(doc, path);
    if (!chain) return null;
    const root = M.findRoot(doc, path[0]);
    let kind = root.open ? 'line' : 'ring';
    let rim = rootRim([root.x, root.y], 1, root.open, ringStart(M.pointsOf(M.bodyOf(doc, root.loop).kids).length));
    for (let i = 1; i < chain.length; i++) {
      const goal = arrange(doc, M.bodyOf(doc, chain[i - 1]).kids, kind).goals.get(chain[i].id);
      rim = curl(rim, goal.f * rim.L, goal.s * rim.r, chain[i].inside).rim;
      kind = 'curl';
    }
    return { x: rim.C[0], y: rim.C[1], r: rim.r, flat: !!rim.flat };
  }

  // The world rectangle that a free-standing loop takes up.
  function rootBounds(doc, root) {
    const kids = Loops.model.bodyOf(doc, root.loop).kids, full = kids.some(k => !k.inside);
    if (root.open) {
      return { left: root.x - LINE / 2 - 10, right: root.x + LINE / 2 + 10, top: root.y - (full ? 235 : 60), bottom: root.y + (kids.some(k => k.inside) ? 265 : 60) };
    }
    const R = RING * (full ? 2.1 : 1.1);
    return { left: root.x - R, right: root.x + R, top: root.y - R, bottom: root.y + R };
  }

  /*
   * Where a pointer is on a rim, for dragging: the position `v` along it, where
   * the slots of n points lie evenly spread over 0 to 1, and the side. On a
   * ring, v is measured from the top and wraps around.
   */
  function pointerOn(rec, m) {
    if (rec.flat) return { v: (m[0] - rec.rim.at(0).p[0]) / rec.rim.L, depth: (m[1] - rec.C[1]) / rec.r };
    const x = m[0] - rec.C[0], y = m[1] - rec.C[1], T = 2 * PI, turn = v => ((v % T) + T) % T;
    const depth = 1 - Math.hypot(x, y) / rec.r, a = Math.atan2(y, x);
    if (rec.kind === 'ring') return { v: turn(a + PI / 2) / T, depth };
    const deg = turn(rec.rim.turn * (a - rec.rim.a0)) * 180 / PI;
    // Angles near the foot past the end of the line count as its start.
    return { v: ((deg > 310 ? deg - 360 : deg) - 10) / 240, depth };
  }

  // The same position for point i of n, and the signed way from one to another.
  const pointAt = (rec, i, n) => (rec.kind === 'ring' ? i / n : (i + 0.5) / n);
  function wayTo(rec, from, to) {
    const d = to - from;
    return rec.kind === 'ring' ? d - Math.round(d) : d;
  }

  // The point closest to a position, out of n, and the gap between points that
  // it is in. Gap i is the one before point i.
  function nearestPoint(rec, v, n) {
    return rec.kind === 'ring' ? Math.round(v * n) % n : clamp(Math.floor(v * n), 0, n - 1);
  }
  function gapAt(rec, v, n) {
    return rec.kind === 'ring' ? (n ? Math.floor(v * n) % n + 1 : 0) : clamp(Math.round(v * n), 0, n);
  }

  Loops.layout = {
    RING, LINE, LINE_SCALE, Motion, buildScene, locate, rootBounds, pointerOn, pointAt, wayTo, nearestPoint, gapAt,
    toScreen, toWorld, arcPoints, clipStroke, clamp
  };
})(window);
