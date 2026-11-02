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
  d.finishQuiz(function (n) { return n < 15; });
  assert.equal(d.EC.state().placed.start, '2.7');
  d.EC.go('profileEdit', {}); d.doc.querySelector('input.typedin').value = 'Mert'; d.click(d.t('create'));
  d.EC.go('profiles');
  const levels = Array.prototype.map.call(d.doc.querySelectorAll('.plevel'), function (e) { return e.textContent; });
  assert.deepEqual(levels, ['🎯 A2.2, ' + d.t('unit') + ' 2.7', '🎯 ' + d.t('notStarted')]);
});

test('placement: missing only the B2 band starts at unit 3.1, as before', async function () {
  const d = await boot();
  d.click(d.t('placementCta'));
  assert.equal(d.finishQuiz(function (n) { return n < 20; }), 25);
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
