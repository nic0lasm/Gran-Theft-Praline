// Ground floors of the street. The photomesh is sharp from the first floor
// up but melted at street level (the aerial photos see little of it), so the
// street layer cuts it up to the first-floor cornice and these ground floors
// take its place: stone bays with real depth along the building footprints
// (Métropole roof survey), and in them the real shops at their entrances (OpenStreetMap), with
// their names on the fascia; carriage doors, shutters and windows elsewhere.

import * as THREE from 'three/webgpu';
import { texture, uv, vec2, vec3, float, positionWorld, mix } from 'three/tsl';
import { makeRng } from '../../web/src/util.js';
import { BRANDS } from '../../web/src/world/brands.js';

import osmUrl from '../../assets/geo/lyon-reel/bellecour/osm.json?url';

const TEX = new URL(`${import.meta.env.BASE_URL}textures/facade/`, location.href).href;

// Height of the ground floor up to the first-floor cornice (m), above the
// highest ground along the bay: the cut of the photomesh stops just above.
export const GROUND_FLOOR = 4.6;
const BAY = 3.3; // usual width of a bay of the Presqu'île
const DEPTH = 0.24; // depth of the openings in the stone
const BUILDING = 3;
const OPEN = new Set([1, 2, 5, 6, 7, 9, 12, 13, 14, 15, 16, 17]);

// What does not show as a shop on the street.
const NOT_SHOPS = new Set(['ferry_terminal', 'parcel_locker', 'school', 'place_of_worship', 'college', 'kindergarten',
  'social_facility', 'luggage_locker', 'kiosk', 'vending_machine', 'atm', 'parking', 'bicycle_rental', 'toilets',
  'playground', 'information', 'artwork', 'diplomatic', 'fountain', 'bench', 'charging_station']);

// --- painted textures ----------------------------------------------------------

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function canvasTexture(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Shop interiors seen through the glass: lit shelves, racks and counters.
const INTERIORS = 6;
function interiorsTexture() {
  const S = 512, c = canvas(S * INTERIORS, S), g = c.getContext('2d'), r = makeRng(41);
  for (let k = 0; k < INTERIORS; k++) {
    const x0 = k * S;
    const wall = [`hsl(${30 + r() * 30},${15 + r() * 15}%,${62 + r() * 18}%)`, `hsl(${200 + r() * 30},8%,${70 + r() * 15}%)`][k % 2];
    g.fillStyle = wall;
    g.fillRect(x0, 0, S, S);
    // Ceiling lights and their glow.
    for (let i = 0; i < 4; i++) {
      const lx = x0 + 60 + i * 120, ly = 30;
      const gr = g.createRadialGradient(lx, ly, 2, lx, ly, 150);
      gr.addColorStop(0, 'rgba(255,248,230,0.9)');
      gr.addColorStop(1, 'rgba(255,248,230,0)');
      g.fillStyle = gr;
      g.fillRect(x0, 0, S, 260);
    }
    // Floor.
    g.fillStyle = `hsl(${25 + r() * 20},${10 + r() * 20}%,${35 + r() * 25}%)`;
    g.fillRect(x0, S * 0.78, S, S * 0.22);
    // Shelves or racks of goods.
    const kind = k % 3;
    for (let i = 0; i < 5; i++) {
      const sx = x0 + 20 + i * 98, sw = 80;
      if (kind === 0) {
        for (let y = 120; y < 380; y += 52) {
          g.fillStyle = '#3b332c';
          g.fillRect(sx, y + 38, sw, 5);
          for (let j = 0; j < 7; j++) {
            g.fillStyle = `hsl(${r() * 360},${40 + r() * 40}%,${35 + r() * 35}%)`;
            g.fillRect(sx + 3 + j * 11, y + 38 - 14 - r() * 18, 9, 32);
          }
        }
      } else if (kind === 1) {
        g.fillStyle = '#2a2a2a';
        g.fillRect(sx, 150, sw, 4);
        for (let j = 0; j < 6; j++) {
          g.fillStyle = `hsl(${r() * 360},${20 + r() * 40}%,${25 + r() * 45}%)`;
          g.fillRect(sx + 4 + j * 13, 154, 11, 120 + r() * 70);
        }
      } else {
        g.fillStyle = '#6a5040';
        g.fillRect(sx, 300, sw, 100);
        g.fillStyle = '#d8d0c0';
        g.fillRect(sx, 296, sw, 6);
        for (let j = 0; j < 4; j++) {
          g.fillStyle = `hsl(${20 + r() * 40},${40 + r() * 30}%,${40 + r() * 30}%)`;
          g.beginPath();
          g.arc(sx + 12 + j * 19, 286, 8, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    // A shop-window display in front, close to the glass.
    g.fillStyle = 'rgba(30,25,20,0.55)';
    g.fillRect(x0, S * 0.84, S, S * 0.16);
  }
  // Seen through glass from the street the inside is soft, muted and darker
  // towards the back.
  const out = canvas(c.width, c.height), o = out.getContext('2d');
  o.filter = 'blur(3px) saturate(55%) brightness(80%)';
  o.drawImage(c, 0, 0);
  o.filter = 'none';
  const shade = o.createLinearGradient(0, 0, 0, S);
  shade.addColorStop(0, 'rgba(0,0,0,0.05)');
  shade.addColorStop(0.6, 'rgba(0,0,0,0.25)');
  shade.addColorStop(1, 'rgba(0,0,0,0.45)');
  o.fillStyle = shade;
  o.fillRect(0, 0, out.width, S);
  return canvasTexture(out);
}

// Carriage doors (painted wood, panels) and roller shutters (grey slats).
function doorsTexture() {
  const W = 512, H = 512, c = canvas(W * 2, H), g = c.getContext('2d'), r = makeRng(7);
  // Door.
  g.fillStyle = '#2e3a2f';
  g.fillRect(0, 0, W, H);
  for (const [x, w] of [[30, 200], [282, 200]]) {
    for (const [y, h] of [[40, 190], [260, 200]]) {
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.fillRect(x + 8, y + 8, w - 16, h - 16);
    }
  }
  g.fillStyle = '#1b231c';
  g.fillRect(W / 2 - 4, 0, 8, H);
  g.fillStyle = '#b89a52';
  g.fillRect(W / 2 - 30, 250, 10, 30);
  g.fillRect(W / 2 + 20, 250, 10, 30);
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
    g.fillRect(r() * W, r() * H, 1, 4);
  }
  // Shutter.
  g.fillStyle = '#8d9196';
  g.fillRect(W, 0, W, H);
  for (let y = 0; y < H; y += 12) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(W, y, W, 2);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(W, y + 3, W, 2);
  }
  // Tags and grime low down, as on most closed shutters.
  for (let i = 0; i < 6; i++) {
    g.strokeStyle = `hsla(${r() * 360},60%,${30 + r() * 30}%,0.7)`;
    g.lineWidth = 6 + r() * 8;
    g.beginPath();
    let x = W + 40 + r() * 380, y = 330 + r() * 120;
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) g.lineTo((x += 15 + r() * 25), (y += (r() - 0.5) * 50));
    g.stroke();
  }
  return canvasTexture(c);
}

// Awning canvases: one striped or plain cloth per row.
const AWNINGS = [
  ['#7a1f2b', '#efe4cc'],
  ['#2e5a3a', '#efe4cc'],
  ['#1f3550', '#e9e2d0'],
  ['#8b1d1d', '#8b1d1d'],
  ['#3a2418', '#c9a35a'],
  ['#c8c2b2', '#c8c2b2'],
];
function awningTexture() {
  const W = 256, R = 64, c = canvas(W, R * AWNINGS.length), g = c.getContext('2d'), r = makeRng(3);
  AWNINGS.forEach(([a, b], k) => {
    for (let x = 0; x < W; x += 32) {
      g.fillStyle = (x / 32) % 2 ? b : a;
      g.fillRect(x, k * R, 32, R);
    }
    // Weathered cloth: soft folds and dust.
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.05})`;
      g.fillRect(r() * W, k * R + r() * R, 2 + r() * 6, 1 + r() * 3);
    }
  });
  const t = canvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
const AWNING_TRADES = new Set(['cafe', 'restaurant', 'bar', 'pub', 'ice_cream', 'bakery', 'pastry', 'butcher', 'greengrocer',
  'deli', 'cheese', 'wine', 'chocolate', 'confectionery', 'florist', 'tea', 'coffee']);

// Fascias with the real names, in an atlas of 512 × 96 slots.
const SLOT_W = 512, SLOT_H = 96, COLS = 4, ROWS = 40;
const FASCIA = ['#151515', '#1f2f45', '#5a1e22', '#2f3d2b', '#f2efe8', '#3a2418', '#0f3b5f', '#22262b'];
function brandFor(name) {
  const n = name.toLowerCase();
  for (const [id, b] of Object.entries(BRANDS)) {
    if (!b.sign) continue;
    const short = (b.short || '').toLowerCase();
    if (short && (n === short || n.startsWith(short + ' ') || n === (b.name || '').toLowerCase())) return id;
  }
  return null;
}
function drawFascia(g, x, y, shop, r) {
  const brand = brandFor(shop.nom);
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.rect(0, 0, SLOT_W, SLOT_H);
  g.clip();
  if (brand) {
    BRANDS[brand].sign(g, SLOT_W, SLOT_H);
  } else {
    const bg = FASCIA[Math.floor(r() * FASCIA.length)];
    const light = bg === '#f2efe8';
    g.fillStyle = bg;
    g.fillRect(0, 0, SLOT_W, SLOT_H);
    g.strokeStyle = light ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.18)';
    g.lineWidth = 3;
    g.strokeRect(6, 6, SLOT_W - 12, SLOT_H - 12);
    const serif = r() < 0.45;
    const text = serif ? shop.nom : shop.nom.toUpperCase();
    let size = 54;
    const font = (s) => (serif ? `italic ${s}px Georgia, 'Times New Roman', serif` : `bold ${s}px 'Helvetica Neue', Helvetica, Arial, sans-serif`);
    g.font = font(size);
    while (g.measureText(text).width > SLOT_W - 40 && size > 14) g.font = font((size -= 2));
    g.fillStyle = light ? '#1d1d1d' : r() < 0.4 ? '#e3c57a' : '#f4f1ea';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, SLOT_W / 2, SLOT_H / 2 + 3);
  }
  g.restore();
}

// --- geometry ------------------------------------------------------------------

class Builder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
  }
  // Quad p0 p1 p2 p3 (counter-clockwise seen from the front), normal n.
  quad(p0, p1, p2, p3, n, uvs) {
    // Wound so that the face points along n.
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
    const P = flip ? [p0, p2, p1, p0, p3, p2] : [p0, p1, p2, p0, p2, p3];
    const U = flip ? [uvs[0], uvs[2], uvs[1], uvs[0], uvs[3], uvs[2]] : [uvs[0], uvs[1], uvs[2], uvs[0], uvs[2], uvs[3]];
    for (let i = 0; i < 6; i++) {
      this.pos.push(P[i][0], P[i][1], P[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(U[i][0], U[i][1]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

export async function createFacades(gfx, city, street) {
  const osm = await fetch(osmUrl).then((r) => r.json());
  const { codes, meta } = street;
  const code = (x, z) => {
    const c = Math.floor((x - meta.x0) / meta.step), r = Math.floor((z - meta.z0) / meta.step);
    return c < 0 || r < 0 || c >= meta.nx || r >= meta.nz ? 0 : codes[r * meta.nx + c];
  };

  // Facade segments that face the street, with their outward normal: the
  // edges of the building footprints (latest roof survey, as the photomesh)
  // with the street on one side and the building on the other, merged into
  // straight runs.
  const isOpen = (x, z) => OPEN.has(code(x, z));
  const isIn = (x, z) => {
    const k = code(x, z);
    return k === BUILDING || k === 11 || k === 0;
  };
  const segs = [];
  let u = 0;
  for (const bld of street.buildings) {
    const ring = bld.ring;
    // Market stalls, kiosks and shelters have no stone ground floor.
    let area = 0;
    for (let i = 0; i + 1 < ring.length; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    if (Math.abs(area) / 2 < 25 || bld.y1 - bld.y0 < 3.2) continue;
    const n = ring.length - (ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? 1 : 0);
    // Street side of each edge: +1 left of a->b, -1 right, 0 none.
    const side = [];
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) {
        side.push(0);
        continue;
      }
      const dx = (bx - ax) / L, dz = (bz - az) / L;
      let vote = 0;
      for (const f of [0.25, 0.5, 0.75]) {
        const mx = ax + (bx - ax) * f, mz = az + (bz - az) * f;
        for (const sg of [1, -1]) {
          if (isOpen(mx - dz * sg * 1.0, mz + dx * sg * 1.0) && isIn(mx + dz * sg * 0.6, mz - dx * sg * 0.6)) vote += sg;
        }
      }
      side.push(vote >= 2 ? 1 : vote <= -2 ? -1 : 0);
    }
    // Runs of edges on the same side, cut where the facade turns.
    let i0 = 0;
    while (i0 < n && side[i0] !== 0 && side[(i0 + n - 1) % n] === side[i0]) i0++;
    if (i0 === n) i0 = 0;
    for (let k = 0; k < n; ) {
      const i = (i0 + k) % n;
      if (!side[i]) {
        k++;
        continue;
      }
      const sd = side[i];
      const pts = [ring[i], ring[(i + 1) % n]];
      let j = k + 1;
      while (j < n && side[(i0 + j) % n] === sd) {
        const e = (i0 + j) % n;
        const [px, pz] = pts[0], [qx, qz] = ring[(e + 1) % n];
        const L = Math.hypot(qx - px, qz - pz);
        // Still straight: every point within 0.3 m of the chord.
        const ok = L > 0 && [...pts.slice(1), ring[(e + 1) % n]].every(([x, z]) => Math.abs(((x - px) * (qz - pz) - (z - pz) * (qx - px)) / L) < 0.3);
        if (!ok) break;
        pts.push(ring[(e + 1) % n]);
        j++;
      }
      const [ax, az] = pts[0], [bx, bz] = pts.at(-1);
      const L = Math.hypot(bx - ax, bz - az);
      if (L >= 0.6) {
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        // Oriented so that s runs left to right seen from the street.
        if (sd > 0) segs.push({ ax, az, bx, bz, L, dx, dz, nx: -dz, nz: dx, s: u, bays: [] });
        else segs.push({ ax: bx, az: bz, bx: ax, bz: az, L, dx: -dx, dz: -dz, nx: dz, nz: -dx, s: u, bays: [] });
        u += L;
      }
      k = j;
    }
  }

  // Bays of each segment.
  const rng = makeRng(2023);
  for (const sg of segs) {
    const n = sg.L < 1.8 ? 0 : Math.max(1, Math.round(sg.L / BAY));
    const bw = n ? sg.L / n : sg.L;
    for (let i = 0; i < Math.max(1, n); i++) {
      const pier = n ? Math.min(0.5, bw * 0.16) : 0;
      sg.bays.push({ s0: i * bw, s1: (i + 1) * bw, o0: i * bw + pier, o1: (i + 1) * bw - pier, kind: n ? null : 'wall', shop: null });
    }
  }

  // Shops at their entrances: the nearest street facade, two bays at most.
  const shops = [];
  for (const sh of osm.commerces) {
    if (!sh.entree || NOT_SHOPS.has(sh.type) || (sh.etage && String(sh.etage) !== '0')) continue;
    const ex = sh.entree.x, ez = sh.entree.z;
    let best = null, bd = 3;
    for (const sg of segs) {
      const t = (ex - sg.ax) * sg.dx + (ez - sg.az) * sg.dz;
      if (t < -0.3 || t > sg.L + 0.3) continue;
      const d = Math.abs((ex - sg.ax) * sg.nx + (ez - sg.az) * sg.nz);
      if (d < bd) {
        bd = d;
        best = { sg, t: Math.min(Math.max(t, 0), sg.L) };
      }
    }
    if (!best) continue;
    const { sg, t } = best;
    const i = sg.bays.findIndex((b) => t >= b.s0 && t <= b.s1);
    const bay = sg.bays[i];
    if (!bay || bay.kind === 'wall' || bay.shop) continue;
    const entry = { ...sh, bays: [bay], door: bay };
    bay.shop = entry;
    // A second bay on the side of the entrance, if free.
    const j = t - bay.s0 < (bay.s1 - bay.s0) / 2 ? i - 1 : i + 1;
    const other = sg.bays[j];
    if (other && !other.shop && other.kind !== 'wall') {
      other.shop = entry;
      entry.bays.push(other);
    }
    entry.seg = sg;
    shops.push(entry);
  }
  for (const sg of segs) {
    for (const b of sg.bays) {
      if (b.kind) continue;
      if (b.shop) b.kind = b === b.shop.door ? 'shopdoor' : 'shop';
      else {
        const v = rng();
        b.kind = v < 0.22 ? 'door' : v < 0.5 ? 'shutter' : 'window';
      }
    }
  }

  // Fascia atlases.
  const perAtlas = COLS * ROWS;
  const atlases = [];
  shops.forEach((sh, k) => {
    const a = Math.floor(k / perAtlas), slot = k % perAtlas;
    if (!atlases[a]) {
      const c = canvas(SLOT_W * COLS, SLOT_H * ROWS);
      atlases[a] = { c, g: c.getContext('2d'), b: new Builder() };
    }
    sh.atlas = a;
    sh.slot = slot;
    drawFascia(atlases[a].g, (slot % COLS) * SLOT_W, Math.floor(slot / COLS) * SLOT_H, sh, makeRng(sh.osm ? Number(String(sh.osm).replace(/\D/g, '').slice(-8)) : k));
  });

  // Build.
  const B = { stone: new Builder(), shop: new Builder(), door: new Builder(), window: new Builder(), frame: new Builder(), awning: new Builder() };
  for (const sg of segs) {
    const ga = city.heightAt(sg.ax, sg.az), gb = city.heightAt(sg.bx, sg.bz);
    const yb = Math.min(ga, gb) - 0.4, yt = Math.max(ga, gb) + GROUND_FLOOR;
    const g0 = Math.max(ga, gb);
    const H = yt - yb;
    const off = 0.02;
    const P = (s, y, d = 0) => [sg.ax + sg.dx * s + sg.nx * (off - d), y, sg.az + sg.dz * s + sg.nz * (off - d)];
    const N = [sg.nx, 0, sg.nz];
    const su = (s) => (sg.s + s) / H;
    const sv = (y) => (y - yb) / H;
    const stone = (s0, s1, y0, y1, d = 0) =>
      s1 - s0 > 0.01 && y1 - y0 > 0.01 &&
      B.stone.quad(P(s0, y0, d), P(s1, y0, d), P(s1, y1, d), P(s0, y1, d), N, [[su(s0), sv(y0)], [su(s1), sv(y0)], [su(s1), sv(y1)], [su(s0), sv(y1)]]);
    // Cornice above the ground floor, standing out of the wall.
    const cTop = yt + 0.32, cOut = -0.3;
    B.stone.quad(P(0, yt, cOut), P(sg.L, yt, cOut), P(sg.L, cTop, cOut), P(0, cTop, cOut), N, [[su(0), 0.97], [su(sg.L), 0.97], [su(sg.L), 1], [su(0), 1]]);
    B.stone.quad(P(0, yt, 0), P(sg.L, yt, 0), P(sg.L, yt, cOut), P(0, yt, cOut), [0, -1, 0], [[su(0), 0.95], [su(sg.L), 0.95], [su(sg.L), 0.97], [su(0), 0.97]]);
    B.stone.quad(P(0, cTop, cOut), P(sg.L, cTop, cOut), P(sg.L, cTop, 0.05), P(0, cTop, 0.05), [0, 1, 0], [[su(0), 0.97], [su(sg.L), 0.97], [su(sg.L), 1], [su(0), 1]]);

    for (const b of sg.bays) {
      if (b.kind === 'wall') {
        stone(b.s0, b.s1, yb, yt);
        continue;
      }
      const sill = b.kind === 'window' ? g0 + 0.9 : b.kind === 'shop' ? g0 + 0.4 : g0;
      const top = b.kind === 'door' ? g0 + 3.7 : b.kind === 'window' ? g0 + 3.2 : g0 + 3.35;
      const { o0, o1 } = b;
      stone(b.s0, o0, yb, yt);
      stone(o1, b.s1, yb, yt);
      stone(o0, o1, top, yt);
      stone(o0, o1, yb, sill);
      // Reveals of the opening.
      const D = b.kind === 'shutter' ? 0.12 : DEPTH;
      const rv = (pa, pb, pc, pd, n) => B.stone.quad(pa, pb, pc, pd, n, [[0.02, 0.5], [0.06, 0.5], [0.06, 0.6], [0.02, 0.6]]);
      rv(P(o0, sill, 0), P(o0, sill, D), P(o0, top, D), P(o0, top, 0), [sg.dx, 0, sg.dz]);
      rv(P(o1, sill, D), P(o1, sill, 0), P(o1, top, 0), P(o1, top, D), [-sg.dx, 0, -sg.dz]);
      rv(P(o0, top, 0), P(o0, top, D), P(o1, top, D), P(o1, top, 0), [0, -1, 0]);
      rv(P(o0, sill, D), P(o0, sill, 0), P(o1, sill, 0), P(o1, sill, D), [0, 1, 0]);
      // The opening itself.
      const pane = (builder, u0, u1, v0, v1) =>
        builder.quad(P(o0, sill, D), P(o1, sill, D), P(o1, top, D), P(o0, top, D), N, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
      if (b.kind === 'door') pane(B.door, 0, 0.5, 0, 1);
      else if (b.kind === 'shutter') pane(B.door, 0.5, 1, 0, Math.min(1, (top - sill) / 3.2));
      else {
        const k = Math.floor(rng() * INTERIORS);
        const lit = b.kind === 'window' ? 0 : 1;
        pane(b.kind === 'window' ? B.window : B.shop, (k + 0.02) / INTERIORS, (k + 0.98) / INTERIORS, lit ? 0 : 0.3, 1);
        // Frame and transom of the glazing.
        const f = 0.06, fd = D - 0.02;
        const bar = (s0, s1, y0, y1) => B.frame.quad(P(s0, y0, fd), P(s1, y0, fd), P(s1, y1, fd), P(s0, y1, fd), N, [[0, 0], [1, 0], [1, 1], [0, 1]]);
        bar(o0, o1, top - f, top);
        bar(o0, o1, sill, sill + f);
        bar(o0, o0 + f, sill, top);
        bar(o1 - f, o1, sill, top);
        bar(o0, o1, top - 0.55, top - 0.55 + f);
        if (b.kind === 'shopdoor' || b.kind === 'window') bar((o0 + o1) / 2 - f / 2, (o0 + o1) / 2 + f / 2, sill, top - 0.55);
      }
    }
  }
  // Fascias: across the shop's bays, between the openings and the cornice.
  for (const sh of shops) {
    const sg = sh.seg;
    const s0 = Math.min(...sh.bays.map((b) => b.o0)), s1 = Math.max(...sh.bays.map((b) => b.o1));
    const g0 = Math.max(city.heightAt(sg.ax, sg.az), city.heightAt(sg.bx, sg.bz));
    const y0 = g0 + 3.5, y1 = g0 + Math.min(GROUND_FLOOR - 0.15, 4.3);
    const P = (s, y) => [sg.ax + sg.dx * s + sg.nx * 0.07, y, sg.az + sg.dz * s + sg.nz * 0.07];
    const a = atlases[sh.atlas];
    const cu = (sh.slot % COLS) / COLS, cv = 1 - Math.floor(sh.slot / COLS) / ROWS;
    // Keep the lettering's proportions: a narrow fascia shows the slot's middle.
    const ratio = Math.min(1, ((s1 - s0) / (y1 - y0)) / (SLOT_W / SLOT_H));
    const du = ((1 - ratio) / 2) / COLS;
    // Folding awning of cafés, restaurants and food shops, under the fascia.
    if (AWNING_TRADES.has(sh.type)) {
      const row = Math.floor(makeRng(sh.slot * 7 + 1)() * AWNINGS.length);
      const v0 = (AWNINGS.length - row - 1) / AWNINGS.length + 0.01, v1 = (AWNINGS.length - row) / AWNINGS.length - 0.01;
      const out = 1.7, top = g0 + 3.42, low = g0 + 2.62, val = 0.24;
      const Q = (s, y, d) => [sg.ax + sg.dx * s + sg.nx * d, y, sg.az + sg.dz * s + sg.nz * d];
      const u0 = s0 / 0.5, u1 = s1 / 0.5;
      const slope = [sg.nx * 0.8, out, sg.nz * 0.8];
      B.awning.quad(Q(s0, top, 0.05), Q(s1, top, 0.05), Q(s1, low, out), Q(s0, low, out), slope, [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]);
      B.awning.quad(Q(s0, low, out), Q(s1, low, out), Q(s1, low - val, out), Q(s0, low - val, out), [sg.nx, 0, sg.nz], [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]);
      for (const [se, sd] of [[s0, -1], [s1, 1]]) {
        B.awning.quad(Q(se, top, 0.05), Q(se, low, out), Q(se, low - val, out), Q(se, low - val, out), [sg.dx * sd, 0, sg.dz * sd], [[0, v0], [0.2, v0], [0.2, v1], [0.2, v1]]);
      }
    }
    a.b.quad(P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1), [sg.nx, 0, sg.nz], [
      [cu + du, cv - 1 / ROWS],
      [cu + 1 / COLS - du, cv - 1 / ROWS],
      [cu + 1 / COLS - du, cv],
      [cu + du, cv],
    ]);
  }

  // Materials.
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(16, gfx.renderer.getMaxAnisotropy?.() ?? 8);
  const load = (name, srgb) => {
    const t = loader.load(TEX + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const stoneMap = load('large_sandstone_blocks_diff.jpg', true);
  const stoneNor = load('large_sandstone_blocks_nor.jpg', false);
  const stoneMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0, normalMap: stoneNor });
  {
    // The pale, warm limestone of Lyon: lighter and less grimy than the
    // sample, with a slow variation from one building to the next.
    const c = texture(stoneMap, uv()).rgb;
    const grey = c.dot(vec3(0.299, 0.587, 0.114));
    const tone = texture(stoneMap, positionWorld.xz.div(61.0)).g.mul(0.35).add(0.85);
    stoneMat.colorNode = mix(vec3(grey), c, float(0.45)).mul(vec3(1.78, 1.6, 1.36)).mul(tone).add(0.06);
  }
  const interiors = interiorsTexture();
  // Behind the glass, a dim shop: the street reflects on the pane, so only
  // a muted, darker picture of the inside comes through.
  const shopMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0.15 });
  {
    const c = texture(interiors, uv()).rgb;
    const muted = mix(vec3(c.dot(vec3(0.299, 0.587, 0.114))), c, float(0.55)).mul(0.5);
    shopMat.colorNode = muted;
    shopMat.emissiveNode = muted.mul(0.35);
  }
  const windowMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.05, metalness: 0.2 });
  windowMat.colorNode = texture(interiors, uv()).rgb.mul(0.28).add(vec3(0.03, 0.04, 0.05));
  const doorMat = new THREE.MeshStandardNodeMaterial({ map: doorsTexture(), roughness: 0.7, metalness: 0.05 });
  const frameMat = new THREE.MeshStandardNodeMaterial({ color: 0x24272b, roughness: 0.45, metalness: 0.5 });

  const group = new THREE.Group();
  const add = (geo, mat, shadows = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadows;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  add(B.stone.geometry(), stoneMat);
  add(B.shop.geometry(), shopMat, false);
  add(B.window.geometry(), windowMat, false);
  add(B.door.geometry(), doorMat, false);
  add(B.frame.geometry(), frameMat);
  add(B.awning.geometry(), new THREE.MeshStandardNodeMaterial({ map: awningTexture(), roughness: 0.85, side: THREE.DoubleSide }));
  for (const a of atlases) {
    const t = canvasTexture(a.c);
    add(a.b.geometry(), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.5, metalness: 0.1, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.15 }), false);
  }
  gfx.scene.add(group);
  return { group, shops: shops.length, segments: segs.length, length: Math.round(segs.reduce((a, s) => a + s.L, 0)) };
}
