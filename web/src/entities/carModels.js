// Car bodies: cars and vans are lofted surfaces (carBody.js: rounded
// sections, shoulder line, wheel arches, tumblehome greenhouse, lamps
// wrapping the corners). Pillars, plates, mirrors,
// trims, and wheels with tyres, rims and spokes. Parts sharing a material
// are merged so a car is about fifteen draw calls.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SHAPES, carShape, vanShape, loftBody, loftGreenhouse, cornerLamp, flankSeam, flankLine, flankPatch, faceBand, facePatch, topPatch, topY, archLiner, contactShadow } from './carBody.js';

export const CAR_MAT = {
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1620, roughness: 0.05, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
  // Tinted see-through glass for cars with a modelled cabin.
  glassSee: new THREE.MeshPhysicalMaterial({ color: 0x0b1015, roughness: 0.04, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2, transparent: true, opacity: 0.74 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.6, metalness: 0.1 }),
  // Seat fabric and door cards.
  cabin: new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.95 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.35, metalness: 0.3 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xc4c8ce, roughness: 0.3, metalness: 0.85 }),
  // Plastic wheel trim on steel wheels (small cars, vans, buses).
  hubcap: new THREE.MeshStandardMaterial({ color: 0xb2b6bb, roughness: 0.38, metalness: 0.35 }),
  // Brake discs, the inside of the rim barrel, calipers.
  brake: new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.5, metalness: 0.7, side: THREE.DoubleSide }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92 }),
  plate: null,
  grille: null,
  under: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1 }),
  liner: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.95, side: THREE.BackSide }),
};
const BUS_MAT = {
  red: new THREE.MeshStandardMaterial({ color: 0xc8101c, roughness: 0.35, metalness: 0.1 }),
  skirt: new THREE.MeshStandardMaterial({ color: 0x4a4e52, roughness: 0.5, metalness: 0.2 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x3a4250, roughness: 0.85 }),
  pole: new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.35, metalness: 0.3 }),
};

// French number plates (AB-123-CD, EU band on the left, the département on
// the right, mostly Rhône): 16 of them in one texture, each car takes one.
const PLATES = 16;
function plateTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const x = c.getContext('2d');
  let seed = 9;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const L = 'ABCDEFGHJKLMNPQRSTVWXYZ', pick = () => L[Math.floor(r() * L.length)];
  const DEP = ['69', '69', '69', '69', '69', '69', '01', '38', '42', '75', '13', '71', '26', '73', '74', '63'];
  for (let k = 0; k < PLATES; k++) {
    const ox = (k % 4) * 256, oy = Math.floor(k / 4) * 64;
    x.fillStyle = '#f2f2ee'; x.fillRect(ox, oy, 256, 56);
    x.fillStyle = '#1f3fa0'; x.fillRect(ox, oy, 26, 56); x.fillRect(ox + 230, oy, 26, 56);
    // EU stars and the F.
    x.fillStyle = '#ffd200';
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; x.fillRect(ox + 12 + Math.cos(a) * 7, oy + 17 + Math.sin(a) * 7, 2, 2); }
    x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.fillText('F', ox + 13, oy + 48);
    x.font = 'bold 15px sans-serif'; x.fillText(DEP[k], ox + 243, oy + 48);
    x.fillStyle = '#111'; x.font = 'bold 35px Arial, sans-serif';
    const num = String(Math.floor(r() * 999) + 1).padStart(3, '0');
    x.fillText(`${pick()}${pick()}-${num}-${pick()}${pick()}`, ox + 128, oy + 40, 196);
    x.strokeStyle = '#222'; x.lineWidth = 2; x.strokeRect(ox + 1, oy + 1, 254, 54);
    // Road dirt along the bottom.
    const gr = x.createLinearGradient(0, oy + 30, 0, oy + 56);
    gr.addColorStop(0, 'rgba(70,60,45,0)'); gr.addColorStop(1, 'rgba(70,60,45,0.25)');
    x.fillStyle = gr; x.fillRect(ox, oy, 256, 56);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Inside a headlamp, read from the grille (u = 0) round to the corner
// (u = 1): chrome housing, a projector lens and a reflector bowl, the amber
// indicator, an LED daytime strip along the bottom. The emissive map lights
// only the lamps and the strip.
let LAMP_TEX = null;
function lampTextures() {
  if (LAMP_TEX) return LAMP_TEX;
  const mk = () => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; return c; };
  const hc = mk(), he = mk(), tc = mk(), te = mk();
  let x = hc.getContext('2d');
  let g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#5a5e66'); g.addColorStop(0.5, '#22252b'); g.addColorStop(1, '#3a3e45');
  x.fillStyle = g; x.fillRect(0, 0, 256, 64);
  x.fillStyle = 'rgba(255,255,255,0.06)';
  for (let i = 0; i < 256; i += 6) x.fillRect(i, 0, 2, 64);
  const lens = (cx, r, glass) => {
    let rg = x.createRadialGradient(cx - r * 0.3, 26, r * 0.1, cx, 30, r * 1.25);
    rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.55, '#aab0b8'); rg.addColorStop(1, '#2a2d33');
    x.fillStyle = rg; x.beginPath(); x.arc(cx, 30, r * 1.25, 0, Math.PI * 2); x.fill();
    if (glass) {
      rg = x.createRadialGradient(cx - r * 0.35, 24, 1, cx, 30, r);
      rg.addColorStop(0, '#e8f0ff'); rg.addColorStop(0.25, '#3a4458'); rg.addColorStop(1, '#0a0c12');
      x.fillStyle = rg; x.beginPath(); x.arc(cx, 30, r, 0, Math.PI * 2); x.fill();
    }
  };
  lens(78, 17, true);
  lens(142, 15, false);
  x.fillStyle = '#c07818'; x.fillRect(196, 10, 52, 36);
  x.fillStyle = 'rgba(255,220,150,0.35)'; for (let i = 198; i < 248; i += 5) x.fillRect(i, 10, 2, 36);
  x.fillStyle = '#f4f8ff'; x.fillRect(8, 52, 200, 12);
  x = he.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#ffffff'; x.beginPath(); x.arc(78, 30, 17, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d8d8d8'; x.beginPath(); x.arc(142, 30, 15, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#ffffff'; x.fillRect(8, 52, 200, 12);
  // Tail lamp, from the middle of the car (u = 0) to the corner: dark red
  // lens over ribs, a C of LED bars, a white reversing lamp.
  x = tc.getContext('2d');
  x.fillStyle = '#4a0610'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = 'rgba(255,60,60,0.12)'; for (let i = 0; i < 256; i += 4) x.fillRect(i, 0, 1, 64);
  x.fillStyle = '#ff2a2a';
  x.fillRect(40, 12, 206, 7); x.fillRect(236, 12, 8, 40); x.fillRect(110, 45, 134, 7);
  x.fillStyle = '#cfcfcf'; x.fillRect(6, 24, 70, 16);
  x = te.getContext('2d');
  x.fillStyle = '#404040'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#ffffff'; x.fillRect(40, 12, 206, 7); x.fillRect(236, 12, 8, 40); x.fillRect(110, 45, 134, 7);
  x.fillStyle = '#000'; x.fillRect(6, 24, 70, 16);
  const T = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  LAMP_TEX = { head: T(hc, true), headE: T(he, true), tail: T(tc, true), tailE: T(te, true) };
  return LAMP_TEX;
}

// Grille and intake mesh: dark honeycomb, 5 cm cells.
function grilleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#2c2e33'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#050506';
  for (const [cx, cy] of [[16, 16], [48, 16], [0, 48], [32, 48], [64, 48], [16, 80], [48, 80], [16, -16], [48, -16]]) {
    x.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; x.lineTo(cx + Math.cos(a) * 13, cy + Math.sin(a) * 13); }
    x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function textTexture(text, bg, fg, w = 512, h = 96, font = 'bold 64px Arial, sans-serif') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); } else x.clearRect(0, 0, w, h);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
let POLICE_TEX = null, POLICE_BAND = null, TAXI_TEX = null, TCL_TEX = null, SAMU_BAND = null, FIRE_BAND = null, TOW_BAND = null, GB_BAND = null, CELL_BAND = null, MON = null;
// The tow truck's wheel-lift: one shared set of parts.
let TOW_ARM = null;
function towArmGeo() {
  if (TOW_ARM) return TOW_ARM;
  // (from the pivot under the back bumper, reaching back: a boom, a cross
  // bar and two forks that take the wheels; z negative is behind)
  const parts = [boxAt(0.16, 0.13, 1.2, 0, 0, -0.6), boxAt(1.5, 0.1, 0.12, 0, -0.02, -1.18), boxAt(0.22, 0.2, 0.3, 0, 0.02, -0.05)];
  for (const s of [1, -1]) parts.push(boxAt(0.08, 0.07, 0.5, s * 0.6, -0.03, -1.45), boxAt(0.08, 0.07, 0.22, s * 0.44, -0.03, -1.7));
  TOW_ARM = share(mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x))));
  return TOW_ARM;
}
// The French ambulance flank: a band of blue and yellow squares
// (retroreflective), SAMU in its middle.
function samuBand() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#f2d21b' : '#1d4fb8'; x.fillRect(i * 32, j * 32, 32, 32); }
  x.fillStyle = '#ffffff'; x.fillRect(352, 0, 320, 64);
  x.fillStyle = '#1d4fb8'; x.font = 'bold 52px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('S A M U', 512, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export const BUS_SIGNS = ['C3  GARE ST-PAUL', 'C5  BELLECOUR', '27  PERRACHE', 'C9  HÔTEL DE VILLE', '31  CORDELIERS'];
const BUS_SIGN_TEX = new Map();
// Orange LED destination sign.
function busSignTexture(text) {
  if (BUS_SIGN_TEX.has(text)) return BUS_SIGN_TEX.get(text);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#050505'; x.fillRect(0, 0, 512, 64);
  x.fillStyle = '#ffae1a'; x.font = 'bold 40px "Arial Narrow", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 256, 34, 490);
  // LED dots.
  x.fillStyle = 'rgba(0,0,0,0.45)';
  for (let yy = 0; yy < 64; yy += 4) x.fillRect(0, yy, 512, 1);
  for (let xx = 0; xx < 512; xx += 4) x.fillRect(xx, 0, 1, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  BUS_SIGN_TEX.set(text, t);
  return t;
}

// A plate's quad, its uv on plate k of the texture.
const PLATE_GEO = [];
function plateGeometry(k) {
  if (!PLATE_GEO[k]) {
    const g = new THREE.PlaneGeometry(0.52, 0.11), uv = g.attributes.uv;
    const top = 1 - Math.floor(k / 4) * 0.25;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((k % 4) + uv.getX(i)) / 4, top - (1 - uv.getY(i)) * (56 / 256));
    PLATE_GEO[k] = g;
  }
  return PLATE_GEO[k];
}

// One material for every number plate.
export function plateMaterial() {
  if (!CAR_MAT.plate) { CAR_MAT.plate = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.4 }); CAR_MAT.plate.userData.batchable = true; }
  return CAR_MAT.plate;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function placed(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.clone();
  if (g.index) g = g.toNonIndexed();
  if (g.attributes.uv) g.deleteAttribute('uv');
  _e.set(rx, ry, rz); _q.setFromEuler(_e);
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
  return g;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
function boxAt(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { return placed(UNIT_BOX, x, y, z, rx, ry, rz, w, h, d); }
// Padded block with rounded edges (seats, dashboard), cached by size.
const RBOX = new Map();
function rbox(w, h, d, r, x, y, z, rx = 0) {
  const k = [w, h, d, r].map((v) => v.toFixed(3)).join();
  if (!RBOX.has(k)) RBOX.set(k, new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2) * 0.999));
  return placed(RBOX.get(k), x, y, z, rx);
}

// A lamp or panel laid round a corner in horizontal bands, so a tall one
// follows a flank that is not straight up and down.
function cornerStack(C, front, a0, a1, y0, y1, lift, bands = 4) {
  const list = [];
  for (let k = 0; k < bands; k++) {
    const ya = y0 + ((y1 - y0) * k) / bands, yb = y0 + ((y1 - y0) * (k + 1)) / bands;
    list.push(cornerLamp(C, front, a0, a1, ya, yb, ya, yb, lift, 10));
  }
  return mergeGeometries(list);
}

// The bodywork of each vehicle type is built once: every car of a type
// draws the same geometry (one copy in memory and one in the batches, which
// add the shared shape once and draw it per car). A car takes its own copy
// before it gets dented (crumple).
const BODIES = new Map();
function share(geo) { geo.userData.shared = true; return geo; }

function buildBody(def) {
  let steerAt = null; // where the steering wheel goes (its own mesh: it turns)
  let leverAt = null; // the gear knob (chassis space)
  const L = def.len, W = def.wid, H = def.hgt;
  const paint = [], glass = [], dark = [], trim = [], chrome = [], grille = [];
  const red = [], skirt = [], seat = [], pole = []; // bus livery and inside
  let busSign = null;
  const R = def.bus || def.garbage ? 0.5 : def.van ? 0.38 : 0.34;
  const SH = def.van ? null : SHAPES[def.profile] || SHAPES.sedan;
  const wz = L / 2 - (def.bus ? 2.8 : def.garbage ? 1.45 : def.van ? 0.95 : SH.wheelIn);
  let wzR = wz; // rear axle (a bus has a longer rear overhang)
  let C = null; // lofted car shape
  const hl = [], tl = [];
  const doorSpec = []; // doors that open (cars only)
  let hoodSpec = null, bootSpec = null;
  const bootCarpet = []; // (into the cabin's fabric once that list is made)
  const mirrorL = { paint: [], chrome: [], dark: [], trim: [] }, mirrorR = { paint: [], chrome: [], dark: [], trim: [] };
  const cards = { 1: [], '-1': [] }; // the inside of the doors, by side
  const bottom = 0.3;

  let beltY, cab = null;
  if (def.bus) {
    // City bus: a long box with a flat front, glass from the bumper line
    // to the destination sign, flush side glazing, three double doors on
    // the kerb side (-x is the right of the direction of travel).
    C = vanShape(L, W, H, R, { wheelIn: 2.8, wheelInR: 3.45, nose: 0.98, hood: 1.0, hoodL: 0.04, wsL: 0.22, belt: 1.1, cornerF: 0.42, insetF: 0.14, cornerR: 0.3, insetR: 0.1, bowF: 0.08, bowR: 0.04, flat: 0.22 });
    wzR = C.wzR;
    const V = C.S, z = C.zOf;
    beltY = V.belt;
    paint.push(...loftBody(C, 140, 10));
    const wsA = z(V.hoodL + 0.004), wsB = z(V.wsL - 0.035);
    glass.push(topPatch(C, wsB, wsA, (zz) => C.hw(zz) - 0.06, 0.008, 24, 12));
    cab = { wsBase: [wsA, topY(C, 0, wsA)], wsTop: [wsB, topY(C, 0, wsB)] };
    const winLo = 1.28, winHi = H - 0.36, zF = z(0.36), zRe = -L / 2 + 0.5;
    const doors = [[z(1.7), z(0.48)], [-1.0, 0.3], [-4.8, -3.6]];
    // Spans along the flank between the wheel arches (and the doors on the right).
    const spans = (s, a0, a1) => {
      const cuts = [[wz - C.arch - 0.04, wz + C.arch + 0.04], [-wzR - C.arch - 0.04, -wzR + C.arch + 0.04]];
      if (s < 0) for (const [d0, d1] of doors) cuts.push([d0 - 0.03, d1 + 0.03]);
      cuts.sort((p, q) => p[0] - q[0]);
      const out = [];
      let a = a0;
      for (const [c0, c1] of cuts) { if (c0 > a && c0 < a1) out.push([a, c0]); a = Math.max(a, c1); }
      if (a < a1) out.push([a, a1]);
      return out.filter(([p, q]) => q - p > 0.1);
    };
    for (const s of [1, -1]) {
      glass.push(flankPatch(C, zRe, zF, () => winLo, () => winHi, 0.006, s, 70, 6));
      // Pillars between the panes, a black band round the glazing.
      for (let zz = zRe + 1.55; zz < zF - 0.6; zz += 1.55) trim.push(flankSeam(C, zz, winLo, winHi, 0.045, 0.01, s));
      trim.push(flankLine(C, winHi + 0.02, zRe, zF, 0.05, 0.009, s, 40));
      // Livery: a red line under the windows, a dark grey skirt.
      for (const [p, q] of spans(s, -L / 2 + 0.15, L / 2 - 0.2)) {
        red.push(flankLine(C, winLo - 0.08, p, q, 0.07, 0.007, s, Math.max(3, Math.ceil((q - p) * 3))));
        skirt.push(flankLine(C, 0.62, p, q, 0.22, 0.006, s, Math.max(3, Math.ceil((q - p) * 3))));
      }
      for (const zz of [wz, -wzR]) dark.push(archLiner(C, zz, s * (W / 2 - 0.25), 0.4));
      if (s < 0) {
        for (const [d0, d1] of doors) {
          glass.push(flankPatch(C, d0, d1, () => 0.42, () => winLo, 0.008, s, 6, 4));
          for (const zz of [d0, (d0 + d1) / 2, d1]) trim.push(flankSeam(C, zz, 0.36, winHi + 0.05, zz === d0 || zz === d1 ? 0.04 : 0.016, 0.012, s));
          trim.push(flankLine(C, 0.39, d0, d1, 0.04, 0.012, s, 6));
          trim.push(flankLine(C, winHi + 0.05, d0, d1, 0.05, 0.012, s, 6));
          // Door handles / push buttons.
          hl.push(flankLine(C, 1.25, (d0 + d1) / 2 - 0.09, (d0 + d1) / 2 - 0.04, 0.05, 0.016, s, 2));
        }
      }
      // Mirrors on long arms, ahead of the windscreen.
      const mx = s * (W / 2 - 0.05);
      dark.push(boxAt(0.035, 0.035, 0.6, mx + s * 0.06, H - 0.42, L / 2 + 0.1, 0.45, s * -0.25, 0));
      dark.push(boxAt(0.09, 0.42, 0.18, mx + s * 0.14, H - 0.78, L / 2 + 0.34));
      chrome.push(boxAt(0.07, 0.38, 0.01, mx + s * 0.14, H - 0.78, L / 2 + 0.244));
    }
    // Front: bumper, headlamps at the lower corners, the TCL plate, the sign.
    const xh = C.sideX(L / 2, 0.6);
    dark.push(faceBand(C, true, 0.43, W * 0.44, 0.15, 0.006));
    trim.push(cornerStack(C, true, xh - 0.44, xh + 0.1, 0.5, 0.72, 0.0035, 3));
    hl.push(cornerStack(C, true, xh - 0.41, xh + 0.06, 0.53, 0.69, 0.007, 3));
    trim.push(faceBand(C, true, 0.86, W * 0.42, 0.05, 0.005));
    // Rear: window high up, engine grille with slats, tall lamps, bumper.
    const xr = C.sideX(-L / 2, 1.6), yb0 = C.yBot(-L / 2);
    glass.push(facePatch(C, false, -xr + 0.2, xr - 0.2, H - 1.0, H - 0.4, 0.006, 4));
    dark.push(facePatch(C, false, -xr + 0.35, xr - 0.35, 0.62, 1.42, 0.005, 4));
    for (let yy = 0.7; yy < 1.4; yy += 0.1) trim.push(faceBand(C, false, yy, xr - 0.4, 0.02, 0.009));
    trim.push(cornerStack(C, false, xr - 0.15, xr + 0.08, 0.55, 1.62, 0.0035, 5));
    tl.push(cornerStack(C, false, xr - 0.12, xr + 0.05, 0.58, 1.58, 0.007, 5));
    dark.push(faceBand(C, false, yb0 + 0.12, W * 0.46, 0.16, 0.006));
    // Roof: air conditioning and the gas tanks' fairing.
    paint.push(boxAt(1.8, 0.24, 2.6, 0, H + 0.1, 2.4));
    paint.push(boxAt(2.2, 0.3, 3.4, 0, H + 0.13, -2.6));
    dark.push(boxAt(1.4, 0.02, 2.0, 0, H + 0.225, 2.4));
    // Inside, seen through the glass: floor, seat rows, yellow poles, and
    // the ceiling light strips (lit with the headlamps at night).
    dark.push(boxAt(W - 0.3, 0.02, L - 1.0, 0, 0.42, -0.2));
    for (let zz = -L / 2 + 1.0; zz < L / 2 - 2.2; zz += 0.85) {
      for (const s of [1, -1]) {
        if (s < 0 && doors.some(([d0, d1]) => zz > d0 - 0.4 && zz < d1 + 0.4)) continue;
        if (Math.abs(zz - wz) < 0.7 || Math.abs(zz + wzR) < 0.7) continue;
        seat.push(boxAt(0.9, 0.55, 0.1, s * (W / 2 - 0.62), 1.05, zz, -0.12));
        seat.push(boxAt(0.9, 0.1, 0.42, s * (W / 2 - 0.62), 0.82, zz + 0.2));
      }
    }
    for (const [d0, d1] of doors) for (const zz of [d0 - 0.2, d1 + 0.2]) pole.push(placed(new THREE.CylinderGeometry(0.02, 0.02, H - 0.5, 6), -(W / 2 - 0.35), (H + 0.4) / 2, zz));
    for (const s of [1, -1]) pole.push(placed(new THREE.CylinderGeometry(0.018, 0.018, L - 3, 6), s * 0.55, H - 0.38, -0.5, Math.PI / 2, 0, 0));
    for (const s of [1, -1]) hl.push(boxAt(0.14, 0.015, L - 2.5, s * 0.35, H - 0.3, -0.4));
    // Destination sign at the top of the windscreen.
    const ys = H - 0.5, fS = V.hoodL + (ys - V.hood) * (V.wsL - V.hoodL) / (H - V.hood);
    busSign = { y: ys, z: z(fS) + 0.022, tilt: Math.atan2(V.wsL - V.hoodL, H - V.hood) };
  } else if (def.van) {
    // (a dustcart: a flat cab-over front, the axles far apart, a long rear
    // overhang under the hopper)
    const gb = !!def.garbage;
    C = vanShape(L, W, H, R, def.armored ? { nose: 1.05, hood: 1.26, hoodL: 0.66, wsL: 1.62, belt: 1.26 } : gb ? { wheelIn: 1.45, wheelInR: 2.35, nose: 1.18, hood: 1.32, hoodL: 0.05, wsL: 0.4, belt: 1.72, cornerF: 0.34, insetF: 0.12, cornerR: 0.12, insetR: 0.04 } : {});
    if (gb) wzR = C.wzR;
    const V = C.S, z = C.zOf, armored = !!def.armored || gb;
    beltY = V.belt;
    paint.push(...loftBody(C, 64, 10));
    // Windscreen, laid on the nose between the A pillars.
    const wsA = z(V.hoodL + 0.04), wsB = z(V.wsL - 0.12);
    glass.push(topPatch(C, wsB, wsA, (zz) => C.hw(zz) - 0.1));
    cab = { wsBase: [wsA, topY(C, 0, wsA)], wsTop: [wsB, topY(C, 0, wsB)] };
    // Cab side windows: from the A pillar back to the B pillar.
    const zB = z(V.wsL + (gb ? 1.55 : 0.42)), zA = z(V.hoodL + 0.24), winTop = gb ? 2.72 : H - 0.3;
    const top = (zz) => Math.min(winTop, C.yTop(zz) - 0.1);
    for (const s of [1, -1]) {
      glass.push(flankPatch(C, zB, zA, () => V.belt, top, 0.006, s, 28, 8));
      // Door shut lines: cab door, B pillar, and on the kerb side (+x, right)
      // the sliding door; the rail it runs on behind it.
      trim.push(flankSeam(C, z(V.hoodL + 0.12), 0.42, V.belt - 0.02, 0.008, 0.003, s));
      trim.push(flankSeam(C, zB - 0.06, 0.42, H - 0.12, 0.008, 0.003, s));
      if (s > 0 && !armored) {
        const sd = zB - 1.3;
        trim.push(flankSeam(C, sd, 0.42, H - 0.14, 0.008, 0.003, s));
        trim.push(flankLine(C, H - 0.14, sd, zB - 0.06, 0.008, 0.003, s, 12));
        trim.push(flankLine(C, (V.belt + H) / 2 - 0.05, -L / 2 + 0.12, sd - 0.02, 0.035, 0.006, s, 16));
        trim.push(flankLine(C, 1.0, zB - 0.38, zB - 0.2, 0.03, 0.01, s, 3));
      }
      trim.push(flankLine(C, 1.02, zB + 0.12, zB + 0.28, 0.028, 0.01, s, 3));
      // Black plastic: rubbing strip, sill, arch flares.
      dark.push(flankLine(C, 0.62, -wzR + C.arch + 0.03, wz - C.arch - 0.03, 0.09, 0.01, s, 20));
      dark.push(flankLine(C, 0.4, -wzR + C.arch + 0.03, wz - C.arch - 0.03, 0.1, 0.004, s, 20));
      for (const zz of [wz, -wzR]) dark.push(archLiner(C, zz, s * (W / 2 - 0.2), 0.38));
      // Big van mirrors on two arms.
      const mz = z(V.hoodL + 0.2), mx = C.sideX(mz, V.belt + 0.05);
      dark.push(boxAt(0.07, 0.34, 0.12, s * (mx + 0.2), V.belt + 0.2, mz - 0.02));
      dark.push(boxAt(0.2, 0.025, 0.03, s * (mx + 0.1), V.belt + 0.06, mz));
      dark.push(boxAt(0.2, 0.025, 0.03, s * (mx + 0.1), V.belt + 0.3, mz));
      chrome.push(boxAt(0.008, 0.3, 0.1, s * (mx + 0.2), V.belt + 0.2, mz - 0.084));
    }
    // Front: bumper wrapping the corners, big grille with a chrome bar, the
    // lamps at the top corners of the front face.
    const xe = C.sideX(L / 2, 0.6), xh = C.sideX(L / 2, V.nose - 0.2);
    dark.push(cornerLamp(C, true, 0, xe + 0.42, 0.34, 0.6, 0.38, 0.6, 0.006, 16));
    trim.push(faceBand(C, true, 0.47, W * 0.26, 0.09, 0.012));
    trim.push(facePatch(C, true, -W * 0.27, W * 0.27, 0.64, V.nose - 0.14, 0.005));
    chrome.push(faceBand(C, true, V.nose - 0.25, W * 0.27, 0.025, 0.009));
    chrome.push(faceBand(C, true, 0.75, W * 0.24, 0.012, 0.009));
    trim.push(cornerStack(C, true, xh - 0.4, xh + 0.2, 0.68, V.nose - 0.1, 0.0035, 3));
    hl.push(cornerStack(C, true, xh - 0.37, xh + 0.16, 0.71, V.nose - 0.13, 0.007, 3));
    // Rear: two doors, their windows, tall lamps on the corners, bumper with a step.
    const yr = C.yTop(-L / 2), yb0 = C.yBot(-L / 2) + 0.02, xr = C.sideX(-L / 2, 0.9);
    if (!gb) trim.push(facePatch(C, false, -0.005, 0.005, yb0 + 0.12, yr - 0.08, 0.004, 1));
    if (gb) {
      // A dustcart's back: the hopper's mouth (dark, the packer blade in
      // it), the tailgate seam above, the bin lifter's rails and comb, two
      // steps and grab rails for the crew.
      const zr = -L / 2;
      dark.push(boxAt(W * 0.74, 0.78, 0.5, 0, 1.38, zr + 0.2));
      trim.push(boxAt(W * 0.7, 0.05, 0.1, 0, 1.12, zr - 0.04, -0.3));
      trim.push(facePatch(C, false, -W / 2 + 0.12, W / 2 - 0.12, 1.84, 1.87, 0.006, 2));
      for (const s of [1, -1]) {
        dark.push(boxAt(0.07, 0.95, 0.08, s * 0.42, 0.78, zr - 0.06));
        dark.push(boxAt(0.42, 0.05, 0.34, s * (W / 2 - 0.3), 0.42, zr - 0.2));
        dark.push(boxAt(0.04, 0.16, 0.3, s * (W / 2 - 0.12), 0.48, zr - 0.18));
        chrome.push(boxAt(0.035, 0.75, 0.035, s * (W / 2 - 0.16), 1.55, zr - 0.08));
        chrome.push(boxAt(0.035, 0.035, 0.12, s * (W / 2 - 0.16), 1.92, zr - 0.04));
        chrome.push(boxAt(0.035, 0.035, 0.12, s * (W / 2 - 0.16), 1.18, zr - 0.04));
      }
      dark.push(boxAt(1.0, 0.09, 0.1, 0, 0.98, zr - 0.08));
      dark.push(boxAt(1.0, 0.05, 0.12, 0, 0.62, zr - 0.08));
    }
    for (const s of gb ? [] : [1, -1]) {
      trim.push(facePatch(C, false, s * (xr - 0.09) - 0.004, s * (xr - 0.09) + 0.004, yb0 + 0.12, yr - 0.08, 0.004, 1));
      if (!armored) glass.push(facePatch(C, false, s > 0 ? 0.07 : -(xr - 0.2), s > 0 ? xr - 0.2 : -0.07, yr - 0.75, yr - 0.22, 0.006, 3));
      trim.push(facePatch(C, false, s > 0 ? 0.03 : -0.25, s > 0 ? 0.25 : -0.03, 1.02, 1.05, 0.012, 2));
    }
    trim.push(cornerStack(C, false, xr - 0.12, xr + 0.08, 0.6, 1.25, 0.0035, 5));
    tl.push(cornerStack(C, false, xr - 0.1, xr + 0.06, 0.63, 1.22, 0.007, 5));
    tl.push(faceBand(C, false, yr - 0.07, 0.16, 0.04, 0.008));
    dark.push(cornerLamp(C, false, 0, xr + 0.3, yb0 - 0.04, yb0 + 0.12, yb0 - 0.04, yb0 + 0.12, 0.012, 14));
    dark.push(boxAt(W * 0.5, 0.05, 0.22, 0, yb0 - 0.02, -L / 2 - 0.09));
  } else {
    C = carShape(L, W, H, SH, R);
    beltY = SH.belt;
    const { wsZ, rfZ, rbZ, rwZ } = C;
    cab = { wsBase: [wsZ, SH.belt - 0.05], wsTop: [rfZ, H], front: wsZ, rf: rfZ, rw: rwZ, belt: SH.belt, hipY: Math.min(0.58, H - 0.9) };
    paint.push(...loftBody(C));
    const coupe = def.profile === 'coupe', hatch = def.profile === 'hatch';
    const bZ = coupe ? null : (wsZ + rwZ) / 2 + (hatch ? 0.12 : 0.1);
    const gh = loftGreenhouse(C, { bZ, cZ: hatch ? rbZ + 0.12 : coupe ? rbZ + 0.25 : rbZ + 0.05, aBands: 2, cBands: hatch ? 3 : 2 });
    glass.push(gh.glass);
    paint.push(gh.paint);
    trim.push(gh.black);
    const T = gh.top;
    // Doors (cut out of the shell below, see splitDoors): front ones from
    // the shut line behind the front wheel to the B pillar, rear ones to the
    // seam over the rear wheel.
    const rearSeam = rwZ + (hatch ? 0.18 : 0.12);
    for (const s of [1, -1]) {
      if (coupe) doorSpec.push({ s, z0: wsZ - 1.25, z1: wsZ - 0.06, front: true });
      else doorSpec.push({ s, z0: bZ - 0.04, z1: wsZ - 0.06, front: true }, { s, z0: rearSeam, z1: bZ - 0.04, front: false });
    }
    // The bonnet: the top of the front between the wings, hinged at the
    // base of the windscreen.
    const hx = Math.min(C.hw(wsZ + 0.3), C.hw(L / 2 - 0.3)) - 0.16;
    hoodSpec = { hood: true, s: 0, z0: wsZ + 0.05, z1: L / 2 + 0.2, x0: -hx, x1: hx, y0: SH.nose - 0.12 };
    engineBay(C, wsZ + 0.03, L / 2 - 0.16, hx + 0.03, wz, dark, trim, chrome);
    // The boot lid of a saloon or coupé (a hatchback's tailgate holds the
    // rear window: it stays shut), hinged under the rear window; the boot
    // under it, carpeted, the spare wheel in its well.
    if (!hatch) {
      const bx = Math.min(C.hw(rwZ - 0.25), C.hw(-L / 2 + 0.3)) - 0.16;
      bootSpec = { hood: true, boot: true, s: 0, z0: -L / 2 - 0.2, z1: rwZ - 0.06, x0: -bx, x1: bx, y0: SH.boot - 0.14 };
      bootWell(C, -L / 2 + 0.16, rwZ - 0.08, bx + 0.03, dark, bootCarpet, chrome);
    }
    for (const s of [1, -1]) {
      // Waist trim under the side windows.
      (hatch ? trim : chrome).push(flankLine(C, SH.belt - 0.06, rwZ + 0.08, wsZ - 0.04, 0.016, 0.004, s));
      // Door shut lines and handles (at the back of each door).
      const seams = coupe ? [wsZ - 0.06, wsZ - 1.25] : [wsZ - 0.06, bZ - 0.04, rwZ + (hatch ? 0.18 : 0.12)];
      for (const z of seams) trim.push(flankSeam(C, z, 0.38, SH.belt - 0.06, 0.007, 0.003, s));
      const handles = coupe ? [wsZ - 1.12] : [bZ + 0.01, rwZ + (hatch ? 0.32 : 0.28)];
      for (const z of handles) chrome.push(flankLine(C, SH.belt - 0.14, z, z + 0.14, 0.026, 0.008, s, 3));
      // Mirrors: a rounded housing on a short arm at the base of the A
      // pillar, its glass on the back, a black plastic base.
      // (on the front door: it swings with it)
      const mz = wsZ - 0.12, mb = T(mz), mx = s * (mb.xB + 0.15), my = SH.belt + 0.11, mi = s > 0 ? mirrorL : mirrorR;
      mi.paint.push(rbox(0.21, 0.12, 0.095, 0.04, mx, my, mz));
      mi.chrome.push(boxAt(0.17, 0.085, 0.006, mx, my, mz - 0.049));
      mi.dark.push(boxAt(0.2, 0.02, 0.085, mx, my - 0.055, mz));
      mi.trim.push(boxAt(0.1, 0.03, 0.06, s * (mb.xB + 0.04), SH.belt + 0.05, mz + 0.01));
      // Black liners in the wheel arches.
      for (const z of [wz, -wz]) dark.push(archLiner(C, z, s * (W / 2 - 0.2), 0.34));
    // Sills and the lower edge of the flank in black.
      dark.push(flankLine(C, 0.34, -wz + C.arch + 0.02, wz - C.arch - 0.02, 0.08, 0.003, s));
    }
    // Front: slim grille between the lamps with a chrome bar, a wide lower
    // intake in the bumper, small side vents.
    const zf = L / 2 + 0.012, yn = SH.nose;
    grille.push(faceBand(C, true, yn - 0.11, W * 0.2, 0.075, 0.004, 12, [0, W * 0.4 / 0.05, 0, 0.075 / 0.05]));
    chrome.push(faceBand(C, true, yn - 0.07, W * 0.2, 0.012, 0.007));
    grille.push(faceBand(C, true, 0.5, W * 0.28, 0.13, 0.004, 12, [0, W * 0.56 / 0.05, 0, 0.13 / 0.05]));
    trim.push(faceBand(C, true, 0.575, W * 0.28, 0.012, 0.007));
    // Lamps wrapping the front and rear corners; a daytime running strip under each headlight.
    const xe = C.sideX(L / 2, yn - 0.08);
    // Gloss black housings round the lamp units.
    // (Lifted clear of the paint, which otherwise pokes through at the ends.)
    trim.push(cornerLamp(C, true, xe - 0.45, xe + 0.34, yn - 0.175, yn - 0.025, yn - 0.135, yn - 0.005, 0.008));
    hl.push(cornerLamp(C, true, xe - 0.42, xe + 0.3, yn - 0.13, yn - 0.04, yn - 0.06, yn - 0.02, 0.013));
    hl.push(cornerLamp(C, true, xe - 0.4, xe + 0.12, yn - 0.155, yn - 0.14, yn - 0.12, yn - 0.105, 0.014, 14, [0.05, 0.8, 0.02, 0.06]));
    const yb = C.yTop(-L / 2), xr = C.sideX(-L / 2, yb - 0.1);
    if (hatch) {
      trim.push(cornerLamp(C, false, xr - 0.33, xr + 0.25, yb - 0.195, yb - 0.02, yb - 0.125, SH.boot, 0.008));
      tl.push(cornerLamp(C, false, xr - 0.3, xr + 0.22, yb - 0.17, yb - 0.04, yb - 0.1, SH.boot - 0.02, 0.013));
    } else {
      trim.push(cornerLamp(C, false, xr - 0.45, xr + 0.29, yb - 0.155, yb - 0.015, yb - 0.135, yb, 0.008));
      tl.push(cornerLamp(C, false, xr - 0.42, xr + 0.26, yb - 0.13, yb - 0.035, yb - 0.11, yb - 0.02, 0.013));
    }
    // Rear: diffuser, light bar across the boot (saloons), exhaust.
    dark.push(faceBand(C, false, 0.43, W * 0.33, 0.09, 0.004));
    if (!hatch) tl.push(faceBand(C, false, yb - 0.06, W * 0.25, 0.02, 0.01, 12, [0.3, 0.9, 0.73, 0.78]));
    // Interior floor seen through the glass.
  }
  // Under-tray.
  dark.push(def.van ? boxAt(W * 0.7, 0.04, L * 0.86, 0, 0.34, 0) : boxAt(W * 0.8, 0.04, L * 0.78, 0, bottom - 0.01, 0));
  // Exhaust: a sooty pipe just showing under the bumper, a thin bright lip.
  dark.push(placed(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10), W * 0.3, bottom + 0.03, -L / 2 + 0.04, Math.PI / 2, 0, 0));
  chrome.push(placed(new THREE.TorusGeometry(0.03, 0.005, 5, 12), W * 0.3, bottom + 0.03, -L / 2 - 0.04, 0, 0, 0));

  // Cabin seen through the glass: a carpeted floor, door cards that follow
  // the inside of the doors up to the window ledge, the dashboard with its
  // instrument hood and centre stack, a console, padded seats (cushion,
  // back with side bolsters, headrest), a rear bench and the parcel shelf.
  let seats = null;
  const cabin = [...bootCarpet];
  if (cab && cab.front !== undefined) {
    const hip = cab.hipY, belt = cab.belt, fz = cab.front - 0.95, sx = W * 0.22;
    const fy = bottom + 0.1; // floor
    const zA = cab.front - 0.05, zB = cab.rw + 0.04; // firewall .. back of the cabin
    // Inside of the doors: just inside the body at the window ledge.
    let half = W / 2;
    for (let k = 0; k <= 8; k++) half = Math.min(half, C.sideX(zB + ((zA - zB) * k) / 8, belt - 0.02));
    const xi = half - 0.05, cw = 2 * xi;
    dark.push(boxAt(cw, 0.02, zA - zB, 0, fy, (zA + zB) / 2));
    for (const s of [1, -1]) {
      // (with the doors when they open: see splitDoors)
      const cd = doorSpec.length ? cards[s] : cabin, dk = doorSpec.length ? cards[s] : dark;
      cd.push(boxAt(0.04, belt - fy, zA - zB, s * xi, (fy + belt) / 2, (zA + zB) / 2));
      // Window ledge and armrest.
      dk.push(boxAt(0.09, 0.03, zA - zB, s * (xi - 0.03), belt + 0.035, (zA + zB) / 2));
      dk.push(boxAt(0.08, 0.06, 0.5, s * (xi - 0.06), hip + 0.18, fz - 0.05));
    }
    // Dashboard: a padded top tucked under the windscreen, the instrument
    // hood in front of the driver, the centre stack and its screen.
    let zd = cab.front;
    while (zd > cab.rf && C.yRoof(zd) < belt + 0.14) zd -= 0.01;
    dark.push(rbox(cw, 0.3, 0.5, 0.06, 0, belt - 0.06, zd - 0.25));
    dark.push(rbox(0.4, 0.08, 0.2, 0.035, sx, belt + 0.1, zd - 0.38));
    dark.push(boxAt(0.26, 0.42, 0.22, 0, belt - 0.26, zd - 0.56));
    trim.push(boxAt(0.2, 0.12, 0.01, 0, belt + 0.02, zd - 0.51, -0.25));
    dark.push(boxAt(0.22, 0.2, 0.8, 0, fy + 0.15, fz + 0.05));
    // The gear lever on the console, by the driver's right knee: a short
    // stick and a knob (the driver's hand goes to it on a gear change).
    {
      const ly = Math.max(fy + 0.33, hip + 0.16), lz = fz + 0.2, lx = sx * 0.12;
      dark.push(placed(new THREE.CylinderGeometry(0.009, 0.012, ly - fy - 0.25, 6), lx, (ly + fy + 0.25) / 2, lz, 0, 0, 0));
      dark.push(placed(new THREE.SphereGeometry(0.026, 8, 6), lx, ly + 0.012, lz, 0, 0, 0));
      leverAt = { x: lx, y: ly + 0.012, z: lz };
    }
    // (just out of the dashboard, its top over the instrument hood's edge)
    steerAt = { x: sx, y: belt + 0.03, z: zd - 0.56, tilt: 0.45 };
    dark.push(boxAt(0.05, 0.05, 0.22, sx, belt + 0.0, zd - 0.46, 0.45));
    dark.push(boxAt(0.2, 0.06, 0.025, 0, H - 0.14, cab.rf - 0.06));
    const chair = (x, z, w, rake, rest) => {
      cabin.push(boxAt(w, 0.14, 0.5, x, hip - 0.04, z + 0.02));
      cabin.push(rbox(w, 0.62, 0.14, 0.06, x, hip + 0.3, z - 0.25, -rake));
      if (w < 0.6) for (const b of [1, -1]) cabin.push(boxAt(0.07, 0.5, 0.18, x + b * (w / 2 - 0.02), hip + 0.27, z - 0.22, -rake));
      for (const hx of rest) cabin.push(rbox(0.25, 0.17, 0.11, 0.05, hx, hip + 0.7, z - 0.34, -rake));
    };
    for (const s of [1, -1]) chair(s * sx, fz, 0.5, 0.17, [s * sx]);
    seats = [{ x: sx, y: hip, z: fz - 0.08, fy }, { x: -sx, y: hip, z: fz, fy }]; // (the driver sat back from the wheel; fy: the floor, for the legs)
    // Rear bench where the roof leaves head room (not in a coupé).
    const rz = Math.max(fz - 0.92, zB + 0.62);
    let shelf = fz - 0.42;
    if (rz < fz - 0.75 && C.yRoof(rz - 0.2) > hip + 0.75) {
      chair(0, rz, cw - 0.1, 0.22, [sx, -sx]);
      seats.push({ x: sx, y: hip, z: rz, fy }, { x: -sx, y: hip, z: rz, fy });
      shelf = rz - 0.33;
    }
    // Parcel shelf behind the last seats, up to the rear window.
    if (shelf > zB) dark.push(boxAt(cw, 0.02, shelf - zB, 0, belt + 0.03, (shelf + zB) / 2));
  }

  const merge = (list, fine = 0, keepUV = false) => {
    if (!list.length) return null;
    let geo = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { if (x.attributes.uv && !keepUV) x.deleteAttribute('uv'); return x; }));
    if (fine) geo = tessellate(geo, fine);
    return share(geo);
  };
  // Cars get drawn lamp units (lens, reflectors, LED strips); vans and buses
  // keep plain lenses.
  const lampUV = !!SH && hl.concat(tl).every((x) => x.attributes.uv);
  if (!lampUV) for (const x of hl.concat(tl)) if (x.attributes.uv) x.deleteAttribute('uv');
  const out = {
    R, SH, wz, wzR, C, beltY, cab, busSign, seats, lampUV, steerAt, leverAt,
    glass: merge(glass), paint: merge(paint, def.bus ? 0.5 : 0.28), dark: merge(dark), trim: merge(trim), chrome: merge(chrome),
    red: merge(red), skirt: merge(skirt), seat: merge(seat), pole: merge(pole), cabin: merge(cabin), grille: merge(grille, 0, true),
    head: share(mergeGeometries(hl)), tail: share(mergeGeometries(tl)), doors: null,
  };
  // (each headlamp on its own too: one can be smashed and the other shine)
  {
    const g = out.head.index ? out.head.toNonIndexed() : out.head, pa = g.attributes.position.array, n = pa.length / 9;
    const sides = [[], []];
    for (let t = 0; t < n; t++) sides[pa[t * 9] + pa[t * 9 + 3] + pa[t * 9 + 6] >= 0 ? 0 : 1].push(t);
    if (sides[0].length && sides[1].length) {
      out.headSide = sides.map((ts) => {
        const r = new THREE.BufferGeometry();
        for (const [k, a] of Object.entries(g.attributes)) {
          const s = a.itemSize * 3, arr = new Float32Array(ts.length * s);
          ts.forEach((t, i) => arr.set(a.array.subarray(t * s, t * s + s), i * s));
          r.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
        }
        return share(r);
      });
    }
  }
  if (doorSpec.length) {
    // The doors: every outward face of the shell between a door's shut
    // lines (clipped on them) and above the sill goes onto the door, with
    // its mirror and the trim inside it.
    // (up to the roof rail: the roof stays on the car)
    const roofAt = (d) => { let y = Infinity; for (let k = 0; k <= 10; k++) y = Math.min(y, C.yRoof(d.z0 + ((d.z1 - d.z0) * k) / 10)); return y - 0.05; };
    const doors = doorSpec.map((d) => ({ ...d, y0: 0.38, y1: roofAt(d), hinge: { x: d.s * C.sideX(d.z1, beltY - 0.1), y: beltY - 0.1, z: d.z1 }, geos: {} }));
    for (const key of ['paint', 'glass', 'trim', 'chrome']) {
      if (!out[key]) continue;
      const r = splitDoors(out[key], doors, true);
      out[key] = share(r.body);
      doors.forEach((d, i) => { if (r.doors[i]) d.geos[key] = r.doors[i]; });
    }
    const rest = [];
    for (const s of [1, -1]) {
      const own = doors.filter((d) => d.s === s);
      const r = splitDoors(merge(cards[s]), own, false);
      if (r.body) rest.push(r.body);
      own.forEach((d, i) => { if (r.doors[i]) d.geos.cabin = r.doors[i]; });
      const front = own.find((d) => d.front), mi = s > 0 ? mirrorL : mirrorR;
      for (const key of ['paint', 'chrome', 'dark', 'trim']) {
        const add = merge(mi[key]);
        if (add) front.geos[key] = front.geos[key] ? mergeGeometries([front.geos[key], add]) : add;
      }
    }
    for (const spec of [hoodSpec, bootSpec]) {
      if (!spec) continue;
      // (paint only: lamps, grille and wipers stay on the car; the hinge on
      // the edge by the glass)
      const hz = spec.boot ? spec.z1 : spec.z0;
      const h = { ...spec, hinge: { x: 0, y: topY(C, 0, hz) + 0.01, z: hz }, geos: {} };
      const r = splitDoors(out.paint, [h], true);
      if (r.doors[0]) {
        out.paint = share(r.body); h.geos.paint = share(r.doors[0]);
        // (its underside: the skin turned over a little lower, in the black
        // of the sound-deadening pad)
        h.geos.dark = underside(h.geos.paint, 0.014);
        doors.push(h);
      }
    }
    if (rest.length) out.cabin = share(mergeGeometries([out.cabin, ...rest].filter(Boolean).map((x) => (x.index ? x.toNonIndexed() : x))));
    for (const d of doors) for (const k of Object.keys(d.geos)) share(d.geos[k]);
    out.doors = doors;
  } else {
    // (vans, buses: the mirrors stay on the body)
    for (const mi of [mirrorL, mirrorR]) for (const key of ['paint', 'chrome', 'dark', 'trim']) if (mi[key].length) out[key] = share(mergeGeometries([out[key], merge(mi[key])].filter(Boolean)));
  }
  // The windscreen on its own (it stars and cracks by itself): the glass
  // in front of the cabin that faces forward.
  if (C && !def.bus && out.glass) {
    const g = out.glass, pa = g.attributes.position.array, na = g.attributes.normal.array, n = pa.length / 9;
    const front = [], rest = [];
    for (let t = 0; t < n; t++) {
      const nz = (na[t * 9 + 2] + na[t * 9 + 5] + na[t * 9 + 8]) / 3, cz = (pa[t * 9 + 2] + pa[t * 9 + 5] + pa[t * 9 + 8]) / 3;
      (nz > 0.3 && cz > 0 ? front : rest).push(t);
    }
    const pick = (ts) => {
      if (!ts.length) return null;
      const r = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) {
        const s = a.itemSize * 3, arr = new Float32Array(ts.length * s);
        ts.forEach((t, i) => arr.set(a.array.subarray(t * s, t * s + s), i * s));
        r.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
      }
      return share(r);
    };
    if (front.length && rest.length) { out.screen = pick(front); out.glass = pick(rest); }
  }
  // Bumpers (cars and vans; not the bus, the dustcart or the armoured van,
  // whose ends are steel): the lower part of each end of the shell, cut
  // on its shut lines (under the lamps, in front of the wheel arch), with
  // the grille's intake, the trim and the black plastic on it. A crash can
  // spring one loose (vehicle.js: loosenBumper): it hangs from a corner,
  // drags on the road and comes off. Behind it, the steel beam and a black
  // closing panel (on the body: they show once it has gone). Only the
  // shape is kept here: the shell is cut when a bumper first comes loose
  // (splitBumper), so a car whose bumpers hold draws as before.
  if (C && !def.bus && !def.garbage && !def.armored) {
    const tray = L * (def.van ? 0.43 : 0.39) + 0.02, beams = [];
    out.bumpers = [];
    // (the tow truck's lift sits under its back: no rear bumper there)
    for (const e of def.tow ? [1] : [1, -1]) {
      const zc = Math.max((e > 0 ? wz : wzR) + C.arch + 0.02, tray);
      const y1 = def.van ? (e > 0 ? 0.62 : C.yBot(-L / 2) + 0.18) : e > 0 ? Math.min(0.6, SH.nose - 0.18) : Math.min(0.58, SH.boot - 0.4);
      const bow = e > 0 ? C.S.bowF ?? 0.16 : C.S.bowR ?? 0.1;
      // (only the skin: what lies by the flank, the end face or underneath;
      // the engine bay and the boot inside stay on the car)
      const keep = (x, y, z) => Math.abs(x) > C.hw(z) - 0.1 || e * z > L / 2 - bow * (x / (W / 2)) ** 2 - 0.13 || y < C.yBot(z) + 0.06;
      const b = { bumper: e, e, s: 0, z0: e > 0 ? zc : -L / 2 - 0.3, z1: e > 0 ? L / 2 + 0.3 : -zc, y0: -1, y1, keep };
      // Where it hangs from (the corner by the wheel arch that holds) and
      // the lowest point of the other end (the one that drops).
      const zl = e * (L / 2 - 0.25);
      b.y1 = y1;
      b.hold = { x: C.hw(e * zc) - 0.05, y: y1 - 0.05, z: e * (zc + 0.05) };
      b.low = { x: C.hw(zl) - 0.04, y: C.yBot(zl), z: zl };
      b.zc = zc;
      out.bumpers.push(b);
      // The beam on its crash boxes, and a closing panel under it.
      const ze = e * (L / 2 - 0.2), hb = Math.min(C.hw(ze) - 0.16, W * 0.31), yb = C.yBot(ze);
      beams.push(boxAt(2 * hb, 0.11, 0.08, 0, Math.min(y1 - 0.08, yb + 0.16), e * (L / 2 - 0.18)));
      beams.push(boxAt(2 * hb, Math.max(0.04, y1 - yb - 0.06), 0.03, 0, (y1 + yb) / 2 + 0.01, e * (L / 2 - 0.24)));
    }
    if (beams.length) out.dark = share(mergeGeometries([out.dark, ...beams].filter(Boolean).map((x) => (x.index ? x.toNonIndexed() : x))));
  }
  return out;
}

// A skin turned over (winding and normals reversed), dropped by `drop`.
function underside(geo, drop) {
  const u = new THREE.BufferGeometry(), p = geo.attributes.position.array.slice(), n = geo.attributes.normal.array.slice();
  for (let i = 0; i < p.length; i += 9) for (let c = 0; c < 3; c++) { const t = p[i + 3 + c]; p[i + 3 + c] = p[i + 6 + c]; p[i + 6 + c] = t; const m = n[i + 3 + c]; n[i + 3 + c] = n[i + 6 + c]; n[i + 6 + c] = m; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  for (let i = 1; i < p.length; i += 3) p[i] -= drop;
  u.setAttribute('position', new THREE.BufferAttribute(p, 3));
  u.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return u;
}

// What the open bonnet shows: the bay (inner wings, bulkhead, front panel,
// floor; faces looking in), the engine with its plastic cover, the
// suspension turrets, the battery and the fluid bottles. z0 .. z1 between
// the windscreen and the grille, half width hx; under the bonnet's skin.
function engineBay(C, z0, z1, hx, wz, dark, trim, chrome) {
  let top = Infinity;
  for (let k = 0; k <= 8; k++) top = Math.min(top, topY(C, hx * 0.9, z0 + ((z1 - z0) * k) / 8));
  const yf = 0.42, yt = top + 0.02;
  // (open-topped box seen from inside)
  const P = [], N = [];
  const quad = (a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) P.push(...v); for (let i = 0; i < 6; i++) N.push(...n); };
  quad([-hx, yf, z0], [hx, yf, z0], [hx, yf, z1], [-hx, yf, z1], [0, 1, 0]);
  quad([-hx, yf, z0], [-hx, yt, z0], [hx, yt, z0], [hx, yf, z0], [0, 0, 1]);
  quad([hx, yf, z1], [hx, yt, z1], [-hx, yt, z1], [-hx, yf, z1], [0, 0, -1]);
  quad([hx, yf, z0], [hx, yt, z0], [hx, yt, z1], [hx, yf, z1], [-1, 0, 0]);
  quad([-hx, yf, z1], [-hx, yt, z1], [-hx, yt, z0], [-hx, yf, z0], [1, 0, 0]);
  const tub = new THREE.BufferGeometry();
  tub.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  tub.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  dark.push(tub);
  // The engine, its cover, the turrets, the battery, the bottles.
  const zm = (z0 + z1) / 2, len = Math.min(0.5, (z1 - z0) * 0.5), ew = Math.min(0.62, hx * 1.05);
  const eTop = top - 0.07, eh = Math.max(0.12, eTop - 0.08 - yf);
  dark.push(boxAt(ew, eh, len, 0, yf + eh / 2, zm + 0.04));
  trim.push(rbox(ew * 0.82, 0.07, len * 0.8, 0.025, 0, yf + eh + 0.02, zm + 0.04));
  chrome.push(boxAt(0.05, 0.05, len * 0.7, -ew * 0.3, yf + eh * 0.82, zm + 0.04));
  for (const s of [1, -1]) {
    const tx = s * (hx - 0.12);
    dark.push(boxAt(0.18, Math.max(0.05, top - 0.1 - yf), 0.18, tx, (top - 0.1 + yf) / 2, Math.min(z1 - 0.12, Math.max(z0 + 0.12, wz))));
    chrome.push(boxAt(0.05, 0.03, 0.05, tx, top - 0.09, Math.min(z1 - 0.12, Math.max(z0 + 0.12, wz))));
  }
  const bh = Math.min(0.19, top - 0.1 - yf);
  dark.push(boxAt(0.26, bh, 0.17, hx - 0.2, yf + bh / 2, z0 + 0.13));
  trim.push(boxAt(0.05, 0.02, 0.05, hx - 0.13, yf + bh + 0.01, z0 + 0.13));
  trim.push(boxAt(0.14, Math.min(0.14, top - 0.12 - yf), 0.12, -hx + 0.16, yf + Math.min(0.07, (top - 0.12 - yf) / 2), z0 + 0.14));
  // (the slam panel across the front, the catch on it)
  dark.push(boxAt(hx * 2, 0.06, 0.08, 0, top - 0.06, z1 - 0.05));
  chrome.push(boxAt(0.06, 0.03, 0.04, 0, top - 0.02, z1 - 0.05));
}

// The boot under its lid: a carpeted tub, the spare wheel in its well, the
// lock on the rear panel.
function bootWell(C, z0, z1, hx, dark, carpet, chrome) {
  let top = Infinity;
  for (let k = 0; k <= 8; k++) top = Math.min(top, topY(C, hx * 0.9, z0 + ((z1 - z0) * k) / 8));
  const yf = 0.5, yt = top + 0.02;
  const P = [], N = [];
  const quad = (a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) P.push(...v); for (let i = 0; i < 6; i++) N.push(...n); };
  quad([-hx, yf, z0], [-hx, yf, z1], [hx, yf, z1], [hx, yf, z0], [0, 1, 0]);
  quad([hx, yf, z1], [hx, yt, z1], [-hx, yt, z1], [-hx, yf, z1], [0, 0, -1]);
  quad([-hx, yf, z0], [-hx, yt, z0], [hx, yt, z0], [hx, yf, z0], [0, 0, 1]);
  quad([hx, yf, z0], [hx, yt, z0], [hx, yt, z1], [hx, yf, z1], [-1, 0, 0]);
  quad([-hx, yf, z1], [-hx, yt, z1], [-hx, yt, z0], [-hx, yf, z0], [1, 0, 0]);
  const tub = new THREE.BufferGeometry();
  tub.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  tub.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  carpet.push(tub);
  const zm = (z0 + z1) / 2;
  dark.push(placed(new THREE.CylinderGeometry(0.27, 0.27, 0.12, 18), 0, yf + 0.06, zm));
  chrome.push(placed(new THREE.CylinderGeometry(0.11, 0.11, 0.125, 12), 0, yf + 0.06, zm));
  chrome.push(boxAt(0.05, 0.025, 0.04, 0, top - 0.03, z0 + 0.03));
}


// Cuts doors out of a non-indexed shell geometry. Each door is
// { s (side, +1 = left), z0 .. z1, y0 }: triangles on that side (outward
// facing when skin is set) are clipped on the door's planes; what lies
// inside goes to the door, the rest stays on the body.
export function splitDoors(geo, doors, skin) {
  const out = { body: null, doors: doors.map(() => null) };
  if (!geo) return out;
  const names = Object.keys(geo.attributes), A = names.map((k) => geo.attributes[k]);
  const sizes = A.map((a) => a.itemSize), stride = sizes.reduce((a, b) => a + b, 0);
  const pa = geo.attributes.position.array, na = geo.attributes.normal ? geo.attributes.normal.array : null;
  const vert = (i) => { const v = new Float32Array(stride); let o = 0; for (let k = 0; k < A.length; k++) { const s = sizes[k], arr = A[k].array; for (let c = 0; c < s; c++) v[o++] = arr[i * s + c]; } return v; };
  const lerp = (a, b, t) => { const v = new Float32Array(stride); for (let k = 0; k < stride; k++) v[k] = a[k] + (b[k] - a[k]) * t; return v; };
  // (position is attribute `pi` in the vertex record)
  let pi = 0;
  for (let k = 0; k < names.indexOf('position'); k++) pi += sizes[k];
  // Splits a polygon on axis (0 x, 1 y, 2 z) at value: [above, below].
  const clip = (poly, ax, val) => {
    const up = [], dn = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = a[pi + ax] - val, db = b[pi + ax] - val;
      if (da >= 0) up.push(a); else dn.push(a);
      if ((da >= 0) !== (db >= 0)) { const m = lerp(a, b, da / (da - db)); up.push(m); dn.push(m); }
    }
    return [up.length >= 3 ? up : null, dn.length >= 3 ? dn : null];
  };
  const bodyT = [], doorT = doors.map(() => []);
  const emit = (list, poly) => { for (let i = 1; i < poly.length - 1; i++) list.push(poly[0], poly[i], poly[i + 1]); };
  const n = geo.attributes.position.count;
  for (let t = 0; t < n; t += 3) {
    const tri = [vert(t), vert(t + 1), vert(t + 2)];
    const cx = (pa[t * 3] + pa[t * 3 + 3] + pa[t * 3 + 6]) / 3;
    let nx = 0;
    if (na) nx = (na[t * 3] + na[t * 3 + 3] + na[t * 3 + 6]) / 3;
    let pieces = [tri];
    let ny = 1;
    if (na) ny = (na[t * 3 + 1] + na[t * 3 + 4] + na[t * 3 + 7]) / 3;
    doors.forEach((d, di) => {
      if (d.keep ? !d.keep(cx, (pa[t * 3 + 1] + pa[t * 3 + 4] + pa[t * 3 + 7]) / 3, (pa[t * 3 + 2] + pa[t * 3 + 5] + pa[t * 3 + 8]) / 3) : d.hood ? skin && ny < 0.5 : cx * d.s <= 0 || (skin && nx * d.s < 0.3)) return;
      const next = [];
      for (let p of pieces) {
        if (d.x0 !== undefined) {
          // (the bonnet: between its two side shut lines as well)
          const [r, l] = clip(p, 0, d.x0);
          if (l) next.push(l);
          if (!r) continue;
          const [rr, m] = clip(r, 0, d.x1);
          if (rr) next.push(rr);
          if (!m) continue;
          p = m;
        }
        // z0 <= z <= z1, y >= y0
        const [a, b] = clip(p, 2, d.z0);
        if (b) next.push(b);
        if (!a) continue;
        const [c, e] = clip(a, 2, d.z1);
        if (c) next.push(c);
        if (!e) continue;
        const [f, h] = clip(e, 1, d.y0);
        if (h) next.push(h);
        if (!f) continue;
        if (d.y1 === undefined) { emit(doorT[di], f); continue; }
        const [hi, lo] = clip(f, 1, d.y1);
        if (hi) next.push(hi);
        if (lo) emit(doorT[di], lo);
      }
      pieces = next;
    });
    for (const p of pieces) emit(bodyT, p);
  }
  const build = (tris) => {
    if (!tris.length) return null;
    const g = new THREE.BufferGeometry();
    let o = 0;
    names.forEach((name, k) => {
      const s = sizes[k], arr = new Float32Array(tris.length * s);
      for (let i = 0; i < tris.length; i++) for (let c = 0; c < s; c++) arr[i * s + c] = tris[i][o + c];
      g.setAttribute(name, new THREE.BufferAttribute(arr, s));
      o += s;
    });
    return g;
  };
  out.body = build(bodyT);
  out.doors = doorT.map(build);
  return out;
}

// One bumper's part of a shell (as it is now, dented or not): { body, part }
// (nulls when nothing of it lies there). The triangles away from the bumper
// are copied as they are; the others are clipped on its shut lines.
// (the exhaust under the back stays on the car: dark from 0.37 m)
// shift: how far that end was pushed in by a crash (crush), the bumper with it.
export function splitBumper(geo, b, key, shift = 0) {
  if (geo.index) geo = geo.toNonIndexed();
  if (shift > 0) {
    const e = b.e, k0 = b.keep;
    b = { ...b, z0: e > 0 ? b.z0 - shift : b.z0, z1: e > 0 ? b.z1 : b.z1 + shift, keep: (x, y, z) => k0(x, y, z + e * shift) };
  }
  const pa = geo.attributes.position.array, n = pa.length / 9;
  const y0 = key === 'dark' && b.e < 0 ? 0.37 : -1;
  const near = [], far = [];
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    let hit = false;
    for (let k = 0; k < 9 && !hit; k += 3) { const y = pa[o + k + 1], z = pa[o + k + 2]; hit = z >= b.z0 && z <= b.z1 && y < b.y1 && y >= y0; }
    (hit ? near : far).push(t);
  }
  if (!near.length) return { body: null, part: null };
  const pick = (ts) => {
    const r = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) {
      const s = a.itemSize * 3, arr = new Float32Array(ts.length * s);
      ts.forEach((t, i) => arr.set(a.array.subarray(t * s, t * s + s), i * s));
      r.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
    }
    return r;
  };
  const r = splitDoors(pick(near), [{ ...b, y0 }], false);
  if (!r.doors[0]) return { body: null, part: null };
  const parts = [far.length ? pick(far) : null, r.body].filter(Boolean);
  const body = parts.length > 1 ? mergeGeometries(parts) : parts[0] || new THREE.BufferGeometry();
  body.computeBoundingSphere(); r.doors[0].computeBoundingSphere();
  return { body, part: r.doors[0] };
}

export function buildCar(def, paintMat, opts = {}) {
  const L = def.len, W = def.wid, H = def.hgt;
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  let B = BODIES.get(def);
  if (!B) BODIES.set(def, (B = buildBody(def)));
  const { R, SH, wz, wzR, C, beltY, cab, busSign, lampUV } = B;
  const seats = B.seats && B.seats.map((s) => ({ ...s }));
  const mk = (geo, mat, cast = true) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    chassis.add(m);
    return m;
  };
  const glassMesh = mk(B.glass, seats || def.bus ? CAR_MAT.glassSee : CAR_MAT.glass);
  const screenMesh = B.screen ? mk(B.screen, glassMesh.material) : null;
  const shell = { paint: mk(B.paint, paintMat), dark: mk(B.dark, CAR_MAT.dark), trim: mk(B.trim, CAR_MAT.trim) };
  const parts = [shell.paint, glassMesh, screenMesh, shell.dark, shell.trim, mk(B.chrome, CAR_MAT.chrome),
    mk(B.red, BUS_MAT.red), mk(B.skirt, BUS_MAT.skirt), mk(B.seat, BUS_MAT.seat, false), mk(B.pole, BUS_MAT.pole, false), mk(B.cabin, CAR_MAT.cabin, false),
    (shell.grille = mk(B.grille, CAR_MAT.grille || (CAR_MAT.grille = new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.55, metalness: 0.25 })), false))].filter(Boolean);

  // Doors on hinges at their front edge: the meshes keep the body's
  // coordinates inside a holder set back from the hinge (dents and shared
  // geometry work as for the rest of the shell).
  const doors = [];
  if (B.doors) {
    const mats = { paint: paintMat, glass: glassMesh.material, trim: CAR_MAT.trim, chrome: CAR_MAT.chrome, dark: CAR_MAT.dark, cabin: CAR_MAT.cabin };
    for (const d of B.doors) {
      const pivot = new THREE.Group(), holder = new THREE.Group();
      pivot.position.set(d.hinge.x, d.hinge.y, d.hinge.z);
      holder.position.set(-d.hinge.x, -d.hinge.y, -d.hinge.z);
      pivot.add(holder);
      chassis.add(pivot);
      let glassM = null;
      for (const [k, geo] of Object.entries(d.geos)) {
        const m = new THREE.Mesh(geo, mats[k]);
        m.castShadow = k !== 'cabin';
        m.receiveShadow = true;
        holder.add(m);
        parts.push(m);
        if (k === 'glass') glassM = m;
      }
      doors.push({ pivot, holder, s: d.s, front: d.front, hood: !!d.hood, boot: !!d.boot, z0: d.z0, z1: d.z1, a: 0, w: 0, hold: null, holdT: 0, max: d.boot ? 1.35 : d.hood ? 1.2 : d.front ? 1.1 : 1.0, glass: glassM, broken: false, home: pivot.position.clone() });
    }
  }

  // Bumpers: cut out of the shell (shell: its meshes by kind) the first
  // time one comes loose (vehicle.js cutBumper), then on a pivot set at the
  // corner they hang from.
  const bumpers = (B.bumpers || []).map((b) => ({ bumper: true, e: b.e, s: 0, spec: b, shell, pivot: null, holder: null, plate: null, hold: b.hold, low: b.low, zc: b.zc, y1: b.y1, state: 0, h: 1, a: 0, w: 0, b: 0, wb: 0, wear: 0 }));

  // Lights.
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd6dbe2, emissive: 0xfff1c0, emissiveIntensity: 0.2, roughness: 0.08, metalness: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c0612, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.15 });
  if (lampUV) {
    const LT = lampTextures();
    headMat.color.set(0xffffff); headMat.map = LT.head; headMat.emissiveMap = LT.headE; headMat.metalness = 0.35; headMat.roughness = 0.1;
    tailMat.color.set(0xffffff); tailMat.map = LT.tail; tailMat.emissiveMap = LT.tailE;
  }
  // (every car's lamps in two batches, each lamp glowing at its own level)
  batchLamps(headMat, tailMat, lampUV ? 'drawn' : 'plain');
  const lightY = def.bus ? 0.61 : def.van ? C.S.nose - 0.1 : SH.nose - 0.08;
  // (left and right headlamps apart when the body has them so)
  const heads = B.headSide ? B.headSide.map((geo) => new THREE.Mesh(geo, headMat)) : [new THREE.Mesh(B.head, headMat)];
  const head = heads[0];
  const tail = new THREE.Mesh(B.tail, tailMat);
  chassis.add(...heads, tail);
  parts.push(...heads, tail);
  // Indicators: an amber lens on each corner, by the outer edge of the
  // lamps (left and right blink on their own material).
  const indMats = [indicatorMat(), indicatorMat()];
  if (!B.ind) B.ind = indicatorSpots(B.head, B.tail);
  for (const s of B.ind) {
    const m = new THREE.Mesh(INDICATOR_GEO, indMats[s.x > 0 ? 0 : 1]);
    m.position.set(s.x, s.y, s.z);
    m.castShadow = false;
    chassis.add(m);
  }

  // Wipers: two blades on pivots at the base of the windscreen, sweeping in
  // the plane of the glass.
  const wipers = [];
  if (cab) {
    const [bz, by] = cab.wsBase, [tz, ty] = cab.wsTop;
    const u = new THREE.Vector3(0, ty - by, tz - bz).normalize();
    const n = new THREE.Vector3(0, -u.z, u.y);
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3().crossVectors(X, n);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, n, Z));
    const len = W * 0.36;
    for (const px of [-0.42 * W, 0.02 * W]) {
      const pivot = new THREE.Group();
      pivot.position.set(px, by + 0.035, bz - 0.05).addScaledVector(n, 0.015).addScaledVector(u, 0.04);
      pivot.quaternion.copy(q);
      const arm = new THREE.Group();
      arm.add(new THREE.Mesh(wiperGeo(len), CAR_MAT.trim));
      pivot.add(arm);
      chassis.add(pivot);
      wipers.push(arm);
    }
  }

  // The steering wheel, on a pivot tilted like the column: it turns with
  // the front wheels (its spokes show it).
  let steerWheel = null;
  if (B.steerAt) {
    const s = B.steerAt, pivot = new THREE.Group();
    pivot.position.set(s.x, s.y, s.z);
    pivot.rotation.x = s.tilt;
    steerWheel = new THREE.Mesh(steerGeo(), CAR_MAT.dark);
    steerWheel.castShadow = false;
    pivot.add(steerWheel);
    chassis.add(pivot);
  }

  // Headlights at night: a pool of light on the road (on the body group,
  // so it stays on the ground) and two soft beams from the lamps.
  const lamps = new THREE.Group();
  {
    const fx = headlightFX();
    const pool = new THREE.Mesh(fx.poolGeo, fx.pool);
    pool.position.set(0, 0.035, L / 2 + 5.4);
    pool.renderOrder = 2;
    pool.userData.noAO = true;
    const beams = new THREE.Mesh(fx.beamGeo, fx.beam);
    beams.position.set(0, lightY, L / 2 + 0.06);
    beams.scale.x = (W / 2 - 0.27) / 0.62;
    beams.userData.noAO = true;
    beams.renderOrder = 6;
    lamps.add(pool);
    chassis.add(beams);
    lamps.userData.beams = beams; lamps.userData.pool = pool;
    lamps.userData.beamGeo = fx.beamGeo; lamps.userData.beamSide = fx.beamSide;
    lamps.visible = beams.visible = false;
    g.add(lamps);
  }

  // Plates.
  plateMaterial();
  const plateGeo = plateGeometry(opts.plate ?? Math.floor(Math.random() * PLATES));
  for (const s of [1, -1]) {
    const pl = new THREE.Mesh(plateGeo, CAR_MAT.plate);
    pl.position.set(0, def.van ? (s > 0 ? 0.47 : C.yBot(-L / 2) + 0.24) : s > 0 ? 0.44 : 0.62, s * (L / 2 + (def.van ? 0.026 : 0.03)));
    if (s < 0) pl.rotation.y = Math.PI;
    pl.userData.plate = true;
    // (the front one on the bumper, where it is screwed)
    const fb = s > 0 && bumpers.find((b) => b.e > 0);
    if (fb && pl.position.y < fb.y1) fb.plate = pl;
    chassis.add(pl);
  }

  // Liveries.
  let lightA = null, lightB = null;
  if (def.police) {
    if (!POLICE_TEX) POLICE_TEX = textTexture('POLICE', null, '#ffffff', 512, 96, 'bold 70px Arial, sans-serif');
    if (!POLICE_BAND) POLICE_BAND = textTexture('P O L I C E', '#12338a', '#ffffff', 1024, 52, 'bold 36px Arial, sans-serif');
    const blue = new THREE.MeshStandardMaterial({ color: 0x1a3a8a, roughness: 0.4, metalness: 0.2 });
    const blueBand = new THREE.MeshStandardMaterial({ map: POLICE_BAND, roughness: 0.4, metalness: 0.2 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc01020, roughness: 0.4 });
    const word = new THREE.MeshBasicMaterial({ map: POLICE_TEX, transparent: true });
    for (const s of [1, -1]) {
      // Bands and lettering laid on the curved flanks.
      // Between the wheel arches (across them the strip would float in the gap).
      const z0 = C ? -wzR + C.arch + 0.05 : -L * 0.43, z1 = C ? wz - C.arch - 0.05 : L * 0.43;
      // (The lettering is part of the band's texture on a lofted body.)
      let bandGeo = C ? flankLine(C, 0.6, z0, z1, 0.2, 0.005, s, 40, true, 5) : new THREE.PlaneGeometry(L * 0.86, 0.2);
      let band2Geo = C ? flankLine(C, 0.465, z0, z1, 0.05, 0.005, s, 40, false, 2) : new THREE.PlaneGeometry(L * 0.86, 0.05);
      if (doors.length) {
        // (the bands' pieces on the doors go with them)
        const own = doors.filter((d) => d.s === s), spec = own.map((d) => B.doors[doors.indexOf(d)]);
        const cut = (geo, mat) => {
          const r = splitDoors(geo.index ? geo.toNonIndexed() : geo, spec.map((d) => ({ ...d, y0: 0 })), false);
          own.forEach((d, i) => { if (r.doors[i]) { const m = new THREE.Mesh(r.doors[i], mat); d.holder.add(m); parts.push(m); } });
          return r.body || new THREE.BufferGeometry();
        };
        bandGeo = cut(bandGeo, blueBand); band2Geo = cut(band2Geo, red);
      }
      const band = new THREE.Mesh(bandGeo, C ? blueBand : blue);
      const band2 = new THREE.Mesh(band2Geo, red);
      const txt = C ? new THREE.Group() : new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.2), word);
      if (!C) {
        band.position.set(s * (W / 2 + 0.052), 0.62, 0); band.rotation.y = s * Math.PI / 2;
        band2.position.set(s * (W / 2 + 0.052), 0.48, 0); band2.rotation.y = s * Math.PI / 2;
        txt.position.set(s * (W / 2 + 0.056), 0.62, -0.1); txt.rotation.y = s * Math.PI / 2;
      }
      chassis.add(band, band2, txt);
    }
    lightA = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    const zr = C ? (C.rfZ + C.rbZ) / 2 + 0.2 : 0;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.28), CAR_MAT.dark);
    base.position.set(0, H + 0.04, zr);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.24), lightA);
    a.position.set(-0.3, H + 0.11, zr);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.11, 0.24), lightB);
    b.position.set(0.3, H + 0.11, zr);
    chassis.add(base, a, b);
  }
  if (def.taxi) {
    if (!TAXI_TEX) TAXI_TEX = textTexture('TAXI', '#f2f2f2', '#111111', 256, 96, 'bold 64px Arial, sans-serif');
    const zr = C ? (C.rfZ + C.rbZ) / 2 : 0;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.17, 0.2), new THREE.MeshStandardMaterial({ map: TAXI_TEX, emissive: 0xffffff, emissiveMap: TAXI_TEX, emissiveIntensity: 0.6 }));
    sign.position.set(0, H + 0.1, zr);
    chassis.add(sign);
  }
  if (busSign) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.62, 0.22), new THREE.MeshBasicMaterial({ map: busSignTexture(BUS_SIGNS[Math.floor(Math.random() * BUS_SIGNS.length)]), color: new THREE.Color(1.5, 1.5, 1.5) }));
    sign.position.set(0, busSign.y, busSign.z);
    sign.rotation.x = -busSign.tilt;
    chassis.add(sign);
    // TCL on the front panel and both flanks.
    if (!TCL_TEX) TCL_TEX = textTexture('TCL', null, '#d0101e', 256, 96, 'bold italic 76px Arial, sans-serif');
    const word = new THREE.MeshBasicMaterial({ map: TCL_TEX, transparent: true, color: 0xbbbbbb });
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.19), word);
    f.position.set(0, 0.77, L / 2 + 0.012);
    chassis.add(f);
    for (const s of [1, -1]) chassis.add(new THREE.Mesh(flankLine(C, 0.96, 0.9, 2.1, 0.42, 0.008, s, 6, true), word));
  }
  if (def.armored) {
    // The Praline security livery: a pink band along the box.
    const zB = C.zOf(C.S.wsL + 0.42) - 0.12, y = (H + C.S.belt) / 2;
    const band = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, y, -L / 2 + 0.1, zB, 0.36, 0.006, s, 24))), new THREE.MeshStandardMaterial({ color: 0xe0559a, roughness: 0.45 }));
    chassis.add(band);
    parts.push(band);
  }

  if (def.ambulance || def.fire) {
    if (!SAMU_BAND && def.ambulance) SAMU_BAND = samuBand();
    if (!FIRE_BAND && def.fire) FIRE_BAND = textTexture('SAPEURS-POMPIERS', '#f4f4f4', '#b3121b', 1024, 64, 'bold 44px Arial, sans-serif');
    const zB = C.zOf(C.S.wsL + 0.42) - 0.12, y = (H + C.S.belt) / 2 - 0.1;
    const band = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, y, -L / 2 + 0.1, zB, 0.3, 0.006, s, 24, true, 1))), new THREE.MeshStandardMaterial({ map: def.fire ? FIRE_BAND : SAMU_BAND, roughness: 0.4 }));
    chassis.add(band);
    parts.push(band);
    // Blue lights at the front corners of the roof.
    lightA = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    const zr = C.zOf(C.S.wsL + 0.42) - 0.3;
    for (const [sx, m] of [[-1, lightA], [1, lightB]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.24), m);
      b.position.set(sx * (W / 2 - 0.34), H + 0.07, zr);
      chassis.add(b);
    }
  }

  // The prisoner van: POLICE along the flanks over a red line, the box's
  // windows blanked, the blue lights at the front of the roof.
  if (def.cellulaire) {
    if (!CELL_BAND) CELL_BAND = textTexture('POLICE  NATIONALE', '#12338a', '#ffffff', 1024, 64, 'bold 42px Arial, sans-serif');
    const zB = C.zOf(C.S.wsL + 0.42) - 0.12, y = (H + C.S.belt) / 2;
    const band = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, y, -L / 2 + 0.1, zB, 0.3, 0.006, s, 24, true, 1))), new THREE.MeshStandardMaterial({ map: CELL_BAND, roughness: 0.4 }));
    const red = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, y - 0.24, -L / 2 + 0.1, zB, 0.07, 0.006, s, 24))), new THREE.MeshStandardMaterial({ color: 0xc01020, roughness: 0.45 }));
    chassis.add(band, red);
    parts.push(band, red);
    lightA = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0x0a2aff, emissive: 0x2050ff, emissiveIntensity: 0.2 });
    const zr = C.zOf(C.S.wsL + 0.42) - 0.3;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(W - 0.5, 0.05, 0.26), CAR_MAT.dark);
    bar.position.set(0, H + 0.03, zr);
    chassis.add(bar);
    for (const [sx, m] of [[-1, lightA], [1, lightB]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.24), m);
      b.position.set(sx * (W / 2 - 0.4), H + 0.11, zr);
      chassis.add(b);
    }
  }

  // A fire engine: the roof monitor (« lance canon ») behind the blue
  // lights, on a turntable that turns and a head that tilts (fireHose.js).
  let monitor = null;
  if (def.fire) {
    if (!MON) {
      const red = new THREE.MeshStandardMaterial({ color: 0xa8141a, roughness: 0.42, metalness: 0.35 });
      const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.3, metalness: 0.9 });
      MON = {
        red, brass,
        plinth: new THREE.CylinderGeometry(0.2, 0.24, 0.14, 14),
        riser: new THREE.CylinderGeometry(0.055, 0.065, 0.3, 10),
        elbow: new THREE.TorusGeometry(0.09, 0.05, 8, 12, Math.PI / 2),
        barrel: new THREE.CylinderGeometry(0.038, 0.06, 0.78, 12).rotateX(Math.PI / 2).translate(0, 0, 0.39),
        tip: new THREE.CylinderGeometry(0.03, 0.04, 0.12, 10).rotateX(Math.PI / 2).translate(0, 0, 0.84),
      };
    }
    const zM = C ? C.zOf(C.S.wsL + 0.42) - 1.25 : -L * 0.12;
    const base = new THREE.Mesh(MON.plinth, MON.red);
    base.position.set(0, H + 0.07, zM);
    chassis.add(base);
    const yaw = new THREE.Group();
    yaw.position.set(0, H + 0.14, zM);
    const riser = new THREE.Mesh(MON.riser, MON.red);
    riser.position.y = 0.15;
    const pitch = new THREE.Group();
    pitch.position.y = 0.3;
    const barrel = new THREE.Mesh(MON.barrel, MON.red), tip = new THREE.Mesh(MON.tip, MON.brass);
    pitch.add(barrel, tip);
    yaw.add(riser, pitch);
    chassis.add(yaw);
    pitch.rotation.x = -0.12;
    monitor = { yaw, pitch, reach: 0.9 };
  }

  // A tow truck: amber beacons on a roof bar, « DÉPANNAGE » down the
  // flanks and the wheel-lift folded up under the back doors.
  let towArm = null;
  if (def.tow) {
    if (!TOW_BAND) TOW_BAND = textTexture('DÉPANNAGE  24 h / 24', '#f08a00', '#141414', 1024, 64, 'bold 42px Arial, sans-serif');
    const zB = C.zOf(C.S.wsL + 0.42) - 0.12, y = (H + C.S.belt) / 2 - 0.1;
    const band = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, y, -L / 2 + 0.1, zB, 0.3, 0.006, s, 24, true, 1))), new THREE.MeshStandardMaterial({ map: TOW_BAND, roughness: 0.4 }));
    chassis.add(band);
    parts.push(band);
    lightA = new THREE.MeshStandardMaterial({ color: 0xb06000, emissive: 0xff9a10, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0xb06000, emissive: 0xff9a10, emissiveIntensity: 0.2 });
    const zr = C.zOf(C.S.wsL + 0.42) - 0.3;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.26), CAR_MAT.dark);
    base.position.set(0, H + 0.03, zr);
    chassis.add(base);
    for (const [sx, m] of [[-1, lightA], [1, lightB]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.22), m);
      b.position.set(sx * 0.4, H + 0.12, zr);
      chassis.add(b);
    }
    towArm = new THREE.Group();
    towArm.position.set(0, 0.42, -L / 2 + 0.05);
    towArm.rotation.x = 0.55;
    const arm = new THREE.Mesh(towArmGeo(), CAR_MAT.dark);
    towArm.add(arm);
    chassis.add(towArm);
  }

  // A dustcart: « PROPRETÉ » in green down the white flanks, amber
  // beacons on the cab roof and on the tailgate.
  if (def.garbage) {
    if (!GB_BAND) GB_BAND = textTexture('PROPRETÉ  ·  COLLECTE DES DÉCHETS', '#f4f4f0', '#2e7d32', 1024, 64, 'bold 40px Arial, sans-serif');
    const zB = C.zOf(C.S.wsL + 1.55) - 0.12;
    const band = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, 2.05, -L / 2 + 0.15, zB, 0.42, 0.006, s, 32, true, 1))), new THREE.MeshStandardMaterial({ map: GB_BAND, roughness: 0.4 }));
    chassis.add(band);
    parts.push(band);
    const low = new THREE.Mesh(mergeGeometries([1, -1].map((s) => flankLine(C, 0.95, -L / 2 + 0.15, C.zOf(0.3), 0.16, 0.006, s, 32))), new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.45 }));
    chassis.add(low);
    parts.push(low);
    lightA = new THREE.MeshStandardMaterial({ color: 0xb06000, emissive: 0xff9a10, emissiveIntensity: 0.2 });
    lightB = new THREE.MeshStandardMaterial({ color: 0xb06000, emissive: 0xff9a10, emissiveIntensity: 0.2 });
    const zc = C.zOf(C.S.wsL + 1.3);
    for (const [sx, z, m] of [[-1, zc, lightA], [1, zc, lightB], [-1, -L / 2 + 0.12, lightB], [1, -L / 2 + 0.12, lightA]]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 10), m);
      b.position.set(sx * (W / 2 - 0.3), C.yTop(z) + 0.08, z);
      chassis.add(b);
    }
  }

  // Wheels.
  const wheels = [], frontWheels = [];
  // Alloys with five spokes or ten thin ones, or steel wheels under a
  // plastic trim: always on vans and buses, never on coupés and police cars.
  const alloy = def.profile === 'coupe' || def.police;
  const style = opts.wheelStyle ?? (def.van || def.bus ? 2 : Math.floor(Math.random() * (alloy ? 2 : 3)));
  const wg = wheelGeos(R, style);
  const wx = W / 2 - (def.bus || def.garbage ? 0.3 : 0.16);
  for (const [x, z] of [[wx, wz], [-wx, wz], [wx, -wzR], [-wx, -wzR]]) {
    const holder = new THREE.Group();
    holder.position.set(x, R, z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(wg.tyre, CAR_MAT.tyre);
    const rim = new THREE.Mesh(wg.rim, style === 2 ? CAR_MAT.hubcap : CAR_MAT.rim);
    const brake = new THREE.Mesh(wg.brake, CAR_MAT.brake);
    tyre.castShadow = true;
    rim.scale.x = brake.scale.x = x > 0 ? 1 : -1;
    spin.add(tyre, rim, brake);
    holder.add(spin);
    if (wg.caliper) {
      // The caliper does not turn with the wheel: behind the axle, high up.
      const cal = new THREE.Mesh(wg.caliper, CAR_MAT.brake);
      cal.scale.x = x > 0 ? 1 : -1;
      holder.add(cal);
    }
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  chassis.traverse((o) => { if (o.isMesh && o.castShadow === undefined) o.castShadow = true; });
  g.add(contactShadow(L, W));
  return { group: g, chassis, parts, headMat, tailMat, indMats, lightA, lightB, wheels, frontWheels, beltY, seats, wipers, steerWheel, leverAt: B.leverAt || null, lamps, glassMesh, screenMesh, headMesh: head, headMeshes: heads, cab, doors, bumpers, towArm, monitor };
}

// A three-spoke steering wheel in its own plane (x y), the hub at the origin.
let STEER_GEO = null;
function steerGeo() {
  if (STEER_GEO) return STEER_GEO;
  const parts = [placed(new THREE.TorusGeometry(0.17, 0.022, 6, 18), 0, 0, 0), placed(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), 0, 0, 0, Math.PI / 2)];
  for (const a of [Math.PI / 2, -Math.PI / 6, Math.PI + Math.PI / 6]) {
    // (spokes from the hub to the rim: down, and out to either side)
    const c = Math.cos(-a), s = Math.sin(-a);
    parts.push(placed(UNIT_BOX, c * 0.09, s * 0.09, 0, 0, 0, -a, 0.13, 0.03, 0.015));
  }
  STEER_GEO = share(mergeGeometries(parts));
  return STEER_GEO;
}

const WIPER_GEO = new Map();
function wiperGeo(len) {
  const k = len.toFixed(2);
  if (!WIPER_GEO.has(k)) {
    const arm = boxAt(len, 0.012, 0.018, len / 2, 0, 0);
    const blade = boxAt(len * 0.8, 0.02, 0.012, len * 0.55, 0.006, 0.012);
    WIPER_GEO.set(k, mergeGeometries([arm, blade]));
  }
  return WIPER_GEO.get(k);
}

// Shared headlight materials and geometry; brightness set once per frame.
let HEAD_FX = null;
function headlightFX() {
  if (HEAD_FX) return HEAD_FX;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  // Canvas top = nearest the car. Two overlapping lobes, brightest ahead.
  x.save();
  x.scale(1, 2.4);
  for (const cx of [44, 84]) {
    const gr = x.createRadialGradient(cx, 40, 2, cx, 46, 50);
    gr.addColorStop(0, 'rgba(255,255,255,0.6)');
    gr.addColorStop(0.4, 'rgba(255,255,255,0.25)');
    gr.addColorStop(0.75, 'rgba(255,255,255,0.06)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 128, 107);
  }
  x.restore();
  const tex = new THREE.CanvasTexture(c);
  const poolGeo = new THREE.PlaneGeometry(4.6, 10);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.MeshBasicMaterial({
    map: tex, color: 0xfff0d2, transparent: true, opacity: 0, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  // Two cones from the lamps, fading with distance and at their silhouette.
  const cone = (side) => {
    const gg = new THREE.CylinderGeometry(0.08, 1.4, 10, 14, 1, true);
    gg.translate(0, -5, 0);
    gg.rotateX(-Math.PI / 2 + 0.07);
    gg.translate(side * 0.62, 0, 0);
    return gg;
  };
  const beamGeo = mergeGeometries([cone(1), cone(-1)]);
  // (one beam alone, when a lamp is broken: left, right)
  const beamSide = [cone(1), cone(-1)];
  const beam = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0xfff2da) } },
    vertexShader: `varying float vL; varying vec3 vN; varying vec3 vV;
      void main() {
        vL = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColor; varying float vL; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
        float a = uOpacity * vL * vL * edge;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  HEAD_FX = { pool, poolGeo, beam, beamGeo, beamSide };
  return HEAD_FX;
}

// Called once per frame: night pools, and beams that show up in rain or haze.
// Lamps of all the vehicles drawn together (render/batcher.js): one group
// per look, the emissive intensity of each car's own material per instance.
// Indicator lenses: amber, dark until they blink (one batch for all).
const INDICATOR_GEO = new THREE.BoxGeometry(0.05, 0.045, 0.09);
INDICATOR_GEO.userData.shared = true;
function indicatorMat() {
  const m = new THREE.MeshStandardMaterial({ color: 0x6a3a0a, emissive: 0xff8a14, emissiveIntensity: 0, roughness: 0.2 });
  m.userData.batchGroup = 'lampInd'; m.userData.batchEmissive = true;
  return m;
}
// Where they go: at the outermost point of the head and tail lamps (+x is
// the car's left, +z its front).
function indicatorSpots(head, tail) {
  const out = [];
  for (const [geo, front] of [[head, true], [tail, false]]) {
    const a = geo && geo.attributes.position && geo.attributes.position.array;
    if (!a) continue;
    let best = -1, bx = 0;
    for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i]) > bx) { bx = Math.abs(a[i]); best = i; }
    if (best < 0) continue;
    const y = a[best + 1], z = a[best + 2] + (front ? -0.03 : 0.03);
    out.push({ x: bx - 0.015, y, z }, { x: -(bx - 0.015), y, z });
  }
  return out;
}

export function batchLamps(headMat, tailMat, look) {
  headMat.userData.batchGroup = 'lampHead-' + look; headMat.userData.batchEmissive = true;
  tailMat.userData.batchGroup = 'lampTail-' + look; tailMat.userData.batchEmissive = true;
}

export function updateHeadlightFX(night, rain, overcast, fog = 0) {
  const fx = headlightFX();
  // (in the fog the beams show by day too, as shafts in the grey)
  const k = Math.max(night, fog * 0.55);
  fx.pool.opacity = k * 0.22;
  fx.beam.uniforms.uOpacity.value = k * (0.035 + 0.12 * Math.max(rain, overcast * 0.4, fog * 1.6));
}

// Glass is see-through when looked at straight on and turns into a mirror
// at grazing angles (Fresnel), like a real windscreen.
CAR_MAT.glassSee.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float gF = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
    diffuseColor.a = mix(0.32, 0.96, gF * gF * gF);
    #include <opaque_fragment>`);
};

// Shattered glass: a web of cracks (Voronoi cell edges in object space)
// that turns the pane milky white, still a little see-through.
CAR_MAT.glassBroken = new THREE.MeshStandardMaterial({ color: 0x1a2128, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
CAR_MAT.glassBroken.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCrackPos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrackPos = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vCrackPos;
      vec2 crackHash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      float crackEdge(vec2 x) {
        vec2 n = floor(x), f = fract(x), mr = vec2(0.0); float md = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j)), r = g + crackHash(n + g) - f; float d = dot(r, r);
          if (d < md) { md = d; mr = r; }
        }
        md = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j)), r = g + crackHash(n + g) - f;
          if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
        }
        return md;
      }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 cp = vec2(vCrackPos.x + vCrackPos.z * 0.7, vCrackPos.y + vCrackPos.z * 0.3) * 9.0;
      float e = min(crackEdge(cp), crackEdge(cp * 2.7 + 3.1) * 1.6);
      float crack = 1.0 - smoothstep(0.0, 0.05, e);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.88), crack * 0.9);
      diffuseColor.a = mix(0.55, 0.97, crack);`);
};
CAR_MAT.lampBroken = new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.5, metalness: 0.3 });

// Split long triangles (non-indexed geometry with position and normal)
// until no edge is longer than maxEdge, so that flat panels have vertices
// to dent.
export function tessellate(geo, maxEdge) {
  let P = Array.from(geo.attributes.position.array), N = Array.from(geo.attributes.normal.array);
  const m2 = maxEdge * maxEdge;
  for (let pass = 0; pass < 8; pass++) {
    const P2 = [], N2 = [];
    let split = false;
    for (let t = 0; t < P.length; t += 9) {
      const e = [0, 1, 2].map((i) => {
        const a = t + i * 3, b = t + ((i + 1) % 3) * 3;
        return (P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2;
      });
      const i = e[0] >= e[1] && e[0] >= e[2] ? 0 : e[1] >= e[2] ? 1 : 2;
      if (e[i] <= m2) { for (let k = 0; k < 9; k++) { P2.push(P[t + k]); N2.push(N[t + k]); } continue; }
      split = true;
      // Vertices a (i), b (i+1), c (i+2); midpoint of a-b.
      const ia = t + i * 3, ib = t + ((i + 1) % 3) * 3, ic = t + ((i + 2) % 3) * 3;
      const mp = [0, 1, 2].map((k) => (P[ia + k] + P[ib + k]) / 2);
      const mn = [0, 1, 2].map((k) => (N[ia + k] + N[ib + k]) / 2);
      const ml = Math.hypot(mn[0], mn[1], mn[2]) || 1;
      for (let k = 0; k < 3; k++) mn[k] /= ml;
      const push = (j, p, n) => { for (let k = 0; k < 3; k++) { P2.push(p ? p[k] : P[j + k]); N2.push(n ? n[k] : N[j + k]); } };
      push(ia); push(-1, mp, mn); push(ic);
      push(-1, mp, mn); push(ib); push(ic);
    }
    P = P2; N = N2;
    if (!split) break;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.dispose();
  return out;
}

// The vertices sharing a position, for each vertex: the faces whose
// normals are averaged when a dent moves it.
function groupsOf(o, count) {
  const adj = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(o[i * 3] * 500)},${Math.round(o[i * 3 + 1] * 500)},${Math.round(o[i * 3 + 2] * 500)}`;
    let l = adj.get(key);
    if (!l) adj.set(key, (l = []));
    l.push(i);
  }
  const vkey = new Array(count);
  for (const l of adj.values()) for (const i of l) vkey[i] = l;
  return vkey;
}
function vertexGroups(geo) {
  const pos = geo.attributes.position;
  return geo.userData.vkey || (geo.userData.vkey = groupsOf(pos.array, pos.count));
}

// Those of a car's shared shapes worked out now (render/warmup.js): the
// first dent of a type took up to 100 ms.
export function crumpleReady(meshes) {
  for (const m of meshes) {
    const geo = m.geometry;
    if (geo && geo.userData.shared && geo.attributes.position && geo.attributes.normal && !geo.index) vertexGroups(geo);
  }
}

// Crumple a car's bodywork: every vertex near the point of impact (local
// px, py, pz) is pushed along (dx, dz) with a smooth falloff and a little
// noise, never more than maxD from where it was built; the dented faces
// take faceted normals, like creased sheet metal.
// (crumple's scratch: face and vertex stamps, face normals, moved list)
const CR = { stamp: 0, fst: new Int32Array(0), vst: new Int32Array(0), fn: new Float32Array(0), moved: [] };

export function crumple(meshes, px, py, pz, dx, dz, radius, depth, maxD = 0.32) {
  let touched = false;
  const r2 = radius * radius;
  for (const m of meshes) {
    if (!m.geometry.attributes.position || !m.geometry.attributes.normal || m.geometry.index) continue;
    // (a part the blow cannot reach: its bounds, grown by how far a dent
    // may push, kept from the shape as built)
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere, bx = bs.center.x - px, by = bs.center.y - py, bz = bs.center.z - pz, br = bs.radius + radius + maxD;
    if (bx * bx + by * by + bz * bz > br * br) continue;
    const geo = ownShape(m, maxD, (x, y, z) => { const ex = x - px, ey = (y - py) * 0.8, ez = z - pz; return ex * ex + ey * ey + ez * ez < r2; });
    if (!geo) continue;
    // (o: the shape as built, for the noise; b: as built or as a crash
    // folded it, from which no dent goes farther than maxD)
    const a = geo.attributes.position.array, o = geo.userData.orig, b = geo.userData.base || o;
    const moved = CR.moved;
    moved.length = 0;
    for (let i = 0, n = geo.attributes.position.count; i < n; i++) {
      const k = i * 3, x = a[k], y = a[k + 1], z = a[k + 2];
      const ex = x - px, ey = (y - py) * 0.8, ez = z - pz;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 >= r2) continue;
      const f = 1 - Math.sqrt(d2) / radius;
      // Gentle noise from the original position (shared by coincident vertices).
      const h = Math.sin(o[k] * 37.1 + o[k + 1] * 91.7 + o[k + 2] * 53.3) * 43758.5453;
      const mv = depth * f * f * (0.8 + 0.4 * (h - Math.floor(h)));
      let nx = x + dx * mv, ny = y - mv * 0.15, nz = z + dz * mv;
      const ox = nx - b[k], oy = ny - b[k + 1], oz = nz - b[k + 2], ol = Math.hypot(ox, oy, oz);
      if (ol > maxD) { const s = maxD / ol; nx = b[k] + ox * s; ny = b[k + 1] + oy * s; nz = b[k + 2] + oz * s; }
      a[k] = nx; a[k + 1] = ny; a[k + 2] = nz;
      moved.push(i);
    }
    if (!moved.length) continue;
    touched = true;
    reshade(geo, moved, maxD);
  }
  return touched;
}

// A crash square into something: the crumple zone of that end folds up
// like an accordion. Every vertex between the end of the car (local
// z = sgn * zEnd) and the back of the zone (sgn * zBack) moves towards
// the cabin by the crush depth there, which grows from nothing at the back
// of the zone to the full depth at the end; across the car the depth
// follows what was hit (prof: a wall, square or offset, or a post).
// The bonnet and the roof of the boot buckle upwards in the middle of the
// zone, the wings bulge out, and the metal crinkles. `from` is the crush
// already done (same shape), so that a second crash only adds the
// difference: the displacement is worked out from the shape as built.
// (depth at lateral x for a crush: a wall leans with skew, a post is a
// narrow trough at x0)
export function crushDepth(c, x, W) {
  if (!c || !c.d) return 0;
  if (c.post) { const u = (x - c.x0) / c.w; return c.d * (0.22 + 0.78 * Math.exp(-u * u)); }
  return c.d * clamp01(1 + c.skew * x / W, 0.25, 1.75);
}
function clamp01(v, a, b) { return v < a ? a : v > b ? b : v; }

export function crush(meshes, sgn, zEnd, zBack, W, beltY, now, from) {
  const len = zEnd - zBack;
  if (len <= 0.05) return false;
  let touched = false;
  const maxD = 0.4;
  for (const m of meshes) {
    if (!m.geometry.attributes.position || !m.geometry.attributes.normal || m.geometry.index) continue;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere;
    if (sgn * bs.center.z + bs.radius < zBack) continue;
    const geo = ownShape(m, maxD, (x, y, z) => sgn * z > zBack);
    if (!geo) continue;
    const a = geo.attributes.position.array, o = geo.userData.orig;
    const b = geo.userData.base || (geo.userData.base = o.slice());
    const moved = CR.moved;
    moved.length = 0;
    for (let i = 0, n = geo.attributes.position.count; i < n; i++) {
      const k = i * 3, ox = o[k], oy = o[k + 1], oz = o[k + 2];
      const u = sgn * oz;
      if (u <= zBack) continue;
      const t = Math.min(1, (u - zBack) / len);
      const dNow = crushDepth(now, ox, W), dWas = crushDepth(from, ox, W);
      if (dNow <= dWas) continue;
      // (the accordion: little at the back of the zone, all of it at the end)
      const fold = t * t * (3 - 2 * t);
      const h = Math.sin(ox * 37.1 + oy * 91.7 + oz * 53.3) * 43758.5453, rn = h - Math.floor(h);
      const bulge = Math.sin(Math.PI * t);
      const step = (dNow - dWas);
      // pushed in towards the cabin
      const mz = -sgn * step * fold * (0.88 + 0.24 * rn);
      // the bonnet (or boot lid) folds up into a ridge, the sills stay down
      const up = clamp01((oy - beltY * 0.75) / (beltY * 0.5), 0, 1);
      const my = step * bulge * (0.36 * up + 0.025 * Math.sin(oz * 19 + ox * 5)) - step * 0.05 * fold * (1 - up);
      // the wings bulge out
      const mx = Math.sign(ox) * step * bulge * 0.14 * Math.min(1, Math.abs(ox) / W);
      a[k] += mx; a[k + 1] += my; a[k + 2] += mz;
      b[k] += mx; b[k + 1] += my; b[k + 2] += mz;
      moved.push(i);
    }
    if (!moved.length) continue;
    touched = true;
    reshade(geo, moved, maxD);
  }
  return touched;
}

// A rollover: the roof pressed down onto the cabin. Every vertex above the
// belt line goes down by the crush there, nothing at the belt and all of it
// at the roof, so the pillars bend over; deeper on the side that struck
// (c.skew), the whole glasshouse pushed sideways (c.lean, metres at the
// roof), the roof rails drawn in and the roof panel rippled. `from` is the
// crush already done: only the difference is added, as in crush().
export function roofDepth(c, x, W) { return c && c.d ? c.d * clamp01(1 + c.skew * x / W, 0.3, 1.7) : 0; }

export function crushRoof(meshes, beltY, H, W, now, from) {
  const span = H - beltY;
  if (span < 0.15) return false;
  const maxD = 0.6, cap = span * 0.7;
  const lean = now.lean - (from ? from.lean : 0);
  let touched = false;
  for (const m of meshes) {
    if (!m.geometry.attributes.position || !m.geometry.attributes.normal || m.geometry.index) continue;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const bs = m.geometry.boundingSphere;
    if (bs.center.y + bs.radius < beltY) continue;
    const geo = ownShape(m, maxD, (x, y) => y > beltY);
    if (!geo) continue;
    const a = geo.attributes.position.array, o = geo.userData.orig;
    const b = geo.userData.base || (geo.userData.base = o.slice());
    const moved = CR.moved;
    moved.length = 0;
    for (let i = 0, n = geo.attributes.position.count; i < n; i++) {
      const k = i * 3, ox = o[k], oy = o[k + 1], oz = o[k + 2];
      if (oy <= beltY) continue;
      const step = Math.min(cap, roofDepth(now, ox, W)) - Math.min(cap, roofDepth(from, ox, W));
      if (step <= 0 && !lean) continue;
      // (the pillars bend: a little less just over the belt, all of it at
      // the top; never so steep that a lower vertex overtakes a higher one)
      const t = Math.min(1, (oy - beltY) / span), f = t * (1.3 - 0.3 * t);
      const h = Math.sin(ox * 37.1 + oy * 91.7 + oz * 53.3) * 43758.5453, rn = h - Math.floor(h);
      const s = Math.max(0, step);
      const my = -s * f * (0.9 + 0.2 * rn) + s * f * (0.045 * Math.sin(oz * 8.3 + ox * 3.7) + 0.07 * (rn - 0.5));
      const mx = lean * f - Math.sign(ox) * s * 0.1 * f * Math.min(1, Math.abs(ox) / W);
      a[k] += mx; a[k + 1] += my;
      b[k] += mx; b[k + 1] += my;
      moved.push(i);
    }
    if (!moved.length) continue;
    touched = true;
    reshade(geo, moved, maxD);
  }
  return touched;
}

// A blow on a flank: the side pushed in towards the cabin. F describes the
// crush along the car as fields over z (F.z0 the first sample, F.dz the
// step, F.n samples): the intrusion of the struck side sd (F.I[sd], metres
// at the door's waist) and the sideways shift of the whole section (F.B:
// the body bent round a pole or a bonnet, ends towards it). `was` is the
// same before this blow: only the difference is added, from the shape as
// built, as crush() does. Across the car the intrusion fades from all of
// it on the struck flank to a little on the far one (never so steeply that
// a vertex overtakes its neighbour); up the side it is deepest at the
// doors' waist, less at the stiff sill and at the roof rail, which also
// sags a little.
export function fieldAt(F, a, z) {
  if (!a) return 0;
  const u = (z - F.z0) / F.dz;
  if (u <= 0) return a[0];
  if (u >= F.n - 1) return a[F.n - 1];
  const i = Math.floor(u), f = u - i;
  return a[i] + (a[i + 1] - a[i]) * f;
}

export function crushSide(meshes, sd, F, was, W, beltY, H) {
  let touched = false;
  const maxD = 1.0;
  const In = F.I[sd], Iw = was ? was.I[sd] : null, Bn = F.B, Bw = was ? was.B : null;
  const waist = beltY * 0.72, sg = beltY * 0.5, span = Math.max(0.2, H - beltY);
  for (const m of meshes) {
    if (!m.geometry.attributes.position || !m.geometry.attributes.normal || m.geometry.index) continue;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const geo = ownShape(m, maxD, () => true);
    if (!geo) continue;
    const a = geo.attributes.position.array, o = geo.userData.orig;
    const b = geo.userData.base || (geo.userData.base = o.slice());
    const moved = CR.moved;
    moved.length = 0;
    for (let i = 0, n = geo.attributes.position.count; i < n; i++) {
      const k = i * 3, ox = o[k], oy = o[k + 1], oz = o[k + 2];
      const dI = fieldAt(F, In, oz) - fieldAt(F, Iw, oz), dB = fieldAt(F, Bn, oz) - fieldAt(F, Bw, oz);
      if (dI < 1e-4 && Math.abs(dB) < 1e-4) continue;
      const u = clamp01((ox * sd + W) / (2 * W), 0, 1);
      const gx = 0.05 + 0.95 * u * Math.sqrt(u);
      const ey = (oy - waist) / sg;
      let hy = 0.5 + 0.5 * Math.exp(-ey * ey);
      if (oy > beltY) hy *= 1 - 0.4 * Math.min(1, (oy - beltY) / span);
      const h = Math.sin(ox * 37.1 + oy * 91.7 + oz * 53.3) * 43758.5453, rn = h - Math.floor(h);
      const s = Math.max(0, dI);
      // (pushed in, creased: ripples along the door skin, the roof sagging)
      const mx = -sd * s * gx * hy * (0.9 + 0.2 * rn) + dB;
      const my = s * gx * (0.035 * Math.sin(oz * 13.7 + oy * 6.1) - (oy > beltY ? 0.12 * Math.min(1, (oy - beltY) / span) : 0.02));
      a[k] += mx; a[k + 1] += my;
      b[k] += mx; b[k + 1] += my;
      moved.push(i);
    }
    if (!moved.length) continue;
    touched = true;
    reshade(geo, moved, maxD);
  }
  return touched;
}

// A mesh's own geometry to dent, with its shape as built kept aside (or
// null if the blow cannot reach it: near(x, y, z) on a shared shape's
// vertices). A shape shared with the other cars of its type is copied
// first, only for this car.
function ownShape(m, maxD, near) {
  let geo = m.geometry;
  const bs = geo.boundingSphere;
  if (geo.userData.shared) {
    const a = geo.attributes.position.array;
    let hit = false;
    for (let k = 0; k < a.length && !hit; k += 3) hit = near(a[k], a[k + 1], a[k + 2]);
    if (!hit) return null;
    const own = geo.clone();
    own.userData = { sharedFrom: geo };
    // (no vertex ever moves more than maxD: the bounds need no new count)
    own.boundingSphere = bs.clone(); own.boundingSphere.radius += maxD;
    m.geometry = geo = own;
  }
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  if (!geo.userData.orig) {
    // (a copy of a shared shape: the shape itself, never dented, is the
    // original; no need to copy it again)
    const from = geo.userData.sharedFrom;
    if (from && from.attributes.position.count === pos.count) { geo.userData.orig = from.attributes.position.array; geo.userData.origN = from.attributes.normal.array; }
    else { geo.userData.orig = pos.array.slice(); geo.userData.origN = nor.array.slice(); }
  }
  return geo;
}

// Smooth normals for the moved vertices: average the faces around each
// position, keeping hard edges (faces far from the original normal).
function reshade(geo, moved, maxD) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const a = pos.array, n = nor.array, o = geo.userData.orig, oN = geo.userData.origN;
  if (!geo.userData.vkey) {
    // (the same for every car of the type: worked out once on the shared
    // shape, ahead by crumpleReady)
    const from = geo.userData.sharedFrom;
    geo.userData.vkey = from && from.attributes.position.count === pos.count ? vertexGroups(from) : groupsOf(o, pos.count);
  }
  const vkey = geo.userData.vkey;
  // (each face's normal worked out once per blow, each vertex smoothed
  // once: stamps instead of a Set and of arrays per face)
  const nf = (pos.count / 3) | 0;
  if (CR.fst.length < nf) { CR.fst = new Int32Array(nf * 1.5); CR.fn = new Float32Array(nf * 4.5); }
  if (CR.vst.length < pos.count) CR.vst = new Int32Array(pos.count * 1.5);
  const stamp = ++CR.stamp, fst = CR.fst, FN = CR.fn, vst = CR.vst;
  for (let mi = 0; mi < moved.length; mi++) {
    const group = vkey[moved[mi]];
    for (let gi = 0; gi < group.length; gi++) {
      const v = group[gi];
      if (vst[v] === stamp) continue;
      vst[v] = stamp;
      const k = v * 3;
      let sx = 0, sy = 0, sz = 0;
      for (let wi = 0; wi < group.length; wi++) {
        const t = (group[wi] / 3) | 0, q = t * 3;
        if (fst[t] !== stamp) {
          fst[t] = stamp;
          const j = t * 9;
          const ux = a[j + 3] - a[j], uy = a[j + 4] - a[j + 1], uz = a[j + 5] - a[j + 2];
          const wx = a[j + 6] - a[j], wy = a[j + 7] - a[j + 1], wz = a[j + 8] - a[j + 2];
          const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
          const l = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
          FN[q] = cx / l; FN[q + 1] = cy / l; FN[q + 2] = cz / l;
        }
        const fx = FN[q], fy = FN[q + 1], fz = FN[q + 2];
        // Only faces on the same side of a crease as this vertex.
        if (fx * oN[k] + fy * oN[k + 1] + fz * oN[k + 2] < 0.5) continue;
        sx += fx; sy += fy; sz += fz;
      }
      const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (l > 1e-6) { n[k] = sx / l; n[k + 1] = sy / l; n[k + 2] = sz / l; }
    }
  }
  nor.needsUpdate = true;
  pos.needsUpdate = true;
  if (!geo.userData.grown) { geo.userData.grown = true; if (!geo.userData.sharedFrom) geo.boundingSphere.radius += maxD; }
}

const wheelCache = new Map();
// Lathe profile given as [radius, x] with x outwards (+x is the outer face
// of a right-hand wheel; left wheels are mirrored).
function lathe(points, seg) {
  let g = new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, -x)), seg);
  g.rotateZ(Math.PI / 2);
  g = g.toNonIndexed();
  g.deleteAttribute('uv');
  return g;
}
function wheelGeos(R, style = 0) {
  const key = R + ':' + style;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const w = R > 0.45 ? 0.3 : R > 0.36 ? 0.24 : 0.22, h = w / 2;
  const ri = R * (R > 0.45 ? 0.6 : 0.63);
  // Tyre: rounded sidewalls bulging a little past the rim, a shoulder.
  const tyre = lathe([
    [ri + 0.012, h - 0.03], [ri + 0.03, h + 0.003], [ri + (R - ri) * 0.5, h + 0.012], [R - 0.04, h + 0.002], [R - 0.012, h - 0.03], [R, h - 0.06],
    [R, -h + 0.06], [R - 0.012, -h + 0.03], [R - 0.04, -h - 0.002], [ri + (R - ri) * 0.5, -h - 0.012], [ri + 0.03, -h - 0.003], [ri + 0.012, -h + 0.03],
  ], 30);
  const xo = h - 0.03; // outer face of the rim
  const parts = [], dark = [];
  // Rim lip, a rounded ring at the outer face.
  const lip = new THREE.TorusGeometry(ri - 0.004, 0.014, 5, 30);
  lip.rotateY(Math.PI / 2);
  parts.push(placed(lip, xo - 0.006, 0, 0));
  // Inside the rim: the barrel (inner surface), a dark well closing the back,
  // the brake disc and its hat.
  dark.push(lathe([[ri - 0.012, xo - 0.01], [ri - 0.012, -h + 0.03]], 28));
  const well = new THREE.CircleGeometry(ri - 0.01, 24);
  well.rotateY(Math.PI / 2);
  dark.push(placed(well, -h + 0.035, 0, 0));
  dark.push(placed(new THREE.CylinderGeometry(ri * 0.8, ri * 0.8, 0.024, 28, 1), -0.015, 0, 0, 0, 0, Math.PI / 2));
  dark.push(placed(new THREE.CylinderGeometry(ri * 0.36, ri * 0.4, 0.05, 16, 1), 0.02, 0, 0, 0, 0, Math.PI / 2));
  const rh = ri * 0.27; // hub
  if (style === 2) {
    // Plastic trim: a dished disc with a raised ring, slots between ribs.
    parts.push(lathe([[0, xo + 0.012], [rh, xo + 0.01], [rh * 1.05, xo - 0.004], [ri * 0.62, xo - 0.012], [ri * 0.7, xo - 0.002], [ri * 0.78, xo - 0.012], [ri * 0.97, xo - 0.006], [ri, xo - 0.016]], 32));
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      parts.push(boxAt(0.012, ri * 0.22, 0.026, xo - 0.006, Math.cos(a) * ri * 0.5, Math.sin(a) * ri * 0.5, a, 0, 0));
    }
  } else {
    // Spokes, wider at the rim, set a little back from the lip at the rim
    // and proud of it at the hub (a dished wheel); then the hub, the centre
    // cap and five wheel nuts.
    const n = style === 0 ? 5 : 10;
    const w0 = style === 0 ? 0.026 : 0.011, w1 = style === 0 ? 0.042 : 0.017;
    const shape = new THREE.Shape([new THREE.Vector2(rh * 0.8, -w0), new THREE.Vector2(ri - 0.01, -w1), new THREE.Vector2(ri - 0.01, w1), new THREE.Vector2(rh * 0.8, w0)]);
    const sp = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 1, curveSegments: 2 });
    sp.deleteAttribute('uv');
    // Extruded along +z: turn it so the depth runs along x, tilt for the dish.
    sp.rotateY(-Math.PI / 2);
    sp.translate(0.011, 0, 0);
    {
      // Dish: the spoke stands out further at the hub (radius runs along z).
      const p = sp.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + xo - 0.012 - 0.015 * (p.getZ(i) - rh) / (ri - rh));
    }
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const g = sp.clone();
      g.rotateX(a);
      parts.push(g.index ? g.toNonIndexed() : g);
    }
    parts.push(placed(new THREE.CylinderGeometry(rh, rh * 1.05, 0.04, 20), xo + 0.0, 0, 0, 0, 0, Math.PI / 2));
    parts.push(placed(new THREE.CylinderGeometry(rh * 0.5, rh * 0.55, 0.012, 16), xo + 0.024, 0, 0, 0, 0, Math.PI / 2));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      parts.push(placed(new THREE.CylinderGeometry(0.009, 0.011, 0.016, 6), xo + 0.022, Math.cos(a) * rh * 0.72, Math.sin(a) * rh * 0.72, 0, 0, Math.PI / 2));
    }
  }
  // Caliper gripping the disc behind the axle, high up.
  const phi = 0.8, rc = ri * 0.74;
  const caliper = boxAt(0.036, ri * 0.3, ri * 0.55, 0.014, Math.cos(phi) * rc, -Math.sin(phi) * rc, -phi, 0, 0);
  const res = { tyre, rim: mergeGeometries(parts), brake: mergeGeometries(dark), caliper };
  wheelCache.set(key, res);
  return res;
}
