// Trees struck: the trunk as it stands, the crown that shakes, the young
// tree that gives.
//
// The trunks meet the physics engine at their own girth (a round post as
// wide as the drawn trunk, about 0.078 x the height round at chest height in
// Lyon's inventory) instead of the grid's metre-wide cell: a car's corner
// slides off a slim trunk, wraps round a thick one where it is.
//
// A blow on a tree (a car into it, a blast nearby) sets its crown swaying,
// as a spring about its foot, quicker and wider for a small tree, and
// shakes leaves out of it (twigs and the last dry leaves in winter), which
// flutter down and lie on the ground a while.
//
// A young tree (the inventory's height: up to ~10 m, a trunk of ~25 cm and
// less) gives way to a car that brings more energy than its stem and roots
// can take: about 25 km/h for a 4 m sapling, 40 for 6 m, 65 for 8 m (a car
// of 1.4 t; a bus far less, a bicycle never). Below that and above a third
// of it the tree is pushed over and stays leaning, the car stopped against
// it; above it the root plate tears out of its pit and the tree goes over,
// a rigid body in the engine (trunk and crown), falling the way it was
// pushed, onto the road or onto the car, which loses the energy the tree
// took and carries on. Fallen and leaning trees stand again once the player
// is far off.

import * as THREE from 'three';
import { rand, clamp, dist } from '../util.js';
import { T } from '../world/grid.js';
import { J, L_MOVING } from './physics.js';
import { massOf } from '../entities/vehicle.js';
import { bareSeason, evergreen } from '../world/trees.js';

const CELL = 8;
const REF = 1400; // kg: the car the trees are rated against
const STEP = 1 / 60;
const STATIC_H = 1.6; // half height of a trunk's post in the engine
const MAX_BODIES = 6; // fallen trees in the engine at once
const MAX_LEAVES = 360;
const RESTORE_AT = 140; // m from the player, out of sight: the tree stands again
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _ax = new THREE.Vector3();
const _e = new THREE.Euler(), _p = new THREE.Vector3(), _s1 = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const kgOf = (v) => (v.dyn && !v.dyn.prop ? v.dyn.mass : v.def && v.def.tram ? 30000 : massOf(v) * REF);

// The tree's measures from the model as placed (world.addTrees: a 12 m
// plane tree scaled by k across, k * tall up; its trunk 0.165 m in radius
// above the flare).
export function treeMeasures(t) {
  const k = t.k || 1, tall = t.tall || 1;
  const H = 12 * k * tall, r = Math.max(0.045, 0.16 * k), crownR = 4.4 * k;
  // (green wood ~950 kg/m3; the limbs and the crown half as much again)
  const mass = 950 * Math.PI * r * r * (0.55 * H) * 1.5;
  // The speed of a 1.4 t car that tears it out: the energy grows as the
  // cube of the stem (its section's strength and the root plate).
  const d = 2 * r;
  const young = t.height > 0 && !t.shrub && !t.wood && d <= 0.27;
  const vSnap = young ? 13.9 * Math.pow(d / 0.17, 1.5) : Infinity;
  return { H, r, crownR, mass, vSnap, d };
}

export class TreeFall {
  constructor(game) {
    this.game = game;
    this.hash = null;
    this.count = -1;
    this.moving = []; // trees swaying (a proxy drawn in place of their instances)
    this.fallen = []; // trees torn out (proxy, maybe a body)
    this.leaning = []; // trees pushed over and left leaning (instances baked)
    this.leaves = null;
    this.checkT = 0;
    this.on = true;
    this.stats = { sway: 0, fall: 0, lean: 0 };
  }

  // ---- the index and the engine's posts ----

  index() {
    const W = this.game.world, list = (W && W.trees) || [];
    this.hash = new Map();
    this.count = list.length;
    const g = this.game.grid, cells = new Set();
    for (const t of list) {
      if (!t.ti) continue;
      t.m = treeMeasures(t);
      const key = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL);
      const l = this.hash.get(key);
      if (l) l.push(t); else this.hash.set(key, [t]);
      // (a shrub in its tub keeps the grid's cell as its wall)
      if (t.cell0 !== undefined && !t.shrub) cells.add(g.iz(t.z) * g.w + g.ix(t.x));
    }
    this.cells = cells;
    const b = this.game.bodies;
    if (b) {
      b.treeCells = cells;
      b.treeStatics = (x0, z0, size, ids) => this.statics(x0, z0, size, ids);
      if (b.ready && !b.broken && b.blocks && b.blocks.size) b.resetStatics(b.grid || g);
    }
  }

  ensure() {
    const W = this.game.world;
    if (!this.hash || this.count !== ((W && W.trees) || []).length) this.index();
  }

  near(x, z, r, fn) {
    this.ensure();
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
        const l = this.hash.get(cx + ',' + cz);
        if (l) for (const t of l) fn(t);
      }
    }
  }

  // The standing trunks of a block of the engine's walls (physics.js
  // ensureStatics): round posts at their own girth (wider at the flared foot).
  statics(x0, z0, size, ids) {
    const Jl = J(), w = this.game.bodies;
    if (!Jl || this.game.interior) return;
    this.ensure();
    for (let cz = Math.floor(z0 / CELL); cz <= Math.floor((z0 + size) / CELL); cz++) for (let cx = Math.floor(x0 / CELL); cx <= Math.floor((x0 + size) / CELL); cx++) {
      const l = this.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const t of l) {
        if (t.down || t.x < x0 || t.x >= x0 + size || t.z < z0 || t.z >= z0 + size) continue;
        if (t.shrub) continue; // (a shrub in its tub: the grid's cell, as before)
        const r = t.m.r * 1.12;
        const shape = new Jl.CylinderShape(STATIC_H, r, Math.min(0.02, r * 0.4));
        const at = new Jl.RVec3(t.x, STATIC_H, t.z), rot = Jl.Quat.prototype.sIdentity();
        const st = new Jl.BodyCreationSettings(shape, at, rot, Jl.EMotionType_Static, 0);
        st.mFriction = 0.7; st.mRestitution = 0.05;
        const body = w.bi.CreateBody(st);
        Jl.destroy(st); Jl.destroy(at);
        if (!body || !Jl.getPointer(body)) continue;
        const id = body.GetID();
        w.bi.AddBody(id, Jl.EActivation_DontActivate);
        ids.push(new Jl.BodyID(id.GetIndexAndSequenceNumber()));
      }
    }
  }

  // A trunk standing against an end (sgn: 1 the nose, -1 the tail) or a
  // flank (sd: +1 left) of v, as the crush's shape reads what it struck
  // (game.js DENTS.face / DENTS.side): a post where it is, or null. The
  // grid's metre-wide cell would read as a wall once the car has wrapped
  // round the slim trunk.
  postAt(v, sgn, sd) {
    if (!this.hash) return null;
    const c = Math.cos(v.heading), s = Math.sin(v.heading), W = v.halfW, L = v.halfL;
    let best = null, bd = 1e9;
    this.near(v.x, v.z, L + 1.2, (t) => {
      if (t.down || t.shrub) return;
      const dx = t.x - v.x, dz = t.z - v.z, lx = dx * c - dz * s, lz = dx * s + dz * c, r = t.m.r * 1.12;
      let d;
      if (sgn) { if (sgn * lz < L - 0.9 || sgn * lz > L + r + 0.5 || Math.abs(lx) > W + r) return; d = sgn * lz; }
      else { if (sd * lx < W - 0.9 || sd * lx > W + r + 0.5 || Math.abs(lz) > L + r) return; d = sd * lx; }
      if (d < bd) { bd = d; best = sgn ? { post: true, x0: clamp(lx, -W, W) } : { post: true, z0: clamp(lz, -L, L) }; }
    });
    return best;
  }

  // ---- blows ----

  engine() {
    const b = this.game.bodies;
    return b && b.ready && !b.broken && !this.game.interior ? b : null;
  }

  // Before the engine's step: the cars it drives about to strike a trunk
  // (a young tree torn out now meets the car as a loose body).
  pre() {
    if (!this.on || this.game.interior) return;
    const b = this.engine();
    if (!b || !b.dyn) return;
    this.ensure();
    for (const v of b.dyn.cars.keys()) {
      const sp = Math.hypot(v.vx, v.vz);
      if (sp < 1.2) continue;
      this.sweep(v, sp, 4 * STEP, true);
    }
  }

  // Trees in the way of v within `ahead` seconds.
  sweep(v, sp, ahead, engine) {
    if (v.isBoat || v.def.tram) return;
    const g = this.game, c = Math.cos(v.heading), s = Math.sin(v.heading);
    const R = Math.max(v.halfL, v.halfW) + sp * ahead + 0.8;
    this.near(v.x, v.z, R, (t) => {
      if (t.down || (t.hitT !== undefined && g.time - t.hitT < 0.6 && t.hitBy === v)) return;
      const rt = t.m.r * 1.12;
      let hit = false;
      for (let k = 0; k <= 4 && !hit; k++) {
        const tt = (ahead * k) / 4, px = v.x + v.vx * tt, pz = v.z + v.vz * tt;
        const dx = t.x - px, dz = t.z - pz, lx = dx * c - dz * s, lz = dx * s + dz * c;
        if (Math.abs(lx) < v.halfW + rt + 0.04 && Math.abs(lz) < v.halfL + rt + 0.04) hit = true;
      }
      if (!hit) return;
      // How fast the car closes on the trunk.
      const dx = t.x - v.x, dz = t.z - v.z, dl = Math.hypot(dx, dz) || 1;
      const vn = (v.vx * dx + v.vz * dz) / dl;
      if (vn < 1.2) return;
      t.hitT = g.time; t.hitBy = v;
      this.struck(t, v, vn, dx / dl, dz / dl, engine);
    });
  }

  struck(t, v, vn, nx, nz, engine) {
    const g = this.game, M = kgOf(v), m = t.m;
    const E = 0.5 * M * vn * vn, Es = 0.5 * REF * m.vSnap * m.vSnap;
    const bike = v.def && v.def.bike;
    const near = dist(t.x, t.z, g.player.x, g.player.z) < 90;
    if (!bike && E > Es && this.fall(t, v, vn, nx, nz, M, engine)) return;
    // Pushed over (a young tree), else a shake from the blow's momentum.
    const give = !bike && m.vSnap < Infinity ? clamp((E / Es - 0.33) / 0.67, 0, 1) : 0;
    const A = clamp(0.0045 * vn * Math.sqrt((M / REF) * (500 / m.mass)), 0.004, 0.075);
    this.sway(t, nx, nz, A, give > 0 ? 0.1 + 0.55 * give : 0);
    if (near && vn > 3) this.crack(t, give > 0 ? 0.5 + give * 0.5 : 0.25, vn);
  }

  // A blast at (x, z): the crowns round it whipped away from it.
  blast(x, z, radius) {
    if (!this.on || this.game.interior) return;
    const R = radius * 1.8;
    this.near(x, z, R, (t) => {
      if (t.down) return;
      const dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz);
      if (d > R) return;
      const q = 1 - d / R;
      this.sway(t, dx / (d || 1), dz / (d || 1), clamp(0.08 * q * Math.sqrt(500 / t.m.mass), 0.01, 0.11), 0, 1.6);
    });
  }

  // ---- swaying ----

  // The instances of a tree hidden (the cells keep their place: chunker
  // copies them in place) or put back.
  hide(t, on) {
    for (const e of [t.ti, t.fi]) {
      if (!e) continue;
      if (on) {
        if (!e.m0) { e.m0 = new THREE.Matrix4(); e.im.getMatrixAt(e.i, e.m0); }
        _m.copy(ZERO).copyPosition(e.m0);
        e.im.setMatrixAt(e.i, _m);
      } else if (e.m0) e.im.setMatrixAt(e.i, e.lean || e.m0);
      e.im.instanceMatrix.needsUpdate = true;
    }
  }

  // A copy of the tree drawn on its own (the same geometry, materials and
  // colours: one instance each), posed by its group's matrix.
  proxy(t) {
    const grp = new THREE.Group();
    grp.matrixAutoUpdate = false;
    for (const e of [t.ti, t.fi]) {
      if (!e) continue;
      const im = new THREE.InstancedMesh(e.im.geometry, e.im.material, 1);
      im.setMatrixAt(0, e.m0 || (e.im.getMatrixAt(e.i, _m), _m));
      if (e.im.instanceColor) { e.im.getColorAt(e.i, _c); im.setColorAt(0, _c); }
      im.castShadow = im.receiveShadow = true;
      im.userData.noChunk = true;
      // (its sphere in the group's frame, which turns about the foot: it
      // holds the tree in any pose)
      im.computeBoundingSphere();
      grp.add(im);
    }
    grp.userData.noChunk = true;
    this.game.scene.add(grp);
    return grp;
  }

  // Set swaying: a spring about the foot, axis across (nx, nz), amplitude A
  // (rad), leaning to rest at `lean`; `leaf`: more leaves (a blast).
  sway(t, nx, nz, A, lean = 0, leaf = 1) {
    this.stats.sway++;
    if (lean) this.stats.lean++;
    let s = t.sw;
    if (!s) {
      if (t.lean) { for (const e of [t.ti, t.fi]) if (e) e.lean = null; }
      this.hide(t, true);
      s = t.sw = { grp: this.proxy(t), ax: 0, az: 0, a: 0, w: 0, lean: t.lean ? t.lean.a : 0, leanTo: t.lean ? t.lean.a : 0, lx: t.lean ? t.lean.x : nx, lz: t.lean ? t.lean.z : nz, lv: 0, T: 0, f: 0 };
      if (t.lean) { const i = this.leaning.indexOf(t); if (i >= 0) this.leaning.splice(i, 1); t.lean = null; }
      this.moving.push(t);
    }
    // (natural frequency: ~0.5 Hz for a 12 m tree, quicker when smaller)
    const f = 0.55 * Math.sqrt(12 / Math.max(3, t.m.H));
    s.f = f;
    // The swing adds to what is left of the last one, along the new push.
    const age = Math.exp(-0.9 * s.T) * s.a;
    s.ax = nx; s.az = nz; s.a = Math.min(0.12, A + age * 0.5); s.T = 0;
    if (lean > s.leanTo) { s.leanTo = lean; s.lx = nx; s.lz = nz; }
    this.shed(t, s.a * leaf, nx, nz);
  }

  // Pose of a swaying tree: lean (a slow spring to leanTo) and the swing.
  poseSway(t, dt) {
    const s = t.sw;
    s.T += dt;
    // (the lean: pushed over in a few tenths of a second, a little past and back)
    const k = 60, c = 9;
    s.lv += (k * (s.leanTo - s.lean) - c * s.lv) * dt;
    s.lean += s.lv * dt;
    const sw = s.a * Math.exp(-0.9 * s.T) * Math.sin(2 * Math.PI * s.f * s.T);
    // (two rotations about the foot: the lean along (lx, lz), the swing along (ax, az))
    const ex = s.lean * s.lx + sw * s.ax, ez = s.lean * s.lz + sw * s.az;
    const ang = Math.hypot(ex, ez);
    if (ang > 1e-6) _ax.set(ez / ang, 0, -ex / ang); else _ax.set(1, 0, 0);
    _q.setFromAxisAngle(_ax, ang);
    // (about the foot: T(base) R T(-base))
    _m.makeRotationFromQuaternion(_q);
    _m2.makeTranslation(-t.x, 0, -t.z);
    _m.multiply(_m2);
    _m.elements[12] += t.x; _m.elements[14] += t.z;
    s.grp.matrix.copy(_m);
    s.grp.matrixWorldNeedsUpdate = true;
    // Settled: back into the instances (leaning, if it was pushed over).
    if (s.T > 2 && Math.abs(s.a * Math.exp(-0.9 * s.T)) < 0.0015 && Math.abs(s.lv) < 0.01 && Math.abs(s.lean - s.leanTo) < 0.01) {
      if (s.leanTo > 0.02) {
        _ax.set(s.lz, 0, -s.lx);
        _m.makeRotationAxis(_ax, s.leanTo);
        _m2.makeTranslation(-t.x, 0, -t.z);
        _m.multiply(_m2);
        _m.elements[12] += t.x; _m.elements[14] += t.z;
        for (const e of [t.ti, t.fi]) if (e && e.m0) e.lean = _m.clone().multiply(e.m0);
        t.lean = { a: s.leanTo, x: s.lx, z: s.lz };
        this.leaning.push(t);
      }
      this.hide(t, false);
      this.game.scene.remove(s.grp);
      t.sw = null;
      return false;
    }
    return true;
  }

  // ---- torn out ----

  fall(t, v, vn, nx, nz, M, engine) {
    const g = this.game, b = this.engine(), Jl = J();
    if (!b || !Jl) return false;
    const m = t.m, near = dist(t.x, t.z, g.player.x, g.player.z) < 90;
    // What the tree took out of the car (the energy its stem and roots
    // held), along the blow.
    const left = Math.sqrt(Math.max(0, vn * vn - (REF * m.vSnap * m.vSnap) / M));
    const dv = vn - left;
    // (a car in the engine: its speed set before the step, and its record
    // told, so that the change is not read as a crash of its own)
    const r = engine && b.dyn ? b.dyn.cars.get(v) : null;
    if (r) {
      const lv = r.body.GetLinearVelocity(), vx = lv.GetX() - nx * dv, vy = lv.GetY(), vz = lv.GetZ() - nz * dv;
      b.tmpV.Set(vx, vy, vz); b.bi.SetLinearVelocity(r.id, b.tmpV);
      r.vel.set(vx, vy, vz);
    }
    v.vx -= nx * dv; v.vz -= nz * dv;
    // A narrow dent where it struck.
    if (v.dent) {
      const c = Math.cos(v.heading), s = Math.sin(v.heading), dx = t.x - v.x, dz = t.z - v.z;
      v.faceHint = { t: g.time, f: { post: true, x0: clamp(dx * c - dz * s, -v.halfW, v.halfW) } };
      v.dent(t.x, t.z, Math.min(12, 3 + dv * 0.8), true);
    }
    if (v.damage) v.damage(Math.max(0, dv * 6));
    if (v === g.player.vehicle) g.cam.shake = Math.max(g.cam.shake || 0, clamp(0.08 + dv * 0.04, 0.08, 0.4));
    if (v.driver === 'player') v.lastHitBy = 'player';
    // The tree leaves its pit: the grid and the engine's post go.
    if (t.sw) { this.game.scene.remove(t.sw.grp); t.sw = null; const i = this.moving.indexOf(t); if (i >= 0) this.moving.splice(i, 1); }
    if (t.lean) { for (const e of [t.ti, t.fi]) if (e) e.lean = null; const i = this.leaning.indexOf(t); if (i >= 0) this.leaning.splice(i, 1); t.lean = null; }
    t.down = true;
    this.stats.fall++;
    const gr = g.grid;
    if (t.cell0 !== undefined && gr.type(t.x, t.z) === T.OBST) gr.set(gr.ix(t.x), gr.iz(t.z), t.cell0);
    b.dropStaticsAt(t.x, t.z);
    this.hide(t, true);
    const d = { t, grp: this.proxy(t), rec: null, rest: false, vy: 0, landed: false, T: 0 };
    this.fallen.push(d);
    // Over it goes: the foot shoved on with the car, the top lagging (it
    // turns about the foot towards where the car was going).
    const sideK = rand.range(-0.25, 0.25);
    let fx = nx + nz * sideK, fz = nz - nx * sideK;
    const fl = Math.hypot(fx, fz); fx /= fl; fz /= fl;
    // (struck half a metre up, the roots holding the foot: it starts to tip
    // slowly, and its weight does the rest)
    const w = clamp((vn * 0.6) / m.H, 0.25, 1.2);
    this.toBody(d, fx * vn * 0.3, fz * vn * 0.3, w, fx, fz);
    this.pose(d);
    if (near) this.crack(t, 1, vn);
    this.shed(t, 0.09, fx, fz);
    // Soil out of the pit.
    if (near && g.effects.piece) {
      if (!g.effects.frag) g.effects.initDebris();
      for (let i = 0; i < 12; i++) g.effects.piece(g.effects.frag, t.x, 0.15, t.z, fx * 0.5, fz * 0.5, 0, 0, 4, _c.setHex(rand() < 0.5 ? 0x3b2c1f : 0x55402c), rand.range(0.04, 0.1), 0);
    }
    if (g.peds.spectate) g.peds.spectate(t.x, t.z, 25, 1, 4);
    return true;
  }

  // The fallen tree as a body: a capsule for the trunk, a ball for the
  // crown's limbs (which hold it off the ground as it lies), its weight
  // low in the trunk; (fx, fz) the way it falls, w its spin over (rad/s).
  toBody(d, vx, vz, w, fx, fz) {
    const g = this.game, b = this.engine(), Jl = J(), t = d.t, m = t.m;
    if (!b || !Jl) return false;
    if (this.fallen.filter((o) => o.rec).length >= MAX_BODIES) {
      const o = this.fallen.find((f) => f.rec && f.rest) || this.fallen.find((f) => f.rec);
      if (o) this.release(o);
    }
    const tmp = [];
    const V = (x, y, z) => { const v = new Jl.Vec3(x, y, z); tmp.push(v); return v; };
    const cs = new Jl.StaticCompoundShapeSettings();
    cs.AddRef();
    const q0 = Jl.Quat.prototype.sIdentity();
    const trunkTop = 0.62 * m.H, r = m.r;
    cs.AddShape(V(0, (0.12 + trunkTop) / 2, 0), q0, new Jl.CapsuleShapeSettings(Math.max(0.05, (trunkTop - 0.12) / 2 - r), r), 0);
    const crownY = 0.74 * m.H, crownR = Math.max(0.6, m.crownR * 0.62);
    cs.AddShape(V(0, crownY, 0), q0, new Jl.SphereShapeSettings(crownR), 0);
    // (the weight at ~40 % of the height: the trunk, the crown much lighter than its ball)
    const comY = cs.Create().Get().GetCenterOfMass().GetY();
    const os = new Jl.OffsetCenterOfMassShapeSettings(V(0, 0.4 * m.H - comY, 0), cs);
    const shape = os.Create().Get();
    shape.AddRef();
    const at = new Jl.RVec3(t.x, 0, t.z), rot = Jl.Quat.prototype.sIdentity();
    const st = new Jl.BodyCreationSettings(shape, at, rot, Jl.EMotionType_Dynamic, L_MOVING);
    st.mOverrideMassProperties = Jl.EOverrideMassProperties_CalculateInertia;
    st.mMassPropertiesOverride.mMass = m.mass;
    st.mFriction = 0.9; st.mRestitution = 0.08;
    st.mLinearDamping = 0.1; st.mAngularDamping = 0.6;
    st.mMotionQuality = Jl.EMotionQuality_LinearCast;
    const body = b.bi.CreateBody(st);
    Jl.destroy(st); Jl.destroy(at);
    cs.Release();
    for (const v of tmp) Jl.destroy(v);
    Jl.destroy(os);
    shape.Release();
    if (!body || !Jl.getPointer(body)) return false;
    const id = new Jl.BodyID(body.GetID().GetIndexAndSequenceNumber());
    b.bi.AddBody(id, Jl.EActivation_Activate);
    if (vx !== undefined) {
      // (the top over towards (fx, fz): spin about the axis across, and the
      // weight's speed that goes with it, on top of the shove at the foot)
      const cy = 0.4 * m.H;
      b.tmpV.Set(vx + fx * w * cy, 0.2, vz + fz * w * cy); b.bi.SetLinearVelocity(id, b.tmpV);
      b.tmpV.Set(fz * w, rand.range(-0.3, 0.3), -fx * w); b.bi.SetAngularVelocity(id, b.tmpV);
    }
    d.rec = { body, id };
    d.rest = false;
    return true;
  }

  release(d) {
    const b = this.game.bodies, Jl = J();
    if (!d.rec) return;
    if (b && b.bi && !b.broken) { b.bi.RemoveBody(d.rec.id); b.bi.DestroyBody(d.rec.id); }
    if (Jl) Jl.destroy(d.rec.id);
    d.rec = null; d.rest = true;
  }

  // The proxy follows the body (the instances' frame: T(pose) T(-base)).
  pose(d) {
    const t = d.t;
    if (d.rec) {
      const p = d.rec.body.GetPosition(), q = d.rec.body.GetRotation();
      _p.set(p.GetX(), p.GetY(), p.GetZ()); _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      d.p = (d.p || new THREE.Vector3()).copy(_p); d.q = (d.q || new THREE.Quaternion()).copy(_q);
    } else if (!d.p) { d.p = new THREE.Vector3(t.x, 0, t.z); d.q = new THREE.Quaternion(); }
    _m.compose(d.p, d.q, _s1);
    _m2.makeTranslation(-t.x, 0, -t.z);
    d.grp.matrix.multiplyMatrices(_m, _m2);
    d.grp.matrixWorldNeedsUpdate = true;
  }

  stand(d) {
    const g = this.game, t = d.t, gr = g.grid;
    if (d.rec) this.release(d);
    g.scene.remove(d.grp);
    t.down = false;
    if (t.cell0 !== undefined) gr.set(gr.ix(t.x), gr.iz(t.z), T.OBST);
    if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(t.x, t.z);
    this.hide(t, false);
  }

  // ---- sounds ----

  crack(t, k, vn) {
    const g = this.game, dp = dist(t.x, t.z, g.player.x, g.player.z);
    if (dp > 70) return;
    const q = (1 - dp / 70) * clamp(vn / 12, 0.3, 1);
    // (the thud of the trunk, the creak of wood, the rustle of the crown)
    g.audio.noiseBurst(0.16, 420, 0.32 * q);
    if (k > 0.4) {
      g.audio.noiseBurst(0.09, 1700, 0.22 * q * k, 1.4, 'bandpass');
      g.audio.tone(95 + rand() * 30, 0.5, 0.05 * q * k, 'sawtooth', 0.03, -40);
    }
    g.audio.noiseBurst(0.9, 5200, 0.07 * q, 0.7, 'highpass');
  }

  // ---- leaves ----

  initLeaves() {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    const im = new THREE.InstancedMesh(geo, mat, MAX_LEAVES);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LEAVES * 3).fill(1), 3);
    im.count = 0; im.frustumCulled = false;
    im.userData.noChunk = true; im.userData.noLod = true;
    im.castShadow = false; im.receiveShadow = true;
    this.game.scene.add(im);
    this.leaves = { im, list: [], n: 0, flying: 0 };
  }

  // Leaves (or twigs) shaken out of t's crown, ~k (rad of swing) worth,
  // pushed along (nx, nz).
  shed(t, k, nx, nz) {
    const g = this.game;
    if (dist(t.x, t.z, g.player.x, g.player.z) > 70) return;
    if (!this.leaves) this.initLeaves();
    const W = g.world, bare = W && W.treesBare && !evergreen(t.species);
    const n = Math.round(clamp(k * (bare ? 220 : 420) * Math.sqrt(t.m.crownR / 4.4), 0, bare ? 28 : 60));
    if (!n) return;
    const crown = t.fi && t.fi.im.instanceColor ? (t.fi.im.getColorAt(t.fi.i, _c), _c.clone()) : new THREE.Color(0x5d7a3a);
    const L = this.leaves, H = t.m.H, R = t.m.crownR;
    for (let i = 0; i < n; i++) {
      const j = L.n % MAX_LEAVES;
      L.n++;
      L.im.count = Math.min(MAX_LEAVES, L.n);
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * R * 0.8;
      const twig = bare && rand() < 0.7;
      const p = {
        i: j, fly: true, age: 0,
        x: t.x + Math.cos(a) * rr, y: H * rand.range(0.5, 0.9), z: t.z + Math.sin(a) * rr,
        vx: nx * rand.range(0.3, 1.4) + rand.range(-0.4, 0.4), vy: rand.range(-0.2, 0.6), vz: nz * rand.range(0.3, 1.4) + rand.range(-0.4, 0.4),
        ph: rand() * 6.3, fr: rand.range(1.6, 3.2), sp: rand.range(2, 7),
        sx: twig ? rand.range(0.12, 0.3) : rand.range(0.07, 0.13), sz: twig ? rand.range(0.012, 0.022) : rand.range(0.06, 0.11),
        term: twig ? rand.range(2.2, 3.5) : rand.range(0.7, 1.3), q: new THREE.Quaternion(),
      };
      L.list[j] = p;
      if (twig) _c.setHex(rand() < 0.5 ? 0x3e3226 : 0x54453a);
      else if (bare) _c.setHSL(rand.range(0.07, 0.11), rand.range(0.35, 0.55), rand.range(0.25, 0.38));
      else { _c.copy(crown).multiplyScalar(rand.range(0.45, 0.75)); if (rand() < 0.2) _c.setHSL(rand.range(0.1, 0.14), 0.55, 0.38); }
      L.im.setColorAt(j, _c);
    }
    L.im.instanceColor.needsUpdate = true;
  }

  stepLeaves(dt) {
    const L = this.leaves;
    if (!L || !L.im.count) return;
    let any = false;
    for (let j = 0; j < L.im.count; j++) {
      const p = L.list[j];
      if (!p || p.gone) continue;
      p.age += dt;
      if (p.fly) {
        // Drag towards a slow fall, a flutter across, the push dying away.
        p.vy += (-p.term - p.vy) * Math.min(1, 2.2 * dt) - (p.vy > -p.term ? 2 * dt : 0);
        p.vx *= Math.exp(-1.2 * dt); p.vz *= Math.exp(-1.2 * dt);
        const fl = Math.sin(p.ph + p.age * p.fr) * 0.7;
        p.x += (p.vx + fl * 0.6) * dt; p.y += p.vy * dt; p.z += (p.vz + Math.cos(p.ph * 1.3 + p.age * p.fr) * 0.4) * dt;
        _v.set(p.age * p.sp, p.ph + p.age * p.sp * 0.6, p.age * p.sp * 0.4);
        p.q.setFromEuler(_e.set(_v.x, _v.y, _v.z, 'XYZ'));
        if (p.y < 0.012) {
          p.y = 0.012; p.fly = false;
          p.q.setFromEuler(_e.set(-Math.PI / 2 + rand.range(-0.15, 0.15), 0, rand() * 6.3, 'XZY'));
        }
      } else if (p.age > 45) {
        // (swept away by the wind and the feet, a minute on)
        const k = 1 - Math.min(1, (p.age - 45) / 5);
        if (k <= 0) { p.gone = true; L.im.setMatrixAt(j, ZERO); any = true; continue; }
        L.im.setMatrixAt(j, _m.compose(_p.set(p.x, p.y, p.z), p.q, _v.set(p.sx * k, p.sz * k, 1)));
        any = true;
        continue;
      } else continue;
      L.im.setMatrixAt(j, _m.compose(_p.set(p.x, p.y, p.z), p.q, _v.set(p.sx, p.sz, 1)));
      any = true;
    }
    if (any) L.im.instanceMatrix.needsUpdate = true;
  }

  // ---- each frame ----

  update(dt) {
    const g = this.game;
    if (g.interior) return;
    this.ensure();
    // Vehicles the engine does not drive running into trees.
    const b = this.engine();
    if (this.on) for (const v of g.peds.fast || []) {
      if (v.isBoat || (v.dead && v.speed < 3.5) || (b && v.dyn && b.dyn && b.dyn.cars.has(v))) continue;
      if (v.speed < 3) continue;
      this.sweep(v, v.speed, dt * 3, false);
    }
    for (let i = this.moving.length - 1; i >= 0; i--) if (!this.poseSway(this.moving[i], dt)) this.moving.splice(i, 1);
    const pl = g.player;
    for (const d of this.fallen) {
      d.T += dt;
      if (d.rec) {
        const active = d.rec.body.IsActive();
        if (active) {
          this.pose(d);
          b && b.ensureStatics && b.ensureStatics(d.p.x, d.p.z, 3 + t0(d));
          const vy = d.rec.body.GetLinearVelocity().GetY();
          // The crown comes down: a thud, leaves.
          if (!d.landed && d.vy < -2 && vy > d.vy + 1.5) {
            d.landed = true;
            this.crack(d.t, 0.6, 8);
            this.shed(d.t, 0.05, 0, 0);
          }
          d.vy = vy;
          if (d.p.y < -20) this.release(d);
        } else d.rest = true;
      }
    }
    this.stepLeaves(dt);
    // Far off: the body goes, then the tree stands again; leaning ones too.
    if ((this.fallen.length || this.leaning.length) && (this.checkT -= dt) <= 0) {
      this.checkT = 1;
      for (let i = this.fallen.length - 1; i >= 0; i--) {
        const d = this.fallen[i], dp = dist(d.t.x, d.t.z, pl.x, pl.z);
        if (d.rec && d.rest && dp > 75) this.release(d);
        if (dp > RESTORE_AT && !this.seen(d.t)) { this.stand(d); this.fallen.splice(i, 1); }
      }
      for (let i = this.leaning.length - 1; i >= 0; i--) {
        const t = this.leaning[i];
        if (dist(t.x, t.z, pl.x, pl.z) > RESTORE_AT && !this.seen(t)) {
          for (const e of [t.ti, t.fi]) if (e) e.lean = null;
          t.lean = null;
          this.hide(t, false);
          this.leaning.splice(i, 1);
        }
      }
    }
  }

  // In the camera's view (not to be stood up under the player's eyes)?
  seen(t) {
    const cam = this.game.camera;
    if (!cam) return false;
    _v.set(t.x, t.m.H * 0.5, t.z).project(cam);
    return _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1 && dist(t.x, t.z, cam.position.x, cam.position.z) < 400;
  }

  // Everything back (new game, the city rebuilt).
  reset() {
    for (const d of this.fallen) this.stand(d);
    this.fallen.length = 0;
    for (const t of this.moving) { this.game.scene.remove(t.sw.grp); t.sw = null; this.hide(t, false); }
    this.moving.length = 0;
    for (const t of this.leaning) { for (const e of [t.ti, t.fi]) if (e) e.lean = null; t.lean = null; this.hide(t, false); }
    this.leaning.length = 0;
  }
}

function t0(d) { return d.t.m.crownR; }
