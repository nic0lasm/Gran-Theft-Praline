// Relief on the procedural blocks and crisp paint on the roads: hipped tiled
// roofs with chimney stacks, roof cornices, a string course over the shops,
// stone balconies with wrought-iron railings on the facades that face a
// street, and road markings (centre dashes, zebra crossings) drawn as
// geometry instead of being baked into the blurry ground texture.

import * as THREE from 'three';
import { Grid, T } from './grid.js';
import { FLOOR_H, GROUND_H } from './textures.js';
import { makeRng, Grow } from '../util.js';
import { applyPaintGrain } from './groundDetail.js';
import { addGlbDetail } from './glbDetail.js';
import { fadeNear, fadeDepth, tintFar } from './sliceBlocks.js';
import { addStacks, addBlindWalls } from './roofs.js';
import { laneLines, stopSpan } from './bellecourLanes.js';

const ZINC = [0.64, 0.68, 0.74];
const TILES = [[0.92, 0.56, 0.42], [0.86, 0.5, 0.38], [0.95, 0.63, 0.47], [0.8, 0.52, 0.42]];

// ---- Roofs --------------------------------------------------------------------
// A hipped roof on every block (zinc on the Bellecour facades, Roman tiles
// elsewhere). Triangles go into the building batch (roof material).
export function addRoofs(batch, blocks) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tri = (a, b, c, info) => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    if (n.y < 0) { n.negate(); batch.addRoofTri([a, c, b], n, info); } else batch.addRoofTri([a, b, c], n, info);
  };
  for (const b of blocks) {
    const rng = makeRng(Math.floor(b.x0 * 13 + b.z0 * 7));
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    const short = Math.min(w, d);
    const rise = Math.min(3.6, Math.max(1.8, short * 0.26));
    b.rise = rise;
    const info = { ...b.info, roof: b.info.style === 2 ? ZINC : TILES[Math.floor(rng() * TILES.length)] };
    const h = b.h, top = h + rise, s = short / 2;
    if (w >= d) {
      const zc = (b.z0 + b.z1) / 2, ra = b.x0 + s, rb = b.x1 - s;
      tri(V(b.x0, h, b.z0), V(b.x1, h, b.z0), V(rb, top, zc), info);
      tri(V(b.x0, h, b.z0), V(rb, top, zc), V(ra, top, zc), info);
      tri(V(b.x1, h, b.z1), V(b.x0, h, b.z1), V(ra, top, zc), info);
      tri(V(b.x1, h, b.z1), V(ra, top, zc), V(rb, top, zc), info);
      tri(V(b.x0, h, b.z1), V(b.x0, h, b.z0), V(ra, top, zc), info);
      tri(V(b.x1, h, b.z0), V(b.x1, h, b.z1), V(rb, top, zc), info);
    } else {
      const xc = (b.x0 + b.x1) / 2, ra = b.z0 + s, rb = b.z1 - s;
      tri(V(b.x0, h, b.z1), V(b.x0, h, b.z0), V(xc, top, ra), info);
      tri(V(b.x0, h, b.z1), V(xc, top, ra), V(xc, top, rb), info);
      tri(V(b.x1, h, b.z0), V(b.x1, h, b.z1), V(xc, top, rb), info);
      tri(V(b.x1, h, b.z0), V(xc, top, rb), V(xc, top, ra), info);
      tri(V(b.x0, h, b.z0), V(b.x1, h, b.z0), V(xc, top, ra), info);
      tri(V(b.x1, h, b.z1), V(b.x0, h, b.z1), V(xc, top, rb), info);
    }
  }
}

// ---- Geometry accumulator -------------------------------------------------------
class Acc {
  // near: set while adding the parts that give way to a photographed block
  // when it is far: its number (sliceBlocks.js).
  // tinted: each vertex also carries `far`, [r, g, b, slot] (0 0 0 0 when
  // null): the colour it takes as the block of that slot fades to its
  // photograph (sliceBlocks.js tintFar).
  // (floats in Grow chunks, not arrays of doubles: millions of vertices)
  constructor(tinted = false) { this.pos = new Grow(); this.nor = new Grow(); this.uv = new Grow(); this.col = new Grow(); this.nr = new Grow(); this.tf = new Grow(); this.anyNear = false; this.near = 0; this.far = null; this.tinted = tinted; }
  quad(a, b, c, d, n, uvs, col) {
    for (const [p, t] of [[a, uvs[0]], [b, uvs[1]], [c, uvs[2]], [a, uvs[0]], [c, uvs[2]], [d, uvs[3]]]) {
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(t[0], t[1]);
      if (col) this.col.push(col[0], col[1], col[2]);
      this.nr.push(this.near);
      if (this.near) this.anyNear = true;
      if (this.tinted) { const f = this.far || [0, 0, 0, 0]; this.tf.push(f[0], f[1], f[2], f[3]); }
    }
  }
  // Axis-aligned box, uv in metres (u along x or z, v up).
  box(x0, y0, z0, x1, y1, z1, col) {
    const s = 0.5;
    const f = [
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], x0, x1, y0, y1],
      [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], x1, x0, y0, y1],
      [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], z1, z0, y0, y1],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], z0, z1, y0, y1],
      [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], x0, x1, z1, z0],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], x0, x1, z0, z1],
    ];
    for (const [a, b, c, d, n, u0, u1, v0, v1] of f) this.quad(a, b, c, d, n, [[u0 * s, v0 * s], [u1 * s, v0 * s], [u1 * s, v1 * s], [u0 * s, v1 * s]], col);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    // (normals in bytes, colours too when none passes 1: nothing reads
    // them on the CPU, a third of the floats' memory)
    const bytes = (gr, T, k) => {
      const out = new T(gr.length);
      let o = 0;
      const put = (c, n) => { for (let i = 0; i < n; i++) out[o++] = Math.round(c[i] * k); };
      for (const c of gr.full) put(c, c.length);
      put(gr.a, gr.n);
      return out;
    };
    const max = (gr) => { let m = -Infinity; for (const c of [...gr.full, gr.a.subarray(0, gr.n)]) for (let i = 0; i < c.length; i++) if (c[i] > m) m = c[i]; return m; };
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.take(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(bytes(this.nor, Int8Array, 127), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.take(), 2));
    if (this.col.length) g.setAttribute('color', max(this.col) <= 1 ? new THREE.BufferAttribute(bytes(this.col, Uint8Array, 255), 3, true) : new THREE.BufferAttribute(this.col.take(), 3));
    if (this.anyNear) g.setAttribute('aNear', new THREE.BufferAttribute(this.nr.take(), 1));
    if (this.tinted && this.tf.length) g.setAttribute('aTint', new THREE.BufferAttribute(this.tf.take(), 4));
    for (const gr of [this.pos, this.nor, this.uv, this.col, this.nr, this.tf]) gr.release();
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

function canvasTexture(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function stoneTexture() {
  const rng = makeRng(77);
  return canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#eee8dc'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 2500; k++) {
      const v = 200 + Math.floor(rng() * 55);
      c.fillStyle = `rgba(${v},${v - 6},${v - 14},0.5)`;
      c.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
    }
    c.fillStyle = 'rgba(90,80,70,0.25)';
    c.fillRect(0, h - 2, w, 2);
  });
}

// Wrought iron: rails, bars, and a row of scrolls (alpha-tested).
function railingTexture() {
  return canvasTexture(256, 96, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = '#fff'; c.fillStyle = '#fff';
    c.fillRect(0, 0, w, 7); c.fillRect(0, h - 6, w, 6); c.fillRect(0, h * 0.62, w, 3);
    c.lineWidth = 3;
    for (let x = 4; x < w; x += 16) { c.beginPath(); c.moveTo(x, 6); c.lineTo(x, h); c.stroke(); }
    c.lineWidth = 2.2;
    for (let x = 12; x < w; x += 32) {
      c.beginPath(); c.arc(x, h * 0.36, 9, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(x + 16, h * 0.8, 6, 0, Math.PI * 2); c.stroke();
    }
  });
}

// ---- Facades ----------------------------------------------------------------
// For each side of each block, keep the runs that face a street (the cell
// 1.5 m outside is not a building), then add the relief along them.
export function buildFacadeDetail(world) {
  const g = world.grid;
  const stone = new Acc(), iron = new Acc();
  const brick = [0.62, 0.42, 0.36];
  for (const b of world.blocks) {
    const tint = b.info.tint.map((v) => Math.min(1, v * 1.04));
    const sides = [
      { n: [0, -1], a0: b.x0, a1: b.x1, c: b.z0, ax: 'x' },
      { n: [0, 1], a0: b.x0, a1: b.x1, c: b.z1, ax: 'x' },
      { n: [-1, 0], a0: b.z0, a1: b.z1, c: b.x0, ax: 'z' },
      { n: [1, 0], a0: b.z0, a1: b.z1, c: b.x1, ax: 'z' },
    ];
    for (const sd of sides) {
      const runs = [];
      let start = null;
      for (let a = sd.a0 + 0.5; a < sd.a1; a += 1) {
        const x = sd.ax === 'x' ? a : sd.c + sd.n[0] * 1.5, z = sd.ax === 'x' ? sd.c + sd.n[1] * 1.5 : a;
        const open = g.type(x, z) !== T.BUILD;
        if (open && start === null) start = a - 0.5;
        if (!open && start !== null) { runs.push([start, a - 0.5]); start = null; }
      }
      if (start !== null) runs.push([start, sd.a1]);
      for (let [r0, r1] of runs) {
        if (r1 - r0 < 2) continue;
        r0 = Math.max(sd.a0, r0); r1 = Math.min(sd.a1, r1);
        // Slab from the wall outwards by `out`, between y0 and y1, along [p0, p1].
        const slab = (acc, p0, p1, out, y0, y1, col) => {
          const o0 = sd.c, o1 = sd.c + (sd.n[0] + sd.n[1]) * out;
          if (sd.ax === 'x') acc.box(p0, y0, Math.min(o0, o1), p1, y1, Math.max(o0, o1), col);
          else acc.box(Math.min(o0, o1), y0, p0, Math.max(o0, o1), y1, p1, col);
        };
        const ext = (e) => [r0 - (r0 <= sd.a0 + 0.01 ? e : 0), r1 + (r1 >= sd.a1 - 0.01 ? e : 0)];
        stone.near = iron.near = 0;
        // Roof cornice: a deep moulding and a thinner cap.
        let [p0, p1] = ext(0.45);
        slab(stone, p0, p1, 0.45, b.h - 0.5, b.h - 0.12, tint);
        [p0, p1] = ext(0.6);
        slab(stone, p0, p1, 0.6, b.h - 0.12, b.h + 0.02, tint);
        // String course over the shops.
        [p0, p1] = ext(0.16);
        slab(stone, p0, p1, 0.16, GROUND_H + 0.02, GROUND_H + 0.28, tint);
        // Balconies: the noble floor (and every fourth floor) on stone
        // facades, as painted on the texture behind.
        if (b.info.style === 1) continue;
        for (let k = 0; ; k++) {
          const isBal = b.info.style === 2 ? k % 4 === 0 : k % 4 === 0 || k % 4 === 3;
          const base = GROUND_H + k * FLOOR_H + (b.info.style === 2 ? 0.58 : 0.7);
          if (base + 1.6 > b.h - 0.5) break;
          if (!isBal) continue;
          const q0 = r0 + 0.35, q1 = r1 - 0.35;
          if (q1 - q0 < 1.5) continue;
          slab(stone, q0, q1, 0.62, base - 0.14, base, tint);
          // Corbels under the slab, every bay.
          for (let a = q0 + 0.4; a < q1 - 0.2; a += 3.3) slab(stone, a - 0.09, a + 0.09, 0.5, base - 0.42, base - 0.14, tint);
          // Railing: front and the two returns.
          const out = (sd.n[0] + sd.n[1]) * 0.6;
          const y0 = base, y1 = base + 0.95;
          if (sd.ax === 'x') {
            const z = sd.c + out, nz = sd.n[1];
            iron.quad([q0, y0, z], [q1, y0, z], [q1, y1, z], [q0, y1, z], [0, 0, nz], [[q0, 0], [q1, 0], [q1, 1], [q0, 1]]);
            for (const q of [q0, q1]) iron.quad([q, y0, sd.c], [q, y0, z], [q, y1, z], [q, y1, sd.c], [1, 0, 0], [[0, 0], [0.6, 0], [0.6, 1], [0, 1]]);
          } else {
            const x = sd.c + out, nx = sd.n[0];
            iron.quad([x, y0, q0], [x, y0, q1], [x, y1, q1], [x, y1, q0], [nx, 0, 0], [[q0, 0], [q1, 0], [q1, 1], [q0, 1]]);
            for (const q of [q0, q1]) iron.quad([sd.c, y0, q], [x, y0, q], [x, y1, q], [sd.c, y1, q], [0, 0, 1], [[0, 0], [0.6, 0], [0.6, 1], [0, 1]]);
          }
        }
      }
    }
    stone.near = iron.near = 0;
    // Chimney stacks along the ridge, a cap and two pots each.
    const rng = makeRng(Math.floor(b.x1 * 31 + b.z1 * 17));
    const alongX = b.ridgeAlongX ?? b.x1 - b.x0 >= b.z1 - b.z0;
    const n = 1 + Math.floor(rng() * 3);
    const rise = b.rise || 2;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n + (rng() - 0.5) * 0.15;
      const cx = alongX ? b.x0 + (b.x1 - b.x0) * t : (b.x0 + b.x1) / 2 + (rng() - 0.5) * 2;
      const cz = alongX ? (b.z0 + b.z1) / 2 + (rng() - 0.5) * 2 : b.z0 + (b.z1 - b.z0) * t;
      const top = b.h + rise + 0.6 + rng() * 0.8;
      const hw = 0.3 + rng() * 0.35, hd = 0.25;
      const col = rng() < 0.5 ? brick : tint;
      if (alongX) stone.box(cx - hw, b.h + rise * 0.4, cz - hd, cx + hw, top, cz + hd, col);
      else stone.box(cx - hd, b.h + rise * 0.4, cz - hw, cx + hd, top, cz + hw, col);
      stone.box(cx - (alongX ? hw : hd) - 0.06, top, cz - (alongX ? hd : hw) - 0.06, cx + (alongX ? hw : hd) + 0.06, top + 0.1, cz + (alongX ? hd : hw) + 0.06, tint);
      for (const s of [-0.5, 0.5]) {
        const px = cx + (alongX ? s * hw : 0), pz = cz + (alongX ? 0 : s * hw);
        stone.box(px - 0.08, top + 0.1, pz - 0.08, px + 0.08, top + 0.42, pz + 0.08, [0.72, 0.45, 0.35]);
      }
    }
  }
  // The same relief on the real buildings of the slice.
  if (world.glbBottoms) addGlbDetail(world, stone, iron, world.glbBottoms.filter((e) => !e.info.landmark), world.glbTops.filter((e) => !e.info.landmark));
  // Chimney stacks on the real roofs of the slice.
  if (world.roofStacks) addStacks(stone, world.roofStacks);
  // Blind party walls rising over a lower neighbour (those over a hole of a
  // photographed block apart: their colour fades to the photograph's).
  const fills = new Acc(true);
  if (world.blindWalls) {
    addBlindWalls(stone, world.blindWalls.filter((b) => !b.far));
    addBlindWalls(fills, world.blindWalls.filter((b) => b.far));
  }
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTexture(), vertexColors: true, roughness: 0.88 });
  const s = stone.mesh(stoneMat);
  s.castShadow = true; s.receiveShadow = true;
  const ironMat = new THREE.MeshStandardMaterial({ map: railingTexture(), color: 0x26292c, metalness: 0.55, roughness: 0.45, alphaTest: 0.5, side: THREE.DoubleSide });
  const i = iron.mesh(ironMat);
  // (cornices, balconies and stacks of the photographed blocks give way to
  // them further out: sliceBlocks.js)
  if (s.geometry.attributes.aNear) { fadeNear(stoneMat, 'near'); s.customDepthMaterial = fadeDepth('near'); }
  if (i.geometry.attributes.aNear) fadeNear(ironMat, 'near');
  i.castShadow = true;
  s.userData.freeCpu = i.userData.freeCpu = true; // (chunker.js)
  // (beyond these a cornice or a sill is a pixel, a railing less: not drawn
  // in the view, chunker.js)
  s.userData.cullAt = 500;
  i.userData.cullAt = 300;
  world.scene.add(s, i);
  if (fills.pos.length) {
    const fillMat = new THREE.MeshStandardMaterial({ map: stoneMat.map, vertexColors: true, roughness: 0.88 });
    const f = fills.mesh(fillMat);
    f.castShadow = true; f.receiveShadow = true;
    if (f.geometry.attributes.aNear) { fadeNear(fillMat, 'near'); f.customDepthMaterial = fadeDepth('near'); }
    tintFar(fillMat);
    f.userData.freeCpu = true;
    world.scene.add(f);
  }
  return { stone: s, iron: i };
}

// ---- Road markings ------------------------------------------------------------
// Each straight road of the layout gets centre dashes; where two roads
// cross, the dashes stop and zebra crossings are painted on each arm.
export function buildRoadMarkings(world) {
  const rects = world.roadRects.filter((r) => Math.min(r.x1 - r.x0, r.z1 - r.z0) >= 8);
  const g = world.grid;
  const acc = new Acc();
  const Y = 0.018;
  const flat = (x0, z0, x1, z1) => {
    if (x1 - x0 < 0.05 || z1 - z0 < 0.05) return;
    acc.quad([x0, Y, z1], [x1, Y, z1], [x1, Y, z0], [x0, Y, z0], [0, 1, 0], [[x0 / 4, z1 / 4], [x1 / 4, z1 / 4], [x1 / 4, z0 / 4], [x0 / 4, z0 / 4]]);
  };
  const isRoad = (x, z) => g.type(x, z) === T.ROAD;
  for (const r of rects) {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    const a0 = alongX ? r.x0 : r.z0, a1 = alongX ? r.x1 : r.z1;
    const c0 = alongX ? r.z0 : r.x0, c1 = alongX ? r.z1 : r.x1;
    const mid = (c0 + c1) / 2;
    // Crossings: other rects running the other way that overlap this one.
    const cross = [];
    for (const o of rects) {
      if (o === r) continue;
      const oAlongX = o.x1 - o.x0 >= o.z1 - o.z0;
      if (oAlongX === alongX) continue;
      const b0 = alongX ? o.x0 : o.z0, b1 = alongX ? o.x1 : o.z1;
      const d0 = alongX ? o.z0 : o.x0, d1 = alongX ? o.z1 : o.x1;
      if (b1 < a0 - 0.5 || b0 > a1 + 0.5 || d1 < c0 - 0.5 || d0 > c1 + 0.5) continue;
      cross.push([Math.max(a0, b0), Math.min(a1, b1)]);
    }
    cross.sort((p, q) => p[0] - q[0]);
    const blocked = (a) => cross.some(([b0, b1]) => a > b0 - 7 && a < b1 + 7);
    const P = (a, c) => (alongX ? [a, c] : [c, a]);
    // Centre dashes (3 m paint, 5 m gap), only on real carriageway; the
    // streets round Bellecour get their real lanes (bellecourLanes.js).
    const laned = (x, z) => (world.lanes || []).some((S) => x >= S.x0 && x <= S.x1 && z >= S.z0 && z <= S.z1);
    for (let a = a0 + 2; a + 3 < a1; a += 8) {
      if (blocked(a) || blocked(a + 3)) continue;
      const [x, z] = P(a + 1.5, mid);
      if (!isRoad(x, z) || laned(x, z)) continue;
      const [xa, za] = P(a, mid - 0.075), [xb, zb] = P(a + 3, mid + 0.075);
      flat(Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb));
    }
    // Zebra crossings on both sides of each crossing, but where real lights
    // stand (round place Bellecour) their own zebras take the place.
    const reals = (world.extraSignals || []).filter((s) => (s.axis === 'x') === alongX);
    const realNear = (a) => reals.some((s) => Math.abs((alongX ? s.x : s.z) - a) < 9 && Math.abs((alongX ? s.z : s.x) - mid) < (c1 - c0) / 2 + 3);
    for (const [b0, b1] of cross) {
      for (const [s0, s1] of [[b0 - 5.5, b0 - 1.5], [b1 + 1.5, b1 + 5.5]]) {
        if (s0 < a0 + 1 || s1 > a1 - 1) continue;
        const [tx, tz] = P((s0 + s1) / 2, mid);
        // (the slice of rue de la République has its real crossings, below)
        if (!isRoad(tx, tz) || realNear((s0 + s1) / 2) || world.inSlice?.(tx, tz)) continue;
        for (let c = c0 + 1.2; c + 0.5 < c1 - 1; c += 1.1) {
          const [xa, za] = P(s0, c), [xb, zb] = P(s1, c + 0.5);
          flat(Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb));
        }
        // Stop line before the crossing, on the right-hand lane (on a lane
        // street, across its lanes going that way).
        const near = s0 < b0;
        const sl = near ? s0 - 1.4 : s1 + 0.9;
        let half = near ? [c0 + 0.8, mid] : [mid, c1 - 0.8];
        const [fx, fz] = P(near ? 1 : -1, 0), [px, pz] = P(sl, mid);
        const span = stopSpan(world, px, pz, fx, fz);
        if (span && !span.length) continue;
        if (span) half = [span[0] + 0.3, span[1] - 0.3];
        const [xa, za] = P(sl, half[0]), [xb, zb] = P(sl + 0.5, half[1]);
        flat(Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb));
      }
    }
  }
  // Any flat quad, wound to face up.
  const quad = (pts) => {
    const q = pts.map(([x, z]) => [x, Y, z]);
    const cr = (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]);
    const o = cr < 0 ? [q[0], q[3], q[2], q[1]] : q;
    acc.quad(o[0], o[1], o[2], o[3], [0, 1, 0], o.map((p) => [p[0] / 4, p[2] / 4]));
  };
  // Where the photographs of the Métropole give the real paint
  // (roadPaint.js), the game's own lane lines give way: kept only where
  // the photographs saw nothing (under a tree) and painted nothing. Its
  // zebras give way to photographed paint only (a zebra the photographs
  // missed in the shade stays).
  const cover = world.paintCover;
  const unseen = (x, z) => !cover || (!cover.near(x, z, 1.5) && !cover.seen(x, z));
  if (!cover) laneLines(world, flat, quad);
  else {
    laneLines(world, (x0, z0, x1, z1) => { if (unseen((x0 + x1) / 2, (z0 + z1) / 2)) flat(x0, z0, x1, z1); },
      (pts) => { if (unseen(pts.reduce((a, p) => a + p[0], 0) / 4, pts.reduce((a, p) => a + p[1], 0) / 4)) quad(pts); });
  }
  // The real zebras of the slice without lights (OpenStreetMap: the two
  // kerbs of each crossing): bars 0.5 m wide every metre from kerb to kerb,
  // 3 m long along the street, only on the carriageway.
  for (const c of world.sliceCrossings || []) {
    const [ax, az] = c.a, [bx, bz] = c.b;
    if (cover && cover.near((ax + bx) / 2, (az + bz) / 2, 2)) continue;
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, vx = -uz, vz = ux;
    const n = Math.floor((L - 0.4) / 1.0);
    const s0 = (L - (n - 1) * 1.0) / 2;
    for (let k = 0; k < n; k++) {
      const s = s0 + k, cx = ax + ux * s, cz = az + uz * s;
      if (!isRoad(cx, cz)) continue;
      const P4 = [[-0.25, -1.5], [0.25, -1.5], [0.25, 1.5], [-0.25, 1.5]].map(([du, dv]) => [cx + ux * du + vx * dv, cz + uz * du + vz * dv]);
      quad(P4);
    }
  }
  const rng = makeRng(4);
  const worn = canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#f4f3ee'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) { const v = 150 + Math.floor(rng() * 90); c.fillStyle = `rgb(${v},${v},${v - 4})`; c.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 2); }
  });
  const mat = new THREE.MeshStandardMaterial({ map: worn, color: 0xd2d2cc, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  applyPaintGrain(mat);
  const m = acc.mesh(mat);
  m.receiveShadow = true;
  m.userData.noAO = true;
  world.scene.add(m);
  return m;
}

void Grid;
