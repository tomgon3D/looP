/*
 * The text field that edits a label right where it is drawn. While typing, the
 * drawing shows a preview, so all placements of a prefab change along with it.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const app = Loops.app, { labelSpot, nameSpot, textWidth } = Loops.render, { clamp } = Loops.layout;
  const field = document.getElementById('labelEditor');

  // { target, initial, after }: what is being labeled, its text before, and
  // what to select after Enter.
  let session = null;

  const editor = Loops.editor = {
    get active() { return !!session; },

    // The scene key of what is being labeled, so that its text is not drawn
    // twice.
    get key() {
      if (!session) return null;
      const path = session.target.path.join('/');
      return session.target.type === 'line' ? path + ':' + session.target.key : path;
    },

    open(target, after) {
      editor.commit();
      const initial = app.labelOf(target);
      session = { target, initial, after };
      field.value = initial;
      const M = Loops.model, point = target.type !== 'line' && M.isCheckpoint(M.resolvePath(app.doc, target.path).pop());
      field.placeholder = target.type === 'line' ? 'Label this line' : point ? 'Name this checkpoint' : 'Name this loop';
      field.setAttribute('aria-label', target.type === 'line' ? 'Line label' : point ? 'Checkpoint name' : 'Loop name');
      field.hidden = false;
      fitWidth();
      editor.position(Loops.canvas.scene);
      field.focus({ preventScroll: true });
      field.select();
      app.changed();
    },

    // Follows the label, which may still be moving into place.
    position(scene) {
      if (!session || !scene) return;
      const size = Loops.canvas.size(), path = session.target.path;
      let spot = null;
      if (session.target.type === 'line') {
        const parent = scene.byKey.get((session.target.key === 'after' ? path.slice(0, -1) : path).join('/'));
        const line = parent && parent.stretches.find(s => s.id === editor.key);
        if (line) spot = labelSpot(parent, line);
      } else {
        const rec = scene.byKey.get(path.join('/'));
        if (rec) spot = nameSpot(rec);
      }
      if (!spot) return;
      const half = field.offsetWidth / 2;
      const x = spot.x + (spot.anchor === 'start' ? half - 8 : spot.anchor === 'end' ? 8 - half : 0);
      field.style.left = clamp(x, half + 4, Math.max(half + 4, size.w - half - 4)) + 'px';
      field.style.top = clamp(spot.y, 20, size.h - 20) + 'px';
    },

    commit() { finish(true); },
    cancel() { finish(false); }
  };

  function fitWidth() {
    field.style.width = clamp(textWidth(field.value || field.placeholder) * 14 + 30, 120, 300) + 'px';
  }

  function finish(keep, useAfter) {
    if (!session) return;
    const { target, initial, after } = session, text = field.value.trim();
    // Cleared first, because hiding the field makes it lose focus, which
    // would end the session a second time.
    session = null;
    field.hidden = true;
    app.preview = null;
    const doc = keep && text !== initial ? app.withLabel(app.doc, target, text) : app.doc;
    app.commit(doc, useAfter && after ? after : app.selection);
  }

  field.addEventListener('input', () => {
    if (!session) return;
    app.preview = app.withLabel(app.doc, session.target, field.value.trim());
    fitWidth();
    Loops.canvas.kick();
  });
  field.addEventListener('blur', () => editor.commit());
  field.addEventListener('keydown', event => {
    // Enter also confirms a word while composing, for example in Japanese.
    if (!session || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === 'enter' || key === 'escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(key === 'enter', key === 'enter');
      Loops.canvas.focus();
    } else if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y') && field.value === session.initial) {
      // Nothing was typed, so undo is meant for the drawing. Once something
      // was typed, the field's own undo applies.
      event.preventDefault();
      event.stopPropagation();
      editor.cancel();
      if (key === 'y' || event.shiftKey) app.redo(); else app.undo();
    }
  });
})(window);

/*
 * The fields that edit a comment in place: its title and its text, laid over
 * the box. While typing, the drawing shows a preview; leaving the fields keeps
 * the change as one step of undo, and Escape drops it.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const M = Loops.model, app = Loops.app, { clamp } = Loops.layout;
  const box = document.getElementById('noteEditor'), [title, text] = box.children;

  // { id, initial }: the comment being edited and its text before.
  let session = null;

  const noteEditor = Loops.noteEditor = {
    get active() { return !!session; },
    get key() { return session ? session.id : null; },

    open(id, field) {
      Loops.editor.commit();
      noteEditor.commit();
      const note = M.findNote(app.doc, id);
      if (!note) return;
      session = { id, initial: { title: note.title, text: note.text } };
      title.value = note.title;
      text.value = note.text;
      box.hidden = false;
      noteEditor.position(Loops.canvas.scene);
      const first = field === 'text' || (note.title && !field) ? text : title;
      first.focus({ preventScroll: true });
      if (first === title) title.select();
      app.changed();
    },

    // Lies over the comment, at least large enough to type in comfortably.
    position(scene) {
      if (!session || !scene) return;
      const spot = (scene.notes || []).find(one => one.key === session.id);
      if (!spot) return;
      const size = Loops.canvas.size(), w = Math.max(spot.w, 240), h = Math.max(spot.h, 140);
      box.style.left = clamp(spot.x, 4, Math.max(4, size.w - w - 4)) + 'px';
      box.style.top = clamp(spot.y, 4, Math.max(4, size.h - h - 4)) + 'px';
      box.style.width = w + 'px';
      box.style.height = h + 'px';
      box.style.fontSize = clamp(13 * spot.z, 13, 20) + 'px';
    },

    commit() { finish(true); },
    cancel() { finish(false); }
  };

  const typed = () => ({ title: title.value.trim(), text: text.value.replace(/\s+$/, '') });

  function finish(keep) {
    if (!session) return;
    const { id } = session;
    // Cleared first: hiding the fields takes their focus, which would end
    // the session a second time.
    session = null;
    box.hidden = true;
    app.preview = null;
    app.commit(keep ? M.setNote(app.doc, id, typed()) : app.doc, app.selection);
  }

  box.addEventListener('input', () => {
    if (!session) return;
    app.preview = M.setNote(app.doc, session.id, typed());
    Loops.canvas.kick();
  });
  // Moving between the two fields keeps editing; leaving both ends it.
  box.addEventListener('focusout', event => {
    if (!box.contains(event.relatedTarget)) noteEditor.commit();
  });
  box.addEventListener('keydown', event => {
    if (!session || event.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' || (key === 'enter' && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      event.stopPropagation();
      finish(key === 'enter');
      Loops.canvas.focus();
    } else if (key === 'enter' && event.target === title) {
      // The title has one line; Enter goes on to the text.
      event.preventDefault();
      text.focus();
    }
  });
})(window);
