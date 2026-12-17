/* Phonics: content rules, letter sounds, blending, spelling by sound, tricky words, and the sound recordings. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { boot, ROOT } = require('./helpers');

const C = require('../js/content.js');
const tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 5); }); };
function last(d) { return d.win.spoken[d.win.spoken.length - 1]; }
async function start(view, p, opts) { const d = await boot(opts); d.doc.body.click(); d.EC.kidDelay(0); d.EC.go(view, p); return d; }
function tap(d, w) { d.doc.querySelector('.kopt[data-word="' + w + '"]').click(); }

test('every word uses only sounds taught by then, and joins up to its spelling', function () {
  const known = {};
  C.phonics.forEach(function (p) {
    p.sounds.forEach(function (s) { known[s.g] = 1; assert.ok(s.en.indexOf(s.g) >= 0, s.g + ' is in ' + s.en); });
    assert.ok(p.words.length >= 5, p.id);
    assert.equal(new Set(p.words.map(function (w) { return w.pic; })).size, p.words.length, p.id + ' distinct pictures');
    p.words.forEach(function (w) { assert.equal(w.units.join(''), w.en); w.units.forEach(function (g) { assert.ok(known[g], w.en + ' uses ' + g + ' too early'); }); });
  });
});

test('every sound has a recording', function () {
  C.phonicsSounds().forEach(function (s) { assert.ok(fs.statSync(path.join(ROOT, 'audio', 'sounds', s + '.mp3')).size > 500, s); });
  assert.equal(fs.readdirSync(path.join(ROOT, 'audio', 'sounds')).length, C.phonicsSounds().length, 'no stale files');
  assert.ok(/sounds/.test(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8')), 'cached for offline use');
});

test('a letter plays its sound file, in any voice setting; the picture says the word', async function () {
  const d = await start('kidsPhonics', {}, { before: function (win) {
    win.played = [];
    win.fetch = function () { return Promise.resolve({ ok: true, blob: function () { return Promise.resolve(new win.Blob(['x'])); } }); };
    win.HTMLMediaElement.prototype.play = function () { if (this.src.indexOf('data:') !== 0) win.played.push(this.dataset.text); return Promise.resolve(); };
    win.HTMLMediaElement.prototype.pause = function () {};
  } });
  assert.equal(d.doc.querySelectorAll('[data-set]').length, C.phonics.length + 1);
  d.doc.querySelector('[data-set="2"]').click();
  d.doc.querySelector('[data-g="ck"]').click(); await tick(20);
  assert.equal(d.win.played.pop(), '/k/');
  d.EC.state().audio = 'device';
  d.doc.querySelector('[data-g="r"]').click(); await tick(20);
  assert.equal(d.win.played.pop(), '/r/');
  d.doc.querySelector('[data-word="rabbit"]').click();
  assert.equal(last(d), 'rabbit');
});

test('find the sound: no two choices share a sound; without recordings the example word is spoken', async function () {
  const d = await start('kidsSetGame', { id: '3', game: 'sound' });
  const words = {}; C.phonics.forEach(function (p) { p.sounds.forEach(function (s) { if (!words[s.s]) words[s.s] = s.en; }); });
  while (d.doc.querySelector('.kopts')) {
    const opts = Array.prototype.map.call(d.doc.querySelectorAll('.kopt'), function (b) { return b.dataset.word; });
    assert.equal(new Set(opts.map(function (g) { return C.phonicsSound[g]; })).size, opts.length, opts.join());
    tap(d, opts.filter(function (g) { return words[C.phonicsSound[g]] === last(d); })[0]); await tick();
  }
  assert.equal(d.EC.state().kids['ph3:sound'], 3);
});

test('blend: the tiles spell the answer', async function () {
  for (const p of C.phonics) {
    const d = await start('kidsSetGame', { id: p.id, game: 'blend' });
    while (d.doc.querySelector('.kopts')) {
      const w = Array.prototype.map.call(d.doc.querySelectorAll('.kletter'), function (b) { return b.dataset.g; }).join('');
      assert.equal(d.doc.querySelectorAll('.kopt').length, 3);
      tap(d, w); await tick();
    }
    assert.equal(d.EC.state().kids['ph' + p.id + ':blend'], 3);
  }
});

test('spell with sounds: letter groups stay together and two extra letters do not belong', async function () {
  const d = await start('kidsSetGame', { id: '4', game: 'spell' });
  for (let n = 0; n < 5; n++) {
    const w = C.phonics[3].words.filter(function (x) { return x.en === d.doc.querySelector('.kspell').dataset.word; })[0];
    assert.equal(d.doc.querySelectorAll('.kletter').length, w.units.length + 2);
    w.units.forEach(function (g) { d.doc.querySelector('.kletter[data-letter="' + g + '"]:not([disabled])').click(); });
    await tick(8);
    assert.ok(d.win.spoken.indexOf('Yes! ' + w.en + '!') >= 0);
  }
  assert.equal(d.EC.state().kids['ph4:spell'], 3);
});

test('tricky words: hear it, find it', async function () {
  const d = await start('kidsTricky');
  d.doc.querySelector('.kcard[data-word="said"]').click(); assert.equal(last(d), 'said');
  d.doc.querySelector('[data-game="tricky"]').click();
  while (d.doc.querySelector('.kopts')) { tap(d, last(d)); await tick(); }
  assert.equal(d.EC.state().kids.tricky, 3);
});

test('blend: answering early stops the remaining sounds', async function () {
  const d = await start('kidsSetGame', { id: '5', game: 'blend' });
  d.EC.kidDelay(30); d.EC.go('kidsSetGame', { id: '5', game: 'blend' });
  const w = Array.prototype.map.call(d.doc.querySelectorAll('.kletter'), function (b) { return b.dataset.g; }).join('');
  tap(d, w);
  assert.equal(last(d), 'Yes! ' + w + '!');
  await tick(15);
  assert.equal(last(d), 'Yes! ' + w + '!');
});
