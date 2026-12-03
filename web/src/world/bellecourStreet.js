// The street furniture of the pavements round place Bellecour: bus
// shelters and stop poles, bins, bike hoops, benches, advertising panels,
// the Morris column, glass bins, taxi ranks, fire hydrants, telecom
// cabinets, bollards and the street clock (bellecourPlace.json street, from
// the Métropole's furniture inventory, and osmBellecourPlace.json street,
// from OpenStreetMap), and the Vélo'v stations (bellecourPlace.json velov).
// Each item keeps its place along its street, relative to the square's
// edges, and stands as far from the kerb on its side of the road as it
// does in Lyon (the game's streets are wider than the real ones): on the
// pavement in front of the buildings, or on the edge of the square.
// streetFurniture.js builds them (world.extraFurniture), in place of its
// own round the square (world.realZone); the clock is built here, its
// hands at the game's time.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';

// How far each kind reaches behind its spot (away from the road).
const BACK = { shelter: 0.9, cabinet: 0.35, bench: 0.5, column: 0.7, clock: 0.35, mupi: 0.25, silo: 0.65 };
// Room kept round each kind from the others.
const ROOM = { shelter: 4.4, bin: 0.8, bollard: 0.6, hydrant: 0.7, rack: 1.8 };

export function planStreet(world, at, items = [], clear = () => false) {
  const g = world.grid;
  const road = (x, z) => g.type(x, z) === T.ROAD;
  const ground = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA || t === T.GRASS; };
  const near = (list, x, z, r) => (list || []).some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);
  const out = [];
  for (const it of items) {
    // The game's streets run along its axes: n, from the kerb to the item,
    // too.
    const sn = Math.sin(it.n), cn = Math.cos(it.n);
    const nx = Math.abs(sn) > Math.abs(cn) ? Math.sign(sn) : 0, nz = nx ? 0 : Math.sign(cn), tx = -nz, tz = nx;
    const q = at(it);
    // The kerb on the item's side of the street: along n, from the road
    // (a run longer than any street across is one along a side street).
    const kerbFrom = (x, z) => {
      if (road(x, z)) {
        let k = 0;
        while (k < 25 && road(x + nx * (k + 0.25), z + nz * (k + 0.25))) k += 0.25;
        return k < 25 ? k + 0.125 : null;
      }
      for (let k = 0.25; k <= 25; k += 0.25) {
        if (!road(x - nx * k, z - nz * k)) continue;
        let w = k;
        while (w - k < 25 && road(x - nx * (w + 0.25), z - nz * (w + 0.25))) w += 0.25;
        return w - k < 25 ? 0.125 - k : null;
      }
      return null;
    };
    const back = BACK[it.k] || 0.2, room = ROOM[it.k] || 1.2;
    const len = it.k === 'shelter' ? 2.1 : it.k === 'rack' ? Math.min(6, Math.round((it.c || 6) / 2)) * 0.45 + 0.2 : it.k === 'bench' ? 0.9 : 0.3;
    const fits = (x, z, d) => {
      for (const a of [-len, 0, len]) {
        const ax = x + tx * a, az = z + tz * a;
        if (!ground(ax, az) || !ground(ax + nx * back, az + nz * back) || !ground(ax - nx * Math.min(back, d - 0.3), az - nz * Math.min(back, d - 0.3))) return false;
      }
      return true;
    };
    // As far from the kerb as in Lyon, nearer when the pavement is
    // narrower; slid along the kerb when something already stands there or
    // the pavement is cut by a side street.
    let spot = null;
    for (const o of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, 3, -3, 4, -4, 5, -5, 6.5, -6.5, 8, -8]) {
      const px = q.x + tx * o, pz = q.z + tz * o, kerb = kerbFrom(px, pz);
      if (kerb === null) continue;
      for (let d = Math.max(it.d, 0.45); d >= 0.4; d -= 0.25) {
        const x = px + nx * (kerb + d), z = pz + nz * (kerb + d);
        if (!fits(x, z, d)) continue;
        if (clear(x, z, 0.6) || near(world.trees, x, z, 1.1) || near(world.lamps, x, z, 0.8) || near(world.benches, x, z, 1)) continue;
        if (out.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < ((room + (ROOM[r.kind] || 1.2)) / 2) ** 2)) continue;
        spot = { x, z };
        break;
      }
      if (spot) break;
    }
    if (!spot) continue;
    const f = { kind: it.k, x: spot.x, z: spot.z, ry: Math.atan2(-nx, -nz) };
    if (it.k === 'bench' && Number.isFinite(it.r)) f.ry = it.r;
    if (it.k === 'rack') f.n = Math.max(2, Math.min(6, Math.round((it.c || 6) / 2)));
    if (it.name) f.name = it.name;
    out.push(f);
  }
  return out;
}

// The Vélo'v stations: two back-to-back rows of docks along the longer way
// of the open ground they stand on, as near their real place as the trees
// and lamps of the square allow.
export function planVelov(world, at, stations = [], clear = () => false) {
  const g = world.grid;
  const ground = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  const near = (list, x, z, r) => (list || []).some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < r * r);
  const out = [];
  for (const st of stations) {
    const p = at(st);
    if (!ground(p.x, p.z)) continue;
    const run = (dx, dz) => { let k = 0; while (k < 60 && ground(p.x + dx * k, p.z + dz * k)) k++; return k; };
    const alongZ = run(0, 1) + run(0, -1) >= run(1, 0) + run(-1, 0);
    const n = Math.min(20, Math.ceil(st.docks / 2)), half = n / 2 + 1;
    const ax = alongZ ? 0 : 1, az = alongZ ? 1 : 0; // along the rows
    const ok = (cx, cz) => {
      for (let k = -half; k <= half; k += 0.5) {
        for (const w of [-1.2, 0, 1.2]) {
          const x = cx + ax * k + az * w, z = cz + az * k + ax * w;
          if (!ground(x, z) || clear(x, z, 0.4) || near(world.trees, x, z, 1.2) || near(world.lamps, x, z, 0.9) || near(world.benches, x, z, 1.1)) return false;
        }
      }
      return true;
    };
    let c = null;
    for (let r = 0; r <= 12 && !c; r += 1) {
      for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
        if (ok(p.x + a, p.z + b)) { c = { x: p.x + a, z: p.z + b }; break; }
      }
    }
    if (!c) continue;
    const ry = alongZ ? Math.PI / 2 : 0;
    out.push({ kind: 'velov', x: c.x - az * 0.45, z: c.z - ax * 0.45, ry, n, totem: true, name: st.name });
    out.push({ kind: 'velov', x: c.x + az * 0.45, z: c.z + ax * 0.45, ry: ry + Math.PI, n: Math.max(1, Math.min(20, st.docks - n)), totem: false });
  }
  return out;
}

// The street clock: a green cast-iron column with a two-faced dial, its
// hands at the game's time, the dials lit at night.
export function buildClock(world, x, z, ry) {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  // One material for the whole clock: the dial's canvas holds a patch of
  // green iron and one of gilt in its corners (outside the dial's circle),
  // which the iron and gilt parts read.
  const iron = { u: 10 / 256, v: 1 - 10 / 256 }, gold = { u: 1 - 10 / 256, v: 1 - 10 / 256 };
  // Parts merged by material: a few draw calls for the whole clock.
  const parts = [];
  const M4 = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), V1 = new THREE.Vector3(1, 1, 1);
  const add = (geo, patch, px, py, pz, rx = 0, rz = 0, ry2 = 0) => {
    const g2 = geo.index ? geo.toNonIndexed() : geo;
    g2.applyMatrix4(M4.compose(new THREE.Vector3(px, py, pz), Q.setFromEuler(E.set(rx, ry2, rz)), V1));
    if (patch) { const uv = g2.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, patch.u, patch.v); }
    parts.push(g2);
  };
  // Column: a stepped base, the fluted shaft, collars, the dial's drum.
  add(new THREE.CylinderGeometry(0.26, 0.3, 0.22, 16), iron, 0, 0.11, 0);
  add(new THREE.CylinderGeometry(0.17, 0.22, 0.5, 16), iron, 0, 0.47, 0);
  add(new THREE.CylinderGeometry(0.075, 0.095, 2.4, 12), iron, 0, 1.9, 0);
  for (const y of [0.78, 2.1, 3.1]) add(new THREE.TorusGeometry(0.1, 0.022, 6, 14), iron, 0, y, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.12, 0.08, 0.25, 12), iron, 0, 3.22, 0);
  const R = 0.36, Y = 3.72;
  add(new THREE.CylinderGeometry(R + 0.04, R + 0.04, 0.16, 28), iron, 0, Y, 0, 0, Math.PI / 2);
  add(new THREE.TorusGeometry(R + 0.03, 0.02, 6, 28), gold, 0.082, Y, 0, 0, 0, Math.PI / 2);
  add(new THREE.TorusGeometry(R + 0.03, 0.02, 6, 28), gold, -0.082, Y, 0, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(0.07, 10, 8), gold, 0, Y + R + 0.1, 0);
  add(new THREE.ConeGeometry(0.03, 0.16, 8), gold, 0, Y + R + 0.22, 0);
  // Dials: one canvas, the hands painted on it each game minute, lit by
  // night (three draw calls for the whole clock).
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  // The night glow: the dial alone (its numerals and hands dark).
  const ev = document.createElement('canvas');
  ev.width = ev.height = 256;
  const e2 = ev.getContext('2d');
  const hand = (a, len, w, tail) => {
    c.save(); c.translate(128, 128); c.rotate(a);
    c.beginPath(); c.moveTo(-w, tail); c.lineTo(-w * 0.6, -len); c.lineTo(0, -len - 6); c.lineTo(w * 0.6, -len); c.lineTo(w, tail); c.closePath(); c.fill();
    c.restore();
  };
  const paint = (t) => {
    c.clearRect(0, 0, 256, 256);
    c.fillStyle = '#f2eee2'; c.beginPath(); c.arc(128, 128, 126, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#1b1b1b'; c.lineWidth = 5; c.beginPath(); c.arc(128, 128, 116, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1.5; c.beginPath(); c.arc(128, 128, 104, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#1b1b1b';
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2, r0 = k % 5 ? 108 : 102;
      c.save(); c.translate(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0); c.rotate(a);
      c.fillRect(-(k % 5 ? 1 : 2.5), 0, k % 5 ? 2 : 5, k % 5 ? 4 : 9);
      c.restore();
    }
    c.font = 'bold 21px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((s, k) => {
      const a = (k / 12) * Math.PI * 2;
      c.save(); c.translate(128 + Math.sin(a) * 82, 128 - Math.cos(a) * 82); c.rotate(a); c.fillText(s, 0, 0); c.restore();
    });
    // Hands from 12 o'clock, clockwise; the hub.
    c.fillStyle = '#121212';
    hand((((t % 12) + 12) % 12) / 12 * Math.PI * 2, 56, 6, 14);
    hand(((t * 60) % 60) / 60 * Math.PI * 2, 86, 4, 18);
    c.beginPath(); c.arc(128, 128, 7, 0, Math.PI * 2); c.fill();
    e2.fillStyle = '#000'; e2.fillRect(0, 0, 256, 256);
    e2.drawImage(cv, 0, 0);
    // The iron and gilt patches.
    c.fillStyle = '#23402f'; c.fillRect(0, 0, 20, 20);
    c.fillStyle = '#b08a3a'; c.fillRect(236, 0, 20, 20);
  };
  paint(world.sky ? world.sky.time : 12);
  const tex = new THREE.CanvasTexture(cv), glow = new THREE.CanvasTexture(ev);
  tex.colorSpace = glow.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Roughness (green) and metalness (blue): the dial's enamel, the iron,
  // the gilt.
  const rv = document.createElement('canvas');
  rv.width = rv.height = 16;
  const r2 = rv.getContext('2d');
  r2.fillStyle = 'rgb(0,64,0)'; r2.fillRect(0, 0, 16, 16);
  r2.fillStyle = 'rgb(0,115,140)'; r2.fillRect(0, 0, 2, 2);
  r2.fillStyle = 'rgb(0,90,205)'; r2.fillRect(14, 0, 2, 2);
  const rm = new THREE.CanvasTexture(rv);
  rm.magFilter = rm.minFilter = THREE.NearestFilter;
  rm.generateMipmaps = false;
  const dial = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: glow, emissive: 0xffe2b0, emissiveIntensity: 0, roughnessMap: rm, metalnessMap: rm, roughness: 1, metalness: 1 });
  dial.userData.nightK = 0.7;
  world.nightMaterials.push(dial);
  // (The dials face +x and -x; the circle's texture reads unmirrored from
  // each side.)
  for (const side of [1, -1]) add(new THREE.CircleGeometry(R, 40), null, side * 0.081, Y, 0, 0, 0, (side * Math.PI) / 2);
  const mesh = new THREE.Mesh(mergeGeometries(parts), dial);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  world.scene.add(group);
  let last = -1;
  return {
    group,
    update() {
      const t = world.sky ? world.sky.time : 12;
      const m = Math.floor(t * 60);
      if (m === last) return;
      last = m;
      paint(t);
      tex.needsUpdate = glow.needsUpdate = true;
    },
  };
}
