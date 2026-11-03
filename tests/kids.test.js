/* Kids corner: picture topics, tap to hear, the listen-and-find game, stars, and the child profile. */
const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./helpers');

const INDEX = 'ec_index_v2';
const tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 5); }); };

function lastSpoken(d) { return d.win.spoken[d.win.spoken.length - 1]; }
/* Play one full game. right(n) says whether round n is answered right first time. */
async function play(d, topic, right) {
  d.doc.body.click(); d.EC.kidDelay(0);
  d.EC.go('kidsGame', { id: topic });
  for (let n = 0; n < 20 && d.doc.querySelector('.kopts'); n++) {
    const target = lastSpoken(d);
    const opts = Array.prototype.slice.call(d.doc.querySelectorAll('.kopt'));
    if (!right(n)) opts.filter(function (b) { return b.dataset.word !== target; })[0].click();
    assert.equal(lastSpoken(d), target, 'the word is repeated after a wrong tap');
    opts.filter(function (b) { return b.dataset.word === target; })[0].click();
    await tick();
  }
}

test('kids content: every topic has enough distinct pictures and words', async function () {
  const d = await boot();
  const K = d.win.CONTENT.kids;
  assert.ok(K.length >= 10);
  K.forEach(function (c) {
    assert.ok(c.id && c.pic && c.en && c.tr, c.id);
    assert.ok(c.words.length >= 8, c.id + ' has 8+ words');
    ['pic', 'en'].forEach(function (k) { assert.equal(new Set(c.words.map(function (w) { return w[k]; })).size, c.words.length, c.id + ' unique ' + k); });
    c.words.forEach(function (w) { assert.ok(w.pic && w.en && w.tr, c.id + ' ' + w.en); });
  });
});

test('home opens the kids corner; topics and pictures speak their word', async function () {
  const d = await boot();
  d.click('🧸 ' + d.t('kidsCorner'));
  assert.equal(d.doc.querySelectorAll('.ktile').length, d.win.CONTENT.kids.length);
  d.doc.querySelector('[data-kid="animals"]').click();
  assert.equal(lastSpoken(d), 'Animals');
  d.doc.querySelector('.kcard[data-word="cat"]').click();
  assert.equal(lastSpoken(d), 'cat');
  assert.ok(d.has('🎮 ' + d.t('kidsPlay')));
});

test('game: all right first time gives 3 stars; a worse game never lowers the best', async function () {
  const d = await boot();
  d.click('🧸 ' + d.t('kidsCorner'));
  await play(d, 'fruit', function () { return true; });
  assert.ok(d.text().indexOf('⭐⭐⭐') >= 0);
  assert.equal(d.EC.state().kids.fruit, 3);
  await play(d, 'fruit', function () { return false; });
  assert.ok(d.text().indexOf('⭐☆☆') >= 0, 'this game scored 1 star');
  assert.equal(d.EC.state().kids.fruit, 3, 'best kept');
  assert.equal(d.json('ec_profile_' + d.EC.profileId()).kids.fruit, 3, 'saved');
  d.EC.go('kids');
  assert.equal(d.doc.querySelector('[data-kid="fruit"] .kstars').textContent, '⭐⭐⭐');
  assert.equal(d.EC.state().xp, 0, 'adult progress untouched');
});

test('game: 8 rounds, each with the target among three pictures', async function () {
  const d = await boot();
  d.doc.body.click(); d.EC.kidDelay(0);
  d.EC.go('kidsGame', { id: 'animals' });
  const seen = [];
  for (let n = 0; n < 8; n++) {
    assert.equal(d.doc.querySelector('.kprog').textContent, (n + 1) + ' / 8');
    const target = lastSpoken(d), words = Array.prototype.map.call(d.doc.querySelectorAll('.kopt'), function (b) { return b.dataset.word; });
    assert.equal(words.length, 3); assert.ok(words.indexOf(target) >= 0); seen.push(target);
    d.doc.querySelector('.kopt[data-word="' + target + '"]').click();
    await tick();
  }
  assert.equal(new Set(seen).size, 8, 'no word repeats in one game');
  assert.ok(!d.doc.querySelector('.kopts'));
});

test('child profile opens straight into the kids corner and shows stars on the picker', async function () {
  const d = await boot();
  d.EC.go('profileEdit', {});
  d.doc.querySelector('input.typedin').value = 'Elif';
  d.doc.querySelector('input.kchk').checked = true;
  d.click(d.t('create'));
  assert.ok(d.doc.querySelector('.ktile'), 'new child profile lands in the kids corner');
  const elif = d.EC.profileId();
  assert.equal(d.EC.store.meta(d.EC.ls, elif).kids, true);
  await play(d, 'colours', function () { return true; });
  d.EC.go('profiles');
  const lv = Array.prototype.map.call(d.doc.querySelectorAll('.plevel'), function (e) { return e.textContent; });
  assert.equal(lv[1], '🎯 🧸 ' + d.t('kidsCorner') + ' ⭐ 3/' + d.win.CONTENT.kids.length * 3);
  d.doc.querySelector('[data-pid="' + d.json(INDEX).profiles[0].id + '"]').click();
  assert.ok(!d.doc.querySelector('.ktile'), 'adult profile lands on home');
  d.EC.go('profiles');
  d.doc.querySelector('[data-pid="' + elif + '"]').click();
  assert.ok(d.doc.querySelector('.ktile'), 'switching to the child profile lands in the kids corner');
  const d2 = await boot({ storage: d.storage() });
  d2.doc.querySelector('[data-pid="' + elif + '"]').click();
  assert.ok(d2.doc.querySelector('.ktile'));
  d2.EC.go('profileEdit', { id: elif });
  d2.doc.querySelector('input.kchk').checked = false;
  d2.click(d2.t('saveWriting'));
  assert.equal(d2.EC.store.meta(d2.EC.ls, elif).kids, undefined, 'flag can be turned off');
});

test('kids stars count as progress for the backup reminder', async function () {
  const d = await boot();
  await play(d, 'body', function () { return true; });
  const x = d.json(INDEX); x.profiles[0].created = new Date(Date.now() - 10 * 864e5).toISOString(); d.win.localStorage.setItem(INDEX, JSON.stringify(x));
  d.EC.go('home');
  assert.ok(d.has(d.t('backupNow')));
});
