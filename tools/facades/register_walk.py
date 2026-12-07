"""Phase A for the pedestrian streets: the 360° pictures taken on foot (hand-held GoPro Max rigs on
Panoramax, Licence Ouverte only) round the blocks no car picture sees. Their heading does not follow one
convention and their GPS wanders more, so each is registered with no heading prior (a sweep all round),
a wider position search, and the camera some 2 m above the ground.

python3 register_walk.py [ilot-101 ...]   (default: the blocks the plan has no sharp model for)
  -> walk.json (the pictures' metadata), reg/<id>.json like register.py, done_walk/<block>"""
import os, sys, json, time, subprocess, numpy as np
from multiprocessing import Pool
from geo import real
from conf import wpath, SLICE
from register import PLAN, OFF, neighbours, real_box

DONE = wpath('done_walk')
os.makedirs(DONE, exist_ok=True)
REG = wpath('reg')
LICENCES = {'etalab-2.0'}


def get(url):
    for k in range(5):
        r = subprocess.run(['curl', '-sL', '-m', '120', url], capture_output=True)
        try:
            return json.loads(r.stdout)
        except Exception:
            time.sleep(3 + 3 * k)
    return {}


def to_lonlat(x, z):
    from pyproj import Transformer
    T = Transformer.from_crs('EPSG:2154', 'EPSG:4326', always_xy=True)
    return T.transform(x + 842498, -z + 6519809)


def search(bid, reach=25):
    """The 360° pictures on foot round a block (Panoramax search, Licence Ouverte), as metadata."""
    x0, z0, x1, z1 = real_box(bid, reach)
    lo0, la0 = to_lonlat(x0, z1)
    lo1, la1 = to_lonlat(x1, z0)
    url = f'https://api.panoramax.xyz/api/search?bbox={lo0},{la0},{lo1},{la1}&limit=1000'
    out = []
    for f in get(url).get('features', []):
        p = f['properties']
        io = p.get('pers:interior_orientation', {})
        lic = p.get('license')
        if io.get('field_of_view') != 360 or lic not in LICENCES or io.get('camera_model') == 'Ladybug':
            continue
        lon, lat = f['geometry']['coordinates']
        x, z = real(lon, lat)
        out.append(dict(id=f['id'], coll=f.get('collection'), lon=lon, lat=lat, x=float(x), z=float(z), t=p.get('datetime'), lic=lic,
                        prov='walk', cam=io.get('camera_model'), az=p.get('view:azimuth'), size=io.get('sensor_array_dimensions'),
                        acc=p.get('quality:horizontal_accuracy'), hd=f['assets']['hd']['href'], rank=p.get('geovisio:rank_in_collection'), walk=True))
    return out


def candidates(ps, bid, n=24):
    """Every 5 m of each sequence, the nearest to the block's fronts first (at most n)."""
    ps = sorted(ps, key=lambda p: (p['coll'] or '', p['t'] or ''))
    out, last = [], {}
    for p in ps:
        l = last.get(p['coll'])
        if l is None or np.hypot(p['x'] - l[0], p['z'] - l[1]) >= 5.0:
            out.append(p); last[p['coll']] = (p['x'], p['z'])
    x0, z0, x1, z1 = real_box(bid)
    def d(p):
        return np.hypot(max(x0 - p['x'], 0, p['x'] - x1), max(z0 - p['z'], 0, p['z'] - z1))
    return sorted(out, key=d)[:n]


_ctx = {}


def work(args):
    p, nb = args
    from pano import Pano
    f = f'{REG}/{p["id"]}.json'
    if os.path.exists(f):
        o = json.load(open(f))
        if o.get('v') == 4:
            return o
    t = time.time()
    try:
        # (the photomesh blocks lack these streets' walls: the skyline against the roof survey first;
        # refine_walk.py then brings each picture onto the fronts painted from all of them)
        from skyline import sky_profile, locate
        from blk import ground
        P = Pano(p)
        obs = sky_profile(P.small_u8)
        r = None
        if np.isfinite(obs).mean() > 0.12:
            q, c, _ = locate(p['x'], p['z'], float(ground(p['x'], p['z'])), obs)
            r = dict(q=q.tolist(), score=float(max(0.0, 1 - c * 5)), margin=1.0, sky=float(c), n=int(np.isfinite(obs).sum()))
    except Exception as e:
        r = None
        print('fail', p['id'], e, flush=True)
    out = dict(meta=p, reg=r, v=4)
    json.dump(out, open(f, 'w'))
    print(p['id'][:8], p['cam'], p['t'][:7], 'score', r and round(r['score'], 3), 'margin', r and round(r['margin'], 3), r and np.round(np.array(r['q'][:2]) - [p['x'], p['z']], 1).tolist(), f'{time.time() - t:.0f}s', flush=True)
    return out


if __name__ == '__main__':
    blocks = sys.argv[1:] or [b['id'] for b in json.load(open(SLICE))['blocks'] if not b.get('pres')]
    meta = {}
    mf = wpath('walk.json')
    if os.path.exists(mf):
        meta = {p['id']: p for p in json.load(open(mf))}
    with Pool(int(os.environ.get('WALK_WORKERS', 3))) as pool:
        for bid in blocks:
            if os.path.exists(f'{DONE}/{bid}'):
                continue
            ps = search(bid)
            for p in ps:
                meta[p['id']] = p
            json.dump(list(meta.values()), open(mf, 'w'))
            cs = candidates(ps, bid)
            nb = neighbours(bid)
            print(bid, len(ps), 'pictures on foot,', len(cs), 'candidates', flush=True)
            list(pool.imap_unordered(work, [(p, nb) for p in cs], chunksize=1))
            open(f'{DONE}/{bid}', 'w').write(json.dumps([p['id'] for p in cs]))
