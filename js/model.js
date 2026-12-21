/*
 * The document model. Everything here is pure: documents are never changed in
 * place, each operation returns a new document that shares its untouched parts
 * with the old one. Undo therefore only has to remember old documents, and
 * nothing about animation or selection can leak into a saved file.
 *
 * The shape of a document is described in docs/data.md.
 */
(function (global) {
  'use strict';
  const Loops = global.Loops = global.Loops || {};

  // The first colors are the ones files have always had. The rest came with
  // patterns and gradients, and so did custom colors, written as '#rrggbb'.
  const OLD_COLORS = ['', 'red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'violet', 'magenta'];
  const COLORS = OLD_COLORS.concat(['rose', 'amber', 'olive', 'lime', 'mint', 'teal', 'sky', 'indigo', 'purple', 'brown', 'slate', 'gray']);
  const PATTERNS = ['', 'dots', 'stripes', 'hatch', 'grid', 'waves'];
  const GRADIENTS = ['', 'center', 'top', 'side'];
  const isColor = value => COLORS.includes(value) || (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value));
  // Colors typed by hand may be in capitals.
  const readColor = value => (typeof value === 'string' && isColor(value.toLowerCase()) ? value.toLowerCase() : '');
  const FILE_FORMAT = 'loop-tool';
  const CLIP_FORMAT = 'loop-tool-clip';
  // Version 3 added checkpoints, which older copies of the app would read as
  // loops, version 4 the newer colors, patterns and gradients, which they would
  // drop, version 5 exit lines, which they would lose with their content, and
  // version 6 the direction of lines and lines that go on past a checkpoint,
  // which they would draw differently, version 7 comments, which they would
  // lose, version 8 colors of their own for the stretches of a line, which
  // they would drop, and version 9 the size of free-standing loops and
  // comments, which they would show at the usual size. A file gets the lowest
  // version that can hold it, so that older copies can still open what they
  // can show.
  const VERSION = 9;
  const FILES = [2, 3, 4, 5, 6, 7, 8, 9];
  // Clips have versions of their own. A clip with several loops has a higher
  // version, so that older copies of the app refuse it instead of pasting only
  // a part. Versions 1 and 2 are single loops and 3 is a group, all plain; 4
  // and 5 are the same with checkpoints, 6 and 7 with the newer fills, 8 and 9
  // with exit lines, 10 and 11 with directions, 12 and 13 with comments, and
  // 14 and 15 with stretch colors. A clip with comments is always a group.
  const CLIP_ONES = [2, 4, 6, 8, 10, 12, 14];
  const CLIP_GROUPS = [3, 5, 7, 9, 11, 13, 15];
  // What comments need of the content: the level of `needs` below.
  const NOTES = 5;
  // What a size of their own for free-standing loops and comments needs. Clips
  // carry no size: a paste takes the size that suits the view.
  const SCALED = 7;

  /*
   * Free-standing loops and comments can have a `scale`: the share of the usual
   * size they have in the drawing's units. Things made while zoomed out get a
   * larger one and things made while zoomed in a smaller one, so that they look
   * the same size on the screen when they are made. Without it, it is 1.
   */
  const scaleOf = item => item.scale || 1;
  // A scale worth keeping: a positive number, with three digits, and none for 1.
  const readScale = value => {
    if (!Number.isFinite(value) || value <= 0) return null;
    const kept = Number(Math.min(1e12, Math.max(1e-12, value)).toPrecision(3));
    return kept === 1 ? null : kept;
  };
  const withScale = (item, scale) => {
    const next = Object.assign({}, item), kept = readScale(scale);
    delete next.scale;
    if (kept) next.scale = kept;
    return next;
  };
  // The ways an open line can run. Without one, a line on the canvas runs to
  // the right and an exit runs along the line it leaves, or to the right of a
  // circle.
  const DIRECTIONS = ['right', 'down', 'left', 'up'];

  // IDs are random rather than counted, so that loops pasted from another
  // window or restored by undo can never collide with newly made ones.
  function newId(prefix) {
    let id = prefix;
    while (id.length < 11) id += Math.random().toString(36).slice(2, 12);
    return id.slice(0, 11);
  }

  function createDoc() {
    return { roots: [], prefabs: [], notes: [] };
  }

  // -------------------------------------------------------- stretch colors

  /*
   * Checkpoints split a line into stretches, and each can have a color of its
   * own. The first stretch keeps it in its line's `leadColor`, like the label
   * of the first line in `lead`, and every other one in the `lineColor` of the
   * checkpoint where it begins. So a stretch keeps its color when checkpoints
   * move, and when one is removed, the stretch before it takes over its part.
   * Without a color of its own, a stretch shows its line's color; '' is no
   * color. Inside a prefab, stretch colors are shared by all placements, like
   * everything else on the line.
   */
  // The color of the stretch that begins at a checkpoint, or at the start of
  // the line for null, or undefined if it has none of its own.
  const ownStretchColor = (body, point) => (point ? point.lineColor : body.leadColor);

  // Choosing the line's color for a stretch gives it back the line's color for
  // good, so that it follows the line again.
  function setStretchColor(doc, bodyId, pointId, color) {
    const body = findBody(doc, bodyId), key = pointId ? 'lineColor' : 'leadColor', holder = pointId ? findLoop(doc, pointId).loop : body;
    const own = color !== (body.color || '');
    if (own ? holder[key] === color : !(key in holder)) return doc;
    // The field goes last, where reading a file puts it.
    const next = Object.assign({}, holder);
    delete next[key];
    if (own) next[key] = color;
    return pointId ? replaceLoop(doc, pointId, next) : replaceBody(doc, bodyId, next);
  }

  // A new checkpoint that splits a stretch with a color of its own gives that
  // color to both halves, so that the line looks the same.
  function splitColor(kids, index, point) {
    if (!isCheckpoint(point) || 'lineColor' in point) return point;
    for (let i = index - 1; i >= 0; i--) {
      if (isCheckpoint(kids[i])) return 'lineColor' in kids[i] ? Object.assign({}, point, { lineColor: kids[i].lineColor }) : point;
    }
    return point;
  }

  // ------------------------------------------------------------- comments

  /*
   * A comment is a box of text on the canvas: a title and a text below it.
   * It belongs to no loop, so nothing in the diagram moves it, and it never
   * goes into a loop or a prefab. x, y is its upper left corner and w, h its
   * size, all in canvas units.
   */
  const NOTE_MIN = { w: 100, h: 50 };
  const NOTE_SIZE = { w: 220, h: 140 };

  function createNote(props) {
    return Object.assign({ id: newId('n'), x: 0, y: 0, w: NOTE_SIZE.w, h: NOTE_SIZE.h, title: '', text: '', color: '' }, props);
  }

  // Documents from before comments have none.
  const notesOf = doc => doc.notes || [];
  const findNote = (doc, id) => notesOf(doc).find(note => note.id === id) || null;
  const withNotes = (doc, notes) => Object.assign({}, doc, { notes });

  function addNotes(doc, notes) {
    return notes.length ? withNotes(doc, notesOf(doc).concat(notes)) : doc;
  }

  // Changes the comments with these IDs. `change` returns the patch for one.
  // The size never goes below the least that still shows a title.
  function changeNotes(doc, ids, change) {
    const wanted = new Set(ids);
    let changed = false;
    const notes = notesOf(doc).map(note => {
      if (!wanted.has(note.id)) return note;
      const patch = Object.assign({}, change(note));
      if ('w' in patch) patch.w = Math.max(NOTE_MIN.w * scaleOf(note), patch.w);
      if ('h' in patch) patch.h = Math.max(NOTE_MIN.h * scaleOf(note), patch.h);
      if (!changes(note, patch)) return note;
      changed = true;
      return Object.assign({}, note, patch);
    });
    return changed ? withNotes(doc, notes) : doc;
  }

  const setNote = (doc, id, patch) => changeNotes(doc, [id], () => patch);
  const setNotes = (doc, ids, patch) => changeNotes(doc, ids, () => patch);
  const moveNotes = (doc, ids, dx, dy) => (dx || dy ? changeNotes(doc, ids, note => ({ x: note.x + dx, y: note.y + dy })) : doc);

  function removeNotes(doc, ids) {
    const gone = new Set(ids), notes = notesOf(doc).filter(note => !gone.has(note.id));
    return notes.length < notesOf(doc).length ? withNotes(doc, notes) : doc;
  }

  function createLoop(props) {
    return Object.assign({ id: newId('l'), label: '', color: '', lead: '', anyOrder: false, kids: [], after: '', inside: false, fork: false }, props);
  }

  // A checkpoint is a moment on a line, such as a start, a save point or an end,
  // and not an action. It is stored like a loop, so that it is selected,
  // moved, copied and labeled like one, but it never has an inside side, a
  // branch or an order, and it is never free-standing. Its kids are its exits:
  // open lines that leave it and end elsewhere. An exit's `inside` puts it on
  // the other side, and it is never half of a branch.
  function createCheckpoint(props) {
    return createLoop(Object.assign({}, props, { checkpoint: true, kids: [], lead: '', anyOrder: false, inside: false, fork: false }));
  }
  const isCheckpoint = loop => !!loop && loop.checkpoint === true;
  // A checkpoint that is the last one on a line ends it, unless `through` says
  // that the line goes on past it.
  // A checkpoint can also stand on its own, as a moment before any line
  // leads there. Its exits leave along a line, so it has none then.
  const CHECKPOINT_FREE = 'A checkpoint with exits only goes on a line';
  const ALONE_EXIT = 'A checkpoint on its own has no exits. Drop a line on it to start the line there';
  const isAlone = (doc, loop) => isCheckpoint(loop) && !!findRoot(doc, loop.id);
  const EXIT_POINT = 'An exit is a line, not a checkpoint';

  function createPlacement(prefabId, after) {
    return { id: newId('l'), prefab: prefabId, after: after || '', inside: false, fork: false };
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
   * The body holds what a loop shows: label, color, lead, anyOrder and kids. A loop of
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

  // The form a loop has when it is taken out onto the canvas. A placement has the
  // form of its prefab, an exit is a line, and any other sub-loop is a circle. A
  // free-standing loop keeps the form it has there.
  function opensFree(doc, loop) {
    const root = findRoot(doc, loop.id);
    if (root) return root.open;
    return isExit(doc, loop.id) || (!!loop.prefab && findPrefab(doc, loop.prefab).open);
  }

  // Is the loop an exit line of a checkpoint?
  function isExit(doc, loopId) {
    const entry = findLoop(doc, loopId);
    return !!entry && entry.parent !== null && isCheckpoint(findBody(doc, entry.parent));
  }

  // Is the loop at the end of a path drawn as an open line: a free-standing
  // line, or an exit?
  function isLine(doc, path) {
    if (path.length === 1) return !!findRoot(doc, path[0]) && findRoot(doc, path[0]).open;
    const chain = resolvePath(doc, path);
    return !!chain && isCheckpoint(chain[chain.length - 2]);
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

  // ---------------------------------------------------------------- points

  /*
   * Sub-loops attach to points of the rim. A point holds one loop, or a branch
   * of two: one outside and one inside. In the list of kids the second half
   * of a branch directly follows the first and has `fork` set. The label of
   * the line after a branch is the `after` of the first half; a label of the
   * second half is kept but not shown.
   *
   * Each point is { loops, index } with the place of its first loop in the list.
   */
  function pointsOf(kids) {
    const points = [];
    kids.forEach((loop, index) => {
      if (loop.fork && points.length) points[points.length - 1].loops.push(loop);
      else points.push({ loops: [loop], index });
    });
    return points;
  }

  // The other half of a branch, or undefined.
  function partnerOf(kids, loopId) {
    const point = pointsOf(kids).find(p => p.loops.some(k => k.id === loopId));
    return point && point.loops.find(k => k.id !== loopId);
  }

  // The kids without one loop. If that breaks up a branch, the label of the
  // line after it stays at the point, with the half that remains.
  function without(kids, loopId) {
    const pos = kids.findIndex(k => k.id === loopId);
    if (pos < 0) return kids;
    const rest = kids.filter(k => k.id !== loopId), next = kids[pos + 1];
    if (next && next.fork) rest[pos] = Object.assign({}, next, { fork: false, after: kids[pos].after || next.after });
    return rest;
  }

  // Is there a line here that can be selected and labeled? The line after a
  // branch belongs to its first half. The rim of an any-order loop has no
  // lines, except for the first and last one of an open loop.
  // The path of the loop whose line carries a line label: the loop itself for
  // its first line, its parent for the line after it.
  const holderOf = (path, key) => (key === 'lead' ? path : path.slice(0, -1));

  function hasLine(doc, path, key) {
    const inner = key === 'lead', holder = holderOf(path, key);
    const chain = resolvePath(doc, holder);
    if (!chain) return false;
    const body = bodyOf(doc, chain[chain.length - 1]), open = isLine(doc, holder);
    if (inner) return !body.anyOrder || open;
    const points = pointsOf(body.kids), i = points.findIndex(p => p.loops[0].id === path[path.length - 1]);
    return i >= 0 && (!body.anyOrder || (open && i === points.length - 1));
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
    const kids = next ? parent.kids.map(k => (k.id === id ? next : k)) : without(parent.kids, id);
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

  // A pattern or gradient that is not set is left out, so that a body without
  // them looks the same as one that never had them. Checkpoints have neither.
  function setBody(doc, bodyId, patch) {
    const body = findBody(doc, bodyId);
    if (isCheckpoint(body) && ('pattern' in patch || 'gradient' in patch)) {
      patch = Object.assign({}, patch);
      delete patch.pattern;
      delete patch.gradient;
    }
    // Missing and empty count as the same, so that clearing a fill that is not
    // there is no change.
    if (!Object.keys(patch).some(key => (body[key] || '') !== (patch[key] || ''))) return doc;
    // The pattern and gradient follow the color, in the order in which files
    // are read, so that saving again writes the same file.
    const merged = Object.assign({}, body, patch), next = {};
    Object.keys(merged).forEach(key => {
      if (key === 'pattern' || key === 'gradient') return;
      next[key] = merged[key];
      if (key === 'color') Object.assign(next, fillOf(merged));
    });
    return replaceBody(doc, bodyId, next);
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
   * A target is one of:
   *   { parent: bodyId, index, inside }   a point of its own; without `inside`
   *                                       the loop keeps its side
   *   { parent: bodyId, pair: loopId }    the free side opposite a sub-loop
   *   { x, y, open }                      free-standing
   */
  function insert(doc, loop, target) {
    if (!target.parent && isCheckpoint(loop) && loop.kids.length) throw new Error(CHECKPOINT_FREE + '.');
    if (target.pair && (isCheckpoint(loop) || isCheckpoint(findLoop(doc, target.pair).loop))) throw new Error('A checkpoint cannot be part of a branch.');
    const exit = isCheckpoint(findBody(doc, target.parent));
    if (exit && isCheckpoint(loop)) throw new Error(EXIT_POINT + '.');
    if (exit && findRoot(doc, target.parent)) throw new Error(ALONE_EXIT + '.');
    if (exit && target.pair) throw new Error('An exit cannot be part of a branch.');
    if (isCheckpoint(loop)) loop = Object.assign({}, loop, { inside: false });
    if (!target.parent) {
      const root = withScale({ x: target.x, y: target.y, open: !!target.open, loop: Object.assign({}, loop, { inside: false, fork: false }) }, target.scale);
      return Object.assign({}, doc, { roots: doc.roots.concat(root) });
    }
    const body = findBody(doc, target.parent), kids = body.kids.slice();
    if (target.pair) {
      const pos = kids.findIndex(k => k.id === target.pair), first = kids[pos];
      if (pos < 0 || partnerOf(kids, first.id)) throw new Error('There is no free side to pair with.');
      // A line has one label. If it has none yet, the new half brings its own.
      kids[pos] = Object.assign({}, first, { after: first.after || loop.after });
      kids.splice(pos + 1, 0, Object.assign({}, loop, { inside: !first.inside, fork: true, after: first.after ? loop.after : '' }));
    } else {
      let index = target.index === undefined ? kids.length : target.index;
      // Nothing can go between the halves of a branch.
      if (kids[index] && kids[index].fork) index++;
      const inside = !isCheckpoint(loop) && (target.inside === undefined ? !!loop.inside : target.inside);
      let placed = splitColor(kids, index, Object.assign({}, loop, { inside, fork: false }));
      if (isCheckpoint(placed) && !('lineColor' in placed) && 'leadColor' in body && !kids.slice(0, index).some(isCheckpoint)) {
        placed = Object.assign({}, placed, { lineColor: body.leadColor });
      }
      kids.splice(index, 0, placed);
    }
    return replaceBody(doc, target.parent, Object.assign({}, body, { kids }));
  }

  /*
   * Removes a loop. A line on the canvas whose first point was no start, a
   * loop or a checkpoint marked as the end, keeps its start free: a checkpoint
   * that becomes first is marked too, so that it stays on the line instead of
   * jumping to its start.
   */
  function remove(doc, loopId) {
    const entry = findLoop(doc, loopId), next = replaceLoop(doc, loopId, null);
    if (!entry || entry.parent === null || entry.pos !== 0) return next;
    const root = findRoot(doc, entry.parent), was = entry.loop;
    if (!root || !root.open || root.loop.prefab || (isCheckpoint(was) && !was.end)) return next;
    const first = findRoot(next, entry.parent).loop.kids[0];
    return first && isCheckpoint(first) && !first.end ? replaceLoop(next, first.id, Object.assign({}, first, { end: true })) : next;
  }

  // The target index counts the positions that remain once the loop is taken out.
  function move(doc, loopId, target) {
    const entry = findLoop(doc, loopId);
    let loop = entry.loop;
    if (entry.parent !== null) {
      const kids = findBody(doc, entry.parent).kids, partner = partnerOf(kids, loopId);
      if (target.parent === entry.parent) {
        if (partner ? target.pair === partner.id
          : !target.pair && target.index === entry.pos && (target.inside === undefined || target.inside === loop.inside)) return doc;
      }
      // The label of a branch stays behind with the other half.
      if (partner && !loop.fork) loop = Object.assign({}, loop, { after: '' });
    } else if (!target.parent) {
      const root = findRoot(doc, loopId);
      if (root.x === target.x && root.y === target.y && root.open === !!target.open && (target.scale === undefined || readScale(target.scale) === (root.scale || null))) return doc;
    }
    return insert(remove(doc, loopId), loop, keepScale(doc, loopId, target));
  }

  // A free-standing loop moved on the canvas keeps its size, unless the move
  // gives it another.
  function keepScale(doc, loopId, target) {
    const root = !target.parent && target.scale === undefined && findRoot(doc, loopId);
    return root && root.scale ? Object.assign({}, target, { scale: root.scale }) : target;
  }

  // --------------------------------------------------------------- groups

  /*
   * Several selected loops, given as paths, reduced to those that have to be
   * moved, copied or removed: a loop comes along with a selected parent, and a
   * loop inside a prefab counts once, however many placements show it. Returns
   * paths in the order of the drawing.
   */
  function topLoops(doc, paths) {
    const keys = new Set(paths.map(path => path.join('/'))), found = new Map();
    paths.forEach(path => {
      const id = path[path.length - 1];
      if (!found.has(id) && !path.some((_, i) => i > 0 && keys.has(path.slice(0, i).join('/')))) found.set(id, path);
    });
    // The parent may have been selected through another placement.
    const covered = id => {
      for (let up = findLoop(doc, id).parent; up && !findPrefab(doc, up); up = findLoop(doc, up).parent) if (found.has(up)) return true;
      return false;
    };
    const place = path => path.map(id => findLoop(doc, id).pos);
    return [...found].filter(([id]) => !covered(id)).map(([, path]) => ({ path, place: place(path) })).sort((a, b) => {
      for (let i = 0; i < a.place.length && i < b.place.length; i++) if (a.place[i] !== b.place[i]) return a.place[i] - b.place[i];
      return a.place.length - b.place.length;
    }).map(entry => entry.path);
  }

  // The loops as they are away from their places. A branch stays one if both
  // halves are taken. Half of a branch leaves the label of the branch behind.
  function lift(doc, ids) {
    const taken = new Set(ids), loops = [];
    ids.forEach(id => {
      const { loop, parent } = findLoop(doc, id), partner = parent === null ? undefined : partnerOf(findBody(doc, parent).kids, id);
      if (!partner) loops.push(loop);
      else if (!taken.has(partner.id)) loops.push(Object.assign({}, loop, { fork: false, after: loop.fork ? loop.after : '' }));
      else if (!loop.fork) loops.push(loop, partner);
    });
    return loops;
  }

  // Inserts loops one after the other into a body. `flip` moves all of them to
  // the other side of the rim.
  function insertGroup(doc, loops, { parent, index, flip }) {
    const body = findBody(doc, parent), kids = body.kids.slice(), exits = isCheckpoint(body);
    if (kids[index] && kids[index].fork) index++;
    kids.splice(index, 0, ...loops.map(loop => {
      const side = flip && !isCheckpoint(loop) ? { inside: !loop.inside } : null;
      // The halves of a branch become exits of their own.
      return side || (exits && loop.fork) ? Object.assign({}, loop, side, exits ? { fork: false } : null) : loop;
    }));
    return replaceBody(doc, parent, Object.assign({}, body, { kids }));
  }

  const removeGroup = (doc, ids) => ids.reduce((next, id) => remove(next, id), doc);

  /*
   * Moves several loops at once, as listed by topLoops(). The target is either
   *   { parent, index, flip }   where index counts the kids that remain
   *   { spots }                 a map from loop ID to { x, y, open }
   */
  function moveGroup(doc, ids, target) {
    const loops = lift(doc, ids), rest = removeGroup(doc, ids);
    if (target.spots) {
      const same = ids.every(id => {
        const root = findRoot(doc, id), spot = target.spots.get(id);
        return root && root.x === spot.x && root.y === spot.y && root.open === !!spot.open;
      });
      return same ? doc : loops.reduce((next, loop) => insert(next, loop, keepScale(doc, loop.id, target.spots.get(loop.id))), rest);
    }
    const next = insertGroup(rest, loops, target), kids = findBody(doc, target.parent).kids, now = findBody(next, target.parent).kids;
    const same = kids.length === now.length && kids.every((kid, i) => kid.id === now[i].id && !changes(kid, { inside: now[i].inside, fork: now[i].fork, after: now[i].after }));
    return same ? doc : next;
  }

  function changeKids(doc, loopId, change) {
    const parent = findLoop(doc, loopId).parent, body = findBody(doc, parent);
    return replaceBody(doc, parent, Object.assign({}, body, { kids: change(body.kids) }));
  }

  // Moves a sub-loop to the other side of the rim. The halves of a branch trade
  // sides.
  function flipSide(doc, loopId) {
    return changeKids(doc, loopId, kids => {
      const partner = partnerOf(kids, loopId);
      return kids.map(k => ((k.id === loopId || k === partner) && !isCheckpoint(k) ? Object.assign({}, k, { inside: !k.inside }) : k));
    });
  }

  // Sets the way an open line runs; '' goes back to the usual way.
  function setDirection(doc, loopId, dir) {
    const loop = findLoop(doc, loopId).loop, next = Object.assign({}, loop);
    if (DIRECTIONS.includes(dir)) next.dir = dir;
    else delete next.dir;
    return replaceLoop(doc, loopId, next);
  }

  // Lets the line go on past a checkpoint, or end there again.
  function setThrough(doc, loopId, through) {
    const loop = findLoop(doc, loopId).loop, next = Object.assign({}, loop);
    if (through) next.through = true;
    else delete next.through;
    return isCheckpoint(loop) ? replaceLoop(doc, loopId, next) : doc;
  }

  // Puts a checkpoint that is alone on its line at the end of the line instead
  // of the start. While it stays first on its line, it is not the start either:
  // a line extended past it keeps the stretch before it.
  function setEnd(doc, loopId, end) {
    const loop = findLoop(doc, loopId).loop, next = Object.assign({}, loop);
    if (end) next.end = true;
    else delete next.end;
    return isCheckpoint(loop) && !!loop.end !== !!end ? replaceLoop(doc, loopId, next) : doc;
  }

  // Is this checkpoint the last thing on its line, so that the line ends there
  // unless it goes on past it?
  function endsLine(doc, path) {
    const entry = findLoop(doc, path[path.length - 1]);
    if (!entry || !isCheckpoint(entry.loop) || entry.parent === null || !isLine(doc, path.slice(0, -1))) return false;
    const kids = findBody(doc, entry.parent).kids;
    return kids[kids.length - 1].id === entry.loop.id;
  }

  /*
   * A line dropped on a checkpoint continues the line there: what is on it
   * goes after the checkpoint, and the line goes on past it. An existing line
   * is taken from where it was; a placement of a prefab gives fresh copies.
   */
  /*
   * A line dropped on a checkpoint that stands on its own starts there: the
   * checkpoint becomes its first point, and the line stands at `at`, which the
   * caller works out so that its start is where the checkpoint was. A prefab
   * is made independent, because its placement cannot hold the checkpoint.
   */
  function startLine(doc, pointId, line, fresh, at) {
    let next = fresh ? doc : remove(doc, line.id);
    const point = findRoot(next, pointId).loop;
    next = remove(next, pointId);
    const own = line.prefab ? detached(next, line) : line, kids = own.kids.map((kid, i) => (i === 0 && kid.fork ? Object.assign({}, kid, { fork: false }) : kid));
    const first = Object.assign({}, point, { inside: false, fork: false });
    delete first.end;
    delete first.through;
    // A line keeps its own size if it had one on the canvas; a new line is the
    // usual size, whatever the size of the checkpoint.
    const was = findRoot(doc, line.id);
    return insert(next, Object.assign({}, own, { kids: [first].concat(kids) }), Object.assign({ x: at.x, y: at.y, open: true }, was && was.scale ? { scale: was.scale } : null));
  }

  function continueLine(doc, pointId, line, fresh) {
    let next = fresh ? doc : remove(doc, line.id);
    const content = line.prefab ? findPrefab(doc, line.prefab).kids.map(cloneFresh) : line.kids;
    const entry = findLoop(next, pointId), body = findBody(next, entry.parent), at = body.kids.findIndex(k => k.id === pointId);
    const moved = content.map((kid, i) => (i === 0 && kid.fork ? Object.assign({}, kid, { fork: false }) : kid));
    const kids = body.kids.slice(0, at).concat(Object.assign({}, entry.loop, { through: true }), moved, body.kids.slice(at + 1));
    next = replaceBody(next, entry.parent, Object.assign({}, body, { kids }));
    return next;
  }

  /*
   * A line dropped on another line never becomes a loop there. Dropped on the
   * later half, it extends the line: its content goes on past a checkpoint at
   * the end. Dropped on the earlier half, it branches off a checkpoint at the
   * start as an exit. Either way the checkpoint that is already there is used,
   * or a new one is made, with the ID `pointId` if given, so that a drag that
   * previews the drop on every move keeps showing the same checkpoint. `asExit`
   * says whether the line dropped on is an exit. A prefab's body can be placed
   * both as an exit and as a free line, so only the caller, which knows the
   * placement on screen, can tell; without it, the body's own place decides.
   * Returns the document and the IDs of that checkpoint and of what now holds
   * the dropped line's content.
   */
  function joinLine(doc, bodyId, line, fresh, atStart, pointId, asExit) {
    const kids = findBody(doc, bodyId).kids, edge = atStart ? kids[0] : kids[kids.length - 1];
    // The checkpoint at an edge is used only if it really is the start or the
    // end. An exit starts at its own checkpoint, so its first one is not its
    // start; a first checkpoint on a line is its start unless it is marked as
    // the end, or is alone and goes on, and a last one that goes on is not the
    // end.
    const onExit = asExit === undefined ? isExit(doc, bodyId) : asExit, lone = kids.length === 1;
    const isStart = k => isCheckpoint(k) && !onExit && !k.end && (!lone || !k.through);
    const isEnd = k => isCheckpoint(k) && !k.through && (!lone || onExit || !!k.end);
    let next = doc, point = (atStart ? isStart(edge) : isEnd(edge)) ? edge : null;
    if (!point) {
      // On an empty line the new checkpoint is alone, and a lone checkpoint is
      // drawn at the start. Extending, it is marked as the end, so that it
      // stays where the line ended and the line goes on past it.
      const alone = !atStart && !onExit && kids.length === 0;
      point = createCheckpoint(Object.assign(pointId ? { id: pointId } : {}, alone ? { end: true } : null));
      next = insert(next, point, { parent: bodyId, index: atStart ? 0 : kids.length });
    }
    if (!atStart) return { doc: continueLine(next, point.id, line, fresh), point: point.id, holder: bodyId };
    // An exit is a line of its own, so a placement stays linked as one.
    const exit = Object.assign({}, line, { inside: false, fork: false, after: '' });
    delete exit.through;
    delete exit.end;
    return { doc: insert(fresh ? next : remove(next, line.id), exit, { parent: point.id }), point: point.id, holder: line.id };
  }

  // The sub-loop at the next point, if the two could form a branch.
  function nextToPair(doc, loopId) {
    const entry = findLoop(doc, loopId);
    if (entry.parent === null || isExit(doc, loopId)) return undefined;
    const points = pointsOf(findBody(doc, entry.parent).kids), i = points.findIndex(p => p.loops[0].id === loopId);
    const single = point => point && point.loops.length === 1 && !isCheckpoint(point.loops[0]);
    return i >= 0 && single(points[i]) && single(points[i + 1]) ? points[i + 1].loops[0] : undefined;
  }

  // Joins a loop and the next one into a branch. What remains is the line after
  // the second loop, so its label is the one that shows. splitPair() is the
  // exact reverse.
  function pairWithNext(doc, loopId) {
    const next = nextToPair(doc, loopId);
    return next ? changeKids(doc, loopId, kids => kids.map(k => {
      if (k.id === loopId) return Object.assign({}, k, { after: next.after });
      return k === next ? Object.assign({}, k, { after: findLoop(doc, loopId).loop.after, inside: !findLoop(doc, loopId).loop.inside, fork: true }) : k;
    })) : doc;
  }

  // Turns a branch into two steps in a row, each on the side it is on.
  function splitPair(doc, loopId) {
    return changeKids(doc, loopId, kids => {
      const partner = partnerOf(kids, loopId);
      if (!partner) return kids;
      const own = kids.find(k => k.id === loopId);
      return kids.map(k => {
        if (k !== own && k !== partner) return k;
        return Object.assign({}, k, { fork: false, after: (k === own ? partner : own).after });
      });
    });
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
  // A checkpoint takes lines as its exits, but no checkpoints.
  function canInsert(doc, loop, bodyId) {
    if (isCheckpoint(findBody(doc, bodyId)) && isCheckpoint(loop)) return false;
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

  // If one of the loops cannot go there, none of them moves.
  const canMoveGroup = (doc, ids, bodyId) => ids.every(id => canMove(doc, id, bodyId));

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
    if (loop.prefab || isCheckpoint(loop)) return doc;
    const prefab = Object.assign({ id: newId('p'), open: opensFree(doc, loop), label: loop.label, color: loop.color }, fillOf(loop),
      { lead: loop.lead, anyOrder: loop.anyOrder, kids: loop.kids }, leadColorOf(loop));
    const next = replaceLoop(doc, loopId, Object.assign({ id: loop.id, prefab: prefab.id, after: loop.after, inside: loop.inside, fork: loop.fork }, loop.dir ? { dir: loop.dir } : null));
    return Object.assign({}, next, { prefabs: next.prefabs.concat(prefab) });
  }

  // Kids get new IDs, because the prefab keeps the originals.
  function detached(doc, placement) {
    const body = findPrefab(doc, placement.prefab);
    return Object.assign({ id: placement.id, label: body.label, color: body.color }, fillOf(body), {
      lead: body.lead, anyOrder: body.anyOrder, kids: body.kids.map(cloneFresh), after: placement.after, inside: placement.inside, fork: placement.fork
    }, placement.dir ? { dir: placement.dir } : null, leadColorOf(body));
  }

  // The color of a line's first stretch goes with the rest of the line into
  // and out of a prefab.
  const leadColorOf = body => ('leadColor' in body ? { leadColor: body.leadColor } : null);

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

  // The pattern and gradient of a body, if it has any.
  function fillOf(body) {
    const fill = {};
    if (body.pattern) fill.pattern = body.pattern;
    if (body.gradient) fill.gradient = body.gradient;
    return fill;
  }

  /*
   * What the loops and prefabs need, at any depth: 0 for nothing new, 1 for
   * checkpoints, 2 for the newer colors, patterns or gradients, 3 for exit
   * lines, 4 for directions and lines that go on past a checkpoint, and 6 for
   * stretch colors. Comments are 5. It picks the version of files and clips.
   */
  function needs(loops, prefabs) {
    const open = loops.concat(prefabs);
    let level = 0;
    while (open.length) {
      const loop = open.pop();
      if ('leadColor' in loop || 'lineColor' in loop) level = Math.max(level, 6);
      if (loop.dir || loop.through || loop.end) level = Math.max(level, 4);
      if (loop.prefab) continue;
      if (loop.pattern || loop.gradient || !OLD_COLORS.includes(loop.color)) level = Math.max(level, 2);
      if (isCheckpoint(loop)) level = Math.max(level, loop.kids.length ? 3 : 1);
      open.push(...loop.kids);
    }
    return level;
  }

  // The clip carries the definitions of all prefabs it uses, so that it can be
  // pasted into another window, or after the prefab was deleted.
  function copyLoop(doc, loopId) {
    const [loop] = lift(doc, [loopId]), prefabs = [...prefabsIn(doc, [loop])].map(id => findPrefab(doc, id));
    return { format: CLIP_FORMAT, version: CLIP_ONES[needs([loop], prefabs)], open: opensFree(doc, loop), loop, prefabs };
  }

  // Free-standing loops also keep their position, and with it the distances
  // between them.
  // Comments, given by their IDs, come along with their place.
  function copyGroup(doc, ids, noteIds) {
    const notes = (noteIds || []).map(id => findNote(doc, id)).filter(Boolean);
    if (ids.length === 1 && !notes.length) return copyLoop(doc, ids[0]);
    const loops = lift(doc, ids), prefabs = [...prefabsIn(doc, loops)].map(id => findPrefab(doc, id));
    return {
      format: CLIP_FORMAT, version: CLIP_GROUPS[Math.max(needs(loops, prefabs), notes.length ? NOTES : 0)], prefabs,
      notes,
      loops: loops.map(loop => {
        const root = findRoot(doc, loop.id);
        return Object.assign({ loop, open: opensFree(doc, loop) }, root ? { x: root.x, y: root.y } : null);
      })
    };
  }

  /*
   * Returns the document with any missing prefabs added, plus fresh copies of
   * the copied loops, ready to be inserted. `loop` is the first of them. A prefab that still exists is used
   * as it is now, so a pasted placement is linked like any other.
   */
  // Comments come back as fresh copies in `notes`, still at their old place.
  function unpackClip(doc, clip) {
    const items = (clip.loops || [{ loop: clip.loop, open: clip.open }]).map(item => Object.assign({}, item, { loop: cloneFresh(item.loop) }));
    const missing = clip.prefabs.filter(p => !findPrefab(doc, p.id))
      .map(p => Object.assign({}, p, { kids: p.kids.map(cloneFresh) }));
    return {
      doc: missing.length ? Object.assign({}, doc, { prefabs: doc.prefabs.concat(missing) }) : doc,
      items, loop: items.length ? items[0].loop : null, notes: (clip.notes || []).map(note => Object.assign({}, note, { id: newId('n') }))
    };
  }

  // Returns null for anything that is not a copied loop, such as ordinary text.
  function parseClip(text) {
    if (!text || text.indexOf(CLIP_FORMAT) < 0) return null;
    try {
      const data = JSON.parse(text);
      if (data.format !== CLIP_FORMAT || !(Number.isInteger(data.version) && data.version >= 1 && data.version <= CLIP_GROUPS[CLIP_GROUPS.length - 1])) return null;
      if (CLIP_GROUPS.includes(data.version)) return parseGroup(data);
      const doc = readContent({ roots: [{ loop: data.loop, open: data.open }], prefabs: data.prefabs }, true);
      // Reading it like a free-standing loop drops its side, which a copy keeps.
      const copied = Object.assign({}, doc.roots[0].loop, { inside: data.loop.inside === true && !isCheckpoint(doc.roots[0].loop) });
      return { format: CLIP_FORMAT, version: CLIP_ONES[needs([copied], doc.prefabs)], open: doc.roots[0].open, loop: copied, prefabs: doc.prefabs };
    } catch (error) {
      return null;
    }
  }

  function parseGroup(data) {
    if (!Array.isArray(data.loops) || (!data.loops.length && !(Array.isArray(data.notes) && data.notes.length))) return null;
    const doc = readContent({ roots: data.loops, prefabs: data.prefabs, notes: data.notes }, true);
    const loops = doc.roots.map(({ loop, open }, i) => {
      const { x, y, loop: raw } = data.loops[i], point = isCheckpoint(loop);
      return Object.assign({ loop: Object.assign({}, loop, { inside: raw.inside === true && !point, fork: raw.fork === true && !point }), open },
        Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null);
    });
    loops.forEach(({ loop }, i) => {
      const before = i ? loops[i - 1].loop : null;
      if (loop.fork && !(before && !before.fork && !isCheckpoint(before) && before.inside !== loop.inside)) loop.fork = false;
    });
    const level = Math.max(needs(loops.map(item => item.loop), doc.prefabs), doc.notes.length ? NOTES : 0);
    return { format: CLIP_FORMAT, version: CLIP_GROUPS[level], loops, prefabs: doc.prefabs, notes: doc.notes };
  }

  // ----------------------------------------------------------------- files

  function serialize(doc, view) {
    // Older versions turn a checkpoint on its own into a loop.
    const notes = notesOf(doc);
    const scaled = doc.roots.concat(notes).some(item => item.scale);
    const version = FILES[Math.max(needs(doc.roots.map(root => root.loop), doc.prefabs), doc.roots.some(root => isCheckpoint(root.loop)) ? 4 : 0, notes.length ? NOTES : 0, scaled ? SCALED : 0)];
    const data = { format: FILE_FORMAT, version, roots: doc.roots, prefabs: doc.prefabs };
    // Without comments, the file is the same as before there were any.
    if (notes.length) data.notes = notes;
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
  // `clip` allows checkpoints among the free-standing loops, because a clip
  // lists what it copied that way.
  function readContent(data, clip) {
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
        return Object.assign({ id, prefab: raw.prefab }, readPlace(raw));
      }
      if (raw.checkpoint === true) {
        // The fields come in the order that createCheckpoint() gives them, so that
        // saving again writes the same file. Exits are lines: a checkpoint among
        // them is dropped, and none of them is half of a branch.
        const exits = (Array.isArray(raw.kids) ? raw.kids : []).filter(kid => !(kid && kid.checkpoint === true))
          .map(readLoop).map(kid => Object.assign(kid, { fork: false }));
        return Object.assign({ id, label: text(raw.label), color: readColor(raw.color), lead: '', anyOrder: false, kids: exits },
          readPlace(raw), { inside: false, fork: false, checkpoint: true }, raw.through === true ? { through: true } : null, raw.end === true ? { end: true } : null,
          readOwn(raw, 'lineColor'));
      }
      return Object.assign({ id }, readBody(raw), readPlace(raw), readOwn(raw, 'leadColor'));
    };
    // A stretch color that is no known color is dropped, so that the stretch
    // shows its line's color.
    const readOwn = (raw, key) => (typeof raw[key] === 'string' && (raw[key] === '' || readColor(raw[key])) ? { [key]: readColor(raw[key]) } : null);
    // Version 1 had no sides, branches or order. The defaults for the missing
    // fields are exactly what it meant.
    const readPlace = raw => Object.assign({ after: text(raw.after), inside: raw.inside === true, fork: raw.fork === true },
      DIRECTIONS.includes(raw.dir) ? { dir: raw.dir } : null);
    const readKids = list => {
      const kids = list.map(readLoop);
      kids.forEach((kid, i) => {
        const before = kids[i - 1];
        if (kid.fork && !(before && !before.fork && !isCheckpoint(before) && !isCheckpoint(kid) && before.inside !== kid.inside)) kid.fork = false;
      });
      return kids;
    };
    // Unknown patterns and gradients are dropped, and unknown colors become none.
    const readBody = raw => Object.assign({ label: text(raw.label), color: readColor(raw.color) },
      fillOf({ pattern: PATTERNS.includes(raw.pattern) ? raw.pattern : '', gradient: GRADIENTS.includes(raw.gradient) ? raw.gradient : '' }),
      { lead: text(raw.lead), anyOrder: raw.anyOrder === true, kids: readKids(Array.isArray(raw.kids) ? raw.kids : []) });
    // Prefabs in older files do not say whether they are open. A placement that is
    // an open line on the canvas shows it; otherwise they are circles.
    const isOpen = p => (typeof p.open === 'boolean' ? p.open : data.roots.some(r => r && r.open && r.loop && r.loop.prefab === p.id));
    const prefabs = data.prefabs.map(p => Object.assign({ id: p.id, open: isOpen(p) }, readBody(p), readOwn(p, 'leadColor')));
    const roots = data.roots.map(r => {
      if (!r) throw new Error('The file has a damaged loop.');
      const loop = Object.assign(readLoop(r.loop), { inside: false, fork: false });
      // A checkpoint with exits only goes on a line, so on its own in a file it
      // becomes a loop.
      if (isCheckpoint(loop) && loop.kids.length && !clip) delete loop.checkpoint;
      return withScale({ x: number(r.x), y: number(r.y), open: !!r.open, loop }, r.scale);
    });
    const byId = new Map(prefabs.map(p => [p.id, p]));
    prefabs.forEach(p => {
      if (prefabsIn(null, p.kids, id => byId.get(id)).has(p.id)) throw new Error('A prefab in the file contains itself.');
    });
    // Comments are optional, and a damaged one is dropped rather than
    // refusing the whole file.
    const notes = (Array.isArray(data.notes) ? data.notes : []).filter(raw => raw && typeof raw === 'object').map(raw => {
      const scale = readScale(raw.scale) || 1;
      return withScale(createNote({
        id: claim(raw.id, 'n'), x: number(raw.x), y: number(raw.y),
        w: Math.max(NOTE_MIN.w * scale, Number.isFinite(raw.w) ? raw.w : NOTE_SIZE.w * scale),
        h: Math.max(NOTE_MIN.h * scale, Number.isFinite(raw.h) ? raw.h : NOTE_SIZE.h * scale),
        title: text(raw.title), text: text(raw.text), color: readColor(raw.color)
      }), scale);
    });
    return { roots, prefabs, notes };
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

  // -------------------------------------------------------------- examples

  const loop = (label, color, kids, after, lead) =>
    createLoop({ label, color, kids: kids || [], after: after || '', lead: lead || '' });

  // A checkpoint with a name, and the exits that leave it.
  const point = (label, exits, props) => Object.assign(createCheckpoint(Object.assign({ label }, props)), { kids: exits || [] });
  // An exit: a line that leaves a checkpoint and ends elsewhere.
  const exit = (label, color, kids, props) => Object.assign(loop(label, color, kids), props);
  // A pattern or gradient goes right after the color, where reading a file
  // puts it, so that the example saves the same way twice.
  const styled = (one, fill) => {
    const { id, label, color } = one;
    return Object.assign({ id, label, color }, fill, one);
  };

  // What the tool shows when it starts without a workspace to restore: a small
  // line that shows checkpoints, a loop with a branch of sub-loops, and an
  // exit that leads to another end.
  function startDoc() {
    const main = loop('Loop', 'aqua', [loop('Sub Loop', 'yellow'), Object.assign(loop('Branched Sub Loop', 'sky'), { inside: true, fork: true })]);
    const other = exit('', '', [point('Alternate End', [], { color: 'red' })]);
    const line = loop('Basic Gameplay', '', [point('Start', [], { color: 'green' }), main, point('', [other]), point('End', [], { color: 'blue' })]);
    return insert(createDoc(), line, { x: 0, y: 0, open: true });
  }

  // Start and goal of a level are fixed, everything between can happen in any
  // order, and an enemy gives a choice. A pit midway sends the player back,
  // and the line turns down at the castle gate.
  function levelDoc() {
    const coins = styled(Object.assign(loop('Coins', 'yellow'), { inside: true }), { pattern: 'dots' });
    const enemy = loop('Enemy', 'red', [
      loop('Stomp', 'red'), Object.assign(loop('Jump over', 'magenta'), { inside: true, fork: true })
    ]);
    const run = Object.assign(loop('Run', 'green', [enemy, coins, loop('Obstacle', 'orange', [loop('Time the jump', 'orange')])], 'Flagpole'), { anyOrder: true });
    const pit = exit('Fall in a pit', 'red', [loop('Lose a life', 'red'), point('Back to start')]);
    const level = loop('Level 1-1', 'blue', [
      point('Start'), run, point('Midway', [pit]),
      styled(loop('Goal', 'aqua'), { gradient: 'center' }), point('Castle gate', [], { dir: 'down' }), loop('Bonus room', 'yellow'), point('Clear')
    ]);
    return insert(createDoc(), level, { x: 0, y: 0, open: true });
  }

  function exampleDoc() {
    const combat = loop('Combat', 'orange', [
      loop('Swing', 'orange', [loop('Aim', 'orange'), loop('Strike', 'orange'), loop('Reassess', 'orange')], 'Back off'),
      loop('Dodge', 'orange', [loop('Read', 'orange'), loop('Roll', 'orange')]),
      loop('Potion', 'orange')
    ], 'Walk', 'Close in');
    const adventure = loop('Adventure', 'aqua', [
      combat,
      styled(loop('Chest', 'aqua', [loop('Open', 'aqua'), loop('Loot', 'aqua')]), { gradient: 'top' }),
      styled(loop('Inventory', 'violet', [loop('Select', 'violet'), loop('Compare', 'violet'), loop('Equip', 'violet')]), { pattern: 'grid' }),
      loop('Villager', 'green', [loop('Ask', 'green'), loop('Listen', 'green')], 'Follow a lead'),
      point('Save game')
    ]);
    let doc = insert(createDoc(), adventure, { x: 0, y: 0 });
    doc = createPrefab(doc, combat.id);
    // The run goes down the stairs. A defeat leaves it at the bonfire and comes
    // back there.
    const defeat = exit('Defeat', 'red', [loop('Lose souls', 'red'), point('Respawn')]);
    const dungeon = loop('Dungeon run', 'blue', [
      point('Enter'),
      loop('Explore', 'blue', [], 'Ambush'),
      createPlacement(doc.prefabs[0].id, 'Catch breath'),
      point('Stairs', [], { dir: 'down' }),
      point('Bonfire', [defeat]),
      styled(loop('Boss', 'red', [loop('Learn pattern', 'red'), loop('Punish', 'red')], 'Leave'), { pattern: 'stripes' }),
      point('Victory')
    ]);
    doc = insert(doc, dungeon, { x: 680, y: 60, open: true });
    // A checkpoint on its own: a moment before any line leads there.
    return insert(doc, point('New game'), { x: -380, y: -320 });
  }

  Loops.model = {
    COLORS, OLD_COLORS, PATTERNS, GRADIENTS, DIRECTIONS, isColor, VERSION, History, CHECKPOINT_FREE, EXIT_POINT, isExit, isLine,
    setDirection, setThrough, setEnd, endsLine, continueLine, startLine, joinLine, isAlone, ALONE_EXIT,
    createDoc, createLoop, createCheckpoint, isCheckpoint, createPlacement, exampleDoc, levelDoc, startDoc,
    findLoop, findPrefab, findRoot, findBody, bodyOf, opensFree, resolvePath,
    setBody, setAfter, setRoot, insert, remove, move,
    pointsOf, partnerOf, without, holderOf, hasLine, flipSide, nextToPair, pairWithNext, splitPair,
    canInsert, canMove, createPrefab, makeIndependent, deletePrefab, prefabUsage,
    topLoops, insertGroup, removeGroup, moveGroup, canMoveGroup, lift, copyGroup,
    copyLoop, unpackClip, parseClip, serialize, parse,
    ownStretchColor, setStretchColor, scaleOf, readScale, withScale,
    NOTE_MIN, NOTE_SIZE, createNote, notesOf, findNote, addNotes, setNote, setNotes, moveNotes, removeNotes
  };
})(window);
