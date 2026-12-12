#!/usr/bin/env python3
"""Recorded sounds and music of the web game (web/src/audio*).

Reads tools/audio/web/sources.json (sounds from Freesound) and music.json
(tracks by Kevin MacLeod from incompetech.com), downloads what is missing
into a cache folder, cuts, normalises and encodes everything to Opus in Ogg:

  assets/audio/sfx/<name>-<n>.ogg     decoded in memory (mono, 64 kbit/s)
  assets/audio/beds/<name>.ogg        streamed ambience loops (stereo)
  assets/audio/music/<station>/*.ogg  streamed music (stereo, 36-56 kbit/s)
  assets/audio/sprite/sfx.ogg         all of sfx/ in one file (sprite.py)
  assets/audio/credits.json           who made each file, its licence
  web/src/audio/music.json            stations, tracks, lengths, tempo

Licences are read on each Freesound page: only CC0 and CC BY 4.0 are
kept (anything else stops the run). Kevin MacLeod's music is CC BY 4.0.

    python3 tools/audio/web/prep.py --cache /tmp/gtp-audio [--only name,...]

Needs ffmpeg (with libopus), curl, numpy and soundfile.
"""

import argparse
import html
import json
import os
import re
import subprocess
import time
import urllib.parse

import numpy as np
import soundfile as sf

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'assets', 'audio')
SR = 48000


def curl(url, dest=None):
    args = ['curl', '-sfL', '-m', '900', '-A', 'Mozilla/5.0', url]
    # (Freesound turns away quick series of requests for a while: wait, retry)
    for k in range(6):
        r = subprocess.run(args + (['-o', dest] if dest else []), capture_output=True)
        if r.returncode == 0:
            return None if dest else r.stdout.decode('utf8', 'replace')
        time.sleep(20 * (k + 1))
    raise SystemExit(f'cannot fetch {url}')


def freesound(sid, cache):
    """Preview (high quality Ogg) and credit of a Freesound sound."""
    meta_p = os.path.join(cache, f'{sid}.json')
    ogg = os.path.join(cache, f'{sid}.ogg')
    if os.path.exists(meta_p) and os.path.exists(ogg):
        return ogg, json.load(open(meta_p))
    page = curl(f'https://freesound.org/s/{sid}/')
    lic = re.findall(r'creativecommons\.org/(publicdomain/zero/1\.0|licenses/[a-z+-]+/[\d.]+)', page)
    lic = lic[0] if lic else '?'
    if lic not in ('publicdomain/zero/1.0', 'licenses/by/4.0', 'licenses/by/3.0'):
        raise SystemExit(f'Freesound {sid}: licence {lic} not allowed')
    t = re.search(r'<title>Freesound - (.*) by (.*?)\s*</title>', page, re.S)
    url = re.search(r'<link rel="canonical" href="([^"]+)"', page)
    prev = re.search(r'data-ogg="([^"]*)"', page).group(1).replace('-lq.ogg', '-hq.ogg')
    meta = {'id': sid, 'title': html.unescape(t.group(1)), 'author': html.unescape(t.group(2)),
            'licence': 'CC0 1.0' if 'zero' in lic else 'CC BY ' + lic.split('/')[-1],
            'url': url.group(1) if url else f'https://freesound.org/s/{sid}/'}
    curl(prev, ogg)
    json.dump(meta, open(meta_p, 'w'), ensure_ascii=False, indent=1)
    return ogg, meta


def load(path):
    wav = path + f'.{SR}.wav'
    if not os.path.exists(wav):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-ar', str(SR), wav], check=True)
    x, _ = sf.read(wav, always_2d=True)
    return x


def fade(x, a=0.003, b=0.03):
    n, na, nb = len(x), int(SR * a), int(SR * b)
    x = x.copy()
    if na: x[:na] *= np.linspace(0, 1, na)[:, None]
    if nb and nb < n: x[-nb:] *= np.linspace(1, 0, nb)[:, None]
    return x


def env_db(x, hop):
    m = np.abs(x).max(1)
    n = len(m) // hop
    e = m[:n * hop].reshape(n, hop).max(1)
    return 20 * np.log10(e + 1e-9)


def events(x, n, thr=-30, gap=0.12, maxlen=1.5, tail=24):
    """The n loudest separate hits: onset -10 ms to where it fades `tail` dB
    under its peak (or maxlen)."""
    hop = int(SR * 0.005)
    db = env_db(x, hop)
    pk = db.max()
    on = db > pk + thr
    g = max(1, int(gap / 0.005))
    ev, i = [], 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j:j + g].any():
                j += 1
            ev.append((i, j, db[i:j].max()))
            i = j
        else:
            i += 1
    ev.sort(key=lambda e: -e[2])
    out = []
    for i, j, p in sorted(ev[:n]):
        k = i + int(np.argmax(db[i:j]))
        end = k
        while end < len(db) and db[end] > p - tail and (end - i) * 0.005 < maxlen:
            end += 1
        a = max(0, i * hop - int(SR * 0.01))
        out.append(x[a:min(len(x), end * hop + int(SR * 0.02))])
    return out


def seamless(x, start, length, xf=0.25, find=None):
    n, nx = int(length * SR), int(xf * SR)
    if find == 'loudest':
        # The steadiest loud stretch (an engine held high).
        w = n + nx
        e = np.convolve((x ** 2).mean(1), np.ones(SR // 10) / (SR // 10), 'same')
        best, bs = 0, -1
        for s in range(0, len(x) - w, SR // 20):
            seg_e = e[s:s + w]
            score = seg_e.mean() / (1 + seg_e.std() / (seg_e.mean() + 1e-9))
            if score > bs:
                bs, best = score, s
        s = best
    else:
        s = int(start * SR)
    y = x[s:s + n + nx].copy()
    if len(y) < n + nx:
        raise SystemExit('loop longer than the recording')
    head, tail = y[:nx], y[n:n + nx]
    r = np.linspace(0, 1, nx)[:, None]
    body = y[:n].copy()
    body[:nx] = head * np.sqrt(r) + tail * np.sqrt(1 - r)
    return body


def norm_peak(x, db=-1.0):
    p = np.abs(x).max()
    return x * (10 ** (db / 20) / p) if p > 0 else x


def norm_rms(x, db=-24.0, peak=-1.0):
    r = np.sqrt((x ** 2).mean())
    g = 10 ** (db / 20) / max(r, 1e-9)
    g = min(g, 10 ** (peak / 20) / max(np.abs(x).max(), 1e-9))
    return x * g


def encode(x, dest, mono, kbps):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + '.wav'
    if mono and x.shape[1] > 1:
        x = x.mean(1, keepdims=True)
    if not mono and x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    sf.write(tmp, np.clip(x, -1, 1).astype(np.float32), SR, subtype='FLOAT')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libopus', '-b:a', f'{kbps}k',
                    '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', dest], check=True)
    os.remove(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--only', default='')
    ap.add_argument('--no-music', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    only = set(filter(None, a.only.split(',')))
    src = json.load(open(os.path.join(HERE, 'sources.json')))
    credits_p = os.path.join(OUT, 'credits.json')
    credits = json.load(open(credits_p)) if os.path.exists(credits_p) else {}

    for name, e in src['sfx'].items():
        if only and name not in only:
            continue
        ogg, meta = freesound(e['src'], a.cache)
        x = load(ogg)
        group = re.sub(r'\d+$', '', name)
        if 'events' in e:
            parts = events(x, e['events'], e.get('thr', -30), e.get('gap', 0.12), e.get('maxlen', 1.5), e.get('tail', 24))
        elif 'loop' in e:
            parts = [seamless(x, *e['loop'], find=e.get('find'))]
        else:
            parts = [x[int(e['seg'][0] * SR):int(e['seg'][1] * SR)]]
        # Number the variants after the ones other sources gave this group.
        old = sorted(f for f in os.listdir(os.path.join(OUT, 'sfx')) if re.match(rf'{re.escape(group)}-\d+\.ogg$', f)) if os.path.isdir(os.path.join(OUT, 'sfx')) else []
        mine = [f for f in old if credits.get(f'sfx/{f}', {}).get('key') == name]
        for f in mine:
            os.remove(os.path.join(OUT, 'sfx', f))
            credits.pop(f'sfx/{f}', None)
        used = {int(re.search(r'-(\d+)\.ogg$', f).group(1)) for f in old if f not in mine}
        k = 1
        for p in parts:
            while k in used:
                k += 1
            used.add(k)
            loop = 'loop' in e
            y = p if loop else fade(p)
            y = norm_rms(y, -20 + e.get('gain', 0)) if loop else norm_peak(y, -1 + min(0, e.get('gain', 0)))
            rel = f'sfx/{group}-{k}.ogg'
            encode(y, os.path.join(OUT, rel), True, 64)
            credits[rel] = dict(meta, key=name)
            print(rel, f'{len(y) / SR:.2f}s', meta['author'], meta['licence'])

    for name, e in src['beds'].items():
        if only and name not in only:
            continue
        ogg, meta = freesound(e['src'], a.cache)
        x = load(ogg)
        s, n = e['bed']
        y = x[int(s * SR):int((s + n) * SR)]
        if len(y) < n * SR * 0.9:
            y = x[-int(n * SR):]
        y = norm_rms(fade(y, 0.5, 0.5), -24 + e.get('gain', 0))
        rel = f'beds/{name}.ogg'
        encode(y, os.path.join(OUT, rel), False, 64)
        credits[rel] = dict(meta, key=name)
        print(rel, f'{len(y) / SR:.1f}s', meta['author'], meta['licence'])

    # (the short sounds packed into the one file the game loads)
    import sprite
    sprite.build()

    if not a.no_music and not only:
        music(a.cache, credits)
    json.dump(dict(sorted(credits.items())), open(credits_p, 'w'), ensure_ascii=False, indent=1)


def music(cache, credits):
    m = json.load(open(os.path.join(HERE, 'music.json')))
    pj = os.path.join(cache, 'pieces.json')
    if not os.path.exists(pj):
        curl('https://incompetech.com/music/royalty-free/pieces.json', pj)
    pieces = {p['title']: p for p in json.load(open(pj))}
    out = {'stations': [], 'score': {}}
    for st in m['stations'] + [m['score']]:
        tracks = []
        for title in st['tracks']:
            p = pieces[title]
            src = os.path.join(cache, 'kml-' + p['filename'])
            if not os.path.exists(src):
                curl('https://incompetech.com/music/royalty-free/mp3-royaltyfree/' + urllib.parse.quote(p['filename']), src)
            x = load(src)
            slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
            rel = f"music/{st['id']}/{slug}.ogg"
            encode(norm_rms(x, -18), os.path.join(OUT, rel), False, st.get('kbps', 36))
            credits[rel] = {'title': title, 'author': 'Kevin MacLeod', 'licence': 'CC BY 4.0',
                            'url': 'https://incompetech.com/music/royalty-free/index.html?isrc=' + (p.get('isrc') or ''), 'key': st['id']}
            tracks.append({'file': f"{st['id']}/{slug}.ogg", 'title': title, 'dur': round(len(x) / SR, 2), 'bpm': int(p.get('bpm') or 0)})
            print(rel, f'{len(x) / SR:.0f}s')
        e = {k: v for k, v in st.items() if k not in ('tracks', 'kbps')}
        e['tracks'] = tracks
        if st is m['score']:
            out['score'] = e
        else:
            out['stations'].append(e)
    json.dump(out, open(os.path.join(ROOT, 'web', 'src', 'audio', 'music.json'), 'w'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
