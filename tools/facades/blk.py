"""Block geometry: load unpacked block, find atlas pieces, rasterise world positions."""
import os, json, numpy as np
from conf import wpath, DATA
from PIL import Image

ROOT = wpath('blocks')
MNT = None


VL = None


def vieux_ground():
    """Vieux Lyon's street level from its photomesh blocks. mnt.f32 is interpolated from the
    Métropole's spot heights, too few at the foot of Fourvière: there it climbs the hill across the
    lanes (up to 20 m above rue Saint-Jean). Each vieux block of the plan stands on the ground its
    photomesh gives (its cut, groundH, above it): points along its walls at that height."""
    global VL
    if VL is None:
        from scipy.spatial import cKDTree
        from conf import SLICE
        plan = json.load(open(SLICE))
        own = {}
        for b in plan['blocks']:
            if b['id'].startswith('vieux'):
                for k in b['buildings']:
                    own[k] = -float(b['y'])
        P, H = [], []
        for w in plan['walls']:
            if w[0] not in own:
                continue
            x0, z0, x1, z1 = w[1:5]
            n = max(2, int(np.hypot(x1 - x0, z1 - z0) / 2) + 1)
            for t in np.linspace(0, 1, n):
                P.append((x0 + (x1 - x0) * t + 166.55, z0 + (z1 - z0) * t + 36.35)); H.append(own[w[0]])
        VL = (cKDTree(np.array(P)), np.array(H))
    return VL


def ground(x, z):
    global MNT
    if MNT is None:
        m = json.load(open(os.path.join(DATA, 'mnt.json')))
        a = np.fromfile(os.path.join(DATA, 'mnt.f32'), dtype='<f4').reshape(m['nz'], m['nx'])
        MNT = (a, m['x0'], m['z0'])
    a, gx0, gz0 = MNT
    i = np.clip(np.floor(np.asarray(x) - gx0).astype(int), 0, a.shape[1] - 1)
    j = np.clip(np.floor(np.asarray(z) - gz0).astype(int), 0, a.shape[0] - 1)
    g = a[j, i]
    if os.environ.get('VIEUX_GROUND', '1') == '1':
        # (in Vieux Lyon, west of the Saône's middle, within 60 m of its blocks: their street level,
        # inverse distance weighted)
        kd, H = vieux_ground()
        X = np.stack(np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float)), -1)
        d, k = kd.query(X.reshape(-1, 2), k=8)
        w = 1.0 / np.maximum(d, 1.0) ** 2
        v = ((w * H[k]).sum(1) / w.sum(1)).reshape(X.shape[:-1])
        g = np.where((d[:, 0].reshape(X.shape[:-1]) < 60) & (X[..., 0] < -320), v, g)
    return g


class Block:
    def __init__(self, bid):
        d = json.load(open(f'{ROOT}/{bid}.json'))
        m = d[bid]
        self.id = bid
        self.P = np.array(m['POSITION']['data'], np.float64).reshape(-1, 3)
        self.N = np.array(m['NORMAL']['data'], np.float64).reshape(-1, 3)
        self.UV = np.array(m['TEXCOORD_0']['data'], np.float64).reshape(-1, 2)
        self.I = np.array(m['index'], np.int64).reshape(-1, 3)
        self.atlas = np.asarray(Image.open(f'{ROOT}/{m["tex"]}').convert('RGB'))
        self.H, self.W = self.atlas.shape[:2]
        w = d.get('fenetres')
        self.win = None
        if w:
            self.win = dict(P=np.array(w['POSITION']['data']).reshape(-1, 3), C=np.array(w['COLOR_0']['data']).reshape(-1, w['COLOR_0']['n']), I=np.array(w['index']).reshape(-1, 3))
        self.pieces()

    def pieces(self):
        """Connected triangle groups -> merged uv rectangles (atlas pieces)."""
        n = len(self.P)
        par = np.arange(n)

        def find(a):
            r = a
            while par[r] != r:
                r = par[r]
            while par[a] != r:
                par[a], a = r, par[a]
            return r
        for a, b, c in self.I:
            ra, rb, rc = find(a), find(b), find(c)
            par[rb] = ra
            par[find(rc)] = ra
        roots = np.array([find(i) for i in range(n)])
        tri_root = roots[self.I[:, 0]]
        uvp = self.UV * [self.W, self.H]
        rects = []
        for r in np.unique(tri_root):
            t = self.I[tri_root == r]
            u = uvp[t.ravel()]
            rects.append([u[:, 0].min(), u[:, 1].min(), u[:, 0].max(), u[:, 1].max(), [r]])
        # merge overlapping rectangles
        changed = True
        while changed:
            changed = False
            out = []
            for R in rects:
                for O in out:
                    if R[0] < O[2] + 1 and R[2] > O[0] - 1 and R[1] < O[3] + 1 and R[3] > O[1] - 1:
                        O[0], O[1], O[2], O[3] = min(O[0], R[0]), min(O[1], R[1]), max(O[2], R[2]), max(O[3], R[3])
                        O[4] += R[4]
                        changed = True
                        break
                else:
                    out.append(R)
            rects = out
        self.piece = []
        rootpiece = {}
        for k, R in enumerate(rects):
            for r in R[4]:
                rootpiece[r] = k
        self.tri_piece = np.array([rootpiece[r] for r in tri_root])
        A, B, C = self.P[self.I[:, 0]], self.P[self.I[:, 1]], self.P[self.I[:, 2]]
        fn = np.cross(B - A, C - A)
        area = np.linalg.norm(fn, axis=1) / 2
        fn = fn / np.maximum(1e-9, 2 * area)[:, None]
        self.fn, self.area = fn, area
        for k, R in enumerate(rects):
            sel = self.tri_piece == k
            a = area[sel]
            ny = (np.abs(fn[sel, 1]) * a).sum() / max(1e-9, a.sum())
            hn = (fn[sel][:, [0, 2]] * a[:, None]).sum(0)
            hn = hn / (np.linalg.norm(hn) + 1e-9)
            # metres per atlas pixel (median over triangles)
            t = self.I[sel]
            if len(t) == 0:
                continue
            uvl = np.linalg.norm(uvp[t[:, 1]] - uvp[t[:, 0]], axis=1)
            wl = np.linalg.norm(self.P[t[:, 1]] - self.P[t[:, 0]], axis=1)
            ok = uvl > 2
            mpp = float(np.median(wl[ok] / uvl[ok])) if ok.any() else 0.07
            self.piece.append(dict(k=k, rect=[int(np.floor(R[0])), int(np.floor(R[1])), int(np.ceil(R[2])), int(np.ceil(R[3]))],
                                   side=ny < 0.5, n=hn, area=float(a.sum()), mpp=mpp, tris=np.nonzero(sel)[0]))

    def raster(self, tris, x0, y0, w, h, scale):
        """World positions of the texels of a uv rectangle (atlas px x0,y0,w,h) at `scale` texels per atlas px.
        Returns pos (h*s, w*s, 3) with nan where no triangle, and normal."""
        Ws, Hs = int(round(w * scale)), int(round(h * scale))
        pos = np.full((Hs, Ws, 3), np.nan, np.float32)
        nor = np.zeros((Hs, Ws, 3), np.float32)
        uvp = (self.UV * [self.W, self.H] - [x0, y0]) * scale - 0.5
        for t in tris:
            ia, ib, ic = self.I[t]
            a, b, c = uvp[ia], uvp[ib], uvp[ic]
            xmin, xmax = int(np.floor(min(a[0], b[0], c[0]))), int(np.ceil(max(a[0], b[0], c[0])))
            ymin, ymax = int(np.floor(min(a[1], b[1], c[1]))), int(np.ceil(max(a[1], b[1], c[1])))
            xmin, ymin = max(xmin, 0), max(ymin, 0)
            xmax, ymax = min(xmax, Ws - 1), min(ymax, Hs - 1)
            if xmax < xmin or ymax < ymin:
                continue
            X, Y = np.meshgrid(np.arange(xmin, xmax + 1), np.arange(ymin, ymax + 1))
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-12:
                continue
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            l3 = 1 - l1 - l2
            e = -0.02
            m = (l1 >= e) & (l2 >= e) & (l3 >= e)
            if not m.any():
                continue
            P = l1[m, None] * self.P[ia] + l2[m, None] * self.P[ib] + l3[m, None] * self.P[ic]
            pos[Y[m], X[m]] = P
            nor[Y[m], X[m]] = self.fn[t]
        return pos, nor
