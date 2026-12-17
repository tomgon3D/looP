/*
 * Turns a document into shapes. Every drawing is one continuous line: a circle
 * or a straight line that curls outward into each sub-loop and comes back, and
 * every sub-loop does the same on its own rim.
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
  function curl(rim, q, r) {
    const B = rim.at(q), A = rim.at(q - NECK * r), Z = rim.at(q + NECK * r);
    const C = add(B.p, B.o, LIFT * r), c = Math.cos(FOOT), s = Math.sin(FOOT);
    const mix = (x, y) => [x * B.o[0] + y * B.t[0], x * B.o[1] + y * B.t[1]];
    const d1 = mix(-c, s), d2 = mix(-c, -s), t1 = mix(s, c), t2 = mix(-s, c);
    const Q1 = add(C, d1, r), Q2 = add(C, d2, r), k = 0.8 * r;
    // Crossing over at the foot is what makes the direction flip on each level.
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
  function placeKids(motion, key, kids, kind) {
    const count = kids.length, size = slotSize(count, kind);
    if (!motion) return kids.map((kid, i) => ({ f: slotAt(i, count, kind), s: size }));
    const old = motion.states.get(key), known = old && old.kids;
    // When a placement is made independent, all its sub-loops get new IDs. They
    // take over the places of the old ones instead of growing in again.
    const heirs = known && known.size === count && !kids.some(k => known.has(k.id)) ? [...known.values()] : null;
    const state = { kids: new Map() };
    motion.next.set(key, Object.assign(state, old && old.root ? { root: old.root } : null));
    return kids.map((kid, i) => {
      const f = slotAt(i, count, kind);
      // A loop seen for the first time grows in, unless its parent is new on
      // screen as well.
      const place = (known && known.get(kid.id)) || (heirs && heirs[i]) || (known ? { f, s: 0.001 } : { f, s: size });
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
      data.arrows = [];
      data.stretches = [];
      data.group.loops.push(data);
      scene.loops.push(data);
      scene.byKey.set(data.key, data);
      return data;
    };
    const stroke = (rec, pts) => { rec.strokes.push(...clipStroke(pts, size)); };

    const walk = rec => {
      const { rim, r, body } = rec, kids = body.kids, count = kids.length;
      const places = placeKids(motion, rec.key, kids, rec.kind);
      const stretch = (a, b, key, i) => {
        const owner = key === 'after' ? kids[i] : rec.loop;
        const path = key === 'after' ? rec.path.concat(owner.id) : rec.path;
        rec.stretches.push({
          id: path.join('/') + ':' + key, key, path, rec, a, b, mid: rim.at((a + b) / 2),
          // Where a loop goes that is inserted at this line.
          index: key === 'after' ? i + 1 : 0,
          text: key === 'after' ? owner.after : body.lead
        });
      };
      const gaps = places.map(p => [p.f * rim.L - NECK * p.s * r, p.f * rim.L + NECK * p.s * r]);
      let from = 0;
      places.forEach((place, i) => {
        const kr = place.s * r;
        // A loop too small to draw leaves no gap in the rim.
        if (kr < TINY) return;
        stroke(rec, arcPoints(rim, from, gaps[i][0], size));
        from = gaps[i][1];
        const q = place.f * rim.L, foot = rim.at(q).p;
        if (nearScreen(foot[0], foot[1], (LIFT + REACH) * kr, size)) sub(rec, kids[i], curl(rim, q, kr), kr);
      });
      stroke(rec, arcPoints(rim, from, rim.L, size));

      const whole = rec.kind === 'ring' && count > 0;
      if (count && !whole) stretch(0, gaps[0][0], 'lead');
      for (let i = 1; i < count; i++) stretch(gaps[i - 1][1], gaps[i][0], 'after', i - 1);
      if (whole) {
        // The end and the start of a circle meet in one line. It belongs to the
        // last sub-loop; a label of its own for the start, left over from when
        // the loop was open, gets the second half.
        const a = gaps[count - 1][1], b = rim.L + gaps[0][0];
        if (body.lead) {
          stretch(a, (a + b) / 2, 'after', count - 1);
          stretch((a + b) / 2, b, 'lead');
        } else stretch(a, b, 'after', count - 1);
      } else if (count) {
        stretch(gaps[count - 1][1], rim.L, 'after', count - 1);
      } else if (rec.flat || body.lead) {
        stretch(0, rim.L, 'lead');
      }
      rec.arrows = rec.stretches.length
        ? rec.stretches.map(s => ({ at: s.mid, len: s.b - s.a })) : [{ at: rim.at(rim.L / 2), len: rim.L }];
    };

    const sub = (parent, loop, c, r) => {
      const rec = record({ loop, path: parent.path.concat(loop.id), group: parent.group, kind: 'curl', C: c.rim.C, r, rim: c.rim }, parent);
      const t = crossing(c);
      const [entryFoot, entryTop] = splitBezier(c.entry, t), [exitTop, exitFoot] = splitBezier(c.exit, 1 - t);
      const into = bezierPoints(entryTop, size), out = bezierPoints(exitTop, size);
      rec.fill = clipArea(into.concat(arcPoints(c.rim, 0, c.rim.L, size), out), size);
      stroke(rec, bezierPoints(entryFoot, size).concat(into.slice(1)));
      walk(rec);
      stroke(rec, out.concat(bezierPoints(exitFoot, size).slice(1)));
    };

    if (motion) motion.begin(opts.dt === undefined ? 1 : opts.dt);
    // Without any known states this is the first picture, which starts settled.
    const first = motion && !motion.states.size;
    doc.roots.forEach(root => {
      const id = root.loop.id, count = M.bodyOf(doc, root.loop).kids.length, angle = ringStart(count);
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
      if (!root.open && rim.r >= TINY) rec.fill = clipArea(arcPoints(rim, 0, rim.L, size), size);
      walk(rec);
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
    let rim = rootRim([root.x, root.y], 1, root.open, ringStart(M.bodyOf(doc, root.loop).kids.length));
    for (let i = 1; i < chain.length; i++) {
      const kids = M.bodyOf(doc, chain[i - 1]).kids;
      rim = curl(rim, slotAt(kids.indexOf(chain[i]), kids.length, kind) * rim.L, slotSize(kids.length, kind) * rim.r).rim;
      kind = 'curl';
    }
    return { x: rim.C[0], y: rim.C[1], r: rim.r, flat: !!rim.flat };
  }

  // The world rectangle that a free-standing loop takes up.
  function rootBounds(doc, root) {
    const full = Loops.model.bodyOf(doc, root.loop).kids.length > 0;
    if (root.open) {
      return { left: root.x - LINE / 2 - 10, right: root.x + LINE / 2 + 10, top: root.y - (full ? 235 : 60), bottom: root.y + 60 };
    }
    const R = RING * (full ? 2.1 : 1.1);
    return { left: root.x - R, right: root.x + R, top: root.y - R, bottom: root.y + R };
  }

  // The slot that a pointer position stands for, out of `count` slots.
  function slotUnder(rec, m, count) {
    const pick = v => clamp(Math.floor(v), 0, count - 1), T = 2 * PI;
    if (rec.flat) return pick((m[0] - rec.rim.at(0).p[0]) / rec.rim.L * count);
    const a = Math.atan2(m[1] - rec.C[1], m[0] - rec.C[0]), turn = v => ((v % T) + T) % T;
    if (rec.kind === 'ring') return pick(turn(a - ringStart(count)) / T * count);
    const deg = turn(rec.rim.turn * (a - rec.rim.a0)) * 180 / PI;
    // Angles near the foot past the end of the line count as its start.
    return pick(((deg > 310 ? 0 : deg) - 10) / (240 / count));
  }

  Loops.layout = {
    RING, LINE, LINE_SCALE, Motion, buildScene, locate, rootBounds, slotUnder, slotSize, slotAt,
    toScreen, toWorld, arcPoints, clipStroke, clamp
  };
})(window);
