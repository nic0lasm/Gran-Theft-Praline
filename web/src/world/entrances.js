// The real addresses of the slice (streetPlates.json, from the Base Adresse
// Nationale and the Métropole's street axes, see tools/city/web_plates.py):
//   - each house number on its blue enamel plate: on the keystone of the
//     building's front door, or on the pier of the shop that bears it;
//   - the front door of each building between the shops ("porte d'allée"):
//     a recess cut in the ground-floor wall, stone reveals, a threshold, a
//     moulded surround with its keystone, and a painted wooden or glazed
//     door with its fanlight;
//   - the street-name plates at the corners, on the string course over the
//     shops.
// The stone goes with the shopfronts' frames; the doors and the plates are
// one atlas, one draw call.

import * as THREE from 'three';
import data from './streetPlates.json';
import { makeRng, hashString } from '../util.js';
import { Acc, box, face, frameOf, lin, makeCanvas, Shelf, fitFont, SANS, STONE } from './frontKit.js';

const DOOR_TOP = 3.5; // the opening, fanlight included
const RECESS = 0.35;
const NUM_Y = 2.75; // number plates beside the shops, centre height
const PLATE_H = 0.3, PLATE_Y = 4.33; // street plates on the string course
const ENAMEL = '#1d3d73';

// Spans already taken on a wall: fronts, and the game's own doors.
function spansOn(p, fronts, gameDoors) {
  const tx = p.nz, tz = -p.nx, out = [];
  for (const f of fronts) {
    if (f.nx * p.nx + f.nz * p.nz < 0.99 || Math.abs((f.x - p.x) * p.nx + (f.z - p.z) * p.nz) > 0.3) continue;
    const fu = (f.x - p.x) * tx + (f.z - p.z) * tz;
    out.push({ a: fu - f.w / 2, b: fu + f.w / 2, f });
  }
  for (const d of gameDoors) {
    if (Math.abs((d.x - p.x) * p.nx + (d.z - p.z) * p.nz) > 4) continue;
    const du = (d.x - p.x) * tx + (d.z - p.z) * tz;
    out.push({ a: du - 2.5, b: du + 2.5, f: null });
  }
  return out;
}

// Where each number, door and plate goes, given the fronts (with their
// piers, see buildFront) and the game's doors. Doors come back with their
// opening (`open`) for buildSliceGround to cut.
export function planEntrances(fronts, gameDoors) {
  const doors = [], numbers = [];
  for (const p of data.numbers) {
    const spans = [...spansOn(p, fronts, gameDoors), ...spansOn(p, doors, [])];
    const tx = p.nz, tz = -p.nx;
    const at = (u, y, d) => ({ x: p.x + tx * u, z: p.z + tz * u, nx: p.nx, nz: p.nz, y, d });
    const inside = spans.find((s) => s.a <= 0 && s.b >= 0);
    if (inside) {
      // A shop's number, on the nearer of its piers.
      const f = inside.f;
      if (!f || !f.pier) continue;
      const u = -inside.a < inside.b ? inside.a + f.pier / 2 : inside.b - f.pier / 2;
      if (numbers.some((o) => Math.hypot(o.x - (p.x + tx * u), o.z - (p.z + tz * u)) < 0.25)) continue;
      numbers.push({ ...at(u, NUM_Y, f.dFront + 0.012), n: p.n });
      continue;
    }
    // The free stretch of wall round the point.
    let lo = p.r0 + 0.35, hi = p.r1 - 0.35;
    for (const s of spans) {
      if (s.b <= 0) lo = Math.max(lo, s.b + 0.15);
      else hi = Math.min(hi, s.a - 0.15);
    }
    if (hi - lo >= 2.0) {
      const rng = makeRng(hashString(p.n + p.x.toFixed(1)));
      // A door for people (1.4 m) to a carriage door (2.4 m), as the wall allows.
      const dw = Math.min(2.4, hi - lo - 0.7, 1.4 + rng() * rng() * 1.0), half = dw / 2 + 0.3;
      const c = Math.max(lo + half, Math.min(hi - half, 0));
      const d = { ...at(c, 0, 0), w: dw + 0.6, dw, rng };
      d.open = { g0: -dw / 2, g1: dw / 2, top: DOOR_TOP, back: -RECESS };
      doors.push(d);
      numbers.push({ ...at(c, DOOR_TOP + 0.17, 0.106), n: p.n });
    } else if (hi - lo >= 0.3) {
      numbers.push({ ...at(Math.max(lo + 0.15, Math.min(hi - 0.15, 0)), NUM_Y, 0.012), n: p.n });
    }
  }
  // Street plates stand on the string course, over the shops and doors.
  return { doors, numbers, plates: data.plates };
}

// Geometry: the stone into `frames` (the shopfronts' stone), the rest here.
export function buildEntrances(world, plan, frames) {
  const sh = new Shelf(2048, 2048, 4);
  const g = sh.g;
  // Doors: eight designs, 128 x 280 px for the opening (dw x 3.5 m).
  const designs = [
    ['panels', '#23382c'], ['panels', '#4a1f1f'], ['panels', '#5a3a22'], ['glazed', '#1f2a3a'],
    ['glazed', '#1c1c1c'], ['glazed', '#5a3a22'], ['metal', '#2b2e31'], ['panels', '#3d4a52'],
  ].map(([kind, col]) => {
    const r = sh.take(128, 280);
    paintDoor(g, r, kind, col);
    return r;
  });
  // Number plates, one per text.
  const numRects = new Map();
  const numRect = (n) => {
    if (!numRects.has(n)) {
      const wide = n.length > 3 ? 72 : n.length > 2 ? 56 : 48;
      const r = sh.take(wide, 36);
      paintNumber(g, r, n);
      numRects.set(n, r);
    }
    return numRects.get(n);
  };
  const plateRects = new Map();
  const plateRect = (t) => {
    if (!plateRects.has(t)) plateRects.set(t, paintPlate(sh, t));
    return plateRects.get(t);
  };
  for (const n of plan.numbers) numRect(n.n);
  for (const p of plan.plates) plateRect(p.t);
  const H = Math.ceil(sh.used / 64) * 64;
  const atlas = makeCanvas(2048, H);
  atlas.getContext('2d').drawImage(sh.c, 0, 0);
  const uv = (r) => [r.x / 2048, 1 - (r.y + r.h) / H, (r.x + r.w) / 2048, 1 - r.y / H];

  const acc = new Acc();
  const stone = lin(STONE), light = lin('#e2dacb');
  for (const d of plan.doors) {
    const F = frameOf(d), h = d.dw / 2, top = DOOR_TOP, rng = d.rng;
    // Reveals, soffit, threshold.
    box(frames, F, -h - 0.3, -h, 0, top, -RECESS, 0, stone, 'ftb');
    box(frames, F, h, h + 0.3, 0, top, -RECESS, 0, stone, 'ftb');
    box(frames, F, -h, h, top, top + 0.3, -RECESS, 0, stone, 'flrt');
    box(frames, F, -h - 0.05, h + 0.05, 0, 0.1, -RECESS, 0.12, light, 'b');
    // Moulded surround and keystone.
    box(frames, F, -h - 0.28, -h, 0.1, top, 0, 0.06, light, 'b');
    box(frames, F, h, h + 0.28, 0.1, top, 0, 0.06, light, 'b');
    box(frames, F, -h - 0.32, h + 0.32, top, top + 0.34, 0, 0.08, light);
    box(frames, F, -0.13, 0.13, top - 0.06, top + 0.4, 0, 0.1, light);
    // The door itself, at the back of the recess.
    const r = designs[Math.floor(rng() * designs.length)];
    face(acc, F, -h, h, 0, top, -RECESS + 0.001, uv(r));
  }
  for (const n of plan.numbers) {
    const F = frameOf(n), r = numRects.get(n.n), w = (0.15 * r.w) / r.h;
    face(acc, F, -w / 2, w / 2, n.y - 0.075, n.y + 0.075, n.d, uv(r));
  }
  for (const p of plan.plates) {
    const r = plateRects.get(p.t), w = Math.min(1.4, (PLATE_H * r.w) / r.h);
    if (p.L < w + 0.6) continue;
    const s = 0.35 + w / 2, F = frameOf({ x: p.x + p.ix * s, z: p.z + p.iz * s, nx: p.nx, nz: p.nz });
    face(acc, F, -w / 2, w / 2, PLATE_Y - PLATE_H / 2, PLATE_Y + PLATE_H / 2, 0.175, uv(r));
  }
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0 });
  const mesh = new THREE.Mesh(acc.geometry(), mat);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'entrances';
  return mesh;
}

// ---- Painting --------------------------------------------------------------------
function shade(hex, k) {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `#${c.getHexString()}`;
}

// A door of the opening's full height: fanlight over two leaves.
function paintDoor(g, r, kind, col) {
  const { x, y, w, h } = r;
  const fan = Math.round(h * 0.19), leafY = y + fan, leafH = h - fan;
  // Fanlight: dark glass behind an iron grille, in a wooden or metal frame.
  g.fillStyle = kind === 'metal' ? '#2b2e31' : col; g.fillRect(x, y, w, fan);
  const gl = g.createLinearGradient(x, y, x, y + fan);
  gl.addColorStop(0, '#5d6a76'); gl.addColorStop(1, '#1b2128');
  g.fillStyle = gl; g.fillRect(x + 5, y + 5, w - 10, fan - 9);
  g.strokeStyle = '#151515'; g.lineWidth = 2;
  if (kind === 'metal') { for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + (w * k) / 4, y + 5); g.lineTo(x + (w * k) / 4, y + fan - 4); g.stroke(); } }
  else {
    // A sunburst of bars from the middle of the transom.
    for (let k = 0; k <= 8; k++) { const a = Math.PI * (k / 8); g.beginPath(); g.moveTo(x + w / 2, y + fan - 4); g.lineTo(x + w / 2 - Math.cos(a) * w * 0.5, y + fan - 4 - Math.sin(a) * (fan - 8)); g.stroke(); }
    g.beginPath(); g.arc(x + w / 2, y + fan - 4, fan * 0.35, Math.PI, 0); g.stroke();
  }
  g.fillStyle = shade(col, 0.6); g.fillRect(x, y + fan - 4, w, 4);
  // Leaves.
  const lw = w / 2;
  for (let i = 0; i < 2; i++) {
    const lx = x + i * lw;
    g.fillStyle = col; g.fillRect(lx, leafY, lw, leafH);
    const panel = (px, py, pw, ph) => {
      g.fillStyle = shade(col, 0.72); g.fillRect(px, py, pw, ph);
      g.fillStyle = shade(col, 1.25); g.fillRect(px + 3, py + 3, pw - 6, ph - 6);
      g.fillStyle = col; g.fillRect(px + 6, py + 6, pw - 12, ph - 12);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(px + 6, py + 6, pw - 12, 3);
    };
    if (kind === 'panels') {
      panel(lx + 8, leafY + 10, lw - 16, leafH * 0.42);
      panel(lx + 8, leafY + 18 + leafH * 0.42, lw - 16, leafH * 0.2);
      panel(lx + 8, leafY + 26 + leafH * 0.62, lw - 16, leafH * 0.3);
    } else {
      // Glazed upper half behind wrought iron, a panel below.
      const gy = leafY + 10, gh = leafH * 0.5;
      g.fillStyle = shade(col, 0.72); g.fillRect(lx + 7, gy - 1, lw - 14, gh + 2);
      const gg = g.createLinearGradient(lx, gy, lx + lw, gy + gh);
      gg.addColorStop(0, '#59646f'); gg.addColorStop(1, '#151a20');
      g.fillStyle = gg; g.fillRect(lx + 9, gy + 1, lw - 18, gh - 2);
      g.strokeStyle = kind === 'metal' ? '#3a3e42' : '#121212'; g.lineWidth = 1.5;
      if (kind === 'metal') { g.strokeRect(lx + 9, gy + 1, lw - 18, gh - 2); }
      else {
        for (let k = lx + 14; k < lx + lw - 10; k += 9) { g.beginPath(); g.moveTo(k, gy + 2); g.lineTo(k, gy + gh - 2); g.stroke(); }
        for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(lx + lw / 2, gy + gh * (0.25 + k * 0.25), 7, 0, Math.PI * 2); g.stroke(); }
      }
      if (kind === 'metal') { g.fillStyle = gg; g.fillRect(lx + 9, gy + gh + 8, lw - 18, leafH - gh - 28); }
      else panel(lx + 8, gy + gh + 8, lw - 16, leafH - gh - 28);
    }
    // Kick plate shadow, the meeting rail.
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(lx, leafY + leafH - 6, lw, 6);
  }
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x + lw - 1, leafY, 2, leafH);
  // Knob, digicode by the frame.
  g.fillStyle = '#c9a35a'; g.beginPath(); g.arc(x + lw + 6, leafY + leafH * 0.5, 3, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9aa0a4'; g.fillRect(x + w - 14, leafY + leafH * 0.45, 9, 14);
  g.fillStyle = '#2a2e31'; g.fillRect(x + w - 12, leafY + leafH * 0.45 + 2, 5, 9);
  // Frame edges in shadow (the recess).
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, y, w, 3); g.fillRect(x, y, 3, h); g.fillRect(x + w - 3, y, 3, h);
}

// Blue enamel, a white border, white figures.
function enamel(g, r, round = 5) {
  g.fillStyle = '#f4f4f0';
  g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, round); g.fill();
  g.fillStyle = ENAMEL;
  g.beginPath(); g.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, round - 1); g.fill();
  g.strokeStyle = '#f4f4f0'; g.lineWidth = 1.2;
  g.beginPath(); g.roundRect(r.x + 4.5, r.y + 4.5, r.w - 9, r.h - 9, round - 2); g.stroke();
}

function paintNumber(g, r, n) {
  enamel(g, r, 5);
  const [num, suf] = n.split(' ');
  g.fillStyle = '#f7f7f2'; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.font = `bold 22px ${SANS}`;
  const nw = g.measureText(num).width;
  if (suf) {
    g.font = `bold 11px ${SANS}`;
    const sw = g.measureText(suf).width;
    g.font = `bold 22px ${SANS}`;
    g.fillText(num, r.x + r.w / 2 - sw / 2 - 1, r.y + r.h / 2 + 1);
    g.font = `bold 11px ${SANS}`; g.textAlign = 'left';
    g.fillText(suf, r.x + r.w / 2 + nw / 2 - sw / 2 + 1, r.y + r.h / 2 + 4);
  } else g.fillText(num, r.x + r.w / 2, r.y + r.h / 2 + 1);
}

// "RUE" over "DE LA RÉPUBLIQUE": the kind of street small, the name big.
const KINDS = ['Petit Passage', 'Passage', 'Rue', 'Place', 'Quai', 'Impasse', 'Pont', 'Cours', 'Montée', 'Avenue', 'Boulevard', 'Square'];
function paintPlate(sh, t) {
  const g = sh.g;
  const kind = KINDS.find((k) => t.startsWith(k + ' '));
  const name = (kind ? t.slice(kind.length + 1) : t).toUpperCase(), top = kind ? kind.toUpperCase() : '';
  const H = 48, tplName = `bold #px ${SANS}`;
  const size = fitFont(g, name, 420, tplName, 19, 12);
  const w = Math.ceil(Math.max(g.measureText(name).width, 40) + 26);
  const r = sh.take(w, H);
  enamel(g, r, 6);
  g.fillStyle = '#f7f7f2'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (top) {
    g.font = `bold 10px ${SANS}`; g.fillText(top, r.x + w / 2, r.y + 14);
    g.font = tplName.replace('#', size); g.fillText(name, r.x + w / 2, r.y + 31);
  } else { g.font = tplName.replace('#', size); g.fillText(name, r.x + w / 2, r.y + H / 2 + 1); }
  return r;
}
