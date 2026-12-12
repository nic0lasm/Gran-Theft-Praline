#!/usr/bin/env python3
"""Packs the short sounds of the web game into one file.

All of assets/audio/sfx/*.ogg (mono) are laid end to end, 0.1 s of silence
between them, and encoded once to Opus:

  assets/audio/sprite/sfx.ogg   the game fetches and decodes this single file
                                while the city loads (web/src/audio/bank.js)
  web/src/audio/sprite.json     [start, length] in seconds of each sound

One request and one decode instead of a hundred: the sounds are ready when
the game starts. The separate files stay the sources (credits.json names
them); rebuild with

    python3 tools/audio/web/sprite.py

after any change in assets/audio/sfx (prep.py runs it at the end).
"""

import json
import os
import subprocess

import numpy as np
import soundfile as sf

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
SFX = os.path.join(ROOT, 'assets', 'audio', 'sfx')
OUT = os.path.join(ROOT, 'assets', 'audio', 'sprite', 'sfx.ogg')
MAP = os.path.join(ROOT, 'web', 'src', 'audio', 'sprite.json')
SR = 48000
GAP = int(0.1 * SR)
KBPS = 72


def pcm(path):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                       check=True, capture_output=True)
    return np.frombuffer(r.stdout, dtype=np.float32)


def build():
    names = sorted(f for f in os.listdir(SFX) if f.endswith('.ogg'))
    parts, table, pos = [np.zeros(GAP, np.float32)], {}, GAP
    for f in names:
        x = pcm(os.path.join(SFX, f))
        table[f[:-4]] = [round(pos / SR, 5), round(len(x) / SR, 5)]
        parts += [x, np.zeros(GAP, np.float32)]
        pos += len(x) + GAP
    y = np.concatenate(parts)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + '.wav'
    sf.write(tmp, np.clip(y, -1, 1), SR, subtype='FLOAT')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libopus', '-b:a', f'{KBPS}k', '-vbr', 'on',
                    '-application', 'audio', '-map_metadata', '-1', OUT], check=True)
    os.remove(tmp)
    with open(MAP, 'w') as f:
        f.write('{\n' + ',\n'.join(f'"{k}": {v}' for k, v in sorted(table.items())) + '\n}\n')
    print(f'{len(names)} sounds, {len(y) / SR:.1f} s, {os.path.getsize(OUT) / 1e6:.2f} MB -> {os.path.relpath(OUT, ROOT)}')


if __name__ == '__main__':
    build()
