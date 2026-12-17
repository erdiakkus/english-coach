"""Record every text the app speaks with Kokoro-82M (British English) and write the recordings the app plays.

Output: audio/<voice>/<key>.mp3 for each text in tools/audio-texts.js, and js/audio-manifest.js
listing the voices and the keys each one has. Existing files are kept (use --force to redo them);
recordings whose text no longer exists in the app are deleted.

Usage, from the app folder:
  ../tts/.venv/Scripts/python.exe tools/make-audio.py [--voices emma,george] [--force] [--limit N]

Setup (once): uv venv --python 3.12 ../tts/.venv, then
  uv pip install --python ../tts/.venv/Scripts/python.exe --extra-index-url https://download.pytorch.org/whl/cpu
      --index-strategy unsafe-best-match torch kokoro soundfile
  plus the spaCy model en_core_web_sm wheel matching the installed spaCy (github.com/explosion/spacy-models).
The model (hexgrad/Kokoro-82M, Apache-2.0) downloads from Hugging Face on first run. node and ffmpeg must be on PATH.
After a run: bump VERSION in sw.js so phones pick up the new manifest.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time

import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RATE = 24000

# id used in the app: (Kokoro voice, label, description)
VOICES = {
    'emma': ('bf_emma', 'Emma', 'UK female'),
    'george': ('bm_george', 'George', 'UK male'),
}

# Spoken form only (the text on screen and the file key do not change): what the G2P would misread.
RESPELL = {'Ayse': 'Aysha', 'Elif': 'Eleef', 'Demir': 'Demeer', '12/11/2026': 'the twelfth of November, twenty twenty-six'}
ONES = ['oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
MINUTES = {'15': 'fifteen', '30': 'thirty', '45': 'forty-five', '50': 'fifty'}


def clock(m):
    """UK times: 5.30 would be read as five pounds thirty, and 10:30 with an odd pause."""
    if m.group(2) not in MINUTES:
        sys.exit('Add minutes ' + m.group(2) + ' to MINUTES in make-audio.py')
    return ONES[int(m.group(1))] + ' ' + MINUTES[m.group(2)]


# Alphabet lines ("A is for apple."): A would be the weak article, and Z the American zee.
LETTERS = {'A': '/ˈA/', 'Z': '/zˈɛd/'}


def spoken(text):
    text = re.sub(r'^([AZ])(?= is for )', lambda m: '[%s](%s)' % (m.group(1), LETTERS[m.group(1)]), text)
    for a, b in RESPELL.items():
        text = text.replace(a, b)
    text = re.sub(r'\s*→\s*', ' ', text)   # "What do you want? → Whaddya wanna?" would say "right arrow"
    text = text.replace(' / ', ', ')       # "go / went" would run together with no pause
    text = re.sub(r'(?<=\d) (am|pm)\b', lambda m: ' ' + ' '.join(m.group(1).upper()), text)  # only after a time: never "I am"
    return re.sub(r'(?<![£\d.])\b(\d{1,2})[.:](\d{2})\b', clock, text)


# Voices that put a stray vowel before short words ("uh-sheep") in the model's short-text style: say them in its long-text style.
LONG_STYLE = {'george': 100}


def speak(pipe, voice, text):
    """The samples of one text. Short means up to about three words (20 phonemes)."""
    name = VOICES[voice][0]
    if voice in LONG_STYLE:
        ph = pipe.g2p(text)[0]
        if len(ph) <= 20:
            ph = ph if ph[-1:] in '.!?' else ph + '.'
            return pipe.model(ph, pipe.load_voice(name)[LONG_STYLE[voice]], 1.0, return_output=True).audio.numpy()
    parts = [np.asarray(a, dtype=np.float32) for _, _, a in pipe(text, voice=name, speed=1.0) if a is not None]
    return np.concatenate(parts) if parts else None


def trim(samples, pad=0.08, floor=0.01):
    """Cut leading and trailing silence, keeping a short pad so words do not start abruptly."""
    loud = np.where(np.abs(samples) > floor)[0]
    if not len(loud):
        return samples
    p = int(pad * RATE)
    return samples[max(0, loud[0] - p):min(len(samples), loud[-1] + p)]


def encode(samples, out):
    fd, wav = tempfile.mkstemp(suffix='.wav')
    os.close(fd)
    tmp = out + '.part.mp3'
    try:
        sf.write(wav, samples, RATE)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', str(RATE), '-codec:a', 'libmp3lame', '-b:a', '40k', tmp], check=True)
        os.replace(tmp, out)
    finally:
        for f in (wav, tmp):
            if os.path.exists(f):
                os.remove(f)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--voices', default=','.join(VOICES))
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--limit', type=int, default=0, help='record at most N new files per voice (for a trial run)')
    a = ap.parse_args()

    items = json.loads(subprocess.run(['node', os.path.join(ROOT, 'tools', 'audio-texts.js')], check=True, capture_output=True, text=True, encoding='utf-8').stdout)
    wanted = {it['key'] for it in items}
    voices = [v.strip() for v in a.voices.split(',') if v.strip()]
    for v in voices:
        if v not in VOICES:
            sys.exit('Unknown voice ' + v + '; known: ' + ', '.join(VOICES))

    from kokoro import KPipeline  # slow import, so only after the cheap checks
    pipe = KPipeline(lang_code='b', repo_id='hexgrad/Kokoro-82M')

    for v in voices:
        d = os.path.join(ROOT, 'audio', v)
        os.makedirs(d, exist_ok=True)
        for f in os.listdir(d):
            if f.endswith('.mp3') and f[:-4] not in wanted:
                os.remove(os.path.join(d, f))
        todo = [it for it in items if a.force or not os.path.exists(os.path.join(d, it['key'] + '.mp3'))]
        if a.limit:
            todo = todo[:a.limit]
        t0, secs = time.time(), 0.0
        for i, it in enumerate(todo, 1):
            samples = speak(pipe, v, spoken(it['text']))
            if samples is None:
                print('WARNING: no audio for ' + it['key'] + ' ' + it['text'][:60], flush=True)
                continue
            samples = trim(samples)
            secs += len(samples) / RATE
            encode(samples, os.path.join(d, it['key'] + '.mp3'))
            if i % 50 == 0 or i == len(todo):
                print('%s: %d/%d recorded (%.0f s of audio in %.0f s)' % (v, i, len(todo), secs, time.time() - t0), flush=True)
        if not todo:
            print(v + ': nothing new to record')

    manifest = {'voices': []}
    for v, (_, label, desc) in VOICES.items():
        d = os.path.join(ROOT, 'audio', v)
        keys = sorted(f[:-4] for f in os.listdir(d) if f.endswith('.mp3') and f[:-4] in wanted) if os.path.isdir(d) else []
        if keys:
            manifest['voices'].append({'id': v, 'label': label, 'desc': desc, 'keys': keys})
    with open(os.path.join(ROOT, 'js', 'audio-manifest.js'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('/* Generated by tools/make-audio.py: do not edit. The recorded voices and the text keys each one has. */\n')
        f.write('window.EC_AUDIO = ' + json.dumps(manifest, separators=(',', ':')) + ';\n')
    print('manifest: ' + ', '.join('%s %d' % (x['id'], len(x['keys'])) for x in manifest['voices']))


if __name__ == '__main__':
    main()
