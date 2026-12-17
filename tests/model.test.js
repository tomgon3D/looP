/*
 * Tests of the document model and layout. Open tests/model.html in a browser
 * to run them. The result is also in window.testResult for automated runs.
 */
(function () {
  'use strict';
  const M = Loops.model, L = Loops.layout;
  const results = [];

  function test(name, run) {
    try { run(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: error.stack || String(error) }); }
  }
  function equal(actual, expected, what) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error((what ? what + ': ' : '') + 'expected ' + b + ', got ' + a);
  }
  function ok(value, what) { if (!value) throw new Error(what || 'expected a true value'); }
  function throws(run, part) {
    try { run(); } catch (error) { ok(error.message.includes(part), 'wrong error: ' + error.message); return; }
    throw new Error('expected an error with "' + part + '"');
  }

  // Freezing the documents proves that no operation changes one in place.
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); }
    return value;
  }
  const loop = (id, kids, props) => M.createLoop(Object.assign({ id, label: id, kids: kids || [] }, props));
  const docOf = (...loops) => freeze(loops.reduce((doc, l, i) => M.insert(doc, l, { x: i * 500, y: 0, open: false }), M.createDoc()));
  // Writes a loop with its content expanded, for example A(B C(D)). A star
  // marks a linked placement.
  const show = (doc, l) => {
    const body = M.bodyOf(doc, l);
    return (l.prefab ? '*' : '') + body.label + (body.kids.length ? '(' + body.kids.map(k => show(doc, k)).join(' ') + ')' : '');
  };
  const roots = doc => doc.roots.map(r => show(doc, r.loop)).join(' | ');

  test('nests loops at a position', () => {
    let doc = docOf(loop('A', [loop('B'), loop('C')]));
    doc = freeze(M.insert(doc, loop('X'), { parent: 'A', index: 1 }));
    doc = M.insert(doc, loop('Y'), { parent: 'X' });
    equal(roots(doc), 'A(B X(Y) C)');
  });

  test('reorders within a parent and recognizes a move without effect', () => {
    const doc = docOf(loop('A', [loop('B'), loop('C'), loop('D')]));
    equal(roots(M.move(doc, 'B', { parent: 'A', index: 2 })), 'A(C D B)');
    equal(roots(M.move(doc, 'D', { parent: 'A', index: 0 })), 'A(D B C)');
    ok(M.move(doc, 'C', { parent: 'A', index: 1 }) === doc);
  });

  test('moves loops in and out of the canvas with their content', () => {
    const doc = docOf(loop('A', [loop('B', [loop('C')])]), loop('D'));
    const out = freeze(M.move(doc, 'B', { x: 5, y: 6, open: false }));
    equal(roots(out), 'A | D | B(C)');
    equal([out.roots[2].x, out.roots[2].y], [5, 6]);
    equal(roots(M.move(out, 'A', { parent: 'C', index: 0 })), 'D | B(C(A))');
  });

  test('a line label moves with the loop before it, a lead stays inside', () => {
    const doc = docOf(loop('A', [loop('B', [loop('C')], { after: 'Walk', lead: 'Close in' })]), loop('D'));
    const moved = M.move(doc, 'B', { parent: 'D', index: 0 });
    equal([M.findLoop(moved, 'B').loop.after, M.findLoop(moved, 'B').loop.lead], ['Walk', 'Close in']);
  });

  test('a loop cannot move into itself', () => {
    const doc = docOf(loop('A', [loop('B', [loop('C')])]));
    ok(!M.canMove(doc, 'B', 'B') && !M.canMove(doc, 'B', 'C') && !M.canMove(doc, 'A', 'C'));
    ok(M.canMove(doc, 'C', 'A'));
  });

  function linked() {
    let doc = docOf(loop('A', [loop('B', [loop('C')], { after: 'Walk' })]), loop('D'));
    doc = freeze(M.createPrefab(doc, 'B'));
    const prefab = doc.prefabs[0].id;
    doc = freeze(M.insert(doc, Object.assign(M.createPlacement(prefab), { id: 'B2' }), { parent: 'D' }));
    return { doc, prefab };
  }

  test('saving a prefab turns the loop into its first placement', () => {
    const { doc, prefab } = linked();
    equal(roots(doc), 'A(*B(C)) | D(*B(C))');
    equal(M.findLoop(doc, 'B').loop, { id: 'B', prefab, after: 'Walk' });
    ok(!('after' in doc.prefabs[0]), 'the line after a placement is not part of the prefab');
  });

  test('an edit inside one placement reaches all of them', () => {
    let { doc, prefab } = linked();
    const chain = M.resolvePath(doc, ['D', 'B2', 'C']);
    doc = freeze(M.setBody(doc, M.bodyOf(doc, chain[2]).id, { label: 'C!' }));
    doc = freeze(M.insert(doc, loop('E'), { parent: M.bodyOf(doc, chain[1]).id }));
    doc = freeze(M.setBody(doc, prefab, { label: 'B!', color: 'red' }));
    equal(roots(doc), 'A(*B!(C! E)) | D(*B!(C! E))');
  });

  test('the line after a placement belongs to the placement', () => {
    const doc = M.setAfter(linked().doc, 'B2', 'Run');
    equal([M.findLoop(doc, 'B').loop.after, M.findLoop(doc, 'B2').loop.after], ['Walk', 'Run']);
  });

  test('making a placement independent unlinks only that one', () => {
    let { doc } = linked();
    doc = freeze(M.makeIndependent(doc, 'B'));
    equal(roots(doc), 'A(B(C)) | D(*B(C))');
    equal(M.findLoop(doc, 'B').loop.after, 'Walk');
    const kid = M.findLoop(doc, 'B').loop.kids[0];
    ok(kid.id !== 'C', 'copies need IDs of their own');
    equal(roots(M.setBody(doc, kid.id, { label: 'Z' })), 'A(B(Z)) | D(*B(C))');
  });

  test('making a placement independent keeps prefabs inside it linked', () => {
    let doc = docOf(loop('A', [loop('B')]));
    doc = M.createPrefab(doc, 'B');
    doc = freeze(M.createPrefab(doc, 'A'));
    equal(roots(doc), '*A(*B)');
    equal(roots(M.makeIndependent(doc, 'A')), 'A(*B)');
  });

  test('deleting a prefab keeps its placements, also inside other prefabs', () => {
    let { doc, prefab } = linked();
    doc = freeze(M.createPrefab(doc, 'D'));
    equal(roots(doc), 'A(*B(C)) | *D(*B(C))');
    doc = M.deletePrefab(doc, prefab);
    equal(roots(doc), 'A(B(C)) | *D(B(C))');
    equal(doc.prefabs.map(p => p.label), ['D']);
    ok(M.findLoop(doc, 'B').loop.kids[0].id !== M.findLoop(doc, 'B2').loop.kids[0].id);
  });

  test('a prefab cannot contain itself, directly or indirectly', () => {
    let { doc, prefab } = linked();
    ok(!M.canInsert(doc, M.createPlacement(prefab), prefab), 'directly');
    ok(!M.canInsert(doc, M.createPlacement(prefab), 'C'), 'in a sub-loop');
    ok(!M.canMove(doc, 'B2', 'C'), 'by moving a placement');
    ok(!M.canInsert(doc, loop('W', [M.createPlacement(prefab)]), 'C'), 'wrapped in a loop');
    doc = freeze(M.createPrefab(doc, 'D'));
    const outer = doc.prefabs[1].id;
    ok(!M.canInsert(doc, M.createPlacement(outer), 'C'), 'through another prefab');
    ok(M.canInsert(doc, M.createPlacement(prefab), outer), 'the other direction is fine');
  });

  test('usage counts every appearance on the canvas', () => {
    let { doc, prefab } = linked();
    doc = M.createPrefab(doc, 'D');
    const outer = doc.prefabs[1].id;
    doc = M.insert(doc, M.createPlacement(outer), { x: 0, y: 0 });
    const usage = M.prefabUsage(doc);
    equal(usage.get(prefab), { onCanvas: 3, within: [outer] });
    equal(usage.get(outer), { onCanvas: 2, within: [] });
  });

  test('undo and redo restore all placements together', () => {
    const { doc, prefab } = linked(), history = new M.History(doc);
    ok(!history.commit(doc), 'no step without a change');
    history.commit(M.setBody(doc, prefab, { label: 'New' }));
    history.commit(M.remove(history.doc, 'C'));
    equal(roots(history.doc), 'A(*New) | D(*New)');
    history.undo();
    history.undo();
    equal(roots(history.doc), 'A(*B(C)) | D(*B(C))');
    ok(history.doc === doc && !history.undo());
    history.redo();
    equal(roots(history.doc), 'A(*New(C)) | D(*New(C))');
    history.commit(M.remove(history.doc, 'A'));
    ok(!history.redo(), 'a new edit clears the redo steps');
  });

  test('a copy is fresh, placements in it stay linked', () => {
    const { doc, prefab } = linked();
    const clip = M.parseClip(JSON.stringify(M.copyLoop(doc, 'A')));
    const { doc: same, loop: copy } = M.unpackClip(doc, clip);
    ok(same === doc, 'the prefab is already there');
    ok(copy.id !== 'A' && copy.kids[0].id !== 'B');
    equal(copy.kids[0].prefab, prefab);
  });

  test('a clip brings its prefabs into another workspace', () => {
    const clip = M.copyLoop(M.createPrefab(linked().doc, 'D'), 'D');
    const { doc, loop: copy } = M.unpackClip(docOf(loop('Other')), clip);
    equal(roots(M.insert(doc, copy, { parent: 'Other' })), 'Other(*D(*B(C)))');
    equal(M.parseClip('some text'), null);
    equal(M.parseClip('{"format":"loop-tool-clip"}'), null);
  });

  test('saving and loading keeps everything', () => {
    const doc = M.exampleDoc(), text = M.serialize(doc, { x: 1, y: 2, z: 3 });
    const back = M.parse(text);
    equal(M.serialize(back.doc), M.serialize(doc));
    equal(back.view, { x: 1, y: 2, z: 3 });
    const data = JSON.parse(text);
    equal([data.format, data.version], ['loop-tool', 1]);
  });

  test('damaged and newer files are refused', () => {
    throws(() => M.parse('not json'), 'not a loop workspace');
    throws(() => M.parse('{}'), 'not a loop workspace');
    throws(() => M.parse('{"format":"loop-tool","version":2,"roots":[],"prefabs":[]}'), 'newer version');
    throws(() => M.parse('{"format":"loop-tool","version":1}'), 'no loops');
    throws(() => M.parse('{"format":"loop-tool","version":1,"roots":[{"loop":{"id":"a","prefab":"x"}}],"prefabs":[]}'), 'missing');
    throws(() => M.parse('{"format":"loop-tool","version":1,"roots":[],"prefabs":[{"id":"p","kids":[{"id":"a","prefab":"p"}]}]}'), 'contains itself');
  });

  test('gaps and duplicate IDs in a file are repaired', () => {
    const { doc } = M.parse('{"format":"loop-tool","version":1,"roots":[{"loop":{"id":"a","color":"nope","kids":[{"id":"a"}]}}],"prefabs":[]}');
    const root = doc.roots[0];
    equal([root.x, root.y, root.open, root.loop.color, root.loop.label], [0, 0, false, '', '']);
    ok(root.loop.kids[0].id !== 'a');
  });

  test('very deep nesting works in the model', () => {
    let doc = docOf(loop('n0'));
    for (let i = 1; i <= 300; i++) doc = M.insert(doc, loop('n' + i), { parent: 'n' + (i - 1) });
    equal(M.findLoop(M.setBody(doc, 'n300', { label: 'deep' }), 'n300').loop.label, 'deep');
    equal(M.serialize(M.parse(M.serialize(doc)).doc), M.serialize(doc));
  });

  const size = { w: 1000, h: 800 };
  const draw = (doc, view) => L.buildScene(doc, view || { x: 0, y: 0, z: 1 }, size, null);

  test('sub-loops on one rim do not overlap, for any number of them', () => {
    for (let count = 1; count <= 40; count++) {
      const kids = Array.from({ length: count }, (_, i) => loop('k' + i));
      [false, true].forEach(open => {
        const scene = draw(M.insert(M.createDoc(), loop('A', kids), { x: 0, y: 0, open }));
        const subs = scene.loops.filter(rec => rec.parent);
        equal(subs.length, count);
        subs.forEach((a, i) => subs.slice(i + 1).forEach(b => {
          ok(Math.hypot(a.C[0] - b.C[0], a.C[1] - b.C[1]) > a.r + b.r, count + ' sub-loops overlap');
        }));
      });
    }
  });

  test('the direction of travel flips on each level', () => {
    const scene = draw(docOf(loop('A', [loop('B', [loop('C')])])));
    equal(['A', 'A/B', 'A/B/C'].map(key => scene.byKey.get(key).rim.turn), [1, -1, 1]);
  });

  test('a circle has one line per sub-loop, an open loop one more', () => {
    const kids = () => [loop('B', [], { after: 'x' }), loop('C', [], { after: 'y' })];
    const lines = (open, lead) => draw(M.insert(M.createDoc(), loop('A', kids(), { lead }), { x: 0, y: 0, open }))
      .byKey.get('A').stretches.map(s => s.key + ':' + s.text);
    equal(lines(true, ''), ['lead:', 'after:x', 'after:y']);
    equal(lines(false, ''), ['after:x', 'after:y']);
    equal(lines(false, 'z'), ['after:x', 'after:y', 'lead:z'], 'the label of the first line stays visible');
  });

  test('a loop twenty levels deep is drawn where locate() says', () => {
    let doc = docOf(loop('n0'));
    const path = ['n0'];
    for (let i = 1; i <= 20; i++) { doc = M.insert(doc, loop('n' + i), { parent: path[i - 1] }); path.push('n' + i); }
    const spot = L.locate(doc, path), z = 200 / spot.r;
    const rec = draw(doc, { x: spot.x, y: spot.y, z }).byKey.get(path.join('/'));
    ok(rec, 'the loop is in the scene');
    ok(Math.hypot(rec.C[0] - 500, rec.C[1] - 400) < 1, 'the loop is in the middle');
    ok(rec.fill.every(p => Math.abs(p[0]) < 9000 && Math.abs(p[1]) < 9000), 'coordinates stay drawable');
  });

  test('prefabs nested in prefabs many times over stay cheap to draw', () => {
    let doc = docOf(loop('A', [loop('x')]));
    doc = M.createPrefab(doc, 'A');
    for (let i = 0; i < 12; i++) {
      const inner = doc.prefabs[i].id, outer = loop('P' + i, [0, 1, 2, 3].map(() => M.createPlacement(inner)));
      doc = M.createPrefab(M.insert(doc, outer, { x: 0, y: 0 }), outer.id);
    }
    ok(draw(doc).loops.length < 20000, 'too many loops: ' + draw(doc).loops.length);
  });

  const failed = results.filter(r => !r.ok);
  document.getElementById('summary').textContent = failed.length
    ? failed.length + ' of ' + results.length + ' tests failed' : 'All ' + results.length + ' tests passed';
  results.forEach(r => {
    const item = document.createElement('li');
    item.textContent = (r.ok ? 'OK: ' : 'FAILED: ') + r.name;
    if (!r.ok) { item.className = 'fail'; item.appendChild(document.createElement('pre')).textContent = r.error; }
    document.getElementById('results').appendChild(item);
  });
  window.testResult = { total: results.length, failed };
})();
