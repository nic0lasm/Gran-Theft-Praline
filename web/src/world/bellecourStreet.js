// The street furniture of the pavements round place Bellecour: bus
// shelters and stop poles, bins, bike hoops, benches, advertising panels,
// the Morris column, glass bins, taxi ranks, fire hydrants, telecom
// cabinets, bollards, the video surveillance masts, the stops' passenger
// information boards, the defibrillators, the e-scooter and delivery bays,
// the textile container and the motorbike posts (bellecourPlace.json street, from the Métropole's furniture
// inventory, and osmBellecourPlace.json street, from OpenStreetMap), and
// the Vélo'v stations (bellecourPlace.json velov).
// Each item keeps its place along its street, relative to the square's
// edges, and stands as far from the kerb on its side of the road as it
// does in Lyon (the game's streets are wider than the real ones): on the
// pavement in front of the buildings, or on the edge of the square.
// streetFurniture.js builds them (world.extraFurniture), in place of its
// own round the square (world.realZone); the information boards are built
// here, at the game's time.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { BUS_SIGNS } from '../entities/carModels.js';

// How far each kind reaches behind its spot (away from the road).
const BACK = { shelter: 0.9, cabinet: 0.35, bench: 0.5, column: 0.7, board: 0.6, mupi: 0.25, silo: 0.65, camera: 0.15, scooters: 0.75, textile: 0.55 };
// Room kept round each kind from the others.
const ROOM = { shelter: 4.4, bin: 0.8, bollard: 0.6, hydrant: 0.7, rack: 1.8, camera: 0.8, scooters: 3.8, textile: 1.8 };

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
    const len = it.k === 'shelter' ? 2.1 : it.k === 'rack' ? Math.min(6, Math.round((it.c || 6) / 2)) * 0.45 + 0.2 : it.k === 'bench' ? 0.9 : it.k === 'scooters' ? 1.7 : it.k === 'textile' ? 0.65 : 0.3;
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
    const SLIDE = [0, 0.6, -0.6, 1.2, -1.2, 2, -2, 3, -3, 4, -4, 5, -5, 6.5, -6.5, 8, -8];
    // An e-scooter bay painted on the carriageway (by the south kerb, in
    // the strip the motorbikes park in): as far out from the kerb behind
    // it.
    if (it.k === 'scooters' && road(q.x, q.z)) {
      for (const o of SLIDE) {
        const px = q.x + tx * o, pz = q.z + tz * o;
        let k = 0;
        while (k < 25 && road(px - nx * (k + 0.25), pz - nz * (k + 0.25))) k += 0.25;
        if (k >= 25) continue;
        const x = px + nx * (it.d - k - 0.125), z = pz + nz * (it.d - k - 0.125);
        if (![-len, 0, len].every((a) => road(x + tx * a, z + tz * a) && road(x + tx * a + nx * 0.7, z + tz * a + nz * 0.7))) continue;
        if (out.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < 16)) continue;
        spot = { x, z };
        break;
      }
    }
    // A delivery bay, or the posts of the motorbike bay: in the parking
    // strip along the south kerb of the square's south side
    // (bellecourLanes.js), the only one the game's streets have (the others
    // are left out), 2.2 m wide, the cars driving east by it. The length of
    // the bay (its posts) along the kerb, clear of the bays already there
    // and of the mouths of the side streets.
    if (it.k === 'delivery' || it.k === 'motoposts') {
      const ze = world.district.SOUTH_ST[1];
      if (Math.abs(q.z - ze) > 5) continue;
      // (the kerb: the grid's road edge, found to 10 cm)
      const kerbAt = (x) => { let z = ze - 2; while (z < ze + 2 && road(x, z)) z += 0.1; return z; };
      const kz = kerbAt(q.x), zc = it.k === 'delivery' ? kz - 1.1 : kz - 0.35;
      const half = it.k === 'delivery' ? (it.l || 10) / 2 : ((it.c || 2) - 1) * 0.65 + 0.3;
      const strip = out.filter((r) => r.strip || (r.kind === 'scooters' && Math.abs(r.z - zc) < 3));
      const fitsStrip = (x) => {
        for (let a = -half; a <= half + 0.01; a += 0.5) if (!road(x + a, kz - 2.1) || Math.abs(kerbAt(x + a) - kz) > 0.3) return false;
        return !strip.some((r) => Math.abs(r.x - x) < half + (r.half || 1.7) + 0.6) && !near(world.motoBays, x, zc, it.k === 'delivery' ? half + 4 : 0);
      };
      const o = SLIDE.find((d) => fitsStrip(q.x + d));
      if (o === undefined || Math.abs(kz - ze) > 1.2) continue;
      const f = { kind: it.k, x: q.x + o, z: zc, ry: Math.PI, strip: true, half, kerb: kz - zc, back: { x: 0, z: 1 }, down: { x: 1, z: 0 } };
      if (it.k === 'delivery') { f.l = it.l || 10; f.h = it.h || null; } else f.c = it.c || 2;
      out.push(f);
      continue;
    }
    for (const o of spot ? [] : SLIDE) {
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
    if (it.k === 'camera') { f.c = it.c || 1; f.lamp = it.lamp; }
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

// The passenger information board of a bus stop (OpenStreetMap's clocks
// round the square are those of the realtime displays, support
// street_furniture:realtime): a grey box on a post, its two amber LED faces
// along the pavement, the stop's name, the game's time and the waits of
// the lines the game's buses run, repainted each game minute, glowing by
// day and by night. One mesh, one material.
export function buildBoard(world, x, z, ry, name = 'Bellecour') {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = ry;
  const W = 512, H = 256, DH = 176; // canvas, display rows
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const ev = document.createElement('canvas');
  ev.width = W; ev.height = H;
  const e2 = ev.getContext('2d');
  e2.fillStyle = '#000'; e2.fillRect(0, 0, W, H);
  const lines = BUS_SIGNS.filter((l) => !l.includes('BELLECOUR')).slice(0, 3).map((l) => l.split(/\s{2,}/));
  const title = name.toUpperCase().replace(/\s*-\s*/g, ' - ');
  const paint = (t) => {
    const m = Math.floor(t * 60);
    c.fillStyle = '#070707'; c.fillRect(0, 0, W, DH);
    c.fillStyle = '#ffae1a'; c.textBaseline = 'middle';
    c.font = 'bold 30px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'left'; c.fillText(title, 14, 26, 360);
    const hh = Math.floor(((t % 24) + 24) % 24), mm = ((m % 60) + 60) % 60;
    c.textAlign = 'right'; c.fillText(`${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, W - 14, 26);
    c.fillRect(10, 48, W - 20, 3);
    lines.forEach(([no, dest], k) => {
      const y = 78 + k * 40, wait = ((([2, 7, 4][k] - m) % [9, 12, 15][k]) + [9, 12, 15][k]) % [9, 12, 15][k] + 1;
      c.font = 'bold 30px "Arial Narrow", Arial, sans-serif';
      c.textAlign = 'left'; c.fillText(no, 14, y); c.fillText(dest, 86, y, 300);
      c.textAlign = 'right'; c.fillText(`${wait} min`, W - 14, y);
    });
    // The LEDs' dots.
    c.fillStyle = 'rgba(0,0,0,0.5)';
    for (let yy = 0; yy < DH; yy += 4) c.fillRect(0, yy, W, 1);
    for (let xx = 0; xx < W; xx += 4) c.fillRect(xx, 0, 1, DH);
    e2.drawImage(cv, 0, 0, W, DH, 0, 0, W, DH);
  };
  // The housing's grey and the post's darker grey below the display.
  c.fillStyle = '#5b6066'; c.fillRect(0, DH, W / 2, H - DH);
  c.fillStyle = '#3c4044'; c.fillRect(W / 2, DH, W / 2, H - DH);
  paint(world.sky ? world.sky.time : 12);
  const tex = new THREE.CanvasTexture(cv), glow = new THREE.CanvasTexture(ev);
  tex.colorSpace = glow.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const parts = [];
  const flat = (geo, u, px, py, pz) => {
    const g2 = geo.index ? geo.toNonIndexed() : geo;
    g2.translate(px, py, pz);
    const uv = g2.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, (H - DH) / 2 / H);
    parts.push(g2);
  };
  const Y = 2.45;
  flat(new THREE.BoxGeometry(0.09, Y - 0.2, 0.09), 0.75, 0, (Y - 0.2) / 2, 0);
  flat(new THREE.BoxGeometry(0.22, 0.03, 0.22), 0.75, 0, 0.015, 0);
  flat(new THREE.BoxGeometry(0.14, 0.44, 1.12), 0.25, 0, Y, 0);
  flat(new THREE.BoxGeometry(0.18, 0.03, 1.16), 0.75, 0, Y + 0.235, 0);
  // The faces: +x and -x, each reading unmirrored from its side.
  for (const side of [1, -1]) {
    const g2 = new THREE.PlaneGeometry(1.0, 1.0 * DH / W).toNonIndexed();
    g2.rotateY((side * Math.PI) / 2);
    g2.translate(side * 0.0705, Y, 0);
    const uv = g2.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (1 - uv.getY(i)) * (DH / H));
    parts.push(g2);
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: glow, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.45, metalness: 0.35 });
  mat.userData.nightK = 0.9;
  mat.userData.dayGlow = 1.3;
  world.nightMaterials.push(mat);
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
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
