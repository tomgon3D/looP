/*
 * Everything around the drawing: top bar, library, selection bar, messages and
 * keyboard shortcuts. This file is loaded last and starts the app.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops;
  const M = Loops.model, app = Loops.app, canvas = Loops.canvas, editor = Loops.editor, storage = Loops.storage;
  const $ = id => document.getElementById(id);

  const ICONS = {
    panel: 'M2 3h12v10H2zM6 3v10', undo: 'M6 3 3 6l3 3M3 6h6a4 4 0 0 1 0 8H7', redo: 'M10 3l3 3-3 3M13 6H7a4 4 0 0 0 0 8h2',
    cut: 'M4.5 10.5a2 2 0 1 0 .01 0M11.5 10.5a2 2 0 1 0 .01 0M5.5 11 11 2M10.5 11 5 2', copy: 'M6 6h8v8H6zM10 6V2H2v8h4',
    paste: 'M5 3H3v11h10V3h-2M5 2h6v3H5z', minus: 'M3 8h10', plus: 'M3 8h10M8 3v10', help: 'M5.5 6a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M8 13v.1',
    trash: 'M3 4h10M6 4V2h4v2M4 4l1 10h6l1-10'
  };
  const icon = name => '<svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="' + ICONS[name] + '"/></svg>';

  function make(tag, props, ...children) {
    const element = Object.assign(document.createElement(tag), props);
    element.append(...children);
    return element;
  }

  // `key` lets the focus find its way back after the panel was drawn again.
  function button(key, label, action, iconName) {
    const element = make('button', { type: 'button', onclick: action });
    if (iconName) {
      element.className = 'icon';
      element.innerHTML = icon(iconName);
      element.title = label;
      element.setAttribute('aria-label', label);
    } else element.textContent = label;
    element.dataset.key = key;
    return element;
  }

  // --------------------------------------------------------------- actions

  let toastTimer = 0;
  app.toast = message => {
    $('toast').textContent = message;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4000);
  };

  // Runs an action that replaces the workspace, after asking if edits would be
  // lost.
  function replacing(action) {
    if (!app.dirty || (!app.doc.roots.length && !app.doc.prefabs.length)) { action(); return; }
    $('confirmText').textContent = 'The changes to ' + (app.fileName || 'this workspace') + ' have not been saved to a file. They will be lost.';
    $('confirm').onclose = () => { if ($('confirm').returnValue === 'ok') action(); };
    $('confirm').returnValue = '';
    $('confirm').showModal();
  }

  const commands = {
    new: () => replacing(storage.startNew),
    open: () => replacing(storage.open),
    save: () => storage.save(false),
    saveAs: () => storage.save(true),
    undo: () => app.undo(),
    redo: () => app.redo(),
    cut: () => share(app.cut()),
    copy: () => share(app.copy()),
    paste: () => app.paste(),
    zoomIn: () => canvas.zoom(1.5),
    zoomOut: () => canvas.zoom(1 / 1.5),
    fit: () => canvas.fitAll(),
    help: () => $('help').showModal(),
    basic: () => { app.commit(M.startDoc(), null); canvas.reset(); },
    example: () => { app.commit(M.exampleDoc(), null); canvas.reset(); },
    level: () => { app.commit(M.levelDoc(), null); canvas.reset(); }
  };

  // The buttons have no clipboard event to write to. If the browser refuses
  // access, copying still works within this window.
  function share(text) {
    if (text && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  }

  function run(name) {
    editor.commit();
    commands[name]();
  }

  // --------------------------------------------------------------- top bar

  function drawTopbar() {
    const loop = app.selectedPaths().length > 0 || app.selectedNotes().length > 0;
    const name = app.fileName || 'Untitled workspace';
    $('fileName').textContent = name + (app.dirty ? ' •' : '');
    $('fileName').title = app.dirty ? name + ' has changes that are not saved to a file' : name;
    document.title = (app.dirty ? '• ' : '') + name + ' – lööP';
    const enable = (key, on) => { document.querySelector('#topbar [data-do="' + key + '"]').disabled = !on; };
    enable('undo', app.history.past.length);
    enable('redo', app.history.future.length);
    enable('cut', loop);
    enable('copy', loop);
    enable('paste', app.clip);
  }

  // --------------------------------------------------------------- library

  function drawLibrary() {
    const usage = M.prefabUsage(app.doc), s = app.selection;
    const name = id => M.findPrefab(app.doc, id).label || 'Unnamed';
    const cards = app.doc.prefabs.map(prefab => {
      const use = usage.get(prefab.id);
      const thumb = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      thumb.setAttribute('class', 'thumb');
      thumb.setAttribute('aria-hidden', 'true');
      drawThumb(thumb, prefab);
      const where = use.onCanvas + ' on canvas' + (use.within.length ? ', in ' + use.within.map(name).join(', ') : '');
      const main = make('button', { type: 'button', className: 'main', title: 'Drag onto a loop or the canvas. Click to show its placements.' },
        thumb, make('span', { className: 'text' },
          make('span', { className: 'name', textContent: prefab.label || 'Unnamed' }),
          make('span', { className: 'use', textContent: where, title: where })));
      main.dataset.key = 'prefab-' + prefab.id;
      const choose = () => app.select({ type: 'prefab', id: prefab.id });
      main.addEventListener('pointerdown', event => canvas.pressNew(event, () => M.createPlacement(prefab.id), false, choose));
      // Clicks from the keyboard come without a pointer.
      main.addEventListener('click', event => { if (event.detail === 0) choose(); });
      return make('div', { className: s && s.type === 'prefab' && s.id === prefab.id ? 'card chosen' : 'card' }, main);
    });
    if (!cards.length) cards.push(make('p', { textContent: 'Select a loop and save it as a prefab, or drag it here.' }));
    $('prefabs').replaceChildren(...cards);
  }

  // A still picture of the prefab, made by the same code as the canvas.
  function drawThumb(svg, prefab) {
    const size = { w: 46, h: 46 };
    const root = { x: 0, y: 0, open: prefab.open, loop: M.createPlacement(prefab.id) }, doc = { roots: [root], prefabs: app.doc.prefabs };
    // It fills the picture as drawn, with a little room at the edges.
    const box = Loops.layout.drawnBounds(doc, root, false), edge = 3;
    const z = Math.min((size.w - 2 * edge) / Math.max(1, box.right - box.left), (size.h - 2 * edge) / Math.max(1, box.bottom - box.top));
    const view = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, z };
    const scene = Loops.layout.buildScene(doc, view, size, null);
    // The marker says nothing here, where everything is a prefab.
    scene.loops.forEach(rec => { rec.loop = Object.assign({}, rec.loop, { prefab: null }); });
    new Loops.render.Renderer(svg).draw(scene, size, {});
  }

  // --------------------------------------------------------- selection bar

  // The short row of colors: the main ones, and the current one if it is
  // another. The fill button opens all colors, patterns and gradients.
  let fillOpen = false;
  const MAIN = M.OLD_COLORS;
  const colorName = color => (!color ? 'No color' : color[0] === '#' ? 'Custom ' + color : color[0].toUpperCase() + color.slice(1));

  function swatch(color, current) {
    const name = colorName(color), element = button('color-' + color, '', () => app.setColor(color));
    element.className = 'swatch';
    element.title = name;
    element.setAttribute('aria-label', name);
    element.setAttribute('role', 'radio');
    element.setAttribute('aria-checked', String(color === current));
    const tone = Loops.render.hue(color);
    element.style.background = color ? 'var(--tint-' + tone + ')'
      : 'linear-gradient(135deg, var(--canvas) 46%, var(--muted) 46% 54%, var(--canvas) 54%)';
    element.style.borderColor = color ? 'var(--ink-' + tone + ')' : 'var(--muted)';
    return element;
  }

  // `fill` has the color, pattern and gradient that all selected loops share;
  // each is null where they differ.
  function swatches(fill, point) {
    const group = make('span', { className: 'row' });
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Color');
    const shown = fill.color !== null && !MAIN.includes(fill.color) ? MAIN.concat(fill.color) : MAIN;
    shown.forEach(color => group.append(swatch(color, fill.color)));
    const more = button('fill', point ? 'More colors' : 'Fill', () => { fillOpen = !fillOpen; drawSelection(); });
    more.title = point ? 'All colors' : 'All colors, patterns and gradients';
    more.setAttribute('aria-expanded', String(fillOpen));
    more.setAttribute('aria-pressed', String(fillOpen));
    group.append(more);
    return group;
  }

  // A small circle in the current color, with a pattern or gradient.
  function preview(kind, name, fill) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), id = 'fill-' + kind + '-' + name;
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const tone = Loops.render.hue(fill.color || '');
    let defs = '', over = '';
    if (kind === 'pattern' && name) {
      const pattern = Loops.render.PATTERNS[name];
      defs = '<pattern id="' + id + '" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="translate(12 12) scale(.7)">'
        + '<path class="' + pattern.cls + '" stroke-width="' + (pattern.width || 0) + '" d="' + pattern.d + '"/></pattern>';
      over = '<circle cx="12" cy="12" r="10" class="patterned" fill="url(#' + id + ')"/>';
    }
    if (kind === 'gradient' && name) {
      const at = { center: 'cx="12" cy="12" r="10"', top: 'x1="0" x2="0" y1="2" y2="18"', side: 'x1="5" y1="5" x2="18" y2="18"' }[name];
      const tag = name === 'center' ? 'radialGradient' : 'linearGradient';
      defs = '<' + tag + ' id="' + id + '" gradientUnits="userSpaceOnUse" ' + at + '><stop offset="0" class="sheen"/><stop offset="1" class="sheen none"/></' + tag + '>';
      over = '<circle cx="12" cy="12" r="10" fill="url(#' + id + ')"/>';
    }
    svg.innerHTML = '<defs>' + defs + '</defs><circle cx="12" cy="12" r="10" class="tint-' + tone + '" stroke="var(--ink-' + tone + ')" stroke-width="1"/>' + over;
    return svg;
  }

  const PATTERN_NAMES = { '': 'No pattern', dots: 'Dots', stripes: 'Stripes', hatch: 'Cross-hatching', grid: 'Grid', waves: 'Waves' };
  const GRADIENT_NAMES = { '': 'No gradient', center: 'Lighter in the middle', top: 'Lighter at the top', side: 'Lighter at the upper left' };

  // All colors, a custom color, and for loops the patterns and gradients.
  function fillPanel(fill, point) {
    const panel = make('div', { className: 'fillPanel' });
    const colors = make('div', { className: 'row' });
    colors.setAttribute('role', 'radiogroup');
    colors.setAttribute('aria-label', 'All colors');
    M.COLORS.forEach(color => colors.append(swatch(color, fill.color)));
    const custom = make('input', { type: 'color', value: fill.color && fill.color[0] === '#' ? fill.color : '#3a7bd5' });
    custom.title = 'Any color. Its lightness is set for each mode, so that labels stay readable.';
    custom.setAttribute('aria-label', 'Custom color');
    custom.dataset.key = 'custom-color';
    // The picker reports every move while it is open, but only its last
    // color becomes a step of undo.
    custom.onchange = () => app.setColor(custom.value.toLowerCase());
    colors.append(make('label', { className: 'custom' }, custom, 'Custom'));
    panel.append(make('div', { className: 'group' }, make('span', { className: 'info', textContent: point ? 'Color' : 'Colors' }), colors));
    if (point) return panel;
    const choices = (kind, names, current) => {
      const row = make('div', { className: 'row' });
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', kind === 'pattern' ? 'Pattern' : 'Gradient');
      Object.entries(names).forEach(([name, title]) => {
        const element = button(kind + '-' + name, '', () => app.setFill({ [kind]: name }));
        element.className = 'choice';
        element.title = title;
        element.setAttribute('aria-label', title);
        element.setAttribute('role', 'radio');
        element.setAttribute('aria-checked', String(current === name));
        element.append(preview(kind, name, fill));
        row.append(element);
      });
      return make('div', { className: 'group' }, make('span', { className: 'info', textContent: kind === 'pattern' ? 'Pattern' : 'Gradient' }), row);
    };
    panel.append(choices('pattern', PATTERN_NAMES, fill.pattern), choices('gradient', GRADIENT_NAMES, fill.gradient));
    return panel;
  }

  // The fill that all bodies share, with null where they differ.
  function sharedFill(bodies) {
    const one = key => { const values = new Set(bodies.map(body => body[key] || '')); return values.size === 1 ? [...values][0] : null; };
    return { color: one('color'), pattern: one('pattern'), gradient: one('gradient') };
  }

  const info = text => make('span', { className: 'info', textContent: text });
  const separator = () => make('span', { className: 'sep' });
  const places = count => (count === 1 ? 'used in 1 place' : 'used in ' + count + ' places');

  // The loops around the selected one, outermost first.
  function trail(here) {
    const row = make('div', { className: 'row trail' });
    const inside = app.selection.type === 'line' && app.selection.key === 'lead';
    here.chain.slice(0, inside ? undefined : -1).forEach((loop, i) => {
      const path = here.path.slice(0, i + 1);
      row.append(button('trail-' + i, M.bodyOf(app.doc, loop).label || 'Unnamed', () => { app.selectLoop(path); canvas.reveal(path); }), '›');
    });
    return row;
  }

  function orderSwitch(body) {
    const element = button('order', 'Any order', () => app.toggleOrder());
    element.setAttribute('aria-pressed', String(body.anyOrder));
    element.title = 'Let the sub-loops of this loop happen in any order (O)';
    return element;
  }

  // The way a line runs, or the stretch of it after a checkpoint. A line on
  // the canvas runs right unless it is told otherwise; an exit runs along its
  // line, and a line goes on straight past a checkpoint, until they are.
  function wayButtons(turn) {
    const names = { left: '←', up: '↑', down: '↓', right: '→' }, current = app.wayAt(turn);
    const own = turn.point ? turn.point.dir : turn.whole.root ? '' : turn.whole.loop.dir;
    const what = turn.point ? 'the line after this checkpoint' : 'the line';
    return ['left', 'up', 'down', 'right'].map(dir => {
      const element = button('way-' + dir, names[dir], () => app.setDirection(dir));
      element.setAttribute('aria-pressed', String(current === dir));
      element.setAttribute('aria-label', 'Run ' + dir);
      element.title = 'Let ' + what + ' run ' + dir + ' (Shift+' + names[dir] + ')' + (own === dir ? '. Click again for its usual way' : '');
      return element;
    });
  }

  // The side of its line, as seen on the screen, that a sub-loop on a line
  // would move to. Lines run every way and exits have their outside away from
  // the line they leave, so the way the outside faces there is read from the
  // drawing; the loop's side comes from the model, which is never behind.
  function otherSide(here) {
    const rec = canvas.scene && canvas.scene.byKey.get(here.path.join('/')), parent = rec && rec.parent;
    if (!parent || !parent.flat) return here.loop.inside ? 'above' : 'below';
    const c = Loops.layout.lineCoords(parent, rec.C), o = parent.rim.at(c.x + parent.rim.L / 2).o, k = here.loop.inside ? 1 : -1;
    const v = [o[0] * k, o[1] * k];
    return Math.abs(v[1]) > 0.5 ? (v[1] < 0 ? 'above' : 'below') : v[0] < 0 ? 'left' : 'right';
  }

  // Where a sub-loop sits: its side and its branch.
  function placeButtons(here) {
    if (M.isExit(app.doc, here.loop.id)) {
      const flip = button('flip', 'Other side', () => app.flipSide());
      flip.title = 'Let the exit leave on the other side of the line (I)';
      return [flip];
    }
    const partner = app.partner(), flat = M.isLine(app.doc, here.path.slice(0, -1));
    const side = flat ? 'Move ' + otherSide(here) : here.loop.inside ? 'Move outside' : 'Move inside';
    const flip = button('flip', partner ? 'Swap sides' : side, () => app.flipSide());
    flip.title = (partner ? 'Trade places with the other half of the branch' : 'Move to the other side of the line') + ' (I)';
    if (partner) {
      const split = button('split', 'Split branch', () => app.splitBranch());
      split.title = 'Turn the branch into two steps in a row';
      return [flip, split];
    }
    const branch = button('branch', 'Add branch', () => app.addBranch());
    branch.title = 'Add a loop on the other side that the player can take instead (B)';
    const buttons = [branch, flip];
    if (M.nextToPair(app.doc, here.loop.id)) {
      const join = button('join', 'Branch with next', () => app.joinNext());
      join.title = 'Let the player take either this loop or the next one';
      buttons.splice(1, 0, join);
    }
    return buttons;
  }

  const withFill = (row, fill, point) => (fillOpen ? [row, fillPanel(fill, point)] : [row]);

  function drawSelection() {
    const bar = $('selectionBar'), s = app.selection;
    bar.hidden = !s || editor.active || Loops.noteEditor.active || canvas.dragging;
    if (bar.hidden) return;
    const row = make('div', { className: 'row' });
    if (s.type === 'prefab') {
      const prefab = M.findPrefab(app.doc, s.id);
      const name = make('input', { type: 'text', value: prefab.label, placeholder: 'Name this prefab' });
      name.setAttribute('aria-label', 'Prefab name');
      name.dataset.key = 'prefab-name';
      name.onchange = () => app.commit(M.setBody(app.doc, s.id, { label: name.value.trim() }));
      name.onkeydown = event => { if (event.key === 'Enter') name.blur(); };
      const shape = button('open', prefab.open ? 'Close to loop' : 'Open to line', () => app.toggleOpen());
      shape.title = 'The form of new placements on the canvas. Loops that are there already keep theirs.';
      row.append(name, swatches(sharedFill([prefab])), orderSwitch(prefab), shape, separator(),
        info(places(M.prefabUsage(app.doc).get(s.id).onCanvas)),
        button('place', 'Place on canvas', () => { app.selection = null; app.placePrefab(s.id); }),
        button('delete', 'Delete prefab (its loops stay)', () => app.remove(), 'trash'));
      bar.replaceChildren(...withFill(row, sharedFill([prefab]), false));
      return;
    }
    if (s.type === 'notes') {
      // Comments take a color, but no pattern or gradient.
      const notes = s.ids.map(id => M.findNote(app.doc, id)), fill = sharedFill(notes);
      const what = notes.length === 1 ? 'Comment' : notes.length + ' comments';
      row.append(info(what), swatches(fill, true), separator());
      if (notes.length === 1) row.append(button('edit', 'Edit text', () => Loops.noteEditor.open(s.ids[0])));
      row.append(button('duplicate', 'Duplicate', () => app.duplicate()),
        button('delete', notes.length === 1 ? 'Remove comment (Delete)' : 'Remove these comments (Delete)', () => app.remove(), 'trash'));
      bar.replaceChildren(...withFill(row, fill, true));
      return;
    }
    if (s.type === 'loops') {
      // Comments selected with loops take their color only.
      const bodies = app.selectedBodies(), notes = (s.notes || []).map(id => M.findNote(app.doc, id));
      const fill = sharedFill(bodies.concat(notes)), points = bodies.every(M.isCheckpoint);
      const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's');
      row.append(info(count(s.paths.length, 'loop') + (notes.length ? ', ' + count(notes.length, 'comment') : '')), swatches(fill, points), separator(),
        button('duplicate', 'Duplicate', () => app.duplicate()),
        button('delete', 'Remove these (Delete)', () => app.remove(), 'trash'));
      bar.replaceChildren(...withFill(row, fill, points));
      return;
    }
    const here = app.current(), top = trail(here);
    if (s.type === 'line') {
      const text = app.labelOf(s);
      row.append(make('span', { className: 'label', textContent: text || 'Line' }),
        button('edit', text ? 'Edit label' : 'Add label', () => editor.open(s)),
        button('add', 'Insert loop here', () => app.addSub()),
        button('checkpoint', 'Insert checkpoint here', () => app.addCheckpoint()));
      if (text) row.append(button('delete', 'Remove label', () => app.remove(), 'trash'));
    } else {
      const { loop, body, root } = here;
      const name = button('edit', body.label || 'Unnamed', () => editor.open({ type: 'loop', path: s.path }));
      name.classList.add('label');
      const line = app.markedLine(), lineText = line && app.labelOf(line);
      name.title = line ? 'Rename' : 'Rename (Enter)';
      row.append(name);
      if (line) {
        const label = button('label', lineText ? 'Edit line label' : 'Label line', () => editor.open(line));
        label.title = (lineText ? 'Edit the label of the marked line' : 'Label the marked line') + ' (Enter)';
        row.append(label);
      }
      const checkpoint = button('checkpoint', 'Add checkpoint', () => app.addCheckpoint());
      checkpoint.title = 'Add a moment on the line, such as a start, a save point or an end';
      if (M.isCheckpoint(loop)) {
        // A checkpoint has no inside, side, branch, order or form.
        const exit = button('exit', 'Add exit', () => app.addExit());
        exit.title = 'Add a line that leaves here and ends elsewhere, such as losing (E)';
        const remove = body.kids.length ? 'Remove checkpoint and its exits (Delete)' : 'Remove checkpoint (Delete)';
        // One on its own has no line to put exits or checkpoints along.
        row.append(swatches(sharedFill([body]), true));
        if (!M.isAlone(app.doc, loop)) row.append(separator(), exit, checkpoint);
        if (app.canTurn() && !M.endsLine(app.doc, s.path)) row.append(...wayButtons(app.turning()));
        if (M.endsLine(app.doc, s.path)) {
          const through = button('through', 'Line goes on', () => app.toggleThrough());
          through.setAttribute('aria-pressed', String(!!loop.through));
          through.title = 'Let the line go on past this checkpoint instead of ending here';
          row.append(through);
        }
        row.append(button('delete', remove, () => app.remove(), 'trash'));
        bar.replaceChildren(...(top.children.length ? [top] : []), ...withFill(row, sharedFill([body]), true));
        return;
      }
      // With a stretch between checkpoints marked, the colors are its own.
      const stretch = app.stretch(), fill = stretch ? { color: app.stretchColor(stretch), pattern: null, gradient: null } : sharedFill([body]);
      row.append(swatches(fill, !!stretch));
      // Dropping the mark gives the colors to the whole line again.
      if (stretch) {
        const whole = button('line', 'Whole line', () => app.selectLoop(app.selection.path));
        whole.title = 'Color the whole line instead of the marked stretch';
        row.append(whole);
      }
      row.append(orderSwitch(body), separator(), button('add', 'Add sub-loop', () => app.addSub()), checkpoint);
      if (!root) row.append(...placeButtons(here));
      if (app.canTurn()) row.append(...wayButtons(app.turning()));
      if (root) {
        const shape = button('open', root.open ? 'Close to loop' : 'Open to line', () => app.toggleOpen());
        row.append(shape);
      }
      if (loop.prefab) {
        row.append(separator(), info('◆ Linked, ' + places(M.prefabUsage(app.doc).get(loop.prefab).onCanvas)),
          button('detach', 'Make independent', () => app.makeIndependent()));
      } else row.append(button('prefab', 'Save as prefab', () => app.savePrefab()));
      row.append(button('delete', app.stretchGone() ? 'Remove this stretch (Delete)' : 'Remove loop (Delete)', () => app.remove(), 'trash'));
      bar.replaceChildren(...(top.children.length ? [top] : []), ...withFill(row, fill, !!stretch));
      return;
    }
    bar.replaceChildren(...(top.children.length ? [top, row] : [row]));
  }

  function draw() {
    const focused = document.activeElement, key = focused && focused.dataset.key;
    drawTopbar();
    drawLibrary();
    drawSelection();
    $('empty').hidden = app.doc.roots.length > 0 || M.notesOf(app.doc).length > 0;
    if (key && !focused.isConnected) {
      const again = document.querySelector('[data-key="' + key + '"]');
      if (again) again.focus(); else if (!editor.active) canvas.focus();
    }
  }

  // ------------------------------------------------------------- shortcuts

  const isField = element => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  const dialogOpen = () => !!document.querySelector('dialog[open]');

  let fallback = 0;
  global.addEventListener('keydown', event => {
    if (dialogOpen() || event.isComposing) return;
    const key = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey, field = isField(event.target);
    if (command && !event.altKey) {
      // Saving and opening mean the same everywhere. All other keys belong to
      // the text field while one has the focus.
      const name = key === 's' ? (event.shiftKey ? 'saveAs' : 'save') : key === 'o' ? 'open'
        : field ? null : key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : null;
      if (name) {
        event.preventDefault();
        if (canvas.dragging) return;
        // A change in another field only counts once the field loses focus.
        if (field) event.target.blur();
        run(name);
      } else if (key === 'd' && !field) {
        event.preventDefault();
        if (!canvas.dragging) app.duplicate();
      } else if (!field && !event.shiftKey && 'cxv'.includes(key)) {
        // Normally a clipboard event follows at once and takes over. Some
        // embedded browsers send none when no text is selected; then the
        // app's own clipboard has to do.
        clearTimeout(fallback);
        fallback = setTimeout(() => {
          if (!canvas.dragging && !dialogOpen()) run({ c: 'copy', x: 'cut', v: 'paste' }[key]);
        }, 80);
      }
      return;
    }
    if (field || event.altKey) return;
    if (key === 'escape') {
      if (canvas.cancelDrag()) app.changed();
      else if (fillOpen && !$('selectionBar').hidden) { fillOpen = false; drawSelection(); } else app.select(null);
      return;
    }
    if (canvas.dragging) return;
    // Enter and Space press a focused button.
    if ((key === 'enter' || key === ' ') && event.target instanceof HTMLButtonElement) return;
    const s = app.selection, labeled = s && !!s.path;
    const actions = {
      ' ': () => canvas.holdSpace(true),
      // A line that was clicked to select its loop is what Enter labels.
      enter: () => (labeled ? editor.open(app.markedLine() || s) : s && s.type === 'notes' && s.ids.length === 1 && Loops.noteEditor.open(s.ids[0])),
      f2: () => (labeled ? editor.open(app.markedLine() || s) : s && s.type === 'notes' && s.ids.length === 1 && Loops.noteEditor.open(s.ids[0])),
      delete: () => app.remove(), backspace: () => app.remove(),
      a: () => app.addSub(), b: () => app.addBranch(), e: () => app.addExit(), i: () => app.flipSide(), o: () => app.toggleOrder(), f: () => canvas.fitSelection(), 0: () => canvas.fitAll(),
      '+': () => canvas.zoom(1.5), '-': () => canvas.zoom(1 / 1.5), '?': () => run('help'),
      arrowup: () => app.step('parent'), arrowdown: () => app.step('child'),
      arrowleft: () => app.step(-1), arrowright: () => app.step(1)
    };
    // Shift with an arrow turns the selected line.
    if (event.shiftKey && key.startsWith('arrow') && app.canTurn()) {
      event.preventDefault();
      app.setDirection(key.slice(5));
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(actions, key)) return;
    event.preventDefault();
    actions[key]();
  });
  global.addEventListener('keyup', event => { if (event.key === ' ') canvas.holdSpace(false); });

  // The clipboard events fire for the keys as well as for the browser's own
  // menu, and reach the system clipboard without asking for permission.
  const busy = event => isField(event.target) || dialogOpen() || canvas.dragging;
  ['copy', 'cut'].forEach(type => document.addEventListener(type, event => {
    clearTimeout(fallback);
    if (busy(event)) return;
    const text = app[type]();
    if (!text) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
  }));
  document.addEventListener('paste', event => {
    clearTimeout(fallback);
    if (dialogOpen() || canvas.dragging) return;
    const text = event.clipboardData.getData('text/plain'), clip = M.parseClip(text);
    if (isField(event.target)) {
      // Clicking a line selects it and opens its label field. A copied loop is
      // never meant as a label, so it goes into the drawing even then.
      if (!clip || event.target.id !== 'labelEditor') return;
      editor.commit();
    }
    event.preventDefault();
    if (clip || !text) app.paste(clip);
    else app.toast('The clipboard holds no loop.');
  });

  // ----------------------------------------------------------------- start

  document.querySelectorAll('[data-icon]').forEach(element => {
    element.innerHTML = icon(element.dataset.icon);
    element.setAttribute('aria-label', element.title);
  });
  document.querySelectorAll('[data-do]').forEach(element => element.addEventListener('click', () => run(element.dataset.do)));
  document.querySelectorAll('[data-new]').forEach(element => {
    const kind = element.dataset.new, open = kind === 'line';
    if (kind === 'comment') {
      // Dragged out, the new comment is held by its middle.
      const make = at => {
        const scale = app.newScale(), w = M.NOTE_SIZE.w * scale, h = M.NOTE_SIZE.h * scale;
        return M.withScale(M.createNote({ x: at[0] - w / 2, y: at[1] - h / 2, w, h }), scale);
      };
      element.addEventListener('pointerdown', event => canvas.pressNote(event, make, () => app.addNote()));
      element.addEventListener('click', event => { if (event.detail === 0) app.addNote(); });
      return;
    }
    const add = kind === 'checkpoint' ? () => app.addCheckpoint() : () => app.addFree(open);
    const make = kind === 'checkpoint' ? () => M.createCheckpoint() : () => M.createLoop();
    element.addEventListener('pointerdown', event => canvas.pressNew(event, make, open, add));
    element.addEventListener('click', event => { if (event.detail === 0) add(); });
  });
  $('toggleLibrary').addEventListener('click', () => {
    $('toggleLibrary').setAttribute('aria-pressed', String(!document.body.classList.toggle('noLibrary')));
  });

  app.on(draw);
  storage.start();
  draw();
  canvas.kick();
})(window);
