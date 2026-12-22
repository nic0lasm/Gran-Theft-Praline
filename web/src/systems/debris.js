// Street furniture hit by cars: bins, parking meters, road signs, bikes,
// café chairs and tables, parasols, flower buckets, fire hydrants (which
// then spout, systems/geyser.js), bollards, bus stop and taxi poles,
// advertising panels, telecom cabinets, traffic lights... Each kind has a
// weight and an anchor: a blow from a car snaps it off only if the car brings enough momentum
// (a bus snaps a post a car merely dents, a motorbike breaks nothing bolted
// down), otherwise the item stands and the car stops against it. Snapped,
// the item becomes a loose rigid body in the physics engine (Jolt, see
// physics.js): the car shoves it as their masses say, it tumbles, rolls,
// lies on the road, where cars, falling people, bullets, blasts and the
// player's feet move it again. Once the player is far away and it is out
// of sight, the item stands again at its place. (Until the engine has
// loaded, the old flight of a loose copy stands in.)

import * as THREE from 'three';
import { rand, clamp, dist } from '../util.js';
import { T } from '../world/grid.js';
import { J, L_MOVING } from './physics.js';
import { massOf } from '../entities/vehicle.js';

const CELL = 8;
const MAX_LOOSE = 40; // pieces flying the old way (no engine)
const MAX_BODIES = 48; // pieces in the engine at once (a café terrace ploughed through)
const REF = 1400; // the car the anchors are rated against (kg)
const STEP = 1 / 60;
// m: weight (kg); snap: the speed (m/s) at which a 1400 kg car snaps it off
// (0: it stands free); e: how much it bounces off; snd: what it sounds like.
const KIND = {
  bin: { m: 12, snap: 2.2, e: 0.3, snd: 'plastic' },
  meter: { m: 110, snap: 6, e: 0.2, snd: 'metal' },
  sign: { m: 18, snap: 3, e: 0.25, snd: 'metal' },
  bike: { m: 15, snap: 1.5, e: 0.2, snd: 'metal' },
  velov: { m: 22, snap: 2.5, e: 0.2, snd: 'metal' },
  hydrant: { m: 140, snap: 5.5, e: 0.15, snd: 'metal' },
  table: { m: 14, snap: 0, e: 0.25, snd: 'metal' },
  chair: { m: 5, snap: 0, e: 0.3, snd: 'metal' },
  parasol: { m: 22, snap: 0, e: 0.2, snd: 'plastic' },
  bucket: { m: 9, snap: 0, e: 0.2, snd: 'plastic' },
  bloom: { m: 12, snap: 0, e: 0.2, snd: 'plastic' },
  fruit: { m: 12, snap: 0, e: 0.2, snd: 'plastic' },
  stall: { m: 45, snap: 0, e: 0.2, snd: 'plastic' },
  // (cast iron, set in the pavement: a car at 25-30 km/h)
  bollard: { m: 48, snap: 7.5, e: 0.2, snd: 'metal' },
  // (a barrier section, two thinner posts: a car at ~20 km/h)
  barrier: { m: 30, snap: 5.5, e: 0.2, snd: 'metal' },
  // (the waste collection's street bins, standing free on their feet: a
  // compost module, steel and its load of peelings, shoved by a car at
  // ~15 km/h; a glass silo full of bottles at ~20 km/h)
  compost: { m: 170, snap: 4.2, e: 0.12, snd: 'metal' },
  silo: { m: 320, snap: 5.5, e: 0.1, snd: 'glass' },
  stop: { m: 38, snap: 5, e: 0.2, snd: 'metal' },
  taxi: { m: 38, snap: 5, e: 0.2, snd: 'metal' },
  mupi: { m: 320, snap: 9, e: 0.12, snd: 'glass' },
  cabinet: { m: 130, snap: 8, e: 0.12, snd: 'metal' },
  totem: { m: 160, snap: 8, e: 0.12, snd: 'metal' },
  hoop: { m: 9, snap: 6, e: 0.2, snd: 'metal' },
  dock: { m: 55, snap: 8, e: 0.15, snd: 'metal' },
  books: { m: 140, snap: 7.5, e: 0.12, snd: 'metal' },
  signal: { m: 110, snap: 8.5, e: 0.15, snd: 'metal' },
  // (a wooden bench bolted down at four feet: a car at ~25 km/h; a granite
  // one weighs as much as a small car and is set on its plinth: it stops
  // anything short of a bus; a bus shelter's frame, bolted at four posts,
  // a car at ~45 km/h, but its glass goes at the first knock)
  bench: { m: 45, snap: 6.5, e: 0.15, snd: 'wood' },
  stoneBench: { m: 650, snap: 40, e: 0.05, snd: 'stone' },
  shelter: { m: 380, snap: 12.5, e: 0.1, snd: 'metal' },
  wind: { m: 16, snap: 0, e: 0.2, snd: 'glass' },
  // (a car's wheel torn off in a crash, systems/looseWheels.js: the tyre
  // bounces, rolls, and floats)
  wheel: { m: 18, snap: 0, e: 0.45, snd: 'rubber' },
  // (a car's door, bonnet or boot lid torn off, systems/loosePanels.js)
  door: { m: 22, snap: 0, e: 0.15, snd: 'metal' },
  hood: { m: 15, snap: 0, e: 0.15, snd: 'metal' },
  lid: { m: 12, snap: 0, e: 0.15, snd: 'metal' },
  // (a bumper, its plastic skin and the clips: light, springy)
  bumper: { m: 6, snap: 0, e: 0.3, snd: 'plastic' },
  // (what people carried, let go as they fell: systems/belongings.js)
  handbag: { m: 0.8, snap: 0, e: 0.1, snd: 'cloth' },
  paperbag: { m: 1.0, snap: 0, e: 0.1, snd: 'paper' },
  backpack: { m: 4, snap: 0, e: 0.08, snd: 'cloth' },
  cup: { m: 0.08, snap: 0, e: 0.25, snd: 'plastic' },
  phone: { m: 0.19, snap: 0, e: 0.3, snd: 'plastic' },
  hat: { m: 0.12, snap: 0, e: 0.1, snd: 'cloth' },
  umbrella: { m: 0.45, snap: 0, e: 0.2, snd: 'plastic' },
};
const DEF = { m: 20, snap: 3, e: 0.2, snd: 'metal' };
// What the player on foot cannot walk through, though its cell is free on
// the grid (made solid there, it would bend the passers-by's paths and the
// exits' checks): the benches.
const FOOT = new Set(['bench', 'stoneBench']);
// What a bullet meets as a thin post rather than its box (an arm over the
// road, a sign's plate: the box would stop shots that pass beside it).
const POST = new Set(['stop', 'taxi', 'sign', 'signal']);
// What a bullet never meets as a box: a shelter (its glass is tested pane by
// pane), a parasol's canopy (open below), what is shown only at times.
const NO_RAY = new Set(['shelter', 'parasol', 'barrier']);
// Items big enough to hide behind (the cover system offers their cell):
// their metre-wide cell still stops bullets. Every other knockable's cell
// lets them by, to its own shape (a post, a shelter's glass, a chair).
const COVER = new Set(['bin', 'hydrant', 'mupi', 'cabinet', 'totem', 'books', 'stall', 'fruit', 'dock', 'velov']);
const kindOf = (k) => KIND[k] || DEF;
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _c = new THREE.Color(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _up = new THREE.Vector3();
const _s1 = new THREE.Vector3(1, 1, 1);

// Do two boxes on the ground meet? Each: middle, forward axis (unit),
// half length along it, half width across.
function boxesMeet(ax, az, afx, afz, aL, aW, bx, bz, bfx, bfz, bL, bW) {
  const dx = bx - ax, dz = bz - az;
  const axes = [afx, afz, afz, -afx, bfx, bfz, bfz, -bfx];
  for (let i = 0; i < 8; i += 2) {
    const nx = axes[i], nz = axes[i + 1];
    const ra = aL * Math.abs(afx * nx + afz * nz) + aW * Math.abs(afz * nx - afx * nz);
    const rb = bL * Math.abs(bfx * nx + bfz * nz) + bW * Math.abs(bfz * nx - bfx * nz);
    if (Math.abs(dx * nx + dz * nz) > ra + rb) return false;
  }
  return true;
}

// The weight of a vehicle in kg (the engine's for simulated cars).
const kgOf = (v) => (v.dyn && !v.dyn.prop ? v.dyn.mass : v.def && v.def.tram ? 30000 : massOf(v) * REF);

export class StreetDebris {
  constructor(game) {
    this.game = game;
    this.hash = new Map();
    this.loose = []; // pieces flying the old way
    this.down = []; // everything knocked down, to stand again later
    this.built = null;
    this.held = []; // pieces with a body in the engine
    this.awake = new Set(); // those moving (the engine steps for them)
    this.pending = []; // snapped before the engine could take them
    this.cracked = []; // shelters with their glass gone
  }

  build(furniture) {
    this.hash.clear();
    this.built = furniture;
    // (and what the world's other builders register: benches, café
    // terraces, world.knockExtra)
    const extra = this.game.world.knockExtra;
    for (const it of (furniture.knockables || []).concat(extra ? extra.items : [])) {
      const k = Math.floor(it.x / CELL) + ',' + Math.floor(it.z / CELL);
      const l = this.hash.get(k);
      if (l) l.push(it); else this.hash.set(k, [it]);
    }
    this.cells = furniture.looseCells ? furniture.looseCells() : null;
    // (a bus shelter's glass: its own instances, broken on their own)
    this.glassy = [];
    for (const it of furniture.knockables || []) if (it.kind === 'shelter') {
      it.glass = it.parts.filter((e) => e.im.material.transparent);
      if (it.glass.length) this.glassy.push(it);
    }
    if (extra) { this.cells = this.cells || new Set(); for (const c of extra.cells) this.cells.add(c); }
    // The loose cells a bullet passes through (weapons.rayWorld).
    const gr = this.game.grid, cover = new Set();
    this.rayCells = new Set();
    for (const l of this.hash.values()) for (const it of l) if (COVER.has(it.kind)) cover.add(gr.iz(it.z) * gr.w + gr.ix(it.x));
    if (this.cells) for (const c of this.cells) if (!cover.has(c)) this.rayCells.add(c);
    this.extraVer = extra ? extra.version : 0;
  }

  // The registered items changed (a terrace set out or taken in): the
  // engine's walls round them are built again.
  fresh() {
    const ex = this.game.world.knockExtra;
    if (!ex || ex.version === this.extraVer) return;
    this.extraVer = ex.version;
    const b = this.game.bodies;
    if (b && b.ready && !b.broken && b.blocks && b.blocks.size) b.resetStatics(b.grid || this.game.grid);
  }

  // A bus shelter's glass gives way: the panes go (hidden in place) in a
  // shower of little cubes, pushed along nx, nz (vx, vz: what pushes them).
  shatter(it, vx, vz, nx, nz) {
    const g = this.game;
    if (!it.glass || it.broken) return;
    it.broken = true;
    this.cracked.push(it);
    for (const e of it.glass) {
      e.gm0 = e.gm0 || new THREE.Matrix4();
      e.im.getMatrixAt(e.i, e.gm0);
      _m.makeScale(0, 0, 0).copyPosition(e.gm0);
      e.im.setMatrixAt(e.i, _m);
      e.im.instanceMatrix.needsUpdate = true;
    }
    const c = Math.cos(it.ry), s = Math.sin(it.ry), at = (lx, lz) => [it.x + lx * c + lz * s, it.z - lx * s + lz * c];
    const near = dist(it.x, it.z, g.player.x, g.player.z) < 90;
    if (near && g.effects.windowShatter) {
      const push = { vx: vx * 0.5, vz: vz * 0.5 };
      // The back pane in four showers, the side pane in one, each from
      // halfway up and over its height.
      for (const [lx, lz] of [[-1.4, -0.6], [-0.47, -0.6], [0.47, -0.6], [1.4, -0.6], [1.9, -0.05]]) {
        const [x, z] = at(lx, lz);
        g.effects.windowShatter(push, x, rand.range(0.9, 1.6), z, nx, nz);
      }
    }
    if (dist(it.x, it.z, g.player.x, g.player.z) < 60) {
      if (g.audio.glass) g.audio.glass(it.x, it.z);
      g.audio.noiseBurst(0.5, 5200, 0.3, 0.6, 'highpass');
    }
    g.peds.spectate && g.peds.spectate(it.x, it.z, 25, 1, 4);
  }

  // Its panes back (put back with the rest, the player far off).
  mend(it) {
    if (!it.glass) return;
    for (const e of it.glass) if (e.gm0) { e.im.setMatrixAt(e.i, e.gm0); e.im.instanceMatrix.needsUpdate = true; }
    it.broken = false;
    const i = this.cracked.indexOf(it);
    if (i >= 0) this.cracked.splice(i, 1);
  }

  // Knocked down (or stood up again): the item's own way, else the street
  // furniture's. A seat on it is given up.
  setDown(it, down) {
    if (it.setDown) it.setDown(down); else this.game.world.furniture.setDown(it, down);
    const seat = it.seat || (it.src && it.src.seat);
    if (seat) seat.knocked = down, seat.closed = down || !!(seat.terrace && !seat.terrace.state);
    if (!down && it.broken) this.mend(it);
  }

  // The engine, when it is there and this is the street (not a room).
  engine() {
    const b = this.game.bodies;
    if (!b || !b.ready || b.broken || this.game.interior) return null;
    if (b.loose !== this.awake) {
      // (first time: the engine learns which cells are ours, and asks us
      // for the items' own shapes as it builds the walls round someone)
      b.loose = this.awake;
      b.looseCells = this.cells;
      b.itemStatics = (x0, z0, size, ids) => this.itemStatics(x0, z0, size, ids);
      b.resetStatics(b.grid || this.game.grid);
    }
    return b;
  }

  // An item's box, in its own frame (turned by ry about its foot): half
  // sizes and middle, from the instances it is drawn with.
  boxOf(it) {
    if (it.box && !it.varies) return it.box;
    const c = Math.cos(it.ry), s = Math.sin(it.ry);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const e of it.parts) {
      if (it.kind === 'signal' && e.im.material.isMeshBasicMaterial) continue; // (its lenses)
      const geo = e.im.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox;
      if (e.m0) _m.copy(e.m0); else e.im.getMatrixAt(e.i, _m);
      // (a part shown only at times, hidden now: a folded parasol by day)
      if (Math.abs(_m.determinant()) < 1e-9) continue;
      for (let k = 0; k < 8; k++) {
        _v.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).applyMatrix4(_m);
        const dx = _v.x - it.x, dz = _v.z - it.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (lx < x0) x0 = lx; if (lx > x1) x1 = lx;
        if (_v.y < y0) y0 = _v.y; if (_v.y > y1) y1 = _v.y;
        if (lz < z0) z0 = lz; if (lz > z1) z1 = lz;
      }
    }
    if (!(x1 > x0)) return { hx: 0.2, hy: it.cy, hz: 0.2, cy: it.cy, wx: it.x, wz: it.z, r: 0.28 };
    const hx = Math.max(0.04, (x1 - x0) / 2), hy = Math.max(0.04, (y1 - y0) / 2), hz = Math.max(0.04, (z1 - z0) / 2);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    // (the middle in the world)
    it.box = { hx, hy, hz, cy: Math.max(hy, (y0 + y1) / 2), wx: it.x + cx * c + cz * s, wz: it.z - cx * s + cz * c, r: Math.hypot(hx, hz) };
    return it.box;
  }

  // The standing items of a block of the engine's walls, each as a box of
  // its own size (physics.js ensureStatics).
  itemStatics(x0, z0, size, ids) {
    const Jl = J(), w = this.game.bodies;
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor((z0 + size) / CELL); cz++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor((x0 + size) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const it of l) {
        if (it.down || it.off || it.x < x0 || it.x >= x0 + size || it.z < z0 || it.z >= z0 + size) continue;
        // (what stands free, a café chair, has no wall: a car sends it
        // flying before it touches it, a piece knocks it over, track())
        if (!kindOf(it.kind).snap) continue;
        const k = this.game.grid;
        if (!this.cells || !this.cells.has(k.iz(it.z) * k.w + k.ix(it.x))) continue;
        const b = this.boxOf(it);
        const he = new Jl.Vec3(b.hx, b.hy, b.hz), at = new Jl.RVec3(b.wx, b.cy, b.wz);
        const rot = new Jl.Quat(0, Math.sin(it.ry / 2), 0, Math.cos(it.ry / 2));
        // (a post as a round one: a car's corner slides off it instead of
        // catching on the edge of a thin box)
        const pr = Math.max(b.hx, b.hz);
        const shape = pr < 0.4 ? new Jl.CylinderShape(b.hy, pr, Math.min(0.02, pr * 0.5)) : new Jl.BoxShape(he, Math.min(0.02, Math.min(b.hx, b.hy, b.hz) * 0.5));
        const st = new Jl.BodyCreationSettings(shape, at, rot, Jl.EMotionType_Static, 0);
        st.mFriction = 0.6; st.mRestitution = 0.1;
        const body = w.bi.CreateBody(st);
        Jl.destroy(st); Jl.destroy(he); Jl.destroy(at); Jl.destroy(rot);
        if (!body || !Jl.getPointer(body)) continue;
        const id = body.GetID();
        w.bi.AddBody(id, Jl.EActivation_DontActivate);
        ids.push(new Jl.BodyID(id.GetIndexAndSequenceNumber()));
      }
    }
  }

  // Before the engine's step: the simulated cars about to strike a standing
  // item. Enough momentum, and it is snapped off now, so that the engine
  // meets a loose body and shares the blow by the masses; not enough, and
  // the item's own box stops the car.
  pre() {
    const g = this.game, f = g.world && g.world.furniture;
    if (!f || !f.knockables) return;
    if (this.built !== f) this.build(f);
    this.fresh();
    const b = this.engine();
    if (!b || !b.dyn) return;
    for (const v of b.dyn.cars.keys()) {
      const sp = Math.hypot(v.vx, v.vz);
      if (sp < 1 || v.dead && sp < 3) continue;
      this.sweep(v, sp, 4 * STEP, true);
    }
  }

  // Items in the way of v within `ahead` seconds.
  sweep(v, sp, ahead, engine) {
    const c = Math.cos(v.heading), s = Math.sin(v.heading);
    const r = Math.max(v.halfL, v.halfW) + sp * ahead + 1.2;
    const c0x = Math.floor((v.x - r) / CELL), c1x = Math.floor((v.x + r) / CELL);
    const c0z = Math.floor((v.z - r) / CELL), c1z = Math.floor((v.z + r) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const it of l) {
        if (it.down || it.off) continue;
        const bx = this.boxOf(it);
        // Its middle, in the car's frame now and over the next steps (a
        // long one, a bench or a shelter: the two boxes, as they lie).
        let hit = false;
        const long = bx.r > 0.8, ci = Math.cos(it.ry), si = Math.sin(it.ry);
        for (let k = 0; k <= 4 && !hit; k++) {
          const t = (ahead * k) / 4, px = v.x + v.vx * t, pz = v.z + v.vz * t;
          if (long) { hit = boxesMeet(px, pz, s, c, v.halfL + 0.05, v.halfW + 0.05, bx.wx, bx.wz, si, ci, bx.hz, bx.hx); continue; }
          const dx = bx.wx - px, dz = bx.wz - pz;
          const lx = dx * c - dz * s, lz = dx * s + dz * c;
          if (Math.abs(lx) < v.halfW + bx.r * 0.75 + 0.05 && Math.abs(lz) < v.halfL + bx.r * 0.75 + 0.05) hit = true;
        }
        if (!hit) continue;
        // How fast it closes on the item (towards its nearest point).
        let dx = bx.wx - v.x, dz = bx.wz - v.z;
        if (long) {
          const lx = clamp(-dx * ci + dz * si, -bx.hx, bx.hx), lz = clamp(-dx * si - dz * ci, -bx.hz, bx.hz);
          dx += lx * ci + lz * si; dz += -lx * si + lz * ci;
        }
        const dl = Math.hypot(dx, dz) || 1;
        const vn = (v.vx * dx + v.vz * dz) / dl;
        if (vn < 0.6) continue;
        const K = kindOf(it.kind), M = kgOf(v);
        // A shelter's glass goes at the first knock, whatever the frame does.
        if (it.glass && !it.broken && vn > 2.2) this.shatter(it, v.vx, v.vz, dx / dl, dz / dl);
        // (a two-wheeler breaks only what stands free or hangs by a little)
        if (v.def && v.def.bike && K.snap > 3) continue;
        if (vn * M / (M + K.m) < K.snap * REF / (REF + K.m)) continue;
        this.snap(it, v, vn, dx / dl, dz / dl, M, engine);
      }
    }
  }

  // Snapped off by v (closing at vn along nx, nz; M its weight).
  snap(it, v, vn, nx, nz, M, engine) {
    const g = this.game, f = g.world.furniture, K = kindOf(it.kind), bx = this.boxOf(it);
    const b = this.engine();
    const near = dist(v.x, v.z, g.player.x, g.player.z) < 70;
    // What the anchor took out of the car, and (cars the engine does not
    // drive) the item's own weight.
    const anchor = K.snap ? 0.5 * (1 + K.e) * K.snap * K.m * REF / (REF + K.m) : 0;
    const share = (1 + K.e) * vn * K.m / (M + K.m);
    const dvA = anchor / M;
    let pv = null;
    if (b && near) {
      if (engine && v.dyn) {
        if (dvA > 0.02) b.dyn.push(v, -nx * anchor, 0, -nz * anchor, bx.wx, 0.5, bx.wz);
        // (the engine shares the blow between the car and the item)
        pv = new THREE.Vector3(0, 0, 0);
      } else {
        // A car the game moves: thrown off it as the masses say.
        const vi = (1 + K.e) * vn * M / (M + K.m);
        pv = new THREE.Vector3(v.vx + nx * (vi - vn), 0, v.vz + nz * (vi - vn));
        pv.y = clamp(vi * 0.12, 0.3, 3) * rand.range(0.7, 1.2);
      }
    }
    if (!pv || !engine || !v.dyn) {
      const dv = Math.min(vn * 0.9, share + dvA);
      v.vx -= nx * dv; v.vz -= nz * dv;
    }
    // The bodywork: a dent where it struck, narrow for a post.
    const kD = Math.min(15, 3 + vn * (0.15 + 0.35 * Math.min(1, K.m / 150)));
    if (v.dent && !(v.def && v.def.bike)) {
      const c = Math.cos(v.heading), s = Math.sin(v.heading), dx = bx.wx - v.x, dz = bx.wz - v.z;
      const lz = dx * s + dz * c, lx = dx * c - dz * s;
      const post = bx.r < 0.45 && Math.abs(lz) > v.halfL * 0.6;
      v.faceHint = { t: g.time, f: post ? { post: true, x0: clamp(lx, -v.halfW, v.halfW) } : null };
      v.dent(bx.wx, bx.wz, kD, true);
    }
    if (v.damage) v.damage(Math.max(0, kD - 3) * 12);
    if (v === g.player.vehicle) g.cam.shake = Math.max(g.cam.shake || 0, clamp(0.03 + K.m / 900, 0.03, 0.35));
    if (v.driver === 'player') v.lastHitBy = 'player';
    if (!pv) { this.knockOld(it, v, ((bx.wx - v.x) * Math.cos(v.heading) - (bx.wz - v.z) * Math.sin(v.heading))); return; }
    const piece = this.pieceOf(it);
    this.setDown(it, true);
    if (b.dropStaticsAt && K.snap) b.dropStaticsAt(it.x, it.z);
    // (a little spin from where it was struck, low on the item)
    const spin = new THREE.Vector3(nz, 0, -nx).multiplyScalar(engine && v.dyn ? 0 : -vn * 0.6 / Math.max(0.3, bx.hy));
    this.addBody(piece, it, bx, pv, spin, true);
    this.feel(it, bx, near, nx, nz, vn);
  }

  // Sound and sparks of a snap; a hydrant spouts.
  feel(it, bx, near, nx, nz, vn) {
    const g = this.game, K = kindOf(it.kind);
    if (near) {
      const q = clamp(vn / 12, 0.3, 1);
      g.audio.noiseBurst(0.18, K.snd === 'plastic' ? 900 : K.snd === 'glass' ? 1800 : K.snd === 'wood' ? 520 : K.snd === 'stone' ? 220 : 380, 0.35 * q);
      if (K.snd === 'wood') g.audio.noiseBurst(0.08, 1600, 0.2 * q, 1.2, 'bandpass');
      if (K.snd === 'metal') {
        if (g.effects.metalSparks && vn > 5) g.effects.metalSparks(_v.set(bx.wx, 0.4, bx.wz), _up.set(-nx, 0.3, -nz), Math.round(4 + vn * 0.5));
        else g.effects.sparks(new THREE.Vector3(bx.wx, 0.5, bx.wz), 0xffd27a, 5);
        if (K.m > 30) g.audio.tone(160 + rand() * 80, 0.35, 0.05 * q, 'triangle', 0, -50);
      }
      if (K.snd === 'glass' && g.audio.glass) g.audio.glass(bx.wx, bx.wz);
    }
    if (it.kind === 'hydrant') {
      if (g.geysers) g.geysers.start(it.x, it.z, it);
      g.peds.spectate(it.x, it.z, 30, 2, 5);
    } else if (K.m > 60 && near) g.peds.spectate(it.x, it.z, 25, 1, 4);
  }

  // A loose copy of the item, about the middle of its box.
  pieceOf(it) {
    const bx = this.boxOf(it);
    const piece = new THREE.Group();
    piece.position.set(bx.wx, bx.cy, bx.wz);
    piece.quaternion.setFromAxisAngle(_up.set(0, 1, 0), it.ry);
    piece.updateMatrix();
    _m2.copy(piece.matrix).invert();
    for (const e of it.parts) {
      if (it.kind === 'signal' && e.im.material.isMeshBasicMaterial) continue;
      if (e.m0) _m.copy(e.m0); else e.im.getMatrixAt(e.i, _m);
      if (Math.abs(_m.determinant()) < 1e-9) continue; // (broken glass, a folded parasol by day)
      let mat = e.im.material;
      if (e.im.instanceColor) { e.im.getColorAt(e.i, _c); mat = mat.clone(); mat.color.multiply(_c); mat.userData.own = true; }
      const m = new THREE.Mesh(e.im.geometry, mat);
      m.applyMatrix4(_m.premultiply(_m2));
      m.castShadow = !mat.transparent;
      piece.add(m);
    }
    this.game.scene.add(piece);
    return piece;
  }

  // The piece as a body in the engine (vel, spin: its start).
  addBody(piece, it, bx, vel, spin, fresh) {
    const g = this.game, b = this.engine(), Jl = J(), K = kindOf(it.kind);
    const isNew = fresh === true;
    const d = isNew ? { it, piece, vel: vel.clone(), ang: spin.clone(), rest: false, t: 0 } : fresh;
    if (isNew) this.down.push(d);
    if (!b) { this.loose.push(d); return d; }
    // Room in the engine: the oldest piece lying still lets go of its body.
    if (this.held.length >= MAX_BODIES) {
      const o = this.held.find((h) => !this.awake.has(h.rec)) || this.held[0];
      this.release(o);
    }
    const he = new Jl.Vec3(bx.hx, bx.hy, bx.hz);
    const p = piece.position, q = piece.quaternion;
    const at = new Jl.RVec3(p.x, p.y, p.z), rot = new Jl.Quat(q.x, q.y, q.z, q.w);
    // (a wheel: a disc that rolls, its axle along the piece's y)
    // (a hull: an open umbrella resting on its rim and its handle)
    let shape;
    if (it.shape === 'hull' && it.hull) {
      const hs = new Jl.ConvexHullShapeSettings(), tmp = [];
      for (const q of it.hull) { const pv = new Jl.Vec3(q[0], q[1], q[2]); hs.mPoints.push_back(pv); tmp.push(pv); }
      hs.mMaxConvexRadius = 0.01;
      const res = hs.Create();
      shape = res.HasError() ? new Jl.BoxShape(he, 0.01) : res.Get();
      // (kept: the settings let go of their reference as they go; the body
      // takes one of its own. A few hundred bytes per umbrella.)
      shape.AddRef();
      Jl.destroy(hs); for (const t of tmp) Jl.destroy(t);
    } else shape = it.shape === 'cyl' ? new Jl.CylinderShape(bx.hy, bx.hx, Math.min(0.085, bx.hy * 0.8, bx.hx * 0.8)) : new Jl.BoxShape(he, Math.min(0.02, Math.min(bx.hx, bx.hy, bx.hz) * 0.5));
    const st = new Jl.BodyCreationSettings(shape, at, rot, Jl.EMotionType_Dynamic, L_MOVING);
    st.mOverrideMassProperties = Jl.EOverrideMassProperties_CalculateInertia;
    st.mMassPropertiesOverride.mMass = K.m;
    st.mFriction = it.shape === 'cyl' ? 0.9 : 0.55; st.mRestitution = K.e;
    st.mLinearDamping = 0.05; st.mAngularDamping = it.angDamp || (it.shape === 'cyl' ? 0.12 : 0.25);
    st.mMotionQuality = Jl.EMotionQuality_LinearCast;
    const body = b.bi.CreateBody(st);
    Jl.destroy(st); Jl.destroy(he); Jl.destroy(at); Jl.destroy(rot);
    if (!body || !Jl.getPointer(body)) { this.loose.push(d); return d; }
    const id = new Jl.BodyID(body.GetID().GetIndexAndSequenceNumber());
    const moving = vel.lengthSq() > 1e-4 || spin.lengthSq() > 1e-4 || isNew;
    b.bi.AddBody(id, moving ? Jl.EActivation_Activate : Jl.EActivation_DontActivate);
    if (moving) {
      b.tmpV.Set(vel.x, vel.y, vel.z); b.bi.SetLinearVelocity(id, b.tmpV);
      b.tmpV.Set(spin.x, spin.y, spin.z); b.bi.SetAngularVelocity(id, b.tmpV);
    }
    // (in a river, physics.js water(): plastic and wood float, metal, glass and stone go down)
    // (an inflated tyre floats)
    const buoy = K.snd === 'plastic' ? 2.2 : K.snd === 'wood' || K.snd === 'rubber' ? 1.5 : K.snd === 'cloth' || K.snd === 'paper' ? 1.25 : K.snd === 'glass' ? 0.45 : K.snd === 'stone' ? 0.2 : 0.35;
    const rec = { d, body, id, x: p.x, z: p.z, r: Math.max(bx.hx, bx.hy, bx.hz), m: K.m, vy: vel.y, kick: 0, snd: K.snd, buoy };
    d.rec = rec; d.rest = false;
    this.held.push(rec);
    if (moving) this.awake.add(rec);
    return d;
  }

  // The body goes, the piece stays where it lies (frozen).
  release(rec) {
    const b = this.game.bodies, Jl = J();
    if (b && b.bi && !b.broken) { b.bi.RemoveBody(rec.id); b.bi.DestroyBody(rec.id); }
    if (Jl) Jl.destroy(rec.id);
    this.awake.delete(rec);
    const i = this.held.indexOf(rec);
    if (i >= 0) this.held.splice(i, 1);
    rec.d.rec = null; rec.d.rest = true;
  }

  update(dt) {
    const g = this.game, f = g.world && g.world.furniture;
    if (!f || !f.knockables) return;
    if (this.built !== f) this.build(f);
    const b = this.engine();
    // The engine went (failed): pieces lie where they are.
    if (g.bodies && g.bodies.broken && this.held.length) for (const r of [...this.held]) { this.awake.delete(r); this.held.splice(this.held.indexOf(r), 1); r.d.rec = null; r.d.rest = true; }
    // Vehicles the engine does not drive running into items (the game's
    // cars far off, two-wheelers, trams), and every car until it has loaded.
    for (const v of g.peds.fast || []) {
      if (v.isBoat || (v.dead && v.speed < 3.5) || (b && v.dyn && b.dyn && b.dyn.cars.has(v))) continue;
      const sp = v.speed;
      if (sp < 3.5) continue;
      this.sweep(v, sp, dt * 3, false);
    }
    // Pieces in the engine: where they are, which still move.
    if (b) this.track(dt, b);
    this.step(dt);
    this.kicks(dt);
    if (b) this.pedKicks(dt, b);
    if ((this.down.length || this.cracked.length) && (this.checkT = (this.checkT || 0) - dt) <= 0) {
      this.checkT = 1;
      // Broken glass of a shelter still standing: new panes once the
      // player is far off.
      for (let i = this.cracked.length - 1; i >= 0; i--) {
        const it = this.cracked[i];
        if (!it.down && dist(it.x, it.z, g.player.x, g.player.z) > 140) this.mend(it);
      }
      for (let i = this.down.length - 1; i >= 0; i--) {
        const d = this.down[i];
        if (d.held) continue; // (in the player's hands, systems/carryThrow.js)
        const px = d.piece && d.piece.parent ? d.piece.position.x : d.it.x, pz = d.piece && d.piece.parent ? d.piece.position.z : d.it.z;
        const dp = Math.min(dist(d.it.x, d.it.z, g.player.x, g.player.z), dist(px, pz, g.player.x, g.player.z));
        // Lying still far off: its body goes; near again, it gets one back.
        if (d.rec && !this.awake.has(d.rec) && dp > 75) this.release(d.rec);
        else if (!d.rec && !d.old && b && d.piece && d.piece.parent && d.rest && dp < 50 && this.held.length < MAX_BODIES - 4) this.addBody(d.piece, d.it, this.boxOf(d.it), _v.set(0, 0, 0), _up.set(0, 0, 0), d);
        // Put back what lies far from the player and out of sight.
        if (dp < 140) continue;
        if (d.rec) this.release(d.rec);
        this.drop(d);
        d.rest = true;
        this.setDown(d.it, false);
        if (!d.it.light && g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(d.it.x, d.it.z);
        this.down.splice(i, 1);
      }
    }
  }

  // Read the bodies back: pose, waking, the thud of a landing.
  track(dt, b) {
    const g = this.game, pl = g.player, hits = this.hits || (this.hits = []);
    hits.length = 0;
    for (const r of this.held.slice()) {
      const active = r.body.IsActive();
      if (!active) { this.awake.delete(r); continue; }
      this.awake.add(r);
      const p = r.body.GetPosition(), q = r.body.GetRotation(), lv = r.body.GetLinearVelocity();
      const piece = r.d.piece;
      piece.position.set(p.GetX(), p.GetY(), p.GetZ());
      piece.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      r.x = piece.position.x; r.z = piece.position.z;
      const vy = lv.GetY();
      // A landing: from falling to stopped.
      if (r.vy < -2.5 && vy > r.vy + 2 && piece.position.y > -1 && dist(r.x, r.z, pl.x, pl.z) < 45) {
        const k = clamp(-r.vy / 9, 0.15, 1) * clamp(r.m / 60, 0.4, 1);
        // (a bag, a cup, a phone: a soft slap or a click, not a thud)
        if (r.m < 3) g.audio.noiseBurst(0.04 + 0.03 * k, r.snd === 'cloth' || r.snd === 'paper' ? 1100 : 2600, 0.03 + 0.1 * k * r.m);
        else g.audio.noiseBurst(0.1 + k * 0.1, r.snd === 'plastic' ? 700 : r.snd === 'glass' ? 1500 : 320, 0.3 * k);
        if (r.snd === 'metal' && r.m > 30) g.audio.tone(180 + rand() * 120, 0.25, 0.035 * k, 'triangle', 0, -60);
      }
      r.vy = vy;
      // Flying into a chair or a table still standing: it goes over too.
      const hs = lv.GetX() * lv.GetX() + lv.GetZ() * lv.GetZ();
      if (hs > 2.25 && piece.position.y < 1.6) hits.push(r, lv.GetX(), lv.GetZ(), Math.sqrt(hs));
      // Fell through to nowhere (or out of the town): it goes.
      if (piece.position.y < -20) { r.d.t = 99; this.release(r); }
    }
    for (let i = 0; i < hits.length; i += 4) if (hits[i].d.rec === hits[i]) this.domino(hits[i], hits[i + 1], hits[i + 2], hits[i + 3]);
  }

  // A piece flying at vx, vz (speed sp) meets an item standing free: it is
  // knocked over, with a share of the piece's speed by their weights.
  domino(r, vx, vz, sp) {
    if (r.m < 3) return; // (a bag or a cup flying does not knock over a table)
    const l = this.hash.get(Math.floor(r.x / CELL) + ',' + Math.floor(r.z / CELL));
    if (!l) return;
    for (const it of l) {
      if (it.down || it.off) continue;
      const K = kindOf(it.kind);
      if (K.snap) continue;
      const bx = this.boxOf(it), dx = bx.wx - r.x, dz = bx.wz - r.z, dd = Math.hypot(dx, dz);
      if (dd > r.r * 0.8 + bx.r * 0.7 || dx * vx + dz * vz <= 0) continue;
      if (this.held.length >= MAX_BODIES && !this.held.some((h) => !this.awake.has(h))) return;
      const k = (1 + K.e) * r.m / (r.m + K.m) * 0.7;
      const piece = this.pieceOf(it);
      this.setDown(it, true);
      this.addBody(piece, it, bx, _v.set(vx * k, Math.min(2.5, sp * 0.15), vz * k), _up.set(vz, 0, -vx).multiplyScalar(-k * 1.5 / Math.max(0.3, bx.hy)), true);
    }
  }

  // The player on foot moves what lies (and the light things that stand
  // free) out of the way with his feet: a shove as he walks, a kick as he
  // runs.
  kicks(dt) {
    const g = this.game, pl = g.player, b = this.engine();
    if (!b || pl.vehicle || pl.dead || pl.rag) return;
    const sp = Math.hypot(pl.vx || 0, pl.vz || 0);
    if (sp < 0.8) return;
    const nx = pl.vx / sp, nz = pl.vz / sp;
    for (const r of this.held) {
      if ((r.kick -= dt) > 0) continue;
      const dx = r.x - pl.x, dz = r.z - pl.z, dd = Math.hypot(dx, dz);
      if (dd > r.r + 0.45 || (dx * nx + dz * nz) < 0) continue;
      const p = r.d.piece.position;
      if (p.y > 1.4) continue;
      const k = Math.min(r.m, 30) * sp * (sp > 4 ? 1.1 : 0.6);
      b.tmpV.Set(nx * k, k * (sp > 4 ? 0.35 : 0.1), nz * k);
      b.tmpR.Set(p.x - nx * 0.1, Math.max(0.1, p.y - 0.1), p.z - nz * 0.1);
      b.bi.AddImpulse(r.id, b.tmpV, b.tmpR);
      b.bi.ActivateBody(r.id);
      this.awake.add(r);
      r.kick = 0.35;
      g.audio.noiseBurst(0.08, r.snd === 'plastic' ? 800 : 400, 0.15 * Math.min(1, sp / 5));
    }
    // A café chair or a flower bucket in his way is shoved over.
    if (sp < 2.5) return;
    const l = this.hash.get(Math.floor((pl.x + nx * 0.6) / CELL) + ',' + Math.floor((pl.z + nz * 0.6) / CELL));
    if (!l) return;
    for (const it of l) {
      if (it.down || it.off || kindOf(it.kind).snap) continue;
      const bx = this.boxOf(it), dx = bx.wx - pl.x, dz = bx.wz - pl.z;
      if (Math.hypot(dx, dz) > bx.r + 0.5 || dx * nx + dz * nz < 0) continue;
      const piece = this.pieceOf(it);
      this.setDown(it, true);
      const K = kindOf(it.kind), v = Math.min(sp * 1.2, 4 * Math.sqrt(10 / K.m) + sp * 0.3);
      this.addBody(piece, it, bx, _v.set(nx * v, 0.6, nz * v), _up.set(nz, 0, -nx).multiplyScalar(-v * 1.2), true);
      g.audio.noiseBurst(0.12, K.snd === 'plastic' ? 800 : 420, 0.22);
    }
  }

  // Passers-by walking into a piece lying on the pavement push it aside
  // with a foot (they do not walk through a fallen bin).
  pedKicks(dt, b) {
    const g = this.game, pl = g.player, peds = g.peds && g.peds.list;
    if (!peds || !this.held.length) return;
    for (const r of this.held) {
      if ((r.pk = (r.pk || 0) - dt) > 0) continue;
      if (Math.abs(r.x - pl.x) > 60 || Math.abs(r.z - pl.z) > 60) continue;
      const pp = r.d.piece.position;
      if (pp.y > 1.2) continue;
      const R = r.r + 0.35;
      for (const p of peds) {
        if (!(p.speed > 0.5) || p.dead || p.inVehicle || p.rag || p.fly || p.bench) continue;
        const dx = r.x - p.x, dz = r.z - p.z;
        if (Math.abs(dx) > R || Math.abs(dz) > R) continue;
        const dd = Math.hypot(dx, dz), hx = Math.sin(p.heading), hz = Math.cos(p.heading);
        if (dd > R || dx * hx + dz * hz < 0) continue;
        const k = Math.min(r.m, 25) * Math.min(p.speed, 4) * 0.45;
        b.tmpV.Set(hx * k, k * 0.08, hz * k);
        b.tmpR.Set(pp.x - hx * 0.1, Math.max(0.08, pp.y - 0.1), pp.z - hz * 0.1);
        b.bi.AddImpulse(r.id, b.tmpV, b.tmpR);
        b.bi.ActivateBody(r.id);
        this.awake.add(r);
        r.pk = 0.6;
        if (dist(r.x, r.z, pl.x, pl.z) < 25) g.audio.noiseBurst(0.07, r.snd === 'plastic' ? 800 : 400, 0.1);
        break;
      }
    }
  }

  // A bullet through the pieces lying about (weapons.trace): the nearest
  // one it meets.
  rayHit(o, d, maxD) {
    let best = null, bd = maxD;
    // A shelter's glass still standing (its panes, in its own frame).
    for (const it of this.glassy || []) {
      if (it.broken || it.down || Math.abs(it.x - o.x) > bd + 3 || Math.abs(it.z - o.z) > bd + 3) continue;
      const c = Math.cos(it.ry), s = Math.sin(it.ry), rx = o.x - it.x, rz = o.z - it.z;
      const ox = rx * c - rz * s, oz = rx * s + rz * c, dx = d.x * c - d.z * s, dz = d.x * s + d.z * c;
      // (the back pane at z -0.6, the side one at x 1.9, from 0.25 to 2.25 m up)
      for (const [ax, lo, hi, ob, db, oo, dd] of [[-0.6, -1.85, 1.85, oz, dz, ox, dx], [1.9, -0.55, 0.45, ox, dx, oz, dz]]) {
        if (Math.abs(db) < 1e-6) continue;
        const t = (ax - ob) / db;
        if (t < 0 || t >= bd) continue;
        const u = oo + dd * t, y = o.y + d.y * t;
        if (u < lo || u > hi || y < 0.25 || y > 2.25) continue;
        bd = t; best = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'debris', target: { glassOf: it } };
      }
    }
    // What stands on the pavement (a bin, a bench, a post): its own box
    // (the grid's metre-wide cell round it no longer stops bullets,
    // weapons.rayWorld).
    const st = this.standingRay(o, d, bd);
    if (st) { bd = st.dist; best = st; }
    for (const r of this.held) {
      const p = r.d.piece.position;
      const cx = p.x - o.x, cy = p.y - o.y, cz = p.z - o.z;
      const tc = cx * d.x + cy * d.y + cz * d.z, rr = r.r * 0.8;
      if (tc < 0 || tc > bd + rr) continue;
      const m2 = cx * cx + cy * cy + cz * cz - tc * tc;
      if (m2 > rr * rr) continue;
      const t = tc - Math.sqrt(rr * rr - m2);
      if (t >= 0 && t < bd) { bd = t; best = { dist: t, point: o.clone().addScaledVector(d, t), kind: 'debris', target: r }; }
    }
    return best;
  }

  // The standing items a ray meets first, within maxD: walked through the
  // hash cells along it, each item tested once.
  standingRay(o, d, maxD) {
    if (!this.hash.size) return null;
    const stamp = (this.rayStamp = (this.rayStamp || 0) + 1);
    const len = Math.min(maxD, 160), R = 2.4;
    let best = null, bd = len;
    for (let s0 = 0; s0 < len && s0 <= bd + R; s0 += CELL) {
      const s1 = Math.min(len, s0 + CELL);
      const xa = o.x + d.x * s0, xb = o.x + d.x * s1, za = o.z + d.z * s0, zb = o.z + d.z * s1;
      for (let cz = Math.floor((Math.min(za, zb) - R) / CELL); cz <= Math.floor((Math.max(za, zb) + R) / CELL); cz++) {
        for (let cx = Math.floor((Math.min(xa, xb) - R) / CELL); cx <= Math.floor((Math.max(xa, xb) + R) / CELL); cx++) {
          const l = this.hash.get(cx + ',' + cz);
          if (!l) continue;
          for (const it of l) {
            if (it.rs === stamp) continue;
            it.rs = stamp;
            if (it.down || it.off || NO_RAY.has(it.kind)) continue;
            const t = this.rayItem(it, o, d, bd);
            if (t >= 0 && t < bd) { bd = t; best = it; }
          }
        }
      }
    }
    return best ? { dist: bd, point: o.clone().addScaledVector(d, bd), kind: 'debris', target: { standing: best } } : null;
  }

  // Ray (o, unit d) against a standing item: distance, or -1.
  rayItem(it, o, d, maxD) {
    const bx = this.boxOf(it);
    if (POST.has(it.kind)) {
      // (the post: a thin upright cylinder at the item's foot)
      const r = it.kind === 'signal' ? 0.1 : 0.06, ox = o.x - it.x, oz = o.z - it.z;
      const a = d.x * d.x + d.z * d.z;
      if (a < 1e-9) return -1;
      const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
      if (disc < 0) return -1;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t < 0 || t > maxD) return -1;
      const y = o.y + d.y * t;
      return y >= 0 && y <= bx.cy + bx.hy ? t : -1;
    }
    // (in the box's own frame, turned by ry about its middle)
    const c = Math.cos(it.ry), s = Math.sin(it.ry);
    const rx = o.x - bx.wx, rz = o.z - bx.wz;
    const P = [rx * c - rz * s, o.y - bx.cy, rx * s + rz * c], D = [d.x * c - d.z * s, d.y, d.x * s + d.z * c], H = [bx.hx, bx.hy, bx.hz];
    let t0 = 0, t1 = maxD;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(D[i]) < 1e-9) { if (Math.abs(P[i]) > H[i]) return -1; continue; }
      let a = (-H[i] - P[i]) / D[i], b = (H[i] - P[i]) / D[i];
      if (a > b) { const q = a; a = b; b = q; }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return -1;
    }
    return t0;
  }

  // The player on foot (circle o.x, o.z, radius r, feet at o.y) against
  // the benches: pushed out of their box, unless he is above them.
  footPush(o, r) {
    if (!this.hash.size) return;
    for (let cz = Math.floor((o.z - r - 1.5) / CELL); cz <= Math.floor((o.z + r + 1.5) / CELL); cz++) {
      for (let cx = Math.floor((o.x - r - 1.5) / CELL); cx <= Math.floor((o.x + r + 1.5) / CELL); cx++) {
        const l = this.hash.get(cx + ',' + cz);
        if (!l) continue;
        for (const it of l) {
          if (!FOOT.has(it.kind) || it.down || it.off) continue;
          const bx = this.boxOf(it);
          if ((o.y || 0) > bx.cy + bx.hy - 0.05) continue;
          const c = Math.cos(it.ry), s = Math.sin(it.ry);
          const dx = o.x - bx.wx, dz = o.z - bx.wz;
          if (Math.abs(dx) > bx.r + r || Math.abs(dz) > bx.r + r) continue;
          let lx = dx * c - dz * s, lz = dx * s + dz * c;
          const qx = clamp(lx, -bx.hx, bx.hx), qz = clamp(lz, -bx.hz, bx.hz);
          const ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
          if (d2 >= r * r) continue;
          if (d2 < 1e-9) {
            // (inside: out through the nearest side)
            if (bx.hx - Math.abs(lx) < bx.hz - Math.abs(lz)) lx = Math.sign(lx || 1) * (bx.hx + r); else lz = Math.sign(lz || 1) * (bx.hz + r);
          } else {
            const dd = Math.sqrt(d2);
            lx = qx + (ex / dd) * r; lz = qz + (ez / dd) * r;
          }
          o.x = bx.wx + lx * c + lz * s;
          o.z = bx.wz - lx * s + lz * c;
        }
      }
    }
  }

  // A bench at (x, z) the player could vault: the top of it, or 0.
  footTop(x, z) {
    const l = this.hash.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    if (!l) return 0;
    for (const it of l) {
      if (!FOOT.has(it.kind) || it.down || it.off) continue;
      const bx = this.boxOf(it), c = Math.cos(it.ry), s = Math.sin(it.ry);
      const dx = x - bx.wx, dz = z - bx.wz;
      if (Math.abs(dx * c - dz * s) < bx.hx + 0.1 && Math.abs(dx * s + dz * c) < bx.hz + 0.1) return bx.cy + bx.hy;
    }
    return 0;
  }

  // Shot: a push where the bullet struck, sparks off metal.
  shot(hit, dir, dmg) {
    const g = this.game, b = this.engine(), r = hit.target;
    if (r && r.glassOf) { this.shatter(r.glassOf, dir.x * 3, dir.z * 3, dir.x, dir.z); return; }
    if (r && r.standing) { this.shotStanding(r.standing, hit.point, dir, dmg); return; }
    if (!b || !r || !this.held.includes(r)) return;
    const k = clamp(dmg * 0.9, 12, 160);
    b.tmpV.Set(dir.x * k, dir.y * k + k * 0.15, dir.z * k);
    b.tmpR.Set(hit.point.x, hit.point.y, hit.point.z);
    b.bi.AddImpulse(r.id, b.tmpV, b.tmpR);
    b.bi.ActivateBody(r.id);
    this.awake.add(r);
    if (r.snd === 'metal') g.effects.sparks(hit.point, 0xffe0a0, 4);
    g.audio.noiseBurst(0.05, r.snd === 'plastic' ? 1200 : 2400, 0.2, 0.8, 'highpass');
  }

  // A bullet into something standing: sparks off metal, splinters off
  // wood, chips off stone; what stands free or hangs by little (a bin, a
  // chair, a bike against its hoop) is knocked over.
  shotStanding(it, p, dir, dmg) {
    const g = this.game, K = kindOf(it.kind);
    if (K.snd === 'metal') {
      if (g.effects.metalSparks) g.effects.metalSparks(p, _up.set(-dir.x, 0.2, -dir.z), 5); else g.effects.sparks(p, 0xffe0a0, 4);
      g.audio.impact('metal', p.x, p.z, 0.7);
    } else if (K.snd === 'wood') {
      g.effects.sparks(p, 0x8a6a48, 5);
      g.audio.noiseBurst(0.06, 1400, 0.22, 1.1, 'bandpass');
    } else if (K.snd === 'stone') {
      g.effects.sparks(p, 0xd8cdb5, 4);
      g.audio.impact('stone', p.x, p.z, 0.8);
    } else {
      g.effects.sparks(p, 0xe8e8e8, 3);
      g.audio.noiseBurst(0.05, K.snd === 'glass' ? 2600 : 1200, 0.2, 0.8, 'highpass');
    }
    if (K.snap > 2.5 || K.m > 25 || !this.engine()) return;
    const bx = this.boxOf(it), piece = this.pieceOf(it);
    this.setDown(it, true);
    if (g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(it.x, it.z);
    const v = clamp(dmg * 0.05, 0.8, 3.5) * Math.sqrt(12 / K.m);
    // (pushed high: it tips over rather than slides)
    const hy = clamp(p.y - bx.cy, -bx.hy, bx.hy) / Math.max(0.2, bx.hy);
    this.addBody(piece, it, bx, _v.set(dir.x * v, 0.4, dir.z * v), _up.set(dir.z, 0, -dir.x).multiplyScalar(-v * (1 + hy) * 1.5 / Math.max(0.3, bx.hy)), true);
  }

  // The weight (kg) of an item of this kind.
  kindMass(kind) { return kindOf(kind).m; }

  // Blown over by the wind (downwash.js): what stands free goes into the
  // engine, sliding at (vx, vy, vz) and tipping about (ax, 0, az). True if
  // it went.
  windOver(it, vx, vy, vz, ax, az) {
    const g = this.game, K = kindOf(it.kind);
    if (it.down || it.off || K.snap > 0 || !this.engine()) return false;
    const bx = this.boxOf(it), piece = this.pieceOf(it);
    this.setDown(it, true);
    if (g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(it.x, it.z);
    this.addBody(piece, it, bx, _v.set(vx, vy, vz), _up.set(ax, 0, az), true);
    if (dist(it.x, it.z, g.player.x, g.player.z) < 40) g.audio.noiseBurst(0.12, K.snd === 'plastic' ? 900 : 420, 0.22, 0.9);
    return true;
  }

  // A blast: what stands near it is torn off (unless bolted down hard),
  // what lies is thrown.
  blast(x, y, z, radius) {
    const g = this.game, f = g.world && g.world.furniture, b = this.engine();
    if (!f || !f.knockables || !b) return;
    if (this.built !== f) this.build(f);
    const R = radius;
    for (let cz = Math.floor((z - R) / CELL); cz <= Math.floor((z + R) / CELL); cz++) for (let cx = Math.floor((x - R) / CELL); cx <= Math.floor((x + R) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const it of l) {
        if (it.down || it.off) continue;
        const bx = this.boxOf(it), dx = bx.wx - x, dz = bx.wz - z, d = Math.hypot(dx, dz);
        if (d > R) continue;
        const K = kindOf(it.kind), k = clamp(1 - (d - 0.5) / R, 0, 1);
        if (it.glass && !it.broken && k > 0.15) this.shatter(it, dx * 4 / (d || 1), dz * 4 / (d || 1), dx / (d || 1), dz / (d || 1));
        // (the blast as a car would be: ~16 m/s at its heart)
        if (16 * k < K.snap * 1.1) continue;
        const piece = this.pieceOf(it);
        this.setDown(it, true);
        b.dropStaticsAt(it.x, it.z);
        const nx = dx / (d || 1), nz = dz / (d || 1), s = 14 * k * Math.min(1, Math.sqrt(25 / K.m));
        this.addBody(piece, it, bx, _v.set(nx * s, 3 + 5 * k * Math.min(1, Math.sqrt(40 / K.m)), nz * s), _up.set(rand.range(-1, 1), rand.range(-0.5, 0.5), rand.range(-1, 1)).multiplyScalar(6 * k), true);
        if (it.kind === 'hydrant' && g.geysers) g.geysers.start(it.x, it.z, it);
      }
    }
    for (const r of this.held) {
      const p = r.d.piece.position, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz, p.y - y);
      if (d > R) continue;
      const k = clamp(1 - d / R, 0, 1), m = r.m * Math.min(1, Math.sqrt(40 / r.m));
      b.tmpV.Set((dx / (d || 1)) * 12 * k * m, (4 + 5 * k) * k * m, (dz / (d || 1)) * 12 * k * m);
      b.tmpR.Set(p.x, p.y - 0.1, p.z);
      b.bi.AddImpulse(r.id, b.tmpV, b.tmpR);
      b.bi.ActivateBody(r.id);
      this.awake.add(r);
    }
  }

  // The nearest standing item of a kind within r (a Vélo'v in its dock).
  nearest(x, z, r, kind) {
    const f = this.game.world && this.game.world.furniture;
    if (!f || !f.knockables) return null;
    if (this.built !== f) this.build(f);
    let best = null, bd = r;
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (l) for (const it of l) if (!it.down && !it.off && it.kind === kind) { const d = dist(it.x, it.z, x, z); if (d < bd) { bd = d; best = it; } }
    }
    return best;
  }

  // Taken away whole (a hired bike): gone from its spot until the player
  // is far off, then back.
  takeAway(it) {
    const f = this.game.world.furniture;
    this.setDown(it, true);
    if (this.game.bodies && this.game.bodies.dropStaticsAt) this.game.bodies.dropStaticsAt(it.x, it.z);
    this.down.push({ it, piece: null, rest: true, t: 0 });
  }

  // The old way (no engine yet): a loose copy thrown ahead of the car and
  // aside, spinning, its own flight.
  knockOld(it, v, lat) {
    const g = this.game, f = g.world.furniture;
    const piece = new THREE.Group();
    piece.position.set(it.x, it.cy, it.z);
    for (const e of it.parts) {
      if (e.m0) _m.copy(e.m0); else e.im.getMatrixAt(e.i, _m);
      if (Math.abs(_m.determinant()) < 1e-9) continue; // (broken glass, a folded parasol by day)
      let mat = e.im.material;
      if (e.im.instanceColor) { e.im.getColorAt(e.i, _c); mat = mat.clone(); mat.color.multiply(_c); mat.userData.own = true; }
      const m = new THREE.Mesh(e.im.geometry, mat);
      m.applyMatrix4(_m);
      m.position.x -= it.x; m.position.y -= it.cy; m.position.z -= it.z;
      m.castShadow = true;
      piece.add(m);
    }
    this.setDown(it, true);
    if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(it.x, it.z);
    g.scene.add(piece);
    const sp = v.speed, side = lat >= 0 ? 1 : -1, rx = Math.cos(v.heading) * side, rz = -Math.sin(v.heading) * side;
    const K = kindOf(it.kind), M = kgOf(v), k = (1 + K.e) * M / (M + K.m) * rand.range(0.9, 1.05), up = clamp(sp * 0.18, 1, 5) * rand.range(0.7, 1.2) * Math.min(1, Math.sqrt(30 / K.m));
    const vel = new THREE.Vector3(v.vx * k + rx * rand.range(0.5, 2), up, v.vz * k + rz * rand.range(0.5, 2));
    const ang = new THREE.Vector3(rand.range(-1, 1), rand.range(-0.5, 0.5), rand.range(-1, 1)).normalize().multiplyScalar(rand.range(5, 12) * Math.min(1, sp / 10));
    const d = { it, piece, vel, ang, rest: false, t: 0, old: true };
    this.loose.push(d);
    this.down.push(d);
    // Too many lying around: the oldest settled ones stay where they are, frozen.
    if (this.loose.length > MAX_LOOSE) { const o = this.loose.shift(); o.rest = true; }
    this.feel(it, { wx: it.x, wz: it.z }, dist(v.x, v.z, g.player.x, g.player.z) < 50, Math.sin(v.heading), Math.cos(v.heading), sp);
  }

  // Loose pieces of the old way: gravity, bounces on the road, friction,
  // then rest lying down.
  step(dt) {
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const d = this.loose[i];
      if (d.rest || !d.piece || d.rec) { this.loose.splice(i, 1); continue; }
      const p = d.piece;
      d.t += dt;
      d.vel.y -= 9.8 * dt;
      p.position.addScaledVector(d.vel, dt);
      const w = d.ang.length();
      if (w > 1e-3) { _q.setFromAxisAngle(_v.copy(d.ang).divideScalar(w), w * dt); p.quaternion.premultiply(_q); }
      // How high its middle sits on the ground: the full height upright,
      // a thin one lying on its side.
      _up.set(0, 1, 0).applyQuaternion(p.quaternion);
      const cy = d.old ? d.it.cy : this.boxOf(d.it).cy;
      const lieY = Math.min(0.18, cy), floor = lieY + (cy - lieY) * Math.abs(_up.y) ** 3;
      // Walls stop it.
      const grid = this.game.grid;
      if (grid.blocked(p.position.x, p.position.z) && grid.type(p.position.x, p.position.z) !== T.OBST) {
        p.position.x -= d.vel.x * dt; p.position.z -= d.vel.z * dt;
        d.vel.x *= -0.3; d.vel.z *= -0.3;
      }
      if (p.position.y < floor) {
        p.position.y = floor;
        if (d.vel.y < 0) d.vel.y = -d.vel.y * 0.3;
        d.vel.x *= 0.82; d.vel.z *= 0.82;
        d.ang.multiplyScalar(0.8);
        if (Math.abs(d.vel.y) < 0.6) d.vel.y = 0;
        // Gravity topples it onto its side unless it stands straight.
        const uy = _up.y;
        if (Math.abs(uy) < 0.97 && Math.abs(uy) > 0.02) {
          _v.set(0, 1, 0).cross(_up).normalize().multiplyScalar(Math.sign(uy) * 9 * dt);
          d.ang.add(_v);
        }
      }
      if (d.t > 0.4 && p.position.y <= floor + 0.01 && d.vel.lengthSq() < 0.05 && d.ang.lengthSq() < 0.2) { d.rest = true; this.loose.splice(i, 1); }
      else if (d.t > 12) { d.rest = true; this.loose.splice(i, 1); }
    }
  }

  drop(d) {
    const p = d.piece;
    if (!p) return;
    p.removeFromParent();
    p.traverse((o) => { if (o.material && o.material.userData.own) o.material.dispose(); });
    d.piece = null;
  }
}
