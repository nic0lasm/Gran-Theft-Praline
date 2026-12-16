// Terraces of the real cafés, bars and restaurants of rue de la République
// (realShops.js): bistro tables, woven chairs, parasols and windbreaks on
// the pavement in front of them, as deep as the pavement allows (a way kept
// clear to the kerb, the door clear, round the trees and lamp posts). They
// are out while the place trades (its real hours, see shutters.js), the
// parasols folded at night, and taken in at closing. People sit at the
// tables (systems/peds.js: each table is a bench with its own two seats).
// Six instanced meshes (the chairs' frames and their weave, the tables, the
// parasols open and folded, the windbreaks): the items taken in are scaled
// to nothing, a mesh with none out is not drawn.

import { addKnock, knockExtra } from './knockExtra.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng, hashString } from '../util.js';
import { T } from './grid.js';
import { lin } from './frontKit.js';
import { parseHours, usualHours, isTrading } from './openingHours.js';

const TRADES = new Set(['cafe', 'bouchon', 'fastfood']); // (without a terrace in OSM)
const WEAVES = ['#a8322d', '#2f5d46', '#2a4a7a', '#c9b48a', '#2a2a2a', '#e2d6b8', '#7a1f2b'];
const CANOPIES = ['#efe6d2', '#efe6d2', '#7a1f2b', '#2e5a3a', '#1f3550', '#2b2b2b'];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);

// ---- Geometry ------------------------------------------------------------------
// A part placed and coloured (vertex colours, linear), without its uvs
// unless kept.
function part(geo, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, keepUV = false) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const c = lin(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!keepUV) g.deleteAttribute('uv');
  return g;
}
const tube = (r, h, col, x, y, z, rx = 0, rz = 0, seg = 6) => part(new THREE.CylinderGeometry(r, r, h, seg, 1, true), col, x, y, z, rx, 0, rz);

// Bistro chair, its seat at the origin's height 0.46, facing +z: the bent
// cane frame, the woven seat and back (uvs for the weave).
function chairGeos() {
  const cane = '#6b4a2e', frame = [], weave = [];
  for (const [x, z] of [[-0.18, 0.17], [0.18, 0.17], [-0.17, -0.16], [0.17, -0.16]]) frame.push(tube(0.013, 0.46, cane, x, 0.23, z));
  // Seat rim and the back's two posts, bent back a little.
  frame.push(tube(0.012, 0.38, cane, 0, 0.46, 0.18, 0, Math.PI / 2), tube(0.012, 0.36, cane, 0, 0.46, -0.17, 0, Math.PI / 2));
  frame.push(tube(0.012, 0.35, cane, -0.19, 0.46, 0, Math.PI / 2), tube(0.012, 0.35, cane, 0.19, 0.46, 0, Math.PI / 2));
  for (const x of [-0.17, 0.17]) frame.push(tube(0.013, 0.42, cane, x, 0.66, -0.2, -0.17));
  weave.push(part(new THREE.BoxGeometry(0.38, 0.025, 0.36), '#ffffff', 0, 0.47, 0, 0, 0, 0, true));
  // Back: a band curved round the sitter (five slats of weave).
  for (let k = 0; k < 5; k++) {
    const a = ((k - 2) / 2) * 0.55, r = 0.3;
    weave.push(part(new THREE.BoxGeometry(0.075, 0.2, 0.018), '#ffffff', Math.sin(a) * r, 0.75, -0.2 - (1 - Math.cos(a)) * r * 0.6 - 0.03, -0.17, a, 0, true));
  }
  frame.push(tube(0.012, 0.36, cane, 0, 0.86, -0.25, 0, Math.PI / 2));
  return { frame: mergeGeometries(frame), weave: mergeGeometries(weave) };
}

// Round bistro table: marble top on a cast-iron foot.
function tableGeo() {
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.025, 20), '#e6e2da', 0, 0.735, 0),
    part(new THREE.CylinderGeometry(0.31, 0.31, 0.012, 20, 1, true), '#8a8680', 0, 0.72, 0),
    part(new THREE.CylinderGeometry(0.028, 0.028, 0.7, 8, 1, true), '#1e1e1e', 0, 0.37, 0),
    part(new THREE.CylinderGeometry(0.06, 0.2, 0.05, 12), '#1e1e1e', 0, 0.025, 0),
  ]);
}

// Square parasol (2.6 m), open or folded, on its weighted foot; the cloth
// white (the instance colour tints it, and darkens the pole).
function parasolGeos() {
  const pole = (h) => [part(new THREE.CylinderGeometry(0.025, 0.025, h, 8, 1, true), '#404040', 0, h / 2, 0), part(new THREE.BoxGeometry(0.5, 0.08, 0.5), '#404040', 0, 0.04, 0)];
  const s = 1.3, y0 = 2.2, y1 = 2.62;
  const cloth = new THREE.BufferGeometry();
  const pts = [], c = [[-s, -s], [s, -s], [s, s], [-s, s]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4];
    pts.push(ax, y0, az, bx, y0, bz, 0, y1, 0);
    // The valance hanging from the edge.
    pts.push(ax, y0, az, bx, y0 - 0.2, bz, bx, y0, bz, ax, y0, az, ax, y0 - 0.2, az, bx, y0 - 0.2, bz);
  }
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  cloth.computeVertexNormals();
  const open = mergeGeometries([...pole(2.66), part(cloth, '#ffffff')]);
  const folded = mergeGeometries([...pole(2.66), part(new THREE.CylinderGeometry(0.05, 0.12, 1.3, 8), '#ffffff', 0, 1.95, 0), part(new THREE.ConeGeometry(0.05, 0.1, 8), '#ffffff', 0, 2.65, 0)]);
  return { open, folded };
}

// Windbreak one metre long (scaled along x to the terrace's depth): two
// posts, the rails, a cloth panel (white, tinted per terrace).
function windbreakGeo() {
  return mergeGeometries([
    part(new THREE.CylinderGeometry(0.02, 0.02, 1.35, 6, 1, true), '#3a3a3a', 0.02, 0.675, 0),
    part(new THREE.CylinderGeometry(0.02, 0.02, 1.35, 6, 1, true), '#3a3a3a', 0.98, 0.675, 0),
    part(new THREE.BoxGeometry(1, 0.03, 0.03), '#3a3a3a', 0.5, 1.34, 0),
    part(new THREE.BoxGeometry(1, 0.03, 0.03), '#3a3a3a', 0.5, 0.06, 0),
    part(new THREE.BoxGeometry(0.96, 0.9, 0.012), '#ffffff', 0.5, 0.55, 0),
  ]);
}

function weaveTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#5a5a5a';
  g.fillRect(0, 0, 128, 128);
  // Two sets of strands under and over each other, a light and a dark one
  // (the instance colour tints both).
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const over = ((x + y) / 8) % 2 === 0;
      g.fillStyle = over ? '#f4f4f4' : '#9a9a9a';
      g.fillRect(x + 1, y + 1, 6, 6);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x + (over ? 6 : 1), y + 1, 1, 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2.5, 2.5);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---- Plan ----------------------------------------------------------------------
// The terraces of the fronts: each a list of tables (with their chairs),
// parasols and windbreaks in the world, and the benches people sit at.
function plan(world, fronts) {
  const g = world.grid;
  const walk = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  const near = (list, x, z, r) => (list || []).some((o) => Math.abs(o.x - x) < r && Math.abs(o.z - z) < r && Math.hypot(o.x - x, o.z - z) < r);
  const doors = world.entranceDoors || [];
  const out = [];
  for (const f of fronts) {
    // Those that declare a terrace in OpenStreetMap (osmShops.json "t": its
    // depth when known) always have it; the other cafés and restaurants
    // mostly do.
    const declared = f.t !== undefined;
    if (f.own || f.k === 'hotel' || !f.open || (!declared && !TRADES.has(f.g))) continue;
    const rng = makeRng(hashString('terrasse' + f.n + f.x.toFixed(1)));
    if (rng() > (declared ? 1 : 0.85)) continue;
    const tx = f.nz, tz = -f.nx;
    const P = (u, d) => [f.x + tx * u + f.nx * d, f.z + tz * u + f.nz * d];
    const h = f.w / 2;
    // Pavement in front: how far out it stays walkable, along most of the
    // front (a bollard or a post here and there only loses a table).
    const reach = [];
    for (let u = -h + 0.5; u <= h - 0.5 + 1e-6; u += 0.5) {
      let a = 0;
      for (let d = 1; d <= 12; d += 0.5) { const [x, z] = P(u, d); if (!walk(x, z)) break; a = d; }
      reach.push(a);
    }
    reach.sort((a, b) => a - b);
    const avail = reach[Math.floor(reach.length / 2)];
    // A way kept clear for the passers-by: on the narrow pavements, one row
    // of tables, the chairs against the wall.
    let D = Math.min(3.6, avail - 1.2);
    if (declared && f.t > 0) D = Math.min(D, f.t + 0.2);
    if (D < (declared ? 0.9 : 1.2)) continue;
    const style = D < 1.9 ? 'rang' : rng() < 0.55 ? 'vis' : 'rang';
    const rows = D >= 2.9 ? [1.05, 2.3] : [Math.max(0.8, Math.min(1.0, D - 0.2))];
    const step = style === 'vis' ? 1.6 : 1.3;
    const de = Math.max(-h + 0.8, Math.min(h - 0.8, f.e));
    const t = { f, week: parseHours(f.h) || usualHours(f.g), tables: [], chairs: [], parasols: [], winds: [], benches: [], cells: [] };
    t.weave = new THREE.Color().fromArray(lin(rng.pick(WEAVES)));
    const n = Math.floor((f.w - 0.8) / step);
    for (const d of rows) {
      for (let k = 0; k < n; k++) {
        const u = -h + 0.4 + step * (k + 0.5) + (f.w - 0.8 - n * step) / 2;
        if (Math.abs(u - de) < 0.95) continue;
        const [x, z] = P(u, d);
        if (!walk(x, z) || near(world.trees, x, z, 1.3) || near(world.lamps, x, z, 1.1) || near(doors, x, z, 1.6)) continue;
        const face = Math.atan2(f.nx, f.nz); // +z of an item turned out to the street
        t.tables.push({ x, z, ry: rng() * 6.28 });
        let seats;
        if (style === 'vis') {
          // Face to face along the front.
          seats = [-1, 1].map((s) => {
            const [cx, cz] = P(u + s * 0.5, d);
            return { x: cx, z: cz, h: face - s * Math.PI / 2 + (rng() - 0.5) * 0.3, ax: cx + tx * s * 0.55, az: cz + tz * s * 0.55 };
          });
        } else {
          // Side by side on the wall's side, looking at the street.
          seats = [-1, 1].map((s) => {
            const [cx, cz] = P(u + s * 0.3, d - 0.5);
            const [ax, az] = P(u + s * 0.85, d - 0.3);
            return { x: cx, z: cz, h: face + (rng() - 0.5) * 0.3, ax, az };
          });
        }
        for (const s of seats) t.chairs.push({ x: s.x, z: s.z, ry: s.h });
        t.benches.push({ x, z, ry: face, slots: seats, terrace: t, closed: true });
        t.cells.push([g.ix(x), g.iz(z)]);
      }
    }
    if (!t.tables.length) continue;
    // Parasols over the deeper terraces of cafés and bouchons, by day.
    if (f.g !== 'fastfood' && D >= 2.2 && rng() < 0.6) {
      const pc = new THREE.Color().fromArray(lin(rng.pick(CANOPIES)));
      const m = Math.max(1, Math.round(f.w / 3.2));
      for (let k = 0; k < m; k++) {
        const u = -h + (f.w * (k + 0.5)) / m, [x, z] = P(u, Math.min(D, 2.9) / 2 + 0.55);
        if (near(world.trees, x, z, 2.2) || near(world.lamps, x, z, 1.6)) continue;
        t.parasols.push({ x, z, ry: Math.atan2(f.nx, f.nz), color: pc });
      }
    }
    // Windbreaks at both ends, out from the wall.
    if (D >= 1.8 && rng() < 0.6) {
      const wc = new THREE.Color().fromArray(lin(f.L && f.L.bg ? f.L.bg : rng.pick(['#2b2b2b', '#7a1f2b', '#1f3550', '#e8e0cf'])));
      for (const s of [-1, 1]) {
        const [x, z] = P(s * (h - 0.08), 0.3);
        // Its +x runs out along the normal.
        t.winds.push({ x, z, ry: Math.atan2(-f.nz, f.nx), len: D + 0.2, color: wc });
      }
    }
    out.push(t);
  }
  return out;
}

// ---- Build ---------------------------------------------------------------------
export function buildTerraces(world, fronts) {
  const terraces = plan(world, fronts);
  const group = new THREE.Group();
  group.name = 'terraces';
  const all = (key) => terraces.flatMap((t) => t[key]);
  const chairs = all('chairs'), tables = all('tables'), parasols = all('parasols'), winds = all('winds');
  if (!tables.length) return { group, terraces, update() {} };
  const ch = chairGeos(), pa = parasolGeos();
  const caneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  const weaveMat = new THREE.MeshStandardMaterial({ map: weaveTexture(), roughness: 0.75, metalness: 0 });
  const tableMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1 });
  const clothMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const inst = (geo, mat, n) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.castShadow = true; m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    return m;
  };
  const mChair = inst(ch.frame, caneMat, chairs.length), mWeave = inst(ch.weave, weaveMat, chairs.length);
  const mTable = inst(tableGeo(), tableMat, tables.length);
  const mOpen = inst(pa.open, clothMat, parasols.length), mFold = inst(pa.folded, clothMat, parasols.length);
  const mWind = inst(windbreakGeo(), clothMat, winds.length);
  // Each terrace's items: their index in each mesh.
  let ic = 0, it = 0, ip = 0, iw = 0;
  for (const t of terraces) {
    t.ic = [ic, ic += t.chairs.length]; t.it = [it, it += t.tables.length];
    t.ip = [ip, ip += t.parasols.length]; t.iw = [iw, iw += t.winds.length];
    for (let i = t.ic[0]; i < t.ic[1]; i++) mWeave.setColorAt(i, t.weave);
    for (let i = t.ip[0]; i < t.ip[1]; i++) { mOpen.setColorAt(i, t.parasols[i - t.ip[0]].color); mFold.setColorAt(i, t.parasols[i - t.ip[0]].color); }
    for (let i = t.iw[0]; i < t.iw[1]; i++) mWind.setColorAt(i, t.winds[i - t.iw[0]].color);
  }
  const shown = new Map();
  const place = (mesh, i, o, show, sx = 1) => {
    // (hidden in place, shrunk to nothing: the instance stays in its
    // render cell, see chunker.js)
    if (!show) { mesh.setMatrixAt(i, _m.makeScale(0, 0, 0).setPosition(o.x, 0, o.z)); return; }
    shown.set(mesh, (shown.get(mesh) || 0) + 1);
    mesh.setMatrixAt(i, _m.compose(_p.set(o.x, 0, o.z), _q.setFromAxisAngle(_y, o.ry), _s.set(sx, 1, 1)));
  };
  // People sit at the open tables.
  world.benches = (world.benches || []).concat(terraces.flatMap((t) => t.benches));
  const g = world.grid;
  // A car (or a running player) sends them flying, systems/debris.js: each
  // item hides in place when knocked down, and shows again as the terrace
  // is out when it is put back. A table knocked away frees its cell.
  const show = (t, o) => {
    const open = t.state > 0, night = t.state === 2;
    if (o.kind === 'chair') { place(mChair, o.i, o, open && !o.down); place(mWeave, o.i, o, open && !o.down); }
    else if (o.kind === 'table') place(mTable, o.i, o, open && !o.down);
    else if (o.kind === 'parasol') { place(mOpen, o.i, o, open && !night && !o.down); place(mFold, o.i, o, open && night && !o.down); }
    else place(mWind, o.i, o, open && !o.down, o.len);
    for (const e of o.parts) e.im.instanceMatrix.needsUpdate = true;
  };
  for (const t of terraces) {
    const reg = (list, kind, cy, ms, i0) => list.forEach((o, j) => {
      o.i = i0 + j;
      addKnock(world, Object.assign(o, { kind, cy, terrace: t, off: true, parts: ms.map((im) => ({ im, i: o.i })), varies: kind === 'parasol',
        setDown(down) {
          this.down = down;
          show(t, this);
          if (kind !== 'table' || !t.state) return;
          const ix = g.ix(this.x), iz = g.iz(this.z), ty = g.typeI(ix, iz);
          if (down && ty === T.OBST && t.under && t.under.has(ix + ',' + iz)) g.set(ix, iz, t.under.get(ix + ',' + iz));
          else if (!down && (ty === T.OPEN || ty === T.PLAZA)) { t.under = t.under || new Map(); t.under.set(ix + ',' + iz, ty); g.set(ix, iz, T.OBST); }
        } }));
    });
    reg(t.chairs, 'chair', 0.45, [mChair, mWeave], t.ic[0]);
    reg(t.tables, 'table', 0.4, [mTable], t.it[0]);
    reg(t.parasols, 'parasol', 1.2, [mOpen, mFold], t.ip[0]);
    reg(t.winds, 'wind', 0.7, [mWind], t.iw[0]);
    // (a table's seats are given up with it)
    t.tables.forEach((o, j) => { o.seat = t.benches[j]; });
    t.chairs.forEach((o, j) => { o.seat = t.benches[j >> 1]; });
  }
  const ex = knockExtra(world);
  let key = -1;
  const api = {
    group,
    terraces,
    out: 0, // terraces out
    update(hour, wd) {
      const k = wd * 1000 + Math.floor(hour * 12);
      if (k === key) return;
      key = k;
      const night = hour < 7.5 || hour >= 20.5;
      // (Nothing set out or taken in since the last check: nothing to
      // redo. Rewriting the instances re-cut them all into cells, a hitch
      // every five minutes of game time.)
      let changed = false;
      for (const t of terraces) {
        const st = isTrading(t.week, wd, hour) ? (night ? 2 : 1) : 0;
        if (st !== t.state) { t.state = st; changed = true; }
      }
      if (!changed) return;
      this.out = 0;
      shown.clear();
      for (const t of terraces) {
        const open = isTrading(t.week, wd, hour);
        if (open) this.out++;
        // (what a car knocked over stays hidden where it stood: its piece
        // lies about, systems/debris.js)
        t.chairs.forEach((o, j) => { place(mChair, t.ic[0] + j, o, open && !o.down); place(mWeave, t.ic[0] + j, o, open && !o.down); });
        t.tables.forEach((o, j) => place(mTable, t.it[0] + j, o, open && !o.down));
        t.parasols.forEach((o, j) => { place(mOpen, t.ip[0] + j, o, open && !night && !o.down); place(mFold, t.ip[0] + j, o, open && night && !o.down); });
        t.winds.forEach((o, j) => place(mWind, t.iw[0] + j, o, open && !o.down, o.len));
        for (const o of t.chairs.concat(t.tables, t.parasols, t.winds)) o.off = !open;
        for (const b of t.benches) b.closed = !open || !!b.knocked;
        // The tables block the way while they are out (not one knocked away).
        for (const [k, [ix, iz]] of t.cells.entries()) {
          const tb = t.tables[k];
          if (tb && tb.down && open) continue;
          const ty = g.typeI(ix, iz);
          if (open && (ty === T.OPEN || ty === T.PLAZA)) { t.under = t.under || new Map(); t.under.set(ix + ',' + iz, ty); g.set(ix, iz, T.OBST); }
          else if (!open && ty === T.OBST && t.under && t.under.has(ix + ',' + iz)) g.set(ix, iz, t.under.get(ix + ',' + iz));
        }
      }
      ex.version++;
      for (const m of group.children) {
        // A mesh with nothing out is not drawn at all.
        m.visible = shown.get(m) > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      }
    },
  };
  return api;
}

