/*
 * Draws a scene from layout.js into an SVG element. Elements are kept between
 * frames and only attributes that changed are written, so an animation frame
 * does not rebuild the drawing.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const { clamp, arcPoints, clipStroke, lineWidth, passUnder } = Loops.layout;
  const NS = 'http://www.w3.org/2000/svg';

  // Line labels need a loop of at least this radius in pixels to be legible
  // and clickable. Open lines have nothing inside them, so they need less.
  const ROOM = 60;
  const ROOM_LINE = 35;
  // An exit, which is smaller than the line it leaves, shows text when that
  // line does.
  const hasRoom = rec => (rec.exit ? hasRoom(rec.parent.parent) : rec.r >= (rec.flat ? ROOM_LINE : ROOM));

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
    // A name that needs more lines, or has a word too long for any line,
    // wraps to the circle's shape, and ends in an ellipsis if even that is too
    // little. Small circles keep hiding it, as before.
    if (!best && radius >= 24) best = wrapName(words.filter(Boolean), radius, top);
    if (fits.size > 5000) fits.clear();
    fits.set(id, best);
    return best;
  }

  // Fills the rows of a circle, from the largest font size down. The fewest
  // rows that hold the name keep it in the middle.
  function wrapName(words, radius, top) {
    for (let px = top; px >= 11; px--) {
      const step = px * 1.15, rows = count => Array.from({ length: count }, (_, i) => {
        const y = (Math.abs(i - (count - 1) / 2) + 0.4) * step;
        return y < radius ? 1.75 * Math.sqrt(radius * radius - y * y) / px : 0;
      });
      // A row narrower than a few letters would only hold scraps.
      let most = 0;
      while (rows(most + 1).every(width => width >= 4)) most++;
      for (let count = 1; count <= most; count++) {
        const fit = wrapRows(words, rows(count), false);
        if (fit.done) return { px, lines: fit.rows };
      }
      if (px === 11 && most) return { px, lines: wrapRows(words, rows(most), true).rows };
    }
    return null;
  }

  /*
   * Puts words into rows of the given widths, at a font size of one pixel. A
   * word wider than its row breaks where the row ends, so that a long string
   * without spaces wraps too. With `ellipsis`, text that does not fit ends the
   * last row in an ellipsis. `done` tells whether all of it fit.
   */
  function wrapRows(words, widths, ellipsis) {
    const space = textWidth(' '), rows = [], queue = words.slice();
    let row = '';
    for (let r = 0; r < widths.length && queue.length; r++) {
      const room = widths[r];
      let used = 0;
      row = '';
      while (queue.length) {
        const word = queue[0], gap = row ? space : 0, width = textWidth(word);
        if (used + gap + width <= room) {
          row += (row ? ' ' : '') + word;
          used += gap + width;
          queue.shift();
          continue;
        }
        if (width <= room) break;
        // Only a word too wide for a whole row is split.
        let cut = 0, part = 0;
        while (cut < word.length && used + gap + part + textWidth(word[cut]) <= room) part += textWidth(word[cut++]);
        if (!cut && row) break;
        cut = Math.max(cut, 1);
        row += (row ? ' ' : '') + word.slice(0, cut);
        queue[0] = word.slice(cut);
        break;
      }
      rows.push(row);
    }
    const done = !queue.length;
    if (!done && ellipsis && rows.length) {
      // The last row takes as much of the rest as fits before the ellipsis.
      const room = widths[rows.length - 1] - textWidth('\u2026');
      let last = (rows[rows.length - 1] + ' ' + queue.join(' ').slice(0, 400)).trim(), used = 0, cut = 0;
      while (cut < last.length && used + textWidth(last[cut]) <= room) used += textWidth(last[cut++]);
      rows[rows.length - 1] = last.slice(0, cut).trimEnd() + '\u2026';
    }
    return { rows, done };
  }

  // Text beside a line or a dot wraps at a width of its own, on at most
  // WRAP_LINES lines. Returns the lines, the width and height in pixels, and
  // the distance between lines.
  const WRAP_LINES = 4, LEADING = 1.2;
  const blocks = new Map();
  function block(text, px, most) {
    const id = px + ' ' + most + ' ' + text;
    if (!blocks.has(id)) {
      const words = text.split(/\s+/).filter(Boolean);
      const lines = words.length ? wrapRows(words, Array(WRAP_LINES).fill(most / px), true).rows : [''];
      if (blocks.size > 2000) blocks.clear();
      blocks.set(id, { lines, w: Math.max(...lines.map(textWidth)) * px, h: (lines.length - 1) * px * LEADING + px, lh: px * LEADING });
    }
    return blocks.get(id);
  }
  // Where the first line of a block goes: lines are added away from what the
  // text belongs to, downward for 1, upward for -1, or around y for 0.
  const firstLine = (y, b, stack) => y - (stack > 0 ? 0 : stack < 0 ? 1 : 0.5) * (b.lines.length - 1) * b.lh;
  // How wide line labels, checkpoint and exit names, and line names get.
  const LABEL_WRAP = 180, POINT_WRAP = 160, NAME_WRAP = 260;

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

  // ------------------------------------------------------------------ fills

  /*
   * The name of a color in class names and CSS variables: 'tint-' plus it is
   * the fill of a loop, 'ink-' plus it its text and dot. A custom color gets
   * its rules the first time it is drawn. It keeps its hue and, up to a limit,
   * its strength, but takes the lightness of the palette in each mode, so that
   * labels stay readable on it.
   */
  const customs = new Set();
  let customSheet = null;
  function hue(color) {
    if (!color) return 'none';
    if (color[0] !== '#') return color;
    const name = 'x' + color.slice(1);
    if (!customs.has(name)) {
      customs.add(name);
      if (!customSheet) customSheet = document.head.appendChild(document.createElement('style'));
      const [, c, h] = oklch(color), tone = (l, most) => 'oklch(' + l + ' ' + Math.min(c, most).toFixed(3) + ' ' + h.toFixed(1) + ')';
      customSheet.textContent += ':root { --tint-' + name + ': light-dark(' + tone(0.935, 0.045) + ', ' + tone(0.32, 0.06) + '); '
        + '--ink-' + name + ': light-dark(' + tone(0.43, 0.14) + ', ' + tone(0.85, 0.09) + '); }\n'
        + '.tint-' + name + ' { fill: var(--tint-' + name + '); } .ink-' + name + ' { fill: var(--ink-' + name + '); }\n';
    }
    return name;
  }

  // Lightness, chroma and hue in degrees of a color written as '#rrggbb'.
  function oklch(hex) {
    const [r, g, b] = [1, 3, 5].map(i => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
  }

  /*
   * Patterns are drawn in a tile of 10 by 10 units. On screen a tile is between
   * TILE_MIN and TILE_MAX pixels wide, growing with the loop, and it is anchored
   * at the loop's center, so the pattern moves with its loop instead of sliding
   * under it. Loops smaller than PATTERN_ROOM have none, because it would only
   * be noise there.
   */
  const PATTERNS = {
    dots: { d: 'M5 3.6a1.4 1.4 0 1 0 .01 0Z', cls: 'pat-dot' },
    stripes: { d: 'M-2 2L2 -2M0 10L10 0M8 12L12 8', cls: 'pat-line', width: 1.1 },
    hatch: { d: 'M-2 2L2 -2M0 10L10 0M8 12L12 8M-2 8L2 12M0 0L10 10M8 -2L12 2', cls: 'pat-line', width: 0.8 },
    grid: { d: 'M0 5H10M5 0V10', cls: 'pat-line', width: 0.8 },
    waves: { d: 'M-5 5Q-2.5 2.6 0 5T5 5T10 5T15 5', cls: 'pat-line', width: 1.1 }
  };
  const TILE_MIN = 7, TILE_MAX = 14, PATTERN_ROOM = 22;

  // Gradients are a sheen of light over the loop's own color, placed by the
  // loop's circle rather than by the outline of its fill, which reaches out to
  // the crossing.
  const GRADIENTS = {
    center: rec => ({ tag: 'radialGradient', attrs: { cx: num(rec.C[0]), cy: num(rec.C[1]), r: num(rec.r) } }),
    top: rec => ({ tag: 'linearGradient', attrs: { x1: 0, x2: 0, y1: num(rec.C[1] - rec.r), y2: num(rec.C[1] + rec.r * 0.6) } }),
    side: rec => ({
      tag: 'linearGradient', attrs: { x1: num(rec.C[0] - rec.r * 0.7), y1: num(rec.C[1] - rec.r * 0.7), x2: num(rec.C[0] + rec.r * 0.5), y2: num(rec.C[1] + rec.r * 0.5) }
    })
  };

  let renderers = 0;

  const num = v => String(Math.round(v * 100) / 100);
  const pathOf = pts => 'M' + pts.map(p => num(p[0]) + ' ' + num(p[1])).join('L');

  const tipsOf = tips => tips.map(tip => pathOf(tip) + 'Z').join('');

  class Renderer {
    constructor(svg) {
      this.svg = svg;
      // IDs of patterns and gradients are unique to this renderer, because the
      // library draws its pictures with renderers of its own in the same page.
      this.prefix = 'r' + (++renderers) + '-';
      this.groups = new Map();
      this.overlay = this.makeGroup();
      // Where labels ended up, so that they can be clicked.
      this.boxes = [];
    }

    makeGroup() {
      const g = document.createElementNS(NS, 'g');
      const group = { g, layers: {}, items: new Map(), used: new Set() };
      ['defs', 'fill', 'glow', 'ring', 'line', 'mark', 'text'].forEach(name => {
        group.layers[name] = g.appendChild(document.createElementNS(NS, name === 'defs' ? 'defs' : 'g'));
      });
      this.svg.appendChild(g);
      return group;
    }

    // Creates or updates an element. It goes into its layer, or into `parent`.
    put(group, layer, id, tag, attrs, text, parent) {
      const key = layer + id;
      let item = group.items.get(key);
      if (!item) {
        item = { el: (parent || group.layers[layer]).appendChild(document.createElementNS(NS, tag)), attrs: {}, text: undefined };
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
      return item.el;
    }

    sweep(group) {
      group.items.forEach((item, key) => {
        if (!group.used.has(key)) { item.el.remove(); group.items.delete(key); }
      });
      group.used.clear();
    }

    /*
     * `ui` describes what is drawn on top of the plain scene: selected (a set of
     * keys of loops), target (one key), area (the outline that selects loops),
     * line and hover (IDs of stretches), hoverLoop (the key of the loop that a
     * click would select), linked (a prefab ID), editing (what is
     * being labeled right now), ghost (the loop at the pointer).
     */
    draw(scene, size, ui) {
      this.size = size;
      this.ui = ui || {};
      this.boxes = [];
      const seen = new Set();
      // Comments lie below all loops, so that they never cover the diagram.
      if (!this.comments) this.comments = this.makeGroup();
      if (this.svg.firstChild !== this.comments.g) this.svg.insertBefore(this.comments.g, this.svg.firstChild);
      this.drawNotes(scene.notes || []);
      this.sweep(this.comments);
      let before = this.comments.g.nextSibling;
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
      if (this.ui.area) this.put(this.overlay, 'mark', 'area', 'path', { d: pathOf(this.ui.area) + 'Z', class: 'area' });
      this.sweep(this.overlay);
      if (this.svg.lastChild !== this.overlay.g) this.svg.appendChild(this.overlay.g);
    }

    /*
     * A comment is a box with its title and text in HTML, inside a
     * foreignObject, which wraps the text and clips what does not fit. The
     * text scales with the box, and is left out when it would be too small to
     * read or while it is being edited. A selected comment shows a handle at
     * its lower right corner, which resizes it.
     */
    drawNotes(notes) {
      const ui = this.ui, group = this.comments;
      notes.forEach(({ note, key, x, y, w, h, z }) => {
        const tone = note.color ? hue(note.color) : '', chosen = !!(ui.notes && ui.notes.has(key));
        const box = { x: num(x), y: num(y), width: num(w), height: num(h), rx: num(Math.min(6 * z, w / 8, h / 8)) };
        if (chosen) this.put(group, 'glow', 'n' + key, 'rect', Object.assign({ class: 'glow selected', 'stroke-width': 6 }, box));
        else if (ui.hoverNote === key) this.put(group, 'glow', 'n' + key, 'rect', Object.assign({ class: 'glow near', 'stroke-width': 6 }, box));
        this.put(group, 'fill', 'n' + key, 'rect', Object.assign({ class: tone ? 'comment tint-' + tone : 'comment', style: tone ? 'stroke: var(--ink-' + tone + ')' : '' }, box));
        const px = 13 * z;
        if (px >= 5 && ui.editingNote !== key && (note.title || note.text)) {
          const object = this.put(group, 'text', 'n' + key, 'foreignObject', { x: box.x, y: box.y, width: box.width, height: box.height });
          let div = object.firstChild;
          if (!div) {
            div = object.appendChild(document.createElement('div'));
            div.append(document.createElement('b'), document.createElement('p'));
          }
          div.className = 'commentText';
          div.style.cssText = 'font-size: ' + num(px) + 'px; padding: ' + num(7 * z) + 'px ' + num(9 * z) + 'px; color: var(--ink-' + (tone || 'none') + ')';
          const [title, text] = div.children;
          if (title.textContent !== note.title) title.textContent = note.title;
          if (text.textContent !== note.text) text.textContent = note.text;
          title.hidden = !note.title;
          text.hidden = !note.text;
        }
        if (chosen && ui.handles) {
          const s = 9;
          this.put(group, 'mark', 'nh' + key, 'path', { class: 'handle', d: 'M' + num(x + w - 2) + ' ' + num(y + h - s - 2) + 'V' + num(y + h - 2) + 'H' + num(x + w - s - 2) + 'Z' });
        }
      });
    }

    drawRoot(group, root) {
      const ui = this.ui;
      // Text that is already placed. Later text gives way to it, which hides
      // line labels where there is no room and brings them back on zooming in.
      this.taken = [];
      // Open lines and checkpoint dots, which line labels keep clear of, so
      // that a label never sits on another line, such as an exit's label on
      // the line its exit leaves.
      this.lines = root.loops.filter(rec => rec.point || (rec.flat && !rec.held));
      root.loops.forEach(rec => {
        if (rec.point) { this.drawPoint(group, rec); return; }
        if (rec.fill) this.drawFill(group, rec);
        const own = rec.strokes.map(pathOf).join(''), ring = rec.ringLine.map(pathOf).join(''), d = own + ring;
        if (rec.key === ui.target) this.drawGlow(group, rec, 'target', 9, ring);
        else if (ui.selected && ui.selected.has(rec.key)) this.drawGlow(group, rec, 'selected', 7, ring);
        else if (rec.key === ui.hoverLoop) this.drawGlow(group, rec, 'near', 7, ring);
        else if (ui.linked && rec.loop.prefab === ui.linked) this.put(group, 'glow', 'l' + rec.key, 'path', { d, class: 'glow linked' });
        // An open line has no area to fill, so its color is that of its line,
        // in the tone that text of that color has.
        const tone = rec.flat && rec.body.color ? hue(rec.body.color) : '', ink = tone ? 'ink-' + tone : 'ink';
        // A stretch between checkpoints may have a color of its own, '' for
        // none; undefined is the line's.
        const inkOf = color => (color === undefined ? ink : color ? 'ink-' + hue(color) : 'ink');
        const paints = rec.paints && !rec.held ? rec.paints : null, colored = new Map();
        if (paints) paints.forEach((color, i) => { if (color !== undefined) colored.set(color, (colored.get(color) || []).concat([rec.strokes[i]])); });
        const plain = paints ? rec.strokes.filter((pts, i) => paints[i] === undefined).map(pathOf).join('') : own;
        this.put(group, 'line', rec.key, 'path', {
          d: plain, class: rec.held ? 'line held' : 'line', 'stroke-width': num(lineWidth(rec.r)), style: tone && !rec.held ? 'stroke: var(--ink-' + tone + ')' : ''
        });
        colored.forEach((list, color) => this.put(group, 'line', 'c' + color + ':' + rec.key, 'path', {
          d: list.map(pathOf).join(''), class: 'line', 'stroke-width': num(lineWidth(rec.r)), style: 'stroke: var(--ink-' + (color ? hue(color) : 'none') + ')'
        }));
        if (rec.tips.length && !rec.held) {
          // Tips where an exit passes over take the color of the stretch they end.
          const byInk = new Map();
          rec.tips.forEach((tip, i) => {
            const cls = inkOf(rec.tipPaints && !rec.held ? rec.tipPaints[i] : undefined);
            byInk.set(cls, (byInk.get(cls) || []).concat([tip]));
          });
          byInk.forEach((tips, cls) => this.put(group, 'line', 'u' + (cls === ink ? '' : cls + ':') + rec.key, 'path', { d: tipsOf(tips), class: cls }));
        }
        if (ring) this.drawRing(group, rec, ring);
        rec.forks.forEach((fork, i) => {
          if (fork.r < 3) return;
          this.put(group, 'mark', 'f' + i + rec.key, 'circle', { class: 'fork', cx: num(fork.p[0]), cy: num(fork.p[1]), r: num(clamp(fork.r * 0.16, 1.5, 5)) });
        });
        rec.arrows.forEach((arrow, i) => this.drawArrow(group, 'mark', 'a' + i + rec.key, arrow, Math.min(8, rec.r * 0.17), inkOf(rec.held ? undefined : arrow.color)));
        // A checkpoint at the start takes the place of the start dot.
        if (rec.flat && !rec.started) {
          const p = rec.rim.at(0).p, r = clamp(rec.r * 0.04, 1, 3.5);
          this.put(group, 'mark', 'dot' + rec.key, 'circle', { class: inkOf(Loops.layout.toneAt(rec, 0)), cx: num(p[0]), cy: num(p[1]), r: num(r) });
        }
        // Every open line ends in a dot as small as its start dot, unless a
        // checkpoint ends it, so that both ends of a line look alike.
        if (rec.flat && !rec.ended) {
          const p = rec.rim.at(rec.rim.L).p, r = clamp(rec.exit ? this.exitDot(rec) : rec.r * 0.04, 1, 3.5);
          this.put(group, 'mark', 'end' + rec.key, 'circle', { class: inkOf(Loops.layout.toneAt(rec, rec.rim.L)), cx: num(p[0]), cy: num(p[1]), r: num(r) });
        }
      });
      root.loops.forEach(rec => { if (!rec.held) this.drawName(group, rec); });
      root.loops.forEach(rec => {
        if (!rec.held && hasRoom(rec)) rec.stretches.forEach(s => this.drawStretch(group, rec, s));
      });
    }

    // The end dot of an exit is as large as the start dot of the line it leaves.
    exitDot(rec) {
      let line = rec.parent.parent;
      while (line.exit) line = line.parent.parent;
      return line.flat ? line.r * 0.04 : rec.r * 0.06;
    }

    // The fill of a loop, with its gradient and pattern on top. They share a
    // group, so that they stay below the fills of loops drawn later.
    drawFill(group, rec) {
      const d = rec.fill.length ? pathOf(rec.fill) + 'Z' : '', body = rec.body, held = rec.held;
      const wrap = this.put(group, 'fill', 'w' + rec.key, 'g', {});
      this.put(group, 'fill', rec.key, 'path', { d, class: held ? 'fill held' : 'fill tint-' + hue(body.color) }, undefined, wrap);
      const id = this.prefix + rec.key.replace(/[^\w-]/g, '_');
      // A gradient is not seen on a loop too small for a pattern either.
      const gradient = !held && d && rec.r >= PATTERN_ROOM && GRADIENTS[body.gradient];
      if (gradient) {
        const { tag, attrs } = gradient(rec);
        const el = this.put(group, 'defs', 'g' + body.gradient + rec.key, tag, Object.assign({ id: id + '-g', gradientUnits: 'userSpaceOnUse' }, attrs));
        [0, 1].forEach(offset => this.put(group, 'defs', 'gs' + offset + body.gradient + rec.key, 'stop', { offset, class: offset ? 'sheen none' : 'sheen' }, undefined, el));
        this.put(group, 'fill', 'gf' + rec.key, 'path', { d, fill: 'url(#' + id + '-g)' }, undefined, wrap);
      }
      const pattern = !held && d && rec.r >= PATTERN_ROOM && PATTERNS[body.pattern];
      if (pattern) {
        const k = clamp(rec.r * 0.08, TILE_MIN, TILE_MAX) / 10;
        const el = this.put(group, 'defs', 'p' + rec.key, 'pattern', {
          id: id + '-p', patternUnits: 'userSpaceOnUse', width: 10, height: 10,
          patternTransform: 'translate(' + num(rec.C[0]) + ' ' + num(rec.C[1]) + ') scale(' + num(k) + ')'
        });
        this.put(group, 'defs', 'pc' + rec.key, 'path', { d: pattern.d, class: pattern.cls, 'stroke-width': pattern.width || 0 }, undefined, el);
        this.put(group, 'fill', 'pf' + rec.key, 'path', { d, fill: 'url(#' + id + '-p)', class: 'patterned' }, undefined, wrap);
      }
    }

    // A checkpoint is a filled dot on the line of its loop, drawn over it. Its
    // glow is a ring around it.
    drawPoint(group, rec) {
      const ui = this.ui, [cx, cy] = rec.C.map(num);
      const glow = rec.key === ui.target ? 'target' : ui.selected && ui.selected.has(rec.key) ? 'selected' : rec.key === ui.hoverLoop ? 'near' : null;
      if (glow) this.put(group, 'glow', 'g' + rec.key, 'circle', { cx, cy, r: num(rec.r + 2), class: 'glow ' + glow, 'stroke-width': 6 });
      this.put(group, 'mark', 'p' + rec.key, 'circle', {
        cx, cy, r: num(rec.r), class: rec.held ? 'dot held' : 'dot ink-' + hue(rec.body.color), 'stroke-width': num(lineWidth(rec.parent ? rec.parent.r : rec.line))
      });
    }

    // A wide, translucent line below the line of a loop. At a crossing it passes
    // under itself like the line does. The group is translucent as a whole, so
    // that overlapping parts do not show.
    drawGlow(group, rec, name, width, ring) {
      const g = this.put(group, 'glow', name + rec.key, 'g', { class: 'glow ' + name }), under = rec.under;
      const cut = under ? passUnder(under, width / 2) : { lines: [], tips: [] };
      const d = cut.lines.concat(under ? rec.strokes.slice(under.strokes) : rec.strokes).map(pathOf).join('') + ring;
      this.put(group, 'glow', name + ' line' + rec.key, 'path', { d, 'stroke-width': width }, undefined, g);
      if (cut.tips.length) this.put(group, 'glow', name + ' tips' + rec.key, 'path', { d: tipsOf(cut.tips), class: 'tips' }, undefined, g);
    }

    // The ring of an any-order loop lies below all lines and is weaker, because it
    // is the way past the sub-loops.
    drawRing(group, rec, d) {
      this.put(group, 'ring', rec.key, 'path', { d, class: 'line ring', 'stroke-width': num(lineWidth(rec.r) * 0.7) });
      const size = Math.min(5.5, rec.r * 0.12) * Math.max(0.65, 1 - 0.03 * rec.ringArrows.length);
      rec.ringArrows.forEach((arrow, i) => this.drawArrow(group, 'ring', 'a' + i + rec.key, arrow, size, 'ringArrow'));
    }

    drawArrow(group, layer, id, arrow, s, cls) {
      const { p, o, t } = arrow.at;
      if (s < 2.5 || arrow.len < s * 2.2) return;
      const at = (along, out) => [p[0] + t[0] * along + o[0] * out, p[1] + t[1] * along + o[1] * out];
      // The middle of the triangle, not its tip, sits on the point, so that
      // arrows pointing opposite ways look level and evenly spaced.
      this.put(group, layer, id, 'path', { d: pathOf([at(1.2 * s, 0), at(-0.6 * s, 0.8 * s), at(-0.6 * s, -0.8 * s)]) + 'Z', class: cls });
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
      return { x, y, clear, fit, w, h };
    }

    drawName(group, rec) {
      const label = rec.body.label, editing = this.ui.editing === rec.key;
      if (rec.point) {
        // Beside the dot, away from its loop, once the loop is large enough to
        // show labels.
        if (!label || (rec.parent && !hasRoom(rec.parent))) return;
        // Another checkpoint's name close by counts as in the way.
        const busy = box => this.taken.some(t => box.x < t.x + t.w + 4 && t.x < box.x + box.w + 4 && box.y < t.y + t.h && t.y < box.y + box.h);
        const { x, y, anchor, stack } = pointSpot(rec, busy), b = block(label, POINT_TEXT, POINT_WRAP), w = b.w;
        rec.nameAt = { x, y, anchor, stack };
        const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x, top = firstLine(y, b, stack) - POINT_TEXT / 2;
        this.boxes.push({ x: left - 3, y: top - POINT_TEXT / 2, w: w + 6, h: b.h + POINT_TEXT, rec });
        this.taken.push({ x: left, y: top, w, h: b.h });
        if (!editing) this.textBlock(group, 'n' + rec.key, b, x, y, POINT_TEXT, 'name ink-' + hue(rec.body.color), anchor, stack);
        return;
      }
      const { x, y, clear, fit, w, h } = this.placeName(rec);
      // A line's name stands beside its start, so it shows only while that
      // part of the line is in sight, or it would seem to belong to nothing.
      // Along the line it follows it onto the screen.
      if (rec.flat && !editing) {
        const first = rec.rim.at(0), across = Math.abs(first.t[0]) < 0.5 ? first.p[0] : first.p[1], room = Math.abs(first.t[0]) < 0.5 ? this.size.w : this.size.h;
        if (across < 0 || across > room) return;
      }
      if (rec.exit) {
        // An exit needs no name. If it has one, it stands at its start.
        if ((!label && !editing) || !hasRoom(rec)) return;
        const { anchor, stack } = nameSpot(rec), b = block(label || 'Name', POINT_TEXT, POINT_WRAP), tw = b.w, left = anchor === 'end' ? x - tw : x;
        const top = firstLine(y, b, stack) - POINT_TEXT / 2;
        this.boxes.push({ x: left - 3, y: top - POINT_TEXT / 2, w: tw + 6, h: b.h + POINT_TEXT, rec });
        this.taken.push({ x: left, y: top, w: tw, h: b.h });
        if (!editing) this.textBlock(group, 'n' + rec.key, b, x, y, POINT_TEXT, 'name', anchor, stack);
        return;
      }
      if (rec.flat) {
        if (rec.rim.L < 90) return;
        const px = tagSize(rec);
        const text = label || 'Unnamed line', b = block(text, px, NAME_WRAP), w = b.w, { anchor, stack } = nameSpot(rec);
        const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x, top = firstLine(y, b, stack) - px / 2;
        this.boxes.push({ x: left - 4, y: top - px / 2, w: w + 8, h: b.h + px, rec });
        this.taken.push({ x: left, y: top, w, h: b.h });
        if (editing) return;
        const tone = label && rec.body.color ? ' ink-' + hue(rec.body.color) : '';
        this.textBlock(group, 'n' + rec.key, b, x, y, px, (label ? 'name' : 'name unnamed') + tone, anchor, stack);
        // What follows the name stands after its first line.
        let end = anchor === 'end' ? x : left + textWidth(b.lines[0]) * px;
        // An open line has no ring that would lead back to the start.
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
            this.text(group, 'n' + i + rec.key, line, x, y + (i - (fit.lines.length - 1) / 2) * step, fit.px, 'name ink-' + hue(rec.body.color), 'middle');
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
        d: pathOf([[x, y - s], [x + s, y], [x, y + s], [x - s, y]]) + 'Z', class: 'marker ink-' + hue(!rec.flat && rec.body.color)
      });
    }

    drawStretch(group, rec, s) {
      const ui = this.ui, active = ui.line === s.id, hover = ui.hover === s.id;
      if (active || hover) {
        const d = clipStroke(arcPoints(rec.rim, s.a, s.b, this.size), this.size).map(pathOf).join('');
        // A line marked on a selected loop stands out from the loop's own glow.
        const marked = active && ui.selected && ui.selected.has(rec.key);
        this.put(group, 'glow', 'h' + s.id, 'path', { d, class: marked ? 'glow marked' : active ? 'glow selected' : 'glow hover' });
      }
      if (ui.editing === s.id) return;
      // An empty line says that it can be labeled when the pointer is on it,
      // and when its loop is selected.
      const hint = !s.text && (active || hover || (ui.selected && ui.selected.size === 1 && ui.selected.has(rec.key) && s.b - s.a > 50 && !ui.ghost));
      if (!s.text && !hint) return;
      const text = s.text || '+ label', b = block(text, 12, LABEL_WRAP), w = b.w;
      // A label that would cover other text slides along its line or moves
      // further away from it before it is given up.
      let spot, box, crowded = true;
      for (let i = 0; crowded && i < SPOTS.length; i++) {
        const next = labelSpot(rec, s, ...SPOTS[i]);
        const left = next.x - (next.anchor === 'middle' ? w / 2 : next.anchor === 'end' ? w : 0), top = firstLine(next.y, b, next.stack) - 8, h = b.h + 4;
        // A label keeps a word's width from other text beside it, so that the
        // two are not read as one phrase.
        const free = !this.taken.some(t => left < t.x + t.w + 12 && t.x < left + w + 12 && top < t.y + t.h + 2 && t.y < top + h + 2)
          && !rec.subs.some(sub => covers(sub, left, top, w, h)) && !this.onLine(left - 2, top, w + 4, h)
          && this.ownLine(rec, [left + w / 2, top + 8]);
        if (i && !free) continue;
        spot = next;
        box = { x: left, y: top, w, h };
        crowded = !free;
      }
      if (crowded && !hover && !active) return;
      this.taken.push(box);
      this.boxes.push({ x: box.x - 3, y: box.y, w: box.w + 6, h: box.h, stretch: s });
      this.textBlock(group, 'w' + s.id, b, spot.x, spot.y, 12, hint ? 'note hint' : crowded ? 'note over' : 'note', spot.anchor, spot.stack);
    }

    // Whether a line or a checkpoint dot passes through the box.
    onLine(x, y, w, h) {
      return this.lines.some(rec => rec.point ? covers(rec, x, y, w, h)
        : rec.strokes.some(stroke => stroke.some((p, i) => i > 0 && crosses(stroke[i - 1], p, x, y, w, h))));
    }

    // Whether a label at this point is nearer its own line than any other open
    // line, so that it is not read as the other line's label.
    ownLine(rec, at) {
      const own = toStrokes(rec.strokes, at);
      return this.lines.every(other => other === rec || other.point || toStrokes(other.strokes, at) > own);
    }

    drawGhost(ghost) {
      const [x, y] = ghost.at;
      this.put(this.overlay, 'fill', 'g', 'circle', {
        cx: num(x), cy: num(y), r: num(ghost.r), class: 'ghost tint-' + hue(ghost.color) + (ghost.blocked ? ' blocked' : '')
      });
      const fit = ghost.label && fitName(ghost.label, ghost.r);
      if (fit) {
        fit.lines.forEach((line, i) => {
          this.text(this.overlay, 'g' + i, line, x, y + (i - (fit.lines.length - 1) / 2) * fit.px * 1.15, fit.px, 'name ink-' + hue(ghost.color), 'middle');
        });
      }
      if (ghost.blocked) this.text(this.overlay, 'gb', ghost.blocked, x, y + ghost.r + 16, 12, 'note over', 'middle');
    }

    // The lines of a block from block(), the first at y moved by `stack`.
    textBlock(group, id, b, x, y, px, cls, anchor, stack) {
      const first = firstLine(y, b, stack);
      b.lines.forEach((line, i) => this.text(group, i ? id + ':' + i : id, line, x, first + i * b.lh, px, cls, anchor));
    }

    text(group, id, text, x, y, px, cls, anchor) {
      this.put(group, 'text', id, 'text', {
        x: num(x), y: num(y), class: cls, 'text-anchor': anchor, 'dominant-baseline': 'central', style: 'font-size:' + px + 'px'
      }, text);
    }
  }

  const ANY = 'any order';
  const tagSize = rec => (rec.r >= 50 ? 16 : 12);
  const POINT_TEXT = 12;

  // Does a loop overlap a box?
  // Whether the segment from a to b passes through the box, found by clipping
  // the segment to the box one side at a time.
  function crosses(a, b, x, y, w, h) {
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const sides = [[-dx, a[0] - x], [dx, x + w - a[0]], [-dy, a[1] - y], [dy, y + h - a[1]]];
    for (const [p, q] of sides) {
      if (p === 0) { if (q < 0) return false; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
    return true;
  }

  // The distance from a point to the nearest of some polylines.
  function toStrokes(strokes, at) {
    let best = Infinity;
    strokes.forEach(stroke => stroke.forEach((b, i) => {
      if (!i) return;
      const a = stroke[i - 1], dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      const t = len ? clamp(((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / len, 0, 1) : 0;
      best = Math.min(best, Math.hypot(a[0] + t * dx - at[0], a[1] + t * dy - at[1]));
    }));
    return best;
  }

  function covers(rec, x, y, w, h) {
    return Math.hypot(rec.C[0] - clamp(rec.C[0], x, x + w), rec.C[1] - clamp(rec.C[1], y, y + h)) < rec.r;
  }

  // The name of a loop sits in its middle. An open line has no inside, so its
  // name is below its start, and stays in view while any part of the line does.
  function nameSpot(rec) {
    if (rec.point) return rec.nameAt || pointSpot(rec);
    if (!rec.flat) return { x: rec.C[0], y: rec.C[1], anchor: 'middle', stack: 0 };
    // A line has its name at its start: under it where it runs across the
    // screen, beside it where it runs up or down, on the side away from its
    // outside loops. An exit's name thus stands where it leaves, apart from
    // the name of the checkpoint it ends at.
    const first = rec.rim.at(0), t = first.t, o = first.o, px = rec.exit ? POINT_TEXT : tagSize(rec);
    const b = block(rec.body.label || (rec.exit ? 'Name' : 'Unnamed line'), px, rec.exit ? POINT_WRAP : NAME_WRAP);
    const w = b.w + (rec.body.anyOrder && !rec.exit ? 60 : 0);
    if (Math.abs(t[0]) < 0.5) {
      // Beside it, a little way along from its start.
      const side = o[0] > 0 ? -1 : 1, gap = rec.exit ? 8 : 12, along = rec.started && !rec.exit ? 30 : 20;
      return { x: first.p[0] + side * gap, y: first.p[1] + t[1] * along, anchor: side > 0 ? 'start' : 'end', stack: 0 };
    }
    // Under it, from its start on. A line that runs left starts on the right.
    const right = t[0] > 0, from = first.p[0], line = first.p[1];
    const x = right ? clamp(16, from, Math.max(from, from + rec.rim.L - 60)) : from;
    const left = right ? x : x - w;
    // Far enough down to leave room for the label of the first stretch, and
    // below any loops that hang there. Lines, such as exits below, have no
    // round shape to hang.
    let y = line + (rec.exit ? px + 8 : clamp(rec.r * 0.6, 42, 50));
    rec.group.loops.filter(l => l !== rec && !l.point && !l.flat && l.C[1] > line && l.C[0] + l.r > left - 6 && l.C[0] - l.r < left + w + 6)
      .sort((a, b) => a.C[1] - b.C[1])
      .forEach(l => { if (covers(l, left - 6, y - px, w + 12, b.h + px)) y = l.C[1] + l.r + px + 2; });
    return { x, y, anchor: right ? 'start' : 'end', stack: 1 };
  }

  // The label of a checkpoint sits below the dot, on the side away from the
  // loop it belongs to: outside a circle, below an open line, and away from
  // the line that an exit leaves. Loops cannot
  // move for it, so where a loop would cover it, it slides along the line, and
  // only if that does not help it moves further out past the loop. Line labels
  // are placed after it and give way to it.
  // `busy` tells whether a box of text would cover text that is placed already.
  function pointSpot(rec, busy) {
    // An exit's outside is away from the line it leaves, and so are the names
    // on it.
    const o = rec.parent && rec.parent.flat && !rec.parent.exit ? [-rec.out[0], -rec.out[1]] : rec.out, t = [-o[1], o[0]], side = Math.abs(o[0]) <= 0.35;
    const anchor = side ? 'middle' : o[0] > 0 ? 'start' : 'end', b = block(rec.body.label || '', POINT_TEXT, POINT_WRAP), w = b.w;
    // Below or above the dot, more lines go further away from it; beside it,
    // they stand around the dot's height.
    const stack = side ? (o[1] < 0 ? -1 : 1) : 0, topOf = at => firstLine(at.y, b, stack) - POINT_TEXT / 2;
    const spot = (d, slide) => {
      const x = rec.C[0] + o[0] * d + t[0] * slide, y = rec.C[1] + o[1] * d + t[1] * slide + (side ? Math.sign(o[1]) * POINT_TEXT / 2 : 0);
      return { x, y, left: anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x };
    };
    const loops = rec.group.loops.filter(l => !l.point && !l.flat && l !== rec.parent);
    // The switches of its own exits leave right next to the dot.
    const switches = rec.subs.filter(l => l.exit && l.strokes.length).map(l => l.strokes[0]);
    const inBox = (q, x, y, w, h) => q[0] > x && q[0] < x + w && q[1] > y && q[1] < y + h;
    const crosses = (x, y, w, h) => switches.some(pts => pts.some((q, i) => i > 0 && [0.2, 0.4, 0.6, 0.8, 1].some(k =>
      inBox([pts[i - 1][0] + (q[0] - pts[i - 1][0]) * k, pts[i - 1][1] + (q[1] - pts[i - 1][1]) * k], x, y, w, h))));
    const blocker = at => loops.find(l => covers(l, at.left - 2, topOf(at) - 2, w + 4, b.h + 4))
      || ((crosses(at.left - 2, topOf(at) - 2, w + 4, b.h + 4) || (busy && busy({ x: at.left, y: topOf(at), w, h: b.h }))) && rec);
    let d = rec.r + 6;
    const first = spot(d, 0);
    if (!blocker(first)) return { x: first.x, y: first.y, anchor, stack };
    // Sliding along the line goes as far as half the label, or a little more
    // when the label stands beside the dot.
    const reach = side ? w / 2 + 4 : POINT_TEXT + 4;
    for (const slide of [reach / 2, -reach / 2, reach, -reach]) {
      const at = spot(d, slide);
      if (!blocker(at)) return { x: at.x, y: at.y, anchor, stack };
    }
    let at = first;
    for (let i = 0; i < 4; i++) {
      const l = blocker(at);
      if (!l) break;
      // Text in the way is passed by a line of text; a loop by its far side.
      d = l === rec ? d + b.h + 2 : Math.max(d + 4, (l.C[0] - rec.C[0]) * o[0] + (l.C[1] - rec.C[1]) * o[1] + l.r + POINT_TEXT / 2 + 4);
      at = spot(d, 0);
    }
    return { x: at.x, y: at.y, anchor, stack };
  }

  // Line labels sit on the inner side of a circle, and below an open line.
  // `across` puts them on the other side.
  function labelSpot(rec, s, share, further, across) {
    const { p, o } = share ? rec.rim.at(s.a + (s.b - s.a) * share) : s.mid;
    const d = ((rec.flat ? 22 : 16) + (further || 0)) * (across ? -1 : 1);
    return {
      x: p[0] - o[0] * d, y: p[1] - o[1] * d,
      // More lines go away from the line, or around the spot beside it.
      stack: Math.abs(o[1]) < 0.35 ? 0 : -o[1] * d > 0 ? 1 : -1,
      // Lines that run across, such as exits off the side of a circle, have
      // their labels beside them.
      anchor: Math.abs(o[0]) <= 0.35 ? 'middle' : (o[0] > 0) !== !!across ? 'end' : 'start'
    };
  }

  Loops.render = { Renderer, hasRoom, labelSpot, nameSpot, textWidth, hue, PATTERNS, GRADIENTS };
})(window);
