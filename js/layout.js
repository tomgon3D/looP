/*
 * Turns a document into shapes. Every drawing is one continuous line: a circle
 * or a straight line that curls into each sub-loop and comes back, and every
 * sub-loop does the same on its own rim. Curls go outward or, for an inside
 * loop, inward. On an open line, inside means below.
 *
 * In an any-order loop, the rim is a closed ring that can be followed past each
 * sub-loop and around again. The sub-loops leave the ring and rejoin it. `RING_LOOK`
 * holds the proportions that differ from ordinary loops.
 *
 * All coordinates leave this file in screen pixels. The browser stores SVG
 * coordinates with only about seven digits, which falls apart a few levels
 * deep, so the zoom is applied here, in double precision.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const PI = Math.PI;

  // World sizes of free-standing loops. An empty circle is EMPTY_RING of the
  // size, like a loop on a line, and grows to RING with the first loop in it,
  // which needs the room.
  const RING = 122;
  const EMPTY_RING = 0.4;
  const LINE = 600;
  // An open line has no radius. This stands in for one when sizing its sub-loops.
  const LINE_SCALE = 100;
  // Half the angle of the gap at the foot of a sub-loop, where the line enters
  // and leaves it.
  const FOOT = 50 * PI / 180;

  // The proportions of any-order loops. Lengths are in radii of the sub-loop.
  const RING_LOOK = {
    // The height of sub-loops above and below the ring, which keeps it visible.
    lift: 2.05, liftInside: 1.6,
    // How far from the middle of its slot the line leaves the ring, and the
    // largest part of the way to the next slot that this may take up. The rest
    // stays free, so that the ring shows between many sub-loops.
    neck: 1.9, share: 0.36,
    // Sub-loops reach further out than in an ordinary loop, so they are a
    // little smaller.
    size: 0.92,
    // How the line of the parent joins a ring: its own height and take-off, and
    // the angle from the foot at which it runs into the ring.
    ownLift: 1.42, ownNeck: 1.35, join: 0.62
  };
  // In units of a sub-loop's radius: how far its line takes off and lands from
  // the middle of its slot, and how far its center sits above the rim.
  const NECK = 1.1;
  const LIFT = 1.3;
  // A checkpoint is a dot of DOT_SIZE radii of the loop whose line it is on,
  // and at least DOT_MIN line widths, so that it reads as an item and not as a
  // joint of the line, while it stays well below a small sub-loop. It takes up
  // DOT_ROOM of the room of a sub-loop on the rim. DOT is the scale at which a
  // checkpoint is fully grown in.
  const DOT = 0.05;
  const DOT_SIZE = 0.1;
  const DOT_MIN = 3.2;
  const DOT_ROOM = 0.75;
  // A loop with everything nested in it stays within this many radii.
  const REACH = 3;
  // An exit line is sized like an open line of this many radii of the loop the
  // checkpoint is on: off an open line just like it, so that its loops are as
  // big as the line's, and smaller off a circle, whose sub-loops are smaller
  // too. It
  // runs at least EXIT_AWAY of those radii away from that loop's line, and its
  // switch, the curve that leads there, is EXIT_SWITCH times as long as that
  // distance. Exits on the same side keep EXIT_GAP of their own radii apart.
  const EXIT_LINE = 1;
  const EXIT_CIRCLE = 0.4;
  const EXIT_AWAY = { line: 0.8, circle: 0.5 };
  const EXIT_SWITCH = 1.4;
  // The steepest an exit's switch gets to pass below a loop near its start.
  const MIN_SWITCH = 0.6;
  // How far the switch may tilt where it leaves the dot, as a tangent: about
  // 60 degrees.
  const MAX_LEAN = 1.75;
  const EXIT_GAP = 0.4;
  // How far an exit's first point is from where its switch ends, in its
  // radii, where no grid says otherwise, as off a circle: a little more than
  // one step of it.
  const EXIT_HEAD = 2.4;
  // The last part of an exit's switch, this share of its length along the
  // exit, already looks straight. The exit's first stretch, and so the place
  // of its first arrow, counts from there.
  const EXIT_LEVEL = 0.15;
  // Below this many pixels a loop is not worth drawing. This is also what ends
  // the recursion in very deep trees.
  const TINY = 0.6;

  const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ----------------------------------------------------------------- slots

  // Three kinds of rim: 'line' for an open loop, 'ring' for a free-standing
  // circle, and 'curl' for a sub-loop, which keeps its foot free of sub-loops.
  // `span` is the length of a line in its radii; exits are shorter than lines
  // on the canvas.
  const SPAN = LINE / LINE_SCALE;
  // The step of the invisible grid that the points of open lines sit on, in
  // radii: three to a line of the usual length.
  const GRID = SPAN / 3;
  // The size of a loop on a line, in radii, and the room, in radii of line,
  // that one loop needs at that size.
  const FULL_LOOP = 0.5, FULL_ROOM = 4.5 * FULL_LOOP;
  // On a circle, loops get smaller the more loops share it, so that sub-loops
  // look alike whatever checkpoints are beside them (`loops`); only where
  // they would not fit do the checkpoints count too (`count`).
  function slotSize(count, kind, span, loops = count) {
    if (kind === 'line') return Math.min(FULL_LOOP, (span || SPAN) / (4.5 * count));
    const q = Math.sin(PI / Math.max(kind === 'curl' ? count * 1.5 : count, 2));
    return Math.min(1 / (2.6 + 0.35 * Math.max(1, loops)), 0.95 * q / (2 - q));
  }

  // Inside loops close in on each other and on the parent's name, which limits
  // their size. Those with outside sub-loops of their own reach further in and
  // have to be smaller still. An open line has the same room on both sides.
  const INSIDE = 0.28;
  const INSIDE_FULL = 0.15;
  function insideSize(count, kind, full, lift, span) {
    if (kind === 'line') return slotSize(count, kind, span);
    const q = Math.sin(PI / Math.max(kind === 'curl' ? count * 1.5 : count, 2));
    return Math.min(full ? INSIDE_FULL : INSIDE, 0.95 * q / (2.2 + lift * q));
  }

  // Without sub-loops there is nothing to order, so the loop looks ordinary.
  function isRing(doc, loop) {
    const body = Loops.model.bodyOf(doc, loop);
    return body.anyOrder && body.kids.length > 0;
  }

  /*
   * The goal of each sub-loop on its parent's rim: the point `f`, the size `s`,
   * the height `h` of its center above the rim (negative inside) and `n`, how
   * far from its point the line takes off and lands. All but `f` are in units of
   * the parent's radius. Both halves of a branch share a point.
   */
  // On an open line the points sit on its grid, a third of `SPAN` apart: from
  // its start, or on an exit from `head`, the place of its first point in
  // radii. A checkpoint at the end is pinned there; on a line on the canvas
  // one at the start too.
  function arrange(doc, kids, kind, ring, span, exit, head, gap) {
    const M = Loops.model, goals = new Map();
    const full = kids.some(k => k.inside && M.bodyOf(doc, k).kids.some(sub => !sub.inside));
    const { points, dot, atStart, atEnd, weights, total, room } = roomOf(kids, kind, exit), count = points.length;
    let before = 0;
    const where = weights.map((w, i) => {
      const x = atStart(i) ? 0 : atEnd(i) ? 1 : (before + w / 2) / (total || 1);
      before += w;
      return x;
    });
    const look = RING_LOOK, scale = ring ? look.size : 1;
    // Loops on both sides of a rim have one size, so that none looks less
    // important. Inside there is less room, so where a rim has inside loops,
    // the outside ones take their size.
    const hasInside = kids.some(k => k.inside && !M.isCheckpoint(k));
    // A line, on the canvas or an exit, grows with its points, so its loops
    // are always at full size.
    const fit = kind === 'line' ? Math.max(span || SPAN, FULL_ROOM * room) : span;
    const loops = points.filter(point => !dot(point)).length;
    const outer = scale * (hasInside ? Math.min(slotSize(room, kind, fit, loops), insideSize(room, kind, full, ring ? look.liftInside : LIFT, fit)) : slotSize(room, kind, fit, loops));
    const inner = outer;
    const spacing = (kind === 'line' ? span || SPAN : kind === 'ring' ? 2 * PI : 240 * PI / 180) / room;
    points.forEach((point, i) => point.loops.forEach(k => {
      if (M.isCheckpoint(k)) { goals.set(k.id, { f: slotAt(where[i], kind, room), s: DOT, h: 0, n: DOT }); return; }
      const s = k.inside ? inner : outer, own = isRing(doc, k);
      const lift = ring ? (k.inside && kind !== 'line' ? look.liftInside : look.lift) : own ? look.ownLift : LIFT;
      const n = ring ? Math.min(look.neck * s, look.share * spacing) : own ? Math.min(look.ownNeck * s, 0.47 * spacing) : NECK * s;
      goals.set(k.id, { f: slotAt(where[i], kind, room), s, h: lift * s * (k.inside ? -1 : 1), n });
    }));
    if (kind === 'line') {
      // A line spreads its points evenly, so that all its stretches are
      // equally long: on the canvas a `GRID` step apart once it has two or
      // more between its start and its end, as it then grows by a step each;
      // on an exit as far apart as on the line it leaves (`gap`).
      const L = span || SPAN, step = exit ? gap || GRID : lineGap(points, atStart, atEnd, L);
      const from = exit ? (head === undefined ? EXIT_HEAD : head) : count && atStart(0) ? 0 : step;
      points.forEach((point, i) => point.loops.forEach(k => { goals.get(k.id).f = atEnd(i) ? 1 : (from + i * step) / L; }));
    }
    // How far an inside loop and its sub-loops reach from its center toward the
    // parent's, in its own radii.
    return { points, goals, extent: full ? 2.2 : 1 };
  }

  /*
   * How much room the points on a rim take, in loops: a loop takes 1, a
   * checkpoint `DOT_ROOM`, and on an open line one at its start or end none.
   */
  function roomOf(kids, kind, exit) {
    const M = Loops.model, points = M.pointsOf(kids), count = points.length;
    // Checkpoints take less room than loops. On an open line, a checkpoint at
    // the start or the end sits right there and takes no room in between.
    const dot = point => M.isCheckpoint(point.loops[0]);
    // A first checkpoint is the line's start, unless it says it is the end:
    // alone, it then sits at the end, and once the line goes on past it, it
    // stays on the line, with line before it, instead of jumping to the start.
    const first = points[0] && points[0].loops[0];
    const atStart = i => kind === 'line' && dot(points[i]) && i === 0 && !exit && !first.end;
    const atEnd = i => kind === 'line' && dot(points[i]) && i === count - 1 && !points[i].loops[0].through && !atStart(i);
    const pinned = i => atStart(i) || atEnd(i);
    const weights = points.map((point, i) => (pinned(i) ? 0 : dot(point) ? DOT_ROOM : 1));
    const total = weights.reduce((sum, w) => sum + w, 0);
    return { points, dot, atStart, atEnd, weights, total, room: Math.max(total, 1) };
  }

  /*
   * The length of a line on the canvas, in radii. A line of `SPAN` holds two
   * points between its start and its end, and each one more makes it a third
   * of that longer, so its loops never have to shrink. A checkpoint at the
   * start or the end is no point in between.
   */
  function lineSpan(doc, loop) {
    const kids = Loops.model.bodyOf(doc, loop).kids, { points, atStart, atEnd } = roomOf(kids, 'line', false);
    const between = points.filter((point, i) => !atStart(i) && !atEnd(i)).length;
    return SPAN * Math.max(3, between + 1) / 3;
  }

  // How far apart the points of a line on the canvas of length L are, in
  // radii, so that all its stretches are equally long.
  function lineGap(points, atStart, atEnd, L) {
    return L / (points.filter((point, i) => !atStart(i) && !atEnd(i)).length + 1);
  }

  // The step of the grid that exits off a line continue: the gap between its
  // points, in the exit's radii r, at most one and a half `GRID` steps so
  // that a line with nothing between its start and end has short exits too.
  function exitGap(doc, rec, r) {
    if (rec.exit) return (rec.gap || GRID) * rec.r / r;
    const kids = Loops.model.bodyOf(doc, rec.loop).kids, { points, atStart, atEnd } = roomOf(kids, 'line', false);
    return Math.min(1.5 * GRID, lineGap(points, atStart, atEnd, rec.span || SPAN)) * rec.r / r;
  }


  // The color of a line at q: that of the stretch there if it has one of its
  // own ('' for none), else undefined for the line's color.
  function toneAt(rec, q) {
    if (!rec.tones) return undefined;
    let color = rec.tones.lead;
    rec.tones.cuts.forEach(cut => { if (cut.q <= q + 1e-9) color = cut.color; });
    return color;
  }

  // The position of a slot as a fraction of the rim's length, from its place x
  // between 0 and 1 among the slots.
  // On a sub-loop's own loop the slots are spread around the circle as if its
  // crossing at the bottom took one more, so that they sit symmetrically,
  // three at its left, top and right, but never closer to the crossing than
  // 60 degrees. `room` is how many loops' room they take.
  const curlWidth = room => (room > 1 ? Math.min(360 * room / (room + 1), 240 * room / (room - 1)) : 240);
  function slotAt(x, kind, room) {
    if (kind !== 'curl') return x;
    return (180 + (x - 0.5) * curlWidth(room) - 50) / 260;
  }

  // The radius of a checkpoint on the line of a loop of radius r. While it grows
  // in, s is smaller than DOT.
  const dotRadius = (r, s) => (s / DOT) * Math.max(DOT_SIZE * r, DOT_MIN * lineWidth(r));

  // Turns a ring so that its first sub-loop is at the top.
  const ringStart = count => -PI / 2 - (count ? PI / count : 0);

  // ------------------------------------------------------------------ rims

  // A rim maps a distance q along the line to a point p, the outward direction
  // o and the direction of travel t.
  // `bend` is the curvature.
  function circleRim(C, r, a0, turn, L) {
    return {
      C, r, a0, turn, L, bend: turn / r,
      at(q) {
        const a = a0 + turn * q / r, o = [Math.cos(a), Math.sin(a)];
        return { p: add(C, o, r), o, t: [-turn * o[1], turn * o[0]] };
      }
    };
  }

  // A straight rim from S in the direction t, with o the side where outside
  // loops go. Free-standing lines run to the right with o up; exits run in any
  // direction.
  function straightRim(S, t, o, L, r) {
    return { C: add(S, t, L / 2), r, flat: true, bend: 0, L, at: q => ({ p: add(S, t, q), o, t }) };
  }

  // The direction of each way a line can run, and the side where its outside
  // loops go: above a line across the screen and left of one along it.
  const WAYS = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };
  const outsideOf = t => (Math.abs(t[0]) > 0.5 ? [0, -1] : [-1, 0]);

  /*
   * A line that turns at some of its checkpoints: `turns` are { q, t }, the
   * position of each checkpoint and the way the line runs after it. The line
   * keeps its length and start, and its outside loops stay on the same side
   * of the screen: above across it and left along it, like a line that starts
   * that way, or the opposite for a line whose loops hang below. A turn back
   * the way it came would run over itself and is left out.
   * `project` finds the closest place on it, and `corners` lists its points.
   */
  function bentRim(rim, turns) {
    const first = rim.at(0), sign = dot(first.o, outsideOf(first.t)) < 0 ? -1 : 1;
    const side = t => { const o = outsideOf(t); return [o[0] * sign, o[1] * sign]; };
    const segs = [{ q: 0, S: first.p, t: first.t, o: first.o }];
    turns.slice().sort((a, b) => a.q - b.q).forEach(turn => {
      const last = segs[segs.length - 1];
      if (turn.q <= 0 || turn.q >= rim.L || dot(turn.t, last.t) < -0.5 || dot(turn.t, last.t) > 0.99) return;
      segs.push({ q: turn.q, S: add(last.S, last.t, turn.q - last.q), t: turn.t, o: side(turn.t) });
    });
    if (segs.length === 1) return rim;
    const segAt = q => { let i = segs.length - 1; while (i > 0 && segs[i].q > q) i--; return segs[i]; };
    const at = q => { const g = segAt(q); return { p: add(g.S, g.t, q - g.q), o: g.o, t: g.t }; };
    const corners = segs.map(g => g.S).concat([at(rim.L).p]);
    const project = p => {
      let best = null;
      segs.forEach((g, i) => {
        const end = i + 1 < segs.length ? segs[i + 1].q : rim.L, d = [p[0] - g.S[0], p[1] - g.S[1]];
        let along = dot(d, g.t);
        if (i > 0) along = Math.max(along, 0);
        if (i + 1 < segs.length) along = Math.min(along, end - g.q);
        const foot = add(g.S, g.t, along), away = Math.hypot(p[0] - foot[0], p[1] - foot[1]);
        if (!best || away < best.away) best = { away, q: g.q + along, y: dot([p[0] - foot[0], p[1] - foot[1]], g.o) };
      });
      return best;
    };
    return Object.assign({}, rim, { at, corners, project, turns: segs.slice(1).map(g => g.q) });
  }

  // The turns of a line at its checkpoints that have a way of their own. `f`
  // gives the place of a kid as a share of the line.
  function turnsOf(kids, f, L) {
    return kids.filter(k => Loops.model.isCheckpoint(k) && WAYS[k.dir]).map(k => ({ q: f(k) * L, t: WAYS[k.dir] }));
  }

  // A line on the canvas is placed by the middle of a line of `SPAN`, so its
  // start stays in place when it grows to `span` and runs on further.
  function lineRim(C, z, dir, span) {
    const t = WAYS[dir] || WAYS.right;
    return straightRim(add(C, t, -LINE / 2 * z), t, outsideOf(t), (span || SPAN) * LINE_SCALE * z, LINE_SCALE * z);
  }

  // ----------------------------------------------------------------- exits

  /*
   * The size of an exit line and how far its content reaches: `near` toward
   * the line it leaves, where its inside loops and its labels are, and `far`
   * away from it, where its outside loops are. It grows with its points as a
   * line on the canvas does, one step `gap` (in radii, `GRID` unless the
   * line it leaves says otherwise) for each, so that its loops stay at full
   * size. A checkpoint at its end is no point of its own. Its first point is
   * `head` radii from where its switch ends. `r` is its radius.
   */
  function exitPlan(doc, exit, r, gap = GRID) {
    const M = Loops.model, kids = M.bodyOf(doc, exit).kids, { points, atEnd } = roomOf(kids, 'line', true);
    const between = points.filter((point, i) => !atEnd(i)).length;
    const span = EXIT_HEAD + between * gap, s = FULL_LOOP;
    // A loop with outside sub-loops reaches further by as far as they hang.
    const below = loop => {
      const subs = M.bodyOf(doc, loop).kids.filter(k => !M.isCheckpoint(k) && !k.inside);
      return subs.length ? slotSize(1, 'curl') * (LIFT + 1 + Math.max(...subs.map(below))) : 0;
    };
    const reach = inside => Math.max(0, ...kids.filter(k => !M.isCheckpoint(k) && !!k.inside === inside).map(k => (LIFT + 1.3 + below(k)) * s * r));
    // Its own exits run beside it, toward the line it leaves unless flipped,
    // so it keeps room for them there: as far as the deepest of them reaches,
    // with those of one checkpoint stacked.
    const exits = inside => Math.max(0, ...kids.filter(M.isCheckpoint).map(k => k.kids.filter(e => !e.dir && !!e.inside === inside).reduce((D, e) => {
      const own = exitPlan(doc, e, r * EXIT_LINE, gap), at = Math.max(D ? D + EXIT_GAP * r + own.near : EXIT_AWAY.line * r, own.near + 0.3 * r);
      return at + own.far;
    }, 0)));
    const toward = exits(false), away = exits(true);
    // The labels of its lines are on the near side and need room there.
    return { r, span, gap, head: EXIT_HEAD, L: r * span, near: Math.max(reach(true), 0.6 * r, toward && toward + EXIT_GAP * r), far: Math.max(reach(false), 0.25 * r, away && away + EXIT_GAP * r) };
  }

  /*
   * Where an exit that leaves a checkpoint on an open line meets that line's
   * grid, which goes on along any way the exit runs: the first grid step `P`
   * from the checkpoint, along the exit, whose arrow half a step before it
   * lies at least `room` past the end of the switch, `a` from the checkpoint
   * along the exit, and where the exit's first point has `least` of room
   * after the switch. `step` is the grid's step.
   */
  function gridSpot(a, room, least, step) {
    for (let k = 1; k < 256; k++) {
      const P = k * step;
      if (P - step / 2 - room >= a && P - a >= least) return { P };
    }
    return undefined;
  }

  // How much room an exit's first point, or its end, needs after the switch.
  function firstRoom(doc, exit, r, gap) {
    const M = Loops.model, kids = M.bodyOf(doc, exit).kids, own = exitPlan(doc, exit, r, gap);
    const { points, goals } = arrange(doc, kids, 'line', isRing(doc, exit), own.span, true, own.head, own.gap);
    if (!points.length) return 0.5 * r;
    const first = points[0].loops;
    return (M.isCheckpoint(first[0]) ? 1.6 * dotRadius(r, DOT) : r * Math.max(...first.map(k => goals.get(k.id).n))) + 0.5 * r;
  }

  /*
   * An exit off an open line sits on its grid: its first point, or its end if
   * it has none, is at the grid step `spot.P` from the checkpoint, so that all
   * its points and arrows are straight across from those of anything else on
   * the grid. Its switch ends `a` from the checkpoint along it.
   */
  function gridExit(doc, exit, plan, spot, a) {
    if (!spot) return;
    const r = plan.r, own = exitPlan(doc, exit, r, plan.gap);
    plan.head = Math.max(spot.P - a, firstRoom(doc, exit, r, plan.gap)) / r;
    plan.span = plan.head + own.span - own.head;
    plan.L = plan.span * r;
  }


  /*
   * How long a switch can be so that the exit's first point is one grid step
   * ahead: it ends before the arrow half a step ahead, with room for the
   * point, however deep the exit runs, so that the arrows of all exits line
   * up; it is never shorter than a quarter step nor longer than `usual`.
   */
  const gridSwitch = (usual, step, room, least) => Math.min(usual, Math.max(step / 4, Math.min(step / 2 - room, step - least)));

  // The distance of an exit from the open line it leaves, rounded up to the
  // grid across the line: half a `GRID` step of the exit's radius r.
  const laneOf = (D, r) => Math.ceil(D / (GRID * r / 2) - 1e-9) * (GRID * r / 2);

  // A switch steeper than MIN_SWITCH leaves the dot tilted toward its exit, so
  // that the switches of exits at different depths fan out from the dot
  // instead of running on top of each other down to where they turn.
  const steepLean = (D, a) => 3 * Math.max(0, D / a - 1 / MIN_SWITCH);

  /*
   * Every exit runs from left to right, like the lines on the canvas. Off an
   * open line it runs below, off a circle above it when it leaves the upper
   * half and below otherwise; flipping it swaps the two. Returns that side as
   * `s`, up or down, the radius of the exit and its least distance.
   */
  //
  // An exit with a direction of its own runs that way instead. `d` is the way
  // it runs, and `turn` says that it turns away from the line it leaves.
  // `q` is where on the line it leaves: when the line turns towards the exit
  // further on, running alongside would take the exit across the line, so it
  // turns away the same way as the line, parallel to it.
  // The loops on the near side of an exit hang toward the line it leaves, so
  // the exit runs at least far enough away for them to stay clear of it.
  function keepClear(side, plan) {
    side.least = Math.max(side.least, plan.near + 0.3 * plan.r);
  }

  function exitSide(rim, at, exit, q) {
    const flip = exit.inside ? -1 : 1;
    let dir = exit.dir;
    if (!dir && rim.flat && rim.turns && q !== undefined) {
      const next = rim.turns.find(turn => turn > q + 1e-6), below = [-at.o[0] * flip, -at.o[1] * flip];
      const ahead = next === undefined ? null : rim.at(next).t;
      if (ahead && dot(ahead, below) > 0.5) dir = Object.keys(WAYS).find(way => dot(WAYS[way], ahead) > 0.99);
    }
    const d = WAYS[dir] || (rim.flat ? at.t : WAYS.right), across = [-d[1], d[0]];
    const size = { r: rim.r * (rim.flat ? EXIT_LINE : EXIT_CIRCLE), least: rim.r * (rim.flat ? EXIT_AWAY.line : EXIT_AWAY.circle) };
    if (!rim.flat) {
      const sign = (dot(at.o, across) > -0.05 ? 1 : -1) * flip;
      return Object.assign({ d, s: [across[0] * sign, across[1] * sign], sign }, size);
    }
    const along = dot(d, at.t);
    // Along the line or back the way it came, it runs below the line; across
    // it, its outside loops are ahead.
    const s = Math.abs(along) > 0.5 ? [-at.o[0] * flip, -at.o[1] * flip] : [at.t[0] * flip, at.t[1] * flip];
    return Object.assign({ d, s, sign: flip, turn: along < 0.99, key: (dir || '') + flip }, size);
  }

  /*
   * An exit off a line that turns: across it, it leaves forward and turns to
   * run that way; back the way it came, it turns round below the line. `D` is
   * its distance from the checkpoint and `shift` how far it moves aside for
   * the exits before it.
   */
  // `down` is how far it runs its own way before its straight part starts.
  // Its straight part runs on the grid across its way, a whole number of half
  // steps from the checkpoint, like the exits that run along a line. Across
  // the line it keeps to an odd number of them, and exits beside it move by
  // whole steps (`shift`), so that it runs between the line's points rather
  // than through one.
  //
  // An exit beside others that turn the same way would run along the line to
  // its place, so it drops into a lane below the line first, runs there and
  // then turns (`more` holds those pieces). `fan` says it is the k-th of n + 1
  // such exits: their lanes are on the grid, half a step apart, farther ones
  // shallower, so that each passes above where the nearer ones turn, which is
  // below the deepest lane (see gridTurn). All reach their depth one step from
  // the dot, so that they are stretched copies that never cross. Where loops
  // hang below the line ahead, the lanes run below them (`fan.base`, on the
  // grid too): they bend down one after the other between the first exit and
  // the nearest loop (`fan.clear` from the checkpoint), nested so that each
  // stays outside the bends of the nearer ones. The first
  // leaves the dot slanted below them, and one that turns back leaves it
  // steeply when others turn too (`fan.others`).
  function turnExit(at, side, D, shift, plan, extra, down, fan) {
    const { d, s } = side, back = dot(d, at.t) < -0.5, half = GRID * plan.r / 2;
    const odd = (2 * Math.ceil((D / half - 1) / 2 - 1e-9) + 1) * half, deep = down === undefined ? EXIT_SWITCH * D : down;
    const S = add(back ? add(at.p, s, laneOf(1.6 * D, plan.r) + shift) : add(add(add(at.p, at.t, odd), d, deep), s, shift), d, extra || 0);
    const rim = straightRim(S, d, s, plan.L, plan.r);
    const { k = 0, n = 0, others = false, base = 0, clear = Infinity } = fan || {};
    if (!back && k > 0 && base > 0 && dot(s, at.t) > 0.5) {
      const h = base + (n + 1 - k) * half, bend = half / 2, c = dot([S[0] - at.p[0], S[1] - at.p[1]], d) - h;
      const apart = Math.max(0.1 * half, Math.min(half, (clear - odd - 0.15 * plan.r) / n)), x = odd + k * apart, y = Math.min(x, h - bend);
      const V = add(add(at.p, at.t, x), d, y), C = add(add(at.p, at.t, x), d, h - bend), E = add(C, at.t, bend), F = add(E, d, bend);
      const lane = add(S, at.t, -c), G = add(lane, d, -c);
      const pieces = [];
      if (h - bend - y > 1e-6) pieces.push(joint(V, d, 0, C, d, 0, h - bend - y));
      pieces.push(joint(C, d, 0, F, at.t, 0, 1.2 * bend));
      if (dot([G[0] - F[0], G[1] - F[1]], at.t) > 1e-6) pieces.push(joint(F, at.t, 0, G, at.t, 0, Math.hypot(G[0] - F[0], G[1] - F[1])));
      pieces.push(joint(G, at.t, 0, S, d, 0, 1.2 * c));
      return { rim, curve: joint(at.p, at.t, 0, V, d, 0, 1.2 * Math.min(x, y)), more: pieces };
    }
    if (!back && k > 0 && dot(s, at.t) > 0.5) {
      const h = (n + 1 - k) * half, c = dot([S[0] - at.p[0], S[1] - at.p[1]], d) - h, A = add(add(at.p, at.t, 2 * half), d, h);
      const lane = add(S, at.t, -c);
      return { rim, curve: joint(at.p, at.t, 0, A, at.t, 0, 1.1 * Math.hypot(A[0] - at.p[0], A[1] - at.p[1])),
        more: [joint(A, at.t, 0, add(lane, d, -c), at.t, 0, Math.hypot(lane[0] - A[0], lane[1] - A[1])), joint(add(lane, d, -c), at.t, 0, S, d, 0, 1.2 * c)] };
    }
    // The first of a group above loops bends down tightly, inside the lanes.
    if (!back && k === 0 && n > 0 && base > 0 && dot(s, at.t) > 0.5 && dot([S[0] - at.p[0], S[1] - at.p[1]], at.t) > 0) {
      const x = dot([S[0] - at.p[0], S[1] - at.p[1]], at.t), y = Math.min(x, dot([S[0] - at.p[0], S[1] - at.p[1]], d)), V = add(add(at.p, at.t, x), d, y);
      const v = add(at.t, d, 1), l = Math.hypot(v[0], v[1]);
      return { rim, curve: joint(at.p, [v[0] / l, v[1] / l], 0, V, d, 0, 1.1 * x), more: dot([S[0] - V[0], S[1] - V[1]], d) > 1e-6 ? [joint(V, d, 0, S, d, 0, dot([S[0] - V[0], S[1] - V[1]], d))] : [] };
    }
    const length = back ? 2.4 * D + shift : 1.2 * Math.hypot(S[0] - at.p[0], S[1] - at.p[1]);
    const tilt = back ? (others ? add(at.t, s, 2.5) : null) : n > 0 ? add(at.t, d, 1) : null;
    if (tilt) {
      const l = Math.hypot(tilt[0], tilt[1]);
      return { rim, curve: joint(at.p, [tilt[0] / l, tilt[1] / l], 0, S, d, 0, length) };
    }
    return { rim, curve: joint(at.p, at.t, 0, S, d, 0, length) };
  }

  // How far a turning exit runs its own way from its checkpoint before its
  // straight part starts, for the grid.
  function turnOff(at, side, D, extra, down) {
    return dot(side.d, at.t) < -0.5 ? extra || 0 : down + (extra || 0);
  }

  // A turning exit on the grid of the open line it leaves.
  function gridTurn(doc, exit, at, side, D, shift, plan, extra, step, room, least, fan) {
    let down = gridSwitch(EXIT_SWITCH * D, step, room, least);
    // Beside others that turn the same way, the straight part starts below
    // the grid lanes of the farther ones.
    if (fan && fan.n > 0 && dot(side.d, at.t) > -0.5) down = Math.max(down, (fan.base || 0) + (fan.n + 1) * GRID * plan.r / 2);
    const off = turnOff(at, side, D, extra, down);
    gridExit(doc, exit, plan, gridSpot(off, room, least, step), off);
    return turnExit(at, side, D, shift, plan, extra, down, fan);
  }

  // The rim of an exit that runs at distance D, and the switch of length a
  // that leads to it. Its handles depend on a alone, so that from a straight
  // line the switch eases over evenly along its length and switches of the
  // same length are stretched copies of each other, which never cross.
  // `lean` tilts where the switch leaves the dot toward the exit's side, so
  // that it can pass below a loop right after the checkpoint.
  function exitRim(at, bend, s, D, a, plan, lean) {
    const S = add(add(at.p, at.t, a), s, D);
    if (!lean) return { rim: straightRim(S, at.t, s, plan.L, plan.r), curve: joint(at.p, at.t, bend, S, at.t, 0, a) };
    const v = add(at.t, s, lean), l = Math.hypot(v[0], v[1]);
    return { rim: straightRim(S, at.t, s, plan.L, plan.r), curve: joint(at.p, [v[0] / l, v[1] / l], 0, S, at.t, 0, a) };
  }

  /*
   * An exit off a circle leaves outward, where the dot hides the bend, and
   * turns to run to the right at distance D from the circle and what hangs
   * on it, within `extent` of its center. It starts to the right of the
   * circle where it runs at the circle's height, and otherwise at `x` if
   * given, so that further exits of the same checkpoint keep their curves
   * apart. A checkpoint on the right side keeps its exit near its own height.
   */
  //
  // This works in the frame of the exit's direction d, so that it serves every
  // way an exit can run: x along d and y along s.
  const aroundCircle = (at, s, d) => !(dot(at.o, d) > 0.25 && dot(at.o, s) > -0.5);
  function circleExit(rim, at, s, D, plan, extent, x, d, extra) {
    d = d || WAYS.right;
    const rel = q => [dot([q[0] - rim.C[0], q[1] - rim.C[1]], d), dot([q[0] - rim.C[0], q[1] - rim.C[1]], s)];
    const P = rel(at.p), right = !aroundCircle(at, s, d);
    const y = right ? P[1] + D : extent + D, dy = Math.abs(y);
    const clear = dy < extent ? Math.sqrt(extent * extent - dy * dy) + 0.5 * D : -Infinity;
    const lx = Math.max(x === undefined ? P[0] + EXIT_SWITCH * D : x, clear) + (extra || 0);
    const S = add(add(rim.C, d, lx), s, y), length = Math.hypot(S[0] - at.p[0], S[1] - at.p[1]);
    return { rim: straightRim(S, d, s, plan.L, plan.r), curve: joint(at.p, at.o, 0, S, d, 0, length), x: lx };
  }

  /*
   * An exit that turns away from its line can run back across the lines it
   * came from. Its straight part then grows, `extra` along its direction,
   * until none of its loops sits on one of those lines. `make(extra)` gives
   * the exit's rim and switch; `lines` are the rims of the loops it comes
   * from.
   */
  function clearOf(doc, exit, plan, lines, make) {
    const M = Loops.model, kids = M.bodyOf(doc, exit).kids;
    // `make` can move the loops along the exit, so their places are read anew.
    const loopsOf = () => {
      const goals = arrange(doc, kids, 'line', isRing(doc, exit), plan.span, true, plan.head, plan.gap).goals;
      return kids.filter(k => !M.isCheckpoint(k)).map(k => ({ goal: goals.get(k.id), grow: M.bodyOf(doc, k).kids.some(sub => !sub.inside) ? 2.3 : 1.3 }));
    };
    let made = make(0);
    if (!loopsOf().length || !lines.length) return made;
    const crosses = ({ rim }) => loopsOf().some(({ goal, grow }) => {
      const at = rim.at(goal.f * rim.L), C = add(at.p, at.o, goal.h * rim.r), R = goal.s * rim.r * grow + 0.5 * rim.r;
      return lines.some(line => {
        if (!line.flat) return Math.abs(Math.hypot(C[0] - line.C[0], C[1] - line.C[1]) - line.r) < R;
        const a = line.at(0).p, t = line.at(0).t, rel = [C[0] - a[0], C[1] - a[1]], along = dot(rel, t);
        return along > -R && along < line.L + R && Math.abs(rel[0] * t[1] - rel[1] * t[0]) < R;
      });
    });
    const step = 0.25 * plan.r;
    for (let extra = step; crosses(made) && extra < 3 * plan.L; extra += step) made = make(extra);
    return made;
  }

  // The rims of a record and the loops it lies in, which an exit of it stays
  // clear of.
  const rimsUp = rec => {
    const out = [];
    for (let r = rec; r; r = r.parent) if (r.rim) out.push(r.rim);
    return out;
  };

  // How much of its usual size a free-standing loop has: its own scale, and an
  // empty circle EMPTY_RING of that. Its first loop makes it grow by the same
  // amount at any scale.
  function rootScale(doc, root) {
    const M = Loops.model, own = M.scaleOf(root);
    return !root.open && !M.isCheckpoint(root.loop) && !M.bodyOf(doc, root.loop).kids.length ? EMPTY_RING * own : own;
  }

  function rootRim(C, z, open, angle, dir, span) {
    return open ? lineRim(C, z, dir, span) : circleRim(C, RING * z, angle, 1, 2 * PI * RING * z);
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

  /*
   * Attaches a sub-loop of radius r at distance q on a rim, with its center at
   * the height h and its line taking off at the distance `neck` on both sides.
   * Returns its own rim and the curves that lead into and out of it. `ring`
   * tells whether the loop is a ring, `wide` whether it or its parent is one.
   */
  function curl(rim, q, r, h, neck, inside, ring, wide) {
    const B = rim.at(q), A = rim.at(q - neck), Z = rim.at(q + neck);
    const up = inside ? [-B.o[0], -B.o[1]] : B.o, t = B.t, C = add(B.p, B.o, h);
    const mix = (x, y) => [x * up[0] + y * t[0], x * up[1] + y * t[1]];
    // The line runs into a ring closer to the foot than into an ordinary loop.
    const join = ring ? RING_LOOK.join : FOOT, c = Math.cos(join), s = Math.sin(join);
    const first = add(C, mix(-c, s), r), last = add(C, mix(-c, -s), r), t1 = mix(s, c), t2 = mix(-s, c);
    // Crossing over at the foot is what makes an outside loop turn the other way
    // than its parent. An inside loop turns the same way.
    const d = mix(-Math.cos(FOOT), Math.sin(FOOT)), turn = dot([-d[1], d[0]], t1) > 0 ? 1 : -1;
    const own = circleRim(C, r, Math.atan2(d[1], d[0]), turn, (2 * PI - 2 * FOOT) * r);
    const length = (wide ? 1 : 0.88) * Math.hypot(first[0] - A.p[0], first[1] - A.p[1]);
    return {
      rim: own, foot: B, axis: t,
      entry: joint(A.p, A.t, rim.bend, first, t1, own.bend, length),
      exit: joint(last, t2, own.bend, Z.p, Z.t, rim.bend, length)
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
    if (rim.flat) {
      // A bent line has its corners on the way.
      const bends = (rim.turns || []).filter(q => q > Math.min(from, to) && q < Math.max(from, to)).map(q => rim.at(q).p);
      return [rim.at(from).p].concat(from > to ? bends.reverse() : bends, [rim.at(to).p]);
    }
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

  // Takes a length off the start of a line.
  function shorten(pts, length) {
    for (let i = 1; length > 0 && i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d > length) return [[p[0] + (q[0] - p[0]) * length / d, p[1] + (q[1] - p[1]) * length / d], ...pts.slice(i)];
      length -= d;
    }
    return length > 0 ? pts.slice(-1) : pts;
  }

  /*
   * Where lines cross, the earlier pass is the lower one. It ends along the
   * outline of the upper one, with a gap of even width, so that it visibly goes
   * on underneath. `lower` holds the two sides of the lower line, both starting
   * at the crossing, and `upper` the direction of the upper line. `half` is half
   * the width of both lines. The slanted ends cannot be drawn as part of a line,
   * so they are returned as areas, the `tips`, that cover its plain ends.
   */
  // Below this sine of the angle between two lines, the end of the lower one
  // would be a long sliver, so it is cut square instead.
  const SHALLOW = 0.15;

  function passUnder({ lower, upper, gap }, half) {
    const out = { lines: [], tips: [] };
    lower.forEach(pts => {
      const way = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
      const sine = t => Math.max(Math.abs(t[0] * upper[1] - t[1] * upper[0]), SHALLOW);
      const s = sine(way(pts[0], pts[1])), end = shorten(pts, (half + gap) / s), line = shorten(end, half / s);
      out.lines.push(line);
      if (line.length < 2) return;
      const t = way(end[0], end[1]), u = way(line[0], line[1]), n = [-t[1], t[0]], m = [-u[1], u[0]];
      // How far the end leans, so that it runs parallel to the upper line.
      const lean = half * dot(upper, t) / dot(upper, n), base = add(line[0], u, 0.5);
      if (Math.abs(lean) > half / SHALLOW) return;
      out.tips.push([add(base, m, half), add(add(end[0], n, half), t, lean), add(add(end[0], n, -half), t, -lean), add(base, m, -half)]);
    });
    return out;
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

  /*
   * Where an exit crosses another line, the line that comes later in the
   * drawing passes over the earlier one, which has a gap there. An exit comes
   * after the line it leaves and everything on it, so it passes over them.
   * Its start, where it leaves its checkpoint, and the lines of its own
   * sub-loops are not crossings.
   */
  function cutExits(group) {
    const exits = group.loops.filter(rec => rec.exit && rec.strokes.length);
    if (!exits.length) return;
    const order = new Map(group.loops.map((rec, i) => [rec, i]));
    const box = pts => pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    const meet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
    // Each stroke with the distance along it of every point, and the cuts in it.
    const lines = new Map();
    const linesOf = rec => {
      if (!lines.has(rec)) {
        lines.set(rec, ['strokes', 'ringLine'].flatMap(list => rec[list].map((pts, index) => {
          const along = [0];
          for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
          return { rec, list, index, pts, along, box: box(pts), cuts: [] };
        })));
      }
      return lines.get(rec);
    };
    const done = new Set();
    exits.forEach(rec => {
      const start = rec.parent.C, clear = 4 + 2 * rec.parent.r;
      group.loops.forEach(other => {
        if (other === rec || other.point || other.key.startsWith(rec.key + '/')) return;
        const pair = order.get(rec) < order.get(other) ? rec.key + '|' + other.key : other.key + '|' + rec.key;
        if (done.has(pair)) return;
        done.add(pair);
        const later = order.get(rec) > order.get(other) ? rec : other, gap = 1.6 * lineWidth(later.r) + 2.5;
        linesOf(rec).forEach(mine => linesOf(other).forEach(theirs => {
          if (!meet(mine.box, theirs.box)) return;
          for (let i = 1; i < mine.pts.length; i++) {
            const a = mine.pts[i - 1], b = mine.pts[i];
            for (let j = 1; j < theirs.pts.length; j++) {
              const c = theirs.pts[j - 1], d = theirs.pts[j];
              if (!segmentsCross(a, b, c, d)) continue;
              // Where the two cross, as a share of each segment.
              const e = [b[0] - a[0], b[1] - a[1]], f = [d[0] - c[0], d[1] - c[1]], den = e[0] * f[1] - e[1] * f[0];
              const k = ((c[0] - a[0]) * f[1] - (c[1] - a[1]) * f[0]) / den, x = [a[0] + e[0] * k, a[1] + e[1] * k];
              if (Math.hypot(x[0] - start[0], x[1] - start[1]) <= clear) continue;
              const unit = v => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
              if (later === rec) {
                const m = ((c[0] - a[0]) * e[1] - (c[1] - a[1]) * e[0]) / den;
                theirs.cuts.push({ at: theirs.along[j - 1] + m * (theirs.along[j] - theirs.along[j - 1]), gap, upper: unit(e) });
              } else mine.cuts.push({ at: mine.along[i - 1] + k * (mine.along[i] - mine.along[i - 1]), gap, upper: unit(f) });
            }
          }
        }));
      });
    });
    // A point along a cut line, and the direction of the line there.
    const spotAt = ({ pts, along }, s) => {
      let i = 1;
      while (i < pts.length - 1 && along[i] < s) i++;
      const a = pts[i - 1], b = pts[i], l = along[i] - along[i - 1] || 1, k = (s - along[i - 1]) / l;
      return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], t: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
    };
    /*
     * The gap is measured across the upper line, so it is longer along a line
     * that crosses at a slant. Each end is found by walking along the line,
     * which may curve, until it is far enough from the upper line. Lines of
     * loops end parallel to the upper line, as at a sub-loop's foot: the line
     * stops a little short, and a tip, an area of its color, fills in the
     * slanted end. Rings keep square ends.
     */
    const shape = line => {
      const half = line.list === 'strokes' ? lineWidth(line.rec.r) / 2 : 0, total = line.along[line.along.length - 1];
      line.cuts.forEach(c => {
        const at = spotAt(line, c.at).p, across = [-c.upper[1], c.upper[0]], far = p => Math.abs(dot([p[0] - at[0], p[1] - at[1]], across));
        const most = c.gap / SHALLOW;
        c.span = [c.at - c.gap, c.at + c.gap];
        c.tips = [];
        [-1, 1].forEach(side => {
          let way = 0;
          while (way < most && far(spotAt(line, c.at + side * way).p) < c.gap) way += 0.5;
          const s = c.at + side * way, end = spotAt(line, s), t = [end.t[0] * side, end.t[1] * side], n = [-t[1], t[0]];
          // How far the corners of the end lean, so that it runs parallel to
          // the upper line.
          const lean = half * dot(c.upper, t) / dot(c.upper, n), slanted = half && way < most && Math.abs(lean) <= half / SHALLOW;
          const edge = s + side * (slanted ? Math.abs(lean) : 0);
          c.span[side < 0 ? 0 : 1] = edge;
          if (!slanted || edge < 0 || edge > total) return;
          // The pieces are sampled every 1.5 pixels, so the tip reaches past that.
          const base = add(spotAt(line, edge).p, t, 2);
          if (wild([base, end.p])) return;
          c.tips.push([add(base, n, half), add(add(end.p, n, half), t, lean), add(add(end.p, n, -half), t, -lean), add(base, n, -half)]);
        });
      });
    };
    // Keeps the parts of each cut line outside the gaps.
    const pieces = ({ pts, cuts }) => {
      const out = [];
      let piece = [pts[0]], at = 0;
      const inGap = s => cuts.some(c => s > c.span[0] && s < c.span[1]);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], step = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(step / 1.5));
        for (let m = 1; m <= n; m++) {
          const q = [a[0] + (b[0] - a[0]) * m / n, a[1] + (b[1] - a[1]) * m / n];
          if (inGap(at + step * m / n)) { if (piece.length > 1) out.push(piece); piece = []; } else piece.push(q);
        }
        at += step;
      }
      if (piece.length > 1) out.push(piece);
      return out;
    };
    lines.forEach((list, rec) => {
      if (!list.some(line => line.cuts.length)) return;
      list.forEach(shape);
      list.filter(line => line.list === 'strokes').forEach(line => line.cuts.forEach(c => c.tips.forEach(tip => {
        rec.tips.push(tip);
        // A tip has the color of the stretch it ends.
        (rec.tipPaints = rec.tipPaints || rec.tips.slice(0, -1).map(() => undefined)).push(rec.paints ? rec.paints[line.index] : undefined);
      })));
      ['strokes', 'ringLine'].forEach(name => {
        const kept = list.filter(line => line.list === name).map(line => ({ line, parts: line.cuts.length ? pieces(line) : [line.pts] }));
        // The colors of stretches stay with the pieces of their strokes.
        if (name === 'strokes' && rec.paints) rec.paints = kept.flatMap(({ line, parts }) => parts.map(() => rec.paints[line.index]));
        rec[name] = kept.flatMap(({ parts }) => parts);
      });
    });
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
          Object.assign(place, { f: f === null ? goal.f : f, s: 0.001, h: goal.h * 0.001 / goal.s, n: goal.n * 0.001 / goal.s });
        }
      } else if (place.h * goal.h < 0) {
        // Changing sides happens at once, so that no loop crosses the rim.
        place.h = goal.h * place.s / goal.s;
      }
      ['f', 's', 'h', 'n'].forEach(value => motion.ease(place, value, goal[value], 1e-4));
      state.kids.set(kid.id, place);
      return place;
    });
  }

  // ----------------------------------------------------------------- scene

  // How far a point on screen is from the line that a loop draws itself,
  // including the ring of an any-order loop. Lines are thin, so clicks are
  // measured against this distance instead of against the drawn stroke.
  function distanceToLine(rec, p) {
    let best = Infinity;
    rec.strokes.concat(rec.ringLine).forEach(pts => {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], d = [b[0] - a[0], b[1] - a[1]], size = dot(d, d);
        const t = size ? clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / size, 0, 1) : 0;
        best = Math.min(best, Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]));
      }
    });
    return best;
  }

  // How far a point on screen is from the rim of a loop: its circle, or its
  // straight line. The line of a sub-loop runs along the rim of its parent for
  // a while before it leaves, and there the rim tells that it is the parent's.
  function distanceToRim(rec, p) {
    if (rec.point) return Infinity;
    if (!rec.flat) return Math.abs(Math.hypot(p[0] - rec.C[0], p[1] - rec.C[1]) - rec.r);
    const c = lineCoords(rec, p);
    return Math.abs(c.x) <= rec.rim.L / 2 ? Math.abs(c.y) : Infinity;
  }

  // Where a point is next to an open line: along it from its middle, and how
  // far it is on the side of its outside loops. On a line on the canvas, that
  // is to the right and up.
  function lineCoords(rec, p) {
    if (rec.rim.project) {
      const { q, y } = rec.rim.project(p);
      return { x: q - rec.rim.L / 2, y };
    }
    const { t, o } = rec.rim.at(0), d = [p[0] - rec.C[0], p[1] - rec.C[1]];
    return { x: dot(d, t), y: dot(d, o) };
  }

  // How far a pointer is from an open line that a dragged line could join, or
  // Infinity when it is outside the line's zone. The zone runs along the line,
  // from a little before its start to `reach` (in line units) past its end. A
  // dragged line joins the line with the smallest gap.
  function joinGap(rec, p, reach) {
    const z = rec.r / LINE_SCALE, c = lineCoords(rec, p), half = rec.rim.L / 2;
    // An exit leaves its checkpoint along a bend before its straight part
    // begins. A pointer on the bend is measured to the drawn exit, so that the
    // exit takes a drop there when it is nearer than the line it leaves. The
    // bend begins at the checkpoint, so behind it, before the start of a line
    // that the exit leaves from its start, a drop still lands on the canvas.
    if (rec.exit && c.x < -half && c.x >= lineCoords(rec, rec.parent.C).x) {
      const drawn = distanceToLine(rec, p);
      if (drawn < 110 * z) return drawn;
    }
    if (c.x <= -half - 10 || c.x >= half + reach * z || Math.abs(c.y) >= 110 * z) return Infinity;
    return Math.hypot(Math.max(0, c.x - half, -half - c.x), c.y);
  }

  // Whether two segments cross.
  function segmentsCross(a, b, c, d) {
    const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  }

  // Whether an outline, given as a list of points, has a loop completely inside
  // it: its circle, or the whole length of an open line.
  function encloses(outline, rec) {
    const from = rec.flat ? rec.rim.at(0).p : rec.C, to = rec.flat ? rec.rim.at(rec.rim.L).p : rec.C;
    let inside = false;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length], d = [b[0] - a[0], b[1] - a[1]], size = dot(d, d);
      if ((a[1] > from[1]) !== (b[1] > from[1]) && from[0] < a[0] + d[0] * (from[1] - a[1]) / d[1]) inside = !inside;
      if (rec.flat) {
        const line = rec.rim.corners || [from, to];
        for (let j = 1; j < line.length; j++) if (segmentsCross(a, b, line[j - 1], line[j])) return false;
      } else {
        const t = size ? clamp(dot([from[0] - a[0], from[1] - a[1]], d) / size, 0, 1) : 0;
        if (Math.hypot(a[0] + d[0] * t - from[0], a[1] + d[1] * t - from[1]) < rec.r) return false;
      }
    }
    return inside;
  }

  const toScreen = (view, size, x, y) => [(x - view.x) * view.z + size.w / 2, (y - view.y) * view.z + size.h / 2];
  const toWorld = (view, size, p) => [(p[0] - size.w / 2) / view.z + view.x, (p[1] - size.h / 2) / view.z + view.y];

  /*
   * Builds everything visible. `motion` may be null for a still picture.
   * `options.steady` is a set of free-standing loops that follow the pointer and
   * must not lag behind it; `options.held` is a set of loops that are being dragged.
   */
  function buildScene(doc, view, size, motion, options) {
    const M = Loops.model, opts = options || {};
    const scene = { roots: [], loops: [], byKey: new Map(), moving: false };

    const record = (data, parent) => {
      data.parent = parent;
      data.key = data.path.join('/');
      data.held = !!(parent && parent.held) || !!(opts.held && opts.held.has(data.loop.id));
      data.body = M.bodyOf(doc, data.loop);
      data.strokes = [];
      // Where the line passes under itself, and the ends of the line there.
      data.under = null;
      data.tips = [];
      data.tipPaints = null;
      // The ring of an any-order loop and the arrows on it.
      data.ringLine = [];
      data.ringArrows = [];
      // Stretch colors, see walk() and stroke().
      data.tones = null;
      data.paints = null;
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
    // `paints` runs alongside `strokes` on a line with stretch colors: the
    // color of each stroke, undefined for the line's own.
    const stroke = (rec, pts, color) => {
      const pieces = clipStroke(pts, size);
      rec.strokes.push(...pieces);
      if (rec.paints) pieces.forEach(() => rec.paints.push(color));
    };
    // The line from a to b, cut where a stretch of another color begins.
    const paint = (rec, a, b) => {
      if (!rec.tones) { stroke(rec, arcPoints(rec.rim, a, b, size)); return; }
      const ends = [a].concat(rec.tones.cuts.map(cut => cut.q).filter(q => q > a && q < b), [b]);
      for (let i = 1; i < ends.length; i++) stroke(rec, arcPoints(rec.rim, ends[i - 1], ends[i], size), toneAt(rec, (ends[i - 1] + ends[i]) / 2));
    };

    // Draws the sub-loops of a loop, and what the line does between them.
    // Returns the outline of the loop's area, which follows the line around the
    // foot of each sub-loop, so that the color reaches the line everywhere.
    const walk = rec => {
      const { r, body } = rec, kids = body.kids;
      const { points, goals, extent } = arrange(doc, kids, rec.kind, rec.ring, rec.span, rec.exit, rec.head, rec.gap), count = points.length;
      const placed = placeKids(motion, rec.key, kids, goals);
      // A line turns at its checkpoints that have a way of their own.
      if (rec.flat) rec.rim = bentRim(rec.rim, turnsOf(kids, k => placed[kids.indexOf(k)].f, rec.rim.L));
      const { rim } = rec;
      const spots = points.map(point => {
        const places = point.loops.map((k, j) => placed[point.index + j]);
        if (M.isCheckpoint(point.loops[0])) {
          const dot = dotRadius(r, places[0].s);
          return { q: places[0].f * rim.L, reach: 1.6 * dot, drawn: dot >= TINY ? [{ loop: point.loops[0], r: dot, point: true }] : [] };
        }
        point.loops.forEach((k, j) => {
          if (k.inside && !rec.flat) rec.clear = Math.min(rec.clear, r * (1 + places[j].h - extent * places[j].s));
        });
        // Loops too small to draw leave no trace on the rim.
        const drawn = point.loops.map((loop, j) => ({ loop, r: places[j].s * r, h: places[j].h * r, neck: places[j].n * r })).filter(d => d.r >= TINY);
        return { q: places[0].f * rim.L, reach: r * Math.max(...places.map(p => p.n)), drawn };
      });
      // Checkpoints cut an open line into stretches, which may have colors of
      // their own. The switch of an exit, drawn already, is its first stretch.
      if (rec.flat && ('leadColor' in body || kids.some(k => M.isCheckpoint(k) && 'lineColor' in k))) {
        rec.tones = { lead: body.leadColor, cuts: points.map((point, i) => ({ q: spots[i].q, loop: point.loops[0] })).filter(cut => M.isCheckpoint(cut.loop)).map(cut => ({ q: cut.q, color: cut.loop.lineColor })) };
        rec.paints = rec.strokes.map(() => body.leadColor);
      }
      const outline = walkRim(rec, spots);
      exits(rec, spots);

      const inner = rec.subs.filter(one => one.loop.inside);
      if (inner.length === 1 && !rec.flat) {
        const o = [inner[0].C[0] - rec.C[0], inner[0].C[1] - rec.C[1]], half = (r - rec.clear) / 2;
        rec.spare = { C: add(rec.C, o, -half / Math.hypot(o[0], o[1])), r: r - half };
      }
      if (!rec.ring || rec.flat) label(rec, points, spots.map(spot => [spot.q - spot.reach, spot.q + spot.reach]), count);
      return outline;
    };

    // The stretches of line between the sub-loops, with their labels and arrows.
    const label = (rec, points, gaps, count) => {
      const { rim, body } = rec, L = rim.L, whole = rec.kind === 'ring' && count > 0;
      // The middle of each point, where its loop crosses the line or its dot
      // sits. Arrows are halfway between these, not between the ends of the
      // visible line, so that a loop sits as far from the arrow before it as
      // from the one after it, whatever the size of the things on either side.
      const mids = gaps.map(([a, b]) => (a + b) / 2);
      // On an exit an arrow sits on the exit's grid of half steps, at the place
      // nearest the middle of its stretch that fits in it, so that it lines up
      // with the arrows of the line it leaves even where the exit's first
      // stretch starts on its switch. Elsewhere it sits in the middle.
      const unit = (rec.gap || GRID) * rec.r / 2, origin = (rec.head === undefined ? EXIT_HEAD : rec.head) * rec.r;
      const arrowAt = (a, b, middle, room) => {
        if (!rec.exit) return clamp(middle, a + room, b - room);
        let q = origin + Math.round((middle - origin) / unit) * unit;
        if (q < a + room) q += unit;
        if (q > b - room) q -= unit;
        return clamp(q, a + room, b - room);
      };
      const stretch = (a, b, key, i, from = a, to = b) => {
        // A checkpoint at the start or the end of an open line leaves no line
        // before or after it.
        if (b <= a) return;
        // The arrow stays inside its stretch, clear of the line's ends.
        const room = Math.min((b - a) / 2, 1.2 * Math.min(8, 0.17 * rec.r));
        const owner = key === 'after' ? points[i].loops[0] : rec.loop;
        const path = key === 'after' ? rec.path.concat(owner.id) : rec.path;
        rec.stretches.push({
          id: path.join('/') + ':' + key, key, path, rec, a, b, mid: rim.at((a + b) / 2),
          arrowQ: arrowAt(a, b, (from + to) / 2, room),
          text: key === 'after' ? owner.after : body.lead
        });
      };
      // An exit's first stretch begins where its switch looks straight. A
      // sub-loop's line begins and ends at its crossing, below the gap in its
      // rim, so that its arrows sit halfway between the crossing and its own
      // sub-loops: on a round loop, at its widest.
      const foot = rec.kind === 'curl' ? FOOT * rec.r : 0, start = rec.exit ? -(rec.level || 0) : -foot;
      if (count && !whole) stretch(0, gaps[0][0], 'lead', 0, start, mids[0]);
      // Between sub-loops in any order there is no line to label.
      if (!rec.ring) for (let i = 1; i < count; i++) stretch(gaps[i - 1][1], gaps[i][0], 'after', i - 1, mids[i - 1], mids[i]);
      if (whole) {
        // The end and the start of a circle meet in one line. It belongs to the
        // last sub-loop; a label of its own for the start, left over from when
        // the loop was open, gets the second half.
        const a = gaps[count - 1][1], b = L + gaps[0][0];
        if (body.lead) {
          stretch(a, (a + b) / 2, 'after', count - 1);
          stretch((a + b) / 2, b, 'lead');
        } else stretch(a, b, 'after', count - 1, mids[count - 1], L + mids[0]);
      } else if (count) {
        stretch(gaps[count - 1][1], L, 'after', count - 1, mids[count - 1], L + foot);
      } else if (rec.flat || body.lead) {
        stretch(0, L, 'lead', 0, start, L);
      }
      rec.arrows = rec.stretches.length
        ? rec.stretches.map(s => ({ at: rim.at(s.arrowQ), len: s.b - s.a, color: toneAt(rec, s.arrowQ) })) : [{ at: rim.at(L / 2), len: L, color: toneAt(rec, L / 2) }];
    };

    // Draws the rim with everything on it. The line of an ordinary loop curls
    // into one sub-loop after the other, so the rim has a gap at each of them.
    // A ring has no gaps.
    const walkRim = (rec, spots) => {
      const { rim, r, ring, flat } = rec, outline = [];
      // The area of a nested ring begins where the parent's line runs into it.
      const ahead = ring && rec.parent ? (FOOT - RING_LOOK.join) * r : 0;
      // `from` is where the line continues, `edge` where the area does.
      let from = 0, edge = -ahead;
      spots.forEach(({ q, drawn }) => {
        if (!drawn.length) return;
        // The line runs through a checkpoint.
        if (drawn[0].point) { point(rec, drawn[0].loop, q, drawn[0].r); return; }
        // Of two loops, the smaller one takes off last and lands first.
        const neck = Math.min(...drawn.map(d => d.neck));
        if (!ring) {
          paint(rec, from, q - neck);
          from = q + neck;
        }
        // The area ends at the line of the outside loop. An inside loop on its
        // own takes a little off the area, but a ring closes it there.
        const border = drawn.find(d => !d.loop.inside) || (ring ? null : drawn[0]);
        const foot = rim.at(q).p;
        drawn.forEach(d => {
          if (!nearScreen(foot[0], foot[1], Math.abs(d.h) + REACH * d.r, size)) return;
          const own = isRing(doc, d.loop), line = sub(rec, d.loop, curl(rim, q, d.r, d.h, d.neck, d.loop.inside, own, own || ring), d.r, own);
          if (d === border) {
            outline.push(...arcPoints(rim, edge, q - d.neck, size), ...line);
            edge = q + d.neck;
          }
        });
        if (drawn.length > 1) rec.forks.push({ p: foot, r: neck });
        // An arrow below each sub-loop shows that the ring leads past it.
        else if (ring) rec.ringArrows.push({ at: rim.at(q), len: r });
      });
      outline.push(...arcPoints(rim, edge, rim.L + ahead, size));
      if (!ring) {
        paint(rec, from, rim.L);
      } else if (flat) {
        // The start and the end of an open line are fixed. Only the part in
        // between can be walked in any order.
        const first = spots[0], last = spots[spots.length - 1];
        paint(rec, 0, first.q - first.reach);
        paint(rec, last.q + last.reach, rim.L);
        rec.ringLine = clipStroke(arcPoints(rim, first.q - first.reach, last.q + last.reach, size), size);
      } else {
        rec.ringLine = clipStroke(arcPoints(rim, 0, 2 * PI * r, size), size);
        // One more where the parent's line passes by.
        if (rec.parent) rec.ringArrows.push({ at: rim.at(-FOOT * r), len: r });
      }
      return outline;
    };

    // A checkpoint on the rim of a loop. It has no line of its own; `out` is the
    // direction away from the loop, where its label goes, and `at` where its
    // exits leave.
    const point = (parent, loop, q, r) => {
      const at = parent.rim.at(q);
      record({ loop, path: parent.path.concat(loop.id), group: parent.group, kind: 'point', point: true, C: at.p, r, rim: null, out: at.o, at, q, ring: false }, parent);
      if (parent.flat && q <= 0) parent.started = true;
      if (parent.flat && q >= parent.rim.L) parent.ended = true;
    };

    /*
     * The exit lines of the checkpoints on a rim. Each one runs alongside the
     * rim, as far from it as the sub-loops there and the exits before it on the
     * same side allow. Sub-loops never move for an exit; the exit moves away,
     * up to a few times its usual distance, and beyond that it crosses them.
     */
    const exits = (rec, spots) => {
      const { rim } = rec, discs = [], bands = [];
      spots.forEach(({ q, drawn }) => drawn.forEach(d => {
        if (d.point) return;
        const at = rim.at(q), full = Loops.model.bodyOf(doc, d.loop).kids.some(k => !k.inside);
        discs.push({ C: add(at.p, at.o, d.h), R: d.r * (full ? 2.3 : 1.15) });
      }));
      // Exits off a circle pass around it and the loops on it.
      const extent = rim.flat ? 0 : Math.max(rim.r, ...discs.map(d => Math.hypot(d.C[0] - rim.C[0], d.C[1] - rim.C[1]) + d.R));
      // How far beyond that the exits that pass around the circle reach so
      // far, above and below, so that those of different checkpoints stack.
      const around = new Map();
      // Off an open line, the exits of later checkpoints are placed first and
      // run nearest to it: an earlier exit long enough to reach them then runs
      // below them instead of crossing their switches.
      const order = rim.flat ? rec.subs.slice().reverse() : rec.subs;
      order.forEach(pt => {
        if (!pt.point || !pt.body.kids.length) return;
        // How far the exits so far reach on each side, and how far away the
        // first one there runs. Later exits on a side run further away but
        // switch over almost as soon, so that they fan out without crossing:
        // the length grows with the fourth root of the distance, slower than
        // the steepest part of the curve moves out.
        const reached = new Map(), first = new Map(), turned = new Map(), under = new Map();
        pt.body.kids.forEach(exit => {
          const side = exitSide(rim, pt.at, exit, pt.q), { s } = side, t = pt.at.t;
          const plan = exitPlan(doc, exit, side.r, rim.flat ? exitGap(doc, rec, side.r) : GRID);
          keepClear(side, plan);
          // Off an open line, the exit sits on the line's grid, along whichever
          // way it runs.
          const step = plan.gap * plan.r, room = 1.2 * Math.min(8, 0.17 * plan.r), least = firstRoom(doc, exit, plan.r, plan.gap);
          // An exit's first stretch begins where its switch looks straight.
          const made = (own, curve, more) => {
            const line = record({ loop: exit, path: pt.path.concat(exit.id), group: rec.group, kind: 'line', flat: true, exit: true, started: true, span: plan.span, gap: plan.gap, head: plan.head, C: own.C, r: plan.r, rim: own, ring: isRing(doc, exit) }, pt);
            const t0 = own.at(0).t;
            line.level = EXIT_LEVEL * Math.abs(dot([curve[5][0] - curve[0][0], curve[5][1] - curve[0][1]], t0));
            stroke(line, bezierPoints(curve, size));
            (more || []).forEach(piece => stroke(line, bezierPoints(piece, size)));
            walk(line);
          };
          if (side.turn) {
            // Exits that turn the same way stand side by side.
            const shift = turned.get(side.key) || 0;
            const sides = pt.body.kids.map(e => exitSide(rim, pt.at, e, pt.q)), mates = pt.body.kids.filter((e, i) => sides[i].turn && sides[i].key === side.key);
            // The loops below the line ahead that the lanes would meet: how deep
            // they hang and where the nearest begins. The first exit of a group
            // decides it, from how far the group is likely to reach, so that
            // all its lanes share it.
            if (!under.has(side.key)) {
              const reach = Math.abs(dot(side.s, pt.at.t)) > 0.5 ? (mates.length - 1) * 2 * laneOf((plan.near + plan.far + EXIT_GAP * plan.r) / 2, plan.r) + GRID * plan.r : 0;
              const ahead = discs.map(({ C, R }) => ({ R, x: dot([C[0] - pt.C[0], C[1] - pt.C[1]], pt.at.t), y: dot([C[0] - pt.C[0], C[1] - pt.C[1]], side.d) }))
                .filter(({ R, x, y }) => x + R > 0 && x - R < reach && y > 0);
              const deepest = Math.max(0, ...ahead.map(({ R, y }) => y + R));
              under.set(side.key, { base: deepest > 0 ? laneOf(deepest + 0.15 * plan.r, plan.r) : 0, clear: Math.min(Infinity, ...ahead.map(({ R, x }) => x - R)) });
            }
            const fan = Object.assign({ k: mates.indexOf(exit), n: mates.length - 1, others: sides.some((other, i) => other.turn && pt.body.kids[i] !== exit) }, under.get(side.key));
            const { rim: own, curve, more } = clearOf(doc, exit, plan, rimsUp(rec), extra => gridTurn(doc, exit, pt.at, side, side.least, shift, plan, extra, step, room, least, fan));
            turned.set(side.key, 2 * laneOf((shift + plan.near + plan.far + EXIT_GAP * plan.r) / 2, plan.r));
            made(own, curve, more);
            return;
          }
          const sideKey = rim.flat ? side.sign : side.d.join() + side.sign;
          // Off an open line exits run on a grid across it too, half a step
          // apart, so that they line up with the exits of other checkpoints.
          const snap = D => (rim.flat ? laneOf(D, plan.r) : D);
          // On the grid the lanes keep exits apart, so off an open line the next
          // one only needs room for the lines and labels between them, which
          // keeps them evenly spaced.
          let D = snap(Math.max(side.least, reached.has(sideKey) ? reached.get(sideKey) + plan.near + (rim.flat ? 0 : EXIT_GAP * plan.r) : 0));
          let limit = 4 * D;
          const margin = 0.15 * plan.r;
          if (!rim.flat) {
            // Exits of different checkpoints that run the same way stack.
            const key = side.d.join() + side.sign, passes = aroundCircle(pt.at, s, side.d);
            if (passes && around.has(key)) D = Math.max(D, around.get(key) + plan.near + EXIT_GAP * plan.r);
            const { rim: own, curve, x } = exit.dir
              ? clearOf(doc, exit, plan, rimsUp(rec), extra => circleExit(rim, pt.at, s, D, plan, extent, first.get(key), side.d, extra))
              : circleExit(rim, pt.at, s, D, plan, extent, first.get(key), side.d);
            if (passes) around.set(key, D + plan.far);
            if (!first.has(key)) first.set(key, x);
            made(own, curve);
            reached.set(key, D + plan.far);
            return;
          }
          const align = D => gridExit(doc, exit, plan, gridSpot(switchFor(D), room, least, step), switchFor(D));
          const usual = D => (first.has(side.sign) ? EXIT_SWITCH * first.get(side.sign) * Math.pow(D / first.get(side.sign), 0.25) : EXIT_SWITCH * D);
          // The switch ends before the first grid arrow. Switches of one
          // length but different depths are stretched copies of each other, so
          // they never cross.
          const switchFor = D => gridSwitch(usual(D), step, room, least);
          // Pushing the exit further away also makes its switch longer, so this
          // looks again a few times.
          for (let pass = 0; pass < 4; pass++) {
            align(D);
            const from = 0.5 * switchFor(D), to = switchFor(D) + plan.L, before = D;
            discs.forEach(({ C, R }) => {
              const rel = [C[0] - pt.C[0], C[1] - pt.C[1]], along = dot(rel, t), across = dot(rel, s);
              if (along + R < from || along - R > to || across + R < D - plan.near || across - R > D + plan.far) return;
              D = Math.max(D, across + R + plan.near + margin);
            });
            // Exits of other checkpoints on the same open line run parallel.
            // One that runs past where such an exit leaves the line would cross
            // its switch at any depth above it, so it runs below it instead.
            bands.forEach(band => {
              if (band.sign !== side.sign || band.pt === pt || pt.q + to < band.from || pt.q + from > band.to || band.hi < D - plan.near) return;
              const across = pt.q + to > band.q && pt.q + from < band.sw;
              if (!across && band.lo > D + plan.far) return;
              // On the grid this keeps the same room as between the exits of
              // one checkpoint, so that they are spaced alike.
              D = Math.max(D, band.hi + plan.near + (rim.flat ? 0 : margin));
              // How far an exit may move for loops is limited, but it always
              // moves past other exits, which would otherwise cross it.
              limit = Math.max(limit, snap(D));
            });
            D = snap(D);
            if (D > limit) { D = limit; break; }
            if (D === before) break;
          }
          // The switch itself must not pass through a loop beside the line near
          // the checkpoint, such as an inside loop right after it. It gets
          // steeper first, down to MIN_SWITCH of its distance, then leaves the
          // dot at a slant, up to MAX_LEAN, and then the exit moves further
          // away, up to the limit. Beyond that it crosses, as before.
          const beside = discs.filter(({ C }) => dot([C[0] - pt.C[0], C[1] - pt.C[1]], s) > 0);
          const through = (D, a, lean) => {
            if (!beside.length) return false;
            const pts = bezierPoints(exitRim(pt.at, rim.bend, s, D, a, plan, lean).curve, size);
            return beside.some(({ C, R }) => pts.some(q => Math.hypot(q[0] - C[0], q[1] - C[1]) < R + margin));
          };
          let a = switchFor(D), lean = steepLean(D, a);
          for (let tries = 0; tries < 80 && through(D, a, lean); tries++) {
            const most = MAX_LEAN + steepLean(D, switchFor(D));
            if (a > MIN_SWITCH * D) { a = Math.max(MIN_SWITCH * D, a * 0.85); lean = steepLean(D, a); }
            else if (lean < most) { lean = Math.min(most, lean + 0.35); a = switchFor(D); }
            else if (D < limit) { D = Math.min(limit, snap(D * 1.15)); a = switchFor(D); lean = steepLean(D, a); }
            else { a = switchFor(D); lean = steepLean(D, a); break; }
          }
          gridExit(doc, exit, plan, gridSpot(a, room, least, step), a);
          const { rim: own, curve } = exitRim(pt.at, rim.bend, s, D, a, plan, lean);
          if (!first.has(side.sign)) first.set(side.sign, D);
          made(own, curve);
          reached.set(side.sign, D + plan.far);
          if (rec.flat) bands.push({ pt, q: pt.q, sw: pt.q + a, sign: side.sign, from: pt.q + a * 0.5, to: pt.q + a + plan.L, lo: D - plan.near, hi: D + plan.far });
        });
      });
    };

    // Returns the line at the foot of the sub-loop, which bounds the parent.
    const sub = (parent, loop, c, r, ring) => {
      const rec = record({ loop, path: parent.path.concat(loop.id), group: parent.group, kind: 'curl', C: c.rim.C, r, rim: c.rim, ring }, parent);
      const into = bezierPoints(c.entry, size), out = bezierPoints(c.exit, size);
      const t = crossing(c), [entryFoot, entryTop] = splitBezier(c.entry, t), [exitTop, exitFoot] = splitBezier(c.exit, 1 - t);
      const up = bezierPoints(entryFoot, size), over = bezierPoints(entryTop, size), down = bezierPoints(exitFoot, size);
      // The way in passes below the way out. In tiny loops, a gap would look like
      // a broken line.
      if (r < 12) stroke(rec, into);
      else {
        const width = lineWidth(r), ahead = [exitFoot[1][0] - exitFoot[0][0], exitFoot[1][1] - exitFoot[0][1]], steps = Math.hypot(...ahead);
        rec.under = { lower: [up.slice().reverse(), over], upper: [ahead[0] / steps, ahead[1] / steps], gap: 0.8 * width };
        const { lines, tips } = passUnder(rec.under, width / 2);
        stroke(rec, lines[0].reverse());
        stroke(rec, lines[1]);
        rec.under.strokes = rec.strokes.length;
        rec.tips = tips.filter(tip => !wild(tip));
      }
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
      const scale = rootScale(doc, root), span = root.open ? lineSpan(doc, root.loop) : SPAN;
      let place = { x: root.x, y: root.y, scale, angle, span };
      if (motion) {
        const old = motion.states.get(id);
        if (old && old.root) place = old.root;
        else if (!first) place.scale = 0.2 * scale;
        if (opts.steady && opts.steady.has(id)) { place.x = root.x; place.y = root.y; }
        motion.ease(place, 'x', root.x, 0.1 / view.z);
        motion.ease(place, 'y', root.y, 0.1 / view.z);
        motion.ease(place, 'scale', scale, 1e-3);
        motion.ease(place, 'angle', angle, 1e-4);
        // A line grows and shrinks smoothly; older states have no length yet.
        if (place.span === undefined) place.span = span;
        motion.ease(place, 'span', span, 1e-3);
        motion.states.set(id, Object.assign({}, old, { root: place }));
      }
      const C = toScreen(view, size, place.x, place.y), z = view.z * place.scale;
      // Keeping the state of an unseen free-standing loop keeps it from
      // growing in when the user pans back to it.
      // Exits can reach well beyond an open line.
      if (!nearScreen(C[0], C[1], (root.open ? 7 + place.span : 4.2) * LINE_SCALE * z, size)) {
        if (motion) motion.next.set(id, { root: place });
        return;
      }
      const group = { id, loops: [] };
      // A checkpoint on its own is a dot the size of one on a line, with its
      // name below.
      if (M.isCheckpoint(root.loop)) {
        const line = LINE_SCALE * z;
        record({ loop: root.loop, path: [id], group, kind: 'point', point: true, C, r: dotRadius(line, DOT), line, rim: null, out: [0, 1], at: { p: C, t: [1, 0], o: [0, -1] }, q: 0, ring: false }, null);
        scene.roots.push(group);
        return;
      }
      const rim = rootRim(C, z, root.open, place.angle, root.loop.dir, place.span);
      // A line's center is the middle of its length, which lineCoords counts
      // from. Its loops get the sizes of its full length at once, so that
      // they do not shrink while it grows.
      const rec = record(Object.assign({ loop: root.loop, path: [id], group, kind: root.open ? 'line' : 'ring', flat: root.open, C: root.open ? rim.C : C, r: rim.r, rim, ring: isRing(doc, root.loop) },
        root.open ? { span } : null), null);
      scene.roots.push(group);
      const outline = walk(rec);
      if (!root.open && rim.r >= TINY) rec.fill = clipArea(outline, size);
      cutExits(group);
    });
    // Comments are boxes on the screen, in the order of the document: later
    // ones lie on top.
    scene.notes = M.notesOf(doc).map(note => {
      const [x, y] = toScreen(view, size, note.x, note.y);
      // `z` sizes the text, which keeps its size within the box at any scale.
      return { note, key: note.id, x, y, w: note.w * view.z, h: note.h * view.z, z: view.z * M.scaleOf(note) };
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
    if (M.isCheckpoint(root.loop)) return { x: root.x, y: root.y, r: dotRadius(LINE_SCALE * rootScale(doc, root), DOT), flat: false };
    let kind = root.open ? 'line' : 'ring';
    // `span` is the length of the line the loop is on, in radii; `onExit`
    // says whether that line is an exit.
    let span = root.open ? lineSpan(doc, root.loop) : undefined, onExit = false, head = 0, gap;
    let rim = rootRim([root.x, root.y], rootScale(doc, root), root.open, ringStart(M.pointsOf(M.bodyOf(doc, root.loop).kids).length), root.loop.dir, span);
    // The rims so far, which exits stay clear of.
    const rims = [rim];
    for (let i = 1; i < chain.length; i++) {
      const kid = chain[i], kids = M.bodyOf(doc, chain[i - 1]).kids;
      const goals = arrange(doc, kids, kind, isRing(doc, chain[i - 1]), span, onExit, head, gap).goals, goal = goals.get(kid.id);
      if (rim.flat) rim = bentRim(rim, turnsOf(kids, k => goals.get(k.id).f, rim.L));
      if (M.isCheckpoint(kid)) {
        const at = rim.at(goal.f * rim.L);
        if (i === chain.length - 1) return { x: at.p[0], y: at.p[1], r: dotRadius(rim.r, DOT), flat: false };
        // An exit, where it would be without others on its side.
        const exit = chain[++i], side = exitSide(rim, at, exit, goal.f * rim.L);
        const from = { exit: onExit, gap, r: rim.r, loop: chain[i - 2], span };
        const plan = exitPlan(doc, exit, side.r, rim.flat ? exitGap(doc, from, side.r) : GRID);
        keepClear(side, plan);
        const base = rim, up = rims.slice();
        // As drawn: off an open line, the exit sits on the line's grid.
        const step = plan.gap * plan.r, room = 1.2 * Math.min(8, 0.17 * plan.r), least = firstRoom(doc, exit, plan.r, plan.gap);
        if (base.flat && !side.turn) side.least = laneOf(side.least, plan.r);
        let a = EXIT_SWITCH * side.least;
        if (base.flat && !side.turn) {
          a = gridSwitch(a, step, room, least);
          gridExit(doc, exit, plan, gridSpot(a, room, least, step), a);
        }
        // Off a circle, it passes around the loops on it as well.
        const extent = base.flat ? 0 : Math.max(base.r, ...kids.filter(k => !M.isCheckpoint(k)).map(k => {
          const g = goals.get(k.id), on = base.at(g.f * base.L), C = add(on.p, on.o, g.h * base.r);
          return Math.hypot(C[0] - base.C[0], C[1] - base.C[1]) + g.s * base.r * (M.bodyOf(doc, k).kids.some(sub => !sub.inside) ? 2.3 : 1.15);
        }));
        rim = side.turn ? clearOf(doc, exit, plan, up, extra => gridTurn(doc, exit, at, side, side.least, 0, plan, extra, step, room, least)).rim
          : base.flat ? exitRim(at, base.bend, side.s, laneOf(side.least, plan.r), a, plan).rim
            : exit.dir ? clearOf(doc, exit, plan, up, extra => circleExit(base, at, side.s, side.least, plan, extent, undefined, side.d, extra)).rim
              : circleExit(base, at, side.s, side.least, plan, extent, undefined, side.d).rim;
        rims.push(rim);
        kind = 'line';
        span = plan.span;
        head = plan.head;
        gap = plan.gap;
        onExit = true;
        continue;
      }
      span = undefined;
      onExit = false;
      head = 0;
      gap = undefined;
      rim = curl(rim, goal.f * rim.L, goal.s * rim.r, goal.h * rim.r, goal.n * rim.r, kid.inside, isRing(doc, kid), false).rim;
      rims.push(rim);
      kind = 'curl';
    }
    return Object.assign({ x: rim.C[0], y: rim.C[1], r: rim.r, flat: !!rim.flat }, rim.flat ? { L: rim.L } : null);
  }

  // Where a loop is as drawn. `locate` only estimates: it places an exit as if
  // it were alone on its side, so items below stacked exits come out far from
  // where they are. This lays out the free-standing loop the item is in,
  // without motion, zoomed in far enough that the item is drawn, and reads the
  // item off it; it falls back to the estimate for what that does not draw.
  function spotOf(doc, path) {
    const root = Loops.model.findRoot(doc, path[0]), guess = locate(doc, path);
    if (!root || !guess || path.length < 2) return guess;
    const one = Object.assign({}, doc, { roots: [root], notes: [] });
    // Loops off the screen are not drawn either, so the screen covers well
    // beyond how far off the estimate can be.
    const z = Math.max(1, 40 / guess.r), view = { x: guess.x, y: guess.y, z }, size = { w: 4000 * z, h: 4000 * z };
    const rec = buildScene(one, view, size, null).byKey.get(path.join('/'));
    if (!rec || !(rec.point ? rec.C : rec.rim && rec.rim.C)) return guess;
    const [x, y] = toWorld(view, size, rec.point ? rec.C : rec.rim.C);
    if (rec.point) return { x, y, r: rec.r / view.z, flat: false };
    return Object.assign({ x, y, r: rec.rim.r / view.z, flat: !!rec.rim.flat }, rec.rim.flat ? { L: rec.rim.L / view.z } : null);
  }

  // The world rectangle that a free-standing loop takes up as drawn, with room
  // for its names, for fitting the view. `rootBounds` only estimates how far
  // exits reach, which stacked exits go well beyond. What draws nothing, such
  // as a lone checkpoint, keeps the estimate. Placing a group asks for the
  // same loops again and again, so the result is kept for each root record
  // and the prefabs it was drawn with: an edit makes new records.
  const boundsCache = new WeakMap();
  // `names` adds room for names, which below lines and beside dots stand
  // outside what is drawn; a thumbnail shows none.
  function drawnBounds(doc, root, names = true) {
    const kept = boundsCache.get(root);
    let box = kept && kept.prefabs === doc.prefabs ? kept.box : undefined;
    if (box === undefined) {
      box = measureBounds(doc, root);
      boundsCache.set(root, { prefabs: doc.prefabs, box });
    }
    if (!box) return rootBounds(doc, root);
    const pad = names ? 60 * rootScale(doc, root) : 0;
    return { left: box.left - pad, right: box.right + pad, top: box.top - pad, bottom: box.bottom + pad };
  }

  function measureBounds(doc, root) {
    const S = 40000, view = { x: root.x, y: root.y, z: 1 }, size = { w: S, h: S };
    const scene = buildScene(Object.assign({}, doc, { roots: [root], notes: [] }), view, size, null);
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    const take = (x, y, r) => { left = Math.min(left, x - r); right = Math.max(right, x + r); top = Math.min(top, y - r); bottom = Math.max(bottom, y + r); };
    scene.byKey.forEach(rec => {
      (rec.strokes || []).forEach(pts => pts.forEach(p => take(p[0], p[1], 0)));
      if (rec.C && !rec.flat) take(rec.C[0], rec.C[1], rec.r || 0);
    });
    if (left > right) return null;
    const [l, t] = toWorld(view, size, [left, top]), [r, b] = toWorld(view, size, [right, bottom]);
    return { left: l, right: r, top: t, bottom: b };
  }

  // The world rectangle that a free-standing loop takes up.
  // The bounds of a free-standing loop: those at its usual size, around its
  // place, times its own scale.
  function rootBounds(doc, root) {
    const own = Loops.model.scaleOf(root), b = usualBounds(doc, Object.assign({}, root, { x: 0, y: 0, scale: 1 }));
    return { left: root.x + b.left * own, right: root.x + b.right * own, top: root.y + b.top * own, bottom: root.y + b.bottom * own };
  }

  function usualBounds(doc, root) {
    if (Loops.model.isCheckpoint(root.loop)) return { left: root.x - 60, right: root.x + 60, top: root.y - 40, bottom: root.y + 60 };
    const kids = Loops.model.bodyOf(doc, root.loop).kids, full = kids.some(k => !k.inside);
    const M = Loops.model, exitList = kids.filter(M.isCheckpoint).flatMap(k => k.kids), turning = exitList.some(e => e.dir);
    if (root.open) {
      // Exits hang below the line and can run past its end, or anywhere when
      // they run a way of their own. The box is that of a line running right,
      // turned to the way this one runs.
      const exits = exitList.length > 0, reach = turning ? 340 : 0, length = lineSpan(doc, root.loop) * LINE_SCALE;
      const back = -LINE / 2 - 10 - reach, up = (full ? 235 : 60) + reach;
      // An exit grows with its points, so it can run far past the line's end:
      // its switch, then its own length, from its checkpoint. Lining up with
      // the line can make it somewhat longer than planned.
      let ahead = length - LINE / 2 + (exits ? 300 : 10);
      if (exits) {
        const span = lineSpan(doc, root.loop), goals = arrange(doc, kids, 'line', isRing(doc, root.loop), span).goals, r = LINE_SCALE * EXIT_LINE;
        kids.filter(M.isCheckpoint).forEach(k => k.kids.forEach(e => {
          const plan = exitPlan(doc, e, r), D = Math.max(EXIT_AWAY.line * LINE_SCALE, plan.near + 0.3 * r);
          ahead = Math.max(ahead, goals.get(k.id).f * length - LINE / 2 + EXIT_SWITCH * D + 1.5 * plan.L + r * SPAN / 3 + 60);
        }));
      }
      const down = exits ? 340 : kids.some(k => k.inside) ? 265 : 60;
      const t = WAYS[root.loop.dir] || WAYS.right, o = outsideOf(t);
      // A line that turns at a checkpoint: the box of its corners, with room
      // on every side.
      if (kids.some(k => M.isCheckpoint(k) && WAYS[k.dir])) {
        const span = lineSpan(doc, root.loop), goals = arrange(doc, kids, 'line', isRing(doc, root.loop), span).goals;
        const line = bentRim(rootRim([root.x, root.y], 1, true, 0, root.loop.dir, span), turnsOf(kids, k => goals.get(k.id).f, length));
        const room = Math.max(up, down), xs = (line.corners || []).map(c => c[0]), ys = (line.corners || []).map(c => c[1]);
        return { left: Math.min(...xs) - room, right: Math.max(...xs) + room, top: Math.min(...ys) - room, bottom: Math.max(...ys) + room };
      }
      const corners = [[back, up], [back, -down], [ahead, up], [ahead, -down]].map(([a, b]) => add(add([root.x, root.y], t, a), o, b));
      const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    }
    const R = RING * rootScale(doc, root) * (full ? (isRing(doc, root.loop) ? 2.35 : 2.1) : 1.1);
    // Exits run off to the right, around the circle, or any way of their own.
    const exits = exitList.length ? RING * 0.6 : 0, wide = turning ? 4 * exits : exits;
    return { left: root.x - R - (turning ? wide : 0), right: root.x + R + 4 * exits, top: root.y - R - wide, bottom: root.y + R + wide };
  }

  /*
   * Where a pointer is on a rim, for dragging: the position `v` along it, where
   * the slots of n points lie evenly spread over 0 to 1, and the side. On a
   * ring, v is measured from the top and wraps around.
   */
  function pointerOn(rec, m) {
    if (rec.flat) {
      const c = lineCoords(rec, m);
      return { v: (c.x + rec.rim.L / 2) / rec.rim.L, depth: -c.y / rec.r };
    }
    const x = m[0] - rec.C[0], y = m[1] - rec.C[1], T = 2 * PI, turn = v => ((v % T) + T) % T;
    const depth = 1 - Math.hypot(x, y) / rec.r, a = Math.atan2(y, x);
    if (rec.kind === 'ring') return { v: turn(a + PI / 2) / T, depth };
    const deg = turn(rec.rim.turn * (a - rec.rim.a0)) * 180 / PI;
    // Angles near the foot past the end of the line count as its start. The
    // slots are spread as slotAt() spreads them.
    const width = curlWidth(roomOf(rec.body.kids, 'curl').room);
    return { v: ((deg > 310 ? deg - 360 : deg) + 50 - 180) / width + 0.5, depth };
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
    RING, EMPTY_RING, LINE, LINE_SCALE, lineSpan, WAYS, rootScale, Motion, buildScene, locate, spotOf, rootBounds, drawnBounds, pointerOn, pointAt, wayTo, nearestPoint, gapAt,
    toneAt, toScreen, toWorld, arcPoints, clipStroke, clamp, lineWidth, passUnder, encloses, distanceToLine, distanceToRim, lineCoords, joinGap
  };
})(window);
