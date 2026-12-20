// The city beyond the playable streets, photographed: the hill of Fourvière
// (the basilica, the slopes, Saint-Just) as the Métropole de Lyon's 2023
// photomesh shows it (Licence Ouverte 2.0), instead of a terrain and
// buildings guessed from the survey (farCity.js keeps the rest of the ring).
//
// tools/farmesh cuts it as the photomesh does: top tiles of ~300 m (its
// pyramid's level 8, a few metres of error), each the parent of ~4 blocks of
// ~150 m that come at two levels (L0 ~1.7 m, L1 ~0.8 m). A top tile is drawn
// whole beyond TOP_R from the camera, nearer as its blocks' L0 merged in one
// model, and as its blocks one by one once one of them is within L1_R (that
// one at L1); each level is kept in place until the finer one is in: no
// holes while they stream. Over the playable land, the water and the bridges the game draws
// its own (the grid), so those triangles are dropped as a model comes in;
// near the playable land the hill comes down as the far ground does
// (farCity settle: the game's streets are level where the real ones climb a
// few metres). Everything streams from the first frame on, nearest first;
// nothing waits for it. Further out, the tops that never give way to blocks
// come merged by 800 m squares (tools/farmesh/merge.mjs: one draw each).
//
// The models are served with the street photographs (photos/<version>/far/,
// sliceBaked.json `photos`). ?sansloin: the far city as before.

import * as THREE from 'three';
import { snowOn } from './snowFx.js';
import plan from './sliceBaked.json';
import index from './farMesh.json';
import { noBend } from './relief.js';
import far from './farCity.json';
import { LANDMARK_RECTS } from './landmarks.js';
import { BLOCK_WARM, photoLoader } from './sliceBlocks.js';
import { stillTree } from '../render/matrices.js';

const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const FAR_PHOTOS = !query.has('sansloin') && (index.tops.length > 0 || (index.far || []).length > 0);
const BASE = `${import.meta.env.BASE_URL}photos/${plan.photos}/far/`;

// Where the photographs cover the ground (8 m cells, tools/farmesh/cover.mjs).
const C = index.cover;
const coverBits = (() => {
  const bin = atob(C.bits), out = new Uint8Array(C.nx * C.nz);
  for (let i = 0; i < out.length; i++) out[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return out;
})();
// Whether the far photographs stand over a point (and `m` metres round it).
export function farCovered(x, z, m = 0) {
  if (!FAR_PHOTOS) return false;
  const i0 = Math.floor((x - m - C.x0) / C.step), i1 = Math.floor((x + m - C.x0) / C.step);
  const j0 = Math.floor((z - m - C.z0) / C.step), j1 = Math.floor((z + m - C.z0) / C.step);
  if (i0 < 0 || j0 < 0 || i1 >= C.nx || j1 >= C.nz) return false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!coverBits[j * C.nx + i]) return false;
  return true;
}

// The metal tower's lattice is too fine for the photomesh (a dark blob of
// it): farCity.js draws it, its photographed lump is dropped.
const TOWER = { x: -1112.5, z: 26.3, r: 9, y: 119 };

// The pieces the cut leaves hanging in the air. Where the game draws its own
// ground, a model loses its triangles; what stood on that ground (a tree's
// crown, a lamp, the edge of a roof) can be left whole above the far ground
// still there, a dark shard in the sky (quai Gailleton by the Rhône's lower
// quay, the Saône banks). Kept triangles (`kept`: offsets in `idx`) joined
// by shared corners (positions welded at 2 cm, the pictures' seams split
// them) make pieces; a piece the cut touched (`cut`: per vertex), smaller
// than a block (60 m, 3,000 triangles), whose lowest point is more than
// 2.5 m above another piece's ground under it (8 m cells, not over the
// water) goes. Returns per kept triangle 1 to drop, or null.
const HANG = { cell: 8, above: 2.5, size: 60, tris: 3000 };
function hanging(pos, idx, kept, cut, water) {
  // (only near the cut: a piece it touched, no wider than HANG.size, lies
  // within that of a cut corner; a piece reaching the edge of that box may
  // go on beyond it, and stays)
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < cut.length; i++) if (cut[i]) {
    const x = pos[i * 3], z = pos[i * 3 + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const R = HANG.size + 4;
  x0 -= R; z0 -= R; x1 += R; z1 += R;
  const inBox = (i) => pos[i * 3] > x0 && pos[i * 3] < x1 && pos[i * 3 + 2] > z0 && pos[i * 3 + 2] < z1;
  const near = [], edge = [];
  for (let j = 0; j < kept.length; j++) {
    const k = kept[j], a = inBox(idx[k]), b = inBox(idx[k + 1]), c = inBox(idx[k + 2]);
    if (a || b || c) { near.push(j); edge.push(!(a && b && c)); }
  }
  if (!near.length) return null;
  // (corners welded at 2 cm, as numbers: x and z within ±2.6 km, y ±160 m)
  const wid = new Map(), id = (i) => {
    const key = ((Math.round(pos[i * 3] * 50) + 131072) * 262144 + Math.round(pos[i * 3 + 2] * 50) + 131072) * 16384 + Math.round(pos[i * 3 + 1] * 50) + 8192;
    let w = wid.get(key);
    if (w === undefined) wid.set(key, (w = wid.size));
    return w;
  };
  const tri = new Int32Array(near.length * 3);
  near.forEach((j, t) => { const k = kept[j]; tri[t * 3] = id(idx[k]); tri[t * 3 + 1] = id(idx[k + 1]); tri[t * 3 + 2] = id(idx[k + 2]); });
  const cutW = new Uint8Array(wid.size);
  near.forEach((j, t) => { const k = kept[j]; for (let q = 0; q < 3; q++) if (cut[idx[k + q]]) cutW[tri[t * 3 + q]] = 1; });
  // (a corner of a cut triangle not shared by a kept one has no id: look it up)
  for (let i = 0; i < cut.length; i++) if (cut[i] && inBox(i)) {
    const key = ((Math.round(pos[i * 3] * 50) + 131072) * 262144 + Math.round(pos[i * 3 + 2] * 50) + 131072) * 16384 + Math.round(pos[i * 3 + 1] * 50) + 8192;
    const w = wid.get(key);
    if (w !== undefined) cutW[w] = 1;
  }
  const par = new Int32Array(wid.size);
  for (let i = 0; i < par.length; i++) par[i] = i;
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < near.length; t++) {
    const a = find(tri[t * 3]), b = find(tri[t * 3 + 1]), c = find(tri[t * 3 + 2]);
    par[a] = c; par[b] = c;
  }
  // (each piece: lowest point, box, triangles, touched by the cut, at the edge)
  const pieces = new Map(), of = new Int32Array(near.length), list = [];
  for (let t = 0; t < near.length; t++) {
    const r = find(tri[t * 3]);
    let p = pieces.get(r);
    if (!p) { pieces.set(r, (p = { id: list.length, t: 0, cut: false, edge: false, y: Infinity, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity })); list.push(p); }
    of[t] = p.id;
    p.t++;
    if (edge[t]) p.edge = true;
    const k = kept[near[t]];
    for (let q = 0; q < 3; q++) {
      const i = idx[k + q], x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (cutW[tri[t * 3 + q]]) p.cut = true;
      if (y < p.y) p.y = y;
      if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x;
      if (z < p.z0) p.z0 = z; if (z > p.z1) p.z1 = z;
    }
  }
  const doubt = list.filter((p) => p.cut && !p.edge && p.t <= HANG.tris && Math.max(p.x1 - p.x0, p.z1 - p.z0) <= HANG.size);
  if (!doubt.length) return null;
  // (per 8 m cell the lowest point and its piece, and the lowest of another
  // piece; not over the water)
  const S = HANG.cell, ground = new Map(), cell = (x, z) => (Math.floor(x / S) + 4096) * 8192 + Math.floor(z / S) + 4096;
  for (let t = 0; t < near.length; t++) {
    const k = kept[near[t]], a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    if (water((pos[a] + pos[b] + pos[c]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3)) continue;
    const pid = of[t];
    for (const v of [a, b, c]) {
      const key = cell(pos[v], pos[v + 2]), y = pos[v + 1];
      let g = ground.get(key);
      if (!g) ground.set(key, (g = [Infinity, -1, Infinity]));
      if (y < g[0]) { if (g[1] !== pid) g[2] = g[0]; g[0] = y; g[1] = pid; } else if (pid !== g[1] && y < g[2]) g[2] = y;
    }
  }
  const gone = new Uint8Array(list.length);
  let any = false;
  for (const p of doubt) {
    let gy = Infinity;
    for (let i = Math.floor(p.x0 / S); i <= Math.floor(p.x1 / S); i++)
      for (let j = Math.floor(p.z0 / S); j <= Math.floor(p.z1 / S); j++) {
        const g = ground.get((i + 4096) * 8192 + j + 4096);
        if (g) gy = Math.min(gy, g[1] === p.id ? g[2] : g[0]);
      }
    if (p.y > gy + HANG.above) { gone[p.id] = 1; any = true; }
  }
  if (!any) return null;
  const out = new Uint8Array(kept.length);
  for (let t = 0; t < near.length; t++) if (gone[of[t]]) out[near[t]] = 1;
  return out;
}

const TOP_R = 700, TOP_BACK = 820; // (blocks within TOP_R of a top tile, the top again beyond TOP_BACK)
const L1_R = 260, L1_BACK = 340;
const AT_ONCE = 2;

export function buildFarMesh(world, settleAt) {
  if (!FAR_PHOTOS) return null;
  const loader = photoLoader(world.renderer);
  const group = new THREE.Group();
  group.name = 'farPhotos';
  stillTree(group); // (nothing in it moves once in place: matrices.js)
  world.scene.add(group);

  // What the game draws itself: its grid but the far banks (offLand), and
  // the rivers it knows with their bridges (riverScene.js), rasterised.
  const g = world.grid;
  const W = (() => {
    const PX = 4;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const ring of far.rivers.water) for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    const w = Math.ceil((x1 - x0) / PX) + 1, h = Math.ceil((z1 - z0) / PX) + 1, bits = new Uint8Array(w * h);
    const fill = (ring, val) => {
      for (let j = 0; j < h; j++) {
        const z = z0 + (j + 0.5) * PX, xs = [];
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
          const [xi, zi] = ring[i], [xk, zk] = ring[k];
          if ((zi > z) !== (zk > z)) xs.push(xi + ((z - zi) * (xk - xi)) / (zk - zi));
        }
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          const i0 = Math.max(0, Math.ceil((xs[q] - x0) / PX - 0.5)), i1 = Math.min(w - 1, Math.floor((xs[q + 1] - x0) / PX - 0.5));
          for (let i = i0; i <= i1; i++) bits[j * w + i] = val;
        }
      }
    };
    far.rivers.water.forEach((ring, k) => { fill(ring, 1); for (const hole of far.rivers.holes[k]) fill(hole, 0); });
    return { x0, z0, w, h, PX, bits };
  })();
  const water = (x, z) => {
    const i = Math.floor((x - W.x0) / W.PX), j = Math.floor((z - W.z0) / W.PX);
    return i >= 0 && j >= 0 && i < W.w && j < W.h && W.bits[j * W.w + i] === 1;
  };
  // (the landmarks off the land, the Roman theatres: baked from the finest
  // tiles, tools/landmarks, and drawn by landmarks.js)
  const landmark = (x, z) => LANDMARK_RECTS.some((r) => {
    const dx = x - r.x, dz = z - r.z, n = dx * r.nx + dz * r.nz, e = -dx * r.nz + dz * r.nx;
    return Math.abs(e) <= r.he && Math.abs(n) <= r.hn;
  });
  const gameOwns = (x, z) => {
    if (water(x, z) || landmark(x, z)) return true;
    const ix = g.ix(x), iz = g.iz(z);
    if (ix < 0 || iz < 0 || ix >= g.w || iz >= g.h) return false;
    return !world.offLand[iz * g.w + ix];
  };

  // Each model: { file, state 0 out / 1 loading / 2 in / 3 failed, scene }.
  const models = new Map();
  const model = (file) => {
    if (!models.has(file)) models.set(file, { file, state: 0, scene: null });
    return models.get(file);
  };
  // (the top tiles further out, merged by tools/farmesh/merge.mjs: always drawn)
  const farGroups = (index.far || []).map((f) => ({ box: f.box, m: model(f.id) }));
  const tops = index.tops.map((t) => ({ ...t, ids: t.blocks, m: model(t.id), mm: t.mid ? model(`${t.id}-m`) : null, blocks: [], mode: 'top' }));
  // (a block wholly over the game's own ground draws nothing: never loaded)
  const empty = (box) => {
    for (let z = box[1] + 4; z < box[3]; z += 8) for (let x = box[0] + 4; x < box[2]; x += 8) if (!gameOwns(x, z)) return false;
    return true;
  };
  const byId = new Map(index.blocks.filter((b) => !empty(b.box)).map((b) => [b.id, b]));
  for (const t of tops)
    for (const id of t.ids) {
      const b = byId.get(id);
      if (!b) continue; // (empty: its top tile's share of it, clipped, is enough)
      t.blocks.push({ ...b, m0: model(`${id}-0`), m1: b.l1 ? model(`${id}-1`) : null, fine: false });
    }

  // A model in: positions out of their quantization into the game frame,
  // the triangles over the game's own ground dropped, the foot of the hill
  // brought down to the level streets.
  const setUp = (sc) => {
    sc.updateMatrixWorld(true);
    const meshes = [];
    sc.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const m of meshes) {
      const src = m.geometry.attributes.position, n = src.count;
      const pos = new Float32Array(n * 3), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(src, i).applyMatrix4(m.matrixWorld);
        pos[i * 3] = v.x; pos[i * 3 + 1] = v.y - settleAt(v.x, v.z); pos[i * 3 + 2] = v.z;
      }
      const idx = m.geometry.index.array, kept = [];
      let cut = null;
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
        const cx = (pos[a] + pos[b] + pos[c]) / 3, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
        if (gameOwns(cx, cz)) {
          if (!cut) cut = new Uint8Array(n);
          cut[idx[k]] = cut[idx[k + 1]] = cut[idx[k + 2]] = 1;
          continue;
        }
        if (Math.hypot(cx - TOWER.x, cz - TOWER.z) < TOWER.r && (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3 > TOWER.y) continue;
        kept.push(k);
      }
      const keep = [];
      const hang = cut ? hanging(pos, idx, kept, cut, water) : null;
      for (let j = 0; j < kept.length; j++) {
        if (hang && hang[j]) continue;
        const k = kept[j];
        keep.push(idx[k], idx[k + 1], idx[k + 2]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', m.geometry.attributes.uv);
      geo.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(keep, 1) : new THREE.Uint16BufferAttribute(keep, 1));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      m.geometry.dispose();
      m.geometry = geo;
      m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
      m.parent.remove(m);
      const mat = m.material;
      mat.roughness = 0.92;
      mat.metalness = 0;
      if (mat.map) mat.map.anisotropy = 4;
      noBend(mat);
      snowOn(mat, 'uSnowRoof', 'roof'); // (snow on the roofs: systems/snow.js)
      m.castShadow = false;
      m.receiveShadow = false;
      m.visible = keep.length > 0;
    }
    const out = new THREE.Group();
    for (const m of meshes) out.add(m);
    out.visible = false;
    return out;
  };
  const release = (md) => {
    if (!md.scene) return;
    group.remove(md.scene);
    md.scene.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.dispose();
      if (m.material.map) m.material.map.dispose();
      m.material.dispose();
    });
    md.scene = null;
  };
  let loading = 0;
  const load = async (md) => {
    md.state = 1; loading++;
    try {
      const gltf = await loader.loadAsync(`${BASE}${md.file}.glb`);
      if (md.state !== 1) return;
      const sc = setUp(gltf.scene);
      if (BLOCK_WARM.fn) { try { await BLOCK_WARM.fn(sc); } catch (e) { /* made at its first draw */ } }
      if (md.state !== 1) { md.scene = sc; release(md); return; }
      group.add(sc);
      sc.updateMatrixWorld(true);
      md.scene = sc;
      md.state = 2;
    } catch (e) {
      md.state = 3;
      console.warn(`Ville lointaine ${md.file} non chargée :`, e && e.message ? e.message : e);
    } finally {
      loading--;
    }
  };
  const drop = (md) => { if (md.state === 2) release(md); md.state = 0; };
  const dist = (box, p) => Math.hypot(Math.max(box[0] - p.x, 0, p.x - box[2]), Math.max(box[1] - p.z, 0, p.z - box[3]));
  const ready = (md) => md && md.state === 2;

  // Which models each tile wants, which show, which load next. A top tile
  // is in one of three modes: 'top' (far: itself), 'mid' (its blocks' L0
  // merged in one model, tools/farmesh/merge.mjs) or 'blocks' (one of its
  // blocks within L1_R: each block, L1 near, L0 further). The model of the
  // mode shows once in (and all of a tile's blocks are in); meanwhile the
  // coarser one stays.
  const pump = (p) => {
    const want = [];
    for (const f of farGroups) {
      if (f.m.state === 0) want.push([dist(f.box, p), f.m]);
      if (f.m.scene) f.m.scene.visible = true;
    }
    for (const t of tops) {
      const d = dist(t.box, p);
      const near = t.mode === 'top' ? d < TOP_R : d < TOP_BACK;
      let fineAny = false;
      for (const b of t.blocks) {
        const db = dist(b.box, p);
        b.fine = near && !!b.m1 && (b.fine ? db < L1_BACK : db < L1_R);
        if (b.fine) fineAny = true;
      }
      t.mode = !near ? 'top' : fineAny || !t.mid ? 'blocks' : 'mid';
      if (t.m.state === 0) want.push([d - 300, t.m]); // (a top a little before what is round it)
      if (t.mm) {
        if (t.mode !== 'top' && t.mm.state === 0) want.push([d - 1, t.mm]);
        if (t.mode === 'top' && t.mm.state === 2 && d > TOP_BACK + 150) drop(t.mm);
      }
      let allIn = t.blocks.length > 0;
      for (const b of t.blocks) {
        const db = dist(b.box, p);
        if (t.mode !== 'blocks') {
          if (b.m0.state === 2 && (t.mode === 'top' || db > L1_BACK + 60)) drop(b.m0);
          if (b.m1 && b.m1.state === 2) drop(b.m1);
          continue;
        }
        if (b.m0.state === 0 && !(b.fine && ready(b.m1))) want.push([db, b.m0]);
        if (b.fine && b.m1.state === 0) want.push([db - 1, b.m1]);
        if (!b.fine && b.m1 && b.m1.state === 2 && db > L1_BACK + 60) drop(b.m1);
        if (!(b.fine ? ready(b.m1) || ready(b.m0) : ready(b.m0))) allIn = false;
      }
      const showBlocks = t.mode === 'blocks' && allIn;
      const showMid = !showBlocks && t.mode !== 'top' && ready(t.mm);
      if (t.m.scene) t.m.scene.visible = !showBlocks && !showMid;
      if (t.mm && t.mm.scene) t.mm.scene.visible = showMid;
      for (const b of t.blocks) {
        const fine = showBlocks && b.fine && ready(b.m1);
        if (b.m1 && b.m1.scene) b.m1.scene.visible = fine;
        if (b.m0.scene) b.m0.scene.visible = showBlocks && !fine;
      }
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, md] of want) {
      if (loading >= AT_ONCE) break;
      load(md).then(() => pump(last));
    }
  };
  // (nothing before the game's first frame: the start's own blocks first, sliceBlocks.js)
  let last = { x: 10, z: 0 }, timer = 0;
  return {
    group,
    update(pos, dt) {
      last = { x: pos.x, z: pos.z };
      timer -= Number.isFinite(dt) ? dt : 1;
      if (timer > 0) return;
      timer = 0.4;
      pump(last);
    },
    loaded: () => [...models.values()].filter((m) => m.state === 2).length,
    triangles: () => {
      let n = 0;
      group.traverse((o) => { if (o.isMesh && o.visible && o.parent.visible) n += o.geometry.index.count / 3; });
      return n;
    },
  };
}
