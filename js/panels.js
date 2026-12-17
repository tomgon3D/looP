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
    addCircle: () => app.addFree(false),
    addLine: () => app.addFree(true),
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
    const loop = app.selectedPaths().length > 0;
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
    const size = { w: 46, h: 46 }, full = prefab.kids.length > 0;
    const root = { x: 0, y: 0, open: prefab.open, loop: M.createPlacement(prefab.id) }, doc = { roots: [root], prefabs: app.doc.prefabs };
    // A line fills the width, and its sub-loops decide where its middle is.
    const box = Loops.layout.rootBounds(doc, root);
    const view = prefab.open ? { x: 0, y: (box.top + box.bottom) / 2, z: size.w / (box.right - box.left) } : { x: 0, y: 0, z: full ? 0.092 : 0.15 };
    const scene = Loops.layout.buildScene(doc, view, size, null);
    // The marker says nothing here, where everything is a prefab.
    scene.loops.forEach(rec => { rec.loop = Object.assign({}, rec.loop, { prefab: null }); });
    new Loops.render.Renderer(svg).draw(scene, size, {});
  }

  // --------------------------------------------------------- selection bar

  function swatches(current) {
    const group = make('span', { className: 'row' });
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Color');
    M.COLORS.forEach(color => {
      const name = color ? color[0].toUpperCase() + color.slice(1) : 'No color';
      const element = button('color-' + color, '', () => app.setColor(color));
      element.className = 'swatch';
      element.title = name;
      element.setAttribute('aria-label', name);
      element.setAttribute('role', 'radio');
      element.setAttribute('aria-checked', String(color === current));
      element.style.background = color ? 'var(--tint-' + color + ')'
        : 'linear-gradient(135deg, var(--canvas) 46%, var(--muted) 46% 54%, var(--canvas) 54%)';
      element.style.borderColor = color ? 'var(--ink-' + color + ')' : 'var(--muted)';
      group.append(element);
    });
    return group;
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

  // Where a sub-loop sits: its side and its branch.
  function placeButtons(here) {
    const partner = app.partner(), flat = here.path.length === 2 && M.findRoot(app.doc, here.path[0]).open;
    const side = here.loop.inside ? (flat ? 'Move above' : 'Move outside') : (flat ? 'Move below' : 'Move inside');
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

  function drawSelection() {
    const bar = $('selectionBar'), s = app.selection;
    bar.hidden = !s || editor.active || canvas.dragging;
    if (bar.hidden) return;
    const row = make('div', { className: 'row' });
    if (s.type === 'prefab') {
      const prefab = M.findPrefab(app.doc, s.id);
      const name = make('input', { type: 'text', value: prefab.label, maxLength: 40, placeholder: 'Name this prefab' });
      name.setAttribute('aria-label', 'Prefab name');
      name.dataset.key = 'prefab-name';
      name.onchange = () => app.commit(M.setBody(app.doc, s.id, { label: name.value.trim() }));
      name.onkeydown = event => { if (event.key === 'Enter') name.blur(); };
      const shape = button('open', prefab.open ? 'Close to circle' : 'Open to line', () => app.toggleOpen());
      shape.title = 'The form of new placements on the canvas. Loops that are there already keep theirs.';
      row.append(name, swatches(prefab.color), orderSwitch(prefab), shape, separator(),
        info(places(M.prefabUsage(app.doc).get(s.id).onCanvas)),
        button('place', 'Place on canvas', () => { app.selection = null; app.placePrefab(s.id); }),
        button('delete', 'Delete prefab (its loops stay)', () => app.remove(), 'trash'));
      bar.replaceChildren(row);
      return;
    }
    if (s.type === 'loops') {
      const colors = new Set(app.selectedBodies().map(body => body.color));
      row.append(info(s.paths.length + ' loops'), swatches(colors.size === 1 ? [...colors][0] : null), separator(),
        button('duplicate', 'Duplicate', () => app.duplicate()),
        button('delete', 'Remove these loops (Delete)', () => app.remove(), 'trash'));
      bar.replaceChildren(row);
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
        row.append(swatches(body.color), separator(), checkpoint, button('delete', 'Remove checkpoint (Delete)', () => app.remove(), 'trash'));
        bar.replaceChildren(...(top.children.length ? [top, row] : [row]));
        return;
      }
      row.append(swatches(body.color), orderSwitch(body), separator(), button('add', 'Add sub-loop', () => app.addSub()), checkpoint);
      if (!root) row.append(...placeButtons(here));
      if (root) {
        const shape = button('open', root.open ? 'Close to circle' : 'Open to line', () => app.toggleOpen());
        if (root.open) shape.title = 'The color of an open line shows once it is a circle';
        row.append(shape);
      }
      if (loop.prefab) {
        row.append(separator(), info('◆ Linked, ' + places(M.prefabUsage(app.doc).get(loop.prefab).onCanvas)),
          button('detach', 'Make independent', () => app.makeIndependent()));
      } else row.append(button('prefab', 'Save as prefab', () => app.savePrefab()));
      row.append(button('delete', 'Remove loop (Delete)', () => app.remove(), 'trash'));
    }
    bar.replaceChildren(...(top.children.length ? [top, row] : [row]));
  }

  function draw() {
    const focused = document.activeElement, key = focused && focused.dataset.key;
    drawTopbar();
    drawLibrary();
    drawSelection();
    $('empty').hidden = app.doc.roots.length > 0;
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
      if (canvas.cancelDrag()) app.changed(); else app.select(null);
      return;
    }
    if (canvas.dragging) return;
    // Enter and Space press a focused button.
    if ((key === 'enter' || key === ' ') && event.target instanceof HTMLButtonElement) return;
    const s = app.selection, labeled = s && !!s.path;
    const actions = {
      ' ': () => canvas.holdSpace(true),
      // A line that was clicked to select its loop is what Enter labels.
      enter: () => labeled && editor.open(app.markedLine() || s), f2: () => labeled && editor.open(app.markedLine() || s),
      delete: () => app.remove(), backspace: () => app.remove(),
      a: () => app.addSub(), b: () => app.addBranch(), i: () => app.flipSide(), o: () => app.toggleOrder(), f: () => canvas.fitSelection(), 0: () => canvas.fitAll(),
      '+': () => canvas.zoom(1.5), '-': () => canvas.zoom(1 / 1.5), '?': () => run('help'),
      arrowup: () => app.step('parent'), arrowdown: () => app.step('child'),
      arrowleft: () => app.step(-1), arrowright: () => app.step(1)
    };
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
