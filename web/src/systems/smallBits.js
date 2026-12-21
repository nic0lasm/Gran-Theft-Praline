// The small things a shoot-out or a crash leaves on the ground, and what
// moves them afterwards.
//
// Spent cases: each shot throws its own out of the gun's ejection port, to
// the right, up and a little back (9 mm and rifle cases at 2-3.5 m/s, at once;
// the pump gun's hull when the pump comes back, the precision rifle's when
// the bolt does), with the speed of whoever fires. A case is a rigid body: it
// tumbles, strikes the ground by the rim it falls on, jumps, spins about and
// rolls along its side, in an arc for a bottle-necked one (its base is wider
// than its neck), down the street where the street slopes. It rings on
// asphalt, stone or a car's roof, drops dead and dull in the gravel, the
// grass or the snow, bounces off walls, goes over a parapet into the river.
// It stays there: a few minutes of fire can be read on the ground (and the
// officers at a crime scene lay their yellow markers by the cases,
// crimeScene.js). So do the magazines dropped at each reload.
//
// Bits of paint, plastic, glass, bark (effects.js piece()): lighter work, a
// point that bounces; but they no longer go through walls and cars.
//
// Lying, all of them are moved again by whatever comes by: a car's wheels
// flick them aside, shoes kick them, a blast or a helicopter's rotor sweeps
// them away.
//
// No physics engine here: these are too small and too many for it. Each one
// moving costs a few contact points, those lying nothing (they wait in a hash
// of one-metre cells for a wheel or a foot).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';
import { T } from '../world/grid.js';
import { WATER_Y, isWater } from '../world/riverScene.js';
import { reliefPull } from '../world/relief.js';
import { SURF } from './surfaces.js';

const G = 9.81;
const H = 1 / 240; // (a case is 5 mm thick: short steps)
const REACH = 45; // m from the camera: cases thrown by others seen (and heard)
const MAX_FLY = 220; // moving at once: past that the ones furthest on settle
const OLD = 300; // s before what lies on the ground is swept away

// The cases, real sizes (m): r base radius, n neck radius, l length, m weight
// (kg), v ejection speed; cap: how many stay on the ground.
const CASES = {
  c9: { r: 0.0050, n: 0.0048, l: 0.0192, v: 2.6, cap: 110, rate: 1.1 },
  c556: { r: 0.0048, n: 0.0032, l: 0.0447, v: 3.1, cap: 110, rate: 0.92 },
  c762: { r: 0.0060, n: 0.0043, l: 0.0512, v: 2.4, cap: 32, rate: 0.8 },
  c12: { r: 0.0112, n: 0.0103, l: 0.0665, v: 2.1, cap: 36, rate: 1, hull: true },
};
const MAGS = {
  magP: { x: 0.022, y: 0.108, z: 0.034, cap: 12 },
  magL: { x: 0.026, y: 0.185, z: 0.062, cap: 12 },
};
// What each gun throws out: when (s after the shot), from where along the
// barrel (m ahead of the grip), and its magazine.
const GUN = {
  pistol: { c: 'c9', at: 0, z: 0.07, mag: 'magP' },
  smg: { c: 'c9', at: 0, z: 0.1, mag: 'magL' },
  rifle: { c: 'c556', at: 0, z: 0.14, mag: 'magL' },
  shotgun: { c: 'c12', at: 0.34, z: 0.14, mag: null },
  sniper: { c: 'c762', at: 0.55, z: 0.12, mag: 'magP' },
};

// How the ground takes a small hard thing: e the bounce, mu the grip, roll
// the drag on its rolling (1/s), ring how loud (0..1).
const HARD = { e: 0.42, mu: 0.34, roll: 1.6, ring: 1 };
const GROUND = {
  [SURF.ASPHALT]: { e: 0.36, mu: 0.5, roll: 3.2, ring: 0.9 },
  [SURF.SLAB]: HARD,
  [SURF.CONCRETE]: { e: 0.38, mu: 0.45, roll: 2.4, ring: 0.95 },
  [SURF.SETTS]: { e: 0.36, mu: 0.45, roll: 7, ring: 0.95 },
  [SURF.GRAVEL]: { e: 0.12, mu: 0.8, roll: 22, ring: 0.25 },
  [SURF.GRASS]: { e: 0.05, mu: 0.9, roll: 30, ring: 0.06 },
};
const SNOW = { e: 0.02, mu: 0.9, roll: 40, ring: 0.03 };
const ROOF = { e: 0.34, mu: 0.28, roll: 4, ring: 0.8 };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _one = new THREE.Vector3(1, 1, 1);
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _r = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3();
const _p = new THREE.Vector3(), _f = new THREE.Vector3();
const _pull = [0, 0], _wind = { x: 0, y: 0, z: 0, u: 0 }, _sn = {};
const _up = new THREE.Vector3(0, 1, 0);

// ---- Shapes ------------------------------------------------------------------
const tint = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
// A profile turned about y, given as [radius, y] from the base up, lit by its
// own facets' slopes (the edges stay crisp).
function turned(pts, hex, seg = 10) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  return tint(g, hex);
}
function caseGeo(C) {
  const { r, n, l } = C, h = l / 2;
  if (C.hull) {
    // A plastic hull in its brass head, the crimp opened by the shot.
    return mergeGeometries([
      turned([[0, -h], [r, -h], [r, -h + 0.0018], [r * 0.95, -h + 0.0022], [r * 0.95, -h + 0.016], [n, -h + 0.0165]], 0xe0b158),
      turned([[n, -h + 0.0165], [n, h - 0.004], [n * 0.97, h], [n * 0.86, h], [n * 0.86, -h + 0.02]], 0x9c1512),
      turned([[n * 0.86, -h + 0.02], [0, -h + 0.02]], 0x15110d),
    ]);
  }
  const neck = n < r * 0.9;
  const out = [[0, -h], [r, -h], [r, -h + 0.0012], [r * 0.86, -h + 0.0016], [r * 0.86, -h + 0.0026], [r * 0.985, -h + 0.0034]];
  if (neck) out.push([r * 0.95, h - l * 0.26], [n, h - l * 0.17]);
  out.push([n, h], [n * 0.88, h], [n * 0.88, h - l * 0.16]);
  return mergeGeometries([
    turned(out, 0xe2b65c),
    // (the dark inside, blackened by the powder)
    turned([[n * 0.88, h - l * 0.16], [0, h - l * 0.16]], 0x120e0a),
  ]);
}
function magGeo(M) {
  const body = tint(new THREE.BoxGeometry(M.x, M.y, M.z), 0x1d1e20);
  const plate = tint(new THREE.BoxGeometry(M.x * 1.18, M.y * 0.06, M.z * 1.12).translate(0, -M.y * 0.5, 0), 0x111213);
  const lips = tint(new THREE.BoxGeometry(M.x * 0.7, M.y * 0.03, M.z * 0.9).translate(0, M.y * 0.505, 0), 0x6a6c70);
  return mergeGeometries([body, plate, lips]);
}

export class SmallBits {
  constructor(game) {
    this.game = game;
    this.on = true; // (off: the old case, gone after a second; for tests)
    this.rng = makeRng(0xb1a55); // (its own: the game's seeded one stays as it was)
    this.pools = null;
    this.fly = []; // moving
    this.hash = new Map(); // lying: cell → [bits]
    this.lying = 0;
    this.riding = []; // lying on a car
    this.queue = []; // thrown a moment later (the pump, the bolt, the magazine)
    this.inside = null; // the interior they are shown for
    this.sweepT = 0;
    this.slice = 0;
    this.ringT = 0;
    this.stats = { cases: 0, mags: 0, rings: 0, wheels: 0, feet: 0, blown: 0 };
  }

  // The instanced meshes: one per calibre, one per magazine (made ahead with
  // the others' shaders: render/warmup.js).
  init() {
    if (this.pools) return;
    this.pools = {};
    const brass = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.32 });
    const dull = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.45 });
    const make = (id, geo, mat, cap, shape) => {
      const M = new THREE.InstancedMesh(geo, mat, cap);
      M.count = 0; M.visible = false; M.frustumCulled = false; M.receiveShadow = true;
      M.userData.noLod = true; M.userData.shared = true;
      M.userData.pieces = []; M.userData.n = 0; M.userData.cap = cap;
      M.userData.shape = shape;
      M.name = 'bits ' + id;
      this.game.scene.add(M);
      this.pools[id] = M;
    };
    for (const [id, C] of Object.entries(CASES)) {
      const L2 = C.l * C.l, R2 = C.r * C.r;
      // (a thin shell: its weight near its skin. Inverses, per kg.)
      make(id, caseGeo(C), C.hull ? dull : brass, C.cap, { cyl: true, r: C.r, n: C.n, h: C.l / 2, ix: 1 / (L2 / 12 + R2 / 2), iy: 1 / (0.85 * R2), snd: C.hull ? 'hull' : 'case', rate: C.rate });
    }
    for (const [id, M] of Object.entries(MAGS)) {
      const xx = M.x * M.x, yy = M.y * M.y, zz = M.z * M.z;
      make(id, magGeo(M), dull, M.cap, { cyl: false, x: M.x / 2, y: M.y / 2, z: M.z / 2, ix: 12 / (yy + zz), iy: 12 / (xx + zz), iz: 12 / (xx + yy), snd: 'mag', rate: 1 });
    }
  }

  reset() {
    this.fly.length = 0; this.riding.length = 0; this.queue.length = 0;
    this.hash.clear(); this.lying = 0;
    for (const M of this.meshes()) {
      M.userData.pieces.length = 0; M.userData.n = 0; M.count = 0; M.visible = false;
    }
  }

  meshes() {
    const E = this.game.effects, out = this.pools ? Object.values(this.pools) : [];
    if (E && E.frag) out.push(E.frag, E.glassFrag);
    return out;
  }

  // ---- Thrown ------------------------------------------------------------------
  // A place for one more in a mesh: the oldest gives way.
  add(M, b) {
    const U = M.userData, i = U.n % U.cap;
    U.n++;
    M.count = Math.min(U.cap, U.n);
    M.visible = true;
    const old = U.pieces[i];
    if (old) { this.drop(old); old.gone = true; }
    b.M = M; b.i = i; b.age = 0; b.still = 0; b.where = this.game.interior || null;
    b.wall = this.blocked(b.p.x, b.p.z, b.p.y); // (thrown from within a wall's cell: it lets it out)
    U.pieces[i] = b;
    b.fly = true;
    this.fly.push(b);
    if (this.fly.length > MAX_FLY) this.rest(this.fly[0], true);
    this.draw(b);
    return b;
  }

  // Taken out of whatever list holds it.
  drop(b) {
    if (b.gone) return;
    if (b.fly) { const k = this.fly.indexOf(b); if (k >= 0) this.fly.splice(k, 1); b.fly = false; }
    else if (b.on) { const k = this.riding.indexOf(b); if (k >= 0) this.riding.splice(k, 1); b.on = null; }
    else if (b.key !== undefined) this.unhash(b);
  }

  remove(b) {
    this.drop(b);
    b.gone = true;
    b.M.setMatrixAt(b.i, _zero);
    b.M.instanceMatrix.needsUpdate = true;
  }

  draw(b) {
    b.M.setMatrixAt(b.i, b.where !== this.inside ? _zero : _m.compose(b.p, b.q, b.s || _one));
    b.M.instanceMatrix.needsUpdate = true;
  }

  // The gun in someone's hand: its place and axes (out: _p at the port, _f
  // forward, _u up, _r to the shooter's right).
  port(who, z, fallback) {
    const h = who.heading || 0;
    _f.set(Math.sin(h), 0, Math.cos(h)); _u.copy(_up); _r.set(-Math.cos(h), 0, Math.sin(h));
    const gun = who.h && who.h.gun;
    if (gun && gun.visible && !who.vehicle) {
      gun.updateWorldMatrix(true, false);
      const e = gun.matrixWorld.elements;
      // (as last posed; far from its owner or turned away, not since he moved)
      _t.set(-e[4], -e[5], -e[6]).normalize();
      if (Math.abs(e[12] - who.x) < 1.6 && Math.abs(e[14] - who.z) < 1.6 && Math.abs(e[13] - (who.y || 0) - 1) < 1.2 && _t.dot(_f) > 0.5) {
        _f.copy(_t);
        _u.set(e[8], e[9], e[10]).normalize();
        _t.crossVectors(_f, _u);
        if (_t.lengthSq() > 0.5) _r.copy(_t.normalize());
        _p.set(e[12], e[13], e[14]).addScaledVector(_f, z).addScaledVector(_u, 0.05).addScaledVector(_r, 0.02);
        return;
      }
    }
    _p.copy(fallback);
    if (!who.vehicle) _p.addScaledVector(_f, -0.5);
  }

  // A shot has been fired by `who` (the hero, a cop, a gunman) with the gun
  // `id`, its muzzle at `muzzle`.
  shot(who, id, muzzle) {
    if (!this.on) return;
    const g = this.game, K = GUN[id];
    if (!K) return;
    const c = g.camera.position;
    if (Math.abs(muzzle.x - c.x) > REACH || Math.abs(muzzle.z - c.z) > REACH) return;
    const at = muzzle.clone();
    if (K.at) this.queue.push({ t: K.at, fn: () => this.eject(who, K, at) });
    else this.eject(who, K, at);
  }

  eject(who, K, at) {
    this.init();
    const R = this.rng, C = CASES[K.c];
    this.port(who, K.z, at);
    const v = who.vehicle || (who.heli ? who : null), k = C.v * R.range(0.8, 1.2);
    const side = v && !v.heli ? 0.6 : 1;
    const vel = new THREE.Vector3((v || who).vx || 0, 0, (v || who).vz || 0)
      .addScaledVector(_r, k * side).addScaledVector(_u, k * R.range(0.35, 0.65)).addScaledVector(_f, -k * R.range(0.05, 0.3));
    // It leaves lying along the barrel and turns end over end.
    const q = new THREE.Quaternion().setFromUnitVectors(_up, _f);
    const w = new THREE.Vector3().addScaledVector(_u, R.range(14, 34)).addScaledVector(_f, R.range(-12, 12)).addScaledVector(_r, R.range(-9, 9));
    this.stats.cases++;
    return this.add(this.pools[K.c], { rigid: true, p: _p.clone(), v: vel, q, w, hits: 0, skip: v && !v.heli ? v : null });
  }

  // The empty magazine let go as the gun is reloaded.
  mag(who, id) {
    const K = GUN[id];
    if (!this.on || !K || !K.mag || who.vehicle || who.swim) return;
    const at = new THREE.Vector3(who.x, (who.y || 0) + 1.2, who.z);
    this.queue.push({ t: 0.22, fn: () => {
      this.init();
      const R = this.rng;
      at.set(who.x, (who.y || 0) + 1.2, who.z);
      this.port(who, 0.02, at);
      _p.addScaledVector(_u, -0.12);
      const vel = new THREE.Vector3(who.vx || 0, 0, who.vz || 0).addScaledVector(_r, R.range(-0.5, 0.3)).addScaledVector(_u, -R.range(0.5, 1)).addScaledVector(_f, R.range(-0.1, 0.4));
      const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_t.copy(_r).negate(), _u, _f));
      const w = new THREE.Vector3(R.range(-5, 5), R.range(-3, 3), R.range(-5, 5));
      this.stats.mags++;
      this.add(this.pools[K.mag], { rigid: true, p: _p.clone(), v: vel, q, w, hits: 0 });
    } });
  }

  // ---- What they meet -------------------------------------------------------------
  blocked(x, z, y) {
    const t = this.game.grid.type(x, z);
    return t === T.BUILD ? y < 14 : t === T.OBST && y < 0.9;
  }

  // The ground's way with it, there.
  groundAt(x, z) {
    const g = this.game;
    if (g.interior) return HARD;
    if (g.snow && g.snow.on) { g.snow.at(x, z, 0, true, _sn); if (_sn.cover > 0.5) return SNOW; }
    const s = g.surfaces ? g.surfaces.at(x, z) : -1;
    return GROUND[s] || HARD;
  }

  // The top of a car under it, if it is over one (a van's roof, a car's roof
  // over the cabin, its bonnet and boot lower), into b.car / b.top.
  carUnder(b) {
    b.car = null; b.side = null;
    if (this.game.interior || b.p.y > 4) return;
    for (const v of this.cars) {
      if (v === b.skip && b.age < 0.4) continue;
      if (Math.abs(v.x - b.p.x) > v.halfL + 0.3 || Math.abs(v.z - b.p.z) > v.halfL + 0.3 || !v.contains(b.p.x, b.p.z, 0)) continue;
      const d = v.def, lz = (b.p.x - v.x) * v.fwdX + (b.p.z - v.z) * v.fwdZ, l = Math.abs(lz) / v.halfL;
      const top = (v.y || 0) + (d.van || d.bus || d.tram ? d.hgt : l < 0.34 ? d.hgt : l < 0.5 ? d.hgt * (1 - (l - 0.34) * 1.9) : d.hgt * (0.69 - (l - 0.5) * 0.16));
      if (b.p.y > top - 0.12) { b.car = v; b.top = top; b.slope = d.van || d.bus || d.tram ? 0 : l < 0.3 ? 0 : (l < 0.5 ? 0.5 : 0.09) * Math.sign(lz); }
      else if (b.p.y > (v.y || 0) + 0.22) b.side = v;
      return;
    }
  }

  // Over the river, or already below the quays.
  overWater(b) {
    if (this.game.interior || b.p.y > 0.3) return false;
    return b.p.y < -0.15 || (this.game.grid.type(b.p.x, b.p.z) === T.WATER && isWater(b.p.x, b.p.z));
  }

  // ---- The rigid ones -----------------------------------------------------------------
  // One contact at r (from the middle), the surface's own way S, moving at
  // (sx, sz) under it. True when it touches.
  contact(b, I, floor, S, sx, sz) {
    const pen = floor - (b.p.y + _c.y);
    if (pen <= 0) return false;
    if (pen > b.pen) b.pen = pen;
    // Speed of that point against the surface.
    const vx = b.v.x + b.w.y * _c.z - b.w.z * _c.y - sx, vy = b.v.y + b.w.z * _c.x - b.w.x * _c.z, vz = b.v.z + b.w.x * _c.y - b.w.y * _c.x - sz;
    if (vy >= 0) return true;
    // Normal: how much it gives (1 + (I⁻¹(r × n) × r)·n, per kg).
    const kn = this.give(I, 0, 1, 0);
    const e = vy < -0.35 ? S.e : 0;
    const jn = -(1 + e) * vy / kn;
    this.kick(b, I, 0, jn, 0);
    if (-vy > b.hit) b.hit = -vy;
    // Friction, along the way it slides.
    const vt = Math.hypot(vx, vz);
    if (vt > 1e-5) {
      const tx = vx / vt, tz = vz / vt, kt = this.give(I, tx, 0, tz);
      const jt = Math.min(vt / kt, S.mu * jn);
      this.kick(b, I, -tx * jt, 0, -tz * jt);
    }
    return true;
  }

  // r × n, turned by the inverse inertia: into _t.
  spinOf(I, nx, ny, nz) {
    const ax = _c.y * nz - _c.z * ny, ay = _c.z * nx - _c.x * nz, az = _c.x * ny - _c.y * nx;
    const a = (_Y.x * ax + _Y.y * ay + _Y.z * az);
    if (I.cyl) {
      const d = a * (I.iy - I.ix);
      return _t.set(ax * I.ix + _Y.x * d, ay * I.ix + _Y.y * d, az * I.ix + _Y.z * d);
    }
    const kx = (_X.x * ax + _X.y * ay + _X.z * az) * I.ix, ky = a * I.iy, kz = (_Z.x * ax + _Z.y * ay + _Z.z * az) * I.iz;
    return _t.set(_X.x * kx + _Y.x * ky + _Z.x * kz, _X.y * kx + _Y.y * ky + _Z.y * kz, _X.z * kx + _Y.z * ky + _Z.z * kz);
  }
  give(I, nx, ny, nz) {
    const s = this.spinOf(I, nx, ny, nz);
    return 1 + (s.y * _c.z - s.z * _c.y) * nx + (s.z * _c.x - s.x * _c.z) * ny + (s.x * _c.y - s.y * _c.x) * nz;
  }
  kick(b, I, jx, jy, jz) {
    b.v.x += jx; b.v.y += jy; b.v.z += jz;
    b.w.add(this.spinOf(I, jx, jy, jz));
  }

  stepRigid(b, dt) {
    const I = b.M.userData.shape;
    this.carUnder(b);
    const over = !b.car && this.overWater(b);
    if (over && b.p.y < WATER_Y) return false;
    const S = b.car ? ROOF : over ? null : b.ground || (b.ground = this.groundAt(b.p.x, b.p.z));
    const floor = b.car ? b.top : 0, sx = b.car ? b.car.vx || 0 : 0, sz = b.car ? b.car.vz || 0 : 0;
    // (the slope it lies on: the street's, a windscreen's)
    let gx = 0, gz = 0;
    if (b.touch) {
      if (b.car) { gx = b.car.fwdX * b.slope * G; gz = b.car.fwdZ * b.slope * G; }
      else if (!this.game.interior && reliefPull(b.p.x, b.p.z, _pull) > 0.01) { gx = _pull[0]; gz = _pull[1]; }
    }
    b.hit = 0;
    const n = Math.max(1, Math.min(12, Math.ceil(dt / H))), h = dt / n;
    let touch = false;
    for (let s = 0; s < n; s++) {
      b.v.y -= G * h;
      b.v.x += gx * h; b.v.z += gz * h;
      this.advance(b, h);
      const wn = b.w.length();
      if (wn > 1e-4) {
        _q.setFromAxisAngle(_t.copy(b.w).multiplyScalar(1 / wn), Math.min(1.2, wn * h));
        b.q.premultiply(_q).normalize();
      }
      if (!S || b.p.y > floor + 0.14) continue;
      b.pen = 0;
      _Y.set(0, 1, 0).applyQuaternion(b.q);
      let on = false;
      if (I.cyl) {
        // The lowest point of the rim at each end.
        const l = Math.sqrt(Math.max(0, 1 - _Y.y * _Y.y));
        for (const sg of [-1, 1]) {
          const r = sg < 0 ? I.r : I.n;
          if (l > 0.02) _c.set(_Y.x * _Y.y, _Y.y * _Y.y - 1, _Y.z * _Y.y).multiplyScalar(r / l);
          else _c.set(0, 0, 0);
          _c.addScaledVector(_Y, sg * I.h);
          if (this.contact(b, I, floor, S, sx, sz)) on = true;
        }
      } else {
        _X.set(1, 0, 0).applyQuaternion(b.q); _Z.set(0, 0, 1).applyQuaternion(b.q);
        for (let k = 0; k < 8; k++) {
          _c.set(0, 0, 0).addScaledVector(_X, k & 1 ? I.x : -I.x).addScaledVector(_Y, k & 2 ? I.y : -I.y).addScaledVector(_Z, k & 4 ? I.z : -I.z);
          if (this.contact(b, I, floor, S, sx, sz)) on = true;
        }
      }
      if (b.pen > 0) b.p.y += b.pen;
      if (on) {
        touch = true;
        const k = Math.exp(-S.roll * h);
        b.w.multiplyScalar(k);
        b.v.x = sx + (b.v.x - sx) * k; b.v.z = sz + (b.v.z - sz) * k;
      }
    }
    b.touch = touch;
    if (b.hit > 0.5) this.ring(b, I, S);
    if (touch) b.ground = null; // (looked up again where it goes)
    // Still: it lies there.
    // (5 mm thick, it still turns at 10 rad/s when it rolls at 5 cm/s)
    const slow = touch && Math.hypot(b.v.x - sx, b.v.z - sz) < 0.06 && Math.abs(b.v.y) < 0.15 && b.w.lengthSq() < (I.cyl ? 160 : 9);
    if (slow) b.w.multiplyScalar(Math.exp(-8 * dt)); // (rocking dies out)
    b.still = slow ? b.still + dt : 0;
    if (b.still > 0.18 || (touch && b.age > 9)) this.rest(b);
    return true;
  }

  // Moved by h seconds, off the walls and the cars' sides.
  advance(b, h) {
    const nx = b.p.x + b.v.x * h, nz = b.p.z + b.v.z * h;
    b.p.y += b.v.y * h;
    // (a cell's border crossed: is what lies beyond solid?)
    if (Math.floor(nx) !== Math.floor(b.p.x) || Math.floor(nz) !== Math.floor(b.p.z)) {
      const solid = this.blocked(nx, nz, b.p.y);
      if (solid && !b.wall) {
        const bx = this.blocked(nx, b.p.z, b.p.y), bz = this.blocked(b.p.x, nz, b.p.y);
        if (bx || !bz) b.v.x *= -0.35;
        if (bz || !bx) b.v.z *= -0.35;
        if (b.rigid) b.w.multiplyScalar(-0.6);
        return;
      }
      if (!solid) b.wall = false;
    }
    if (b.side && b.side !== b.skip) {
      // Off a car's flank.
      const v = b.side, dx = b.p.x - v.x, dz = b.p.z - v.z, rx = v.fwdZ, rz = -v.fwdX;
      const la = dx * rx + dz * rz, lo = dx * v.fwdX + dz * v.fwdZ;
      const across = Math.abs(la) / v.halfW > Math.abs(lo) / v.halfL;
      const ox = across ? rx * Math.sign(la) : v.fwdX * Math.sign(lo), oz = across ? rz * Math.sign(la) : v.fwdZ * Math.sign(lo);
      const vn = (b.v.x - (v.vx || 0)) * ox + (b.v.z - (v.vz || 0)) * oz;
      if (vn < 0) { b.v.x -= 1.35 * vn * ox; b.v.z -= 1.35 * vn * oz; }
    }
    b.p.x += b.v.x * h; b.p.z += b.v.z * h;
  }

  // The sound of a knock, by what it is and what it falls on.
  ring(b, I, S) {
    if (!S || b.hits > 5 || this.ringT > 0) return;
    const g = this.game;
    b.hits++;
    const k = Math.min(1, b.hit / 3.2) * S.ring;
    if (k < 0.02) return;
    this.ringT = 0.018;
    this.stats.rings++;
    const at = { x: b.p.x, z: b.p.z, ref: 2.2, max: 22 };
    if (I.snd === 'hull') { if (b.hits === 1 && S.ring > 0.5) g.audio.play('shell-shotgun', { ...at, vol: 0.3 * k }); else g.audio.play('shell', { ...at, vol: 0.05 * k, rate: 0.6, lp: 1400 }); }
    else if (I.snd === 'mag') g.audio.play('shell', { ...at, vol: 0.4 * k, rate: 0.45, lp: 2600 });
    else g.audio.play('shell', { ...at, vol: 0.3 * k, rate: I.rate, vary: 0.12, lp: S.ring < 0.3 ? 1200 : 0 });
  }

  // ---- The bits (a point that bounces) ----------------------------------------------------
  stepBit(b, dt) {
    b.v.y -= G * dt;
    if (dt > 0) {
      this.carUnder(b);
      this.advance(b, dt);
    }
    _q.setFromEuler(_e.set(b.w.x * dt, b.w.y * dt, b.w.z * dt));
    b.q.multiply(_q);
    const car = b.car, half = Math.min(b.s.x, b.s.y, b.s.z) * 0.5 + 0.004;
    if (!car && this.overWater(b)) return b.p.y > WATER_Y;
    const floor = half + (car ? b.top : 0);
    if (b.p.y >= floor) return true;
    b.p.y = floor;
    if (b.v.y < -0.8) { b.v.y *= -0.3; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.5); }
    else {
      // Settled: lying flat, turned at random about the vertical.
      _e.setFromQuaternion(b.q, 'YXZ');
      b.q.setFromEuler(_e.set(this.rng() < 0.15 ? 0.25 : 0, _e.y, 0, 'YXZ'));
      this.rest(b);
    }
    return true;
  }

  // ---- Lying ---------------------------------------------------------------------------------
  key(x, z) { return Math.floor(x) * 65536 + Math.floor(z); }

  rest(b, force) {
    const k = this.fly.indexOf(b);
    if (k >= 0) this.fly.splice(k, 1);
    b.fly = false;
    b.v.set(0, 0, 0); b.w.set(0, 0, 0);
    if (b.rigid) {
      // (laid down flat: on its side, a magazine on the face it is on)
      const I = b.M.userData.shape;
      _Y.set(0, 1, 0).applyQuaternion(b.q);
      let hy = 0;
      if (I.cyl) {
        // (a cone on its side: its axis leans by the difference of its ends)
        const l = Math.hypot(_Y.x, _Y.z);
        if (l > 0.02) {
          const s = -(I.r - I.n) / (2 * I.h);
          _t.set(_Y.x / l, 0, _Y.z / l).multiplyScalar(Math.sqrt(1 - s * s)); _t.y = s;
          b.q.premultiply(_q.setFromUnitVectors(_Y, _t.normalize()));
        }
        hy = (I.r + I.n) / 2;
      } else {
        _X.set(1, 0, 0).applyQuaternion(b.q); _Z.set(0, 0, 1).applyQuaternion(b.q);
        const ax = Math.abs(_X.y), ay = Math.abs(_Y.y), az = Math.abs(_Z.y);
        const A = ax > ay && ax > az ? _X : ay > az ? _Y : _Z;
        b.q.premultiply(_q.setFromUnitVectors(A, _t.set(0, Math.sign(A.y) || 1, 0)));
        hy = A === _X ? I.x : A === _Y ? I.y : I.z;
      }
      b.p.y = (b.car ? b.top : 0) + hy + 0.001;
    } else if (force && !b.car) b.p.y = Math.min(b.s.x, b.s.y, b.s.z) * 0.5 + 0.004;
    if (b.car) {
      // On a car: it goes where the car goes, as long as it holds.
      const v = b.car;
      b.on = v;
      const dx = b.p.x - v.x, dz = b.p.z - v.z;
      b.lx = dx * v.fwdZ - dz * v.fwdX; b.lz = dx * v.fwdX + dz * v.fwdZ; b.ly = b.p.y - (v.y || 0); b.lh = v.heading;
      b.sx = v.vx || 0; b.sz = v.vz || 0;
      this.riding.push(b);
    } else this.lay(b);
    this.draw(b);
  }

  lay(b) {
    b.key = this.key(b.p.x, b.p.z);
    let l = this.hash.get(b.key);
    if (!l) this.hash.set(b.key, l = []);
    l.push(b);
    this.lying++;
  }
  unhash(b) {
    const l = this.hash.get(b.key);
    if (l) { const k = l.indexOf(b); if (k >= 0) { l.splice(k, 1); this.lying--; } if (!l.length) this.hash.delete(b.key); }
    b.key = undefined;
  }

  // Set moving again at (vx, vy, vz).
  wake(b, vx, vy, vz, spin = 20) {
    if (b.fly || b.gone) return;
    if (this.fly.length >= MAX_FLY) return;
    this.drop(b);
    const R = this.rng;
    b.v.set(vx, vy, vz);
    b.w.set(R.range(-spin, spin), R.range(-spin, spin), R.range(-spin, spin));
    b.p.y += 0.004;
    b.fly = true; b.still = 0; b.hits = Math.min(b.hits || 0, 3); b.ground = null; b.touch = false; b.car = b.side = null; b.skip = null;
    b.wall = this.blocked(b.p.x, b.p.z, b.p.y);
    b.age = 0;
    this.fly.push(b);
  }

  // Those lying within r of a point.
  near(x, z, r, fn) {
    if (!this.lying) return;
    const R2 = r * r;
    for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) {
      const l = this.hash.get(i * 65536 + j);
      if (!l) continue;
      for (let k = l.length - 1; k >= 0; k--) {
        const b = l[k];
        if (!b || b.where !== this.inside) continue;
        const dx = b.p.x - x, dz = b.p.z - z, d2 = dx * dx + dz * dz;
        if (d2 < R2) fn(b, dx, dz, Math.sqrt(d2));
      }
    }
  }

  // Those lying on a car: carried, then sliding off when it brakes, turns or
  // gets up to speed (the wind of it).
  ride(dt) {
    for (let k = this.riding.length - 1; k >= 0; k--) {
      const b = this.riding[k], v = b.on;
      if (v.removed) { this.remove(b); continue; }
      const ax = ((v.vx || 0) - b.sx) / dt, az = ((v.vz || 0) - b.sz) / dt, sp2 = (v.vx || 0) ** 2 + (v.vz || 0) ** 2;
      b.sx = v.vx || 0; b.sz = v.vz || 0;
      if (sp2 < 1e-4 && v.heading === b.lh && ax === 0 && az === 0) continue;
      b.p.set(v.x + v.fwdZ * b.lx + v.fwdX * b.lz, (v.y || 0) + b.ly, v.z - v.fwdX * b.lx + v.fwdZ * b.lz);
      if (v.heading !== b.lh) { b.q.premultiply(_q.setFromAxisAngle(_up, v.heading - b.lh)); b.lh = v.heading; }
      if (Math.hypot(ax, az) > ROOF.mu * G * 1.1 || sp2 > 64) { this.wake(b, b.sx * 0.92, 0.3, b.sz * 0.92, 15); continue; }
      this.draw(b);
    }
  }

  // Wheels: what lies under a tyre's edge is flicked out to the side, the
  // faster the car the further.
  wheels(dt) {
    const R = this.rng;
    for (const v of this.cars) {
      if (!(v.speed > 1.5) || (v.y || 0) > 0.4 || !v.wheels || !v.wheels.length) continue;
      const sp = v.speed, half = sp * dt * 0.5 + 0.14, sx = v.fwdZ, sz = -v.fwdX;
      const n = v.def.bike ? 2 : Math.min(4, v.wheels.length);
      for (let i = 0; i < n; i++) {
        let lx = 0, lz = (i ? -1 : 1) * v.halfL * 0.62;
        if (!v.def.bike) { const h = v.wheels[i].parent && v.wheels[i].parent.position; if (!h) continue; lx = h.x; lz = h.z; }
        this.near(v.x + v.fwdX * lz + sx * lx, v.z + v.fwdZ * lz + sz * lx, Math.max(half, 0.3), (b, dx, dz) => {
          const a = dx * v.fwdX + dz * v.fwdZ, c = dx * sx + dz * sz;
          if (Math.abs(a) > half || Math.abs(c) > (v.def.bike ? 0.06 : 0.14)) return;
          const out = (Math.sign(c) || 1) * Math.min(3.5, 0.5 + sp * R.range(0.05, 0.22)), on = v.vx !== undefined ? R.range(-0.12, 0.25) : 0;
          this.wake(b, sx * out + v.vx * on, Math.min(2.4, 0.4 + sp * R.range(0.02, 0.12)), sz * out + v.vz * on, 40);
          this.stats.wheels++;
        });
      }
    }
  }

  // Shoes.
  feet() {
    const g = this.game, pl = g.player, R = this.rng;
    const foot = (x, z, vx, vz) => this.near(x, z, 0.2, (b, dx, dz, d) => {
      if (dx * vx + dz * vz < 0) return;
      const k = R.range(0.5, 1.15), s = R.range(-0.35, 0.35);
      this.wake(b, vx * k - vz * s, R.range(0.1, 0.7), vz * k + vx * s, 25);
      this.stats.feet++;
    });
    if (!pl.vehicle && !pl.dead && !pl.rag && (pl.y || 0) < 0.3 && Math.hypot(pl.vx || 0, pl.vz || 0) > 0.8) foot(pl.x, pl.z, pl.vx, pl.vz);
    if (g.interior || !g.peds) return;
    for (const p of g.peds.list) {
      if (!(p.speed > 0.6) || p.inVehicle || p.dead || p.rag || p.fly || Math.abs(p.x - pl.x) > 30 || Math.abs(p.z - pl.z) > 30) continue;
      foot(p.x, p.z, Math.sin(p.heading) * p.speed, Math.cos(p.heading) * p.speed);
    }
  }

  // A blast sweeps the ground round it (and what lies on the cars).
  blast(x, y, z, radius) {
    if (!this.on) return;
    const R = this.rng, r = radius * 1.4;
    this.near(x, z, r, (b, dx, dz, d) => {
      const k = 1 - d / r, s = (3 + 11 * k) * R.range(0.6, 1.2) / Math.max(d, 0.2);
      this.wake(b, dx * s, 1.5 + 6 * k * R.range(0.5, 1.2), dz * s, 50);
      this.stats.blown++;
    });
    for (let i = this.riding.length - 1; i >= 0; i--) {
      const b = this.riding[i], dx = b.p.x - x, dz = b.p.z - z, d = Math.hypot(dx, dz);
      if (d < r) this.wake(b, dx / d * 8, 3, dz / d * 8, 40);
    }
  }

  // A helicopter's wind (downwash.js), an eighth of the cells a frame.
  rotor() {
    const D = this.game.downwash;
    if (!D || !D.src.length || !this.lying) return;
    const R = this.rng, s = (this.slice = (this.slice + 1) & 7);
    let i = 0;
    for (const l of this.hash.values()) {
      if ((i++ & 7) !== s) continue;
      const b = l[(R() * l.length) | 0];
      D.windAt(b.p.x, 0.1, b.p.z, _wind);
      // (a flake of paint goes before a brass case)
      const u = Math.hypot(_wind.x, _wind.z);
      if (u < (b.rigid ? 11 : 6)) continue;
      const k = R.range(0.12, 0.3);
      this.wake(b, _wind.x * k, R.range(0.2, 0.9), _wind.z * k, 30);
      this.stats.blown++;
    }
  }

  // The spent cases lying round a point, nearest first (crimeScene.js).
  casesNear(x, z, r) {
    const out = [];
    this.near(x, z, r, (b, dx, dz, d) => { if (b.rigid && b.M.userData.shape.cyl) out.push([d, b]); });
    return out.sort((a, b) => a[0] - b[0]).map((o) => o[1]);
  }

  // ---- Each frame ---------------------------------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (dt <= 0) return;
    this.ringT -= dt;
    for (let i = this.queue.length - 1; i >= 0; i--) if ((this.queue[i].t -= dt) <= 0) { const f = this.queue[i].fn; this.queue.splice(i, 1); f(); }
    if ((g.interior || null) !== this.inside) {
      // (in or out of a building: only what lies there shows)
      this.inside = g.interior || null;
      for (const M of this.meshes()) for (const b of M.userData.pieces) if (b && !b.gone) this.draw(b);
    }
    if (!this.fly.length && !this.lying && !this.riding.length) return;
    // The vehicles that may meet one of them.
    const cars = this.cars || (this.cars = []);
    cars.length = 0;
    if (!g.interior) {
      const c = g.camera.position;
      for (const v of g.vehicles) if (!v.removed && !v.isBoat && Math.abs(v.x - c.x) < 60 && Math.abs(v.z - c.z) < 60) cars.push(v);
    }
    if (this.riding.length) this.ride(dt);
    if (this.on && this.lying) {
      this.wheels(dt);
      this.feet();
      this.rotor();
    }
    const F = this.fly, d = Math.min(dt, 0.05);
    for (let j = F.length - 1; j >= 0; j--) {
      const b = F[j];
      if (!b) continue;
      b.age += dt;
      if (b.where !== this.inside) { if (b.age > 0.5) this.rest(b, true); continue; }
      if (!(b.rigid ? this.stepRigid(b, d) : this.stepBit(b, d)) || b.age > 20) { this.remove(b); continue; }
      this.draw(b);
    }
    // Swept away after a few minutes.
    if ((this.sweepT -= dt) <= 0) {
      this.sweepT = 3;
      for (const M of this.meshes()) for (const b of M.userData.pieces) {
        if (!b || b.gone || b.fly) continue;
        b.age += 3;
        if (b.age > (b.rigid ? OLD : OLD / 2)) this.remove(b);
      }
    }
  }
}

// One of each, for the shaders made ahead (render/warmup.js).
export function bitsWarmMesh() {
  const im = new THREE.InstancedMesh(caseGeo(CASES.c9), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.32 }), 1);
  im.setMatrixAt(0, new THREE.Matrix4());
  im.receiveShadow = true;
  return im;
}
