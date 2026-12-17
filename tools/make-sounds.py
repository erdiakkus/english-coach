"""Make the phonics letter sounds: audio/sounds/<id>.mp3, one per sound id in PHONICS (js/content.js).

Speech models cannot say a lone /t/ or /s/ well, so each sound is cut out of a real word spoken by the Emma voice,
at a place where its edge is clean: voiceless sounds from the end of a word (the /t/ of "hat"), short vowels between
/h/ and a stop, long vowels from words that are only that vowel ("ear", "or"), voiced consonants from before a vowel.
Run like make-audio.py: ../tts/.venv/Scripts/python.exe tools/make-sounds.py   (needs ffmpeg on PATH)
"""
import importlib.util
import os
import subprocess
import sys

import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('make_audio', os.path.join(ROOT, 'tools', 'make-audio.py'))
ma = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ma)
RATE, HOP = ma.RATE, 240  # 10 ms frames
LEAD = 'stˈɒp, '  # see target()
OUT = os.path.join(ROOT, 'audio', 'sounds')

# id: (where it is cut, word as phonemes, target length in ms; 0 keeps the spoken length)
SOUNDS = {
    's': ('tail', 'bˈʌs.', 380), 'f': ('tail', 'hˈʌf.', 380), 'sh': ('tail', 'hˈaʃ.', 380), 'th': ('tail', 'mˈaθ.', 380),
    't': ('tail', 'hˈat.', 0), 'p': ('tail', 'kˈap.', 0), 'k': ('tail', 'bˈak.', 0), 'ch': ('tail', 'mˈaʧ.', 0), 'ks': ('tail', 'bˈɒks.', 0),
    'h': ('onset', 'hˈɪə.', 0), 'v': ('onset', 'vˈɑː.', 340), 'z': ('onset', 'zˈɑː.', 340), 'l': ('hum', 'lˈɑː.', 300), 'r': ('hum', 'ɹˈɑː.', 240),
    'm': ('nasal', 'hˈʌm.', 380), 'n': ('nasal', 'hˈɛn.', 380), 'ng': ('nasal', 'sˈɪŋ.', 380),
    'b': ('burst', 'bˈʌ.', 0), 'd': ('burst', 'dˈʌ.', 0), 'g': ('burst', 'ɡˈʌ.', 0), 'j': ('burst', 'ʤˈʌ.', 0), 'kw': ('burst', 'kwˈʌ.', 0), 'w': ('glide', 'wˈʌ.', 0), 'y': ('glide', 'jˈʌ.', 0),
}
for _id, _v, _ms in (('a', 'a', 240), ('e', 'ɛ', 240), ('i', 'ɪ', 220), ('o', 'ɒ', 240), ('u', 'ʌ', 240)):
    SOUNDS[_id] = ('vowel', 'hˈ' + _v + 't.', _ms)
for _id, _v in (('ai', 'A'), ('ee', 'iː'), ('igh', 'I'), ('oa', 'Q'), ('oo', 'uː'), ('ar', 'ɑː'), ('or', 'ɔː'), ('ow', 'W'), ('oi', 'Y'), ('ear', 'ɪə'), ('air', 'ɛː'), ('ur', 'ɜː')):
    SOUNDS[_id] = ('vowel', 'hˈ' + _v + '.', 400)


def frames(a):
    n = len(a) // HOP
    f = np.fft.rfftfreq(2 * HOP, 1 / RATE)
    rms, cen = np.zeros(n), np.zeros(n)
    for i in range(n):
        w = a[i * HOP:(i + 2) * HOP]
        w = np.pad(w, (0, 2 * HOP - len(w)))
        s = np.abs(np.fft.rfft(w * np.hanning(2 * HOP))) ** 2
        rms[i] = np.sqrt(np.mean(a[i * HOP:(i + 1) * HOP] ** 2))
        cen[i] = (s * f).sum() / (s.sum() + 1e-12)
    return rms, cen


def runs(mask):
    """(start, end) of every stretch of True."""
    e = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(int), [0]])))
    return list(zip(e[::2], e[1::2]))


def target(a):
    """The model adds a stray vowel at the start of an utterance, so "stop," is said first and cut off here:
    after its vowel the lips close for /p/, and the wanted word follows that silence."""
    rms = frames(a)[0]
    loud = [r for r in runs(rms > 0.06) if r[1] - r[0] >= 6]
    lead_end, word = loud[0][1], loud[1][0]
    quiet = np.flatnonzero(rms[lead_end:word] < 0.006)
    return a[(lead_end + (quiet[0] if len(quiet) else int(np.argmin(rms[lead_end:word])))) * HOP:]


def cut(how, a):
    rms, cen = frames(a)
    v0, v1 = max(runs(rms > 0.06), key=lambda r: r[1] - r[0])  # the loud part: the vowel, with any hum before or after it
    vowel = (cen > 450) & (rms > 0.06)
    if how == 'vowel':
        return v0 + 2, v1
    if how == 'tail':   # the hiss or burst after the vowel and any silent closure
        hiss = (rms > 0.006) & (cen > 1500)
        s = next(i for i in range(v1, len(rms)) if hiss[i:i + 2].all())
        e = s
        while hiss[e:e + (7 if e - s < 8 else 2)].any():
            e += 1
        return s, e
    if how == 'nasal':  # the low hum after the vowel
        s = next(i for i in range(v0 + 4, v1) if not vowel[i:i + 3].any())
        return s + 1, v1 + 2
    if how == 'hum':    # the low hum before the vowel
        e = next(i for i in range(v0, v1) if vowel[i:i + 2].all())
        s = e
        while s > 0 and rms[s - 1] > 0.015 and cen[s - 1] < 1000:
            s -= 1
        return s, e
    s = v0
    while s > 0 and rms[s - 1] > 0.006:  # back to the silence before the vowel
        s -= 1
    if how == 'onset':
        return s, v0
    return s, (v0 if how == 'burst' else next(i for i in range(v0, v1) if vowel[i:i + 2].all())) + 8  # with as little vowel as can be said


def stretch(a, ms):
    """Lengthen without changing the pitch (ffmpeg atempo); it is applied in steps because one step may not go below 0.5."""
    r = len(a) / RATE * 1000 / ms if ms else 1
    if r >= 0.95:
        return a
    steps = []
    while r < 0.5:
        steps.append('atempo=0.5')
        r /= 0.5
    steps.append('atempo=%.3f' % r)
    p = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-af', ','.join(steps), '-f', 'f32le', '-'], input=a.astype(np.float32).tobytes(), capture_output=True, check=True)
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


def finish(a, how):
    fi, fo = (int(RATE * x) for x in ((0.004, 0.03) if how in ('tail', 'burst') else (0.02, 0.05)))
    a = a.copy()
    fo = min(fo, len(a) // 3)
    fi = min(fi, len(a) // 4)
    a[:fi] *= np.linspace(0, 1, fi)
    a[-fo:] *= np.linspace(1, 0, fo)
    a *= min(0.12 / np.sqrt(np.mean(a ** 2)), 0.8 / np.abs(a).max())  # quiet bursts must be heard next to vowels
    return np.concatenate([np.zeros(int(RATE * 0.05), np.float32), a, np.zeros(int(RATE * 0.08), np.float32)])


# What a good cut looks like: (shortest, longest) in ms, and (lowest, highest) centre of its spectrum in Hz.
LIMITS = {'tail': ((20, 170), (1800, 9500)), 'onset': ((60, 170), (300, 7000)), 'hum': ((50, 130), (100, 900)), 'nasal': ((80, 220), (100, 700)),
          'burst': ((80, 190), (300, 4500)), 'glide': ((100, 240), (200, 1500)), 'vowel': ((100, 330), (200, 1300))}
SHARP = {'s': 6000, 'ks': 3500, 'sh': 3000, 'ch': 3000, 't': 3500}  # these hisses must be high


def take(pipe, style, k):
    """The model varies a little from run to run: try fixed seeds in order and keep the first cut that passes."""
    import torch
    how, ph, ms = SOUNDS[k]
    for seed in range(40):
        torch.manual_seed(seed)
        try:
            a = target(pipe.model(LEAD + ph, style, 0.9, return_output=True).audio.numpy())
            i, j = cut(how, a)
        except (StopIteration, IndexError, ValueError):
            continue
        raw = a[i * HOP:j * HOP]
        if not len(raw):
            continue
        rms, cen = frames(raw)
        mid, (lo, hi), (clo, chi) = float((rms * cen).sum() / rms.sum()), *LIMITS[how]
        if lo <= (j - i) * 10 <= hi and max(clo, SHARP.get(k, 0)) <= mid <= chi:
            print('%-4s seed %2d  cut %3d ms  centre %4d Hz' % (k, seed, (j - i) * 10, mid))
            return finish(stretch(raw, ms), how)
    raise SystemExit('no good cut for ' + k)


def main():
    from kokoro import KPipeline
    pipe = KPipeline(lang_code='b', repo_id='hexgrad/Kokoro-82M')
    style = pipe.load_voice('bf_emma')[30]
    os.makedirs(OUT, exist_ok=True)
    wav = sys.argv[1] if len(sys.argv) > 1 else None
    for k in SOUNDS:
        out = take(pipe, style, k)
        ma.encode(out, os.path.join(OUT, k + '.mp3'))
        if wav:
            sf.write(os.path.join(wav, k + '.wav'), out, RATE)


if __name__ == '__main__':
    main()
