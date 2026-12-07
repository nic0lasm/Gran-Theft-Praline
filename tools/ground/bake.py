"""Bakes the ground detail atlases of the web game from scanned CC0 surfaces.

Poly Haven (https://polyhaven.com, CC0 1.0) scans of real asphalt, granite,
gravel and grass are cut to clean pieces (no big crack, no joint), flattened
(the scan's own uneven light divided out), turned into a modulator round
mid grey and packed in two atlases of 4 x 2 slots:

  colour : linear albedo / its local mean, x 0.5 (0.5 = no change), AO in
  relief : R, G = the surface normal's tangent x, y (y along the image rows,
           top row first, as a KTX2 texture reads), B = roughness

Slots (left to right, top row first) and the metres one slot covers:
  0 road asphalt (asphalt_02)       1 granite (granite_tile_03)
  2 red gravel (red_laterite)       3 grass (leafy_grass)
  4 pavement asphalt (asphalt_07)    5 slab stone (large_floor_tiles_02)
  6, 7 granite setts (cobblestone_floor_08, cobblestone_floor_03): the
       lanes of Vieux Lyon; whole scans (they tile), their stones' own
       shades kept
The game reads SLOT_METRES from ground.json written beside the atlases.

Run from the repository root:
  python3 tools/ground/bake.py            (downloads into tools/ground/cache)
  node tools/ground/encode.mjs            (PNG -> KTX2 in assets/textures/ground)
"""
import hashlib, json, os, sys, urllib.request
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
OUT = os.path.join(HERE, 'out')
S = 768

# name, resolution, physical size of the whole scan (m), crop box (x0, y0, size) in that resolution
SLOTS = [
    ('asphalt_02', '2k', 3.0, (372, 170, 830)),
    ('granite_tile_03', '4k', 1.802, (1420, 110, 1180)),
    ('red_laterite_soil_stones', '2k', 2.0, (512, 512, 1024)),
    ('leafy_grass', '2k', 2.0, (300, 700, 1024)),
    ('asphalt_07', '2k', 2.5, (512, 512, 1024)),
    ('large_floor_tiles_02', '4k', 3.0, (1430, 1430, 1240)),
    ('cobblestone_floor_08', '2k', 2.0, (0, 0, 2048)),
    ('cobblestone_floor_03', '2k', 2.4, (0, 0, 2048)),
]
COLS = 4
MAPS = {'diff': 'diff', 'nor_gl': 'nor_gl', 'rough': 'rough', 'ao': 'ao'}
CHROMA = [0.55, 0.35, 0.8, 0.9, 0.5, 0.45, 0.6, 0.7]  # local colour variation kept
AO_K = [0.6, 0.5, 0.7, 0.6, 0.5, 0.5, 0.6, 0.6]
# radius of the blur whose light is divided out (pixels of a slot): the
# setts keep each stone's own shade, only the scan's broad light goes
FLAT = [S // 32] * 6 + [S // 4] * 2


def fetch(name, res, m):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f'{name}_{m}_{res}.jpg')
    if not os.path.exists(path):
        url = f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{res}/{name}/{name}_{m}_{res}.jpg'
        print('fetch', url, file=sys.stderr)
        with urllib.request.urlopen(url, timeout=300) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def s2l(a):
    a = a / 255.0
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def box(a, r, axis):
    # running mean over 2r+1 samples, wrapping (the scans tile)
    c = np.cumsum(np.concatenate([np.take(a, range(-r - 1, 0), axis=axis), a, np.take(a, range(0, r), axis=axis)], axis=axis), axis=axis)
    n = a.shape[axis]
    hi = np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, range(0, n), axis=axis)
    return (hi - lo) / (2 * r + 1)


def blur(a, r):
    for _ in range(3):
        a = box(box(a, r, 0), r, 1)
    return a


def load(name, res, m, box_):
    im = Image.open(fetch(name, res, m))
    x0, y0, s = box_
    im = im.crop((x0, y0, x0 + s, y0 + s)).resize((S, S), Image.LANCZOS)
    return np.asarray(im.convert('RGB') if m != 'rough' and m != 'ao' else im.convert('L'), dtype=np.float64)


def main():
    os.makedirs(OUT, exist_ok=True)
    col = np.zeros((2 * S, COLS * S, 3), np.uint8)
    rel = np.zeros((2 * S, COLS * S, 3), np.uint8)
    meta = {'slots': [], 'source': 'Poly Haven (polyhaven.com), CC0 1.0', 'files': {}}
    for i, (name, res, size, bx) in enumerate(SLOTS):
        d = s2l(load(name, res, 'diff', bx))
        ao = load(name, res, 'ao', bx) / 255.0
        d *= (ao ** AO_K[i])[..., None]
        # The scan's own light and big blotches out: what is left is the grain.
        low = blur(d, FLAT[i])
        mod = d / np.maximum(low, 1e-4)
        lum = mod @ np.array([0.2126, 0.7152, 0.0722])
        mod = lum[..., None] + (mod - lum[..., None]) * CHROMA[i]
        mod /= mod.reshape(-1, 3).mean(0)
        c = np.clip(mod * 0.5 * 255 + 0.5, 0, 255).astype(np.uint8)
        n = load(name, res, 'nor_gl', bx) / 255.0 * 2 - 1
        rough = load(name, res, 'rough', bx)
        r = np.stack([n[..., 0] * 0.5 + 0.5, 0.5 - n[..., 1] * 0.5, rough / 255.0], -1)
        ry, rx = divmod(i, COLS)
        col[ry * S:(ry + 1) * S, rx * S:(rx + 1) * S] = c
        rel[ry * S:(ry + 1) * S, rx * S:(rx + 1) * S] = np.clip(r * 255 + 0.5, 0, 255).astype(np.uint8)
        metres = size * bx[2] / {'2k': 2048, '4k': 4096}[res]
        meta['slots'].append({'name': name, 'metres': round(metres, 4), 'rough': round(float(rough.mean() / 255), 3)})
        for m in MAPS:
            p = fetch(name, res, m)
            meta['files'][os.path.basename(p)] = hashlib.sha256(open(p, 'rb').read()).hexdigest()
        print(name, 'metres', round(metres, 3), 'rough', round(float(rough.mean() / 255), 3), file=sys.stderr)
    Image.fromarray(col).save(os.path.join(OUT, 'sol-couleur.png'))
    Image.fromarray(rel).save(os.path.join(OUT, 'sol-relief.png'))
    json.dump(meta, open(os.path.join(OUT, 'ground.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
