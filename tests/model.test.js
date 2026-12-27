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
  // marks a linked placement, - an inside loop, | the second half of a branch
  // and ~ an any-order loop.
  const show = (doc, l) => {
    const body = M.bodyOf(doc, l);
    return (l.fork ? '|' : '') + (l.inside ? '-' : '') + (l.prefab ? '*' : '') + (body.anyOrder ? '~' : '') + body.label + (body.kids.length ? '(' + body.kids.map(k => show(doc, k)).join(' ') + ')' : '');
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
    equal(M.findLoop(doc, 'B').loop, { id: 'B', prefab, after: 'Walk', inside: false, fork: false });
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
    // The example has a checkpoint on its own, which needs the current version.
    equal([data.format, data.version], ['loop-tool', 6]);
  });

  test('damaged and newer files are refused', () => {
    throws(() => M.parse('not json'), 'not a loop workspace');
    throws(() => M.parse('{}'), 'not a loop workspace');
    throws(() => M.parse('{"format":"loop-tool","version":10,"roots":[],"prefabs":[]}'), 'newer version');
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

  // Labels of the lines after each sub-loop.
  const afters = (doc, id) => M.findBody(doc, id).kids.map(k => k.label + ':' + k.after);
  const inner = { inside: true };
  const branch = () => docOf(loop('A', [
    loop('B', [], { after: 'b' }), loop('C', [], { after: 'c' }), loop('D', [], { after: 'd' })
  ]));

  test('loops keep or change their side', () => {
    const doc = docOf(loop('A', [loop('B'), loop('C', [], inner)]), loop('D'));
    equal(roots(doc), 'A(B -C) | D');
    equal(roots(M.flipSide(doc, 'B')), 'A(-B -C) | D');
    equal(roots(M.move(doc, 'C', { parent: 'D', index: 0 })), 'A(B) | D(-C)');
    equal(roots(M.move(doc, 'C', { parent: 'A', index: 1, inside: false })), 'A(B C) | D');
    ok(M.move(doc, 'C', { parent: 'A', index: 1, inside: true }) === doc);
    equal(roots(M.move(doc, 'C', { x: 0, y: 0 })), 'A(B) | D | C', 'a free-standing loop has no side');
  });

  test('pairing puts a loop on the free side of a point', () => {
    const doc = freeze(M.move(branch(), 'D', { parent: 'A', pair: 'B' }));
    equal(roots(doc), 'A(B |-D C)');
    equal(afters(doc, 'A'), ['B:b', 'D:d', 'C:c'], 'the line keeps its label');
    ok(M.move(doc, 'D', { parent: 'A', pair: 'B' }) === doc && M.move(doc, 'B', { parent: 'A', pair: 'D' }) === doc);
    throws(() => M.insert(doc, loop('X'), { parent: 'A', pair: 'D' }), 'no free side');
    equal(roots(M.insert(doc, loop('X'), { parent: 'A', index: 1 })), 'A(B |-D X C)', 'nothing goes between the halves');
    equal(roots(M.move(docOf(loop('A', [loop('B', [], inner), loop('C')])), 'C', { parent: 'A', pair: 'B' })), 'A(-B |C)');
  });

  test('a new half brings its label only to an unlabeled line', () => {
    const doc = docOf(loop('A', [loop('B')]), loop('C', [loop('X', [], { after: 'x' })]));
    equal(afters(M.move(doc, 'X', { parent: 'A', pair: 'B' }), 'A'), ['B:x', 'X:']);
  });

  test('breaking up a branch leaves the label with the half that stays', () => {
    const doc = freeze(M.move(branch(), 'D', { parent: 'A', pair: 'B' }));
    const second = M.move(doc, 'D', { parent: 'A', index: 0, inside: true });
    equal([roots(second), afters(second, 'A')], ['A(-D B C)', ['D:d', 'B:b', 'C:c']]);
    const first = M.move(doc, 'B', { x: 0, y: 0 });
    equal([roots(first), afters(first, 'A')], ['A(-D C) | B', ['D:b', 'C:c']]);
    equal(M.findLoop(first, 'B').loop.after, '');
    equal(roots(M.remove(doc, 'B')), 'A(-D C)');
    equal(roots(M.remove(M.remove(doc, 'D'), 'B')), 'A(C)');
  });

  test('joining with the next loop and splitting are exact opposites', () => {
    const doc = branch(), joined = freeze(M.pairWithNext(doc, 'B'));
    equal([roots(joined), afters(joined, 'A')], ['A(B |-C D)', ['B:c', 'C:b', 'D:d']]);
    const split = M.splitPair(joined, 'C');
    equal([roots(split), afters(split, 'A')], ['A(B -C D)', ['B:b', 'C:c', 'D:d']]);
    ok(!M.nextToPair(joined, 'B') && !M.nextToPair(joined, 'D') && !M.nextToPair(joined, 'A'));
    equal(roots(M.flipSide(joined, 'C')), 'A(-B |C D)', 'the halves trade sides');
  });

  test('half a branch is copied without the label of the branch', () => {
    const doc = M.pairWithNext(branch(), 'B');
    const copy = id => M.unpackClip(doc, M.parseClip(JSON.stringify(M.copyLoop(doc, id)))).loop;
    equal([copy('B').after, copy('C').after, copy('C').fork, copy('C').inside], ['', 'b', false, true]);
    const whole = copy('A');
    equal(whole.kids.map(k => k.fork), [false, true, false], 'a branch inside the copy stays one');
  });

  test('prefabs hold sides, branches and any order', () => {
    let doc = M.pairWithNext(docOf(loop('A', [loop('P', [loop('B'), loop('C'), loop('I', [], inner)]), loop('E')])), 'B');
    doc = freeze(M.createPrefab(M.setBody(doc, 'P', { anyOrder: true }), 'P'));
    const prefab = doc.prefabs[0].id, all = '*~P(B |-C -I)';
    doc = freeze(M.insert(doc, M.createPlacement(prefab), { parent: 'A', pair: 'E' }));
    equal(roots(doc), 'A(' + all + ' E |-' + all + ')');
    const second = M.findLoop(doc, 'A').loop.kids[2].id;
    equal(roots(M.makeIndependent(doc, second)), 'A(' + all + ' E |-~P(B |-C -I))');
    equal(roots(M.deletePrefab(doc, prefab)), 'A(~P(B |-C -I) E |-~P(B |-C -I))');
    equal(roots(M.setBody(doc, prefab, { anyOrder: false })), 'A(*P(B |-C -I) E |-*P(B |-C -I))');
    equal(roots(M.splitPair(doc, 'C')), 'A(*~P(B -C -I) E |-*~P(B -C -I))', 'splitting reaches all placements');
    equal(roots(M.createPrefab(M.pairWithNext(branch(), 'B'), 'C')), 'A(B |-*C D)', 'half a branch can be a prefab');
    ok(!M.canMove(doc, second, 'B'), 'pairing cannot make a prefab contain itself');
  });

  // An open line with a label on every stretch, a branch and an inside loop.
  const line = () => M.insert(M.createDoc(), loop('A', [
    loop('B', [], { after: 'b' }), loop('C', [], { inside: true, fork: true }), loop('D', [], { inside: true, after: 'last' })
  ], { lead: 'first' }), { x: 0, y: 0, open: true });
  const formOf = (doc, id) => M.findRoot(doc, id).open;
  const linesOf = (doc, id) => L.buildScene(doc, { x: 0, y: 0, z: 1 }, { w: 2000, h: 2000 }, null).byKey.get(id).stretches.map(s => s.text);

  test('a prefab made from an open line is placed as an open line', () => {
    const doc = M.createPrefab(line(), 'A'), prefab = doc.prefabs[0], copy = M.createPlacement(prefab.id);
    ok(prefab.open && formOf(doc, 'A'), 'the first placement stays open');
    ok(M.opensFree(doc, copy), 'a new placement is open');
    const placed = M.insert(doc, copy, { x: 500, y: 500, open: M.opensFree(doc, copy) });
    equal(linesOf(placed, copy.id), ['first', 'b', 'last']);
    equal(M.bodyOf(placed, copy).kids, line().roots[0].loop.kids, 'the same sub-loops on the same sides');
    ok(!M.createPrefab(docOf(loop('A')), 'A').prefabs[0].open, 'a circle stays a circle');
    ok(!M.createPrefab(docOf(loop('A', [loop('B')])), 'B').prefabs[0].open, 'so does a sub-loop');
  });

  test('an open prefab closes in a parent, and opens again with all labels', () => {
    const doc = M.insert(M.createPrefab(line(), 'A'), loop('P'), { x: 900, y: 0 }), id = doc.prefabs[0].id;
    const nested = M.move(doc, 'A', { parent: 'P', index: 0 }), A = M.findLoop(nested, 'A').loop;
    ok(M.findPrefab(nested, id).open && M.opensFree(nested, A), 'the prefab keeps its form');
    equal(L.buildScene(nested, { x: 900, y: 0, z: 2 }, { w: 2000, h: 2000 }, null).byKey.get('P/A').stretches.map(s => s.text), ['first', 'b', 'last']);
    const out = M.move(nested, 'A', { x: 0, y: 0, open: M.opensFree(nested, A) });
    equal([formOf(out, 'A'), linesOf(out, 'A')], [true, ['first', 'b', 'last']]);
    equal(M.copyLoop(nested, 'A').open, true, 'a copy of the nested placement is open on the canvas');
    ok(!M.opensFree(M.makeIndependent(nested, 'A'), M.findLoop(M.makeIndependent(nested, 'A'), 'A').loop), 'an unlinked sub-loop is an ordinary one');
  });

  test('a placement on the canvas has a form of its own', () => {
    const doc = M.createPrefab(line(), 'A'), id = doc.prefabs[0].id, closed = M.setRoot(doc, 'A', { open: false });
    ok(closed.prefabs[0].open && !M.copyLoop(closed, 'A').open, 'closing it leaves the prefab open');
    ok(formOf(M.setBody(doc, id, { open: false }), 'A'), 'closing the prefab leaves it open');
    [M.makeIndependent(doc, 'A'), M.deletePrefab(doc, id)].forEach(next => {
      ok(formOf(next, 'A') && !('open' in next.roots[0].loop));
      equal(linesOf(next, 'A'), ['first', 'b', 'last']);
    });
  });

  test('files and clips keep the form of prefabs, and older ones get it from a placement', () => {
    const doc = M.createPrefab(line(), 'A'), away = M.remove(doc, 'A');
    equal(M.parse(M.serialize(away)).doc, away);
    const clip = M.copyLoop(doc, 'A'), pasted = M.unpackClip(M.createDoc(), M.parseClip(JSON.stringify(clip)));
    ok(clip.open && pasted.doc.prefabs[0].open);
    const older = source => {
      const data = JSON.parse(M.serialize(source));
      data.prefabs.forEach(p => { delete p.open; });
      return M.parse(JSON.stringify(data)).doc.prefabs[0].open;
    };
    equal([older(doc), older(away), older(M.setRoot(doc, 'A', { open: false }))], [true, false, false]);
  });

  // Two circles, A(B C(X) D) and E(F), an open line O(G) and a prefab P(K L)
  // that is placed on the canvas and in E.
  const several = () => {
    let doc = docOf(loop('A', [loop('B', [], { after: 'b' }), loop('C', [loop('X')], { after: 'c' }), loop('D', [], inner)]), loop('E', [loop('F')]), loop('P', [loop('K'), loop('L')]));
    doc = M.insert(doc, loop('O', [loop('G')]), { x: 0, y: 900, open: true });
    doc = M.createPrefab(doc, 'P');
    return M.insert(doc, Object.assign(M.createPlacement(doc.prefabs[0].id), { id: 'P2' }), { parent: 'E' });
  };
  const top = (doc, ...paths) => M.topLoops(doc, paths.map(path => path.split('/')));
  const kidsOf = (doc, id) => M.findBody(doc, id).kids.map(k => k.id + (k.inside ? '-' : '') + (k.fork ? '|' : '') + (k.after ? ':' + k.after : '')).join(' ');

  test('a group leaves out sub-loops of selected loops and follows the drawing', () => {
    const doc = several(), ids = (...paths) => top(doc, ...paths).map(path => path.join('/'));
    equal(ids('E/F', 'A/D', 'A/C/X', 'A/C', 'A/B'), ['A/B', 'A/C', 'A/D', 'E/F']);
    equal(ids('A/C/X', 'A'), ['A']);
    equal(ids('E/P2/K', 'P/K'), ['E/P2/K'], 'the same loop in two placements counts once');
    equal(ids('P', 'P/K', 'E/P2/K'), ['E/P2/K', 'P'], 'a loop in another placement does not come along');
  });

  test('a group moves together, in order and to either side', () => {
    const doc = several(), ids = ['B', 'D'];
    const next = M.moveGroup(doc, ids, { parent: 'E', index: 1 });
    equal([kidsOf(next, 'A'), kidsOf(next, 'E')], ['C:c', 'F B:b D- P2']);
    equal(kidsOf(M.moveGroup(doc, ids, { parent: 'E', index: 0, flip: true }), 'E'), 'B-:b D F P2');
    equal(kidsOf(M.moveGroup(doc, ids, { parent: 'A', index: 0 }), 'A'), 'B:b D- C:c', 'within one parent');
    ok(M.moveGroup(doc, ['B', 'C'], { parent: 'A', index: 0 }) === doc, 'a move without effect is recognized');
    equal(kidsOf(M.moveGroup(doc, ['B', 'E', 'O'], { parent: 'C', index: 1 }), 'C'), 'X B:b E O', 'loops from everywhere');
  });

  test('a group keeps its distances on the canvas', () => {
    const doc = several(), at = (x, y, open) => ({ x, y, open }), spots = new Map([['A', at(10, 20, false)], ['O', at(10, 920, true)], ['F', at(400, 20, false)]]);
    const next = M.moveGroup(doc, ['A', 'F', 'O'], { spots });
    equal(['A', 'F', 'O'].map(id => [M.findRoot(next, id).x, M.findRoot(next, id).y, M.findRoot(next, id).open]), [[10, 20, false], [400, 20, false], [10, 920, true]]);
    equal(kidsOf(next, 'E'), 'P2');
    ok(M.moveGroup(next, ['A', 'F', 'O'], { spots }) === next);
  });

  test('a branch stays one in a group, half of it does not', () => {
    const doc = M.pairWithNext(several(), 'B'), both = M.moveGroup(doc, ['B', 'C'], { parent: 'E', index: 0 });
    equal([kidsOf(doc, 'A'), kidsOf(both, 'A'), kidsOf(both, 'E')], ['B:c C-|:b D-', 'D-', 'B:c C-|:b F P2']);
    equal(kidsOf(M.moveGroup(doc, ['B', 'D'], { parent: 'E', index: 0 }), 'E'), 'B D- F P2');
    equal(kidsOf(M.moveGroup(doc, ['B', 'D'], { parent: 'E', index: 0 }), 'A'), 'C-:c', 'the label stays at the point');
  });

  test('one loop that cannot go somewhere stops the whole group', () => {
    const doc = several();
    ok(!M.canMoveGroup(doc, ['F', 'A'], 'C') && M.canMoveGroup(doc, ['F', 'B'], 'C'), 'not into itself');
    ok(!M.canMoveGroup(doc, ['B', 'P2'], 'K') && M.canMoveGroup(doc, ['B', 'D'], 'K'), 'nor a prefab into itself');
  });

  test('copies of a group keep order, branches, forms and distances', () => {
    const doc = M.pairWithNext(several(), 'B'), clip = M.copyGroup(doc, ['B', 'C', 'P2', 'O', 'A']);
    const read = M.parseClip(JSON.stringify(clip)), { doc: other, items } = M.unpackClip(M.createDoc(), read);
    equal(items.map(i => M.bodyOf(other, i.loop).label), ['B', 'C', 'P', 'O', 'A']);
    equal(items.map(i => [i.open, i.x, i.y]), [[false, undefined, undefined], [false, undefined, undefined], [false, undefined, undefined], [true, 0, 900], [false, 0, 0]]);
    ok(items[1].loop.fork && items[1].loop.inside && other.prefabs.length === 1);
    ok(items.every(i => !M.findLoop(doc, i.loop.id)), 'copies get new IDs');
    equal([M.copyGroup(doc, ['D']).version, clip.version], [2, 3], 'single loops can be pasted into older copies of the app');
    equal([M.parseClip(JSON.stringify(Object.assign({}, clip, { loops: [] }))), M.parseClip(JSON.stringify(Object.assign({}, clip, { loops: 1 })))], [null, null]);
  });

  test('removing a group keeps what is not in it', () => {
    const doc = several(), next = M.removeGroup(doc, ['B', 'D', 'O']);
    equal([kidsOf(next, 'A'), next.roots.length], ['C:c', 3]);
    equal(kidsOf(M.removeGroup(doc, ['K']), doc.prefabs[0].id), 'L', 'in a prefab, for all placements');
  });

  test('a marquee or lasso catches what is completely inside', () => {
    const circle = { C: [100, 100], r: 20 }, flat = { flat: true, C: [100, 100], rim: { L: 100, at: q => ({ p: [50 + q, 100] }) } };
    const box = (l, t, r, b) => [[l, t], [r, t], [r, b], [l, b]];
    equal([box(70, 70, 130, 130), box(90, 70, 130, 130), box(95, 95, 105, 105), box(300, 70, 400, 130), box(130, 130, 70, 70)].map(shape => L.encloses(shape, circle)), [true, false, false, false, true]);
    equal([box(40, 90, 160, 110), box(60, 90, 160, 110), box(60, 90, 90, 110)].map(shape => L.encloses(shape, flat)), [true, false, false]);
    // A C-shaped lasso around the circle, and one that cuts across the line.
    const bent = [[60, 60], [140, 60], [140, 75], [75, 75], [75, 125], [140, 125], [140, 140], [60, 140]];
    ok(!L.encloses(bent, circle) && !L.encloses([[40, 90], [95, 90], [100, 105], [105, 90], [160, 90], [160, 120], [40, 120]], flat));
  });

  test('undo restores a branch and its label', () => {
    const history = new M.History(branch());
    history.commit(M.pairWithNext(history.doc, 'B'));
    history.commit(M.remove(history.doc, 'B'));
    history.commit(M.setBody(history.doc, 'A', { anyOrder: true }));
    equal(roots(history.doc), '~A(-C D)');
    history.undo(); history.undo();
    equal([roots(history.doc), afters(history.doc, 'A')], ['A(B |-C D)', ['B:c', 'C:b', 'D:d']]);
    history.undo();
    equal(roots(history.doc), 'A(B C D)');
  });

  test('saving and loading keeps sides, branches, any order, checkpoints and exits', () => {
    const doc = M.levelDoc(), back = M.parse(M.serialize(doc)).doc;
    equal(M.serialize(back), M.serialize(doc));
    equal(roots(back), 'Level 1-1(Start ~Run(Enemy(Stomp |-Jump over) -Coins Obstacle(Time the jump)) Midway(Fall in a pit(Lose a life Back to start)) Goal Castle gate Bonus room Clear)');
  });

  test('files and clips of version 1 open with loops outside and in order', () => {
    const { doc, view } = M.parse(JSON.stringify({
      format: 'loop-tool', version: 1, view: { x: 1, y: 2, z: 3 },
      roots: [{ x: 5, y: 6, open: true, loop: { id: 'A', label: 'A', color: 'red', lead: 'go', after: '', kids: [
        { id: 'B', label: 'B', color: '', lead: '', kids: [], after: 'b' }, { id: 'C', prefab: 'P', after: 'c' }] } }],
      prefabs: [{ id: 'P', label: 'P', color: '', lead: '', kids: [{ id: 'D', label: 'D', color: '', lead: '', kids: [], after: '' }] }]
    }));
    equal(roots(doc), 'A(B *P(D))');
    equal([doc.roots[0].x, doc.roots[0].open, doc.roots[0].loop.lead, view.z], [5, true, 'go', 3]);
    equal(M.findLoop(doc, 'C').loop, { id: 'C', prefab: 'P', after: 'c', inside: false, fork: false });
    equal(JSON.parse(M.serialize(doc)).version, 2);
    ok(M.parseClip('{"format":"loop-tool-clip","version":1,"open":false,"loop":{"id":"x","label":"X","kids":[]},"prefabs":[]}'));
  });

  test('impossible branches in a file become single loops', () => {
    const kid = (id, inside, fork) => ({ id, label: id, inside, fork });
    const { doc } = M.parse(JSON.stringify({ format: 'loop-tool', version: 2, prefabs: [], roots: [{ loop: { id: 'A', label: 'A', kids: [
      kid('a', false, true), kid('b', false, true), kid('c', true, true), kid('d', false, true)] } }] }));
    equal(roots(doc), 'A(a b |-c d)');
  });

  const size = { w: 1000, h: 800 };
  const draw = (doc, view) => L.buildScene(doc, view || { x: 0, y: 0, z: 1 }, size, null);

  test('sub-loops on one rim do not overlap, for any number of them', () => {
    for (let count = 1; count <= 40; count++) {
      const kids = Array.from({ length: count }, (_, i) => loop('k' + i));
      [[false, false], [true, false], [false, true], [true, true]].forEach(([open, anyOrder]) => {
        // A line grows with its loops, so it is drawn on a canvas wide enough
        // for all of them.
        const doc = M.insert(M.createDoc(), loop('A', kids, { anyOrder }), { x: 0, y: 0, open });
        const wide = open ? L.lineSpan(doc, doc.roots[0].loop) * L.LINE_SCALE + 400 : size.w;
        const scene = L.buildScene(doc, { x: open ? wide / 2 - L.LINE / 2 - 200 : 0, y: 0, z: 1 }, { w: wide, h: size.h }, null);
        const subs = scene.loops.filter(rec => rec.parent);
        equal(subs.length, count);
        subs.forEach((a, i) => subs.slice(i + 1).forEach(b => {
          ok(Math.hypot(a.C[0] - b.C[0], a.C[1] - b.C[1]) > a.r + b.r, count + ' sub-loops overlap');
        }));
      });
    }
  });

  test('inside loops stay apart from each other, the rim and the name', () => {
    for (let count = 1; count <= 40; count++) {
      // Sub-loops outside and inside of the inside loops are the hardest case.
      const kids = anyOrder => Array.from({ length: count }, (_, i) =>
        loop('k' + i, [loop('s' + i), loop('t' + i), loop('u' + i, [], inner)], { inside: true, anyOrder }));
      [[false, false], [true, false], [false, true], [true, true]].forEach(([outer, nested]) => {
        const what = count + (outer ? ' on a ring' : '') + (nested ? ' that are rings' : '') + ': ';
        const scene = draw(docOf(loop('A', [loop('P', kids(nested), { anyOrder: outer })])), { x: 0, y: -200, z: 6 }), P = scene.byKey.get('A/P');
        const reach = scene.loops.filter(rec => rec.path.length > 2);
        ok(reach.length >= count, what + 'the loops are drawn');
        reach.forEach((a, i) => {
          const far = Math.hypot(a.C[0] - P.C[0], a.C[1] - P.C[1]);
          ok(far + a.r < P.r, what + 'a loop crosses the rim');
          ok(far - a.r > P.clear - 0.01, what + 'a loop covers the name');
          reach.slice(i + 1).forEach(b => {
            const related = a.parent === b || b.parent === a, gap = Math.hypot(a.C[0] - b.C[0], a.C[1] - b.C[1]);
            ok(gap > a.r + b.r || (related && gap < Math.abs(a.r - b.r)), what + 'loops overlap');
          });
        });
      });
    }
  });

  test('both halves of a branch share a point, before one line', () => {
    const doc = M.pairWithNext(branch(), 'B'), rec = draw(doc).byKey.get('A');
    const [b, c] = ['A/B', 'A/C'].map(key => draw(doc).byKey.get(key));
    equal(rec.stretches.map(s => s.text), ['c', 'd']);
    equal(rec.forks.length, 1);
    ok(Math.hypot(b.C[0] - rec.C[0], b.C[1] - rec.C[1]) > rec.r && Math.hypot(c.C[0] - rec.C[0], c.C[1] - rec.C[1]) < rec.r);
    const p = rec.forks[0].p, cross = (b.C[0] - p[0]) * (c.C[1] - p[1]) - (b.C[1] - p[1]) * (c.C[0] - p[0]);
    ok(Math.abs(cross) < 1e-6, 'the centers and the branch point are in one line');
  });

  test('an any-order loop hides the labels on its ring, which come back', () => {
    const doc = branch(), loose = M.setBody(doc, 'A', { anyOrder: true }), rec = draw(loose).byKey.get('A');
    equal([rec.stretches.length, rec.arrows.length, rec.ringArrows.length], [0, 0, 3], 'the arrows are on the ring');
    ok(!M.hasLine(loose, ['A', 'B'], 'after') && M.hasLine(doc, ['A', 'B'], 'after'));
    equal(draw(M.setBody(loose, 'A', { anyOrder: false })).byKey.get('A').stretches.map(s => s.text), ['b', 'c', 'd']);
    // The first and the last line of an open loop are not a matter of order.
    const open = M.setBody(M.setRoot(loose, 'A', { open: true }), 'A', { lead: 'in' });
    equal(draw(open).byKey.get('A').stretches.map(s => s.text), ['in', 'd']);
    ok(M.hasLine(open, ['A'], 'lead') && M.hasLine(open, ['A', 'D'], 'after') && !M.hasLine(open, ['A', 'B'], 'after'));
  });

  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const within = (pts, p) => {
    let is = false;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1])) is = !is;
    });
    return is;
  };
  // A parent with a loop outside, one inside, a branch and a nested ring, as a
  // circle and one level down.
  const mixed = () => {
    const kids = t => [loop(t + 'out'), loop(t + 'in', [], inner), loop(t + 'a'), loop(t + 'b', [], { inside: true, fork: true }),
      loop(t + 'ring', [loop(t + 'r1'), loop(t + 'r2')], { anyOrder: true })];
    return docOf(loop('A', kids('').concat(loop('S', kids('S')))));
  };

  test('the color of a loop reaches its line and stops there', () => {
    const check = scene => ['A', 'A/S'].forEach(key => {
      const rec = scene.byKey.get(key);
      rec.subs.forEach(sub => {
        // In a branch, the outside loop bounds the area. A ring closes it at an
        // inside loop.
        if (sub.loop.fork || (rec.ring && sub.loop.inside)) return;
        const way = [rec.C[0] - sub.C[0], rec.C[1] - sub.C[1]], size = Math.hypot(...way), toward = [way[0] / size, way[1] / size];
        // The first piece is the line from the parent's rim to the crossing.
        const foot = sub.strokes[0], p = foot[Math.floor(foot.length / 2)], step = k => [p[0] + toward[0] * k, p[1] + toward[1] * k];
        ok(within(rec.fill, step(1)) && !within(rec.fill, step(-1)), key + ' ' + sub.body.label + ': the area does not end at the line');
      });
    });
    const ring = M.setBody(M.setBody(mixed(), 'A', { anyOrder: true }), 'S', { anyOrder: true });
    [mixed(), ring].forEach(doc => check(draw(doc, { x: 0, y: 0, z: 2 })));
  });

  test('a ring is closed, and the line of each sub-loop leaves and rejoins it', () => {
    for (let count = 1; count <= 30; count++) {
      const kids = Array.from({ length: count }, (_, i) => (i % 4 === 2 ? loop('k' + i, [], inner) : loop('k' + i)));
      const scene = draw(docOf(loop('A', [loop('R', kids, { anyOrder: true })])), { x: 0, y: -200, z: 6 }), R = scene.byKey.get('A/R');
      const what = count + ' sub-loops: ';
      equal(R.ringLine.length, 1, what + 'the ring has no gap');
      const line = R.ringLine[0], on = p => Math.abs(far(p, R.C) - R.r) < 0.01;
      ok(far(line[0], line[line.length - 1]) < 1e-6 && line.every(on), what + 'a full circle');
      equal(R.ringArrows.length, count + 1, what + 'an arrow at each sub-loop and one at the bottom');
      const places = R.subs.map(sub => {
        const way = sub.strokes, last = way[way.length - 1], ends = [way[0][0], last[last.length - 1]];
        ok(ends.every(on), what + 'a line does not meet the ring');
        ok(Math.abs(far(sub.C, R.C) - R.r) > sub.r * 1.3, what + 'a sub-loop covers the ring');
        // Angles along the ring, measured from the sub-loop.
        const at = p => {
          const a = [p[0] - R.C[0], p[1] - R.C[1]], b = [sub.C[0] - R.C[0], sub.C[1] - R.C[1]];
          return R.rim.turn * Math.atan2(b[0] * a[1] - b[1] * a[0], b[0] * a[0] + b[1] * a[1]);
        };
        ok(at(ends[0]) < 0 && at(ends[1]) > 0, what + 'a line does not continue in the direction of the ring');
        return at(ends[1]) - at(ends[0]);
      });
      ok(places.reduce((a, b) => a + b, 0) < 2 * Math.PI * 0.75, what + 'no part of the ring is left free');
    }
  });

  test('the line into a sub-loop has a gap where the way out crosses it', () => {
    // The view is on the sub-loop, so that it is on screen at every zoom.
    const spot = L.locate(mixed(), ['A', 'out']), at = z => draw(mixed(), { x: spot.x, y: spot.y, z }).byKey.get('A/out');
    const gap = rec => far(rec.strokes[0][rec.strokes[0].length - 1], rec.strokes[1][0]);
    ok(gap(at(2)) > 4 && gap(at(2)) < 20, 'gap of ' + gap(at(2)));
    ok(gap(at(20)) < 20, 'the gap does not grow with the zoom');
    ok(gap(at(0.2)) < 1e-6, 'a tiny loop has no gap');
    const crossed = draw(mixed(), { x: 0, y: 0, z: 2 }).loops.filter(rec => rec.strokes.length > 1 && gap(rec) > 1);
    ok(crossed.length >= 8, 'at every level, outside and inside: ' + crossed.length);
  });

  test('the lower line ends parallel to the upper one, at an even distance', () => {
    const scene = draw(M.setBody(mixed(), 'S', { anyOrder: true }), { x: 0, y: 0, z: 1.5 });
    let ends = 0;
    scene.loops.filter(rec => rec.tips.length).forEach(rec => {
      const width = L.lineWidth(rec.r), out = rec.strokes[rec.strokes.length - 1];
      // The distance from a point to the upper line.
      const reach = p => Math.min(...out.slice(1).map((b, i) => {
        const a = out[i], d = [b[0] - a[0], b[1] - a[1]], t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]);
        const k = Math.max(0, Math.min(1, t));
        return far(p, [a[0] + d[0] * k, a[1] + d[1] * k]);
      }));
      rec.tips.forEach(tip => [tip[1], tip[2]].forEach(p => {
        const gap = reach(p) - width / 2;
        ok(Math.abs(gap - 0.8 * width) < 0.35, rec.key + ': a gap of ' + gap.toFixed(2) + ' at a line width of ' + width.toFixed(2));
        ends++;
      }));
    });
    ok(ends >= 12, ends + ' corners');
  });

  test('an exit keeps clear of a loop right after its checkpoint', () => {
    let doc = M.insert(M.startDoc(), M.createLoop({ id: 'main', label: 'Main' }), { x: 0, y: -900, open: true });
    doc = M.insert(doc, M.createCheckpoint({ id: 'p' }), { parent: 'main' });
    doc = M.insert(doc, M.createLoop({ id: 'b', label: 'B', inside: true }), { parent: 'main' });
    doc = M.insert(M.insert(doc, M.createLoop({ id: 'bs', label: 'S' }), { parent: 'b' }), M.createLoop({ id: 'c', label: 'C', inside: true }), { parent: 'main' });
    doc = M.insert(doc, M.createLoop({ id: 'x', label: 'X' }), { parent: 'p' });
    const scene = draw(doc, { x: 0, y: -900, z: 0.6 }), x = scene.byKey.get('main/p/x').strokes.flat();
    ['main/b', 'main/b/bs', 'main/c'].forEach(key => {
      const rec = scene.byKey.get(key), near = Math.min(...x.map(q => far(q, rec.C)));
      ok(near > rec.r, 'X passes ' + key + ' ' + (near - rec.r).toFixed(1) + ' px outside its rim');
    });
  });

  test('where an exit passes over a line, the gap ends run parallel to the exit', () => {
    // An exit off a sub-loop turns down across the line that holds the
    // sub-loop, and passes over it.
    const dot = Object.assign(M.createCheckpoint({ id: 'c', label: 'c' }), { kids: [loop('X', [loop('y')])] });
    const doc = M.setDirection(freeze(M.insert(M.createDoc(), loop('A', [loop('S', [loop('a'), dot, loop('b')])]), { x: 0, y: 0, open: true })), 'X', 'down');
    const scene = draw(doc), x = scene.byKey.get('A/S/c/X');
    const crossed = scene.loops.filter(rec => rec.tipPaints);
    ok(crossed.length >= 1, crossed.length + ' lines crossed by X');
    const exitPts = x.strokes.flat(), nearest = p => exitPts.reduce((best, q, i) => (i && far(p, q) < far(p, exitPts[best]) ? i : best), 1);
    crossed.forEach(rec => {
      // The first tips are those at the loop's own foot.
      const cut = rec.tips.slice(rec.under ? L.passUnder(rec.under, L.lineWidth(rec.r) / 2).tips.length : 0);
      ok(cut.length >= 1, rec.key + ' has slanted ends');
      cut.forEach(tip => {
        const i = nearest(tip[1]), a = exitPts[i - 1], c = exitPts[i], u = [c[0] - a[0], c[1] - a[1]], e = [tip[2][0] - tip[1][0], tip[2][1] - tip[1][1]];
        const sine = Math.abs(u[0] * e[1] - u[1] * e[0]) / Math.hypot(...u) / Math.hypot(...e);
        ok(sine < 0.2, 'an end at ' + (Math.asin(sine) * 180 / Math.PI).toFixed(1) + ' degrees to the exit');
      });
    });
  });

  test('lines continue without corners', () => {
    const scene = draw(M.setBody(mixed(), 'A', { anyOrder: true }), { x: 0, y: 0, z: 2 });
    const turn = (a, b, c, d) => {
      const x = [b[0] - a[0], b[1] - a[1]], y = [d[0] - c[0], d[1] - c[1]];
      return Math.abs(Math.atan2(x[0] * y[1] - x[1] * y[0], x[0] * y[0] + x[1] * y[1]));
    };
    let joints = 0;
    // Tiny loops are drawn with few points and would look like polygons here.
    const pieces = [].concat(...scene.loops.filter(rec => rec.r > 20).map(rec => rec.strokes)).filter(pts => pts.length > 1);
    pieces.forEach(pts => {
      for (let i = 2; i < pts.length; i++) ok(turn(pts[i - 2], pts[i - 1], pts[i - 1], pts[i]) < 0.5, 'a corner inside a line');
      pieces.forEach(next => {
        // The end of one piece is the start of the next one. At a branch,
        // several pieces leave in the same direction.
        if (next === pts || far(pts[pts.length - 1], next[0]) > 1e-6) return;
        const angle = turn(pts[pts.length - 2], pts[pts.length - 1], next[0], next[1]);
        ok(angle < 0.2, 'a corner of ' + angle.toFixed(2) + ' between two lines');
        joints++;
      });
    });
    ok(joints >= 10, joints + ' joints');
    // The lines at a ring meet it in the middle of the circle, so its direction
    // there is compared instead.
    scene.loops.filter(rec => rec.parent && rec.parent.ring && rec.r > 20).forEach(rec => {
      const { C, rim } = rec.parent, last = rec.strokes[rec.strokes.length - 1];
      [[rec.strokes[0][0], rec.strokes[0][1]], [last[last.length - 2], last[last.length - 1]]].forEach(([a, b], i) => {
        const o = i ? b : a, along = [-rim.turn * (o[1] - C[1]), rim.turn * (o[0] - C[0])];
        ok(turn(a, b, [0, 0], along) < 0.2, 'a corner between a line and the ring');
      });
    });
  });

  test('locate() agrees with the drawing for inside loops and branches', () => {
    [M.levelDoc(), mixed(), M.setBody(mixed(), 'A', { anyOrder: true })].forEach(doc => draw(doc).loops.forEach(rec => {
      const spot = L.locate(doc, rec.path);
      ok(Math.hypot(spot.x + 500 - rec.C[0], spot.y + 400 - rec.C[1]) < 1e-6 && Math.abs(spot.r - rec.r) < 1e-6, rec.body.label);
    }));
  });

  test('the direction of travel flips on each level outside, and stays inside', () => {
    const scene = draw(docOf(loop('A', [loop('B', [loop('C')])])));
    equal(['A', 'A/B', 'A/B/C'].map(key => scene.byKey.get(key).rim.turn), [1, -1, 1]);
    const nested = draw(docOf(loop('A', [loop('B', [loop('C')], inner)])));
    equal(['A', 'A/B', 'A/B/C'].map(key => nested.byKey.get(key).rim.turn), [1, 1, -1]);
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

  test('a line label is carried by the rim of the loop that holds it', () => {
    equal(M.holderOf(['A', 'B'], 'after'), ['A']);
    equal(M.holderOf(['A', 'B'], 'lead'), ['A', 'B']);
    // Every stretch that the drawing offers for a click lies on the rim of the
    // loop that holds its label, which a click on it selects.
    const kids = () => [loop('B', [loop('x'), loop('y')], { lead: 'in' }), loop('C', [], { after: 'c' }), loop('D', [], { inside: true })];
    [true, false].forEach(open => {
      const scene = draw(M.insert(M.createDoc(), loop('A', kids(), { lead: 'start' }), { x: 0, y: 0, open }), { x: 0, y: 0, z: 2 });
      const all = scene.loops.flatMap(rec => rec.stretches.map(s => [rec, s]));
      ok(all.length > 4, 'too few stretches: ' + all.length);
      all.forEach(([rec, s]) => equal(M.holderOf(s.path, s.key), rec.path, s.id));
    });
  });

  test('clicks are measured against the drawn line and the rim', () => {
    const scene = draw(M.insert(M.createDoc(), loop('A', [loop('B'), loop('C', [], { inside: true })]), { x: 0, y: 0, open: true }), { x: 0, y: 0, z: 2 });
    scene.loops.forEach(rec => rec.strokes.forEach(pts => pts.forEach(p => ok(L.distanceToLine(rec, p) < 1e-6, 'a point of the line of ' + rec.key + ' is off it'))));
    const line = scene.byKey.get('A'), sub = scene.byKey.get('A/B'), start = line.rim.at(0).p, end = line.rim.at(line.rim.L).p;
    equal(L.distanceToRim(line, [start[0] + 10, start[1] + 5]), 5);
    equal(L.distanceToRim(line, [end[0] + 10, end[1]]), Infinity, 'past the end of an open line');
    ok(Math.abs(L.distanceToRim(sub, sub.C) - sub.r) < 1e-6, 'the center of a circle is its radius away from the rim');
    ok(L.distanceToLine(sub, sub.C) > sub.r / 2, 'the center of a circle is far from its line');
  });

  // ----------------------------------------------------------- checkpoints

  const point = (id, props) => M.createCheckpoint(Object.assign({ id, label: id }, props));
  const kinds = (doc, id) => M.bodyOf(doc, M.findLoop(doc, id).loop).kids.map(k => (k.checkpoint ? '.' : '') + M.bodyOf(doc, k).label).join(' ');

  test('checkpoints sit on a line and never inside or in a branch', () => {
    let doc = docOf(loop('A', [loop('B'), loop('C', [], { inside: true })]));
    doc = M.insert(doc, point('s'), { parent: 'A', index: 0, inside: true });
    doc = M.insert(doc, point('e'), { parent: 'A' });
    equal(kinds(doc, 'A'), '.s B C .e');
    ok(!M.findLoop(doc, 's').loop.inside, 'a checkpoint is on the line itself');
    throws(() => M.insert(doc, Object.assign(point('x'), { kids: [loop('y')] }), { x: 0, y: 0 }), 'with exits only goes on a line');
    throws(() => M.insert(doc, point('x'), { parent: 'A', pair: 'B' }), 'branch');
    throws(() => M.insert(doc, loop('x'), { parent: 'A', pair: 's' }), 'branch');
    ok(!M.canInsert(doc, point('x'), 's'), 'no checkpoint goes into a checkpoint');
    ok(!M.canMove(doc, 'e', 's'));
    ok(!M.findLoop(M.flipSide(doc, 's'), 's').loop.inside, 'it has no other side');
    equal(M.nextToPair(doc, 's'), undefined);
    equal(M.nextToPair(M.insert(doc, loop('D'), { parent: 'A' }), 'e'), undefined);
    ok(M.createPrefab(doc, 's') === doc, 'a checkpoint is no prefab');
  });

  test('checkpoints move, keep their labels and are removed like loops', () => {
    let doc = docOf(loop('A', [loop('B'), point('p', { after: 'onward' })]), loop('Z'));
    doc = M.move(doc, 'p', { parent: 'A', index: 0 });
    equal(kinds(doc, 'A'), '.p B');
    equal(M.findLoop(doc, 'p').loop.after, 'onward');
    ok(M.hasLine(doc, ['A', 'p'], 'after'), 'the line after a checkpoint can be labeled');
    doc = M.move(doc, 'p', { parent: 'Z' });
    equal([kinds(doc, 'A'), kinds(doc, 'Z')], ['B', '.p']);
    doc = M.moveGroup(doc, M.topLoops(doc, [['A', 'B'], ['Z', 'p']]).map(path => path[path.length - 1]), { parent: 'Z', index: 0, flip: true });
    equal(kinds(doc, 'Z'), 'B .p');
    ok(M.findLoop(doc, 'B').loop.inside && !M.findLoop(doc, 'p').loop.inside, 'a group flips its loops, never a checkpoint');
    equal(kinds(M.remove(doc, 'p'), 'Z'), 'B');
  });

  test('checkpoints are copied, saved and loaded, also inside prefabs', () => {
    let doc = docOf(loop('A', [loop('B', [point('q', { color: 'red' })]), point('p', { after: 'x' })]));
    doc = M.createPrefab(doc, 'B');
    const one = M.copyLoop(doc, 'p'), group = M.copyGroup(doc, ['B', 'p']);
    equal([one.version, group.version, M.copyGroup(docOf(loop('X')), ['X']).version], [4, 5, 2]);
    const read = M.parseClip(JSON.stringify(one)), { loop: copy } = M.unpackClip(doc, read);
    ok(copy.checkpoint && copy.id !== 'p' && copy.after === 'x');
    const items = M.unpackClip(doc, M.parseClip(JSON.stringify(group))).items;
    equal(items.map(i => !!i.loop.checkpoint), [false, true]);
    const text = M.serialize(doc), back = M.parse(text).doc;
    equal(JSON.parse(text).version, 3);
    equal(M.serialize(back), text);
    const inPrefab = back.prefabs[0].kids[0];
    ok(inPrefab.checkpoint && inPrefab.color === 'red', 'a checkpoint inside a prefab');
    equal(JSON.parse(M.serialize(docOf(loop('X')))).version, 2, 'files without checkpoints still open in older copies');
  });

  test('files are read with care for checkpoints', () => {
    const file = kids => JSON.stringify({ format: 'loop-tool', version: 3, prefabs: [], roots: [{ loop: { id: 'A', label: 'A', kids } }] });
    let { doc } = M.parse(file([{ id: 'p', checkpoint: true, label: 'P', inside: true, anyOrder: true, lead: 'l', kids: [{ id: 'k' }] }, { id: 'b', fork: true, inside: true }]));
    const [p, b] = doc.roots[0].loop.kids;
    equal([p.checkpoint, p.inside, p.anyOrder, p.lead, p.kids.map(k => k.id)], [true, false, false, '', ['k']]);
    ok(!b.fork, 'a loop after a checkpoint is no half of a branch');
    doc = M.parse(JSON.stringify({ format: 'loop-tool', version: 3, prefabs: [], roots: [{ loop: { id: 'p', checkpoint: true, kids: [{ id: 'k' }] } }] })).doc;
    ok(!M.isCheckpoint(doc.roots[0].loop), 'a checkpoint with exits on its own becomes a loop');
    // Version 2 files and clips have no checkpoints and still open.
    ok(M.parse(JSON.stringify({ format: 'loop-tool', version: 2, prefabs: [], roots: [{ loop: { id: 'A', kids: [{ id: 'B' }] } }] })).doc);
    ok(M.parseClip('{"format":"loop-tool-clip","version":2,"open":false,"loop":{"id":"x","label":"X","kids":[]},"prefabs":[]}'));
    equal(M.parseClip('{"format":"loop-tool-clip","version":16,"open":false,"loop":{"id":"x","kids":[]},"prefabs":[]}'), null);
  });

  test('fills: more colors, patterns and gradients are saved, copied and shared by prefabs', () => {
    let doc = M.insert(M.createDoc(), loop('A', [loop('B'), point('p')]), { x: 0, y: 0 });
    const plain = M.serialize(doc);
    equal(JSON.parse(plain).version, 3, 'with only a checkpoint a file has version 3');
    doc = M.setBody(doc, 'B', { color: 'teal', pattern: 'dots', gradient: 'center' });
    let b = M.findLoop(doc, 'B').loop;
    equal([b.color, b.pattern, b.gradient], ['teal', 'dots', 'center']);
    equal(M.setBody(doc, 'B', { pattern: 'dots' }), doc, 'the same fill again is no change');
    b = M.findLoop(M.setBody(doc, 'B', { pattern: '', gradient: '' }), 'B').loop;
    ok(!('pattern' in b) && !('gradient' in b), 'a cleared pattern or gradient is left out');
    equal(M.setBody(M.insert(M.createDoc(), loop('X'), { x: 0, y: 0 }), 'X', { pattern: '' }).roots[0].loop.pattern, undefined);
    const p = M.findLoop(M.setBody(doc, 'p', { color: '#12ab34', pattern: 'grid', gradient: 'top' }), 'p').loop;
    equal([p.color, p.pattern, p.gradient], ['#12ab34', undefined, undefined], 'a checkpoint takes the color only');
    // Saving and loading keeps the fill, and the file says that it needs this version.
    const file = M.serialize(doc);
    equal(JSON.parse(file).version, 4);
    equal(M.parse(file).doc, doc, 'a fill survives saving and loading');
    equal(JSON.parse(M.serialize(M.setBody(M.insert(M.createDoc(), loop('A'), { x: 0, y: 0 }), 'A', { color: 'sky' }))).version, 4, 'a newer color needs version 4');
    // Clips get versions 6 and 7 with fills, and read back.
    const one = M.copyLoop(doc, 'A'), group = M.copyGroup(M.insert(doc, loop('C'), { x: 400, y: 0 }), ['A', 'C']);
    equal([one.version, group.version], [6, 7]);
    equal(M.parseClip(JSON.stringify(one)).loop.kids[0].pattern, 'dots');
    equal(M.parseClip(JSON.stringify(group)).loops[0].loop.kids[0].gradient, 'center');
    // A prefab carries the fill to every placement, and keeps it when one is made independent.
    let shared = M.createPrefab(doc, 'B');
    const id = shared.prefabs[0].id;
    equal([shared.prefabs[0].pattern, shared.prefabs[0].gradient], ['dots', 'center']);
    shared = M.insert(shared, M.createPlacement(id), { x: 400, y: 0 });
    shared = M.setBody(shared, id, { pattern: 'waves' });
    equal(shared.roots.map(r => M.bodyOf(shared, M.findLoop(shared, 'B').loop).pattern), ['waves', 'waves']);
    const own = M.findLoop(M.makeIndependent(shared, 'B'), 'B').loop;
    equal([own.pattern, own.gradient, own.prefab], ['waves', 'center', undefined]);
  });

  test('fills are read with care, and old colors stay as they were', () => {
    const read = raw => M.parse(JSON.stringify({ format: 'loop-tool', version: 4, prefabs: [], roots: [{ loop: Object.assign({ id: 'A' }, raw) }] })).doc.roots[0].loop;
    const old = read({ color: 'red' });
    equal([old.color, 'pattern' in old, 'gradient' in old], ['red', false, false]);
    equal([read({ color: 'chartreuse' }).color, read({ color: '#12AB34' }).color, read({ color: '#12ab3' }).color], ['', '#12ab34', '']);
    const odd = read({ pattern: 'zigzag', gradient: 'spiral' });
    ok(!('pattern' in odd) && !('gradient' in odd), 'unknown patterns and gradients are dropped');
    equal([read({ pattern: 'hatch' }).pattern, read({ gradient: 'side' }).gradient], ['hatch', 'side']);
    ok(M.OLD_COLORS.every(color => M.COLORS.includes(color)) && M.COLORS.length >= 16, 'the palette grew and kept the old colors');
  });

  test('a checkpoint is a dot on the line, and takes less room than a loop', () => {
    const line = kids => draw(M.insert(M.createDoc(), loop('A', kids), { x: 0, y: 0, open: true }));
    const scene = line([point('s'), loop('B'), point('m'), loop('C'), point('e')]), rec = scene.byKey.get('A');
    const at = id => scene.byKey.get('A/' + id);
    ok(at('s').point && at('s').r > L.lineWidth(rec.r), 'the dot is wider than the line');
    equal(at('s').C, rec.rim.at(0).p, 'a checkpoint first on an open line is its start');
    equal(at('e').C, rec.rim.at(rec.rim.L).p, 'a checkpoint last on an open line is its end');
    ok(rec.started, 'the plain start dot makes way');
    equal(rec.stretches.map(s => s.key + ':' + s.path[s.path.length - 1]), ['after:s', 'after:B', 'after:m', 'after:C']);
    const loops = line([loop('B'), loop('x'), loop('C')]), dots = line([loop('B'), point('m'), loop('C')]);
    equal(dots.byKey.get('A/B').r, loops.byKey.get('A/B').r, 'loops beside a checkpoint are as large as beside a loop');
    equal(dots.byKey.get('A').rim.L, loops.byKey.get('A').rim.L, 'a checkpoint makes the line grow as a loop does');
    const located = L.locate(M.insert(M.createDoc(), loop('A', [point('s'), loop('B'), point('m'), loop('C'), point('e')]), { x: 0, y: 0, open: true }), ['A', 'm']);
    ok(Math.abs(located.y) < 1e-9, 'locate() puts a checkpoint on the line');
  });

  // An open line with checkpoints, the second of which has an exit with a loop
  // on it and a checkpoint at its end. A new checkpoint has no exits, so they
  // are added to it.
  const exits = (dot, list) => Object.assign(dot, { kids: list });
  const exitDoc = () => freeze(M.insert(M.createDoc(), loop('A', [
    point('s'), loop('B'), exits(point('p'), [loop('X', [loop('Y'), point('end')], { lead: 'Lose' })]), loop('C'), point('e')
  ]), { x: 0, y: 0, open: true }));

  test('exits: a checkpoint holds lines that leave it, nested like any line', () => {
    let doc = exitDoc();
    equal(kinds(doc, 'p'), 'X');
    equal(kinds(doc, 'X'), 'Y .end');
    ok(M.isExit(doc, 'X') && !M.isExit(doc, 'B') && !M.isExit(doc, 'Y'));
    ok(M.isLine(doc, ['A', 'p', 'X']) && M.isLine(doc, ['A']) && !M.isLine(doc, ['A', 'B']));
    ok(M.opensFree(doc, M.findLoop(doc, 'X').loop), 'an exit is a line on the canvas too');
    throws(() => M.insert(doc, point('x'), { parent: 'p' }), 'An exit is a line');
    throws(() => M.insert(doc, loop('x'), { parent: 'p', pair: 'X' }), 'exit cannot be part of a branch');
    equal(M.nextToPair(M.insert(doc, loop('W'), { parent: 'p' }), 'X'), undefined, 'exits never pair');
    ok(M.findLoop(M.flipSide(doc, 'X'), 'X').loop.inside, 'an exit can leave on the other side');
    ok(M.hasLine(doc, ['A', 'p', 'X'], 'lead') && M.hasLine(doc, ['A', 'p', 'X', 'Y'], 'after'));
    ok(M.hasLine(M.setBody(doc, 'X', { anyOrder: true }), ['A', 'p', 'X'], 'lead'), 'an exit keeps its first line in any order, like a line');
    // Exits nest: the checkpoint at the end of an exit can have exits of its own.
    doc = M.insert(doc, loop('Z'), { parent: 'end' });
    equal(kinds(doc, 'end'), 'Z');
    ok(M.isLine(doc, ['A', 'p', 'X', 'end', 'Z']));
    // An exit moves out onto the canvas as a line and back onto a checkpoint.
    const out = M.move(doc, 'X', { x: 0, y: 300, open: true });
    equal([kinds(out, 'p'), out.roots[1].open, roots(out)], ['', true, 'A(s B p C e) | X(Y end(Z))']);
    equal(kinds(M.move(out, 'X', { parent: 's' }), 's'), 'X');
    // Both halves of a branch moved onto a checkpoint become two exits.
    const pair = M.insert(M.insert(doc, loop('P'), { parent: 'A', index: 1 }), loop('Q'), { parent: 'A', pair: 'P' });
    const moved = M.moveGroup(pair, ['P', 'Q'], { parent: 'p', index: 1 });
    equal([kinds(moved, 'p'), M.findLoop(moved, 'Q').loop.fork], ['X P Q', false]);
    // Removing a checkpoint removes its exits.
    equal([kinds(M.remove(doc, 'p'), 'A'), M.findLoop(M.remove(doc, 'p'), 'X')], ['.s B C .e', undefined]);
  });

  test('exits are copied, saved and loaded, also inside prefabs', () => {
    const doc = exitDoc();
    const one = M.copyLoop(doc, 'p'), group = M.copyGroup(doc, ['B', 'p']);
    equal([one.version, group.version, M.copyLoop(doc, 'e').version], [8, 9, 4]);
    const read = M.parseClip(JSON.stringify(one)), { loop: copy } = M.unpackClip(doc, read);
    equal(show(doc, copy), 'p(X(Y end))');
    ok(copy.kids[0].id !== 'X' && copy.kids[0].kids[1].checkpoint, 'a pasted exit gets new IDs and keeps its checkpoint');
    equal(M.parseClip(JSON.stringify(group)).loops[1].loop.kids[0].lead, 'Lose');
    const text = M.serialize(doc), back = M.parse(text).doc;
    equal(JSON.parse(text).version, 5);
    equal(M.serialize(back), text);
    equal(JSON.parse(M.serialize(M.remove(doc, 'X'))).version, 3, 'without exits a file keeps the version of checkpoints');
    // In a prefab, every placement shows the exits.
    const shared = M.createPrefab(doc, 'A'), id = shared.prefabs[0].id;
    const twice = M.insert(shared, M.createPlacement(id), { x: 0, y: 400 });
    equal(twice.roots.map(r => show(twice, r.loop)), ['*A(s B p(X(Y end)) C e)', '*A(s B p(X(Y end)) C e)']);
    equal(draw(twice).loops.filter(rec => rec.exit).length, 2);
  });

  test('exits are read with care, and older files have none', () => {
    const file = (version, kids) => JSON.stringify({ format: 'loop-tool', version, prefabs: [], roots: [{ open: true, loop: { id: 'A', label: 'A', kids } }] });
    const { doc } = M.parse(file(5, [{ id: 'p', checkpoint: true, kids: [{ id: 'k', fork: true, inside: true }, { id: 'q', checkpoint: true }, { id: 'j', kids: [{ id: 'm' }] }] }]));
    const exits = M.findLoop(doc, 'p').loop.kids;
    equal(exits.map(k => [k.id, k.fork, k.inside]), [['k', false, true], ['j', false, false]], 'a checkpoint among exits is dropped');
    equal(M.findLoop(doc, 'm').parent, 'j');
    const old = M.parse(file(3, [{ id: 'p', checkpoint: true }])).doc;
    equal(M.findLoop(old, 'p').loop.kids, []);
  });

  test('an exit leaves its checkpoint with a switch and runs alongside the line', () => {
    const scene = draw(exitDoc()), line = scene.byKey.get('A'), dot = scene.byKey.get('A/p'), exit = scene.byKey.get('A/p/X');
    ok(exit.exit && exit.flat && exit.parent === dot, 'the exit is a line of the checkpoint');
    const start = exit.strokes[0][0], end = exit.rim.at(exit.rim.L);
    ok(Math.hypot(start[0] - dot.C[0], start[1] - dot.C[1]) < 1e-6, 'its switch starts at the checkpoint');
    equal(exit.rim.at(0).t, [1, 0], 'it runs in the direction of the line');
    ok(exit.C[1] > line.C[1] + 0.7 * line.r, 'below an open line');
    ok(exit.started, 'no start dot of its own');
    // Seen from further along, so that the end of the exit is on the canvas.
    const along = draw(exitDoc(), { x: 300, y: 0, z: 1 }), far = along.byKey.get('A/p/X'), finish = along.byKey.get('A/p/X/end'), last = far.rim.at(far.rim.L);
    ok(Math.hypot(finish.C[0] - last.p[0], finish.C[1] - last.p[1]) < 1e-6 && far.ended, 'a checkpoint at its end takes the place of the end dot');
    ok(scene.byKey.get('A/p/X/Y') && exit.stretches[0].text === 'Lose', 'loops and labels on it');
    // The rest of the line does not grow for the exit.
    const plain = draw(M.remove(exitDoc(), 'X'));
    equal(plain.byKey.get('A/C').C, scene.byKey.get('A/C').C);
    // locate() finds the exit where it is drawn.
    const spot = L.locate(exitDoc(), ['A', 'p', 'X']);
    ok(Math.hypot(spot.x + 500 - exit.C[0], spot.y + 400 - exit.C[1]) < 1e-6 && spot.flat, 'locate()');
    const y = L.locate(exitDoc(), ['A', 'p', 'X', 'Y']);
    ok(Math.hypot(y.x + 500 - scene.byKey.get('A/p/X/Y').C[0], y.y + 400 - scene.byKey.get('A/p/X/Y').C[1]) < 1e-6, 'locate() inside an exit');
  });

  test('exits fan out without crossing, flip over, and make way for loops', () => {
    let doc = M.insert(exitDoc(), loop('W'), { parent: 'p' });
    let scene = draw(doc);
    const one = scene.byKey.get('A/p/X'), two = scene.byKey.get('A/p/W');
    ok(two.C[1] > one.C[1] + 0.3 * one.r, 'the second exit runs further away');
    // They leave together, so only a crossing away from the checkpoint counts.
    const dot = scene.byKey.get('A/p').C, away = u => Math.hypot(u[0] - dot[0], u[1] - dot[1]) > 12;
    const crosses = (a, b) => a.strokes.some(p => b.strokes.some(q => p.some((x, i) => i && away(x) && q.some((y, j) => j && away(y) && (() => {
      const s = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
      return s(p[i - 1], x, q[j - 1]) * s(p[i - 1], x, y) < 0 && s(q[j - 1], y, p[i - 1]) * s(q[j - 1], y, x) < 0;
    })()))));
    ok(!crosses(one, two), 'the two exits do not cross');
    scene = draw(M.flipSide(doc, 'W'));
    ok(scene.byKey.get('A/p/W').C[1] < scene.byKey.get('A').C[1], 'a flipped exit leaves above');
    // An inside loop after the checkpoint hangs below the line, and the exit runs below it.
    const below = draw(M.insert(exitDoc(), loop('I', [], { inside: true }), { parent: 'A', index: 3 }));
    const hang = below.byKey.get('A/I'), exit = below.byKey.get('A/p/X');
    ok(exit.rim.at(0).p[1] - below.byKey.get('A/p/X').r * 0.6 > hang.C[1] + hang.r, 'the exit makes way, the loop stays');
    // On a circle, exits leave outward.
    const ring = draw(docOf(loop('R', [loop('a'), exits(point('c'), [loop('x')]), loop('b')])));
    const rec = ring.byKey.get('R'), out = ring.byKey.get('R/c/x');
    ok(Math.hypot(out.C[0] - rec.C[0], out.C[1] - rec.C[1]) > rec.r, 'off a circle, the exit runs outside');
    // Wherever its checkpoint is on a circle, an exit runs left to right and
    // clear of the circle.
    const around = draw(docOf(loop('R', ['a', 'b', 'c', 'd', 'e', 'f'].map(id => exits(point(id), [loop('x' + id)])))));
    const R = around.byKey.get('R');
    ['a', 'b', 'c', 'd', 'e', 'f'].forEach(id => {
      const line = around.byKey.get('R/' + id + '/x' + id), start = line.rim.at(0).p;
      equal(line.rim.at(0).t, [1, 0], id);
      ok(Math.abs(start[1] - R.C[1]) > R.r || start[0] > R.C[0] + R.r, 'clear of the circle: ' + id);
    });
  });

  test('a line dropped on a checkpoint continues the line past it', () => {
    const doc = freeze(M.insert(M.insert(M.createDoc(), loop('A', [loop('B'), point('p')]), { x: 0, y: 0, open: true }),
      loop('N', [loop('C'), loop('D', [], { fork: true, inside: true })]), { x: 0, y: 400, open: true }));
    ok(M.endsLine(doc, ['A', 'p']) && !M.endsLine(doc, ['A', 'B']));
    // An existing line hands over what is on it and is gone.
    const moved = M.continueLine(doc, 'p', M.findLoop(doc, 'N').loop, false);
    equal(roots(moved), 'A(B p C |-D)');
    ok(M.findLoop(moved, 'p').loop.through, 'the line goes on past the checkpoint');
    equal(M.findLoop(moved, 'C').loop.fork, false);
    // A new empty line only lets the line go on.
    const empty = M.continueLine(doc, 'p', loop('E'), true), scene = draw(empty), line = scene.byKey.get('A');
    equal(roots(empty), 'A(B p) | N(C |-D)');
    ok(!line.ended && scene.byKey.get('A/p').q < line.rim.L - 1, 'the checkpoint moves in from the end');
    ok(draw(doc).byKey.get('A').ended, 'without it, the line ends at the checkpoint');
    ok(!M.findLoop(M.setThrough(empty, 'p', false), 'p').loop.through, 'it can end there again');
    // Inside a prefab, the content comes as fresh copies.
    const shared = M.createPrefab(doc, 'N');
    const copied = M.continueLine(shared, 'p', M.findLoop(shared, 'N').loop, false);
    equal(roots(copied), 'A(B p C |-D)');
    ok(M.findLoop(copied, 'C') === undefined || M.findLoop(copied, 'p').loop.through, 'fresh IDs');
    // Files and clips keep it, with a newer version.
    equal([JSON.parse(M.serialize(empty)).version, M.copyLoop(empty, 'A').version], [6, 10]);
    ok(M.findLoop(M.parse(M.serialize(empty)).doc, 'p').loop.through);
  });

  test('lines and exits run any of four ways', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [loop('B'), exits(point('p'), [loop('X', [point('x')])]), loop('C')]), { x: 0, y: 0, open: true }));
    const ways = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };
    Object.keys(ways).forEach(way => {
      const turned = M.setDirection(doc, 'A', way), scene = draw(turned), line = scene.byKey.get('A');
      equal(line.rim.at(0).t, ways[way], way);
      // The loops stay on one side, and the exit follows its line.
      const B = scene.byKey.get('A/B'), side = [B.C[0] - line.C[0], B.C[1] - line.C[1]];
      ok(Math.abs(side[0] * ways[way][0] + side[1] * ways[way][1]) < line.rim.L / 2, way + ': B is on the line');
      equal(scene.byKey.get('A/p/X').rim.at(0).t, ways[way], way + ': the exit runs along');
      const spot = L.locate(turned, ['A', 'B']);
      ok(Math.hypot(spot.x + 500 - B.C[0], spot.y + 400 - B.C[1]) < 1e-6, way + ': locate()');
      const box = L.rootBounds(turned, turned.roots[0]), C = L.locate(turned, ['A', 'C']);
      ok(C.x > box.left && C.x < box.right && C.y > box.top && C.y < box.bottom, way + ': bounds');
    });
    equal(M.findLoop(M.setDirection(M.setDirection(doc, 'A', 'up'), 'A', ''), 'A').loop.dir, undefined, 'back to the usual way');
    // An exit can turn off the line, each way, and is found where it is drawn.
    Object.keys(ways).forEach(way => {
      const turned = M.setDirection(doc, 'X', way), exit = draw(turned).byKey.get('A/p/X');
      equal(exit.rim.at(0).t, ways[way], 'exit ' + way);
      const spot = L.locate(turned, ['A', 'p', 'X']);
      ok(Math.hypot(spot.x + 500 - exit.C[0], spot.y + 400 - exit.C[1]) < 1e-6, 'exit ' + way + ': locate()');
    });
    // Off a circle, too.
    const ring = M.setDirection(docOf(loop('R', [loop('a'), exits(point('c'), [loop('y')])])), 'y', 'up');
    equal(draw(ring).byKey.get('R/c/y').rim.at(0).t, [0, -1]);
    // Saved, read with care and copied.
    const text = M.serialize(M.setDirection(doc, 'A', 'down'));
    equal([JSON.parse(text).version, M.parse(text).doc.roots[0].loop.dir], [6, 'down']);
    const odd = JSON.stringify({ format: 'loop-tool', version: 6, prefabs: [], roots: [{ open: true, loop: { id: 'A', dir: 'sideways', kids: [] } }] });
    equal(M.parse(odd).doc.roots[0].loop.dir, undefined);
    equal(JSON.parse(M.serialize(doc)).version, 5, 'without directions a file keeps its version');
  });

  test('an exit passes over the earlier lines it crosses', () => {
    // An exit off a sub-loop turns down across the line that holds the sub-loop.
    const doc = M.setDirection(freeze(M.insert(M.createDoc(), loop('A', [loop('S', [loop('a'), exits(point('c'), [loop('X', [loop('y')])]), loop('b')])]), { x: 0, y: 0, open: true })), 'X', 'down');
    const scene = draw(doc), line = scene.byKey.get('A'), exit = scene.byKey.get('A/S/c/X'), y = scene.byKey.get('A/S/c/X/y');
    // Does a stroke pass within d of p? Straight stretches have few points, so
    // this measures to its segments.
    const near = (pts, p, d) => pts.some((q, i) => i && (() => {
      const a = pts[i - 1], e = [q[0] - a[0], q[1] - a[1]], len = e[0] * e[0] + e[1] * e[1] || 1;
      const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1]) / len));
      return Math.hypot(a[0] + e[0] * k - p[0], a[1] + e[1] * k - p[1]) < d;
    })());
    // Where the exit meets the height of the line.
    const x = exit.rim.at(0).p[0], at = [x, line.C[1]];
    ok(exit.rim.at(0).p[1] < line.C[1] && exit.rim.at(exit.rim.L).p[1] > line.C[1], 'the exit crosses the line');
    ok(exit.strokes.some(pts => near(pts, at, 1)), 'the exit is whole there');
    ok(!line.strokes.some(pts => near(pts, at, 2)), 'the line has a gap there');
    // Its loop does not sit on the line: the exit runs on past it first.
    ok(Math.abs(y.C[1] - line.C[1]) > 2.3 * y.r, 'the loop on the exit is clear of the line');
    const spot = L.locate(doc, ['A', 'S', 'c', 'X', 'y']);
    ok(Math.hypot(spot.x + 500 - y.C[0], spot.y + 400 - y.C[1]) < 1e-6, 'locate()');
  });

  test('loops inside and outside a rim are the same size', () => {
    [2, 3, 6].forEach(n => {
      const kids = Array.from({ length: n }, (_, i) => loop('k' + i, [], { inside: i % 2 === 1 }));
      const scene = draw(docOf(loop('R', kids))), sizes = kids.map(k => scene.byKey.get('R/' + k.id).r);
      ok(sizes.every(r => Math.abs(r - sizes[0]) < 1e-6), n + ' loops: ' + sizes.join(', '));
    });
    // Without inside loops, the outside ones keep their full size.
    const outside = draw(docOf(loop('R', [loop('a'), loop('b')]))).byKey.get('R/a').r;
    ok(outside > draw(docOf(loop('R', [loop('a'), loop('b', [], { inside: true })]))).byKey.get('R/a').r - 1e-6);
  });

  test('a line turns at a checkpoint with a way of its own, and only after it', () => {
    const doc = M.setDirection(freeze(M.insert(M.createDoc(), loop('A', [loop('B'), point('p', { through: true }), loop('C')]), { x: 0, y: 0, open: true })), 'p', 'down');
    const scene = draw(doc), line = scene.byKey.get('A'), p = scene.byKey.get('A/p'), C = scene.byKey.get('A/C');
    equal([line.rim.at(0).t, line.rim.at(line.rim.L).t], [[1, 0], [0, 1]], 'right, then down');
    ok(Math.abs(scene.byKey.get('A/B').C[1] - line.C[1]) < line.r, 'B stays on the straight part');
    ok(C.C[1] > p.C[1] + C.r && Math.abs(C.C[0] - p.C[0]) < 3 * C.r, 'C hangs off the part going down');
    ok(C.C[0] < p.C[0], 'on its left, as on a line that runs down from the start');
    ok(line.strokes.some(pts => pts.some(q => Math.hypot(q[0] - p.C[0], q[1] - p.C[1]) < 1e-6)), 'the line has its corner at the checkpoint');
    // Clicks and drags measure along the bent line.
    const c = L.lineCoords(line, [p.C[0], p.C[1] + 40]);
    ok(Math.abs(c.y) < 1e-6 && Math.abs(c.x + line.rim.L / 2 - p.q - 40) < 1e-6, 'lineCoords() follows the turn');
    const spot = L.locate(doc, ['A', 'C']);
    ok(Math.hypot(spot.x + 500 - C.C[0], spot.y + 400 - C.C[1]) < 1e-6, 'locate()');
    const box = L.rootBounds(doc, doc.roots[0]);
    ok(spot.y + C.r < box.bottom, 'bounds reach down');
    // A turn back the way it came is left out.
    equal(draw(M.setDirection(doc, 'p', 'left')).byKey.get('A').rim.at(1e9).t, [1, 0]);
    equal(M.parse(M.serialize(doc)).doc.roots[0].loop.kids[1].dir, 'down');
  });

  test('an exit turns with its line when the line turns towards it further on', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('m'), { kids: [loop('X', [loop('Y')])] }), loop('B'), point('g', { dir: 'down' }), loop('C')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), exit = scene.byKey.get('A/m/X'), line = scene.byKey.get('A');
    equal(exit.rim.at(exit.rim.L).t, [0, 1], 'it runs down, like the line after the turn');
    const cross = (a, b, c, d) => {
      const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
    };
    const after = [line.rim.at(scene.byKey.get('A/g').q).p, line.rim.at(line.rim.L).p];
    ok(!exit.strokes.some(pts => pts.some((q, i) => i > 0 && cross(pts[i - 1], q, after[0], after[1]))), 'it never crosses the line');
    const spot = L.locate(doc, ['A', 'm', 'X', 'Y']), Y = scene.byKey.get('A/m/X/Y');
    ok(Math.hypot(spot.x + 500 - Y.C[0], spot.y + 400 - Y.C[1]) < 1, 'locate()');
    // A line that turns away from it leaves it running alongside.
    equal(draw(M.setDirection(doc, 'g', 'up')).byKey.get('A/m/X').rim.at(0).t, [1, 0]);
  });

  test('a loop on the near side of an exit stays clear of the line it left', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('m'), { kids: [loop('X', [loop('Y', [], { inside: true })])] }), loop('B')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), line = scene.byKey.get('A'), Y = scene.byKey.get('A/m/X/Y');
    ok(Y.C[1] - Y.r > line.C[1], 'the loop hangs toward the line and stays below it');
    const spot = L.locate(doc, ['A', 'm', 'X', 'Y']);
    ok(Math.hypot(spot.x + 500 - Y.C[0], spot.y + 400 - Y.C[1]) < 1, 'locate()');
  });

  test('the points of an open line are evenly spread, on its grid once it has two', () => {
    // All its stretches, from its start to its end, are equally long; a
    // branch's halves share a point. With two or more points between its start
    // and its end they are a third of a line apart. Its arrows sit in the
    // middle of their stretches.
    const check = (kids, what) => {
      const doc = freeze(M.insert(M.createDoc(), loop('A', kids), { x: 0, y: 0, open: true }));
      const scene = L.buildScene(doc, { x: 0, y: 0, z: 1 }, { w: 3000, h: 800 }, null), rec = scene.byKey.get('A'), x0 = rec.rim.at(0).p[0], step = L.LINE / 3;
      const steps = M.pointsOf(M.bodyOf(doc, M.findLoop(doc, 'A').loop).kids).map(point => (scene.byKey.get('A/' + point.loops[0].id).C[0] - x0) / step);
      const arrows = rec.arrows.map(a => (a.at.p[0] - x0) / step);
      const ends = [0].concat(steps, rec.rim.L / step).sort((p, q) => p - q).filter((x, i, all) => !i || x - all[i - 1] > 1e-6);
      const lengths = ends.slice(1).map((x, i) => x - ends[i]);
      ok(lengths.every(x => Math.abs(x - lengths[0]) < 1e-6), what + ': stretches ' + lengths.map(x => x.toFixed(2)));
      if (ends.length > 3) ok(steps.every(x => Math.abs(x - Math.round(x)) < 1e-6), what + ': points at ' + steps.map(x => x.toFixed(2)));
      // Each arrow is in the middle of its stretch.
      const middles = ends.slice(1).map((x, i) => (x + ends[i]) / 2);
      ok(arrows.every(x => middles.some(m => Math.abs(m - x) < 1e-6)), what + ': arrows in the middle of their stretches, at ' + arrows.map(x => x.toFixed(2)));
    };
    check([point('s'), loop('B', [loop('C')]), point('m'), point('e')], 'start, loop, checkpoint, end');
    check([loop('B'), loop('C')], 'loops without checkpoints');
    check([point('s'), loop('B'), loop('C', [], { inside: true, fork: true }), loop('D'), point('e')], 'with a branch');
    check([loop('B')], 'one loop');
    check([], 'empty');
    check([point('s'), point('m'), point('e')], 'one checkpoint between start and end');
  });

  test('an exit that turns sits on the grid of its line too', () => {
    // In the level example the pit exit runs down beside the part of the line
    // that turns down at the castle gate: their points and arrows are level.
    const doc = M.levelDoc(), scene = draw(doc, { x: 300, y: 300, z: 0.5 });
    const byLabel = label => scene.loops.find(rec => rec.loop.label === label);
    const y = label => byLabel(label).C[1];
    ok(Math.abs(y('Lose a life') - y('Bonus room')) < 1e-6, 'Lose a life is level with Bonus room');
    ok(Math.abs(y('Back to start') - y('Clear')) < 1e-6, 'Back to start is level with Clear');
    const pit = byLabel('Fall in a pit'), line = byLabel('Level 1-1'), level = list => list.map(a => Math.round(a.at.p[1] * 1e4));
    const down = line.arrows.filter(a => Math.abs(a.at.t[1]) > 0.99);
    equal(level(pit.arrows), level(down), 'its arrows are level with those of the line');
  });

  test('the sub-loops of a loop sit symmetrically around its middle', () => {
    // Three at its left, top and right; two above and below its middle.
    const at = n => {
      const kids = Array.from({ length: n }, (_, i) => loop('k' + i));
      const doc = freeze(M.insert(M.createDoc(), loop('A', [loop('B', kids)]), { x: 0, y: 0, open: true }));
      const scene = draw(doc), B = scene.byKey.get('A/B');
      return kids.map(k => { const C = scene.byKey.get('A/B/' + k.id).C; return Math.round(Math.atan2(C[1] - B.C[1], C[0] - B.C[0]) * 180 / Math.PI); });
    };
    equal(at(3).sort((a, b) => a - b), [-90, 0, 180], 'three');
    const two = at(2);
    equal(two[0] + two[1], -180, 'two, mirrored about the top');
  });

  test('the first arrows of deep exits line up with those of shallow ones', () => {
    // Four exits off one checkpoint: however deep, each switch ends before the
    // first arrow, so all those arrows are straight below each other.
    const exits = ['x0', 'x1', 'x2', 'x3'].map(id => loop(id, [point(id + 'e')]));
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('s'), Object.assign(point('p'), { kids: exits }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), xs = ['x0', 'x1', 'x2', 'x3'].map(id => Math.round(scene.byKey.get('A/p/' + id).arrows[0].at.p[0] * 100));
    equal(xs, xs.map(() => xs[0]), 'first arrows');
  });

  test('an exit keeps room beside it for its own exits', () => {
    // An exit off an exit runs back toward the line, or away from it when
    // flipped; either way it keeps clear of the other lines.
    const sceneOf = flipped => {
      const inner = loop('Y', [point('y1')], { inside: flipped });
      const doc = freeze(M.insert(M.createDoc(), loop('A', [point('p', { end: true, through: true }), point('m'), point('e')]), { x: 0, y: 0, open: true }));
      const kids = doc.roots[0].loop.kids.slice();
      kids[0] = Object.assign({}, kids[0], { kids: [loop('X', [Object.assign(point('q'), { kids: [inner] }), point('x2'), point('x3')]), loop('Z', [])] });
      const withExits = Object.assign({}, doc, { roots: [Object.assign({}, doc.roots[0], { loop: Object.assign({}, doc.roots[0].loop, { kids }) })] });
      return draw(withExits);
    };
    const lineY = (scene, key) => scene.byKey.get(key).rim.at(scene.byKey.get(key).rim.L / 2).p[1];
    const toward = sceneOf(false), r = toward.byKey.get('A').r;
    const [a, y, x] = ['A', 'A/p/X/q/Y', 'A/p/X'].map(key => lineY(toward, key));
    ok(y - a > 0.5 * r && x - y > 0.5 * r, 'toward the line, it runs between the line and its exit: ' + [a, y, x].map(Math.round));
    const away = sceneOf(true), [x2, y2, z2] = ['A/p/X', 'A/p/X/q/Y', 'A/p/Z'].map(key => lineY(away, key));
    ok(y2 - x2 > 0.5 * r && z2 - y2 > 0.5 * r, 'flipped, it runs between its exit and the next: ' + [x2, y2, z2].map(Math.round));
  });

  test('exits off an open line run on a grid across it, half a step apart', () => {
    const exits = ['x0', 'x1', 'x2'].map(id => loop(id, [loop(id + 'l'), point(id + 'e')]));
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('s'), Object.assign(point('p'), { kids: exits }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), line = scene.byKey.get('A'), y0 = line.rim.at(0).p[1], half = L.LINE / 6 * line.r / L.LINE_SCALE;
    const depths = exits.map(e => { const rim = scene.byKey.get('A/p/' + e.id).rim; return (rim.at(rim.L / 2).p[1] - y0) / half; });
    ok(depths.every(x => x > 0.5 && Math.abs(x - Math.round(x)) < 1e-6), 'depths in half steps: ' + depths.map(x => x.toFixed(2)));
  });

  test('exits that turn run on the grid too, between the line\'s points', () => {
    // Across the line they keep an odd number of half steps from their
    // checkpoint; one turned back runs a whole number of half steps below it.
    const exits = [loop('D1', [loop('k'), point('d1')], { dir: 'down' }), loop('D2', [point('d2')], { dir: 'down' }), loop('B1', [point('b1')], { dir: 'left' })];
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('s'), Object.assign(point('p'), { kids: exits }), point('m'), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), p = scene.byKey.get('A/p'), half = L.LINE / 6 * scene.byKey.get('A').r / L.LINE_SCALE;
    const offset = id => { const rim = scene.byKey.get('A/p/' + id).rim, q = rim.at(rim.L / 2).p; return [(q[0] - p.C[0]) / half, (q[1] - p.C[1]) / half]; };
    const whole = x => Math.abs(x - Math.round(x)) < 1e-6;
    ['D1', 'D2'].forEach(id => { const x = offset(id)[0]; ok(whole(x) && Math.round(x) % 2 === 1, id + ' across: ' + x.toFixed(2)); });
    const below = offset('B1')[1];
    ok(whole(below) && below > 0, 'B1 below: ' + below.toFixed(2));
  });

  test('exits that turn beside each other drop below the line before they run to their place', () => {
    const exits = [loop('D1', [point('d1')], { dir: 'down' }), loop('D2', [point('d2')], { dir: 'down' }), loop('D3', [point('d3')], { dir: 'down' })];
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('s'), Object.assign(point('p'), { kids: exits }), point('m'), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), y0 = scene.byKey.get('A').rim.at(0).p[1];
    ['D2', 'D3'].forEach(id => {
      const pts = [].concat(...scene.byKey.get('A/p/' + id).strokes);
      ok(pts.length && pts.every(q => q[1] >= y0 - 1e-6), id + ' never rises above the line');
    });
    // Where the nearer one turns down, the farther one runs above it.
    // Straight strokes have few points, so this looks where a segment spans it.
    const turn = scene.byKey.get('A/p/D2').rim.at(0).p, above = [];
    scene.byKey.get('A/p/D3').strokes.forEach(pts => pts.forEach((q, i) => {
      const o = pts[i - 1];
      if (o && (o[0] - turn[0]) * (q[0] - turn[0]) <= 0 && o[0] !== q[0]) above.push(o[1] + (q[1] - o[1]) * (turn[0] - o[0]) / (q[0] - o[0]));
    }));
    ok(above.length && above.every(y => y < turn[1]), 'the farther one passes above the nearer one: ' + above.map(Math.round) + ' vs ' + Math.round(turn[1]));
    // The lanes and where the exits turn down are on the grid, half a step apart.
    const half = L.LINE / 6 * scene.byKey.get('A').r / L.LINE_SCALE, depth = y => (y - y0) / half;
    ok(above.every(y => Math.abs(depth(y) - 1) < 1e-4), 'the farther lane is half a step deep: ' + above.map(y => depth(y).toFixed(2)));
    equal(['D1', 'D2', 'D3'].map(id => Math.round(depth(scene.byKey.get('A/p/' + id).rim.at(0).p[1]) * 1e4) / 1e4), [3, 3, 3], 'they turn down below the lanes');
  });

  test('the lanes of exits that turn beside each other pass below the loops hanging below the line', () => {
    const exits = [loop('D1', [point('d1')], { dir: 'down' }), loop('D2', [point('d2')], { dir: 'down' }), loop('D3', [point('d3')], { dir: 'down' })];
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('s'), Object.assign(point('p'), { kids: exits }), loop('in1', [], { inside: true }), loop('in2', [loop('x')], { inside: true }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), strokes = id => scene.byKey.get('A/p/' + id).strokes;
    ['in1', 'in2'].forEach(id => {
      const sub = scene.byKey.get('A/' + id), [cx, cy] = sub.rim.C || sub.C;
      ['D1', 'D2', 'D3'].forEach(e => ok(strokes(e).every(pts => pts.every(q => Math.hypot(q[0] - cx, q[1] - cy) > sub.r)), e + ' stays out of ' + id));
    });
    // No two connectors cross: sampled segments of different exits never intersect.
    const segs = id => [].concat(...strokes(id).map(pts => pts.slice(1).map((q, i) => [pts[i], q])));
    const cross = ([a, b], [c, e]) => {
      const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return o(a, b, c) * o(a, b, e) < 0 && o(c, e, a) * o(c, e, b) < 0;
    };
    [['D1', 'D2'], ['D1', 'D3'], ['D2', 'D3']].forEach(([u, v]) => ok(!segs(u).some(g => segs(v).some(h => cross(g, h))), u + ' and ' + v + ' do not cross'));
  });

  test('an earlier exit that runs past where a later checkpoint\'s exits leave runs below all of them, evenly spaced', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('P'), { kids: [loop('B', [point('b1'), point('b2')])] }), Object.assign(point('Q'), { kids: [loop('E1'), loop('E2')] }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), y0 = scene.byKey.get('A').rim.at(0).p[1], depth = key => Math.abs(scene.byKey.get(key).rim.at(0).p[1] - y0);
    ok(depth('A/P/B') > depth('A/Q/E1') && depth('A/P/B') > depth('A/Q/E2'), 'B runs below E1 and E2: ' + [depth('A/P/B'), depth('A/Q/E1'), depth('A/Q/E2')].map(Math.round));
    // They stay evenly spaced, one lane apart, as far from each other as the first is from the line.
    const lanes = ['A/Q/E1', 'A/Q/E2', 'A/P/B'].map(key => depth(key) / depth('A/Q/E1'));
    ok(lanes.every((v, i) => Math.abs(v - (i + 1)) < 1e-6), 'evenly spaced: ' + lanes.map(v => v.toFixed(2)));
  });

  test('an earlier exit moves past a later checkpoint\'s exits however far they reach', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('P'), { kids: [loop('B', [point('b1'), point('b2')])] }), Object.assign(point('Q'), { kids: [loop('E1', [loop('k', [], { inside: true })]), loop('E2'), loop('E3')] }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), y0 = scene.byKey.get('A').rim.at(0).p[1], depth = key => Math.abs(scene.byKey.get(key).rim.at(0).p[1] - y0);
    const lanes = ['A/Q/E1', 'A/Q/E2', 'A/Q/E3', 'A/P/B'].map(key => depth(key) / (depth('A/Q/E2') - depth('A/Q/E1')));
    ok(lanes.slice(1).every((v, i) => Math.abs(v - lanes[i] - 1) < 1e-6), 'one lane apart, B last: ' + lanes.map(v => v.toFixed(2)));
  });

  test('below an exit\'s loop, the next exit keeps the same distance whichever checkpoint it leaves', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('P'), { kids: [loop('B', [point('b1'), point('b2')])] }), Object.assign(point('Q'), { kids: [loop('E1'), loop('E2', [loop('k2')]), loop('E3', [loop('k3')])] }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = draw(doc), y0 = scene.byKey.get('A').rim.at(0).p[1], depth = key => Math.abs(scene.byKey.get(key).rim.at(0).p[1] - y0);
    const gaps = [['A/Q/E2', 'A/Q/E3'], ['A/Q/E3', 'A/P/B']].map(([u, v]) => depth(v) - depth(u));
    ok(Math.abs(gaps[0] - gaps[1]) < 1e-6, 'gaps below the loops match: ' + gaps.map(Math.round));
  });

  test('spotOf finds loops where they are drawn, also below stacked exits', () => {
    const deep = loop('E3', [Object.assign(point('c'), { kids: [loop('X', [loop('Lp', [loop('o')], { inside: true })])] })]);
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('Q'), { kids: [loop('E1', [loop('k')]), loop('E2', [loop('k2')]), deep] }), point('e')]), { x: 30, y: -20, open: true }));
    // Zoomed in far enough that even the smallest is drawn.
    const view = { x: 30, y: -20, z: 8 }, wide = { w: 20000, h: 20000 }, scene = L.buildScene(doc, view, wide, null);
    ['A/Q/E2', 'A/Q/E2/k2', 'A/Q/E3/c/X', 'A/Q/E3/c/X/Lp', 'A/Q/E3/c/X/Lp/o', 'A/Q/E3/c'].forEach(key => {
      const rec = scene.byKey.get(key), spot = L.spotOf(doc, key.split('/'));
      ok(rec, key + ' is drawn');
      const at = L.toScreen(view, wide, spot.x, spot.y), C = rec.point ? rec.C : rec.rim.C;
      // A line's drawn length includes a few pixels, so its middle may differ
      // a little along it.
      ok(Math.abs(at[1] - C[1]) < 1e-3 && Math.abs(at[0] - C[0]) < (rec.flat ? 0.05 * rec.rim.L : 1e-3), key + ' is where it is drawn: ' + [at, C].map(p => p.map(Math.round)));
    });
  });

  test('sub-loops look alike whatever checkpoints are beside them, and exits keep room for them', () => {
    const lower = loop('E4', [Object.assign(point('c'), { kids: [loop('X', [loop('Lp', [point('m1'), loop('o'), point('m2')])])] })]);
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('Q'), { kids: [loop('E3', [loop('k1'), loop('k3', [loop('kk')])]), lower] }), point('e')]), { x: 0, y: 0, open: true }));
    const scene = L.buildScene(doc, { x: 0, y: 0, z: 4 }, { w: 20000, h: 20000 }, null), kk = scene.byKey.get('A/Q/E3/k3/kk'), o = scene.byKey.get('A/Q/E4/c/X/Lp/o');
    ok(Math.abs(kk.r - o.r) < 1e-6, 'same size: ' + [kk.r, o.r].map(Math.round));
    ok(Math.hypot(kk.C[0] - o.C[0], kk.C[1] - o.C[1]) > kk.r + o.r, 'they do not overlap');
  });

  test('the bounds used to show everything hold a tall stack of exits', () => {
    const exits = ['E1', 'E2', 'E3', 'E4', 'E5'].map(id => loop(id, [loop(id + 'k', [loop(id + 'kk')])]));
    const doc = freeze(M.insert(M.createDoc(), loop('A', [Object.assign(point('Q'), { kids: exits }), point('e')]), { x: 10, y: 20, open: true }));
    const box = L.drawnBounds(doc, doc.roots[0]), view = { x: 10, y: 20, z: 1 }, wide = { w: 40000, h: 40000 };
    const scene = L.buildScene(doc, view, wide, null), pts = [];
    scene.byKey.forEach(rec => (rec.strokes || []).forEach(line => line.forEach(p => pts.push(L.toWorld(view, wide, p)))));
    ok(pts.length && pts.every(([x, y]) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom), 'every line is inside');
    ok(box.bottom - box.top > L.rootBounds(doc, doc.roots[0]).bottom - L.rootBounds(doc, doc.roots[0]).top, 'taller than the estimate');
  });

  test('a checkpoint alone on a line sits at its start or, when told, its end, and stays off the start', () => {
    const doc = freeze(M.insert(M.createDoc(), loop('A', [point('p')]), { x: 0, y: 0, open: true }));
    const q = d => draw(d).byKey.get('A/p').q, L = draw(doc).byKey.get('A').rim.L;
    equal(q(doc), 0, 'start');
    const end = M.setEnd(doc, 'p', true);
    equal(q(end), L, 'end');
    ok(draw(end).byKey.get('A').ended, 'it ends the line');
    const on = q(M.setThrough(end, 'p', true));
    ok(on > 0 && on < L, 'a line that goes on past it keeps it on the line, with line after it');
    equal(M.parse(M.serialize(end)).doc.roots[0].loop.kids[0].end, true, 'saved');
    // With other loops after it, it is still not the start: it keeps line
    // before it. A last one is the end as usual.
    const first = q(M.insert(end, loop('B'), { parent: 'A', index: 1 }));
    ok(first > 0 && first < L, 'first of two stays on the line');
    equal(q(M.insert(doc, loop('B'), { parent: 'A', index: 1 })), 0, 'without the mark, a first checkpoint is the start');
    equal(q(M.insert(end, loop('B'), { parent: 'A', index: 0 })), L, 'last of two');
  });

  test('a checkpoint stands on its own, and a line dropped on it starts there', () => {
    const doc = freeze(M.insert(M.insert(M.createDoc(), point('p'), { x: 100, y: 50 }), loop('A', [loop('B')]), { x: 0, y: 400, open: true }));
    const dot = draw(doc).byKey.get('p');
    ok(dot.point && !dot.parent, 'drawn as a dot');
    equal(L.locate(doc, ['p']).x, 100);
    ok(M.isAlone(doc, M.findLoop(doc, 'p').loop));
    throws(() => M.insert(doc, loop('x'), { parent: 'p' }), 'no exits');
    const saved = M.serialize(doc);
    equal(JSON.parse(saved).version, 6, 'older versions would make it a loop');
    ok(M.isCheckpoint(M.parse(saved).doc.roots[0].loop), 'read back as a checkpoint');
    const started = M.startLine(doc, 'p', M.findLoop(doc, 'A').loop, false, { x: 100 + L.LINE / 2, y: 50 });
    equal(started.roots.length, 1);
    equal(kinds(started, 'A'), '.p B');
    const line = draw(started).byKey.get('A'), start = draw(started).byKey.get('A/p');
    ok(Math.hypot(start.C[0] - (100 + 500), start.C[1] - (50 + 400)) < 1e-6 && start.q === 0, 'the line starts where the dot was');
    ok(line.flat);
    // A checkpoint made zoomed out is larger, but a line started on it is not.
    const big = M.insert(M.insert(M.createDoc(), loop('A', [loop('B')]), { x: 0, y: 0, open: true }), M.createCheckpoint({ id: 'p' }), { x: 100, y: 50, scale: 3 });
    equal(M.startLine(big, 'p', M.findLoop(big, 'A').loop, false, { x: 0, y: 0 }).roots[0].scale, undefined, 'a line is the usual size');
  });

  test('the start-up scene is a line from Start to End with a loop, a branch and an exit', () => {
    const doc = M.startDoc(), root = doc.roots[0];
    ok(root.open && doc.roots.length === 1 && root.loop.label === 'Basic Gameplay');
    equal(M.bodyOf(doc, root.loop).kids.map(k => (k.checkpoint ? '.' : '') + k.label + (k.kids.length ? '(' + k.kids.map(s => s.label).join() + ')' : '')), ['.Start', 'Loop(Sub Loop,Branched Sub Loop)', '.()', '.End']);
    const scene = draw(doc), line = scene.roots[0].loops[0], end = scene.loops.find(r => r.loop.label === 'End');
    ok(line.started && line.ended && end.q === line.rim.L, 'the checkpoints are its start and end');
  });

  test('arrows sit halfway between points, and an exit lines up with the line beside it', () => {
    const scene = draw(M.startDoc()), line = scene.roots[0].loops[0];
    const xs = line.subs.map(sub => (sub.point ? sub.at.p : sub.C)[0]).sort((a, b) => a - b);
    const arrows = line.arrows.map(a => a.at.p[0]).sort((a, b) => a - b);
    equal(arrows.length, xs.length - 1, 'one arrow between each pair of points');
    arrows.forEach((x, i) => ok(Math.abs(x - (xs[i] + xs[i + 1]) / 2) < 1e-6, 'arrow ' + i + ' at ' + x + ', not halfway between ' + xs[i] + ' and ' + xs[i + 1]));
    // The exit continues the line's grid: its first point is straight below
    // End, the line's next point, and its arrow below the line's arrow before
    // End, halfway from its checkpoint.
    const exit = scene.loops.find(r => r.exit), end = scene.loops.find(r => r.loop.label === 'End');
    const below = scene.loops.find(r => r.loop.label === 'Alternate End'), dot = exit.parent;
    ok(Math.abs(below.C[0] - end.C[0]) < 1e-6, 'the exit\'s end is straight below End');
    ok(Math.abs(exit.arrows[0].at.p[0] - arrows[arrows.length - 1]) < 1e-6, 'its arrow is straight below the line\'s');
    ok(Math.abs(exit.arrows[0].at.p[0] - (dot.C[0] + below.C[0]) / 2) < 1e-6, 'halfway from its checkpoint');
  });

  // A dragged line joins the line with the smallest `joinGap`, so these tests
  // pin which line takes a drop.
  test('a line dropped on the bend where an exit leaves goes to the nearer line', () => {
    const scene = draw(M.startDoc()), main = scene.roots[0].loops[0], exit = scene.loops.find(r => r.exit);
    // The exit's first stroke is its bend from the checkpoint; its middle lies
    // before the exit's straight part, nearer to the exit than to the line.
    const bend = exit.strokes[0], p = bend[Math.floor(bend.length / 2)];
    ok(L.lineCoords(exit, p).x < -exit.rim.L / 2, 'the point is on the bend, before the straight part');
    const toExit = L.joinGap(exit, p, 60), toMain = L.joinGap(main, p, 60);
    ok(toExit < toMain, 'the exit (' + toExit + ') is nearer than the line (' + toMain + ')');
    // There it is the exit's earlier half, so the dropped line branches off it.
    ok(L.pointerOn(exit, p).v < 0.5, 'it counts as the start of the exit');
    // Right at the checkpoint the two are equally near, and the line keeps it.
    const at = bend[0];
    ok(L.joinGap(main, at, 60) <= L.joinGap(exit, at, 60) + 1e-9, 'at the checkpoint the line is not farther');
    // Far from the bend, on the line's own stretch, the line stays nearer.
    const on = main.rim.at(main.rim.L / 4).p;
    ok(L.joinGap(main, on, 60) < L.joinGap(exit, on, 60), 'the line wins on its own stretch');
  });

  test('a line dropped just before another line\'s start stays on the canvas', () => {
    const scene = draw(M.startDoc());
    scene.loops.filter(rec => rec.flat).forEach(rec => {
      const { p, t } = rec.rim.at(0), z = rec.r / L.LINE_SCALE;
      const before = [p[0] - t[0] * 30 * z, p[1] - t[1] * 30 * z];
      // An exit's bend lies before its start, so only a line on the canvas is
      // free there.
      if (!rec.exit) equal(L.joinGap(rec, before, 60), Infinity, rec.key + ' takes a drop before its start');
      // Past the end, the reach holds up to its limit and no further.
      const end = rec.rim.at(rec.rim.L);
      ok(L.joinGap(rec, [end.p[0] + end.t[0] * 50 * z, end.p[1] + end.t[1] * 50 * z], 60) < Infinity, rec.key + ' takes a drop a little past its end');
      equal(L.joinGap(rec, [end.p[0] + end.t[0] * 70 * z, end.p[1] + end.t[1] * 70 * z], 60), Infinity, rec.key + ' takes a drop far past its end');
    });
    // An exit that leaves from a line's start has its bend there, and the
    // bend does not reach back past the start either.
    const doc = M.startDoc(), id = doc.roots[0].loop.id, joined = M.joinLine(doc, id, M.createLoop(), true, true).doc;
    const branched = draw(joined), main = branched.byKey.get(id), exit = branched.loops.find(rec => rec.exit && rec.parent.loop.label === 'Start');
    ok(exit, 'the new exit leaves from Start');
    const { p, t } = main.rim.at(0), z = main.r / L.LINE_SCALE;
    [[30, 0], [30, 20], [60, 40]].forEach(([back, down]) => {
      const before = [p[0] - t[0] * back * z, p[1] + down * z];
      equal(branched.loops.filter(rec => rec.flat).map(rec => L.joinGap(rec, before, 60)).filter(gap => gap < Infinity), [], 'a drop ' + back + ' before and ' + down + ' below Start is taken');
    });
  });

  test('the arrows on the two sides of a loop are level', () => {
    // On a sub-loop they sit halfway between its crossing and its own
    // sub-loops at the top: at its widest, level with its center.
    const own = draw(M.startDoc()).loops.find(r => r.loop.label === 'Loop');
    own.arrows.forEach(a => ok(Math.abs(a.at.p[1] - own.C[1]) < 1e-6 && Math.abs(Math.abs(a.at.p[0] - own.C[0]) - own.r) < 1e-6, a.at.p + ' is not at the widest point of the loop'));
    let doc = M.insert(M.createDoc(), M.createLoop({ label: 'Two' }), { x: 0, y: 0, open: false });
    const id = doc.roots[0].loop.id;
    ['a', 'b'].forEach(label => { doc = M.insert(doc, M.createLoop({ label }), { parent: id }); });
    const scenes = [draw(M.startDoc()), draw(doc)];
    const loops = [scenes[0].loops.find(r => r.loop.label === 'Loop'), scenes[1].loops.find(r => r.loop.label === 'Two')];
    loops.forEach(rec => {
      equal(rec.arrows.length, 2);
      const [p, q] = rec.arrows.map(a => a.at.p);
      ok(Math.abs(p[1] - q[1]) < 1e-6 && Math.abs(p[0] + q[0] - 2 * rec.C[0]) < 1e-6, rec.loop.label + ': ' + p + ' and ' + q + ' mirror each other');
    });
  });

  test('comments save, load, copy, paste and undo, and older files still open', () => {
    const note = M.createNote({ x: 10, y: 20, w: 300, h: 160, title: 'Pacing', text: 'Keep the first loop short.\nTest it.', color: 'yellow' });
    let doc = M.addNotes(M.startDoc(), [note]);
    const file = M.serialize(doc), read = M.parse(file).doc;
    equal(JSON.parse(file).version, 7, 'a file with comments is version 7');
    equal(read.notes, [note], 'the comment comes back as it was');
    equal(M.serialize(read), file, 'saving again writes the same file');
    equal(JSON.parse(M.serialize(M.startDoc())).notes, undefined, 'a file without comments has no list of them');
    ok(JSON.parse(M.serialize(M.startDoc())).version < 7, 'and keeps its older version');
    // A file from before comments opens with none.
    const old = JSON.parse(M.serialize(M.startDoc()));
    equal(M.parse(JSON.stringify(old)).doc.notes, []);
    // Damaged comments are repaired or dropped, and never get too small.
    const hand = Object.assign({}, old, { version: 7, notes: [null, { title: 5, w: 3, h: 'x', color: 'nope' }] });
    const fixed = M.parse(JSON.stringify(hand)).doc.notes;
    equal(fixed.length, 1);
    equal([fixed[0].title, fixed[0].w, fixed[0].h, fixed[0].color], ['', M.NOTE_MIN.w, M.NOTE_SIZE.h, '']);
    // A clip with a comment is a group, and pasting gives a fresh copy.
    const line = doc.roots[0].loop.id, clip = M.copyGroup(doc, [line], [note.id]);
    const parsed = M.parseClip(JSON.stringify(clip));
    equal(parsed.version, 13, 'a clip with comments has the highest version');
    equal(parsed.notes, [note]);
    const only = M.parseClip(JSON.stringify(M.copyGroup(doc, [], [note.id])));
    ok(only && only.loops.length === 0 && only.notes.length === 1, 'comments alone can be copied');
    const { notes } = M.unpackClip(doc, parsed);
    ok(notes.length === 1 && notes[0].id !== note.id && notes[0].title === 'Pacing', 'a pasted comment is a fresh copy');
    // Edits, moves and resizes are steps of undo; the size has a minimum.
    const history = new M.History(doc);
    history.commit(M.moveNotes(history.doc, [note.id], 5, -5));
    history.commit(M.setNote(history.doc, note.id, { w: 10, h: 400 }));
    history.commit(M.setNote(history.doc, note.id, { title: 'Flow' }));
    equal(M.findNote(history.doc, note.id), Object.assign({}, note, { x: 15, y: 15, w: M.NOTE_MIN.w, h: 400, title: 'Flow' }));
    history.undo();
    history.undo();
    equal(M.findNote(history.doc, note.id), Object.assign({}, note, { x: 15, y: 15 }));
    ok(M.setNote(doc, note.id, { title: 'Pacing' }) === doc, 'an edit without effect is no step');
    // Removing and moving loops leaves comments alone.
    doc = M.remove(doc, line);
    equal(M.notesOf(doc), [note]);
    equal(M.notesOf(M.removeNotes(doc, [note.id])), []);
  });

  test('each stretch between checkpoints can have a color of its own', () => {
    const point = () => Object.assign(M.createLoop({}), { checkpoint: true });
    let doc = M.insert(M.createDoc(), M.createLoop({ label: 'Run', color: 'blue' }), { x: 0, y: 0, open: true });
    const line = doc.roots[0].loop.id, first = point(), second = point(), third = point();
    [first, M.createLoop({ label: 'a' }), second, M.createLoop({ label: 'b' }), third].forEach(loop => { doc = M.insert(doc, loop, { parent: line }); });
    const before = JSON.parse(M.serialize(doc)).version;
    const colorOf = (d, id) => M.ownStretchColor(M.findBody(d, line), id ? M.findLoop(d, id).loop : null);
    // Coloring the stretch after the first checkpoint leaves the next one alone.
    const history = new M.History(doc);
    history.commit(M.setStretchColor(history.doc, line, first.id, 'red'));
    equal([colorOf(history.doc, first.id), colorOf(history.doc, second.id)], ['red', undefined]);
    history.commit(M.setStretchColor(history.doc, line, second.id, ''));
    equal(colorOf(history.doc, second.id), '', 'no color is a color of its own');
    ok(M.setStretchColor(history.doc, line, first.id, 'red') === history.doc, 'the same color is no step');
    // The line's color gives a stretch back to the line, and a new line color
    // leaves the stretches with their own.
    equal(colorOf(M.setStretchColor(history.doc, line, first.id, 'blue'), first.id), undefined);
    const recolored = M.setBody(history.doc, line, { color: 'green' });
    equal([colorOf(recolored, first.id), colorOf(recolored, second.id)], ['red', '']);
    // The layout draws each stretch, and its arrows, in its own color.
    const rec = L.buildScene(history.doc, { x: 0, y: 0, z: 1 }, { w: 2000, h: 2000 }, null).byKey.get(line);
    ok(rec.paints.includes('red') && rec.paints.includes(''), 'the strokes carry the stretch colors');
    equal(rec.arrows.map(a => a.color), ['red', 'red', '', '']);
    // Removing a checkpoint gives its part to the stretch before it.
    const merged = M.remove(history.doc, second.id);
    equal(colorOf(merged, first.id), 'red');
    // A new checkpoint inside a colored stretch keeps the line looking the same.
    const split = M.insert(history.doc, point(), { parent: line, index: 2 });
    equal(M.findBody(split, line).kids[2].lineColor, 'red');
    // Undo brings everything back.
    history.undo();
    history.undo();
    equal(colorOf(history.doc, first.id), undefined);
    // Files and clips keep them, with a higher version.
    const colored = M.setStretchColor(M.setStretchColor(doc, line, first.id, 'red'), line, null, 'yellow');
    const file = M.serialize(colored), read = M.parse(file).doc;
    ok(JSON.parse(file).version === 8 && before < 8, 'a file with stretch colors is version 8');
    equal([colorOf(read, first.id), M.findBody(read, line).leadColor], ['red', 'yellow']);
    equal(M.serialize(read), file, 'saving again writes the same file');
    const clip = M.parseClip(JSON.stringify(M.copyLoop(colored, line)));
    equal(clip.version, 14, 'a clip with stretch colors has the next version');
    // Unknown colors are dropped, so the stretch shows its line's color.
    const hand = JSON.parse(file);
    hand.roots[0].loop.kids[0].lineColor = 'nope';
    equal(colorOf(M.parse(JSON.stringify(hand)).doc, first.id), undefined);
    // A prefab keeps them for all its placements.
    const prefabbed = M.createPrefab(colored, line), id = prefabbed.prefabs[0].id;
    const body = M.findBody(prefabbed, id);
    equal([body.leadColor, body.kids[0].lineColor], ['yellow', 'red']);
    equal(M.findBody(M.parse(M.serialize(prefabbed)).doc, id).leadColor, 'yellow');
  });

  test('an empty circle on the canvas is the size of a loop on a line, and grows once it holds one', () => {
    let doc = M.insert(M.createDoc(), M.createLoop({}), { x: 0, y: 0, open: false });
    const id = doc.roots[0].loop.id, radius = d => draw(d, { x: 0, y: 0, z: 2 }).loops.find(r => r.loop.id === id).r;
    equal(radius(doc), L.RING * L.EMPTY_RING * 2);
    equal(L.locate(doc, [id]).r, L.RING * L.EMPTY_RING);
    const line = draw(M.startDoc(), { x: 0, y: 0, z: 2 }).loops.find(r => r.loop.label === 'Loop');
    ok(radius(doc) < line.r * 1.1, 'not larger than the loop on the start-up line');
    doc = M.insert(doc, M.createLoop({}), { parent: id });
    equal(radius(doc), L.RING * 2);
    equal(draw(M.insert(M.createDoc(), M.createLoop({}), { x: 0, y: 0, open: true })).loops[0].rim.L, L.LINE, 'a new line keeps its length');
  });

  test('free-standing loops and comments keep the size they were made at', () => {
    let doc = M.insert(M.startDoc(), M.createLoop({ label: 'Small' }), { x: 200, y: -300, open: false, scale: 0.25 });
    const id = doc.roots[1].loop.id;
    doc = M.addNotes(doc, [M.withScale(M.createNote({ w: 55, h: 35 }), 0.25)]);
    equal(doc.roots[1].scale, 0.25);
    equal(M.findRoot(M.insert(doc, M.createLoop(), { x: 0, y: 0, scale: 1 }), doc.roots[0].loop.id).scale, undefined, 'the usual size is not stored');
    // The size draws, and an empty circle grows by the same amount as one of
    // the usual size when its first loop goes in.
    const radius = d => draw(d).loops.find(r => r.loop.id === id).r;
    equal(radius(doc), L.RING * L.EMPTY_RING * 0.25);
    equal(radius(M.insert(doc, M.createLoop(), { parent: id })), L.RING * 0.25);
    ok(Math.abs(L.rootBounds(doc, doc.roots[1]).right - 200 - L.RING * L.EMPTY_RING * 1.1 * 0.25) < 1e-9, 'bounds follow the size');
    // Moving keeps it; a move to the canvas may give another.
    equal(M.findRoot(M.move(doc, id, { x: 1000, y: 10, open: false }), id).scale, 0.25);
    equal(M.findRoot(M.moveGroup(doc, [id], { spots: new Map([[id, { x: 5, y: 5, open: false }]]) }), id).scale, 0.25);
    // Files keep it, with a higher version, and drop nonsense.
    const file = M.serialize(doc), read = M.parse(file).doc;
    ok(JSON.parse(file).version === 9 && JSON.parse(M.serialize(M.startDoc())).version < 9, 'a file with sizes is version 9');
    equal([M.findRoot(read, id).scale, M.notesOf(read)[0].scale, M.notesOf(read)[0].w], [0.25, 0.25, 55]);
    equal(M.serialize(read), file, 'saving again writes the same file');
    const hand = JSON.parse(file);
    hand.roots[1].scale = -3;
    equal(M.findRoot(M.parse(JSON.stringify(hand)).doc, id).scale, undefined);
    // A small comment can be resized down to its own minimum.
    equal(M.findNote(M.setNote(read, M.notesOf(read)[0].id, { w: 1 }), M.notesOf(read)[0].id).w, M.NOTE_MIN.w * 0.25);
  });

  test('a free-standing circle dropped on a loop becomes its sub-loop, with its content', () => {
    let doc = M.insert(M.startDoc(), M.createLoop({ label: 'Free' }), { x: 900, y: -300, open: false, scale: 0.5 });
    const free = doc.roots[1].loop.id, inner = M.createLoop({ label: 'Inner' });
    doc = M.insert(doc, inner, { parent: free });
    const loop = M.bodyOf(doc, doc.roots[0].loop).kids.find(k => k.label === 'Loop');
    ok(M.canMove(doc, free, loop.id), 'it may go there');
    const history = new M.History(doc);
    history.commit(M.move(history.doc, free, { parent: loop.id, index: 0, inside: false }));
    ok(!M.findRoot(history.doc, free) && M.findLoop(history.doc, free).parent === loop.id, 'it is a sub-loop now');
    equal(M.bodyOf(history.doc, M.findLoop(history.doc, free).loop).kids.map(k => k.label), ['Inner'], 'its content comes along');
    history.undo();
    equal(M.findRoot(history.doc, free), doc.roots[1], 'undo puts it back where it was, at its size');
    // An open line dropped on a loop closes there, like any sub-loop.
    let lines = M.insert(M.startDoc(), M.createLoop({ label: 'Path' }), { x: 900, y: -300, open: true });
    const path = lines.roots[1].loop.id, line = lines.roots[0].loop.id;
    lines = M.move(lines, path, { parent: line, index: 1 });
    equal(M.opensFree(lines, M.findLoop(lines, path).loop), false);
  });

  test('placements and lines go onto loops, lines, exits and into other placements', () => {
    // The basic scene, a closed prefab "Ring" and an open one "Path", each
    // with one placement on the canvas.
    let doc = M.startDoc();
    doc = M.insert(doc, M.createLoop({ id: 'R', label: 'Ring' }), { x: 0, y: -700, open: false });
    doc = M.createPrefab(M.insert(doc, M.createLoop({ id: 'r', label: 'In ring' }), { parent: 'R' }), 'R');
    doc = M.insert(doc, M.createLoop({ id: 'P', label: 'Path' }), { x: 900, y: -700, open: true });
    doc = M.createPrefab(M.insert(doc, M.createLoop({ id: 'p', label: 'On path' }), { parent: 'P' }), 'P');
    const [ring, path] = doc.prefabs, top = doc.roots[0].loop, kids = M.bodyOf(doc, top).kids;
    const sub = kids.find(k => k.label === 'Loop').id, point = kids.find(k => M.isCheckpoint(k) && k.kids.length), exit = point.kids[0].id;
    const history = new M.History(doc);
    // Placements already on the canvas, and new ones from the library.
    [['R', sub], ['R', exit], ['R', 'p'], ['P', sub], ['P', top.id], ['P', 'r']].forEach(([id, into]) => {
      ok(M.canMove(history.doc, id, into), id + ' may go into ' + into);
      history.commit(M.move(history.doc, id, { parent: into, index: 0 }));
      ok(M.findLoop(history.doc, id).loop.prefab && M.findLoop(history.doc, id).parent === into, id + ' is a linked placement in ' + into);
      history.undo();
      equal(history.doc, doc, 'undo restores it on the canvas');
    });
    [[ring, exit], [path, 'r'], [ring, 'p'], [path, sub]].forEach(([prefab, into]) => {
      const placement = M.createPlacement(prefab.id);
      ok(M.canInsert(doc, placement, into), prefab.label + ' may go into ' + into);
      equal(M.findLoop(M.insert(doc, placement, { parent: into, index: 0 }), placement.id).parent, into);
    });
    // Nothing goes into its own prefab, from the canvas or from the library.
    ok(!M.canMove(doc, 'R', 'r') && !M.canInsert(doc, M.createPlacement(path.id), 'p'), 'a prefab cannot contain itself');
    // A free open line goes onto a line, between its loops, and closes there.
    doc = M.insert(doc, M.createLoop({ id: 'F', label: 'Free line' }), { x: 900, y: 500, open: true });
    const between = M.move(doc, 'F', { parent: top.id, index: 2 });
    equal(M.bodyOf(between, M.findLoop(between, top.id).loop).kids.map(k => k.id).indexOf('F'), 2);
    ok(!M.opensFree(between, M.findLoop(between, 'F').loop), 'it is a closed sub-loop');
  });

  test('a line dropped on a line extends it or branches off its start', () => {
    let doc = M.insert(M.insert(M.startDoc(), M.createLoop({ id: 'main', label: 'Main' }), { x: 0, y: -900, open: true }), M.createLoop({ id: 'a', label: 'A' }), { parent: 'main' });
    doc = M.insert(M.insert(doc, M.createLoop({ id: 'free', label: 'Free' }), { x: 0, y: 900, open: true }), M.createLoop({ id: 'f1', label: 'F1' }), { parent: 'free' });
    const kids = d => M.findLoop(d, 'main').loop.kids, shape = d => kids(d).map(k => (M.isCheckpoint(k) ? 'pt' + (k.through ? '>' : '') : k.label));
    const history = new M.History(doc);
    // The later half: a checkpoint at the end, and the line's content after it.
    let joined = M.joinLine(doc, 'main', M.findLoop(doc, 'free').loop, false, false);
    history.commit(joined.doc);
    equal(shape(history.doc), ['A', 'pt>', 'F1']);
    ok(!M.findLoop(history.doc, 'free') && joined.holder === 'main', 'the dropped line is used up');
    history.undo();
    equal(history.doc, doc, 'undo restores both lines');
    // The earlier half: a checkpoint at the start, with the line as its exit.
    joined = M.joinLine(doc, 'main', M.findLoop(doc, 'free').loop, false, true);
    equal(shape(joined.doc), ['pt', 'A']);
    ok(M.isExit(joined.doc, 'free') && M.findLoop(joined.doc, 'free').parent === joined.point && !M.findRoot(joined.doc, 'free'), 'it is an exit');
    equal(M.findLoop(joined.doc, 'free').loop.kids.map(k => k.label), ['F1']);
    // Checkpoints already at the ends are used, so no second dot appears.
    const start = kids(doc).length ? M.insert(doc, M.createCheckpoint({ id: 's' }), { parent: 'main', index: 0 }) : doc;
    equal(M.joinLine(start, 'main', M.createLoop(), true, true).point, 's');
    const basic = start.roots[0].loop, end = M.bodyOf(start, basic).kids.slice(-1)[0];
    equal(M.joinLine(start, basic.id, M.createLoop(), true, false).point, end.id);
    // An open placement branches off as a linked placement; an exit is a line too.
    const withPath = M.createPrefab(doc, 'free'), placement = M.createPlacement(withPath.prefabs[0].id);
    const branched = M.joinLine(withPath, 'main', placement, true, true).doc;
    ok(M.findLoop(branched, placement.id).loop.prefab && M.isExit(branched, placement.id), 'a placement exit stays linked');
    ok(draw(branched, { x: 0, y: -900, z: 1 }).byKey.get('main/' + M.findLoop(branched, placement.id).parent + '/' + placement.id), 'and is drawn');
    const longer = M.joinLine(joined.doc, 'free', M.createLoop(), true, false).doc;
    equal(M.findLoop(longer, 'free').loop.kids.map(k => (M.isCheckpoint(k) ? 'pt>' : k.label)), ['F1', 'pt>']);
  });

  test('a line dropped on the later half extends the line past a checkpoint, in one undo step', () => {
    let doc = M.insert(M.insert(M.startDoc(), M.createLoop({ id: 'main', label: 'Main' }), { x: 0, y: -900, open: true }), M.createLoop({ id: 'a', label: 'A' }), { parent: 'main' });
    doc = M.insert(doc, M.createLoop({ id: 'b', label: 'B' }), { parent: 'main' });
    const shape = d => M.findLoop(d, 'main').loop.kids.map(k => (M.isCheckpoint(k) ? 'pt' + (k.through ? '>' : '') : k.label));
    // A new line from the library: a checkpoint at the end, and the line goes on.
    const fresh = M.createLoop({ label: 'New' }), history = new M.History(doc);
    let joined = M.joinLine(doc, 'main', fresh, true, false, 'kept');
    history.commit(joined.doc);
    equal(shape(history.doc), ['A', 'B', 'pt>']);
    equal(joined.point, 'kept', 'the checkpoint takes the ID the drag keeps');
    equal(M.findLoop(M.joinLine(doc, 'main', fresh, true, false, 'kept').doc, 'kept').loop.id, 'kept', 'every preview of the drag shows the same checkpoint');
    history.undo();
    equal(history.doc, doc, 'undo removes the checkpoint again');
    // A line that ends in a checkpoint goes on past it, with no second dot.
    const ended = M.insert(doc, M.createCheckpoint({ id: 'goal', label: 'Goal' }), { parent: 'main' });
    joined = M.joinLine(ended, 'main', M.createLoop({ label: 'Q', kids: [M.createLoop({ label: 'C' })] }), true, false, 'unused');
    equal(joined.point, 'goal');
    equal(shape(joined.doc), ['A', 'B', 'pt>', 'C']);
    // An open prefab placement extends the line with fresh copies of its loops;
    // the prefab and its other placements stay as they were.
    let withPrefab = M.insert(doc, M.createLoop({ id: 'free', label: 'Free' }), { x: 0, y: 0, open: true });
    withPrefab = M.insert(withPrefab, M.createLoop({ id: 'f1', label: 'F1' }), { parent: 'free' });
    withPrefab = M.createPrefab(withPrefab, 'free');
    const placement = M.createPlacement(withPrefab.prefabs[0].id);
    const extended = M.joinLine(withPrefab, 'main', placement, true, false, 'p').doc;
    equal(shape(extended), ['A', 'B', 'pt>', 'F1']);
    ok(M.findLoop(extended, 'main').loop.kids[3].id !== 'f1', 'the loops are copies');
    equal(M.findPrefab(extended, withPrefab.prefabs[0].id).kids.map(k => k.label), ['F1'], 'the prefab is unchanged');
  });

  test('a line joins at a checkpoint only where it is the start or the end', () => {
    let doc = M.insert(M.startDoc(), M.createLoop({ id: 'main', label: 'Main' }), { x: 0, y: -900, open: true });
    doc = M.insert(doc, M.createCheckpoint({ id: 'p' }), { parent: 'main' });
    doc = M.insert(doc, M.createLoop({ id: 'x', label: 'X' }), { parent: 'p' });
    doc = M.insert(doc, M.createCheckpoint({ id: 'xend', label: 'Alternate End' }), { parent: 'x' });
    // An exit's only checkpoint is its end, not its start: a branch from the
    // exit's earlier half gets a new checkpoint at the exit's start.
    let joined = M.joinLine(doc, 'x', M.createLoop({ id: 'q' }), true, true, 'new');
    equal(joined.point, 'new');
    equal(M.findLoop(joined.doc, 'x').loop.kids.map(k => k.id), ['new', 'xend']);
    equal(M.findLoop(joined.doc, 'xend').loop.kids, [], 'the end has no exit');
    // On its later half it goes on past that end.
    joined = M.joinLine(doc, 'x', M.createLoop({ id: 'q' }), true, false, 'new');
    equal(joined.point, 'xend');
    // A lone checkpoint on a line is its start, unless it is the end.
    let lone = M.insert(M.startDoc(), M.createLoop({ id: 'l', label: 'L' }), { x: 0, y: -900, open: true });
    lone = M.insert(lone, M.createCheckpoint({ id: 'only' }), { parent: 'l' });
    equal(M.joinLine(lone, 'l', M.createLoop(), true, true, 'new').point, 'only');
    equal(M.joinLine(lone, 'l', M.createLoop(), true, false, 'new').point, 'new');
    const asEnd = M.setEnd(lone, 'only', true);
    equal(M.joinLine(asEnd, 'l', M.createLoop(), true, false, 'new').point, 'only');
    equal(M.joinLine(asEnd, 'l', M.createLoop(), true, true, 'new').point, 'new');
    // A last checkpoint that goes on is not the end.
    const goesOn = M.setThrough(M.insert(M.insert(lone, M.createLoop({ id: 'a', label: 'A' }), { parent: 'l', index: 0 }), M.createCheckpoint({ id: 'last' }), { parent: 'l' }), 'last', true);
    joined = M.joinLine(goesOn, 'l', M.createLoop(), true, false, 'new');
    equal(joined.point, 'new');
    equal(M.findLoop(joined.doc, 'l').loop.kids.slice(-2).map(k => k.id), ['last', 'new']);
  });

  test('a line joins an exit that is a prefab placement at its real start or end', () => {
    // The prefab is placed twice: as a free line and as an exit. Its body is
    // shared, so the caller says which of the two the line was dropped on.
    let doc = M.insert(M.startDoc(), M.createLoop({ id: 'main', label: 'Main' }), { x: 0, y: -900, open: true });
    doc = M.insert(doc, M.createCheckpoint({ id: 'p' }), { parent: 'main' });
    doc = M.insert(doc, M.createLoop({ id: 'x', label: 'X' }), { x: 0, y: 900, open: true });
    doc = M.insert(doc, M.createCheckpoint({ id: 'xend', label: 'Alternate End' }), { parent: 'x' });
    doc = M.createPrefab(doc, 'x');
    const prefab = doc.prefabs[0].id, exit = M.createPlacement(prefab);
    doc = M.insert(doc, exit, { parent: 'p' });
    ok(M.isExit(doc, exit.id), 'the placement is an exit');
    // On the exit's earlier half, the branch gets a new checkpoint at its start.
    let joined = M.joinLine(doc, prefab, M.createLoop({ id: 'q' }), true, true, 'new', true);
    equal(joined.point, 'new');
    equal(M.findPrefab(joined.doc, prefab).kids.map(k => k.id), ['new', 'xend']);
    equal(M.findLoop(joined.doc, 'xend').loop.kids, [], 'the end has no exit');
    // On its later half, the line goes on past the exit's end.
    joined = M.joinLine(doc, prefab, M.createLoop({ id: 'q', kids: [M.createLoop({ label: 'C' })] }), true, false, 'new', true);
    equal(joined.point, 'xend');
    equal(M.findPrefab(joined.doc, prefab).kids.map(k => k.label), ['Alternate End', 'C']);
    // The free placement of the same prefab starts at that checkpoint.
    equal(M.joinLine(doc, prefab, M.createLoop(), true, true, 'new', false).point, 'xend');
  });

  test('a line grows with its points from its start, and shrinks back when they go', () => {
    const lineOf = n => M.insert(M.createDoc(), loop('A', Array.from({ length: n }, (_, i) => loop('k' + i))), { x: 0, y: 0, open: true });
    const wide = { w: 6000, h: 800 }, view = { x: 2700, y: 0, z: 1 };
    const sceneOf = doc => L.buildScene(doc, view, wide, null);
    const scenes = [1, 2, 3, 6].map(n => sceneOf(lineOf(n))), rec = scene => scene.byKey.get('A');
    equal(scenes.slice(0, 2).map(scene => rec(scene).rim.L), [L.LINE, L.LINE], 'up to two loops a line keeps its usual length');
    ok(rec(scenes[2]).rim.L > L.LINE && rec(scenes[3]).rim.L > rec(scenes[2]).rim.L, 'more loops make it longer');
    equal(scenes.map(scene => rec(scene).rim.at(0).p), scenes.map(() => rec(scenes[0]).rim.at(0).p), 'its start stays in place');
    const sizes = scenes.map(scene => scene.byKey.get('A/k0').r);
    equal(sizes, sizes.map(() => sizes[0]), 'its loops keep their size');
    // Taking loops away shrinks it again.
    let doc = lineOf(6);
    ['k5', 'k4', 'k3', 'k2'].forEach(id => { doc = M.remove(doc, id); });
    equal(rec(sceneOf(doc)).rim.L, L.LINE, 'back to its usual length');
    // Positions, bounds and hit tests follow the length.
    const long = lineOf(6), end = rec(scenes[3]).rim.at(rec(scenes[3]).rim.L).p;
    const at = L.locate(long, ['A', 'k5']), drawn = scenes[3].byKey.get('A/k5');
    ok(Math.abs(at.x - (drawn.C[0] - wide.w / 2 + view.x)) < 1e-6, 'locate() finds the last loop');
    ok(L.locate(long, ['A']).L > L.LINE, 'locate() gives the length');
    ok(L.rootBounds(long, long.roots[0]).right > end[0] - wide.w / 2 + view.x, 'the bounds reach its end');
    equal(L.pointerOn(rec(scenes[3]), end).v, 1, 'its end is the end for dragging');
  });

  test('an exit grows with its points like a line, and shrinks back when they go', () => {
    // The exit of the starting scene, with n loops before its checkpoint.
    const withLoops = n => {
      let doc = M.startDoc();
      const line = doc.roots[0].loop, ex = line.kids[2].kids[0];
      for (let i = 0; i < n; i++) doc = M.insert(doc, loop('n' + i), { parent: ex.id, index: i });
      return { doc, key: [line.id, line.kids[2].id, ex.id].join('/'), ex: ex.id };
    };
    const wide = { w: 8000, h: 1200 }, view = { x: 3600, y: 0, z: 1 };
    const sceneOf = doc => L.buildScene(doc, view, wide, null);
    const made = [0, 1, 2, 3, 6].map(withLoops), scenes = made.map(m => sceneOf(m.doc));
    const recs = made.map((m, i) => scenes[i].byKey.get(m.key));
    const third = recs[0].r * 6 / 3;
    // Lining up with the line may only change its first stretch, by less than one.
    recs.slice(1).forEach((rec, i) => ok(rec.rim.L > recs[i].rim.L + third / 2, (i + 1) + ' loops make it longer'));
    const sizes = made.slice(1).map((m, i) => scenes[i + 1].byKey.get(m.key + '/n0').r);
    equal(sizes, sizes.map(() => recs[0].r * 0.5), 'its loops keep their full size');
    const at = (m, scene, id) => scene.byKey.get(m.key + '/' + id).C[0] - scene.byKey.get(m.key).rim.at(0).p[0];
    const gaps = m => { const scene = sceneOf(m.doc); return ['n0', 'n1', 'n2'].map(id => at(m, scene, id)).map((x, i, xs) => (i ? x - xs[i - 1] : x)).slice(1); };
    // Its stretches are as long as on a line on the canvas with as many loops
    // and an end, in radii. Like an exit, that line has no dot at its start.
    [3, 6].forEach(n => {
      const canvas = M.insert(M.createDoc(), loop('A', [].concat(Array.from({ length: n }, (_, i) => loop('n' + i)), [point('e')])), { x: 0, y: 0, open: true });
      const scene = sceneOf(canvas), line = scene.byKey.get('A'), x = id => scene.byKey.get('A/' + id).C[0];
      const m = withLoops(n), on = gaps(m)[0] / recs[0].r, there = (x('n1') - x('n0')) / line.r;
      ok(Math.abs(on - there) < 1e-6, 'with ' + n + ' loops its stretches are those of a line: ' + on.toFixed(3) + ' and ' + there.toFixed(3));
    });
    // A line dropped past its end adds a stretch there; the first loop stays.
    const m = made[2], end = M.findLoop(m.doc, m.ex).loop.kids.at(-1).id, joined = M.joinLine(m.doc, m.ex, M.createLoop(), true, false, 'q');
    const before = recs[2], after = sceneOf(joined.doc).byKey.get(m.key);
    ok(after.rim.L > before.rim.L + third / 2, 'a line dropped past its end makes it longer');
    ok(Math.abs(at(m, sceneOf(joined.doc), 'n0') - at(m, scenes[2], 'n0')) < 1, 'and leaves its first loop where it was');
    ok(M.findLoop(joined.doc, end).loop.through, 'its checkpoint goes on');
    // Taking loops away shrinks it again.
    let doc = made[4].doc;
    ['n5', 'n4', 'n3', 'n2', 'n1', 'n0'].forEach(id => { doc = M.remove(doc, id); });
    ok(Math.abs(sceneOf(doc).byKey.get(made[4].key).rim.L - recs[0].rim.L) < 1e-6, 'back to its length without loops');
    // The bounds and the position of its last loop follow its length.
    const long = made[4].doc, scene = scenes[4], last = scene.byKey.get(made[4].key + '/n5'), tip = recs[4].rim.at(recs[4].rim.L).p;
    const found = L.locate(long, made[4].key.split('/').concat('n5'));
    ok(Math.abs(found.x - (last.C[0] - wide.w / 2 + view.x)) < 1e-6, 'locate() finds its last loop');
    ok(L.rootBounds(long, long.roots[0]).right > tip[0] - wide.w / 2 + view.x, 'the bounds reach its end');
  });

  test('a long exit runs below the exits of later checkpoints instead of crossing them', () => {
    const long = loop('X', ['a', 'b', 'c', 'd', 'e'].map(id => loop(id)).concat([point('xe')]));
    const doc = M.insert(M.createDoc(), loop('A', [point('s'), loop('m'), exits(point('p'), [long]), exits(point('q'), [loop('Y', [loop('f'), point('ye')])]), point('e')]), { x: 0, y: 0, open: true });
    const scene = L.buildScene(doc, { x: 600, y: 0, z: 1 }, { w: 3000, h: 1200 }, null);
    const line = scene.byKey.get('A'), x = scene.byKey.get('A/p/X'), y = scene.byKey.get('A/q/Y');
    ok(x.rim.at(0).p[1] > y.rim.at(0).p[1], 'the earlier exit runs further from the line');
    // Below Y's switch, X has passed: at the x where Y's switch ends, X is deeper.
    // Straight stretches have few points, so this looks at the segments that
    // span that x.
    const end = y.rim.at(0).p, hits = [];
    x.strokes.forEach(pts => pts.forEach((b, i) => {
      const a = pts[i - 1];
      if (i && (a[0] - end[0]) * (b[0] - end[0]) <= 0 && a[0] !== b[0]) hits.push(a[1] + (b[1] - a[1]) * (end[0] - a[0]) / (b[0] - a[0]));
    }));
    ok(hits.length && hits.every(h => h > end[1]), 'and passes below where the later one starts');
    ok(line.C[1] < y.rim.at(0).p[1], 'both run below the line');
    // Exits off a line hold loops as big as the line's.
    ['A/p/X/a', 'A/q/Y/f'].forEach(key => ok(Math.abs(scene.byKey.get(key).r - scene.byKey.get('A/m').r) < 1e-6, key + ' is as big as m'));
    // Even the deep exit lines up with the line: its first arrow is across
    // from one of the line's, and its first loop from one of its points.
    const near = (x, list) => list.some(v => Math.abs(v - x) < 1e-6);
    const arrows = line.arrows.map(a => a.at.p[0]), points = ['A/q', 'A/e'].map(key => scene.byKey.get(key).C[0]);
    [x, y].forEach(exit => ok(near(exit.arrows[0].at.p[0], arrows), exit.key + ': its first arrow lines up'));
    ok(near(scene.byKey.get('A/p/X/a').C[0], points) && near(scene.byKey.get('A/q/Y/f').C[0], points), 'and its first loop');
  });

  test('a line dropped past the end of an empty line extends it at its end', () => {
    const empty = M.insert(M.createDoc(), loop('A'), { x: 0, y: 0, open: true });
    let joined = M.joinLine(empty, 'A', M.createLoop(), true, false, 'p1');
    let scene = draw(joined.doc), rec = scene.byKey.get('A'), dot = scene.byKey.get('A/p1');
    ok(dot.C[0] > rec.rim.at(0).p[0] + 1, 'the checkpoint is not at the start');
    ok(dot.C[0] < rec.rim.at(rec.rim.L).p[0] - 1, 'the line goes on past it');
    // The next drop goes on past the end again, after the first checkpoint.
    joined = M.joinLine(joined.doc, 'A', M.createLoop(), true, false, 'p2');
    equal(M.findLoop(joined.doc, 'A').loop.kids.map(k => k.id), ['p1', 'p2']);
    scene = draw(joined.doc);
    ok(scene.byKey.get('A/p1').C[0] > scene.byKey.get('A').rim.at(0).p[0] + 1, 'the first checkpoint still is not the start');
    ok(scene.byKey.get('A/p1').C[0] < scene.byKey.get('A/p2').C[0], 'in that order');
    equal(M.joinLine(joined.doc, 'A', M.createLoop(), true, true, 'b').point, 'b', 'a branch does not leave from it');
    // A branch from an empty line still leaves from its start.
    joined = M.joinLine(empty, 'A', M.createLoop({ id: 'x' }), true, true, 'b');
    scene = draw(joined.doc);
    equal(scene.byKey.get('A/b').C, scene.byKey.get('A').rim.at(0).p);
  });

  test('a line holds two points, and each one more makes it a third longer', () => {
    const wide = { w: 8000, h: 800 }, view = { x: 3700, y: 0, z: 1 };
    const sceneOf = doc => L.buildScene(doc, view, wide, null);
    const lengthOf = doc => sceneOf(doc).byKey.get('A').rim.L;
    const lineOf = kids => M.insert(M.createDoc(), loop('A', kids), { x: 0, y: 0, open: true });
    const cp = id => M.createCheckpoint({ id });
    equal([[], [loop('k0')], [loop('k0'), loop('k1')], [loop('k0'), cp('c')], [cp('a'), cp('b')]].map(kids => lengthOf(lineOf(kids))), [L.LINE, L.LINE, L.LINE, L.LINE, L.LINE], 'up to two points it keeps its length');
    // A checkpoint at the start or the end is not in between.
    equal(lengthOf(lineOf([cp('s'), loop('k0'), loop('k1'), cp('e')])), L.LINE, 'start and end do not count');
    equal(Math.round(lengthOf(lineOf([loop('k0'), cp('a'), loop('k1')]))), Math.round(L.LINE * 4 / 3), 'a third point adds a third');
    equal(Math.round(lengthOf(lineOf([loop('k0'), loop('k1'), loop('k2'), loop('k3')]))), Math.round(L.LINE * 5 / 3), 'a fourth another');
    // Its loops sit a third of a line apart, from its start.
    const scene = sceneOf(lineOf([loop('k0'), loop('k1')])), rec = scene.byKey.get('A'), x0 = rec.rim.at(0).p[0];
    equal(['A/k0', 'A/k1'].map(key => Math.round(scene.byKey.get(key).C[0] - x0)), [L.LINE / 3, 2 * L.LINE / 3], 'on the grid');
    // Extending an empty line twice gives two checkpoints and keeps its length.
    let doc = lineOf([]);
    doc = M.joinLine(doc, 'A', M.createLoop(), true, false, 'p1').doc;
    doc = M.joinLine(doc, 'A', M.createLoop(), true, false, 'p2').doc;
    equal(lengthOf(doc), L.LINE, 'extended twice');
    ok(lengthOf(M.joinLine(doc, 'A', M.createLoop(), true, false, 'p3').doc) > L.LINE, 'a third time it grows');
  });

  test('removing the first point of a line without a start keeps its start free', () => {
    const lineOf = kids => M.insert(M.createDoc(), loop('A', kids), { x: 0, y: 0, open: true });
    const cp = (id, extra) => M.createCheckpoint(Object.assign({ id }, extra));
    const startOf = doc => { const scene = draw(doc); return scene.byKey.get('A').rim.at(0).p[0]; };
    // An extended line: its first checkpoint is marked as the end.
    let doc = M.remove(lineOf([cp('c1', { end: true, through: true }), cp('c2', { through: true }), cp('c3')]), 'c1');
    ok(M.findLoop(doc, 'c2').loop.end, 'the next checkpoint is marked');
    ok(draw(doc).byKey.get('A/c2').C[0] > startOf(doc) + 1, 'and stays off the start');
    // A loop first, then a checkpoint.
    doc = M.remove(lineOf([loop('k'), cp('c'), loop('m')]), 'k');
    ok(M.findLoop(doc, 'c').loop.end, 'after a loop too');
    // A checkpoint that was the start leaves the next one to be the start.
    doc = M.remove(lineOf([cp('s'), cp('c'), loop('m')]), 's');
    ok(!M.findLoop(doc, 'c').loop.end, 'a start makes way for the next');
  });

  test('labels of any length save and load', () => {
    const long = Array.from({ length: 400 }, (_, i) => 'word' + i).join(' ') + ' ' + 'x'.repeat(2000);
    let doc = M.startDoc();
    const line = doc.roots[0].loop, first = line.kids[0];
    doc = M.setBody(doc, line.id, { label: long });
    doc = M.setAfter(doc, first.id, long);
    doc = M.setBody(doc, first.id, { label: long });
    const read = M.parse(M.serialize(doc)).doc;
    equal([M.findLoop(read, line.id).loop.label, M.findLoop(read, first.id).loop.after, M.findLoop(read, first.id).loop.label].map(text => text.length), [long.length, long.length, long.length]);
    ok(M.findLoop(read, line.id).loop.label === long, 'nothing is cut off');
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
