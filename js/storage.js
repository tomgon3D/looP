/*
 * Files, and a copy of the workspace in the browser's storage, so that closing
 * the tab loses nothing.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};
  const M = Loops.model, app = Loops.app;
  const KEY = 'loop-tool.autosave';
  const TYPES = [{ description: 'Loop workspace', accept: { 'application/json': ['.json'] } }];

  // The file on disk that Save writes to. Only browsers with the File System
  // Access API can keep one; elsewhere each save is a download.
  let handle = null;

  const canPick = () => typeof global.showSaveFilePicker === 'function' && typeof global.showOpenFilePicker === 'function';

  async function write(target, text) {
    const stream = await target.createWritable();
    await stream.write(text);
    await stream.close();
  }

  function download(name, text) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = name;
    link.click();
    // The browser needs the address until the download has started.
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  async function save(asNew) {
    const doc = app.doc, text = M.serialize(doc, Loops.canvas.view);
    let name = app.fileName || 'workspace.loops.json';
    if (canPick()) {
      try {
        const target = (!asNew && handle) || await global.showSaveFilePicker({ suggestedName: name, types: TYPES });
        await write(target, text);
        handle = target;
        name = target.name;
      } catch (error) {
        if (error.name !== 'AbortError') app.toast('The file could not be saved. ' + error.message);
        return;
      }
    } else {
      download(name, text);
    }
    app.fileName = name;
    // Edits made while the file was being written stay marked as unsaved.
    app.savedDoc = doc;
    app.toast('Saved ' + name + '.');
    app.changed();
    autosave();
  }

  function read(name, text, from) {
    try {
      const { doc, view } = M.parse(text);
      handle = from || null;
      app.load(doc, name);
      Loops.canvas.reset(view);
    } catch (error) {
      app.toast(name + ' could not be opened. ' + error.message);
    }
  }

  async function open() {
    if (!canPick()) { document.getElementById('filePicker').click(); return; }
    try {
      const [from] = await global.showOpenFilePicker({ types: TYPES });
      const file = await from.getFile();
      read(file.name, await file.text(), from);
    } catch (error) {
      if (error.name !== 'AbortError') app.toast('The file could not be opened. ' + error.message);
    }
  }

  function startNew() {
    handle = null;
    app.load(M.createDoc());
    Loops.canvas.reset();
  }

  let failed = false;
  function autosave() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        name: app.fileName, dirty: app.dirty, file: M.serialize(app.doc, Loops.canvas.view)
      }));
      failed = false;
    } catch (error) {
      // Once is enough; the message would otherwise return with every edit.
      if (!failed) app.toast('The browser cannot keep a copy of this workspace. Save it to a file.');
      failed = true;
    }
  }

  function restore() {
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch (error) { /* Without storage the app starts empty. */ }
    if (!stored) {
      // A first start shows a small line to begin from.
      app.load(M.startDoc());
      Loops.canvas.reset();
      return;
    }
    try {
      const data = JSON.parse(stored), { doc, view } = M.parse(data.file);
      app.load(doc, data.name, !data.dirty);
      Loops.canvas.reset(view);
    } catch (error) {
      // The unreadable copy is set aside, because the next edit overwrites it.
      try { localStorage.setItem(KEY + '.damaged', stored); } catch (ignored) { /* Nothing more can be done. */ }
      app.toast('The last workspace could not be restored.');
    }
  }

  function start() {
    restore();
    let timer = 0, last = app.doc;
    app.on(() => {
      if (app.doc === last) return;
      last = app.doc;
      clearTimeout(timer);
      timer = setTimeout(autosave, 300);
    });
    // The last chance to keep recent edits and the current view.
    global.addEventListener('pagehide', autosave);
    document.getElementById('filePicker').addEventListener('change', async event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) read(file.name, await file.text());
    });
  }

  Loops.storage = { start, save, open, startNew, KEY };
})(window);
