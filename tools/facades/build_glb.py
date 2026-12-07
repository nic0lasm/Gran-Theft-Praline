"""Builds the near and far GLBs of a block from its street pictures (texture.py) and its baked block.

python3 build_glb.py ilot-145 -> glb/ilot-145.glb (far: atlas with the street pictures shrunk into it)
                                 glb/ilot-145-pres.glb (near: the same mesh, its street fronts on the sharp atlas)
Uncompressed (JPEG); tools/landmarks/pack.mjs makes them KTX2 + meshopt."""
import sys, os, json, struct, numpy as np, cv2
from blk import Block
from conf import wpath

OUT = wpath('glb')
os.makedirs(OUT, exist_ok=True)
MAXW = 8192
MAXPX = 12_000_000
OFF = (166.55, 36.35)
COVER_MIN = 0.5  # share of a street piece the pictures cover, to make it sharp


def shelf(rects, maxw):
    """rects [(w,h)] -> positions, W, H (shelf packing, tallest first, 4 px gutters)."""
    order = sorted(range(len(rects)), key=lambda i: -rects[i][1])
    area = sum((w + 4) * (h + 4) for w, h in rects)
    W = min(maxw, max(max(w for w, _ in rects) + 4, int(2 ** np.ceil(np.log2(np.sqrt(area))))))
    W = int(np.ceil(W / 4) * 4)
    x = y = shelfh = 0
    at = [None] * len(rects)
    for i in order:
        w, h = rects[i]
        if x + w + 4 > W:
            x = 0; y += shelfh; shelfh = 0
        at[i] = (x + 2, y + 2)
        x += w + 4; shelfh = max(shelfh, h + 4)
    H = int(np.ceil((y + shelfh) / 4) * 4)
    return at, W, H


def jpeg(img, q=90):
    ok, b = cv2.imencode('.jpg', img[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, q])
    return b.tobytes()


def write_glb(path, name, prims, win=None):
    """prims: [(pos, nor, uv, idx, jpegbytes)]; win: dict(P, C, I) or None."""
    bufs, views, accs, meshes, mats, texs, imgs = [], [], [], [], [], [], []
    off = 0

    def add(data, target=None):
        nonlocal off
        b = data.tobytes()
        pad = (-len(b)) % 4
        views.append(dict(buffer=0, byteOffset=off, byteLength=len(b), **({'target': target} if target else {})))
        bufs.append(b + b'\0' * pad)
        off += len(b) + pad
        return len(views) - 1

    def acc(arr, typ, comp, target=None, minmax=False, normalized=False):
        v = add(arr, target)
        a = dict(bufferView=v, componentType=comp, count=int(arr.shape[0]), type=typ)
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a)
        return len(accs) - 1
    primitives = []
    for k, (pos, nor, uv, idx, jp, *tag) in enumerate(prims):
        ip = acc(pos.astype(np.float32), 'VEC3', 5126, 34962, True)
        inn = acc(nor.astype(np.float32), 'VEC3', 5126, 34962)
        iu = acc(uv.astype(np.float32), 'VEC2', 5126, 34962)
        ii = acc(idx.astype(np.uint32).ravel(), 'SCALAR', 5125, 34963)
        if isinstance(jp, int):  # the texture of an earlier primitive
            ti = jp
        else:
            bv = add(np.frombuffer(jp, np.uint8))
            imgs.append(dict(bufferView=bv, mimeType='image/jpeg'))
            texs.append(dict(source=len(imgs) - 1, sampler=0))
            ti = len(texs) - 1
        mats.append(dict(name=f'{name}-{tag[0] if tag else k}', pbrMetallicRoughness=dict(baseColorTexture=dict(index=ti), metallicFactor=0, roughnessFactor=0.92)))
        primitives.append(dict(attributes=dict(POSITION=ip, NORMAL=inn, TEXCOORD_0=iu), indices=ii, material=len(mats) - 1))
    meshes.append(dict(name=name, primitives=primitives))
    nodes = [dict(name=name, mesh=0)]
    if win is not None:
        ip = acc(win['P'].astype(np.float32), 'VEC3', 5126, 34962, True)
        C = win['C']
        ic = acc(C.astype(np.float32), 'VEC4' if C.shape[1] == 4 else 'VEC3', 5126, 34962)
        ii = acc(win['I'].astype(np.uint32).ravel(), 'SCALAR', 5125, 34963)
        mats.append(dict(name='fenetres', pbrMetallicRoughness=dict(baseColorFactor=[0, 0, 0, 1])))
        meshes.append(dict(name='fenetres', primitives=[dict(attributes=dict(POSITION=ip, COLOR_0=ic), indices=ii, material=len(mats) - 1)]))
        nodes.append(dict(name='fenetres', mesh=1))
    gl = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes,
              materials=mats, textures=texs, images=imgs, samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
              accessors=accs, bufferViews=views, buffers=[dict(byteLength=off)])
    js = json.dumps(gl, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    bin_ = b''.join(bufs)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)


def quad_prim(meta, js, f):
    """The flat fronts of the walls the photomesh missed (texture.py quads, walls.py keeps the well
    covered ones), one primitive over their own atlas at f of their size: (P, N, UV, I, jpeg, 'facades')."""
    qs = [q for q in meta.get('quads', []) if q['j'] in js]
    if not qs:
        return None
    ims = [cv2.imread(q['file'])[:, :, ::-1] for q in qs]
    ims = [cv2.resize(im, (max(4, int(im.shape[1] * f)), max(4, int(im.shape[0] * f))), interpolation=cv2.INTER_AREA) for im in ims]
    at, W, H = shelf([(im.shape[1], im.shape[0]) for im in ims], 4096)
    atlas = np.zeros((H, W, 3), np.uint8); atlas[:] = (150, 145, 138)
    P, N, UV, I = [], [], [], []
    for q, im, (x, y) in zip(qs, ims, at):
        h, w = im.shape[:2]
        atlas[y:y + h, x:x + w] = im
        x0, z0, x1, z1 = q['wall']
        L = np.hypot(x1 - x0, z1 - z0); tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = q.get('n', (tz, -tx))
        y_top, y_bot = q['ground'] + q['top'], q['ground'] + q['cut']
        # (the texels' grid: w texels of TARGET along the wall from its first end, rows from the top)
        l = q['size'][0] * meta['target']
        ax, az = x0 + OFF[0], z0 + OFF[1]
        bx, bz = ax + tx * l, az + tz * l
        n0 = len(P)
        P += [(ax, y_top, az), (bx, y_top, bz), (bx, y_bot, bz), (ax, y_bot, az)]
        N += [(nx, 0, nz)] * 4
        UV += [(x / W, y / H), ((x + w) / W, y / H), ((x + w) / W, (y + h) / H), (x / W, (y + h) / H)]
        a_, b_, c_ = (np.array(P[n0 + k]) for k in (0, 1, 2))
        if np.dot(np.cross(b_ - a_, c_ - a_), (nx, 0, nz)) > 0:  # (front faces outward)
            I += [(n0, n0 + 1, n0 + 2), (n0, n0 + 2, n0 + 3)]
        else:
            I += [(n0, n0 + 2, n0 + 1), (n0, n0 + 3, n0 + 2)]
    return np.array(P), np.array(N), np.array(UV), np.array(I), jpeg(atlas, 90), 'facades'


def main(bid):
    B = Block(bid)
    meta_path = os.path.join(wpath('out'), f'{bid}.json')
    meta = json.load(open(meta_path))
    allpics = {p['k']: (p, cv2.imread(p['file'])[:, :, ::-1]) for p in meta['pieces']}
    # the street fronts the pictures cover well go sharp; the others ('loin': no picture saw
    # them, pedestrian streets...) keep the photomesh, which the game shows only from afar
    # the triangles the street pictures make sharp (walls.py: whole plan walls well covered)
    wf = os.path.join(os.path.dirname(meta_path), f'{bid}-walls.json')
    sharp_tri = np.array(json.load(open(wf))['tris'], bool) if os.path.exists(wf) else np.zeros(len(B.I), bool)
    pics = {k: v for k, v in allpics.items() if sharp_tri[B.tri_piece == k].any()}
    quads = json.load(open(wf)).get('quads', []) if os.path.exists(wf) else []
    keep = json.load(open(wf)).get('keep', []) if os.path.exists(wf) else []
    if not pics and not quads:
        far = B.atlas.copy()
        for k, (p, im) in allpics.items():
            x0, y0, x1, y1 = p['rect']
            far[y0:y1, x0:x1] = cv2.resize(im, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)
        write_glb(f'{OUT}/{bid}.glb', bid, [(B.P, B.N, B.UV, B.I, jpeg(far, 88))], B.win)
        if os.path.exists(f'{OUT}/{bid}-pres.glb'):
            os.remove(f'{OUT}/{bid}-pres.glb')
        print(bid, 'no well covered front: far model only')
        return
    if not pics:
        pics = {k: v for k, v in list(allpics.items())[:1]}  # (an atlas to start from; no triangle uses it)
    # near atlas: the street pictures, shrunk together if they would not fit
    f = 1.0
    while True:
        rects = [(int(round(im.shape[1] * f)), int(round(im.shape[0] * f))) for p, im in pics.values()]
        at, W, H = shelf(rects, MAXW)
        # (the KTX2 encoder takes at most ~12.5 Mpx a texture)
        if (H <= MAXW // 2 and W * H <= MAXPX) or f < 0.3:
            break
        f *= 0.9
    near = np.zeros((H, W, 3), np.uint8); near[:] = (138, 131, 120)
    place = {}
    for (k, (p, im)), (x, y), (w, h) in zip(pics.items(), at, rects):
        imr = cv2.resize(im, (w, h), interpolation=cv2.INTER_AREA) if (w, h) != (im.shape[1], im.shape[0]) else im
        near[y:y + h, x:x + w] = imr
        # gutters: the picture's own edge
        near[max(0, y - 2):y, x:x + w] = imr[:1]; near[y + h:y + h + 2, x:x + w] = imr[-1:]
        near[y - 2 if y >= 2 else 0:y + h + 2, max(0, x - 2):x] = near[y - 2 if y >= 2 else 0:y + h + 2, x:x + 1]
        near[y - 2 if y >= 2 else 0:y + h + 2, x + w:x + w + 2] = near[y - 2 if y >= 2 else 0:y + h + 2, x + w - 1:x + w]
        place[k] = (x, y, w / im.shape[1] * p['scale'], p['rect'])
    # far atlas: the street pictures shrunk into their pieces
    far = B.atlas.copy()
    for k, (p, im) in allpics.items():
        x0, y0, x1, y1 = p['rect']
        far[y0:y1, x0:x1] = cv2.resize(im, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)
    # split triangles: street pieces -> near atlas uvs
    tp = B.tri_piece
    on = sharp_tri & np.isin(tp, list(place.keys()))
    uvp = B.UV * [B.W, B.H]
    uvn = B.UV.copy()
    for k, (x, y, s, rect) in place.items():
        vs = np.unique(B.I[tp == k].ravel())
        uvn[vs, 0] = (x + (uvp[vs, 0] - rect[0]) * s) / W
        uvn[vs, 1] = (y + (uvp[vs, 1] - rect[1]) * s) / H

    def sub(tris, uv):
        I = B.I[tris]
        vs, inv = np.unique(I.ravel(), return_inverse=True)
        return B.P[vs], B.N[vs], uv[vs], inv.reshape(-1, 3)
    farj = jpeg(far, 88)
    qfar, qnear = quad_prim(meta, quads, 0.33), quad_prim(meta, quads, 1.0)
    write_glb(f'{OUT}/{bid}.glb', bid, [(B.P, B.N, B.UV, B.I, farj)] + ([qfar] if qfar else []), B.win)
    side = np.isin(tp, [p['k'] for p in B.piece if p['side']])
    loin = side & ~on
    loin[keep] = False  # behind a sharp wall (set-back storeys): photographed near the camera too
    rest = ~on & ~loin
    prims = []
    if rest.any():
        prims.append(sub(np.nonzero(rest)[0], B.UV) + (farj, 0))
    if loin.any():  # shares the far atlas, or carries it when nothing else does
        prims.append(sub(np.nonzero(loin)[0], B.UV) + (0 if prims else farj, 'loin'))
    if on.any():
        prims.append(sub(np.nonzero(on)[0], uvn) + (jpeg(near, 90), 1))
    if qnear:
        prims.append(qnear)
    write_glb(f'{OUT}/{bid}-pres.glb', bid, prims, B.win)
    cv2.imwrite(os.path.join(wpath('out'), f'{bid}-near-atlas.jpg'), near[:, :, ::-1], [cv2.IMWRITE_JPEG_QUALITY, 80])
    print(bid, 'near atlas', W, H, 'f', round(f, 2), 'far', B.W, B.H, os.path.getsize(f'{OUT}/{bid}-pres.glb') / 1e6, 'MB')


if __name__ == '__main__':
    for b in sys.argv[1:]:
        main(b)
