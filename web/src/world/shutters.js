// Roller shutters of the real shops of rue de la République (realShops.js),
// down when the shop is shut. Each front keeps its OpenStreetMap opening
// hours (osmShops.json, "h"), or its trade's usual ones (openingHours.js);
// from the evening's last closing to the morning's first opening, on the
// day off, its shutter is down.
//   - Galvanised slats, tagged, in the reveal of a stone front, or painted
//     slats (black, green, burgundy, white…) on some;
//   - on a wooden front, slats painted the front's colour, in front of the
//     glazing between the pilasters;
//   - the brands and the jewellers, perfumers, opticians: a micro-perforated
//     grille behind the glass, the shop's lights seen through it at night.
// The rails stay on the front (realShops' frames). One mesh for all the
// shutters, whose index lists those that are down: one draw call while any
// is, none when all are up. The awnings are rolled up the same way.

import * as THREE from 'three';
import { makeRng, hashString } from '../util.js';
import { box, face, lin } from './frontKit.js';
import { parseHours, usualHours, isTrading } from './openingHours.js';

// Atlas: four rows 512 px tall, each 3.4 m of shutter (bottom bar at the
// row's foot), 8 m across (repeats along the front): galvanised slats
// tagged, galvanised slats clean (a tag or two painted over), slats to
// paint, the grille.
const W = 1024, H = 2048, ROW = 512, ROW_M = 3.4, TILE_M = 8, PERIOD = 15;
const PX_M = ROW / ROW_M;
const TAGGED = 0, GALV = 1, PAINT = 2, GRILLE = 3;
// Texels of the plain rows (linear), to tint them to a paint colour.
const BASE = { [PAINT]: 0.69, [GRILLE]: 0.58 };
const UPMARKET = new Set(['jewels', 'perfume', 'glasses', 'phones']);
const PAINTS = ['#2b2f33', '#2b2f33', '#1f3a2c', '#4a1f22', '#c4c0b6', '#1d2a3a'];

// Height in metres of the profile at pixel row y of a row (y from its top).
function profile(row, y) {
  const fromFoot = ROW - y;
  if (fromFoot < 14) return 0.012 * Math.min(1, (14 - fromFoot) / 2 + 0.2) * (fromFoot < 1 ? 0.5 : 1); // bottom bar
  const t = (((ROW - 14 - y) % PERIOD) + PERIOD) % PERIOD / PERIOD; // 0 at a slat's foot
  if (t > 0.87) return 0; // the joint
  if (row === GRILLE) return 0.004 * Math.min(1, t / 0.08, (0.87 - t) / 0.08);
  return 0.009 * Math.pow(Math.sin((Math.PI * t) / 0.87), 0.6);
}

const TAGS = ['KOZE', 'ZEK', 'OUPS', 'TKV', 'RAKE', 'LYNX', 'SAKE', 'PRK', 'DOZE', 'MIKO', 'KAOS', 'ZORA', 'EKO', 'NERF', 'SKOR', 'VIBE', 'FAKIR', 'MOSK'];

// A tag (or a throw-up: bubble letters, filled and outlined) w pixels wide
// with its baseline at y; each draw with the same seed paints the same one.
function paintTag(g, seed, x, y, w, blackOnly) {
  const rng = makeRng(seed);
  const word = rng.pick(TAGS);
  const throwup = !blackOnly && rng() < 0.35;
  const size = Math.min(110, Math.round(w / (word.length * 0.62)));
  g.save();
  g.translate(x, y);
  g.rotate((rng() - 0.5) * 0.25);
  g.transform(1, 0, -0.25 - rng() * 0.25, 1, 0, 0);
  g.font = `${throwup ? 'bold' : 'italic'} ${size}px ${throwup ? "'Arial Black', Impact, sans-serif" : "'Brush Script MT', 'Comic Sans MS', cursive"}`;
  g.lineJoin = 'round';
  if (throwup) {
    g.lineWidth = Math.max(4, size * 0.16);
    g.strokeStyle = '#141414';
    g.strokeText(word, 0, 0);
    g.fillStyle = rng.pick(['#d9dadb', '#d9dadb', '#e5e1d0', '#e94b8a', '#ffd23f', '#6fd3e8']);
    g.fillText(word, 0, 0);
  } else {
    g.lineWidth = Math.max(2, size * 0.08);
    const ink = rng.pick(['#111111', '#111111', '#111111', '#2342a8', '#b3202a', '#f2f2f2', '#3a8a3a']);
    g.strokeStyle = g.fillStyle = blackOnly ? '#111111' : ink;
    g.strokeText(word, 0, 0);
    // Drips under the letters.
    for (let i = 0; i < 3 + rng() * 5; i++) g.fillRect(rng() * w * 0.9, size * 0.05, 2, 6 + rng() * size * 0.5);
  }
  g.restore();
}

function makeAtlas() {
  const rng = makeRng(hashString('rideaux'));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (const row of [TAGGED, GALV, PAINT, GRILLE]) {
    const y0 = row * ROW, galv = row === TAGGED || row === GALV;
    g.fillStyle = galv ? '#a9adb0' : row === PAINT ? '#d8d8d8' : '#c8c8c8';
    g.fillRect(0, y0, W, ROW);
    // Zinc spangle: soft blotches of lighter and darker metal.
    if (galv) {
      for (let i = 0; i < 2600; i++) {
        const v = 150 + rng() * 40;
        g.fillStyle = `rgba(${v},${v + 3},${v + 6},0.18)`;
        g.beginPath();
        g.ellipse(rng() * W, y0 + rng() * ROW, 2 + rng() * 10, 1 + rng() * 5, rng() * 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Tags (the city paints over them in a grey that never quite matches):
    // on the tagged row, mostly over half the tile, so that fronts differ;
    // a few black ones on the painted slats.
    const tile = (fn) => { for (const dx of [0, -W, W]) fn(dx); };
    if (galv) {
      for (let i = 0; i < (row === TAGGED ? 5 : 3); i++) {
        const w = 90 + rng() * 260, h = 40 + rng() * 140, x = rng() * W, y = y0 + 40 + rng() * (ROW - 100 - h), v = 140 + rng() * 50;
        tile((dx) => { g.fillStyle = `rgba(${v},${v + 2},${v + 4},0.75)`; g.fillRect(x + dx, y, w, h); });
      }
    }
    const nTags = row === TAGGED ? 7 : row === PAINT ? 3 : 0;
    for (let i = 0; i < nTags; i++) {
      const w = row === TAGGED ? 80 + rng() * 200 : 60 + rng() * 120;
      const x = row === TAGGED && i < 5 ? rng() * W * 0.5 : rng() * W, y = y0 + 150 + rng() * (ROW - 220);
      g.globalAlpha = 0.8 + rng() * 0.15;
      tile((dx) => paintTag(g, hashString(`tag${row}-${i}`), x + dx, y, w, row === PAINT));
      g.globalAlpha = 1;
    }
    // Slats: the joint in shadow, the lip above it catching the sky.
    for (let y = 0; y < ROW - 14; y++) {
      const t = (((ROW - 14 - y) % PERIOD) + PERIOD) % PERIOD / PERIOD;
      let k = 0;
      if (t > 0.87) k = -0.42;
      else if (t > 0.8) k = 0.1;
      else if (t < 0.12) k = -0.12;
      else if (row === GRILLE && t > 0.2 && t < 0.72) k = -0.38; // the perforated band
      if (k) { g.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(10,10,12,${-k})`; g.fillRect(0, y0 + y, W, 1); }
    }
    if (row === GRILLE) {
      // Hint of the holes: a fine dot grid over the bands.
      g.fillStyle = 'rgba(0,0,0,0.25)';
      for (let y = 0; y < ROW - 14; y++) {
        const t = (((ROW - 14 - y) % PERIOD) + PERIOD) % PERIOD / PERIOD;
        if (t > 0.2 && t < 0.72 && y % 2 === 0) for (let x = y % 4 ? 1 : 0; x < W; x += 2) g.fillRect(x, y0 + y, 1, 1);
      }
    }
    // Bottom bar.
    g.fillStyle = galv ? 'rgba(40,42,44,0.25)' : 'rgba(20,20,20,0.12)';
    g.fillRect(0, y0 + ROW - 14, W, 14);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, y0 + ROW - 14, W, 1);
    // Grime, over the tags too: darker towards the pavement, runs down from
    // the joints, smudges.
    const grime = galv ? 1 : 0.5;
    const gr = g.createLinearGradient(0, y0 + ROW - 110, 0, y0 + ROW);
    gr.addColorStop(0, 'rgba(60,50,40,0)');
    gr.addColorStop(1, `rgba(60,50,40,${0.45 * grime})`);
    g.fillStyle = gr;
    g.fillRect(0, y0 + ROW - 110, W, 110);
    for (let i = 0; i < 160 * grime; i++) {
      const x = rng() * W, yy = y0 + 20 + rng() * (ROW - 60), len = 20 + rng() * 140;
      const st = g.createLinearGradient(0, yy, 0, yy + len);
      const col = rng() < 0.3 ? '110,70,40' : '50,48,45';
      st.addColorStop(0, `rgba(${col},${0.12 + rng() * 0.15})`);
      st.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = st;
      g.fillRect(x, yy, 1 + rng() * 3, len);
    }
    for (let i = 0; i < 40 * grime; i++) {
      g.fillStyle = `rgba(40,38,35,${0.05 + rng() * 0.08})`;
      g.beginPath();
      g.ellipse(rng() * W, y0 + rng() * ROW, 10 + rng() * 60, 6 + rng() * 30, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Normal map, from the slats' profile (the slats run along u: a narrow
  // canvas is enough), the glow through the grille's holes, roughness and
  // metalness.
  const n = document.createElement('canvas');
  n.width = 64; n.height = H;
  const ng = n.getContext('2d'), nd = ng.createImageData(64, H);
  const e = document.createElement('canvas');
  e.width = 64; e.height = H;
  const eg = e.getContext('2d'), ed = eg.createImageData(64, H);
  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / ROW), yy = y % ROW;
    const d = (profile(row, Math.max(0, yy - 1)) - profile(row, Math.min(ROW - 1, yy + 1))) * PX_M / 2; // rise per metre going up
    const len = Math.hypot(d, 1), ny = -d / len, nz = 1 / len;
    const t = (((ROW - 14 - yy) % PERIOD) + PERIOD) % PERIOD / PERIOD;
    const glow = row === GRILLE && yy < ROW - 14 && t > 0.2 && t < 0.72 ? 1 : 0;
    for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      nd.data[i] = 128; nd.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255); nd.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255); nd.data[i + 3] = 255;
      ed.data[i] = 255 * glow; ed.data[i + 1] = 214 * glow; ed.data[i + 2] = 160 * glow; ed.data[i + 3] = 255;
    }
  }
  ng.putImageData(nd, 0, 0);
  eg.putImageData(ed, 0, 0);
  // Roughness (green) and metalness (blue): bare zinc, paint, the grille.
  const r = document.createElement('canvas');
  r.width = 4; r.height = H;
  const rg = r.getContext('2d'), rd = rg.createImageData(4, H);
  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / ROW), yy = y % ROW;
    const t = (((ROW - 14 - yy) % PERIOD) + PERIOD) % PERIOD / PERIOD;
    const [ro, me] = row === PAINT ? [0.62, 0.05] : row === GRILLE ? [0.5, 0.2] : [0.45, 0.6];
    for (let x = 0; x < 4; x++) {
      const i = (y * 4 + x) * 4;
      rd.data[i] = 0; rd.data[i + 1] = Math.round(Math.min(1, ro + (t > 0.87 ? 0.2 : 0)) * 255); rd.data[i + 2] = Math.round(me * 255); rd.data[i + 3] = 255;
    }
  }
  rg.putImageData(rd, 0, 0);
  const tex = (cv, srgb) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(c, true), normal: tex(n, false), glow: tex(e, true), rm: tex(r, false) };
}

// v of a height h (metres above the shutter's foot) on a row of the atlas
// (canvas textures are flipped: v = 1 - y / H).
const vOf = (row, h) => 1 - (row * ROW + ROW - h * PX_M) / H;

// The shutter of a front, its rails on the front's frames. `o`: where the
// glazing runs (g0, g1), its top and sill, the glass's depth, the front's
// style and colour, from buildFront.
export function addShutter(acc, frames, F, f, o) {
  const rng = makeRng(hashString('rideau' + f.n + f.x.toFixed(1)));
  const { g0, g1, top, sill, dGlass, wood, wc } = o;
  const grille = !wood && (f.b || UPMARKET.has(f.g)) && rng() < 0.85;
  const row = grille ? GRILLE : wood || rng() < 0.4 ? PAINT : rng() < 0.35 ? TAGGED : GALV;
  const d = wood ? 0.152 : grille ? dGlass - 0.05 : -0.06;
  const v0 = wood ? 0 : sill, v1 = grille ? top - 0.02 : top;
  let tint;
  if (row === GALV || row === TAGGED) tint = [1, 1, 1].map(() => 0.92 + rng() * 0.1);
  else {
    const col = wood ? wc : lin(rng.pick(grille ? ['#c4c0b6', '#2b2f33', '#2b2f33'] : PAINTS));
    tint = col.map((v) => Math.min(1.6, v / BASE[row]));
  }
  // Rails.
  const railC = wood ? wc : lin('#55585b');
  const rd0 = wood ? 0.13 : grille ? dGlass - 0.08 : -0.11, rd1 = wood ? 0.175 : grille ? dGlass - 0.01 : -0.02;
  for (const [a, b] of [[g0, g0 + 0.045], [g1 - 0.045, g1]]) box(frames, F, a, b, v0, v1, rd0, rd1, railC, 'bt');
  // Panels no wider than 3.6 m, posts between them, a lock at each foot.
  const start = acc.p.length / 3;
  const n = Math.max(1, Math.ceil((g1 - g0) / 3.6)), off = rng() * TILE_M;
  const bar = [0.5 / TILE_M, vOf(row, 0.03), 0.6 / TILE_M, vOf(row, 0.06)];
  for (let i = 0; i < n; i++) {
    const a = g0 + ((g1 - g0) * i) / n, b = g0 + ((g1 - g0) * (i + 1)) / n;
    face(acc, F, a, b, v0, v1, d, [(off + a) / TILE_M, vOf(row, 0), (off + b) / TILE_M, vOf(row, v1 - v0)], tint);
    if (grille) continue;
    if (i > 0) box(acc, F, a - 0.035, a + 0.035, v0, v1, d, d + 0.05, tint.map((v) => v * 0.6), 'bt', bar);
    const m = (a + b) / 2;
    box(acc, F, m - 0.05, m + 0.05, v0 + 0.015, v0 + 0.075, d, d + 0.03, [0.05, 0.05, 0.05], 'b', bar);
  }
  f.shut = [start, acc.p.length / 3];
}

// The meshes of the fronts' shutters (the `acc` addShutter filled) and of
// their awnings (`awnAcc`, realShops' frame material), and update(hour,
// weekday): their indices rewritten each five minutes of game time, the
// shutters of the shops shut, the awnings of those open.
export function buildShutters(world, fronts, acc, awnAcc, awnMat) {
  const toggled = (a, mat, name) => {
    const total = a.p.length / 3, geo = a.geometry();
    const index = new THREE.BufferAttribute(total > 65535 ? new Uint32Array(total) : new Uint16Array(total), 1);
    index.setUsage(THREE.DynamicDrawUsage);
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = name === 'awnings'; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    return mesh;
  };
  const tex = makeAtlas();
  const mat = new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normal, emissiveMap: tex.glow, emissive: 0xffffff, emissiveIntensity: 0,
    roughnessMap: tex.rm, metalnessMap: tex.rm, vertexColors: true, roughness: 1, metalness: 1,
  });
  // The shop's lights through the grille: faint by day, plain at night.
  mat.userData.nightK = 0.55; mat.userData.dayGlow = 0.06;
  world.nightMaterials.push(mat);
  const mesh = toggled(acc, mat, 'shutters'), awnings = toggled(awnAcc, awnMat, 'awnings');
  const list = fronts.filter((f) => f.shut).map((f) => ({ f, week: parseHours(f.h) || usualHours(f.g) }));
  const fill = (m, ranges) => {
    const index = m.geometry.index;
    let n = 0;
    for (const [a, b] of ranges) for (let v = a; v < b; v++) index.array[n++] = v;
    index.needsUpdate = true;
    index.clearUpdateRanges();
    index.addUpdateRange(0, Math.max(1, n));
    m.geometry.setDrawRange(0, n);
    m.visible = n > 0;
  };
  let key = -1;
  return {
    mesh,
    awnings,
    fronts: list,
    down: 0, // fronts shut
    dirty: false, // (an awning wound fully in or just coming out: the index again)
    update(hour, wd) {
      const k = wd * 1000 + Math.floor(hour * 12);
      if (k === key && !this.dirty) return;
      key = k;
      const shut = [], out = [];
      let changed = !this.filled || this.dirty;
      this.dirty = false;
      for (const s of list) {
        const down = !isTrading(s.week, wd, hour);
        if (down !== s.down) changed = true;
        s.down = down;
        // (awning rolled up, by the hour or the wind: no shelter under it)
        s.f.closed = s.down || !!s.f.awnIn;
        if (s.down) shut.push(s.f.shut);
        // (out while open; once the wind's system runs, while not quite in:
        // it winds them out and in, systems/hanging.js)
        if (s.f.awn && (s.f.awnExt === undefined ? !s.down : s.f.awnExt > 0)) out.push(s.f.awn);
      }
      // (same shops shut as five minutes ago: nothing to upload again)
      if (!changed) return;
      this.filled = true;
      fill(mesh, shut);
      fill(awnings, out);
      this.down = shut.length;
    },
  };
}
