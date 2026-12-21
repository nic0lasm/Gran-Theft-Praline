#!/usr/bin/env python3
"""The ways into Lyon's pedestrian streets, as the Métropole records them.

Three things a driver meets where a street of the Presqu'île, of Vieux Lyon
or of the slopes stops being an ordinary street:

  - the retractable bollards (« bornes escamotables ») that close the
    pedestrian areas and, since June 2025, the Presqu'île's « zone à trafic
    limité » (ZTL): the Métropole's CRITER traffic system lists each one
    (pvo_patrimoine_voirie.pvobornecriter: its place, its site, whether it
    lets the vehicles in, out or both, the delivery hours when it stays
    down, « ZTL » for the five of the zone, lowered 6 h - 13 h);
  - the signs at each entrance of a pedestrian area (B54, its end B55 on
    the back) and of a « zone de rencontre » (B52, B53 on the back): the
    Métropole's calmed-traffic data (pvo_patrimoine_voirie.pvozoneapaisee)
    gives the rule of each road section (voirie.json troncons of
    web_export.py, by its id); an entrance is a junction where a driver
    can come into such a section from one of another rule (not from a
    footpath, not against a one-way street);
  - the « sens unique » signs (C12) where a driver turns into a one-way
    street (oneWay.json of web_oneway.py: the same sections), at the start
    of each one-way section that starts at a junction.

The signs stand where the Code de la route puts them, on the kerbs of the
road survey (kerbs.json), on the right of the driver who comes in (both
sides where the street is wide), as web_oneway.py puts the « sens
interdit » signs; under an entrance sign of a site with bollards, the plate
of its delivery hours.

Output web/src/world/zoneEntries.json (Licence Ouverte 2.0, Métropole de
Lyon):
  bollards: [x, z (cm, game frame), heading out of the closed area (0-255
  for 0-2pi, forward = (sin h, cos h)), kind (0 out only, 1 in only, 2 both
  ways), down from, down to (minutes of the day, -1: never), ZTL (0/1)];
  signs: [x, z (cm), heading (the way the sign faces), kind (0 pedestrian
  area, 1 zone de rencontre, 2 one way), plate (index in plates, -1 none),
  by the wall (1: no kerb there, the game sets it by the wall on the
  driver's right)];
  plates: the delivery hours' words.

  python3 tools/city/web_zones.py [--zone /mnt/project-files/gtp-data/presqu-ile-3]
"""

import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_oneway import JUNCTION, KERBS, game, inside, load_kerbs  # noqa: E402
from web_pcrs import E0, N0  # noqa: E402
from web_zone import DX, DZ, ZONE, ZONE_DIR, dump_json  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'zoneEntries.json')
ONEWAY = os.path.join(REPO, 'web', 'src', 'world', 'oneWay.json')
RAW = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon')
LAYERS = {
    'bornes': 'metropole-de-lyon:pvo_patrimoine_voirie.pvobornecriter',
    'zones': 'metropole-de-lyon:pvo_patrimoine_voirie.pvozoneapaisee',
    'ztl': 'metropole-de-lyon:pvo_patrimoine_voirie.ztl',
}
WFS = 'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows'
# The rules of the calmed sections this script signs.
PED, MEET = 'Aire Piétonne', 'Zone de rencontre'
# A section's driven speeds (voirie.json vitesse): '5' is a footpath, a
# stair, a pedestrian street.
DRIVEN = {'20', '30', '50', '70'}
# The sign: from SIGN_MIN to SIGN_MAX m into the section from the junction,
# on a kerb within half the width + KERB_SLACK m of its line, running along
# it, ON_WALK m onto the pavement; both sides from WIDE m between kerbs.
SIGN_MIN, SIGN_MAX, KERB_SLACK, ON_WALK, WIDE = 2.0, 16.0, 2.5, 0.45, 8.0
# No two signs within this (m), nor a sign this near a « sens interdit ».
APART = 1.4
# A bollard site's plate: the sections within this of the entrance (m).
SITE = 40.0
# A bollard's way: its closed side, looked for this far along the street.
LOOK = 7.0
# Sections within this of a bollard give its street's line (m).
NEAR_LINE = 12.0
# The ZTL's bollards: down 6 h - 13 h (Métropole de Lyon, June 2025), when
# the data gives none.
ZTL_DOWN = (6 * 60, 13 * 60)


def to_game(p):
    return (p[0] - E0 + DX, -(p[1] - N0) + DZ)


def fetch(name):
    path = os.path.join(RAW, f'grandlyon_{name}.geojson')
    if not os.path.exists(path):
        import urllib.parse
        import urllib.request
        env = (ZONE[0] - DX + E0 - 50, N0 - (ZONE[3] - DZ) - 50, ZONE[1] - DX + E0 + 50, N0 - (ZONE[2] - DZ) + 50)
        q = urllib.parse.urlencode({
            'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeName': LAYERS[name],
            'outputFormat': 'application/json', 'srsName': 'EPSG:2154',
            'bbox': f'{env[0]},{env[1]},{env[2]},{env[3]},urn:ogc:def:crs:EPSG::2154'})
        with urllib.request.urlopen(f'{WFS}?{q}', timeout=120) as r:
            fc = json.load(r)
        os.makedirs(RAW, exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(fc, f)
    return json.load(open(path, encoding='utf-8'))['features']


def minutes(t):
    if not t:
        return -1
    h, m = t.split(':')[:2]
    return int(h) * 60 + int(m)


def hours_text(a, b):
    def one(t):
        h, m = divmod(t, 60)
        return f'{h} h' if not m else f'{h} h {m:02d}'
    return f'Livraisons {one(a)} - {one(b)}'


def in_polygon(p, poly):
    x, z = p
    inside_ = False
    n = len(poly)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[(i + 1) % n]
        if (az > z) != (bz > z) and x < ax + (z - az) * (bx - ax) / (bz - az):
            inside_ = not inside_
    return inside_


def seg_dist(q, p):
    """Distance from q to polyline p, and the unit direction of the nearest
    segment."""
    best, u = 1e9, None
    for a, b in zip(p[:-1], p[1:]):
        d = b - a
        L2 = float(d @ d)
        if L2 < 1e-6:
            continue
        t = max(0.0, min(1.0, float((q - a) @ d) / L2))
        e = float(np.hypot(*(q - (a + d * t))))
        if e < best:
            best, u = e, d / np.sqrt(L2)
    return best, u


def spots(start, v, half, kerbs):
    """The sign places of a driver going v from start (a junction's centre)
    into a section: the first kerb on each side that runs along it.
    {side: (point, lateral)}, side +1 on the driver's right."""
    tree, P, D, N = kerbs
    right = np.array([-v[1], v[0]])
    found = {}
    for s in np.arange(SIGN_MIN, SIGN_MAX, 0.5):
        c = start + v * s
        for i in tree.query_ball_point(c, half + KERB_SLACK):
            if abs(float(np.dot(D[i], v))) < 0.9:
                continue
            d = P[i] - c
            if abs(float(np.dot(d, v))) > 0.35:
                continue
            lat = float(np.dot(d, right))
            side = 1 if lat > 0 else -1
            if side * float(np.dot(N[i], right)) < 0.5 or side in found:
                continue
            found[side] = (P[i] + N[i] * ON_WALK, abs(lat))
        if len(found) == 2:
            break
    return found


def heading(v):
    return int(round(float(np.arctan2(v[0], v[1])) % (2 * np.pi) / (2 * np.pi) * 256)) % 256


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', default=ZONE_DIR, help='folder of web_export.py (voirie.json)')
    a = ap.parse_args()
    from scipy.spatial import cKDTree
    voirie = json.load(open(os.path.join(a.zone, 'voirie.json'), encoding='utf-8'))
    rule = {f['properties']['codetroncon']: f['properties']['reglementationzca'] for f in fetch('zones')}
    ztl = [to_game(q) for q in fetch('ztl')[0]['geometry']['coordinates'][0]]

    secs = []
    for t in voirie['troncons']:
        p = game(t['pts'])
        if len(p) < 2 or not inside(p):
            continue
        secs.append({'t': t, 'p': p, 'rule': rule.get(t['id']), 'v': t.get('vitesse'), 'sens': t['sens'],
                     'half': max(2.5, (t.get('largeur') or 7.0) / 2)})
    ends = []  # (point, section index, 0 start / 1 end)
    for k, s in enumerate(secs):
        ends.append((s['p'][0], k, 0))
        ends.append((s['p'][-1], k, 1))
    etree = cKDTree(np.array([e[0] for e in ends]))
    ktree = load_kerbs()
    kerbs = (cKDTree(ktree[0]),) + ktree

    def comes_in(s, which):
        """Whether traffic can arrive at the junction at this end of s."""
        return s['sens'] == 'Double' or (s['sens'] == 'Conforme' and which == 1) or (s['sens'] == 'Inverse' and which == 0)

    def goes_out(s, which):
        """Whether traffic can leave the junction into s at this end."""
        return s['sens'] == 'Double' or (s['sens'] == 'Conforme' and which == 0) or (s['sens'] == 'Inverse' and which == 1)

    def into(s, which):
        """The way into s from this end, and the junction's point."""
        p = s['p'] if which == 0 else s['p'][::-1]
        seg = p[1] - p[0]
        if np.hypot(*seg) < 1:
            seg = p[-1] - p[0]
        L = np.hypot(*seg)
        return (seg / L if L > 0 else None), p[0], float(np.hypot(*(s['p'][-1] - s['p'][0])))

    peds = [s for s in secs if s['rule'] == PED or s['v'] == '5']

    def way_out(q, u):
        """The way out of the closed area at a bollard on a street of line
        u: toward the near end of the pedestrian section it stands on (the
        bollards stand a few metres in), or away from the nearest one."""
        best = (1e9, None, None, None)
        for s in peds:
            p = s['p']
            run = 0.0
            for a_, b_ in zip(p[:-1], p[1:]):
                d = b_ - a_
                L = float(np.hypot(*d))
                if L < 1e-3:
                    continue
                t = max(0.0, min(L, float((q - a_) @ d) / L))
                c = a_ + d / L * t
                e = float(np.hypot(*(q - c)))
                if e < best[0]:
                    best = (e, s, run + t, d / L, c)
                run += L
        e, s, at, us, c = best[:5] if best[1] is not None else (1e9, None, 0, None, None)
        if s is None:
            return None
        if e < 3.0:
            total = sum(float(np.hypot(*(b_ - a_))) for a_, b_ in zip(s['p'][:-1], s['p'][1:]))
            w = us if total - at < at else -us
            return u * (1 if float(w @ u) >= 0 else -1)
        if e > NEAR_LINE:
            return None
        return u * (1 if float((q - c) @ u) >= 0 else -1)

    # --- The bollards.
    bollards, sites = [], []
    n_way = [0, 0]
    for f in fetch('bornes'):
        pr = f['properties']
        q = np.array(to_game(f['geometry']['coordinates']))
        x0, x1, z0, z1 = ZONE
        if not (x0 < q[0] < x1 and z0 < q[1] < z1):
            continue
        is_ztl = (pr.get('observation') or '').upper().startswith('ZTL')
        # The street's line: the nearest section.
        best = (1e9, None, None)
        for s in secs:
            d, u = seg_dist(q, s['p'])
            if d < best[0]:
                best = (d, u, s)
        if best[0] > NEAR_LINE:
            print(f"  {pr['nom']}: no street within {NEAR_LINE} m, left out")
            continue
        u = best[1]

        if is_ztl:
            fa, fb = in_polygon(q + u * LOOK, ztl), in_polygon(q - u * LOOK, ztl)
            out = None if fa == fb else (-u if fa else u)
        else:
            out = way_out(q, u)
        n_way[0 if out is not None else 1] += 1
        kind = {'Sortie': 0, 'Entrée': 1, 'Entrée/Sortie': 2}.get(pr.get('type'), 2)
        da, db = minutes(pr.get('debutlivraison')), minutes(pr.get('finlivraison'))
        if is_ztl and da < 0:
            da, db = ZTL_DOWN
        bollards.append({'q': q, 'out': out, 'u': u, 'kind': kind, 'down': (da, db), 'ztl': is_ztl, 'site': pr['nom']})
    # Undecided ones: away from the other bollards of their site, else away
    # from the nearest pedestrian section's middle.
    for b in bollards:
        if b['out'] is not None:
            continue
        mates = [o for o in bollards if o is not b and o['site'] == b['site'] and o['out'] is not None]
        if mates:
            b['out'] = b['u'] * (1 if float(mates[0]['out'] @ b['u']) >= 0 else -1)
        else:
            b['out'] = b['u']
    for b in bollards:
        sites.append((b['q'], b['down']))

    # --- The entrance signs.
    raw = []  # (point, heading, kind, plate words or None)
    ow = json.load(open(ONEWAY, encoding='utf-8'))
    no_entry = np.array([(s[0] / 100, s[1] / 100) for s in ow['signs']]) if ow['signs'] else np.zeros((0, 2))
    n_ped = n_meet = n_one = 0
    seen = set()
    for i, (pt, k, which) in enumerate(ends):
        s = secs[k]
        group = etree.query_ball_point(pt, JUNCTION)
        others = [ends[j] for j in group if ends[j][1] != k]
        if len({o[1] for o in others}) < 2 and s['rule'] not in (PED, MEET):
            continue  # (not a junction: a section split in two)
        v, start, L = into(s, which)
        if v is None or L < SIGN_MIN + 2:
            continue
        kinds = []
        if s['rule'] in (PED, MEET) and goes_out(s, which):
            # Someone may drive in here from a section of another rule.
            feeders = [o for o in others if secs[o[1]]['v'] in DRIVEN and secs[o[1]]['rule'] != s['rule'] and comes_in(secs[o[1]], o[2])]
            if feeders:
                kinds.append(0 if s['rule'] == PED else 1)
        if s['sens'] in ('Conforme', 'Inverse') and goes_out(s, which) and s['v'] in DRIVEN and len({o[1] for o in others}) >= 2:
            kinds.append(2)
        for kind in kinds:
            if (k, which, kind) in seen:
                continue
            seen.add((k, which, kind))
            sp = spots(start, v, s['half'], kerbs)
            both = len(sp) == 2 and sum(e[1] for e in sp.values()) >= WIDE
            plate = None
            if kind < 2:
                near = [d for q, d in sites if np.hypot(*(q - start)) < SITE and d[0] >= 0]
                if near:
                    plate = hours_text(*near[0])
            for side in ((1, -1) if both else (1,)):
                if side not in sp:
                    continue
                raw.append((sp[side][0], heading(-v), kind, plate, 0))
            if 1 not in sp:
                # (no kerb: a pedestrian street paved flat from wall to
                # wall; the game sets the sign by the wall on the right)
                right = np.array([-v[1], v[0]])
                raw.append((start + v * 4.0 + right * s['half'] * 0.5, heading(-v), kind, plate, 1))
            if kind == 0:
                n_ped += 1
            elif kind == 1:
                n_meet += 1
            else:
                n_one += 1
    # Apart from each other (entrance signs first) and from the no-entry signs.
    raw.sort(key=lambda r: r[2])
    signs, kept = [], []
    etr = cKDTree(no_entry) if len(no_entry) else None
    plates = []
    for q, h, kind, plate, wall in raw:
        if etr is not None and etr.query_ball_point(q, APART):
            continue
        if any(np.hypot(*(q - o)) < APART for o in kept):
            continue
        kept.append(q)
        pi = -1
        if plate:
            if plate not in plates:
                plates.append(plate)
            pi = plates.index(plate)
        signs.append([int(round(q[0] * 100)), int(round(q[1] * 100)), h, kind, pi, wall])

    res = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon',
        'source': 'tools/city/web_zones.py, from the CRITER retractable bollards, the calmed-traffic sections and the ZTL of the Métropole de Lyon, its road sections (voirie.json) and the kerbs of its road survey',
        'bollards': [[int(round(b['q'][0] * 100)), int(round(b['q'][1] * 100)), heading(b['out']), b['kind'], b['down'][0], b['down'][1], 1 if b['ztl'] else 0] for b in bollards],
        'signs': signs,
        'plates': plates,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        dump_json(res, f, ensure_ascii=False, separators=(',', ':'))
    c = [sum(1 for s in signs if s[3] == k) for k in range(3)]
    print(f'{len(bollards)} bollards ({sum(b["ztl"] for b in bollards)} of the ZTL; way read for {n_way[0]}, from their site for {n_way[1]})')
    print(f'entrances: {n_ped} pedestrian areas, {n_meet} zones de rencontre, {n_one} one-way starts -> signs {c[0]} B54, {c[1]} B52, {c[2]} C12; plates {plates}')
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB')


if __name__ == '__main__':
    main()
