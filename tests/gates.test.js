/* Stage gates from the assessment plan, compact mode and the weekly real-life task. */
const test = require('node:test');
const assert = require('node:assert');
const { boot, doUnit, doGate, writeAndSave } = require('./helpers');

/* Mark every unit of a stage (or level) as done without playing it, then open that gate. */
function wrongFirst(d, n) { let left = n; return function () { if (left > 0 && d.EC.cur.type !== 'match') { left--; return false; } return true; }; }
function openGate(d, g) {
  const S = d.EC.state();
  d.win.CONTENT.units.forEach(function (u) {
    if (g.indexOf('.') >= 0 ? u.stage === g : u.stage.split('.')[0] === g) S.units[u.id] = { done: true, steps: {} };
  });
  d.EC.go('exams');
  const card = Array.prototype.filter.call(d.doc.querySelectorAll('.card'), function (c) { const x = c.querySelector('h3'); return x && x.textContent.split(' ')[0] === g; })[0];
  assert.ok(card, 'card for ' + g);
  const b = Array.prototype.filter.call(card.querySelectorAll('button'), function (x) { return x.textContent === d.t('start'); })[0];
  assert.ok(b, g + ' is open');
  b.click();
}

test('content: full gates have a fresh reading with 4 questions and 10 can-do statements in both languages', async function () {
  const d = await boot();
  const C = d.win.CONTENT;
  ['A1', 'A2', 'B1', 'B2'].forEach(function (g) {
    const s = C.stages[g];
    assert.equal(s.reading.questions.length, 4, g);
    s.reading.questions.forEach(function (q, i) { assert.deepEqual(C.validateQuestion(q, g + ' reading ' + i), []); });
    assert.equal(s.cando.length, 10, g);
    s.cando.forEach(function (c) { assert.ok(c[0] && c[1], g); assert.notEqual(c[0], c[1]); });
    C.units.forEach(function (u) { assert.notEqual(u.reading && u.reading.text, s.reading.text, 'reading text is not one the learner has seen'); });
  });
  assert.equal(C.microTasks.length, 7);
});

test('short gate A2.1: opens after the A2.1 units only, 15 items and one spoken task, no writing or can-do', async function () {
  const d = await boot();
  d.EC.go('exams');
  assert.ok(!d.has(d.t('start')), 'nothing open yet');
  openGate(d, 'A2.1');
  assert.equal(d.finishQuiz(true), 16, '15 items run straight into 1 spoken task');
  assert.ok(!d.doc.querySelector('textarea'));
  assert.ok(d.text().indexOf(d.t('examPassed')) >= 0);
  assert.ok(d.EC.state().exams['A2.1'].passed);
  assert.ok(!d.EC.state().exams.A2, 'the full A2 gate is separate');
});

test('Stage 0 gate is 10 quick items', async function () {
  const d = await boot();
  doUnit(d, '0.1'); doUnit(d, '0.2');
  d.EC.go('exams');
  d.click(d.t('start'));
  assert.equal(d.finishQuiz(true), 13, '10 items run straight into 3 spoken sentences');
});

test('full gate runs items, reading, speaking, writing and can-do, and records each part', async function () {
  const d = await boot();
  openGate(d, 'A1');
  assert.equal(d.finishQuiz(true), 20);
  assert.ok(d.text().indexOf('A note from Sara') >= 0, 'fresh reading text shown');
  d.click(d.t('answerQs'));
  assert.equal(d.finishQuiz(true), 7, '4 reading questions run straight into 3 spoken sentences');
  writeAndSave(d);
  const boxes = d.doc.querySelectorAll('input.kchk');
  assert.equal(boxes.length, 10);
  boxes.forEach(function (b, i) { b.checked = i < 8; });
  d.click(d.t('finish'));
  const rec = d.EC.state().exams.A1;
  assert.deepEqual([rec.a, rec.r, rec.rN, rec.speak, rec.speakN, rec.writing, rec.cando, rec.candoN, rec.passed], [100, 4, 4, 3, 3, true, 8, 10, true]);
});

test('full gate fails below 80% on the can-do list or on items, and names the weak areas', async function () {
  const d = await boot();
  openGate(d, 'A1');
  d.finishQuiz(true);
  d.click(d.t('answerQs')); d.finishQuiz(true);
  d.finishQuiz(true);
  writeAndSave(d);
  d.doc.querySelectorAll('input.kchk').forEach(function (b, i) { b.checked = i < 7; });
  d.click(d.t('finish'));
  assert.equal(d.EC.state().exams.A1.passed, false, '7 of 10 can-do is not enough');

  const e = await boot();
  openGate(e, 'A2');
  e.finishQuiz(wrongFirst(e, 8));
  e.click(e.t('answerQs')); e.finishQuiz(true);
  e.finishQuiz(true);
  writeAndSave(e);
  e.doc.querySelectorAll('input.kchk').forEach(function (b) { b.checked = true; });
  e.click(e.t('finish'));
  assert.equal(e.EC.state().exams.A2.passed, false, '16 of 24 items is not enough');
  assert.ok(e.text().indexOf(e.t('weakAreas')) >= 0, 'weak areas named');
  assert.ok(e.text().indexOf(e.t('examFail')) >= 0);
});

test('compact mode: 4 of 5 skips the unit and queues its words; fewer keeps it; hidden once started', async function () {
  const d = await boot();
  d.EC.go('unit', { id: '0.1' });
  d.click('⚡ ' + d.t('compactCheck'));
  assert.equal(d.finishQuiz(wrongFirst(d, 1)), 5);
  const S = d.EC.state();
  assert.ok(S.units['0.1'].skipped, 'skipped');
  assert.ok(Object.keys(S.srs).some(function (k) { return k.indexOf('0.1:') === 0; }), 'words go to review');
  d.EC.go('path');
  assert.ok(d.doc.querySelector('.unit.cur').textContent.indexOf('0.2') === 0, 'next unit is current');

  d.EC.go('unit', { id: '0.2' });
  d.click('⚡ ' + d.t('compactCheck'));
  d.finishQuiz(wrongFirst(d, 2));
  assert.ok(!S.units['0.2'] || !S.units['0.2'].skipped, 'two wrong keeps the unit');
  assert.ok(d.has(new RegExp(d.t('vocab') + '$')), 'back on the unit screen');

  d.EC.go('unit', { id: '0.2' });
  d.click(new RegExp(d.t('grammar') + '$')); d.click(d.t('understood'));
  assert.ok(!d.has('⚡ ' + d.t('compactCheck')), 'no skip once the unit is started');
});

test('weekly real-life task appears after starting, can be marked done once, and stays hidden for child profiles', async function () {
  const d = await boot();
  d.EC.go('home');
  assert.ok(!d.has(d.t('microDo')), 'not before the learner has started');
  doUnit(d, '0.1');
  d.EC.go('home');
  const xp = d.EC.state().xp;
  d.click(d.t('microDo'));
  assert.equal(d.EC.state().xp, xp + 20);
  assert.ok(!d.has(d.t('microDo')));
  assert.ok(d.text().indexOf(d.t('microDone')) >= 0);
  const e = await boot();
  e.EC.go('profileEdit', {});
  e.doc.querySelector('input.typedin').value = 'Elif';
  e.doc.querySelector('input.kchk').checked = true;
  e.click(e.t('create'));
  e.EC.state().units['0.1'] = { done: true, steps: {} };
  e.EC.go('home');
  assert.ok(!e.has(e.t('microDo')));
});
