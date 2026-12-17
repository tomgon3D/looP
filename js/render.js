/*
 * Draws a scene from layout.js into an SVG element. Elements are kept between
 * frames and only attributes that changed are written, so an animation frame
 * does not rebuild the drawing.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const { clamp, arcPoints, clipStroke, lineWidth } = Loops.layout;
  const NS = 'http://www.w3.org/2000/svg';

  // Line labels need a loop of at least this radius in pixels to be legible
  // and clickable. Open lines have nothing inside them, so they need less.
  const ROOM = 60;
  const ROOM_LINE = 35;
  const hasRoom = rec => rec.r >= (rec.flat ? ROOM_LINE : ROOM);

  // Where a line label may go, in order of preference: how far along its line,
  // how many extra pixels away from it, and whether on its other side.
  const SPOTS = [[0.5, 0], [0.5, 15], [0.36, 0], [0.64, 0], [0.24, 0], [0.76, 0], [0.5, 30], [0.5, 0, true]];

  const FONT = 'system-ui, "Segoe UI", sans-serif';
  const pen = document.createElement('canvas').getContext('2d');
  const widths = new Map();

  // The width of a text at a font size of one pixel.
  function textWidth(text) {
    if (!widths.has(text)) {
      if (widths.size > 5000) widths.clear();
      pen.font = '500 100px ' + FONT;
      widths.set(text, pen.measureText(text).width / 100);
    }
    return widths.get(text);
  }

  const fits = new Map();

  /*
   * Finds the largest font size, on up to three lines, at which a name fits
   * into a circle. Returns null when it would be too small to read.
   */
  function fitName(text, r) {
    // Rounding the radius keeps the number of remembered results small.
    const radius = Math.round(r), id = radius + ' ' + text;
    if (fits.has(id)) return fits.get(id);
    const words = text.split(/\s+/), top = clamp(Math.round(radius * 0.15), 18, 30);
    let best = null;
    for (let count = 1; count <= Math.min(3, words.length); count++) {
      const lines = breakLines(words, count);
      for (let px = top; px >= 11 && (!best || px > best.px); px--) {
        const ok = lines.every((line, i) => {
          const y = (Math.abs(i - (count - 1) / 2) + 0.4) * px * 1.15;
          return y < radius && textWidth(line) * px <= 1.75 * Math.sqrt(radius * radius - y * y);
        });
        if (ok) { best = { px, lines }; break; }
      }
    }
    if (fits.size > 5000) fits.clear();
    fits.set(id, best);
    return best;
  }

  // Splits words into lines of about equal width.
  function breakLines(words, count) {
    const lines = [], goal = textWidth(words.join(' ')) / count;
    let line = '';
    words.forEach((word, i) => {
      const longer = line ? line + ' ' + word : word, left = words.length - i;
      const full = line && (textWidth(longer) > goal * 1.15 || left <= count - lines.length - 1);
      if (full && lines.length < count - 1) { lines.push(line); line = word; } else line = longer;
    });
    lines.push(line);
    return lines;
  }

  const num = v => String(Math.round(v * 100) / 100);
  const pathOf = pts => 'M' + pts.map(p => num(p[0]) + ' ' + num(p[1])).join('L');

  class Renderer {
    constructor(svg) {
      this.svg = svg;
      this.groups = new Map();
      this.overlay = this.makeGroup();
      // Where labels ended up, so that they can be clicked.
      this.boxes = [];
    }

    makeGroup() {
      const g = document.createElementNS(NS, 'g');
      const group = { g, layers: {}, items: new Map(), used: new Set() };
      ['fill', 'glow', 'line', 'mark', 'text'].forEach(name => {
        group.layers[name] = g.appendChild(document.createElementNS(NS, 'g'));
      });
      this.svg.appendChild(g);
      return group;
    }

    put(group, layer, id, tag, attrs, text) {
      const key = layer + id;
      let item = group.items.get(key);
      if (!item) {
        item = { el: group.layers[layer].appendChild(document.createElementNS(NS, tag)), attrs: {}, text: undefined };
        group.items.set(key, item);
      }
      group.used.add(key);
      for (const name in attrs) {
        if (item.attrs[name] !== attrs[name]) {
          item.attrs[name] = attrs[name];
          item.el.setAttribute(name, attrs[name]);
        }
      }
      if (text !== undefined && item.text !== text) { item.text = text; item.el.textContent = text; }
    }

    sweep(group) {
      group.items.forEach((item, key) => {
        if (!group.used.has(key)) { item.el.remove(); group.items.delete(key); }
      });
      group.used.clear();
    }

    /*
     * `ui` describes what is drawn on top of the plain scene: selected and
     * target (keys of loops), line and hover (IDs of stretches), linked (a
     * prefab ID), editing (what is being labeled right now), ghost (the loop
     * at the pointer).
     */
    draw(scene, size, ui) {
      this.size = size;
      this.ui = ui || {};
      this.boxes = [];
      const seen = new Set();
      let before = this.svg.firstChild;
      scene.roots.forEach(root => {
        seen.add(root.id);
        if (!this.groups.has(root.id)) this.groups.set(root.id, this.makeGroup());
        const group = this.groups.get(root.id);
        // Later loops lie on top. Elements only move when the order changed.
        if (group.g !== before) this.svg.insertBefore(group.g, before); else before = before.nextSibling;
        this.drawRoot(group, root);
        this.sweep(group);
      });
      this.groups.forEach((group, id) => {
        if (!seen.has(id)) { group.g.remove(); this.groups.delete(id); }
      });
      if (this.ui.ghost) this.drawGhost(this.ui.ghost);
      this.sweep(this.overlay);
      if (this.svg.lastChild !== this.overlay.g) this.svg.appendChild(this.overlay.g);
    }

    drawRoot(group, root) {
      const ui = this.ui;
      // Text that is already placed. Later text gives way to it, which hides
      // line labels where there is no room and brings them back on zooming in.
      this.taken = [];
      root.loops.forEach(rec => {
        if (rec.fill) {
          this.put(group, 'fill', rec.key, 'path', {
            d: rec.fill.length ? pathOf(rec.fill) + 'Z' : '', class: rec.held ? 'fill held' : 'fill tint-' + (rec.body.color || 'none')
          });
        }
        // The fan goes around the name, so the name has to find its place first.
        const name = this.placeName(rec), width = lineWidth(rec.r) * rec.weight;
        const fan = rec.fan.map(line => ({ held: line.held, d: breakAround(line.pieces, name).map(pathOf).join('') }));
        const own = rec.strokes.map(pathOf).join(''), d = own + fan.map(line => line.d).join('');
        if (rec.key === ui.target) this.put(group, 'glow', 't' + rec.key, 'path', { d, class: 'glow target' });
        else if (rec.key === ui.selected) this.put(group, 'glow', 's' + rec.key, 'path', { d, class: 'glow selected' });
        else if (ui.linked && rec.loop.prefab === ui.linked) this.put(group, 'glow', 'l' + rec.key, 'path', { d, class: 'glow linked' });
        this.put(group, 'line', rec.key, 'path', {
          d: own, class: rec.held ? 'line held' : 'line', 'stroke-width': num(width)
        });
        this.drawFan(group, rec, fan);
        rec.forks.forEach((fork, i) => {
          if (fork.r < 3) return;
          this.put(group, 'mark', 'f' + i + rec.key, 'circle', { class: 'fork', cx: num(fork.p[0]), cy: num(fork.p[1]), r: num(clamp(fork.r * 0.16, 1.5, 5)) });
        });
        rec.arrows.forEach((arrow, i) => this.drawArrow(group, rec, arrow, i, name));
        if (rec.flat) {
          const p = rec.rim.at(0).p, r = clamp(rec.r * 0.04, 1, 3.5);
          this.put(group, 'mark', 'dot' + rec.key, 'circle', { class: 'ink', cx: num(p[0]), cy: num(p[1]), r: num(r) });
        }
      });
      root.loops.forEach(rec => { if (!rec.held) this.drawName(group, rec); });
      root.loops.forEach(rec => {
        if (!rec.held && hasRoom(rec)) rec.stretches.forEach(s => this.drawStretch(group, rec, s));
      });
    }

    // Draws the rim of an any-order loop as a mere background, and the lines that
    // fan out to its sub-loops. Their shape comes from the section "fan" in
    // layout.js.
    drawFan(group, rec, fan) {
      if (rec.weak.length) {
        this.put(group, 'line', 'w' + rec.key, 'path', {
          d: rec.weak.map(pathOf).join(''), class: 'line weak', 'stroke-width': num(lineWidth(rec.r) * 0.5)
        });
      }
      const width = num(lineWidth(rec.r) * (rec.fanWeight || 1)), lines = held => fan.filter(line => line.held === held).map(line => line.d).join('');
      if (!fan.length) return;
      this.put(group, 'line', 'f' + rec.key, 'path', { d: lines(false), class: rec.held ? 'line held' : 'line', 'stroke-width': width });
      if (fan.some(line => line.held)) this.put(group, 'line', 'fh' + rec.key, 'path', { d: lines(true), class: 'line held', 'stroke-width': width });
    }

    drawArrow(group, rec, arrow, i, name) {
      const s = Math.min(8, rec.r * 0.17) * (arrow.size || 1);
      if (s < 2.5 || arrow.len < s * 2.2) return;
      const spot = arrow.spots.length === 1 ? arrow.spots[0] : arrow.spots.find(({ p }) => !name.box || !near(p, name.box, s));
      if (!spot) return;
      const { p, o, t } = spot;
      const at = (along, out) => [p[0] + t[0] * along + o[0] * out, p[1] + t[1] * along + o[1] * out];
      this.put(group, 'mark', 'a' + i + rec.key, 'path', {
        d: pathOf([at(s, 0), at(-0.8 * s, 0.8 * s), at(-0.8 * s, -0.8 * s)]) + 'Z', class: 'ink'
      });
    }

    // Finds the size and place of a loop's name: in the middle, or beside a
    // single inside loop if there is more room.
    placeName(rec) {
      const label = rec.body.label;
      let { x, y } = nameSpot(rec), clear = rec.clear;
      if (rec.flat) return { x, y };
      let fit = label && clear >= 12 ? fitName(label, clear) : null;
      if (label && !fit && rec.spare && rec.spare.r >= 12) {
        fit = fitName(label, rec.spare.r);
        if (fit) { clear = rec.spare.r; [x, y] = rec.spare.C; }
      }
      if (!fit) return { x, y, clear };
      const w = Math.max(...fit.lines.map(textWidth)) * fit.px, h = fit.px * 1.15 * fit.lines.length;
      // The marker of a linked placement sits below the name.
      const below = rec.loop.prefab ? 14 : 0;
      return { x, y, clear, fit, w, h, box: { x: x - w / 2 - 6, y: y - h / 2 - 3, w: w + 12, h: h + 6 + below } };
    }

    drawName(group, rec) {
      const label = rec.body.label, editing = this.ui.editing === rec.key;
      const { x, y, clear, fit, w, h } = this.placeName(rec);
      if (rec.flat) {
        if (rec.rim.L < 90) return;
        const px = tagSize(rec);
        const text = label || 'Unnamed line', w = textWidth(text) * px;
        this.boxes.push({ x: x - 4, y: y - px, w: w + 8, h: px * 2, rec });
        this.taken.push({ x, y: y - px / 2, w, h: px });
        if (editing) return;
        this.text(group, 'n' + rec.key, text, x, y, px, label ? 'name' : 'name unnamed', 'start');
        let end = x + w;
        // An open line has no fan that would show its order.
        if (rec.body.anyOrder) {
          this.text(group, 'o' + rec.key, ANY, end + 8, y, 11, 'note', 'start');
          this.taken.push({ x: end, y: y - 6, w: 60, h: 12 });
          end += 12 + textWidth(ANY) * 11;
        }
        if (rec.loop.prefab) this.drawMarker(group, rec, end + 14, y, 4.5);
        return;
      }
      let bottom = 0;
      if (fit) {
        const step = fit.px * 1.15;
        this.taken.push({ x: x - w / 2, y: y - h / 2, w, h });
        bottom = h / 2;
        if (!editing) {
          fit.lines.forEach((line, i) => {
            this.text(group, 'n' + i + rec.key, line, x, y + (i - (fit.lines.length - 1) / 2) * step, fit.px, 'name ink-' + (rec.body.color || 'none'), 'middle');
          });
        }
      }
      if (rec.loop.prefab && clear >= 7 && !editing) {
        const s = clamp(rec.r * 0.1, 2.5, 5);
        if (!bottom) this.drawMarker(group, rec, x, y, s);
        else if (bottom + 3 * s + 4 < clear) this.drawMarker(group, rec, x, y + bottom + 2 * s + 2, s);
      }
    }

    // The small diamond that marks a linked placement.
    drawMarker(group, rec, x, y, s) {
      this.put(group, 'mark', 'm' + rec.key, 'path', {
        d: pathOf([[x, y - s], [x + s, y], [x, y + s], [x - s, y]]) + 'Z', class: 'marker ink-' + ((!rec.flat && rec.body.color) || 'none')
      });
    }

    drawStretch(group, rec, s) {
      const ui = this.ui, active = ui.line === s.id, hover = ui.hover === s.id;
      if (active || hover) {
        const d = clipStroke(arcPoints(rec.rim, s.a, s.b, this.size), this.size).map(pathOf).join('');
        this.put(group, 'glow', 'h' + s.id, 'path', { d, class: active ? 'glow selected' : 'glow hover' });
      }
      if (ui.editing === s.id) return;
      // An empty line says that it can be labeled when the pointer is on it,
      // and when its loop is selected.
      const hint = !s.text && (active || hover || (ui.selected === rec.key && s.b - s.a > 50 && !ui.ghost));
      if (!s.text && !hint) return;
      const text = s.text || '+ label', w = textWidth(text) * 12;
      // A label that would cover other text slides along its line or moves
      // further away from it before it is given up.
      let spot, box, crowded = true;
      for (let i = 0; crowded && i < SPOTS.length; i++) {
        const next = labelSpot(rec, s, ...SPOTS[i]);
        const left = next.x - (next.anchor === 'middle' ? w / 2 : next.anchor === 'end' ? w : 0), top = next.y - 8;
        const free = !this.taken.some(t => left < t.x + t.w + 4 && t.x < left + w + 4 && top < t.y + t.h && t.y < top + 16)
          && !rec.subs.some(sub => covers(sub, left, top, w, 16));
        if (i && !free) continue;
        spot = next;
        box = { x: left, y: top, w, h: 16 };
        crowded = !free;
      }
      if (crowded && !hover && !active) return;
      this.taken.push(box);
      this.boxes.push({ x: box.x - 3, y: box.y, w: box.w + 6, h: box.h, stretch: s });
      this.text(group, 'w' + s.id, text, spot.x, spot.y, 12, hint ? 'note hint' : crowded ? 'note over' : 'note', spot.anchor);
    }

    drawGhost(ghost) {
      const [x, y] = ghost.at;
      this.put(this.overlay, 'fill', 'g', 'circle', {
        cx: num(x), cy: num(y), r: num(ghost.r), class: 'ghost tint-' + (ghost.color || 'none') + (ghost.blocked ? ' blocked' : '')
      });
      const fit = ghost.label && fitName(ghost.label, ghost.r);
      if (fit) {
        fit.lines.forEach((line, i) => {
          this.text(this.overlay, 'g' + i, line, x, y + (i - (fit.lines.length - 1) / 2) * fit.px * 1.15, fit.px, 'name ink-' + (ghost.color || 'none'), 'middle');
        });
      }
      if (ghost.blocked) this.text(this.overlay, 'gb', ghost.blocked, x, y + ghost.r + 16, 12, 'note over', 'middle');
    }

    text(group, id, text, x, y, px, cls, anchor) {
      this.put(group, 'text', id, 'text', {
        x: num(x), y: num(y), class: cls, 'text-anchor': anchor, 'dominant-baseline': 'central', style: 'font-size:' + px + 'px'
      }, text);
    }
  }

  const near = (p, box, reach) => p[0] > box.x - reach && p[0] < box.x + box.w + reach && p[1] > box.y - reach && p[1] < box.y + box.h + reach;

  // Cuts the part out of lines that lies in the box of a name.
  function breakAround(lines, name) {
    const box = name.box;
    if (!box) return lines;
    const out = [];
    lines.forEach(pts => {
      let piece = [pts[0]];
      const close = () => { if (piece.length > 1) out.push(piece); piece = []; };
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], at = t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        let enter = 0, leave = 1;
        [[0, box.x, box.x + box.w], [1, box.y, box.y + box.h]].forEach(([axis, low, high]) => {
          const d = q[axis] - p[axis];
          if (Math.abs(d) < 1e-9) { if (p[axis] < low || p[axis] > high) leave = -1; return; }
          const a = (low - p[axis]) / d, b = (high - p[axis]) / d;
          enter = Math.max(enter, Math.min(a, b));
          leave = Math.min(leave, Math.max(a, b));
        });
        if (enter >= leave) { piece.push(q); continue; }
        if (enter > 0) piece.push(at(enter));
        close();
        if (leave < 1) piece = [at(leave), q];
      }
      close();
    });
    return out;
  }

  const ANY = 'any order';
  const tagSize = rec => (rec.r >= 50 ? 16 : 12);

  // Does a loop overlap a box?
  function covers(rec, x, y, w, h) {
    return Math.hypot(rec.C[0] - clamp(rec.C[0], x, x + w), rec.C[1] - clamp(rec.C[1], y, y + h)) < rec.r;
  }

  // The name of a loop sits in its middle. An open line has no inside, so its
  // name is below its start, and stays in view while any part of the line does.
  function nameSpot(rec) {
    if (!rec.flat) return { x: rec.C[0], y: rec.C[1], anchor: 'middle' };
    const start = rec.rim.at(0).p[0], px = tagSize(rec);
    const x = clamp(16, start, Math.max(start, start + rec.rim.L - 60));
    // Far enough down to leave room for the label of the first stretch, and
    // below any inside loops that hang there.
    let y = rec.C[1] + clamp(rec.r * 0.6, 42, 50);
    const w = textWidth(rec.body.label || 'Unnamed line') * px + (rec.body.anyOrder ? 60 : 0);
    rec.group.loops.filter(l => l !== rec && l.C[1] > rec.C[1] && l.C[0] + l.r > x - 6 && l.C[0] - l.r < x + w + 6)
      .sort((a, b) => a.C[1] - b.C[1])
      .forEach(l => { if (covers(l, x - 6, y - px, w + 12, 2 * px)) y = l.C[1] + l.r + px + 2; });
    return { x, y, anchor: 'start' };
  }

  // Line labels sit on the inner side of a circle, and below an open line.
  // `across` puts them on the other side.
  function labelSpot(rec, s, share, further, across) {
    const { p, o } = share ? rec.rim.at(s.a + (s.b - s.a) * share) : s.mid;
    const d = ((rec.flat ? 22 : 16) + (further || 0)) * (across ? -1 : 1);
    return {
      x: p[0] - o[0] * d, y: p[1] - o[1] * d,
      anchor: rec.flat || Math.abs(o[0]) <= 0.35 ? 'middle' : (o[0] > 0) !== !!across ? 'end' : 'start'
    };
  }

  Loops.render = { Renderer, hasRoom, labelSpot, nameSpot, textWidth };
})(window);
