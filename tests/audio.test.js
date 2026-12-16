/* Recorded voices: coverage of the generated audio, playback, the Settings choice, fallback to the device voice, prefetch. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { boot, ROOT, readPack } = require('./helpers');

const tick = function (ms) { return new Promise(function (r) { setTimeout(r, ms || 10); }); };

/* Stub fetch and media playback; record what was fetched and played. */
function withAudio(opts) {
  opts = opts || {};
  return {
    before: function (win) {
      win.fetched = []; win.played = [];
      win.fetch = function (url) {
        win.fetched.push(String(url));
        if (opts.fail) return Promise.reject(new Error('offline'));
        return Promise.resolve({ ok: true, status: 200, blob: function () { return Promise.resolve(new win.Blob(['mp3'])); } });
      };
      win.HTMLMediaElement.prototype.play = function () { if (this.src.indexOf('data:') === 0) return Promise.resolve(); win.played.push({ text: this.dataset.text, rate: this.playbackRate, src: this.src }); return Promise.resolve(); };
      win.HTMLMediaElement.prototype.pause = function () {};
    }
  };
}
function manifest() {
  const ctx = { window: {} };
  require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'audio-manifest.js'), 'utf8'), ctx);
  return ctx.window.EC_AUDIO;
}

test('every spoken text has a recording in every voice, and every listed recording exists', function () {
  const C = require('../js/content.js');
  const groups = C.audioGroups(), keys = {};
  Object.keys(groups).forEach(function (g) { groups[g].forEach(function (t) { keys[C.audioKey(t)] = t; }); });
  const m = manifest();
  assert.ok(m.voices.length >= 2, 'at least two recorded voices');
  m.voices.forEach(function (v) {
    const have = {}; v.keys.forEach(function (k) { have[k] = 1; });
    const missing = Object.keys(keys).filter(function (k) { return !have[k]; });
    assert.equal(missing.length, 0, v.id + ' is missing ' + missing.length + ' recordings, e.g. "' + (keys[missing[0]] || '') + '": run tools/make-audio.py');
    v.keys.forEach(function (k) { assert.ok(keys[k], v.id + ' lists a stale key ' + k); assert.ok(fs.existsSync(path.join(ROOT, 'audio', v.id, k + '.mp3')), v.id + '/' + k + '.mp3 on disk'); });
  });
});

test('deploy configs publish the audio folder', function () {
  ['.github/workflows/pages.yml', 'netlify.toml'].forEach(function (f) {
    assert.match(fs.readFileSync(path.join(ROOT, f), 'utf8'), /cp -r [^\n]*\saudio\s/, f);
  });
});

test('a recorded text plays the recording at the chosen speed; slow plays slower', async function () {
  const d = await boot(withAudio());
  assert.equal(d.EC.state().audio, 'emma', 'recorded voice is the default');
  d.EC.go('unit', { id: '0.2' });
  d.click(new RegExp(d.t('vocab') + '$'));
  const word = d.doc.querySelector('.say').textContent;
  assert.ok(d.EC.recUrl(word), 'the first word has a recording');
  d.click('🔊 ' + d.t('listen'));
  await tick();
  const last = d.win.played[d.win.played.length - 1];
  assert.equal(last.text, word);
  assert.equal(last.src, 'blob:test');
  assert.equal(last.rate, 1, 'default speed 0.9 plays the recording at its natural speed');
  const before = d.win.spoken.length;
  d.click('🐢 ' + d.t('slow'));
  await tick();
  assert.ok(Math.abs(d.win.played[d.win.played.length - 1].rate - 0.6 / 0.9) < 1e-9);
  assert.equal(d.win.spoken.length, before, 'the device voice did not speak');
});

test('choosing the device voice in Settings uses the browser voice', async function () {
  const d = await boot(withAudio());
  d.EC.go('settings');
  d.doc.querySelector('select[data-role="audio"]').value = 'device';
  d.click(d.t('saveWriting'));
  assert.equal(d.EC.state().audio, 'device');
  d.EC.go('kidsTopic', { id: 'animals' });
  d.doc.querySelector('.kcard[data-word="dog"]').click();
  await tick();
  assert.equal(d.win.spoken[d.win.spoken.length - 1], 'dog');
  assert.equal(d.win.played.length, 0, 'no recording played');
  d.EC.go('settings');
  const opts = Array.prototype.map.call(d.doc.querySelector('select[data-role="audio"]').options, function (o) { return o.value; });
  assert.deepEqual(opts, manifest().voices.map(function (v) { return v.id; }).concat(['device']));
  assert.equal(d.doc.querySelector('select[data-role="audio"]').value, 'device', 'saved choice shown');
});

test('a text without a recording, or a failed download, falls back to the device voice', async function () {
  const d = await boot(withAudio());
  const pack = readPack();
  pack.units[0].vocab[0].en = 'zebra crossing';
  d.EC.mergePack(pack);
  d.EC.go('unit', { id: '5.1' });
  d.click(new RegExp(d.t('vocab') + '$'));
  assert.equal(d.doc.querySelector('.say').textContent, 'zebra crossing');
  assert.equal(d.EC.recUrl('zebra crossing'), null, 'pack text has no recording');
  d.click('🔊 ' + d.t('listen'));
  await tick();
  assert.equal(d.win.spoken[d.win.spoken.length - 1], 'zebra crossing');
  assert.equal(d.win.played.length, 0);
  const e = await boot(withAudio({ fail: true }));
  e.EC.go('kidsTopic', { id: 'fruit' });
  e.doc.querySelector('.kcard[data-word="apple"]').click();
  await tick();
  assert.equal(e.win.spoken[e.win.spoken.length - 1], 'apple', 'device voice after the fetch failed');
  assert.equal(e.win.played.length, 0);
});

test('opening a unit or kids topic prefetches its recordings once', async function () {
  const d = await boot(withAudio());
  const C = d.win.CONTENT;
  d.EC.go('unit', { id: '2.3' });
  await tick(50);
  const want = C.unitAudioTexts(C.units.filter(function (u) { return u.id === '2.3'; })[0]).map(d.EC.recUrl).filter(Boolean);
  assert.ok(want.length > 20);
  assert.deepEqual(d.win.fetched.slice().sort(), want.slice().sort());
  d.EC.go('unit', { id: '2.3' });
  await tick(50);
  assert.equal(d.win.fetched.length, want.length, 'not fetched again');
  d.EC.go('kidsGame', { id: 'clothes' });
  await tick(50);
  assert.ok(d.win.fetched.some(function (u) { return /^audio\/emma\/[0-9a-f]{8}\.mp3$/.test(u); }));
  assert.equal(d.win.fetched.length, want.length + C.kidsAudioTexts(C.kids.filter(function (c) { return c.id === 'clothes'; })[0]).length);
});
