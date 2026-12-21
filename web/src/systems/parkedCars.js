// The cars parked along Lyon's kerbs, each where the Métropole's aerial
// photographs of 2022 and 2023 show one (tools/city/web_parked.py,
// world/parkedCars.json: its place, the way it faces, its size and the
// colour of its roof).
//
// Thousands of them line the game's streets: far too many to be cars of
// the game (a car is some sixty meshes and twenty thousand triangles, its
// physics, its state). So:
//   - near the player (REAL metres) each is a real parked car of the game
//     (entities/vehicle.js): it can be got into, shot, rammed, towed,
//     driven off by its owner (traffic.js unparkTick);
//   - further away it is drawn as an instance of a still copy of its kind,
//     baked from a real car of that kind (its parts merged, each part's
//     colour and finish kept in the vertices, the body taking the car's own
//     paint), simplified by meshoptimizer: a close copy to MID metres from
//     the camera, a coarse one to FAR (a few draws for the whole city);
//   - a real car left as it was put when the player goes away (pose, health,
//     bodywork, glass, doors untouched) becomes a copy again; one moved,
//     damaged or taken leaves its place empty for good.
// The places themselves (with a little room at their ends, gaps of less than
// a car length bridged) are marked on the grid (grid.parkLane): the traffic
// keeps right of them (traffic.js), the drivers who park look for a gap
// among them (parking.js).

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { Vehicle } from '../entities/vehicle.js';
import { snowOn } from '../world/snowFx.js';
import { T } from '../world/grid.js';
import { reliefAt } from '../world/relief.js';
import { oneWayOf, oneWayAt } from '../world/oneWay.js';
import data from '../world/parkedCars.json';

const REAL = 30; // a real car within this of the player...
const KEEP = 44; // ...kept real until this far
const MID = 70; // the close copy to this far from the camera
const FAR = 260; // the coarse one to this far
const CELL = 32;
const KIND_NAMES = data.kinds;
const PAINTS = data.paints;

// ?sansgarees: none of them (a comparison).
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansgarees');

// Every parked place of the data, decoded once.
function decode() {
  const bin = OFF ? '' : atob(data.cars), n = bin.length / 8;
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < b.length; i++) b[i] = bin.charCodeAt(i);
  const X = new Float32Array(n), Z = new Float32Array(n), H = new Float32Array(n), K = new Uint8Array(n), P = new Uint32Array(n), F = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 8;
    X[i] = data.x0 + (b[o] | (b[o + 1] << 8)) * data.step;
    Z[i] = data.z0 + (b[o + 2] | (b[o + 3] << 8)) * data.step;
    H[i] = b[o + 4] / 256 * Math.PI * 2;
    K[i] = b[o + 5];
    P[i] = PAINTS[b[o + 6]] ?? 0x9e9e9e;
    F[i] = b[o + 7];
  }
  return { n, X, Z, H, K, P, F };
}

// The still copy of a kind: a real car of it, its visible parts, each
// welded (its points shared) with its colour, finish (roughness, metalness)
// and paint mask (1 where the car's own paint goes).
function bakeKind(kind) {
  const v = new Vehicle(kind, 0, 0, 0, 0xffffff);
  v.mesh.updateMatrixWorld(true);
  const parts = [];
  const c = new THREE.Color();
  v.mesh.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry.attributes.position) return;
    for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    // (and not the soft contact shadow under it: baked opaque it was a grey
    // plate wider than the car, which looked lifted off the street)
    if (!m || (m.transparent && (m.opacity < 0.2 || m.depthWrite === false))) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g = mergeVertices(g, 1e-4);
    const paint = m === v.bodyMat ? 1 : 0;
    c.copy(m.color || c.set(0x808080));
    // (textured parts: lamps, grille, plates; their mean is about half)
    if (m.map && !paint) c.multiplyScalar(0.55);
    parts.push({ g, col: [c.r, c.g, c.b], mrp: [paint ? 0.34 : m.roughness ?? 0.6, paint ? 0.45 : m.metalness ?? 0, paint] });
  });
  return { parts, half: { L: v.halfL, W: v.halfW, H: v.def.hgt } };
}

// One copy of the kind: each part simplified (edges collapsed while no
// point moves more than err m), its normals worked out again, its colour
// and finish in its vertices, all merged.
function copyOf(parts, err) {
  const out = [];
  for (const p of parts) {
    let g = p.g.clone();
    if (err > 0 && g.index.count >= 72) {
      const [idx] = MeshoptSimplifier.simplify(new Uint32Array(g.index.array), g.attributes.position.array, 3, 0, err, ['ErrorAbsolute']);
      if (idx.length === 0) continue; // (gone at that distance)
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    g.computeVertexNormals();
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), mrp = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { col[i * 3 + k] = p.col[k]; mrp[i * 3 + k] = p.mrp[k]; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('mrp', new THREE.BufferAttribute(mrp, 3));
    out.push(g);
  }
  const m = mergeGeometries(out);
  for (const g of out) g.dispose();
  return m;
}

// The copies' material: the vertex colours, the body tinted by its
// instance's paint, each vertex's own finish, the street's snow on the roof.
function copyMaterial(snowU) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uParkSnow = snowU;
    s.vertexShader = 'attribute vec3 mrp;\nvarying vec3 vMrp;\nuniform float uParkSnow;\nvarying float vParkSnow;\n' + s.vertexShader
      .replace('#include <color_vertex>', '#include <color_vertex>\nvMrp = mrp;\nvParkSnow = uParkSnow * mrp.z;')
      .replace('vColor.xyz *= instanceColor.xyz;', 'vColor.xyz *= mix(vec3(1.0), instanceColor.xyz, mrp.z);');
    s.fragmentShader = 'varying vec3 vMrp;\nvarying float vParkSnow;\n' + s.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vMrp.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMrp.y;');
  };
  m.customProgramCacheKey = () => 'parkedCopy';
  return snowOn(m, 'vParkSnow', 'parkedCopy', null, true);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0), _sph = new THREE.Sphere(), _fr = new THREE.Frustum(), _pv = new THREE.Matrix4();

export class ParkedCars {
  constructor(game) {
    this.game = game;
    const D = this.d = decode();
    // Along a one-way street both rows face its traffic (the data puts the
    // kerb on a car's right, as on a street driven both ways).
    const ow = oneWayOf(game.grid);
    if (ow) {
      for (let i = 0; i < D.n; i++) {
        if (D.F[i] & 4) continue;
        const w = oneWayAt(ow, D.X[i], D.Z[i]);
        if (w !== null && Math.cos(D.H[i] - w) < -0.5) D.H[i] = (D.H[i] + Math.PI) % (Math.PI * 2);
      }
    }
    this.state = new Uint8Array(D.n); // 0 a copy, 1 real, 2 gone
    this.kinds = KIND_NAMES; // (the kind of each place, D.K: shelter.js)
    this.real = new Map(); // place -> { v, key }
    this.left = new Set(); // real ones left damaged or moved
    // (the places by CELL m cells)
    const cells = new Map();
    const lanes = game.world.lanes || [];
    for (let i = 0; i < D.n; i++) {
      // (not in the driven lanes round Bellecour: the game's own bays there)
      if (lanes.some((S) => D.X[i] >= S.x0 && D.X[i] <= S.x1 && D.Z[i] >= S.z0 && D.Z[i] <= S.z1)) { this.state[i] = 2; continue; }
      const k = Math.floor(D.X[i] / CELL) * 65536 + Math.floor(D.Z[i] / CELL);
      const l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]);
    }
    // (no car where a street bin of the waste collection stands, in the
    // parking lane or by the kerb: the photographs saw a car there before
    // it came, or the bin stands a little off its place on the game's
    // ground; a real car put over it would be thrown off)
    const bins = (game.world.furniture && game.world.furniture.bins) || [];
    if (bins.length) {
      for (const [k, l] of cells) {
        const kept = l.filter((i) => {
          const fx = Math.sin(D.H[i]), fz = Math.cos(D.H[i]), hl = KIND_NAMES[D.K[i]] === 'utilitaire' ? 2.55 : 2.2;
          for (const b of bins) {
            const dx = b.x - D.X[i], dz = b.z - D.Z[i];
            if (Math.abs(dx * fx + dz * fz) < hl + b.r + 0.1 && Math.abs(dx * fz - dz * fx) < 0.95 + b.r) { this.state[i] = 2; return false; }
          }
          return true;
        });
        cells.set(k, kept);
      }
    }
    this.cells = new Map([...cells].map(([k, l]) => [k, Int32Array.from(l)]));
    this.markLanes(game.grid);
    this.copies = null; // built once the simplifier is ready
    this.snowU = { value: 0 };
    this.dirty = true;
    this.camKey = [NaN, NaN, NaN, NaN];
    this.tick = 0;
    this.stats = { real: 0, mid: 0, far: 0 };
    MeshoptSimplifier.ready.then(() => { this.simplifierReady = true; }).catch(() => { this.simplifierReady = true; this.noSimplify = true; });
  }

  // The places on the grid: grid.parkLane (1 per cell of a place, its ends
  // reaching 3 m further along: two cars less than a car length apart make
  // one lane).
  markLanes(grid) {
    const D = this.d, lane = new Uint8Array(grid.w * grid.h);
    for (let i = 0; i < D.n; i++) {
      if (this.state[i] === 2) continue;
      const k = KIND_NAMES[D.K[i]] === 'utilitaire' ? 1.38 : 1.25, hl = (KIND_NAMES[D.K[i]] === 'utilitaire' ? 2.55 : 2.2) + 3, hw = 0.85;
      const fx = Math.sin(D.H[i]), fz = Math.cos(D.H[i]);
      for (let a = -hl; a <= hl; a += 0.5) {
        for (let b = -hw; b <= hw; b += 0.5) {
          const x = D.X[i] + fx * a + fz * b * k, z = D.Z[i] + fz * a - fx * b * k;
          const ix = grid.ix(x), iz = grid.iz(z);
          if (grid.inside(ix, iz) && grid.cells[iz * grid.w + ix] === T.ROAD) lane[iz * grid.w + ix] = 1;
        }
      }
    }
    grid.parkLane = lane;
  }

  // Whether a still parked place (copy or real) takes the ground within r
  // of (x, z) (parking.js: a gap for a driver who parks).
  occupied(x, z, r) {
    const D = this.d;
    for (let a = Math.floor((x - r - 3) / CELL); a <= Math.floor((x + r + 3) / CELL); a++) {
      for (let b = Math.floor((z - r - 3) / CELL); b <= Math.floor((z + r + 3) / CELL); b++) {
        const l = this.cells.get(a * 65536 + b);
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const i = l[j];
          if (this.state[i] !== 0) continue;
          const R = r + 2.3;
          if ((D.X[i] - x) ** 2 + (D.Z[i] - z) ** 2 < R * R) return true;
        }
      }
    }
    return false;
  }

  // Places within r of (x, z): fn(i, d²).
  near(x, z, r, fn) {
    const D = this.d;
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) {
      for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) {
        const l = this.cells.get(a * 65536 + b);
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const i = l[j], d2 = (D.X[i] - x) ** 2 + (D.Z[i] - z) ** 2;
          if (d2 < r * r) fn(i, d2);
        }
      }
    }
  }

  buildCopies() {
    const g = this.game, kinds = [];
    const mat = copyMaterial(this.snowU);
    const count = new Array(KIND_NAMES.length).fill(0);
    for (let i = 0; i < this.d.n; i++) count[this.d.K[i]]++;
    for (let k = 0; k < KIND_NAMES.length; k++) {
      const { parts, half } = bakeKind(KIND_NAMES[k]);
      const mid = copyOf(parts, this.noSimplify ? 0 : 0.01), far = copyOf(parts, this.noSimplify ? 0 : 0.1);
      for (const p of parts) p.g.dispose();
      const make = (geo, cap, shadow) => {
        const im = new THREE.InstancedMesh(geo, mat, cap);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        im.instanceColor.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false; // (each instance culled here)
        im.castShadow = shadow; im.receiveShadow = true;
        im.userData.noBatch = true;
        im.matrixAutoUpdate = false;
        g.scene.add(im);
        g.gfx.reflHidden?.push(im);
        return im;
      };
      // (the most a view can hold: a disc of MID / FAR m of the densest streets)
      kinds.push({ mid: make(mid, Math.min(count[k], 900), true), far: make(far, Math.min(count[k], 2600), false), half,
        tris: [mid.index.count / 3, far.index.count / 3] });
    }
    this.copies = kinds;
  }

  // A place becomes a real parked car of the game.
  makeReal(i) {
    const g = this.game, D = this.d;
    const x = D.X[i], z = D.Z[i];
    // (something else stands there now: a car of the game, the player)
    for (const o of g.vehicles) if (Math.abs(o.x - x) < 6 && Math.abs(o.z - z) < 6 && Math.hypot(o.x - x, o.z - z) < (o.radius || 2) + 1.6) { this.state[i] = 2; return; }
    const v = new Vehicle(KIND_NAMES[D.K[i]], x, z, D.H[i], D.P[i]);
    v.parked = true;
    v.parkedSlot = i;
    g.addVehicle(v);
    const key = new Float64Array(17);
    v.sleepKey(key);
    this.real.set(i, { v, key });
    this.state[i] = 1;
    this.dirty = true;
  }

  // A real one as it was put: back to a copy; else its place is left empty.
  release(i, r) {
    const v = r.v, g = this.game;
    this.real.delete(i);
    const k = _k;
    if (!v.removed) v.sleepKey(k);
    const same = !v.removed && v.parked && !v.driver && !v.ai && !v.dead && !v.mission && !v.playerOwned && !v.personal &&
      v !== g.player.lastVehicle && v !== g.player.vehicle &&
      Math.abs(k[0] - r.key[0]) < 0.05 && Math.abs(k[1] - r.key[1]) < 0.05 && Math.abs(k[2] - r.key[2]) < 0.02 &&
      k[3] === r.key[3] && k[13] === r.key[13] && k[15] === r.key[15] && k[16] === r.key[16];
    if (same) { g.removeVehicle(v); this.state[i] = 0; } else this.state[i] = 2;
    this.dirty = true;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if (!this.d.n) return;
    if (!this.copies && this.simplifierReady) this.buildCopies();
    if (g.snow) this.snowU.value = Math.min(8, g.snow.car || 0);
    // (inside: none of them drawn)
    const inside = !!g.interior;
    if (this.copies && inside !== this.hidden) {
      this.hidden = inside;
      for (const c of this.copies) c.mid.visible = c.far.visible = !inside;
      this.dirty = true;
    }
    if (inside) return;
    // Real ones round the player: the nearest missing first, one a frame.
    {
      const px = pl.x, pz = pl.z;
      let best = -1, bd = REAL * REAL;
      this.near(px, pz, REAL, (i, d2) => { if (this.state[i] === 0 && d2 < bd) { bd = d2; best = i; } });
      if (best >= 0 && !this.noReal) this.makeReal(best);
      // (four times a second: the real ones gone far, or taken)
      if ((this.tick -= dt) <= 0) {
        this.tick = 0.25;
        for (const [i, r] of this.real) {
          const v = r.v;
          if (v.removed || v.parkedSlot !== i) { this.release(i, r); continue; }
          if (Math.abs(v.x - px) > KEEP || Math.abs(v.z - pz) > KEEP || Math.hypot(v.x - px, v.z - pz) > KEEP) {
            this.release(i, r);
            if (!v.removed) this.left.add(v);
          }
        }
        // The ones left damaged or moved, gone for good once far behind
        // and out of sight (their places stay empty).
        for (const v of this.left) {
          if (v.removed) { this.left.delete(v); continue; }
          if (v.driver || v.mission || v === pl.lastVehicle || v === pl.vehicle || v.personal || v.playerOwned || !v.parked) { this.left.delete(v); continue; }
          const d = Math.hypot(v.x - px, v.z - pz);
          if (d > 220 && !g.traffic.inView(v, d)) { g.removeVehicle(v); this.left.delete(v); }
        }
      }
    }
    this.stats.real = this.real.size;
    if (this.copies) this.draw();
  }

  // The copies in view: written again when the camera has moved or turned,
  // or a place changed.
  draw() {
    const g = this.game, cam = g.camera, D = this.d;
    const cp = cam.position, ck = this.camKey;
    const dir = cam.getWorldDirection(_p);
    const moved = Math.abs(cp.x - ck[0]) > 1.5 || Math.abs(cp.z - ck[1]) > 1.5 || Math.abs(cp.y - ck[2]) > 3 || dir.x * ck[3] + dir.z * ck[4] + dir.y * ck[5] < 0.9995;
    if (!moved && !this.dirty) return;
    ck[0] = cp.x; ck[1] = cp.z; ck[2] = cp.y; ck[3] = dir.x; ck[4] = dir.z; ck[5] = dir.y;
    this.dirty = false;
    cam.updateMatrixWorld();
    _fr.setFromProjectionMatrix(_pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const C = this.copies;
    for (const c of C) { c.mid.count = 0; c.far.count = 0; }
    const cx = cp.x, cz = cp.z, mid2 = MID * MID;
    this.near(cx, cz, FAR, (i, d2) => {
      if (this.state[i] !== 0) return;
      const c = C[D.K[i]];
      // (raised by the relief under it, as the shaders draw it)
      _sph.center.set(D.X[i], 0.8 + reliefAt(D.X[i], D.Z[i]), D.Z[i]); _sph.radius = 3.2;
      if (!_fr.intersectsSphere(_sph)) return;
      const im = d2 < mid2 ? c.mid : c.far;
      if (im.count >= im.instanceMatrix.count) return;
      _q.setFromAxisAngle(_up, D.H[i]);
      _m.compose(_p.set(D.X[i], 0, D.Z[i]), _q, _s);
      im.setMatrixAt(im.count, _m);
      im.setColorAt(im.count, _c.setHex(D.P[i]));
      im.count++;
    });
    let mid = 0, far = 0;
    for (const c of C) {
      for (const im of [c.mid, c.far]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
      mid += c.mid.count; far += c.far.count;
    }
    this.stats.mid = mid; this.stats.far = far;
  }
}

const _k = new Float64Array(17);

// How far the road runs from (x, z) along (dx, dz) before its edge or a
// parking lane (grid.parkLane): where the traffic keeps right of.
export function laneEdge(grid, x, z, dx, dz, max, step = 0.5) {
  const lane = grid.parkLane, cells = grid.cells, w = grid.w;
  for (let s = step; s <= max; s += step) {
    const ix = grid.ix(x + dx * s), iz = grid.iz(z + dz * s);
    if (!grid.inside(ix, iz)) return s - step;
    const i = iz * w + ix;
    if (cells[i] !== T.ROAD || (lane && lane[i])) return s - step;
  }
  return max;
}
