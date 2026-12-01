// The game frame shared with tools/city (see assets/geo/processed/presqu-ile/manifest.json):
// x = E - 842498, y = NGF altitude - 167.8, z = -(N - 6519809), metres, Lambert-93.

import proj4 from 'proj4';

export const ORIGIN = { e: 842498, n: 6519809, alt: 167.8 };

export const L93 =
  '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
proj4.defs('EPSG:2154', L93);
proj4.defs('EPSG:4978', '+proj=geocent +datum=WGS84 +units=m +no_defs');

// Ellipsoidal height minus this = NGF-IGN69 altitude over the Presqu'île.
// Calibrated on 2026-12-01 against the tools/city ground raster: with 50.4 m
// the photomesh ground of Place Bellecour sat 1.04 m (p10-p75 spread 0.24 m)
// below it over 2 375 cells of 2 m. Re-check with the LiDAR HD ground.
export const GEOID_LYON = 49.36;

const toGeo = proj4('EPSG:4978', 'EPSG:4326');
const toL93 = proj4('EPSG:4326', L93);

// ECEF metres -> game frame, written into out[o..o+2].
export function ecefToGame(X, Y, Z, out, o, geoid = GEOID_LYON) {
  const [lon, lat, h] = toGeo.forward([X, Y, Z]);
  const [e, n] = toL93.forward([lon, lat]);
  out[o] = e - ORIGIN.e;
  out[o + 1] = h - geoid - ORIGIN.alt;
  out[o + 2] = -(n - ORIGIN.n);
}
