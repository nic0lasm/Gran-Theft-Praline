#!/usr/bin/env python3
"""What the open ground of the hill of Fourvière is: gardens, woods, paved
squares and the paths through them.

The road survey's ground map (sol.png of web_export.py) knows the streets:
whatever lies between the Métropole's urban blocks and is not carriageway
is pavement. On the Presqu'île that holds, but the hill of Fourvière is
mostly open ground outside any block, and there the convents' gardens, the
wooded slopes of the Parc des Hauteurs and of the Rosaire, the Roman
theatres and their lawns would all be paved. This script gathers, for the
zone of web_export.py, what that ground is:

  - green: IGN BD TOPO vegetation (woods, hedges, orchards, moors) and the
    OpenStreetMap areas of parks, gardens, grass, woods, scrub, meadows;
  - paved: the OpenStreetMap areas of pedestrian squares and esplanades,
    car parks, the Roman theatres' tiers (archaeological sites) and the
    playgrounds and pitches;
  - paths: the OpenStreetMap footways, paths, steps and pedestrian streets
    (lines), with a width;
  - woods (BD TOPO woods and forests, OpenStreetMap woods, forests and
    scrub) and sites (the Roman theatres: web_zone.py leaves them out of
    the playable land, tools/landmarks bakes them from the photomesh);
  - trees: the crowns of the IGN LiDAR HD canopy height model (MNH, 1 m,
    Licence Ouverte 2.0) over the hill (web_slice_street.py keeps those on
    its green ground, buildings and walls left out), each a
    local top of the canopy at least TREE_H m high, MIN_GAP m from the
    next: [x, z, height, crown]. The Métropole's tree inventory holds the
    street and park trees only; these are the gardens' and the woods'.

web_slice_street.py reads it (verdure.json in the zone folder) over the
hill's land (web_zone.py fourviere_mask): pavement and courtyard cells
far from any carriageway or pedestrian street become green unless a paved
area holds them, and the paths are laid across the green.

    python3 tools/city/web_hill_ground.py --raw assets/geo/raw/lyon --zone <presqu-ile-3>

Writes <zone>/verdure.json, in the frame of web_export.py (x = E - 842498,
z = -(N - 6519809)): {green: [rings], paved: [rings], paths: [[w, pts]],
woods: [rings], sites: [rings], trees: [[x, z, h, crown]]}.
OpenStreetMap data, ODbL (like osm.json); IGN BD TOPO, Licence Ouverte 2.0.
"""

import argparse
import glob
import json
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET

import numpy as np
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citylib as cl  # noqa: E402

E0, N0 = 842498.0, 6519809.0
GREEN_TAGS = {
    'leisure': {'park', 'garden', 'nature_reserve'},
    'landuse': {'grass', 'forest', 'meadow', 'orchard', 'vineyard', 'allotments', 'flowerbed', 'village_green', 'recreation_ground'},
    'natural': {'wood', 'scrub', 'grassland', 'heath'},
}
PAVED_TAGS = {
    'highway': {'pedestrian', 'footway'},
    'place': {'square'},
    'amenity': {'parking'},
    'historic': {'archaeological_site'},
    'leisure': {'playground', 'pitch'},
}
PATH_W = {'footway': 2.0, 'path': 1.6, 'steps': 2.4, 'pedestrian': 4.0, 'track': 2.5, 'cycleway': 2.0}
WOOD_TAGS = {'landuse': {'forest'}, 'natural': {'wood', 'scrub'}}
SITE_TAGS = {'historic': {'archaeological_site'}}
SITE_MAX = 20000.0  # m²
BDTOPO_WOOD = {'Bois', 'Forêt fermée de feuillus', 'Forêt fermée de conifères', 'Forêt fermée mixte', 'Forêt ouverte'}
BDTOPO_GREEN = {'Bois', 'Forêt fermée de feuillus', 'Forêt fermée de conifères', 'Forêt fermée mixte',
                'Forêt ouverte', 'Haie', 'Lande ligneuse', 'Verger', 'Vigne', 'Peupleraie', 'Zone arborée'}


# The hill's box for the canopy read (Lambert-93 E0, N0, E1, N1, 1 m pixels).
HILL_BOX = (841100, 6519240, 841950, 6520040)
MNH = 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93'
WMS = 'https://data.geopf.fr/wms-r/wms'
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache')
TREE_H, MIN_GAP, SMOOTH = 5.0, 7.0, 2.0


def canopy_trees():
    """Tops of the LiDAR canopy over the hill's box (tools/city frame);
    web_slice_street.py keeps those on the hill's green ground."""
    E0b, N0b, E1b, N1b = HILL_BOX
    w, h = E1b - E0b, N1b - N0b
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, 'lidar-hd-mnh-%d-%d-%d-%d.f32' % HILL_BOX)
    if not os.path.exists(path):
        url = (f'{WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS={MNH}&STYLES='
               f'&CRS=EPSG:2154&BBOX={E0b},{N0b},{E1b},{N1b}&WIDTH={w}&HEIGHT={h}&FORMAT=image/x-bil;bits=32')
        with urllib.request.urlopen(url, timeout=300) as r:
            data = r.read()
        if len(data) != w * h * 4:
            raise SystemExit(f'canopy read: {len(data)} bytes, expected {w * h * 4}')
        open(path, 'wb').write(data)
    a = np.fromfile(path, '<f4').reshape(h, w)
    a = np.where((a > 0) & (a < 60), a, 0)
    # (row 0 north: pixel (i, j) is x = E0b - E0 + j + 0.5, z = -(N1b - N0) + i + 0.5)
    x0, z0 = E0b - E0, -(N1b - N0)
    s = ndimage.gaussian_filter(a, SMOOTH)
    top = (s == ndimage.maximum_filter(s, size=2 * int(MIN_GAP) - 1)) & (s >= TREE_H)
    out = []
    for i, j in zip(*np.nonzero(top)):
        hgt = float(a[max(0, i - 1):i + 2, max(0, j - 1):j + 2].max())
        out.append([round(x0 + j + 0.5, 2), round(z0 + i + 0.5, 2), round(hgt, 1), round(min(15.0, max(3.0, 0.55 * hgt)), 1)])
    return out


def xz(lon, lat):
    e, n = cl.lonlat_to_l93(lon, lat)
    return [round(e - E0, 2), round(-(n - N0), 2)]


def tagged(tags, table):
    return any(tags.get(k) in v for k, v in table.items())


def join_rings(ways):
    """Outer member ways of a multipolygon joined end to end into rings."""
    rings, open_ = [], [list(w) for w in ways if len(w) >= 2]
    while open_:
        cur = open_.pop()
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, w in enumerate(open_):
                if w[0] == cur[-1]:
                    cur += w[1:]
                elif w[-1] == cur[-1]:
                    cur += w[::-1][1:]
                elif w[-1] == cur[0]:
                    cur = w[:-1] + cur
                elif w[0] == cur[0]:
                    cur = w[::-1][:-1] + cur
                else:
                    continue
                open_.pop(i)
                changed = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
    return rings


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--raw', required=True, help='raw zone of fetch.py (osm_*.osm, bdtopo_zone_de_vegetation.geojson)')
    ap.add_argument('--zone', required=True, help='zone folder of web_export.py (verdure.json is written there)')
    a = ap.parse_args()

    nodes, ways, rels = {}, {}, {}
    for path in sorted(glob.glob(os.path.join(a.raw, 'osm_*.osm'))):
        for el in ET.parse(path).getroot():
            if el.tag == 'node':
                nodes[el.get('id')] = (float(el.get('lon')), float(el.get('lat')))
            elif el.tag == 'way':
                ways[el.get('id')] = ([nd.get('ref') for nd in el.findall('nd')],
                                      {t.get('k'): t.get('v') for t in el.findall('tag')})
            elif el.tag == 'relation':
                rels[el.get('id')] = ([(m.get('type'), m.get('ref'), m.get('role')) for m in el.findall('member')],
                                      {t.get('k'): t.get('v') for t in el.findall('tag')})

    def pts(refs):
        return [xz(*nodes[r]) for r in refs if r in nodes]

    green, paved, paths, woods, sites = [], [], [], [], []
    for refs, tags in ways.values():
        closed = len(refs) >= 4 and refs[0] == refs[-1]
        hw = tags.get('highway')
        if closed and (tags.get('area') == 'yes' or hw not in PATH_W):
            if tagged(tags, WOOD_TAGS):
                woods.append(pts(refs))
            if tagged(tags, SITE_TAGS):
                sites.append(pts(refs))
            if tagged(tags, GREEN_TAGS):
                green.append(pts(refs))
                continue
            if tagged(tags, PAVED_TAGS):
                paved.append(pts(refs))
                continue
        if hw in PATH_W and tags.get('area') != 'yes':
            w = PATH_W[hw]
            try:
                w = max(1.0, min(8.0, float(tags.get('width', w))))
            except ValueError:
                pass
            paths.append([w, pts(refs)])
    for members, tags in rels.values():
        if tags.get('type') != 'multipolygon':
            continue
        kind = 'green' if tagged(tags, GREEN_TAGS) else 'paved' if tagged(tags, PAVED_TAGS) else None
        if not kind:
            continue
        outer = [ways[ref][0] for typ, ref, role in members if typ == 'way' and role in ('outer', '') and ref in ways]
        for ring in join_rings(outer):
            (green if kind == 'green' else paved).append(pts(ring))
            if tagged(tags, WOOD_TAGS):
                woods.append(pts(ring))
            if tagged(tags, SITE_TAGS):
                sites.append(pts(ring))

    veg = os.path.join(a.raw, 'bdtopo_zone_de_vegetation.geojson')
    if os.path.exists(veg):
        for f in json.load(open(veg, encoding='utf-8'))['features']:
            g = f.get('geometry')
            if not g or f['properties'].get('nature') not in BDTOPO_GREEN:
                continue
            polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
            for poly in polys:
                ring = [[round(e - E0, 2), round(-(n - N0), 2)] for e, n, *_ in poly[0]]
                green.append(ring)
                if f['properties'].get('nature') in BDTOPO_WOOD:
                    woods.append(ring)

    out = {
        'licence': 'ODbL 1.0 (OpenStreetMap contributors); Licence Ouverte 2.0 (IGN BD TOPO)',
        'source': 'tools/city/web_hill_ground.py',
        'green': [r for r in green if len(r) >= 4],
        'paved': [r for r in paved if len(r) >= 4],
        'paths': [p for p in paths if len(p[1]) >= 2],
        'woods': [r for r in woods if len(r) >= 4],
        # (the monuments themselves, not the park round them)
        'sites': [r for r in sites if len(r) >= 4 and abs(cl.ring_area(r)) < SITE_MAX],
    }
    out['trees'] = canopy_trees()
    with open(os.path.join(a.zone, 'verdure.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, separators=(',', ':'))
    print(f"verdure.json: {len(out['green'])} green, {len(out['paved'])} paved, {len(out['paths'])} paths, "
          f"{len(out['woods'])} woods, {len(out['sites'])} sites, {len(out['trees'])} canopy trees")


if __name__ == '__main__':
    main()
