// The kerbs as something wheels meet. The ground the engine knows is one
// level slab (physics.js) and the kerb only drawn (groundDetail.js): a car
// left the carriageway for the pavement without a jolt, a moto took a kerb
// at a slant at 90 km/h and rode on.
//
// Now the surveyed kerb lines (world/kerbs.json, the Métropole's PCRS) are
// stones in the engine wherever it builds its walls (round the cars it
// drives, the bodies falling, the pieces rolling): a box 13 cm high and
// 30 cm wide along each line, on its pavement side. The wheels of the cars
// on Jolt ride up it and drop off its back, the springs take the jolt, the
// car loses a little speed; a ragdoll, a bin, a lying scooter stop against
// it as against the real stone.
//
// What the player rides is watched wheel by wheel (drive()): the thump, a
// shake, and what a kerb does to what has no springs in the engine (his
// bikes and scooters ride on the game's own physics, vehicle.js):
//  - square on, the bike hops it (the forks dive, it bucks, some speed
//    gone); too fast on a kick scooter's little wheels, over the bars;
//  - at a slant, the front tyre climbing it is turned aside along the
//    stone: past walking pace the two-wheeler goes down;
//  - a car's wheel struck square at speed is bent (vehicle.bendWheel),
//    harder still and the tyre bursts.

import kerbs from '../world/kerbs.json';
import { T } from '../world/grid.js';
import { clamp } from '../util.js';
import { J } from './physics.js';

const H = 0.13; // the stone's height above the carriageway (m)
const W = 0.3; // its width, on the pavement side of the line
const CELL = 8; // hash cell (m)

// Which side of a line is the pavement: the carriageway one side, anything
// walkable the other (a line with road both sides, or neither, is no kerb).
const walk = (t) => t === T.OPEN || t === T.PLAZA || t === T.GRASS || t === T.OBST;

export class KerbBumps {
  constructor(game) {
    this.game = game;
    this.segs = null; // Float32Array: ax, az, bx, bz, nx, nz (towards the pavement), len, (pad)
    this.hash = null; // "cx,cz" → [segment index]
    this.prev = null; // the ridden vehicle's wheels last frame
    this.hits = 0;
    this.cool = 0;
  }

  // Once, on the city's grid: the lines into segments, each with its
  // pavement side, hashed by 8 m cells.
  build() {
    const g = this.game.world && this.game.world.grid;
    if (!g) return false;
    const out = [], hash = new Map();
    // (+1: the pavement on the normal's side; -1 the other; 0 not a kerb
    // here: road both sides, as where a survey line runs across a street)
    const side = (x, z, nx, nz) => {
      let p = 0, m = 0;
      for (const d of [0.6, 1.2, 2]) {
        const a = g.type(x + nx * d, z + nz * d), b = g.type(x - nx * d, z - nz * d);
        if (b === T.ROAD && walk(a)) p++;
        else if (a === T.ROAD && walk(b)) m++;
      }
      return p >= 2 && !m ? 1 : m >= 2 && !p ? -1 : 0;
    };
    for (const fl of kerbs.lines) {
      const m = fl.length / 2;
      let x = fl[0] / 100, z = fl[1] / 100;
      for (let k = 1; k < m; k++) {
        const ax = x, az = z;
        x += fl[2 * k] / 100; z += fl[2 * k + 1] / 100;
        const dx = x - ax, dz = z - az, L = Math.hypot(dx, dz);
        if (L < 0.2) continue;
        // (the normal to the left of a → b; flipped if the pavement is the other way)
        let nx = -dz / L, nz = dx / L;
        // a long segment decides along its length (a corner's sides differ)
        let p = 0, q = 0;
        const N = Math.max(1, Math.min(6, Math.round(L / 3)));
        for (let i = 0; i < N; i++) { const t = (i + 0.5) / N, r = side(ax + dx * t, az + dz * t, nx, nz); if (r > 0) p++; else if (r < 0) q++; }
        // (most of its length must say so, and nothing against)
        if (p && q) continue;
        if (Math.max(p, q) * 2 < N) continue;
        if (q) { nx = -nx; nz = -nz; }
        const i = out.length / 8;
        out.push(ax, az, x, z, nx, nz, L, 0);
        // into every hash cell the segment (with its stone) crosses
        const c0x = Math.floor((Math.min(ax, x) - W) / CELL), c1x = Math.floor((Math.max(ax, x) + W) / CELL);
        const c0z = Math.floor((Math.min(az, z) - W) / CELL), c1z = Math.floor((Math.max(az, z) + W) / CELL);
        for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
          const key = cx + ',' + cz;
          const l = hash.get(key);
          if (l) l.push(i); else hash.set(key, [i]);
        }
      }
    }
    this.segs = new Float32Array(out);
    this.hash = hash;
    return true;
  }

  ready() { return !!this.segs || this.build(); }

  // The kerb stones of a block of the engine's walls (physics.js
  // ensureStatics): each segment clipped to the block, as a box.
  statics(x0, z0, size, ids) {
    if (!this.ready() || this.game.interior) return;
    const Jl = J(), w = this.game.bodies, S = this.segs;
    const seen = new Set();
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor((z0 + size) / CELL); cz++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor((x0 + size) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const i of l) {
        if (seen.has(i)) continue;
        seen.add(i);
        const o = i * 8;
        let ax = S[o], az = S[o + 1], bx = S[o + 2], bz = S[o + 3];
        const nx = S[o + 4], nz = S[o + 5];
        // (the stone's centre line, W/2 onto the pavement)
        ax += nx * W / 2; az += nz * W / 2; bx += nx * W / 2; bz += nz * W / 2;
        // Clipped to the block (Liang-Barsky): each block owns its part.
        let t0 = 0, t1 = 1;
        const dx = bx - ax, dz = bz - az;
        const clip = (p, q) => {
          if (Math.abs(p) < 1e-9) return q >= 0;
          const r = q / p;
          if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
          return true;
        };
        if (!clip(-dx, ax - x0) || !clip(dx, x0 + size - ax) || !clip(-dz, az - z0) || !clip(dz, z0 + size - az)) continue;
        const L = Math.hypot(dx, dz) * (t1 - t0);
        if (L < 0.05) continue;
        const cxm = ax + dx * (t0 + t1) / 2, czm = az + dz * (t0 + t1) / 2;
        // (the box's long axis along the line: a turn about y)
        const yaw = Math.atan2(dx, dz);
        const he = new Jl.Vec3(W / 2, H / 2, L / 2 + 0.01), at = new Jl.RVec3(cxm, H / 2, czm);
        const rot = new Jl.Quat(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
        const st = new Jl.BodyCreationSettings(new Jl.BoxShape(he, 0.03), at, rot, Jl.EMotionType_Static, 0);
        st.mFriction = 0.8; st.mRestitution = 0.05;
        const body = w.bi.CreateBody(st);
        Jl.destroy(st); Jl.destroy(he); Jl.destroy(at); Jl.destroy(rot);
        if (!body || !Jl.getPointer(body)) continue;
        const id = body.GetID();
        w.bi.AddBody(id, Jl.EActivation_DontActivate);
        ids.push(new Jl.BodyID(id.GetIndexAndSequenceNumber()));
      }
    }
  }

  // The kerb crossed going from (x0, z0) to (x1, z1): the first one met,
  // { up (onto the pavement), sin (of the angle to the line: 1 square on,
  // small at a slant), vn (speed into it, m/s, given the step's time), nx, nz }.
  crossing(x0, z0, x1, z1) {
    if (!this.ready()) return null;
    const S = this.segs, dx = x1 - x0, dz = z1 - z0, step = Math.hypot(dx, dz);
    if (step < 1e-4 || step > 6) return null;
    let best = null, bt = 2;
    const c0x = Math.floor(Math.min(x0, x1) / CELL), c1x = Math.floor(Math.max(x0, x1) / CELL);
    const c0z = Math.floor(Math.min(z0, z1) / CELL), c1z = Math.floor(Math.max(z0, z1) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const i of l) {
        const o = i * 8, ax = S[o], az = S[o + 1], ex = S[o + 2] - ax, ez = S[o + 3] - az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - x0) * ez - (az - z0) * ex) / den, u = ((ax - x0) * dz - (az - z0) * dx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1 || t >= bt) continue;
        bt = t;
        const nx = S[o + 4], nz = S[o + 5], dn = (dx * nx + dz * nz) / step;
        best = { up: dn > 0, sin: Math.abs(dn), nx, nz, x: x0 + dx * t, z: z0 + dz * t, ex: ex / S[o + 6], ez: ez / S[o + 6] };
      }
    }
    return best;
  }

  // Where the wheels of v touch the road (world x, z pairs; front first).
  wheelsOf(v, out) {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    out.length = 0;
    if (v.def.bike) {
      const a = v.halfL * 0.72;
      out.push(v.x + fx * a, v.z + fz * a, v.x - fx * a, v.z - fz * a);
      return out;
    }
    for (const w of v.wheels || []) {
      const p = w.parent.position;
      // (car frame: +x left, +z ahead)
      out.push(v.x + p.x * fz + p.z * fx, v.z - p.x * fx + p.z * fz);
    }
    return out;
  }

  // Each frame for what the player rides, after its physics: a wheel that
  // crossed a kerb line since the last frame. Returns 'fall' when a
  // two-wheeler goes down (the caller throws the rider), else null.
  drive(v, dt) {
    const g = this.game;
    if (!v || v.isBoat || v.isHeli || v.def.skate || g.interior || !this.ready()) { this.prev = null; return null; }
    const cur = this.wheelsOf(v, this.cur || (this.cur = []));
    const prev = this.prevV === v && this.prev && this.prev.length === cur.length ? this.prev : null;
    // (the two buffers swap: this frame's becomes next frame's last)
    this.cur = prev || [];
    this.prev = cur;
    this.prevV = v;
    this.cool -= dt;
    if (!prev || dt <= 0) return null;
    let res = null;
    for (let w = 0; w < cur.length / 2; w++) {
      const c = this.crossing(prev[2 * w], prev[2 * w + 1], cur[2 * w], cur[2 * w + 1]);
      if (!c) continue;
      const sp = Math.hypot(cur[2 * w] - prev[2 * w], cur[2 * w + 1] - prev[2 * w + 1]) / dt;
      const vn = sp * c.sin; // (into the stone)
      if (sp < 0.4) continue;
      this.hits++;
      this.last = { w, up: c.up, sin: c.sin, sp, vn, t: g.time };
      const front = w === 0 || (!v.def.bike && w < 2);
      // The thump, louder the harder (a drop off it is softer).
      const k = clamp((c.up ? vn : vn * 0.6) / 8, 0.05, 1);
      if (this.cool <= 0 || k > 0.4) {
        this.cool = 0.06;
        g.audio.noiseBurst(0.07 + k * 0.08, 160 + k * 120, 0.05 + k * 0.22, 0.7);
        if (k > 0.3) g.audio.tone(70 + k * 30, 0.09, 0.04 + k * 0.08, 'triangle');
        if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, Math.min(0.25, k * 0.22));
      }
      if (v.def.bike) {
        // No springs in the engine: the forks dive and the bike bucks.
        const s = (c.up ? 1 : -0.6) * (front ? -1 : 1);
        v.pitchV = (v.pitchV || 0) + s * clamp(vn * 0.35, 0.3, 3);
        v.bump = (v.bump || 0) + (c.up ? 1 : 0.4) * clamp(vn * 0.12, 0.05, 0.9);
        // what climbing the stone takes off (a little: the tyre rolls it)
        if (c.up) {
          const lose = clamp(0.05 * c.sin + (v.def.scoot ? 0.25 : v.def.cycle ? 0.08 : 0.03), 0, 0.4);
          v.vx *= 1 - lose; v.vz *= 1 - lose;
        }
        if (!front || !c.up || res) continue;
        // At a slant the front tyre is turned along the stone: down it goes,
        // beyond a crawl (a bicycle a bit sooner: narrow tyres).
        const slant = c.sin < (v.def.cycle ? 0.3 : 0.26);
        const fast = sp > (v.def.cycle ? 4 : v.def.scoot ? 3 : 5);
        if (slant && fast) { res = 'fall'; v.lowside = -Math.sign((cur[0] - cur[2]) * c.nz - (cur[1] - cur[3]) * c.nx) || 1; }
        // Little wheels square on, too fast: they stop, the rider does not.
        else if (v.def.scoot && vn > 4.5) res = 'over';
      } else if (c.up && vn > 11 && v.bendWheel && !v.def.bus) {
        // A car's wheel struck square on past 40 km/h: bent a little (the
        // rears, met by a wheel already lifted, less); past 55 the tyre may go.
        const wx = cur[2 * w], wz = cur[2 * w + 1];
        const b0 = v.bent ? v.bent[w] || 0 : 0;
        v.bendWheel(wx + (wx - v.x) * 0.5, wz + (wz - v.z) * 0.5, 6.5 + (vn - 11) * (front ? 1.2 : 0.6));
        // (bendWheel picks the wheel by direction: keep it to this one's share)
        if (v.bent && v.bent[w] > b0 + 0.06) v.bent[w] = b0 + 0.06;
        if (vn > 15 && front && Math.random() < 0.35 && v.burstTyre && v.burstTyre(w)) g.audio.noiseBurst(0.25, 1800, 0.3, 0.5);
        v.damage && v.damage((vn - 11) * 4);
      }
    }
    return res;
  }

  reset() { this.prev = null; this.prevV = null; }
}
