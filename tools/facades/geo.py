import json, numpy as np
from pyproj import Transformer
from conf import wpath
T = Transformer.from_crs('EPSG:4326', 'EPSG:2154', always_xy=True)
def real(lon, lat):
    E, N = T.transform(lon, lat)
    return np.asarray(E) - 842498, -(np.asarray(N) - 6519809)
def load_meta():
    m = json.load(open(wpath('meta_gl.json')))
    lon = np.array([p['lon'] for p in m]); lat = np.array([p['lat'] for p in m])
    x, z = real(lon, lat)
    for p, a, b in zip(m, x, z): p['x'] = float(a); p['z'] = float(b)
    return m
