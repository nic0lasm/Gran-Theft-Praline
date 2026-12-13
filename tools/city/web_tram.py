#!/usr/bin/env python3
"""The tram line T1 on the Rhône's left bank, for the web game (tram.js).

From OpenStreetMap (ODbL): the two one-way tracks of the T1 (railway=tram,
name=T1) along rue Servient and the cours de la Liberté, the stop
positions and platforms of its stations, in the game's frame (web_zone.py:
the real-city frame of web_export.py moved by DX, DZ). Each track is kept a
little beyond the game's zone, where the trams come in and go out.

  python3 tools/city/web_tram.py [--osm cached.xml] [--out web/src/world/tramT1.json]
"""

import argparse
import json
import math
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(__file__))
import citylib as cl  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OSM_MAP = 'https://api.openstreetmap.org/api/0.6/map'
# lon0, lat0, lon1, lat1: rue Servient and the cours de la Liberté, from
# Saxe-Préfecture to Guillotière - Gabriel Péri.
BBOX = (4.8395, 45.7540, 4.8500, 45.7620)
ORIGIN = (842498.0, 6519809.0)  # web_export.py's real-city frame
# web_zone.py's frame shift and zone (copied: it needs scipy to load)
DX, DZ = -166.55, -36.35
ZONE = (-1360, 730, -1590, 840)
MARGIN = 170  # metres of track kept past the zone's edge


def game_xz(lon, lat):
    e, n = cl.lonlat_to_l93(lon, lat)
    return round(e - ORIGIN[0] + DX, 2), round(-(n - ORIGIN[1]) + DZ, 2)


def inside(p, m=0):
    x0, x1, z0, z1 = ZONE
    return x0 - m <= p[0] <= x1 + m and z0 - m <= p[1] <= z1 + m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--osm', help='a saved answer of the OSM map call (else fetched)')
    ap.add_argument('--out', default=os.path.join(ROOT, 'web', 'src', 'world', 'tramT1.json'))
    args = ap.parse_args()
    if args.osm:
        data = open(args.osm, 'rb').read()
    else:
        url = OSM_MAP + '?bbox=' + ','.join(f'{v:.4f}' for v in BBOX)
        req = urllib.request.Request(url, headers={'User-Agent': cl.USER_AGENT})
        data = urllib.request.urlopen(req, timeout=120).read()
    root = ET.fromstring(data)
    nodes, ntags = {}, {}
    for n in root.iter('node'):
        nodes[n.get('id')] = game_xz(float(n.get('lon')), float(n.get('lat')))
        t = {x.get('k'): x.get('v') for x in n.iter('tag')}
        if t:
            ntags[n.get('id')] = t
    ways = []
    platforms = []
    for w in root.iter('way'):
        t = {x.get('k'): x.get('v') for x in w.iter('tag')}
        ids = [nd.get('ref') for nd in w.iter('nd') if nd.get('ref') in nodes]
        if t.get('railway') == 'tram' and t.get('name') == 'T1' and t.get('oneway') == 'yes':
            ways.append(ids)
        elif t.get('railway') == 'platform' and t.get('name'):
            platforms.append({'name': t['name'], 'pts': [nodes[i] for i in ids]})
    # Chain the one-way pieces into tracks (one per direction).
    by_start = {w[0]: w for w in ways}
    ends = {w[-1] for w in ways}
    tracks = []
    for w in ways:
        if w[0] in ends:
            continue
        ids, cur = list(w), w
        while cur[-1] in by_start:
            cur = by_start[cur[-1]]
            ids += cur[1:]
        tracks.append(ids)
    out_tracks = []
    for ids in tracks:
        pts = [nodes[i] for i in ids]
        keep = [i for i, p in enumerate(pts) if inside(p, MARGIN)]
        if not keep or not any(inside(p) for p in pts):
            continue
        pts = pts[max(0, keep[0] - 1):keep[-1] + 2]
        ids = ids[max(0, keep[0] - 1):keep[-1] + 2]
        stops = []
        for k, i in enumerate(ids):
            t = ntags.get(i, {})
            if t.get('railway') == 'tram_stop' or (t.get('public_transport') == 'stop_position' and t.get('name')):
                stops.append({'name': t.get('name'), 'i': k})
        # Southbound (towards Debourg) runs down the cours de la Liberté.
        south = pts[-1][1] > pts[0][1]
        out_tracks.append({'dir': 'S' if south else 'N', 'to': ['Debourg'] if south else ['IUT Feyssine', 'INSA - Einstein'],
                           'pts': pts, 'stops': stops})
    plats = [p for p in platforms if any(inside(q, 40) for q in p['pts'])]
    out = {
        'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
        'copyright': 'https://www.openstreetmap.org/copyright',
        'source': 'tools/city/web_tram.py, OpenStreetMap map call ' + ','.join(f'{v:.4f}' for v in BBOX),
        'line': 'T1', 'tracks': sorted(out_tracks, key=lambda t: t['dir']), 'platforms': plats,
    }
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    for t in out['tracks']:
        L = sum(math.dist(a, b) for a, b in zip(t['pts'], t['pts'][1:]))
        print(t['dir'], len(t['pts']), 'points', round(L), 'm', [s['name'] for s in t['stops']])
    print(len(plats), 'platforms ->', args.out)


if __name__ == '__main__':
    main()
