// The paint on the carriageways, as the Métropole photographed it.
//
// roadPaint.json (tools/city/web_paint.py) holds the real markings of the
// zone's streets taken off the Métropole de Lyon's orthophotographs of 2023
// and 2022 (Licence Ouverte 2.0): centre, lane and edge lines, dashes,
// zebras, stop lines, parking bays, each as its own outline in triangles,
// white or yellow, with how worn it looked; and the signs (arrows, cycle
// figurines and their small arrows, BUS) where the photographs show them,
// drawn as the road signing instruction draws them (paint_signs.py). It is
// laid on the asphalt like the game's own paint (cityDetail.js: same coat,
// same grain), and the game's own paint gives way to it: its lane lines
// stay only where the photographs saw nothing (under a tree), its zebras
// only where the photographs found no paint.

import * as THREE from 'three';
import data from './roadPaint.json';
import { applyPaintGrain } from './groundDetail.js';

const Y = 0.018;
// ?sansmarquages: the game's own paint only (for comparison).
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansmarquages');

function bytes(s) {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

// Where the photographs saw the carriageway from above (not under a tree):
// a 2 m grid of bits over the zone.
const SEEN = (() => {
  const s = data.seen;
  if (!s) return null;
  return { ...s, bits: bytes(s.bits) };
})();

export function seenAt(x, z) {
  const s = SEEN;
  if (!s) return false;
  const i = Math.floor((x - s.x0) / s.step), j = Math.floor((z - s.z0) / s.step);
  if (i < 0 || j < 0 || i >= s.w || j >= s.h) return false;
  const k = j * s.w + i;
  return (s.bits[k >> 3] >> (7 - (k & 7))) & 1;
}

// The real paint as one mesh (the chunker cuts it in cells), and a 1 m
// grid of where it lies (world.paintCover) for the game's own paint to
// give way.
export function buildRoadPaint(world) {
  if (OFF || !data.tiles || !data.tiles.length) return null;
  const tiles = data.tiles.map((t) => ({
    t, v: new Int16Array(bytes(t.v).buffer), c: bytes(t.c),
    I: t.big ? new Uint32Array(bytes(t.i).buffer) : new Uint16Array(bytes(t.i).buffer),
  }));
  let nv = 0, ni = 0;
  for (const d of tiles) { nv += d.t.n; ni += d.I.length; }
  const pos = new Float32Array(nv * 3), col = new Uint8Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const g = world.grid;
  const cover = new Uint8Array(g.w * g.h);
  const yellow = [255, 205, 70];
  // the kerb the ground is drawn with (kerbs.js: metres, < 0 on the
  // carriageway, per cell), bilinear
  const ke = g.kerbEdge;
  const kerbAt = (x, z) => {
    const fx = x - g.minX - 0.5, fz = z - g.minZ - 0.5;
    const ix = Math.max(0, Math.min(g.w - 2, Math.floor(fx))), iz = Math.max(0, Math.min(g.h - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz)), i = iz * g.w + ix;
    return (ke[i] * (1 - tx) + ke[i + 1] * tx) * (1 - tz) + (ke[i + g.w] * (1 - tx) + ke[i + g.w + 1] * tx) * tz;
  };
  let v0 = 0, k = 0;
  for (const { t, v, c, I } of tiles) {
    for (let j = 0; j < t.n; j++) {
      const x = t.x + v[2 * j] / 100, z = t.z + v[2 * j + 1] / 100;
      pos[(v0 + j) * 3] = x; pos[(v0 + j) * 3 + 1] = Y; pos[(v0 + j) * 3 + 2] = z;
      uv[(v0 + j) * 2] = x / 4; uv[(v0 + j) * 2 + 1] = z / 4;
      // worn paint lets the asphalt through: greyer
      const f = 0.6 + 0.4 * ((c[j] & 127) / 127);
      const base = c[j] & 128 ? yellow : [255, 255, 255];
      for (let q = 0; q < 3; q++) col[(v0 + j) * 3 + q] = Math.round(base[q] * f);
    }
    // Only on the playable ground (not on the decks of the bridges beyond
    // it, nor where the city's own ground is not drawn).
    for (let q = 0; q + 2 < I.length; q += 3) {
      const a = v0 + I[q], b = v0 + I[q + 1], d = v0 + I[q + 2];
      const cx = (pos[a * 3] + pos[b * 3] + pos[d * 3]) / 3, cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[d * 3 + 2]) / 3;
      if (!world.isPlayLand(cx, cz)) continue;
      // (on the carriageway as the game draws it: where its kerb, from
      // another survey, leaves a piece on the pavement, the piece goes)
      if (ke && (kerbAt(cx, cz) > 0 || kerbAt(pos[a * 3], pos[a * 3 + 2]) > 0.6 || kerbAt(pos[b * 3], pos[b * 3 + 2]) > 0.6 || kerbAt(pos[d * 3], pos[d * 3 + 2]) > 0.6)) continue;
      // (facing up)
      const ny = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[d * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[d * 3 + 2] - pos[a * 3 + 2]);
      if (ny >= 0) { idx[k++] = a; idx[k++] = b; idx[k++] = d; } else { idx[k++] = a; idx[k++] = d; idx[k++] = b; }
      const ix = g.ix(cx), iz = g.iz(cz);
      if (ix >= 0 && iz >= 0 && ix < g.w && iz < g.h) cover[iz * g.w + ix] = 1;
    }
    v0 += t.n;
  }
  world.paintCover = {
    // whether real paint lies within r metres of (x, z)
    near(x, z, r = 1) {
      for (let iz = g.iz(z - r); iz <= g.iz(z + r); iz++) for (let ix = g.ix(x - r); ix <= g.ix(x + r); ix++) {
        if (ix >= 0 && iz >= 0 && ix < g.w && iz < g.h && cover[iz * g.w + ix]) return true;
      }
      return false;
    },
    seen: seenAt,
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const nor = new Int8Array(nv * 3);
  for (let j = 0; j < nv; j++) nor[j * 3 + 1] = 127;
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  geo.setIndex(new THREE.BufferAttribute(idx.subarray(0, k), 1));
  geo.computeBoundingSphere();
  // The coat: the game's paint texture (cityDetail.js), its grain, its
  // colour; the photograph's white and yellow in the vertices.
  const mat = new THREE.MeshStandardMaterial({ map: wornTexture(), color: 0xd2d2cc, vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  applyPaintGrain(mat);
  const m = new THREE.Mesh(geo, mat);
  m.name = 'roadPaint';
  m.receiveShadow = true;
  m.userData.noAO = true;
  world.scene.add(m);
  return m;
}

function wornTexture() {
  let seed = 4;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f3ee'; x.fillRect(0, 0, 128, 128);
  for (let k = 0; k < 900; k++) { const v = 150 + Math.floor(rnd() * 90); x.fillStyle = `rgb(${v},${v},${v - 4})`; x.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 3, 1 + rnd() * 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
