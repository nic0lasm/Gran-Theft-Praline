// The monuments of the République slice that OpenStreetMap maps
// (osmSliceStreet.json, tools/city/web_slice_street.py):
//
//   - the stone busts on their pedestals, the name and the titles cut in the
//     die (the two presidents of the chamber of commerce in the garden of
//     the Palais de la Bourse, Édouard Aynard and Auguste Isaac, looking out
//     from the palace); sculpted with sculpt.js;
//   - the mark set in the paving where an event took place (Carnot's red
//     slab on rue de la République, by the palace's south-west corner: « a
//     plate and a red footplate on the ground recall the event »);
//   - the heritage panels with their title (and their text where the map
//     has it), on two posts, their face turned out from the building they
//     tell of, else to the street.
//
// The memorial plaques themselves go on the walls with the house numbers
// (entrances.js, world.slicePlaques). The busts in marble, their pedestals
// in granite (granite.js), one mesh of cut letters, one of panel faces,
// one of the rest (vertex colours): five draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cone, ell, carve, sculpt } from './sculpt.js';
import { T } from './grid.js';
import { makeCanvas, SERIF } from './frontKit.js';
import { makeRng, hashString } from '../util.js';
import { graniteMaterial, graniteUV } from './granite.js';
import { marbleMap } from './louisXIV.js';
import osm from './osmSliceStreet.json';

// Pedestal (local: y up, facing +z, foot at 0): step, base, die, cornice,
// a round foot (piédouche) for the bust.
const STEP = [1.0, 0.12, 0.8], BASE = [0.76, 0.24, 0.6], DIE = [0.58, 0.96, 0.44], CORNICE = [0.72, 0.1, 0.56];
const DIE_Y = STEP[1] + BASE[1], TOP = DIE_Y + DIE[1] + CORNICE[1], FOOT_H = 0.16;

// A man of the 1880s-1900s in his frock coat, cut at the chest, a little
// over life size; `beard`: 'full' (and bald) or 'goatee' (and short hair).
// Local: y = 0 at the bust's foot, facing +z.
function bust(beard) {
  const P = [], sym = (f) => { f(1); f(-1); };
  P.push(ell([0, 0.15, -0.01], [0.19, 0.16, 0.12], 0.06)); // chest
  sym((s) => P.push(ell([s * 0.145, 0.235, -0.02], [0.085, 0.055, 0.095], 0.08))); // shoulders, sloping
  sym((s) => P.push(ell([s * 0.055, 0.19, 0.095], [0.045, 0.1, 0.014], 0.025, [0, 0, s * 0.38]))); // lapels, in low relief
  P.push(ell([0, 0.15, 0.105], [0.04, 0.08, 0.012], 0.02)); // the waistcoat's opening
  P.push(ell([0, 0.285, -0.01], [0.085, 0.04, 0.08], 0.03)); // the coat's collar round the neck
  P.push(cone([0, 0.27, -0.005], [0, 0.4, 0.012], 0.058, 0.052, 0.03)); // neck
  P.push(ell([0, 0.33, 0.04], [0.06, 0.022, 0.045], 0.012)); // shirt collar
  P.push(ell([0, 0.305, 0.075], [0.03, 0.022, 0.02], 0.01)); // cravat knot
  P.push(ell([0, 0.5, 0.018], [0.083, 0.108, 0.094], 0.03)); // head
  P.push(ell([0, 0.545, 0.0], [0.084, 0.08, 0.095], 0.03)); // cranium
  P.push(ell([0, 0.468, 0.05], [0.066, 0.05, 0.052], 0.025)); // jaw
  sym((s) => P.push(ell([s * 0.045, 0.503, 0.08], [0.026, 0.021, 0.02], 0.015))); // cheekbones
  P.push(ell([0, 0.497, 0.107], [0.011, 0.024, 0.014], 0.012)); // nose
  P.push(ell([0, 0.479, 0.111], [0.014, 0.009, 0.01], 0.008)); // its tip and nostrils
  P.push(ell([0, 0.533, 0.1], [0.064, 0.014, 0.018], 0.012)); // brow
  sym((s) => P.push(carve(ell([s * 0.031, 0.515, 0.104], [0.019, 0.012, 0.014], 0.007)))); // eye sockets
  sym((s) => P.push(ell([s * 0.031, 0.514, 0.093], [0.012, 0.008, 0.009], 0.004))); // the eyes in them
  sym((s) => P.push(ell([s * 0.083, 0.5, 0.008], [0.013, 0.03, 0.02], 0.01))); // ears
  P.push(ell([0, 0.462, 0.1], [0.038, 0.01, 0.014], 0.01)); // moustache
  if (beard === 'full') {
    P.push(ell([0, 0.43, 0.045], [0.074, 0.06, 0.06], 0.03)); // the beard, cheek to cheek
    P.push(ell([0, 0.395, 0.055], [0.052, 0.045, 0.04], 0.03)); // and down the chest
    sym((s) => P.push(ell([s * 0.06, 0.455, 0.045], [0.02, 0.045, 0.04], 0.02))); // whiskers
    sym((s) => P.push(ell([s * 0.065, 0.53, -0.02], [0.02, 0.03, 0.05], 0.015))); // the hair left over the ears
  } else {
    P.push(ell([0, 0.42, 0.075], [0.026, 0.04, 0.026], 0.018)); // pointed beard
    P.push(ell([0, 0.565, -0.01], [0.084, 0.06, 0.094], 0.02)); // short hair
    sym((s) => P.push(ell([s * 0.07, 0.525, 0.0], [0.016, 0.035, 0.05], 0.015))); // over the ears
  }
  return P;
}

// The bust's shading: darker in the folds and under the jaw, a little
// greyer where the rain does not wash it; the marble map gives the colour.
function shade(p, n, open) {
  const k = (0.55 + 0.45 * Math.min(1, open * 1.15)) * (n.y < -0.3 ? 0.88 : 1);
  return [k * 0.84, k * 0.82, k * 0.79];
}

// Cylindrical uv in metres round the bust's axis (the marble map tiles).
function wrapUV(geo) {
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (Math.atan2(p.getX(i), p.getZ(i)) / (2 * Math.PI)) * 1.2 + 0.5;
    uv[i * 2 + 1] = p.getY(i) * 0.9;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Geometry helpers: non-indexed, position + normal + colour.
function colourise(geo, col) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = col[0]; c[i * 3 + 1] = col[1]; c[i * 3 + 2] = col[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const boxGeo = (w, h, d, x, y, z, col) => colourise(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), col);

// The cut letters of a bust's die: the name in capitals, then the titles,
// a line each (a new line at a capital not after « de », « du »...), the
// years last. White on black: an alpha map.
function inscription(g, r, name, text) {
  const [x, y, w, h] = r;
  g.fillStyle = '#000'; g.fillRect(x, y, w, h);
  let rest = text.startsWith(name) ? text.slice(name.length).trim() : text;
  const words = rest.split(/\s+/).filter(Boolean), lines = [];
  for (const wd of words) {
    const prev = lines.length ? lines[lines.length - 1] : null;
    const last = prev ? prev.split(' ').pop().toLowerCase() : '';
    const fresh = !prev || /^\d/.test(wd) || (/^[A-ZÉÈ]/.test(wd) && !['de', 'du', 'des', 'la', 'le', "l'", 'et'].includes(last));
    if (fresh) lines.push(wd); else lines[lines.length - 1] += ' ' + wd;
  }
  // Capitals cut deep enough to read from the path: the name as large as
  // the die allows, the titles wrapped at the largest size that fits.
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const W = w * 0.88, up = name.toUpperCase();
  let ns = 72;
  for (; ns > 20; ns--) { g.font = `600 ${ns}px ${SERIF}`; if (g.measureText(up).width <= W) break; }
  g.fillText(up, x + w / 2, y + h * 0.14);
  let size = 40, rows = [];
  for (; size >= 16; size--) {
    g.font = `600 ${size}px ${SERIF}`;
    rows = [];
    for (const l of lines) {
      let row = '';
      for (const wd of l.toUpperCase().split(' ')) {
        const t = row ? row + ' ' + wd : wd;
        if (g.measureText(t).width > W && row) { rows.push(row); row = wd; } else row = t;
      }
      rows.push(row);
      rows.push(null); // (a little space between titles)
    }
    rows.pop();
    if (rows.reduce((a, q) => a + (q ? 1.35 : 0.45), 0) * size <= h * 0.68) break;
  }
  g.font = `600 ${size}px ${SERIF}`;
  let yy = y + h * 0.3;
  for (const q of rows) { if (q) g.fillText(q, x + w / 2, yy + size * 0.6); yy += (q ? 1.35 : 0.45) * size; }
}

// A heritage panel's face: the title on its band, the text (or, where the
// map has none, lines too small to read from the pavement).
function panelFace(g, r, p) {
  const [x, y, w, h] = r, metal = p.m === 'metal', rng = makeRng(hashString(p.name));
  g.fillStyle = metal ? '#2f3337' : '#efe8d8'; g.fillRect(x, y, w, h);
  g.fillStyle = metal ? '#b08a4a' : '#6b1f2a'; g.fillRect(x, y, w, 54);
  g.fillStyle = metal ? '#1d1f22' : '#f6efe2';
  let s = 30;
  for (; s > 14; s--) { g.font = `bold ${s}px ${SERIF}`; if (g.measureText(p.name).width <= w - 36) break; }
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(p.name, x + 18, y + 28);
  const ink = metal ? 'rgba(232,226,212,0.75)' : 'rgba(43,37,32,0.7)';
  if (p.t) {
    g.fillStyle = ink; g.font = `17px ${SERIF}`; g.textBaseline = 'alphabetic';
    const words = p.t.split(/\s+/), lines = [];
    let line = '';
    for (const wd of words) {
      const t = line ? line + ' ' + wd : wd;
      if (g.measureText(t).width > w - 40 && line) { lines.push(line); line = wd; } else line = t;
    }
    if (line) lines.push(line);
    lines.slice(0, 12).forEach((l, i) => g.fillText(l, x + 20, y + 84 + i * 22));
  } else {
    g.fillStyle = ink;
    for (let col = 0; col < 2; col++) {
      const x0 = x + 20 + col * (w - 40) / 2, x1 = x0 + (w - 40) / 2 - 14;
      for (let yy = y + 78; yy < y + h - 24; yy += 11) {
        if (rng() < 0.08) { yy += 8; continue; } // a paragraph
        let px = x0;
        const end = rng() < 0.12 ? x0 + (x1 - x0) * (0.3 + rng() * 0.5) : x1;
        while (px < end) { const ww = 4 + rng() * 22; g.fillRect(px, yy, Math.min(ww, end - px), 4); px += ww + 4; }
      }
    }
  }
  g.fillStyle = metal ? '#b08a4a' : '#6b1f2a'; g.fillRect(x, y + h - 6, w, 6);
}

// Mark cells under a footprint (centre, heading, half sizes, margin) as
// obstacles.
function reserve(g, x, z, ry, hw, hd) {
  const c = Math.cos(ry), s = Math.sin(ry), R = Math.ceil(Math.hypot(hw, hd)) + 1;
  for (let iz = g.iz(z) - R; iz <= g.iz(z) + R; iz++) {
    for (let ix = g.ix(x) - R; ix <= g.ix(x) + R; ix++) {
      const dx = g.cx(ix) - x, dz = g.cz(iz) - z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) > hw || Math.abs(lz) > hd) continue;
      const t = g.typeI(ix, iz);
      if (t === T.OPEN || t === T.GRASS || t === T.PLAZA) g.set(ix, iz, T.OBST);
    }
  }
}

let BUSTS = null;

export function buildSliceMonuments(world) {
  const g = world.grid, group = new THREE.Group();
  group.name = 'sliceMonuments';
  const inSlice = (o) => world.inSlice(o.x, o.z);
  const busts = (osm.busts || []).filter(inSlice), slabs = (osm.slabs || []).filter(inSlice);
  const plaques = (osm.plaques || []).filter(inSlice);
  // The plaques, for the walls (entrances.js, through realShops.js).
  world.slicePlaques = plaques.map((p) => ({ t: p.t, m: p.m, x: p.x, z: p.z, nx: p.nx, nz: p.nz, r0: p.r0, r1: p.r1, pole: false }));

  const stoneGeos = [], letterGeos = [], faceGeos = [], pedGeos = [], bustGeos = [];
  const place = (geo, x, z, ry) => geo.applyMatrix4(new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z));
  const letters = makeCanvas(1024, 768), lg = letters.getContext('2d');
  lg.fillStyle = '#000'; lg.fillRect(0, 0, 1024, 768);

  // ---- Busts on their pedestals ------------------------------------------
  if (busts.length && !BUSTS) {
    BUSTS = {
      full: wrapUV(sculpt(bust('full'), { cell: 0.011, paint: shade, open: 0.05 }).toNonIndexed()),
      goatee: wrapUV(sculpt(bust('goatee'), { cell: 0.011, paint: shade, open: 0.05 }).toNonIndexed()),
    };
  }
  busts.slice(0, 2).forEach((b, i) => {
    // The pedestal in granite (graniteUV: uv in metres, grime rising from
    // the foot).
    for (const [d, y] of [[STEP, 0], [BASE, STEP[1]], [DIE, DIE_Y], [CORNICE, DIE_Y + DIE[1]]]) {
      const geo = new THREE.BoxGeometry(d[0], d[1], d[2]).translate(0, y + d[1] / 2, 0).toNonIndexed();
      pedGeos.push(place(graniteUV(geo, TOP), b.x, b.z, b.r));
    }
    // The round foot under the bust, of its marble: a short moulded drum.
    const prof = [[0, 0], [0.16, 0], [0.16, 0.03], [0.115, 0.055], [0.095, 0.095], [0.125, 0.125], [0.145, FOOT_H], [0, FOOT_H]];
    const foot = wrapUV(colourise(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28), [0.7, 0.68, 0.66]));
    bustGeos.push(place(foot.translate(0, TOP, 0), b.x, b.z, b.r));
    const fig = (i === 0 ? BUSTS.full : BUSTS.goatee).clone();
    fig.translate(0, TOP + FOOT_H, 0);
    bustGeos.push(place(fig, b.x, b.z, b.r));
    // The die's front: the name and titles cut in it.
    const r = [i * 512 + 16, 16, 480, 736];
    inscription(lg, r, b.name, b.t);
    const fw = DIE[0] * 0.86, fh = fw * (r[3] / r[2]);
    const pl = new THREE.PlaneGeometry(fw, fh);
    const uv = pl.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (r[0] + uv.getX(k) * r[2]) / 1024, 1 - (r[1] + (1 - uv.getY(k)) * r[3]) / 768);
    pl.translate(0, DIE_Y + DIE[1] / 2 + 0.02, DIE[2] / 2 + 0.0015);
    letterGeos.push(place(pl, b.x, b.z, b.r));
    reserve(g, b.x, b.z, b.r, STEP[0] / 2 + 0.25, STEP[2] / 2 + 0.25);
  });

  // ---- The mark in the paving --------------------------------------------
  for (const s of slabs) {
    const p = plaques.reduce((a, q) => (!a || (q.x - s.x) ** 2 + (q.z - s.z) ** 2 < (a.x - s.x) ** 2 + (a.z - s.z) ** 2 ? q : a), null);
    const ry = p ? Math.atan2(p.nx, p.nz) : 0;
    // Red granite, its edge a hair proud of the paving.
    stoneGeos.push(place(boxGeo(0.6, 0.008, 0.6, 0, 0, 0, [0.26, 0.045, 0.035]), s.x, s.z, ry));
  }

  // ---- Heritage panels -----------------------------------------------------
  const faces = makeCanvas(1024, 768), fg = faces.getContext('2d');
  fg.fillStyle = '#808080'; fg.fillRect(0, 0, 1024, 768);
  const SLOTS = [[0, 0, 512, 358], [512, 0, 512, 358], [0, 384, 512, 358], [512, 384, 512, 358]];
  const ANTH = [0.03, 0.035, 0.04];
  let n = 0;
  for (const p of (osm.panels || []).filter(inSlice)) {
    if (n >= SLOTS.length) break;
    const at = world.footing(p.x, p.z, 5);
    if (!at) continue;
    // Its face out from the building within 3 m, else to the street.
    const w = world.wallAt(at.x, at.z, 3);
    let ry = w ? w.ry : 0;
    if (!w) {
      const dr = world.distRoad, i = g.iz(at.z) * g.w + g.ix(at.x);
      const gx = dr[i + 1] - dr[i - 1], gz = dr[i + g.w] - dr[i - g.w];
      ry = Math.hypot(gx, gz) < 0.1 ? 0 : Math.atan2(-gx, -gz);
    }
    // (a step clear of the wall)
    const x = w ? w.x + Math.sin(ry) * 0.8 : at.x, z = w ? w.z + Math.cos(ry) * 0.8 : at.z;
    const r = SLOTS[n++];
    panelFace(fg, r, p);
    const parts = [
      boxGeo(0.05, 1.42, 0.05, -0.47, 0, -0.06, ANTH), boxGeo(0.05, 1.42, 0.05, 0.47, 0, -0.06, ANTH),
      boxGeo(1.0, 0.7, 0.03, 0, 0.7, -0.02, ANTH), boxGeo(1.04, 0.03, 0.06, 0, 1.4, -0.02, ANTH),
    ];
    for (const q of parts) stoneGeos.push(place(q, x, z, ry));
    const pl = new THREE.PlaneGeometry(0.96, 0.67);
    const uv = pl.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (r[0] + uv.getX(k) * r[2]) / 1024, 1 - (r[1] + (1 - uv.getY(k)) * r[3]) / 768);
    pl.translate(0, 1.05, -0.0045 + 0.0001);
    faceGeos.push(place(pl, x, z, ry));
    reserve(g, x, z, ry, 0.6, 0.3);
  }

  if (bustGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(bustGeos), new THREE.MeshStandardMaterial({ map: marbleMap(), vertexColors: true, roughness: 0.6 }));
    m.castShadow = m.receiveShadow = true;
    const p = new THREE.Mesh(mergeGeometries(pedGeos), graniteMaterial());
    p.castShadow = p.receiveShadow = true;
    group.add(m, p);
  }
  if (stoneGeos.length) {
    const m = new THREE.Mesh(mergeGeometries(stoneGeos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  if (letterGeos.length) {
    const t = new THREE.CanvasTexture(letters);
    t.anisotropy = 8;
    const m = new THREE.Mesh(mergeGeometries(letterGeos), new THREE.MeshStandardMaterial({ color: 0x34302b, roughness: 0.9, alphaMap: t, alphaTest: 0.4 }));
    m.receiveShadow = true;
    group.add(m);
  }
  if (faceGeos.length) {
    const t = new THREE.CanvasTexture(faces);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(mergeGeometries(faceGeos), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
    m.receiveShadow = true;
    group.add(m);
  }
  world.scene.add(group);
  return { group, busts: busts.length, slabs: slabs.length, panels: n, plaques: plaques.length };
}
