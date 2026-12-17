/*
 * The document model. Everything here is pure: documents are never changed in
 * place, each operation returns a new document that shares its untouched parts
 * with the old one. Undo therefore only has to remember old documents, and
 * nothing about animation or selection can leak into a saved file.
 *
 * The shape of a document is described in docs/app.md.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};

  const COLORS = ['', 'red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'violet', 'magenta'];
  const FILE_FORMAT = 'loop-tool';
  const CLIP_FORMAT = 'loop-tool-clip';
  const VERSION = 1;

  // IDs are random rather than counted, so that loops pasted from another
  // window or restored by undo can never collide with newly made ones.
  function newId(prefix) {
    let id = prefix;
    while (id.length < 11) id += Math.random().toString(36).slice(2, 12);
    return id.slice(0, 11);
  }

  function createDoc() {
    return { roots: [], prefabs: [] };
  }

  function createLoop(props) {
    return Object.assign({ id: newId('l'), label: '', color: '', lead: '', kids: [], after: '' }, props);
  }

  function createPlacement(prefabId, after) {
    return { id: newId('l'), prefab: prefabId, after: after || '' };
  }

  // ---------------------------------------------------------------- lookup

  // Documents are immutable, so an index stays valid for as long as its
  // document exists and can be cached without any invalidation.
  const indexes = new WeakMap();

  /*
   * For each loop: the loop, the ID of the body that holds it (null for a
   * free-standing one), its position there, and the prefab whose definition it
   * is part of (null when it is on the canvas).
   */
  function indexOf(doc) {
    let index = indexes.get(doc);
    if (index) return index;
    index = { loops: new Map(), prefabs: new Map(), roots: new Map() };
    const open = [];
    doc.roots.forEach((root, pos) => {
      index.roots.set(root.loop.id, root);
      open.push({ loop: root.loop, parent: null, pos, owner: null });
    });
    doc.prefabs.forEach(prefab => {
      index.prefabs.set(prefab.id, prefab);
      prefab.kids.forEach((loop, pos) => open.push({ loop, parent: prefab.id, pos, owner: prefab.id }));
    });
    // An explicit stack instead of recursion keeps very deep nesting safe.
    while (open.length) {
      const entry = open.pop();
      index.loops.set(entry.loop.id, entry);
      if (entry.loop.prefab) continue;
      entry.loop.kids.forEach((loop, pos) => open.push({ loop, parent: entry.loop.id, pos, owner: entry.owner }));
    }
    indexes.set(doc, index);
    return index;
  }

  const findLoop = (doc, id) => indexOf(doc).loops.get(id);
  const findPrefab = (doc, id) => indexOf(doc).prefabs.get(id);
  const findRoot = (doc, id) => indexOf(doc).roots.get(id);

  /*
   * The body holds what a loop shows: label, color, lead and kids. A loop of
   * its own is its own body, a placement borrows the body of its prefab. That
   * is the whole mechanism behind linked prefabs: an edit inside any placement
   * changes the one shared body.
   */
  function bodyOf(doc, loop) {
    return loop.prefab ? findPrefab(doc, loop.prefab) : loop;
  }

  function findBody(doc, bodyId) {
    const prefab = findPrefab(doc, bodyId);
    if (prefab) return prefab;
    const entry = findLoop(doc, bodyId);
    return entry && !entry.loop.prefab ? entry.loop : undefined;
  }

  /*
   * A prefab's content is drawn once per placement, so a loop on screen is
   * identified by the chain of loop IDs leading to it, not by its ID alone.
   * Returns the loops along that chain, or null if it no longer exists.
   */
  function resolvePath(doc, path) {
    const root = findRoot(doc, path[0]);
    if (!root) return null;
    const chain = [root.loop];
    for (let i = 1; i < path.length; i++) {
      const loop = bodyOf(doc, chain[i - 1]).kids.find(k => k.id === path[i]);
      if (!loop) return null;
      chain.push(loop);
    }
    return chain;
  }

  // --------------------------------------------------------------- editing

  function replaceLoop(doc, id, next) {
    const entry = findLoop(doc, id);
    if (entry.parent === null) {
      const roots = next
        ? doc.roots.map(r => (r.loop.id === id ? Object.assign({}, r, { loop: next }) : r))
        : doc.roots.filter(r => r.loop.id !== id);
      return Object.assign({}, doc, { roots });
    }
    const parent = findBody(doc, entry.parent);
    const kids = next ? parent.kids.map(k => (k.id === id ? next : k)) : parent.kids.filter(k => k.id !== id);
    return replaceBody(doc, entry.parent, Object.assign({}, parent, { kids }));
  }

  function replaceBody(doc, bodyId, next) {
    if (findPrefab(doc, bodyId)) {
      return Object.assign({}, doc, { prefabs: doc.prefabs.map(p => (p.id === bodyId ? next : p)) });
    }
    return replaceLoop(doc, bodyId, next);
  }

  // Returning the same document for an edit without effect keeps empty steps
  // out of the undo history.
  function changes(object, patch) {
    return Object.keys(patch).some(key => object[key] !== patch[key]);
  }

  function setBody(doc, bodyId, patch) {
    const body = findBody(doc, bodyId);
    return changes(body, patch) ? replaceBody(doc, bodyId, Object.assign({}, body, patch)) : doc;
  }

  function setAfter(doc, loopId, after) {
    const loop = findLoop(doc, loopId).loop;
    return loop.after === after ? doc : replaceLoop(doc, loopId, Object.assign({}, loop, { after }));
  }

  function setRoot(doc, loopId, patch) {
    if (!changes(findRoot(doc, loopId), patch)) return doc;
    return Object.assign({}, doc, {
      roots: doc.roots.map(r => (r.loop.id === loopId ? Object.assign({}, r, patch) : r))
    });
  }

  /*
   * A target is either { parent: bodyId, index } or { x, y, open } for a
   * free-standing loop.
   */
  function insert(doc, loop, target) {
    if (!target.parent) {
      const root = { x: target.x, y: target.y, open: !!target.open, loop };
      return Object.assign({}, doc, { roots: doc.roots.concat(root) });
    }
    const body = findBody(doc, target.parent);
    const kids = body.kids.slice();
    kids.splice(target.index === undefined ? kids.length : target.index, 0, loop);
    return replaceBody(doc, target.parent, Object.assign({}, body, { kids }));
  }

  function remove(doc, loopId) {
    return replaceLoop(doc, loopId, null);
  }

  // The target index counts the positions that remain once the loop is taken out.
  function move(doc, loopId, target) {
    const entry = findLoop(doc, loopId);
    if (target.parent && target.parent === entry.parent && target.index === entry.pos) return doc;
    if (!target.parent && entry.parent === null) {
      const root = findRoot(doc, loopId);
      if (root.x === target.x && root.y === target.y && root.open === !!target.open) return doc;
    }
    return insert(remove(doc, loopId), entry.loop, target);
  }

  // --------------------------------------------------------------- prefabs

  // All prefabs that a loop uses, directly or through other prefabs.
  function prefabsIn(doc, loops, lookup) {
    const find = lookup || (id => findPrefab(doc, id));
    const found = new Set();
    const open = loops.slice();
    while (open.length) {
      const loop = open.pop();
      if (!loop.prefab) {
        open.push(...loop.kids);
      } else if (!found.has(loop.prefab)) {
        found.add(loop.prefab);
        const prefab = find(loop.prefab);
        if (prefab) open.push(...prefab.kids);
      }
    }
    return found;
  }

  // False when the insertion would make a prefab contain itself.
  function canInsert(doc, loop, bodyId) {
    const owner = findPrefab(doc, bodyId) ? bodyId : findLoop(doc, bodyId).owner;
    return !owner || !prefabsIn(doc, [loop]).has(owner);
  }

  function canMove(doc, loopId, bodyId) {
    // A loop cannot move into itself or into one of its own sub-loops.
    for (let id = bodyId; id && !findPrefab(doc, id); id = findLoop(doc, id).parent) {
      if (id === loopId) return false;
    }
    return canInsert(doc, findLoop(doc, loopId).loop, bodyId);
  }

  // Placements inside the copy keep their prefab, so they stay linked.
  function cloneFresh(loop) {
    const copy = Object.assign({}, loop, { id: newId('l') });
    if (!loop.prefab) copy.kids = loop.kids.map(cloneFresh);
    return copy;
  }

  // The loop becomes the first placement and keeps its ID, so on screen
  // nothing moves and the selection stays valid.
  function createPrefab(doc, loopId) {
    const loop = findLoop(doc, loopId).loop;
    if (loop.prefab) return doc;
    const prefab = { id: newId('p'), label: loop.label, color: loop.color, lead: loop.lead, kids: loop.kids };
    const next = replaceLoop(doc, loopId, { id: loop.id, prefab: prefab.id, after: loop.after });
    return Object.assign({}, next, { prefabs: next.prefabs.concat(prefab) });
  }

  // Kids get new IDs, because the prefab keeps the originals.
  function detached(doc, placement) {
    const body = findPrefab(doc, placement.prefab);
    return {
      id: placement.id, label: body.label, color: body.color, lead: body.lead,
      kids: body.kids.map(cloneFresh), after: placement.after
    };
  }

  function makeIndependent(doc, loopId) {
    const loop = findLoop(doc, loopId).loop;
    return loop.prefab ? replaceLoop(doc, loopId, detached(doc, loop)) : doc;
  }

  function deletePrefab(doc, prefabId) {
    const rewrite = loops => {
      let changed = false;
      const next = loops.map(loop => {
        if (loop.prefab === prefabId) { changed = true; return detached(doc, loop); }
        if (loop.prefab) return loop;
        const kids = rewrite(loop.kids);
        if (kids === loop.kids) return loop;
        changed = true;
        return Object.assign({}, loop, { kids });
      });
      return changed ? next : loops;
    };
    return {
      roots: doc.roots.map(root => Object.assign({}, root, { loop: rewrite([root.loop])[0] })),
      prefabs: doc.prefabs.filter(p => p.id !== prefabId)
        .map(p => Object.assign({}, p, { kids: rewrite(p.kids) }))
    };
  }

  /*
   * For each prefab: how many times it appears on the canvas, and which other
   * prefabs contain it directly. A prefab inside a prefab that is placed three
   * times counts three times, because that is what the user sees.
   */
  function prefabUsage(doc) {
    const direct = new Map(doc.prefabs.map(p => [p.id, new Map()]));
    indexOf(doc).loops.forEach(({ loop, owner }) => {
      if (!loop.prefab) return;
      const holders = direct.get(loop.prefab);
      holders.set(owner, (holders.get(owner) || 0) + 1);
    });
    const counts = new Map();
    const count = id => {
      if (!counts.has(id)) {
        let total = 0;
        direct.get(id).forEach((times, owner) => { total += times * (owner ? count(owner) : 1); });
        counts.set(id, total);
      }
      return counts.get(id);
    };
    const usage = new Map();
    doc.prefabs.forEach(p => {
      usage.set(p.id, { onCanvas: count(p.id), within: [...direct.get(p.id).keys()].filter(Boolean) });
    });
    return usage;
  }

  // ------------------------------------------------------------- clipboard

  // The clip carries the definitions of all prefabs it uses, so that it can be
  // pasted into another window, or after the prefab was deleted.
  function copyLoop(doc, loopId) {
    const entry = findLoop(doc, loopId);
    const root = findRoot(doc, loopId);
    return {
      format: CLIP_FORMAT, version: VERSION, open: !!(root && root.open), loop: entry.loop,
      prefabs: [...prefabsIn(doc, [entry.loop])].map(id => findPrefab(doc, id))
    };
  }

  /*
   * Returns the document with any missing prefabs added, plus a fresh copy of
   * the copied loop, ready to be inserted. A prefab that still exists is used
   * as it is now, so a pasted placement is linked like any other.
   */
  function unpackClip(doc, clip) {
    const missing = clip.prefabs.filter(p => !findPrefab(doc, p.id))
      .map(p => Object.assign({}, p, { kids: p.kids.map(cloneFresh) }));
    return {
      doc: missing.length ? Object.assign({}, doc, { prefabs: doc.prefabs.concat(missing) }) : doc,
      loop: cloneFresh(clip.loop)
    };
  }

  // Returns null for anything that is not a copied loop, such as ordinary text.
  function parseClip(text) {
    if (!text || text.indexOf(CLIP_FORMAT) < 0) return null;
    try {
      const data = JSON.parse(text);
      if (data.format !== CLIP_FORMAT || data.version !== VERSION) return null;
      const doc = readContent({ roots: [{ loop: data.loop, open: data.open }], prefabs: data.prefabs });
      return { format: CLIP_FORMAT, version: VERSION, open: doc.roots[0].open, loop: doc.roots[0].loop, prefabs: doc.prefabs };
    } catch (error) {
      return null;
    }
  }

  // ----------------------------------------------------------------- files

  function serialize(doc, view) {
    const data = { format: FILE_FORMAT, version: VERSION, roots: doc.roots, prefabs: doc.prefabs };
    if (view) data.view = { x: view.x, y: view.y, z: view.z };
    return JSON.stringify(data, null, 1);
  }

  const text = value => (typeof value === 'string' ? value : '');
  const number = value => (Number.isFinite(value) ? value : 0);

  /*
   * Rebuilds the content field by field instead of trusting it, because files
   * can be edited by hand. Small gaps get defaults; contradictions that would
   * break the model are errors.
   */
  function readContent(data) {
    if (!Array.isArray(data.roots) || !Array.isArray(data.prefabs)) throw new Error('The file has no loops in it.');
    const used = new Set();
    const claim = (id, prefix) => {
      const result = typeof id === 'string' && id && !id.includes('/') && !used.has(id) ? id : newId(prefix);
      used.add(result);
      return result;
    };
    const prefabIds = new Set();
    data.prefabs.forEach(p => {
      if (!p || typeof p.id !== 'string' || !p.id || prefabIds.has(p.id)) throw new Error('The file has a damaged prefab list.');
      prefabIds.add(p.id);
      used.add(p.id);
    });
    const readLoop = raw => {
      if (!raw || typeof raw !== 'object') throw new Error('The file has a damaged loop.');
      const id = claim(raw.id, 'l');
      if (raw.prefab) {
        if (!prefabIds.has(raw.prefab)) throw new Error('A loop in the file uses a prefab that is missing.');
        return { id, prefab: raw.prefab, after: text(raw.after) };
      }
      return Object.assign({ id }, readBody(raw), { after: text(raw.after) });
    };
    const readBody = raw => ({
      label: text(raw.label), color: COLORS.includes(raw.color) ? raw.color : '', lead: text(raw.lead),
      kids: (Array.isArray(raw.kids) ? raw.kids : []).map(readLoop)
    });
    const prefabs = data.prefabs.map(p => Object.assign({ id: p.id }, readBody(p)));
    const roots = data.roots.map(r => {
      if (!r) throw new Error('The file has a damaged loop.');
      return { x: number(r.x), y: number(r.y), open: !!r.open, loop: readLoop(r.loop) };
    });
    const byId = new Map(prefabs.map(p => [p.id, p]));
    prefabs.forEach(p => {
      if (prefabsIn(null, p.kids, id => byId.get(id)).has(p.id)) throw new Error('A prefab in the file contains itself.');
    });
    return { roots, prefabs };
  }

  function parse(source) {
    let data;
    try { data = JSON.parse(source); } catch (error) { throw new Error('This is not a loop workspace file.'); }
    if (!data || data.format !== FILE_FORMAT) throw new Error('This is not a loop workspace file.');
    if (!Number.isInteger(data.version) || data.version < 1) throw new Error('The file has no valid version number.');
    if (data.version > VERSION) throw new Error('This file was made with a newer version of the tool.');
    const view = data.view && [data.view.x, data.view.y, data.view.z].every(Number.isFinite) && data.view.z > 0
      ? { x: data.view.x, y: data.view.y, z: data.view.z } : null;
    return { doc: readContent(data), view };
  }

  // --------------------------------------------------------------- history

  class History {
    constructor(doc) { this.reset(doc); }

    reset(doc) {
      this.doc = doc;
      this.past = [];
      this.future = [];
    }

    commit(doc) {
      if (doc === this.doc) return false;
      this.past.push(this.doc);
      // Old steps share most of their data, so a generous limit costs little.
      if (this.past.length > 500) this.past.shift();
      this.future = [];
      this.doc = doc;
      return true;
    }

    undo() {
      if (!this.past.length) return false;
      this.future.push(this.doc);
      this.doc = this.past.pop();
      return true;
    }

    redo() {
      if (!this.future.length) return false;
      this.past.push(this.doc);
      this.doc = this.future.pop();
      return true;
    }
  }

  // --------------------------------------------------------------- example

  function exampleDoc() {
    const loop = (label, color, kids, after, lead) =>
      createLoop({ label, color, kids: kids || [], after: after || '', lead: lead || '' });
    const combat = loop('Combat', 'orange', [
      loop('Swing', 'orange', [loop('Aim', 'orange'), loop('Strike', 'orange'), loop('Reassess', 'orange')], 'Back off'),
      loop('Dodge', 'orange', [loop('Read', 'orange'), loop('Roll', 'orange')]),
      loop('Potion', 'orange')
    ], 'Walk', 'Close in');
    const adventure = loop('Adventure', 'aqua', [
      combat,
      loop('Chest', 'aqua', [loop('Open', 'aqua'), loop('Loot', 'aqua')]),
      loop('Inventory', 'violet', [loop('Select', 'violet'), loop('Compare', 'violet'), loop('Equip', 'violet')]),
      loop('Villager', 'green', [loop('Ask', 'green'), loop('Listen', 'green')], 'Follow a lead')
    ]);
    let doc = insert(createDoc(), adventure, { x: 0, y: 0 });
    doc = createPrefab(doc, combat.id);
    const dungeon = loop('Dungeon run', 'blue', [
      loop('Explore', 'blue', [], 'Ambush'),
      createPlacement(doc.prefabs[0].id, 'Catch breath'),
      loop('Boss', 'red', [loop('Learn pattern', 'red'), loop('Punish', 'red')], 'Leave')
    ], '', 'Enter');
    return insert(doc, dungeon, { x: 680, y: 60, open: true });
  }

  Loops.model = {
    COLORS, VERSION, History,
    createDoc, createLoop, createPlacement, exampleDoc,
    findLoop, findPrefab, findRoot, findBody, bodyOf, resolvePath,
    setBody, setAfter, setRoot, insert, remove, move,
    canInsert, canMove, createPrefab, makeIndependent, deletePrefab, prefabUsage,
    copyLoop, unpackClip, parseClip, serialize, parse
  };
})(window);
