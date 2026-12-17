/* Kids corner: picture topics, the five games, alphabet, counting, stories, stars and stickers, and the child profile. */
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
  assert.ok(K.length >= 20);
  K.forEach(function (c) {
    assert.ok(c.id && c.pic && c.en && c.tr, c.id);
    assert.ok(c.words.length >= 8, c.id + ' has 8+ words');
    ['pic', 'en'].forEach(function (k) { assert.equal(new Set(c.words.map(function (w) { return w[k]; })).size, c.words.length, c.id + ' unique ' + k); });
    c.words.forEach(function (w) { assert.ok(w.pic && w.en && w.tr && w.ex, c.id + ' ' + w.en); });
    assert.ok([1, 2, 3].indexOf(c.group) >= 0, c.id + ' group');
    assert.ok(c.words.filter(function (w) { return /^[a-z]{3,7}$/.test(w.en); }).length >= 4, c.id + ' has words to spell');
  });
});

test('home opens the kids corner; topics and pictures speak their word', async function () {
  const d = await boot();
  d.click('🧸 ' + d.t('kidsCorner'));
  assert.equal(d.doc.querySelectorAll('[data-kid]').length, d.win.CONTENT.kids.length);
  d.doc.querySelector('[data-kid="animals"]').click();
  assert.equal(lastSpoken(d), 'Animals');
  d.doc.querySelector('.kcard[data-word="cat"]').click();
  assert.equal(lastSpoken(d), 'cat');
  assert.equal(d.doc.querySelectorAll('.kgame').length, 6, 'learn and five games');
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
  assert.equal(d.doc.querySelector('[data-kid="fruit"] .kstars').textContent, '⭐ 3/15');
  assert.equal(d.EC.state().xp, 0, 'adult progress untouched');
});

test('game: 8 rounds, with the target among 3, then 4, then 6 pictures', async function () {
  const d = await boot();
  d.doc.body.click(); d.EC.kidDelay(0);
  d.EC.go('kidsGame', { id: 'animals' });
  const seen = [];
  for (let n = 0; n < 8; n++) {
    assert.equal(d.doc.querySelector('.kprog').getAttribute('aria-label'), (n + 1) + ' / 8');
    const target = lastSpoken(d), words = Array.prototype.map.call(d.doc.querySelectorAll('.kopt'), function (b) { return b.dataset.word; });
    assert.equal(words.length, n < 3 ? 3 : n < 6 ? 4 : 6); assert.ok(words.indexOf(target) >= 0); seen.push(target);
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
  assert.equal(lv[1], '🎯 🧸 ' + d.t('kidsCorner') + ' ⭐ 3');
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

/* ---------- the other games ---------- */
async function start(view, p) { const d = await boot(); d.doc.body.click(); d.EC.kidDelay(0); d.EC.go(view, p); return d; }
function tapWord(d, w) { d.doc.querySelector('.kopt[data-word="' + w + '"]').click(); }

test('learn: one card at a time with its word and sentence, then on to the game', async function () {
  const d = await start('kidsLearn', { id: 'wild' });
  const ws = d.win.CONTENT.kids.filter(function (c) { return c.id === 'wild'; })[0].words;
  ws.forEach(function (w) {
    assert.equal(lastSpoken(d), w.en);
    d.doc.querySelector('.ksay').click(); assert.equal(lastSpoken(d), w.ex);
    d.doc.querySelector('.knext').click();
  });
  assert.ok(d.doc.querySelector('.kopts'), 'the game follows the last card');
});

test('pop: balloons score like listen and find, under their own key', async function () {
  const d = await start('kidsGame', { id: 'toys', game: 'pop' });
  while (d.doc.querySelector('.kair')) { assert.equal(d.doc.querySelectorAll('.kopt').length, 5); tapWord(d, lastSpoken(d)); await tick(); }
  assert.deepEqual(JSON.parse(JSON.stringify(d.EC.state().kids)), { 'toys:pop': 3 });
});

test('missing: the hidden picture is the answer', async function () {
  const d = await start('kidsGame', { id: 'jobs', game: 'missing' });
  const seen = function () { return Array.prototype.map.call(d.doc.querySelectorAll('button.kseen'), function (b) { return b.getAttribute('aria-label'); }); };
  for (let n = 0; n < 5; n++) {
    const before = seen(); assert.equal(before.length, 4);
    d.doc.querySelector('.khide').click();
    assert.equal(lastSpoken(d), 'What is missing?');
    const after = seen(); assert.equal(after.length, 3);
    tapWord(d, before.filter(function (w) { return after.indexOf(w) < 0; })[0]);
    await tick();
  }
  assert.equal(d.EC.state().kids['jobs:missing'], 3);
});

test('memory: a wrong pair turns back, all six pairs finish the game', async function () {
  const d = await start('kidsGame', { id: 'sea', game: 'memory' });
  const cards = Array.prototype.slice.call(d.doc.querySelectorAll('.kflip'));
  assert.equal(cards.length, 12);
  const other = cards.filter(function (b) { return b.dataset.word !== cards[0].dataset.word; })[0];
  cards[0].click(); assert.equal(lastSpoken(d), cards[0].dataset.word);
  other.click(); await tick();
  assert.equal(d.doc.querySelectorAll('.kflip.up').length, 0, 'turned back');
  const words = Array.from(new Set(cards.map(function (b) { return b.dataset.word; })));
  assert.equal(words.length, 6);
  for (const w of words) { cards.filter(function (b) { return b.dataset.word === w; }).forEach(function (b) { b.click(); }); await tick(); }
  assert.equal(d.EC.state().kids['sea:memory'], 3);
});

test('spell: letters go in order, a wrong letter is refused and costs the first try', async function () {
  const d = await start('kidsGame', { id: 'body', game: 'spell' });
  for (let n = 0; n < 5; n++) {
    const w = d.doc.querySelector('.kspell').dataset.word;
    assert.equal(lastSpoken(d), w);
    if (n < 2) {
      Array.prototype.filter.call(d.doc.querySelectorAll('.kletter'), function (b) { return b.dataset.letter !== w[0]; })[0].click();
      assert.equal(d.doc.querySelectorAll('.kslot.full').length, 0);
    }
    w.split('').forEach(function (l) { d.doc.querySelector('.kletter[data-letter="' + l + '"]:not([disabled])').click(); });
    await tick(8);
    assert.ok(d.win.spoken.indexOf('Yes! ' + w + '!') >= 0);
  }
  assert.equal(d.EC.state().kids['body:spell'], 2, '3 of 5 first time');
});

test('alphabet: 26 letters speak, the game asks for the first letter and never for X', async function () {
  const d = await start('kidsAbc');
  assert.equal(d.doc.querySelectorAll('[data-letter]').length, 26);
  d.doc.querySelector('[data-letter="Z"]').click(); assert.equal(lastSpoken(d), 'Z is for zebra.');
  d.win.CONTENT.kidsAbc.forEach(function (x) { if (x.l !== 'X') assert.equal(x.en[0].toUpperCase(), x.l); });
  d.doc.querySelector('[data-game="abc"]').click();
  while (d.doc.querySelector('.kopts')) { assert.ok(!d.doc.querySelector('.kopt[data-word="X"]')); tapWord(d, lastSpoken(d)[0].toUpperCase()); await tick(); }
  assert.equal(d.EC.state().kids.abc, 3);
});

test('counting: tapping counts aloud and the total is the answer', async function () {
  const d = await start('kidsCount');
  while (d.doc.querySelector('.kcount')) {
    assert.match(lastSpoken(d), /^How many /);
    const things = d.doc.querySelectorAll('.kthing'); assert.equal(things.length, Number(d.doc.querySelector('.kcount').dataset.n));
    things.forEach(function (b) { b.click(); });
    tapWord(d, lastSpoken(d)); await tick();
  }
  assert.equal(d.EC.state().kids.count, 3);
});

test('stories: every page is read aloud, then the questions give stars', async function () {
  const d = await start('kids');
  const st = d.win.CONTENT.kidsStories; assert.ok(st.length >= 6);
  for (const s of st) {
    d.EC.go('kidsStory', { id: s.id });
    s.pages.forEach(function (p) { assert.ok(d.doc.querySelector('.kscene.' + p.bg)); assert.equal(lastSpoken(d), p.en); assert.ok(d.text().indexOf(p.tr) >= 0); d.doc.querySelector('.knext').click(); });
    for (const q of s.q) { assert.equal(lastSpoken(d), q[0]); assert.equal(new Set(q).size, 4); tapWord(d, q[1]); await tick(); }
    assert.equal(d.EC.state().kids['story:' + s.id], 3);
  }
});

test('stickers: the fifth star opens the first one, and only once', async function () {
  const d = await start('kids');
  await play(d, 'fruit', function () { return true; });
  assert.ok(!d.doc.querySelector('.knew'));
  await play(d, 'toys', function () { return true; });
  assert.ok(d.doc.querySelector('.knew'), '6 stars'); assert.equal(lastSpoken(d), 'You have a new sticker!');
  await play(d, 'toys', function () { return true; });
  assert.ok(!d.doc.querySelector('.knew'), 'replaying adds nothing');
  d.EC.go('kidsStickers');
  assert.equal(d.doc.querySelectorAll('.ksticker:not(.locked)').length, 1);
});

test('leaving a game during the feedback pause does not speak or score afterwards', async function () {
  const d = await start('kidsGame', { id: 'food' });
  d.EC.kidDelay(20); tapWord(d, lastSpoken(d)); d.EC.go('home');
  const n = d.win.spoken.length; await tick(60);
  assert.equal(d.win.spoken.length, n);
});
