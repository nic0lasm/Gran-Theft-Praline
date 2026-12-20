#!/usr/bin/env python3
"""The small things of the streets the Métropole surveyed one by one.

The PCRS of the Métropole de Lyon (plan corps de rue simplifié, 5-10 cm,
Licence Ouverte 2.0) holds, besides the kerbs (web_kerbs.py), what stands
in or lies flush with the pavements and the carriageways:

  - its dressing points (pub_pcrs.habillagepointpcrs, roads theme): the
    posts set in the pavements, Lyon's bollards and the posts of its
    pedestrian barriers, each at its place;
  - its fence lines (pub_pcrs.habillagelignespcrs, fences theme): a barrier
    runs from post to post (sections of 0.8 to 2.8 m between two surveyed
    posts along the line, or a short line of its own);
  - its network covers (pub_pcrs.affleurantenveloppepcrs: the outline of
    each manhole cover, gully, grate; pub_pcrs.affleurantpointpcrs: the
    small ones as points) with their network: drinking water and gas valve
    boxes, sewer manholes, telecom chambers, electricity and street
    lighting pits, fire hydrant pits; and the supports of the street
    lighting network: the lamp posts, and the consoles on the walls.

Fetched from the Métropole's WFS over the game's zone (cached in
assets/geo/raw/lyon, never committed). Output web/src/world/pcrsStreet.json
(game frame, see web_zone.py), positions in 5 cm steps from the zone's
corner, little-endian, base64:

  lamps: uint16 x, z per lighting support (the game tells the posts from
    the wall consoles by its own walls);
  posts: uint16 x, z per bollard;
  barriers: uint16 x0, z0, x1, z1 per barrier section;
  covers: per cover uint16 x, z (its middle), uint8 length and width (cm,
    255 at most), uint8 heading (0-255 for 0-pi, the length's direction
    from +x towards +z), uint8 kind (KINDS: its look).

  python3 tools/city/web_pcrs.py [--zone /mnt/project-files/gtp-data/presqu-ile-3]
"""

import argparse
import base64
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_zone import DX, DZ, ZONE, ZONE_DIR, dump_json, on_land  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'pcrsStreet.json')
KERBS = os.path.join(REPO, 'web', 'src', 'world', 'kerbs.json')
RAW = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon')
LAYERS = {
    'habillage_point': 'metropole-de-lyon:pub_pcrs.habillagepointpcrs',
    'habillage_ligne': 'metropole-de-lyon:pub_pcrs.habillagelignespcrs',
    'affleurant_point': 'metropole-de-lyon:pub_pcrs.affleurantpointpcrs',
    'affleurant_env': 'metropole-de-lyon:pub_pcrs.affleurantenveloppepcrs',
}
# Lambert-93 of the frame's origin (gtp-data/README.md).
E0, N0 = 842498.0, 6519809.0
STEP = 0.05
# The looks of the covers (streetCovers.js draws one slot of its atlas each).
KINDS = ['sewer', 'square', 'telecom', 'power', 'lid-eau', 'lid-gaz', 'gully', 'grate', 'key-eau', 'key-gaz', 'fire', 'light', 'signal']
K = {k: i for i, k in enumerate(KINDS)}
# Barrier sections between posts (metres).
SECTION = (0.8, 2.8)
POST_ON = 0.25
# Lighting supports merged within MERGE m, dropped when packed (thin_lamps).
MERGE, PACKED = 1.5, 5.0


def fetch(name):
    path = os.path.join(RAW, f'grandlyon_pcrs_{name}.geojson')
    if not os.path.exists(path):
        import grandlyon
        env = (ZONE[0] - DX + E0 - 10, N0 - (ZONE[3] - DZ) - 10, ZONE[1] - DX + E0 + 10, N0 - (ZONE[2] - DZ) + 10)
        fc = grandlyon.fetch_layer(LAYERS[name], env)
        os.makedirs(RAW, exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(fc, f)
    return json.load(open(path, encoding='utf-8'))['features']


def game(p):
    return (p[0] - E0 + DX, -(p[1] - N0) + DZ)


def points(feat):
    g = feat['geometry']
    if not g:
        return []
    cs = [g['coordinates']] if g['type'] == 'Point' else g['coordinates']
    return [game(c) for c in cs]


def lines(feat):
    g = feat['geometry']
    if not g:
        return []
    ls = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
    return [np.array([game(p) for p in ln]) for ln in ls if len(ln) > 1]


def rings(feat):
    g = feat['geometry']
    if not g:
        return []
    rs = [g['coordinates'][0]] if g['type'] == 'Polygon' else [p[0] for p in g['coordinates']]
    return [np.array([game(p) for p in r]) for r in rs if len(r) > 3]


def inside(x, z, pad=0):
    return ZONE[0] + pad <= x <= ZONE[1] - pad and ZONE[2] + pad <= z <= ZONE[3] - pad


def u16(v, lo):
    return int(np.clip(round((v - lo) / STEP), 0, 65535))


def pack(rows, fmt):
    return base64.b64encode(np.array(rows, dtype=fmt).tobytes()).decode()


def barriers_and_posts(feats_p, feats_l):
    from shapely.geometry import LineString, Point
    from shapely.strtree import STRtree
    P = np.array([p for f in feats_p for p in points(f)])
    tree = STRtree([Point(p) for p in P])
    used = np.zeros(len(P), bool)
    sections = []
    for f in feats_l:
        if f['properties'].get('idcategoriethematique') != '05':
            continue
        for ln in lines(f):
            line = LineString(ln)
            L = line.length
            if L < 1e-3:
                continue
            # The posts on the line, in order along it.
            idx = tree.query(line, predicate='dwithin', distance=POST_ON)
            on = sorted((line.project(Point(P[i])), i) for i in idx)
            if len(ln) == 2 and SECTION[0] <= L <= SECTION[1] and len(on) < 2:
                # (a short line of its own: its posts were not surveyed)
                sections.append((*ln[0], *ln[-1]))
                for _, i in on:
                    used[i] = True
                continue
            for (a, i), (b, j) in zip(on[:-1], on[1:]):
                if SECTION[0] <= b - a <= SECTION[1]:
                    sections.append((*P[i], *P[j]))
                    used[i] = used[j] = True
    posts = [tuple(p) for p, u in zip(P, used) if not u]
    return sections, posts


def thin_lamps(lamps):
    """The supports as lamps: one support measured twice (or a post and its
    box) within MERGE metres is one lamp; supports packed a few metres apart
    on a square (three or more within PACKED m: ground lights, light
    bollards, the lit pillars of a fountain) are no street lamps."""
    from scipy.spatial import cKDTree
    if not lamps:
        return lamps
    P = np.array(lamps)
    tree = cKDTree(P)
    taken = np.zeros(len(P), bool)
    merged = []
    for i in range(len(P)):
        if taken[i]:
            continue
        ids = [j for j in tree.query_ball_point(P[i], MERGE) if not taken[j]]
        taken[ids] = True
        merged.append(P[ids].mean(axis=0))
    M = np.array(merged)
    tree = cKDTree(M)
    keep = [tuple(p) for p in M if len(tree.query_ball_point(p, PACKED)) < 3]
    return keep


def cover_of(ring):
    """Middle, length, width, heading of a cover's outline (its smallest
    turned rectangle), and how round it is."""
    from shapely.geometry import Polygon
    P = Polygon(ring)
    if not P.is_valid:
        P = P.buffer(0)
    if P.area <= 1e-4:
        return None
    r = np.array(P.minimum_rotated_rectangle.exterior.coords)[:4]
    a, b = r[1] - r[0], r[2] - r[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    c = P.centroid
    head = float(np.arctan2(a[1], a[0])) % np.pi
    return (c.x, c.y), float(np.hypot(*a)), float(np.hypot(*b)), head, 4 * np.pi * P.area / P.length ** 2


def cover_kind(nature, net, L, W, round_):
    sq = L < 1.25 * W
    if nature == '01':
        return 'gully'
    if nature == '02':
        return 'grate'
    if net.startswith('ASSA'):
        return 'sewer' if (sq and 0.38 <= L <= 1.0) or round_ > 0.85 else 'square'
    if net == 'COM':
        return 'telecom' if L >= 0.45 else 'square'
    if net in ('ELEC', 'ELECHT'):
        return 'power'
    if net == 'ELECECL':
        return 'light'
    if net == 'ELECSLT':
        return 'signal'
    if net == 'GAZ':
        return 'lid-gaz' if L < 0.4 else 'square'
    if net == 'AEP':
        return 'lid-eau' if L < 0.4 else 'square'
    if net == 'INCE':
        return 'fire'
    return 'sewer' if round_ > 0.85 else 'square'


def kerb_heading(kerbs):
    """Heading of the nearest kerb at a point (for the covers given as
    points: a fire hydrant's pit lies along the kerb)."""
    from scipy.spatial import cKDTree
    pts, heads = [], []
    for ln in kerbs:
        for a, b in zip(ln[:-1], ln[1:]):
            pts.append((a + b) / 2)
            heads.append(float(np.arctan2(b[1] - a[1], b[0] - a[0])) % np.pi)
    if not pts:
        return lambda x, z: 0.0
    tree, heads = cKDTree(np.array(pts)), np.array(heads)
    return lambda x, z: float(heads[tree.query((x, z))[1]])


def load_kerbs():
    out = []
    for flat in json.load(open(KERBS, encoding='utf-8'))['lines']:
        x, z = flat[0] / 100, flat[1] / 100
        pts = [(x, z)]
        for k in range(2, len(flat) - 1, 2):
            x += flat[k] / 100
            z += flat[k + 1] / 100
            pts.append((x, z))
        out.append(np.array(pts))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', default=ZONE_DIR)
    a = ap.parse_args()
    land = lambda x, z: inside(x, z) and on_land(a.zone, x, z)  # noqa: E731

    hp, hl = fetch('habillage_point'), fetch('habillage_ligne')
    sections, posts = barriers_and_posts(hp, hl)
    sections = [s for s in sections if land((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)]
    posts = [p for p in posts if land(*p)]

    ap_, ae = fetch('affleurant_point'), fetch('affleurant_env')
    lamps, covers, envs = [], [], []
    for f in ae:
        pr = f['properties']
        for r in rings(f):
            c = cover_of(r)
            if not c:
                continue
            (x, z), L, W, head, rnd = c
            if not land(x, z) or L > 2.55 or L < 0.08:
                continue
            kind = cover_kind(pr.get('idnatureaffleurant') or '', pr.get('idnaturereseau') or '', L, W, rnd)
            covers.append((x, z, L, W, head, K[kind]))
            envs.append((x, z, max(L, W) / 2))
    from scipy.spatial import cKDTree
    etree = cKDTree(np.array([(e[0], e[1]) for e in envs])) if envs else None
    heading = kerb_heading(load_kerbs())
    for f in ap_:
        pr = f['properties']
        nat, net = pr.get('idnatureaffleurant') or '', pr.get('idnaturereseau') or ''
        for x, z in points(f):
            if not land(x, z):
                continue
            if nat == '07' and net == 'ELECECL':
                lamps.append((x, z))
                continue
            # (a point inside a surveyed outline is that cover again)
            if etree is not None and etree.query_ball_point((x, z), 0.3):
                continue
            if nat == '04':
                kind = 'key-gaz' if net == 'GAZ' else 'key-eau'
                covers.append((x, z, 0.2, 0.2, 0.0, K[kind]))
            elif nat == '05' and net == 'INCE':
                covers.append((x, z, 0.5, 0.32, heading(x, z), K['fire']))

    lamps = thin_lamps(lamps)
    x0, z0 = ZONE[0], ZONE[2]
    out = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon',
        'source': 'tools/city/web_pcrs.py, from the PCRS of the Métropole de Lyon (habillage, affleurants)',
        'x0': x0, 'z0': z0, 'step': STEP,
        'kinds': KINDS,
        'lamps': pack([(u16(x, x0), u16(z, z0)) for x, z in lamps], '<u2'),
        'posts': pack([(u16(x, x0), u16(z, z0)) for x, z in posts], '<u2'),
        'barriers': pack([(u16(s[0], x0), u16(s[1], z0), u16(s[2], x0), u16(s[3], z0)) for s in sections], '<u2'),
        'covers': pack_covers(covers, x0, z0),
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        dump_json(out, f, ensure_ascii=False, separators=(',', ':'))
    kinds = {}
    for c in covers:
        kinds[KINDS[c[5]]] = kinds.get(KINDS[c[5]], 0) + 1
    print(f'lamps {len(lamps)}, posts {len(posts)}, barrier sections {len(sections)}, covers {len(covers)} {kinds}')
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB')


def pack_covers(covers, x0, z0):
    dt = np.dtype([('x', '<u2'), ('z', '<u2'), ('l', 'u1'), ('w', 'u1'), ('h', 'u1'), ('k', 'u1')])
    arr = np.zeros(len(covers), dt)
    for i, (x, z, L, W, head, k) in enumerate(covers):
        arr[i] = (u16(x, x0), u16(z, z0), min(255, round(L * 100)), min(255, round(W * 100)), round(head / np.pi * 255) % 256, k)
    return base64.b64encode(arr.tobytes()).decode()


if __name__ == '__main__':
    main()
