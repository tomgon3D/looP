/*
 * Turns a document into shapes. Every drawing is one continuous line: a circle
 * or a straight line that curls into each sub-loop and comes back, and every
 * sub-loop does the same on its own rim. Curls go outward or, for an inside
 * loop, inward. On an open line, inside means below.
 *
 * An any-order loop looks different: its line becomes a stem that fans out to
 * the sub-loops, and its rim is only a background. The shape of the fan is in
 * the section "fan".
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

  /*
   * The goal of each sub-loop on its parent's rim: the point `f`, the size `s`,
   * the height `h` of its center above the rim (negative inside) and the angle
   * `d` by which it stands beside its point. All but `f` and `d` are in units of
   * the parent's radius. Both halves of a branch share a point.
   */
  function arrange(doc, kids, kind, loose) {
    const M = Loops.model, points = M.pointsOf(kids), count = points.length, goals = new Map();
    const full = kids.some(k => k.inside && M.bodyOf(doc, k).kids.some(sub => !sub.inside));
    const outer = slotSize(count, kind), inner = insideSize(count, kind, full), fan = loose && kind !== 'line';
    points.forEach((point, i) => point.loops.forEach(k => {
      const goal = { f: slotAt(i, count, kind), s: k.inside ? inner : outer, d: 0 };
      goal.h = goal.s * (loose ? FAN.lift : LIFT) * (k.inside ? -1 : 1);
      if (fan && k.inside) fanInside(goal, point.loops.length > 1, full, count, goal.f);
      goals.set(k.id, goal);
    }));
    // How far an inside loop reaches from its center toward the parent's, in its
    // own radii. Its outside sub-loops add to that; in a fan they mostly point
    // the other way.
    const extent = full ? (fan ? 1.15 : 2.2) : 1;
    return { points, goals, extent };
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
  // `up` points from the foot of a circle to its center, `bend` is the curvature.
  function circleRim(C, r, a0, turn, L, up) {
    return {
      C, r, a0, turn, L, up, bend: turn / r,
      at(q) {
        const a = a0 + turn * q / r, o = [Math.cos(a), Math.sin(a)];
        return { p: add(C, o, r), o, t: [-turn * o[1], turn * o[0]] };
      }
    };
  }

  function lineRim(C, z) {
    const x = C[0] - LINE / 2 * z;
    return { C, r: LINE_SCALE * z, flat: true, bend: 0, L: LINE * z, at: q => ({ p: [x + q, C[1]], o: [0, -1], t: [1, 0] }) };
  }

  // An any-order circle stands on a foot like a sub-loop, at the bottom, where
  // it would attach if it were nested.
  function rootRim(C, z, open, angle, loose) {
    if (open) return lineRim(C, z);
    const r = RING * z;
    return loose ? circleRim(C, r, PI / 2 + FOOT, 1, (2 * PI - 2 * FOOT) * r, [0, -1]) : circleRim(C, r, angle, 1, 2 * PI * r, [0, -1]);
  }

  /*
   * A smooth transition: a curve of degree five with a given position,
   * direction and curvature at both ends, as Bezier control points. Pieces that
   * share these values at a joint meet without a visible corner (G2).
   */
  function joint(p, t, bend, q, u, bendEnd, length) {
    const pull = (dir, k) => [-dir[1] * k * length * length / 20, dir[0] * k * length * length / 20];
    return [
      p, add(p, t, length / 5), add(add(p, t, 0.4 * length), pull(t, bend), 1),
      add(add(q, u, -0.4 * length), pull(u, bendEnd), 1), add(q, u, -length / 5), q
    ];
  }

  // A circle of radius r around C whose foot points against `up`. `side` is 1 if
  // the line enters it on the side that the vector `t` points to, otherwise -1.
  function ringOn(C, r, up, t, side) {
    const c = Math.cos(FOOT), s = Math.sin(FOOT) * side, mix = (x, y) => [x * up[0] + y * t[0], x * up[1] + y * t[1]];
    const d1 = mix(-c, s), d2 = mix(-c, -s), t1 = mix(s * side, c * side), t2 = mix(-s * side, c * side);
    const turn = dot([-d1[1], d1[0]], t1) > 0 ? 1 : -1;
    return {
      rim: circleRim(C, r, Math.atan2(d1[1], d1[0]), turn, (2 * PI - 2 * FOOT) * r, up),
      first: add(C, d1, r), last: add(C, d2, r), t1, t2
    };
  }

  // How long the curves into and out of a loop are drawn out, in its radii.
  const SWING = 1.75;

  /*
   * Attaches a sub-loop of radius r at distance q on a rim, with its center at
   * the height h. Returns its own rim and the curves that lead into and out of
   * it. Crossing over at the foot is what makes an outside loop turn the other
   * way than its parent. An inside loop turns the same way.
   */
  function curl(rim, q, r, h, inside, loose) {
    const B = rim.at(q), A = rim.at(q - NECK * r), Z = rim.at(q + NECK * r);
    const up = inside ? [-B.o[0], -B.o[1]] : B.o, C = add(B.p, B.o, h);
    const on = ringOn(C, r, up, B.t, 1);
    if (loose) return stemFrom(on.rim, A, Z, rim.bend);
    return {
      rim: on.rim, foot: B, axis: B.t, crosses: true,
      entry: joint(A.p, A.t, rim.bend, on.first, on.t1, on.rim.bend, SWING * r),
      exit: joint(on.last, on.t2, on.rim.bend, Z.p, Z.t, rim.bend, SWING * r)
    };
  }

  // ------------------------------------------------------------------- fan

  // PLACEHOLDER: the final look of any-order loops is open, see docs/PLAN.md.
  // Everything about the look of any-order loops is in this section and in
  // drawFan() of render.js. Lengths are in units of the radius of the loop that
  // they belong to.
  const FAN = {
    // From the center down to the hub, where the fan lines start.
    hub: 0.7,
    // From the end of a fan line to the center of the sub-loop it leads to.
    lift: 1.6,
    // Free space between an inside loop and the rim.
    rim: 0.05,
    // From the fork of a branch to the height of the inside loop's center.
    fork: 1.3,
    // Half of the gap in the rim where a line passes over it, and its limit in
    // pixels.
    gap: 0.06, gapMax: 7
  };
  // Fan lines get thinner as their number grows.
  const fanWeight = count => clamp(0.95 - 0.035 * count, 0.45, 0.85);

  const hubOf = rim => add(rim.C, rim.up, -FAN.hub * rim.r);

  // Inside loops stand upright in front of the rim, so that fan lines reach
  // them from the middle. In a branch, they step aside for the line that goes on
  // to the outside loop.
  function fanInside(goal, paired, full, count, f) {
    if (full) goal.s = Math.min(goal.s, 0.26 * Math.sin(PI / Math.max(1.5 * count, 2)));
    goal.h = -(goal.s * (full ? 2.35 : 1) + FAN.rim);
    // Toward the top of the fan, away from its foot.
    if (paired) goal.d = Math.asin(Math.min(0.9, goal.s * (full ? 2.3 : 1.4) / (1 + goal.h))) * (f > 0.5 ? -1 : 1);
  }

  // The line bends up into the stem of an any-order loop and back down from it.
  function stemFrom(rim, A, Z, bend) {
    const hub = hubOf(rim), down = [-rim.up[0], -rim.up[1]], length = 1.35 * rim.r;
    return {
      rim, entry: joint(A.p, A.t, bend, hub, rim.up, 0, length), exit: joint(hub, down, 0, Z.p, Z.t, bend, length)
    };
  }

  /*
   * Attaches a sub-loop to an any-order parent. The line runs straight into the
   * loop at `start` and comes back there, so nothing crosses. `fork` is where a
   * branch divides, if `paired`.
   */
  function drop(rim, q, r, place, inside, loose, paired) {
    const B = rim.at(q);
    let start = B.p, C = add(B.p, B.o, place.h * rim.r), into = B.o, up = B.o, t = B.t, fork = null;
    if (rim.flat) {
      if (inside) into = up = [-B.o[0], -B.o[1]];
      if (paired) fork = B.p;
    } else if (inside || paired) {
      if (paired) {
        const high = paired.h * rim.r - FAN.fork * paired.s * rim.r;
        fork = add(B.p, B.o, Math.max(high, -0.8 * rim.r));
      }
      if (inside) {
        const beside = rim.at(q + place.d * rim.r);
        C = add(beside.p, beside.o, place.h * rim.r);
        start = fork || add(C, B.o, -FAN.lift * r);
        const way = add(C, start, -1), far = Math.hypot(way[0], way[1]) || 1;
        up = [way[0] / far, way[1] / far];
        t = dot([-up[1], up[0]], B.t) > 0 ? [-up[1], up[0]] : [up[1], -up[0]];
      }
    }
    const on = ringOn(C, r, up, t, inside && !rim.flat ? -1 : 1), back = [-into[0], -into[1]];
    if (loose) {
      const hub = hubOf(on.rim), far = Math.hypot(hub[0] - start[0], hub[1] - start[1]);
      return { rim: on.rim, start, into, fork, entry: joint(start, into, 0, hub, on.rim.up, 0, far), exit: null };
    }
    return {
      rim: on.rim, start, into, fork,
      entry: joint(start, into, 0, on.first, on.t1, on.rim.bend, 1.35 * r),
      exit: joint(on.last, on.t2, on.rim.bend, start, back, 0, 1.35 * r)
    };
  }

  // The line from the hub to the start of a sub-loop, or to a fork.
  function fanLine(rim, end, into) {
    const hub = hubOf(rim);
    return joint(hub, rim.up, 0, end, into, 0, 1.15 * Math.hypot(end[0] - hub[0], end[1] - hub[1]));
  }

  // The angle from the foot at which the curve into the stem passes over the rim.
  function stemAngle(rim, entry) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2, p = splitBezier(entry, m)[0][5];
      if (Math.hypot(p[0] - rim.C[0], p[1] - rim.C[1]) > rim.r) lo = m; else hi = m;
    }
    const p = splitBezier(entry, hi)[0][5], v = add(p, rim.C, -1);
    return Math.acos(clamp(-dot(v, rim.up) / rim.r, -1, 1));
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
    const left = [b[0]], right = [b[b.length - 1]];
    for (let row = b; row.length > 1;) {
      const next = [];
      for (let i = 1; i < row.length; i++) {
        next.push([row[i - 1][0] + (row[i][0] - row[i - 1][0]) * t, row[i - 1][1] + (row[i][1] - row[i - 1][1]) * t]);
      }
      left.push(next[0]);
      right.unshift(next[next.length - 1]);
      row = next;
    }
    return [left, right];
  }

  function bezierPoints(curve, size) {
    const out = [curve[0]];
    const split = (b, depth) => {
      const end = b[b.length - 1], x = (b[0][0] + end[0]) / 2, y = (b[0][1] + end[1]) / 2;
      let reach = 0, bend = 0;
      b.forEach((p, i) => {
        reach = Math.max(reach, Math.hypot(p[0] - x, p[1] - y));
        if (i > 1) bend = Math.max(bend, Math.hypot(p[0] - 2 * b[i - 1][0] + b[i - 2][0], p[1] - 2 * b[i - 1][1] + b[i - 2][1]));
      });
      if (depth > 40 || bend < 0.04 || !nearScreen(x, y, reach, size)) { out.push(end); return; }
      splitBezier(b, 0.5).forEach(half => split(half, depth + 1));
    };
    split(curve, 0);
    return out;
  }

  // Where the entry curve crosses the middle axis of its sub-loop, and with it
  // the exit curve. Up to there, the area below the line is the parent's.
  function crossing(c) {
    const side = p => (p[0] - c.foot.p[0]) * c.axis[0] + (p[1] - c.foot.p[1]) * c.axis[1];
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if (side(splitBezier(c.entry, m)[0][5]) < 0) lo = m; else hi = m;
    }
    return hi;
  }

  // ------------------------------------------------------------- crossings

  // The width of a line on screen, which depends on the size of its loop.
  const lineWidth = r => clamp(0.35 * Math.sqrt(r), 0.5, 2.2);

  /*
   * Where lines cross, the earlier pass is the lower one and gets a gap, like in
   * a drawing of a knot. Returns half the length of the gap along the lower
   * line, or 0 for loops so small that it would look like a broken line.
   */
  function gapAtCrossing(r, lower, upper) {
    if (r < 12) return 0;
    const a = add(lower[1], lower[0], -1), b = add(upper[1], upper[0], -1), width = lineWidth(r);
    const sine = Math.abs(a[0] * b[1] - a[1] * b[0]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]));
    // The ends of the line are round, which takes half its width off the gap.
    return (width / 2 + Math.min(3, r * 0.08)) / Math.max(sine, 0.4) + width / 2;
  }

  // Takes a length off the start of a line.
  function shorten(pts, length) {
    for (let i = 1; length > 0 && i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d > length) return [[p[0] + (q[0] - p[0]) * length / d, p[1] + (q[1] - p[1]) * length / d], ...pts.slice(i)];
      length -= d;
    }
    return length > 0 ? pts.slice(-1) : pts;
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
  function placeKids(motion, key, kids, goals, rim) {
    if (!motion) return kids.map(kid => goals.get(kid.id));
    const old = motion.states.get(key), known = old && old.kids, span = rim.L / rim.r;
    // Switching the order of a free-standing circle changes where its line
    // starts. The sub-loops keep their angle and move on from there.
    if (known && old.arc && !rim.flat && Math.abs(old.arc.span - span) > 0.01) {
      known.forEach(place => {
        const a = old.arc.a0 + old.arc.turn * place.f * old.arc.span, T = 2 * PI;
        place.f = ((((a - rim.a0) * rim.turn) % T + T) % T) / span;
      });
    }
    // When a placement is made independent, all its sub-loops get new IDs. They
    // take over the places of the old ones instead of growing in again.
    const heirs = known && known.size === kids.length && !kids.some(k => known.has(k.id)) ? [...known.values()] : null;
    const state = { kids: new Map(), arc: rim.flat ? null : { a0: rim.a0, turn: rim.turn, span } };
    // A loop that joins a branch grows right at its point instead of sliding
    // there from its goal.
    const twin = (kid, i) => {
      const mate = known && (kid.fork ? kids[i - 1] : kids[i + 1] && kids[i + 1].fork && kids[i + 1]);
      return mate && known.has(mate.id) ? known.get(mate.id).f : null;
    };
    motion.next.set(key, Object.assign(state, old && old.root ? { root: old.root } : null));
    return kids.map((kid, i) => {
      const goal = goals.get(kid.id);
      let place = (known && known.get(kid.id)) || (heirs && heirs[i]);
      if (!place) {
        place = Object.assign({}, goal);
        // A loop seen for the first time grows in, unless its parent is new on
        // screen as well.
        if (known) {
          const f = twin(kid, i);
          Object.assign(place, { f: f === null ? goal.f : f, s: 0.001, h: goal.h * 0.001 / goal.s });
        }
      } else if (place.h * goal.h < 0) {
        // Changing sides happens at once, so that no loop crosses the rim.
        place.h = goal.h * place.s / goal.s;
      }
      ['f', 's', 'h', 'd'].forEach(value => motion.ease(place, value, goal[value], 1e-4));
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
      // The rim and the lines of an any-order loop.
      data.weak = [];
      data.fan = [];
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

    const isLoose = loop => {
      const body = M.bodyOf(doc, loop);
      return body.anyOrder && body.kids.length > 0;
    };

    // Draws the sub-loops of a loop, and what the line does between them.
    // Returns the outline of the loop's area, which follows the line around the
    // foot of each sub-loop, so that the color reaches the line everywhere.
    const walk = rec => {
      const { rim, r, body } = rec, kids = body.kids;
      const { points, goals, extent } = arrange(doc, kids, rec.kind, rec.loose), count = points.length;
      const placed = placeKids(motion, rec.key, kids, goals, rim);
      const spots = points.map(point => {
        const places = point.loops.map((k, j) => placed[point.index + j]);
        point.loops.forEach((k, j) => {
          if (k.inside && !rec.flat) rec.clear = Math.min(rec.clear, r * (1 + places[j].h - extent * places[j].s));
        });
        const q = places[0].f * rim.L, reach = NECK * r * Math.max(...places.map(p => p.s));
        // Loops too small to draw leave no trace on the rim.
        const drawn = point.loops.map((loop, j) => ({ loop, place: places[j], r: places[j].s * r })).filter(d => d.r >= TINY);
        drawn.forEach(d => { d.seen = nearScreen(...rim.at(q).p, (LIFT + REACH) * d.r + (rec.loose ? r : 0), size); });
        return { q, reach, drawn };
      });
      const outline = rec.loose && !rec.flat ? walkFan(rec, spots) : walkRim(rec, spots);

      const inner = rec.subs.filter(one => one.loop.inside);
      if (inner.length === 1 && !rec.flat) {
        const o = [inner[0].C[0] - rec.C[0], inner[0].C[1] - rec.C[1]], half = (r - rec.clear) / 2;
        rec.spare = { C: add(rec.C, o, -half / Math.hypot(o[0], o[1])), r: r - half };
      }
      if (!rec.loose || rec.flat) label(rec, points, spots.map(spot => [spot.q - spot.reach, spot.q + spot.reach]), count);
      return outline;
    };

    // The stretches of line between the sub-loops, with their labels and arrows.
    const label = (rec, points, gaps, count) => {
      const { rim, body } = rec, L = rim.L, whole = rec.kind === 'ring' && count > 0;
      const stretch = (a, b, key, i) => {
        const owner = key === 'after' ? points[i].loops[0] : rec.loop;
        const path = key === 'after' ? rec.path.concat(owner.id) : rec.path;
        rec.stretches.push({
          id: path.join('/') + ':' + key, key, path, rec, a, b, mid: rim.at((a + b) / 2),
          text: key === 'after' ? owner.after : body.lead
        });
      };
      if (count && !whole) stretch(0, gaps[0][0], 'lead');
      // Between sub-loops in any order there is no line to label.
      if (!rec.loose) for (let i = 1; i < count; i++) stretch(gaps[i - 1][1], gaps[i][0], 'after', i - 1);
      if (whole) {
        // The end and the start of a circle meet in one line. It belongs to the
        // last sub-loop; a label of its own for the start, left over from when
        // the loop was open, gets the second half.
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
      rec.arrows = rec.stretches.length
        ? rec.stretches.map(s => ({ spots: [s.mid], len: s.b - s.a })) : [{ spots: [rim.at(L / 2)], len: L }];
    };

    // The ordinary line, which curls into one sub-loop after the other.
    const walkRim = (rec, spots) => {
      const { rim, r } = rec, outline = [];
      const last = spots.length - 1;
      // `from` is where the line continues, `edge` where the area does.
      let from = 0, edge = 0;
      spots.forEach(({ q, reach, drawn }, i) => {
        if (rec.loose) {
          // An open line in any order: start and end are ordinary, the part in
          // between is only background, and the sub-loops hang on it as drops.
          if (i === 0) stroke(rec, arcPoints(rim, 0, q - reach, size));
          if (i === last) {
            rec.weak.push(...clipStroke(arcPoints(rim, spots[0].q - spots[0].reach, q + reach, size), size));
            from = q + reach;
          }
          drawn.forEach(d => {
            const c = drop(rim, q, d.r, d.place, d.loop.inside, isLoose(d.loop), drawn.length > 1 ? d.place : null);
            if (d.seen) sub(rec, d.loop, c, d.r, 1);
          });
          if (drawn.length > 1) rec.forks.push({ p: rim.at(q).p, r: NECK * drawn[0].r });
          return;
        }
        if (!drawn.length) return;
        // Of two loops, the smaller one takes off last and lands first.
        const neck = NECK * Math.min(...drawn.map(d => d.r));
        stroke(rec, arcPoints(rim, from, q - neck, size));
        from = q + neck;
        // The area ends at the line of the outside loop, if there is one.
        const border = drawn.find(d => !d.loop.inside) || drawn[0];
        drawn.forEach(d => {
          const foot = d.seen && sub(rec, d.loop, curl(rim, q, d.r, d.place.h * r, d.loop.inside, isLoose(d.loop)), d.r, 1);
          if (foot && d === border) {
            outline.push(...arcPoints(rim, edge, q - NECK * d.r, size), ...foot);
            edge = q + NECK * d.r;
          }
        });
        if (drawn.length > 1) rec.forks.push({ p: rim.at(q).p, r: neck });
      });
      stroke(rec, arcPoints(rim, from, rim.L, size));
      outline.push(...arcPoints(rim, edge, rim.L, size));
      return outline;
    };

    // The line of an any-order loop, which fans out to all sub-loops at once.
    const walkFan = (rec, spots) => {
      const { rim, r } = rec, weight = fanWeight(spots.length), gap = Math.min(FAN.gapMax, FAN.gap * r) * weight;
      rec.fanWeight = weight;
      let from = (rec.stemAngle - FOOT) * r + gap;
      spots.forEach(({ q, drawn }) => {
        if (!drawn.length) return;
        const inner = drawn.length > 1 ? drawn.find(d => d.loop.inside).place : null;
        const shapes = drawn.map(d => drop(rim, q, d.r, d.place, d.loop.inside, isLoose(d.loop), inner));
        const { fork, start } = shapes[0], curve = fanLine(rim, fork || start, rim.at(q).o), pts = bezierPoints(curve, size);
        const outer = drawn.findIndex(d => !d.loop.inside);
        if (fork) {
          rec.forks.push({ p: fork, r: NECK * drawn[0].r });
          pts.push(shapes[outer].start);
        }
        rec.fan.push({ pieces: clipStroke(pts, size), held: drawn.every(d => d.loop.id === opts.held) });
        // Where the arrow goes; the first place that the name leaves free.
        rec.arrows.push({
          len: Math.hypot(curve[5][0] - curve[0][0], curve[5][1] - curve[0][1]), size: Math.max(0.6, weight),
          spots: [0.675, 0.8, 0.5, 0.9].map(t => {
            const [, rest] = splitBezier(curve, t), way = add(rest[1], rest[0], -1), far = Math.hypot(way[0], way[1]) || 1;
            const dir = [way[0] / far, way[1] / far];
            return { p: rest[0], t: dir, o: [-dir[1], dir[0]] };
          })
        });
        if (outer >= 0) {
          rec.weak.push(...clipStroke(arcPoints(rim, from, q - gap, size), size));
          from = q + gap;
        }
        drawn.forEach((d, j) => { if (d.seen) sub(rec, d.loop, shapes[j], d.r, weight); });
      });
      rec.weak.push(...clipStroke(arcPoints(rim, from, rim.L + (FOOT - rec.stemAngle) * r - gap, size), size));
      return arcPoints(rim, 0, 2 * PI * r, size);
    };

    // Returns the line at the foot of the sub-loop, which bounds the parent.
    const sub = (parent, loop, c, r, weight) => {
      const loose = isLoose(loop);
      const rec = record({
        loop, path: parent.path.concat(loop.id), group: parent.group, kind: 'curl', C: c.rim.C, r, rim: c.rim, loose, weight, stemAngle: 0
      }, parent);
      const into = bezierPoints(c.entry, size), out = c.exit ? bezierPoints(c.exit, size) : [];
      if (loose) {
        // The line goes into the stem and back out, next to or on itself.
        stroke(rec, into);
        if (out.length) {
          stroke(rec, out);
          rec.stemAngle = stemAngle(c.rim, c.entry);
        }
        rec.fill = clipArea(walk(rec), size);
        return into.concat(out);
      }
      if (!c.crosses) {
        stroke(rec, into);
        rec.fill = clipArea(into.concat(walk(rec), out), size);
        stroke(rec, out);
        return [];
      }
      const t = crossing(c), [entryFoot, entryTop] = splitBezier(c.entry, t), [exitTop, exitFoot] = splitBezier(c.exit, 1 - t);
      const up = bezierPoints(entryFoot, size), over = bezierPoints(entryTop, size), down = bezierPoints(exitFoot, size);
      // The way in passes below the way out.
      const gap = gapAtCrossing(r, entryTop, exitFoot);
      if (gap) {
        stroke(rec, shorten(up.slice().reverse(), gap).reverse());
        stroke(rec, shorten(over, gap));
      } else stroke(rec, into);
      // The line is drawn in the order of travel, the area once its outline is
      // known.
      const outline = walk(rec);
      stroke(rec, out);
      rec.fill = clipArea(over.concat(outline, bezierPoints(exitTop, size)), size);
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
      const loose = isLoose(root.loop), rim = rootRim(C, z, root.open, place.angle, loose);
      const rec = record({ loop: root.loop, path: [id], group, kind: root.open ? 'line' : loose ? 'curl' : 'ring', flat: root.open, C, r: rim.r, rim, loose, weight: 1, stemAngle: 0 }, null);
      scene.roots.push(group);
      if (loose && !root.open) stroke(rec, [add(C, rim.up, -rim.r), hubOf(rim)]);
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
    const looseAt = i => { const body = M.bodyOf(doc, chain[i]); return body.anyOrder && body.kids.length > 0; };
    let loose = looseAt(0), kind = root.open ? 'line' : loose ? 'curl' : 'ring';
    let rim = rootRim([root.x, root.y], 1, root.open, ringStart(M.pointsOf(M.bodyOf(doc, root.loop).kids).length), loose);
    for (let i = 1; i < chain.length; i++) {
      const kids = M.bodyOf(doc, chain[i - 1]).kids, kid = chain[i], goals = arrange(doc, kids, kind, loose).goals;
      const goal = goals.get(kid.id), mate = M.partnerOf(kids, kid.id), q = goal.f * rim.L, r = goal.s * rim.r;
      const parentLoose = loose;
      loose = looseAt(i);
      rim = (parentLoose ? drop(rim, q, r, goal, kid.inside, loose, mate && (kid.inside ? goal : goals.get(mate.id)))
        : curl(rim, q, r, goal.h * rim.r, kid.inside, loose)).rim;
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
    toScreen, toWorld, arcPoints, clipStroke, clamp, lineWidth
  };
})(window);
