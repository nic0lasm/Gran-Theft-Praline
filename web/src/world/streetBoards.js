// Pavement boards ("stop-trottoirs") in front of the open shops of the
// slice: chalk menus at the cafés, the restaurants and the food shops,
// printed boards at some of the others ("Soldes", "Nouvelle collection",
// "Entrée libre"). Out while the shop trades and taken in at closing, as
// the terraces are, each blocking its metre of pavement while out. One mesh
// whose index is rewritten (as shutters.js does), one atlas.

import * as THREE from 'three';
import { T } from './grid.js';
import { makeCanvas, lin, SANS, SERIF } from './frontKit.js';
import { parseHours, usualHours, isTrading } from './openingHours.js';
import { makeRng, hashString } from '../util.js';

const BOARD_P = { bouchon: 0.75, cafe: 0.6, fastfood: 0.55, bread: 0.6, cheese: 0.55, chocolate: 0.45, wine: 0.5, grocery: 0.35, salon: 0.35, flowers: 0.5, books: 0.45, deco: 0.15, clothes: 0.1, shoes: 0.12, glasses: 0.15, phones: 0.25 };
const TW = 256, TH = 372; // a face: 0.56 x 0.81 m
const MENUS = [
  ['Menu du jour', 'Entrée + Plat', 'ou Plat + Dessert', '18,50 €', '', 'Quenelle de brochet', 'Tablier de sapeur', 'Tarte aux pralines'],
  ['Formule midi', 'Plat du jour', '+ café', '14,90 €', '', 'Salade lyonnaise', 'Andouillette', 'Saint-Marcellin'],
  ['Happy hour', '18h - 20h', '', 'Pinte 5 €', 'Verre de vin 4 €', 'Planche mixte 12 €', '', 'Bienvenue !'],
  ['Aujourd\'hui', 'Pain au levain', 'Tarte aux pralines', 'Brioche praline', 'Croissant 1,20 €', '', 'Bonne journée !', ''],
];

// The atlas: four chalkboards, four printed boards, a plain white patch.
function boardAtlas() {
  const c = makeCanvas(TW * 4, TH * 2 + 32), g = c.getContext('2d'), rng = makeRng(808);
  const chalk = (x, y, lines, accent) => {
    g.fillStyle = '#1d211f'; g.fillRect(x, y, TW, TH);
    for (let k = 0; k < 40; k++) { // wiped chalk
      const r = 20 + rng() * 60, cx = x + rng() * TW, cy = y + rng() * TH, gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, `rgba(220,225,220,${0.03 + rng() * 0.04})`); gr.addColorStop(1, 'rgba(220,225,220,0)');
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((t, i) => {
      if (!t) return;
      const head = i === 0, price = /€/.test(t);
      g.font = head ? `italic bold 38px ${SERIF}` : `italic ${price ? 'bold 28' : '24'}px ${SERIF}`;
      g.fillStyle = head ? accent : price ? '#f2e6a0' : '#ecefea';
      const yy = y + 46 + i * 40 + (head ? 0 : 8);
      g.save(); g.translate(x + TW / 2, yy); g.rotate((rng() - 0.5) * 0.04);
      g.globalAlpha = 0.92; g.fillText(t, 0, 0); g.restore();
    });
    g.strokeStyle = 'rgba(236,239,234,0.6)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + 50, y + 74); g.lineTo(x + TW - 50, y + 74); g.stroke();
  };
  const printed = (x, y, bg, fg, lines, sizes) => {
    g.fillStyle = bg; g.fillRect(x, y, TW, TH);
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(x + 12, y + 12, TW - 24, TH - 24);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let yy = y + TH / 2 - ((lines.length - 1) * 46) / 2;
    lines.forEach((t, i) => { g.font = `bold ${sizes[i]}px ${SANS}`; g.fillText(t, x + TW / 2, yy); yy += 46 + (sizes[i] > 40 ? 14 : 0); });
  };
  const accents = ['#f2b3a8', '#a8d8f2', '#f2d27a', '#b8f2a8'];
  MENUS.forEach((m, i) => chalk(i * TW, 0, m, accents[i]));
  printed(0, TH, '#c8102e', '#ffffff', ['SOLDES', '-30 %', 'sur une sélection'], [52, 60, 20]);
  printed(TW, TH, '#f4f1ea', '#1b1b1b', ['NOUVELLE', 'COLLECTION', 'Hiver'], [34, 34, 26]);
  printed(TW * 2, TH, '#1f2a44', '#f4efe6', ['Entrée', 'libre', 'Bienvenue'], [40, 40, 24]);
  chalk(TW * 3, TH, ['Ouvert', '', 'Entrez,', 'c\'est ouvert !', '', '', '', ''], '#f2d27a');
  g.fillStyle = '#ffffff'; g.fillRect(0, TH * 2 + 4, 24, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, W: c.width, H: c.height };
}

// The sales in France: from the second Wednesday of January and the last
// one of June, four weeks (near enough).
function onSale(d) {
  const m = d.getMonth(), day = d.getDate();
  return (m === 0 && day >= 8) || (m === 1 && day <= 4) || (m === 5 && day >= 24) || (m === 6 && day <= 21);
}

// The boards in front of the fronts, avoiding the terraces, trees, lamps,
// doors and one another, on pavements wide enough to keep a way past.
function plan(world, fronts, terraces) {
  const g = world.grid, out = [];
  const walk = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  const near = (list, x, z, r) => (list || []).some((o) => Math.hypot(o.x - x, o.z - z) < r);
  const tables = terraces.flatMap((t) => t.tables), doors = world.entranceDoors || [];
  for (const f of fronts) {
    if (f.own || f.k === 'hotel' || !f.open) continue;
    const rng = makeRng(hashString('chevalet' + f.n + f.x.toFixed(1)));
    if (rng() > (BOARD_P[f.g] ?? 0.05)) continue;
    const tx = f.nz, tz = -f.nx;
    const P = (u, d) => [f.x + tx * u + f.nx * d, f.z + tz * u + f.nz * d];
    // Beside the door, 1.2 to 1.6 m out; on a pavement at least 2.6 m wide.
    const side = rng() < 0.5 ? -1 : 1, d = 1.2 + rng() * 0.4;
    let spot = null;
    for (const s of [side, -side]) {
      const u = Math.max(-f.w / 2 + 0.4, Math.min(f.w / 2 - 0.4, f.e + s * (0.95 + rng() * 0.5)));
      const [x, z] = P(u, d);
      let reach = 0;
      for (let k = 0.5; k <= 6; k += 0.5) { const [a, b] = P(u, k); if (!walk(a, b)) break; reach = k; }
      if (reach < 2.6 || !walk(x, z) || near(tables, x, z, 1.4) || near(world.trees, x, z, 1.2) || near(world.lamps, x, z, 1.0) || near(doors, x, z, 1.5) || near(out, x, z, 2.5)) continue;
      spot = { x, z, u };
      break;
    }
    if (!spot) continue;
    const food = ['bouchon', 'cafe', 'fastfood'].includes(f.g);
    // The fashion shops say "Soldes" during the sales, their new collection
    // the rest of the year.
    const fashion = ['clothes', 'shoes'].includes(f.g);
    const tile = food ? (f.g === 'cafe' && rng() < 0.4 ? 2 : rng() < 0.5 ? 0 : 1)
      : ['bread', 'chocolate'].includes(f.g) ? (rng() < 0.7 ? 3 : 7)
      : fashion ? 5 : rng() < 0.6 ? 6 : 7;
    out.push({ f, x: spot.x, z: spot.z, tx, tz, nx: f.nx, nz: f.nz, tiles: fashion ? [tile, 4] : [tile], frame: lin(rng.pick(['#2b2b2b', '#6b4a2e', '#1f2a44', '#8a6a46'])), week: parseHours(f.h) || usualHours(f.g) });
  }
  return out;
}

export function buildStreetBoards(world, fronts, terraces) {
  const boards = plan(world, fronts, terraces);
  const { tex, W, H } = boardAtlas();
  const pos = [], nor = [], uv = [], col = [];
  const white = [12 / W, 1 - (TH * 2 + 16) / H];
  const push = (q, n, uvs, c) => {
    // Wound to face along n.
    const e1 = q[1].map((v, i) => v - q[0][i]), e2 = q[2].map((v, i) => v - q[0][i]);
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const order = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) { pos.push(...q[i]); nor.push(...n); uv.push(...uvs[i]); col.push(...c); }
  };
  const H0 = 0.95, SPREAD = 0.24, HW = 0.3;
  const board = (b, tile) => {
    const start = pos.length / 3;
    const tu = (tile % 4) * TW, tv = Math.floor(tile / 4) * TH;
    const r = [(tu + 3) / W, 1 - (tv + TH - 3) / H, (tu + TW - 3) / W, 1 - (tv + 3) / H];
    // Local frame: a along the wall (the boards face both ways along the
    // pavement), up, c out from the wall.
    const L = (a, y, c) => [b.x + b.tx * a + b.nx * c, y, b.z + b.tz * a + b.nz * c];
    for (const s of [-1, 1]) {
      const len = Math.hypot(SPREAD, H0), n = [b.tx * s * H0 / len, SPREAD / len, b.tz * s * H0 / len];
      const at = (t, c, off) => L(s * SPREAD * (1 - t) + (s * off * H0) / len, H0 * t + (off * SPREAD) / len, c);
      // The board and its frame, then the face set in it.
      push([at(0, -HW, 0), at(0, HW, 0), at(1, HW, 0), at(1, -HW, 0)], n, [white, white, white, white], b.frame);
      const i0 = 0.04, i1 = 0.95, c0 = -HW + 0.035, c1 = HW - 0.035, o = 0.008;
      // Read the right way round from its own side (c runs to the reader's
      // left on the +a side, to the right on the other).
      const uvq = s > 0 ? [[r[2], r[1]], [r[0], r[1]], [r[0], r[3]], [r[2], r[3]]] : [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
      push([at(i0, c0, o), at(i0, c1, o), at(i1, c1, o), at(i1, c0, o)], n, uvq, [1, 1, 1]);
    }
    return [start, pos.length / 3];
  };
  for (const b of boards) b.ranges = b.tiles.map((t) => board(b, t));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const total = pos.length / 3;
  const index = new THREE.BufferAttribute(total > 65535 ? new Uint32Array(Math.max(1, total)) : new Uint16Array(Math.max(1, total)), 1);
  index.setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(index);
  geo.setDrawRange(0, 0);
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.8, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'streetBoards';
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  const g = world.grid;
  let key = -1;
  return {
    mesh,
    boards,
    out: 0,
    update(hour, wd) {
      const k = wd * 1000 + Math.floor(hour * 12) + (world.sky && onSale(world.sky.date) ? 1e6 : 0);
      if (k === key) return;
      key = k;
      let n = 0;
      this.out = 0;
      const sales = world.sky && onSale(world.sky.date) ? 1 : 0;
      for (const b of boards) {
        const open = isTrading(b.week, wd, hour), ix = g.ix(b.x), iz = g.iz(b.z), ty = g.typeI(ix, iz);
        if (open) {
          this.out++;
          const r = b.ranges[Math.min(sales, b.ranges.length - 1)];
          for (let v = r[0]; v < r[1]; v++) index.array[n++] = v;
          if (ty === T.OPEN || ty === T.PLAZA) { b.under = ty; g.set(ix, iz, T.OBST); }
        } else if (b.under !== undefined && ty === T.OBST) { g.set(ix, iz, b.under); b.under = undefined; }
      }
      index.needsUpdate = true;
      index.clearUpdateRanges();
      index.addUpdateRange(0, Math.max(1, n));
      geo.setDrawRange(0, n);
      mesh.visible = n > 0;
    },
  };
}
