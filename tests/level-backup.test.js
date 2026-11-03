/* Level line on the profile picker, the weekly backup reminder, and the fifth placement band. */
const test = require('node:test');
const assert = require('node:assert');
const { boot, doUnit } = require('./helpers');

const INDEX = 'ec_index_v2';
const DAY = 864e5;

function ago(days) { return new Date(Date.now() - days * DAY).toISOString(); }
function setMeta(d, patch) {
  const x = d.json(INDEX);
  Object.assign(x.profiles.filter(function (p) { return p.id === d.EC.profileId(); })[0], patch);
  d.win.localStorage.setItem(INDEX, JSON.stringify(x));
}
function reminder(d) {
  d.EC.go('home');
  return d.has(d.t('backupNow'));
}

test('picker cards show each profile\'s stage and next unit', async function () {
  const d = await boot();
  d.click(d.t('placementCta'));
  d.finishQuiz(function (n) { return n < 3 * d.win.CONTENT.placementDraw; });
  assert.equal(d.EC.state().placed.start, '2.7');
  d.EC.go('profileEdit', {}); d.doc.querySelector('input.typedin').value = 'Mert'; d.click(d.t('create'));
  d.EC.go('profiles');
  const levels = Array.prototype.map.call(d.doc.querySelectorAll('.plevel'), function (e) { return e.textContent; });
  assert.deepEqual(levels, ['🎯 A2.2, ' + d.t('unit') + ' 2.7', '🎯 ' + d.t('notStarted')]);
});

test('placement: missing only the B2 band starts at unit 3.1, as before', async function () {
  const d = await boot();
  d.click(d.t('placementCta'));
  assert.equal(d.finishQuiz(function (n) { return n < 4 * d.win.CONTENT.placementDraw; }), 5 * d.win.CONTENT.placementDraw);
  assert.equal(d.EC.state().placed.start, '3.1');
});

test('no backup reminder for a new profile or one without progress', async function () {
  const d = await boot();
  assert.ok(!reminder(d), 'no progress yet');
  doUnit(d, '0.1');
  assert.ok(!reminder(d), 'profile created today');
  setMeta(d, { created: ago(10) });
  d.EC.state().xp = 0;
  assert.ok(!reminder(d), 'old profile but no progress');
});

test('backup reminder: never backed up, back up now clears it, comes back after a week', async function () {
  const d = await boot();
  doUnit(d, '0.1');
  setMeta(d, { created: ago(10) });
  assert.ok(reminder(d));
  assert.ok(d.text().indexOf(d.t('backupNever')) >= 0);
  d.click(d.t('backupNow'));
  assert.match(d.win.lastDownload, /^english-coach-profile-1-.*\.json$/);
  assert.ok(Date.now() - Date.parse(d.EC.store.meta(d.EC.ls, d.EC.profileId()).backupAt) < 60000);
  assert.ok(!reminder(d), 'cleared after backing up');
  setMeta(d, { backupAt: ago(8) });
  assert.ok(reminder(d));
  assert.ok(d.text().indexOf(d.t('backupDue')) >= 0);
  d.click(d.t('later'));
  assert.ok(!reminder(d), 'Later hides it for this session');
  const d2 = await boot({ storage: d.storage() });
  assert.ok(reminder(d2), 'shows again after reopening the app');
});

test('backing up from Settings, exporting all, and importing all count as a backup', async function () {
  const d = await boot();
  doUnit(d, '0.1');
  d.EC.go('profileEdit', {}); d.doc.querySelector('input.typedin').value = 'Mert'; d.click(d.t('create'));
  d.EC.go('settings');
  d.click(new RegExp(d.t('backupAll').replace(/[()]/g, '.') + '$'));
  assert.ok(d.json(INDEX).profiles.every(function (p) { return p.backupAt; }), 'export all marks every profile');
  const file = JSON.stringify(d.EC.store.exportAll(d.EC.ls));
  const e = await boot();
  const parsed = e.EC.store.parseBackup(JSON.parse(file));
  const ids = e.EC.store.importBackup(e.EC.ls, parsed, 'new');
  ids.forEach(function (id) { assert.ok(e.EC.store.meta(e.EC.ls, id).backupAt, 'imported profiles count as backed up'); });
});

test('placement draws a random set from a large pool per band and avoids last attempt\'s questions', async function () {
  const d = await boot();
  const P = d.win.CONTENT.placement, D = d.win.CONTENT.placementDraw;
  P.forEach(function (band, i) {
    assert.ok(band.length >= 20, 'band ' + i + ' has a pool of 20+');
    const keys = band.map(function (q) { return q.q + '|' + (q.words || []).join(' '); });
    assert.equal(new Set(keys).size, band.length, 'band ' + i + ' has no duplicate questions');
  });
  function attempt() {
    d.EC.go('exams');
    d.click(d.EC.state().placed ? d.t('retry') : d.t('placementCta'));
    const asked = [];
    d.finishQuiz(function () { asked.push(d.EC.cur.q + '|' + (d.EC.cur.words || []).join(' ')); return true; });
    return asked;
  }
  const a = attempt(), b = attempt();
  assert.equal(a.length, 5 * D);
  assert.equal(a.filter(function (k) { return b.indexOf(k) >= 0; }).length, 0, 'second attempt repeats none of the first');
  const firstBand = a.slice(0, D), pool0 = P[0].map(function (q) { return q.q + '|' + (q.words || []).join(' '); });
  assert.ok(firstBand.every(function (k) { return pool0.indexOf(k) >= 0; }), 'band 0 questions come from the band 0 pool');
});

test('placement: one mistake per band still passes, two do not', async function () {
  const d = await boot();
  const D = d.win.CONTENT.placementDraw;
  d.click(d.t('placementCta'));
  d.finishQuiz(function (n) { return n % D !== 0 || n >= D; });
  assert.notEqual(d.EC.state().placed.start, '0.1', 'one wrong in band 0 passes');
  const e = await boot();
  e.click(e.t('placementCta'));
  e.finishQuiz(function (n) { return n >= 2; });
  assert.equal(e.EC.state().placed.start, '0.1', 'two wrong in band 0 fails');
});
