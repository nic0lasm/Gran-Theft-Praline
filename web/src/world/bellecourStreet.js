// The Vélo'v stations (their docks in two rows, world.planSliceStreet) and
// the stops' passenger information boards (OpenStreetMap realtime clocks),
// built here at the game's time. The rest of the street furniture is the
// whole Presqu'île's (sliceStreet.json, streetFurniture.js).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { BUS_SIGNS } from '../entities/carModels.js';

export function planVelov(world, at, stations = [], clear = () => false) {
  const g = world.grid;
  const ground = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  // (trees, lamps and benches by 4 m cell: the whole zone's lists are long)
  const index = new Map();
  const cells = (list) => {
    if (!index.has(list)) {
      const m = new Map();
      for (const o of list || []) {
        const k = Math.floor(o.x / 4) * 65536 + Math.floor(o.z / 4);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(o);
      }
      index.set(list, m);
    }
    return index.get(list);
  };
  const near = (list, x, z, r) => {
    const m = cells(list), i = Math.floor(x / 4), j = Math.floor(z / 4);
    for (let a = i - 1; a <= i + 1; a++) {
      for (let b = j - 1; b <= j + 1; b++) {
        for (const o of m.get(a * 65536 + b) || []) if ((o.x - x) ** 2 + (o.z - z) ** 2 < r * r) return true;
      }
    }
    return false;
  };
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
// The dark lines between the LEDs of an information board's display.
let LED_GRID = null;
function ledGrid(W, H) {
  if (LED_GRID) return LED_GRID;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = 'rgba(0,0,0,0.5)';
  for (let yy = 0; yy < H; yy += 4) c.fillRect(0, yy, W, 1);
  for (let xx = 0; xx < W; xx += 4) c.fillRect(xx, 0, 1, H);
  return (LED_GRID = cv);
}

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
    // The LEDs' dots (one grid drawn once for every board).
    c.drawImage(ledGrid(W, DH), 0, 0);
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
  const wp = new THREE.Vector3();
  return {
    group,
    // (repainted each game minute, only where it can be read)
    update(dt, time, night, cam) {
      const t = world.sky ? world.sky.time : 12;
      const m = Math.floor(t * 60);
      if (m === last) return;
      if (cam) {
        group.getWorldPosition(wp);
        if (wp.distanceToSquared(cam.position) > 70 * 70) return;
      }
      last = m;
      paint(t);
      tex.needsUpdate = glow.needsUpdate = true;
    },
  };
}
