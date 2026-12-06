// Rigid-body physics for bodies (JoltPhysics.js, MIT, WebAssembly), loaded
// after the title screen. It holds what a falling person can hit: the ground,
// the walls and low obstacles of the grid around them (built on demand in
// 8 m blocks), and the cars nearby as moving (kinematic) shapes, so that a
// person run over rolls onto the bonnet and a body thrown against a facade
// stops there. The bodies themselves are the active ragdolls of
// activeRagdoll.js. Until Jolt has loaded (or if it cannot load), the old
// point ragdoll (ragdoll.js) stands in.

import wasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { Grid, T } from '../world/grid.js';

export const L_STATIC = 0, L_MOVING = 1;
const BLOCK = 8; // grid cells per static block side
const STEP = 1 / 60;

let Jolt = null, loading = null;
export function loadJolt() {
  if (!loading) {
    // Its own chunk, fetched once the game runs (not on the loading path).
    loading = import('jolt-physics/wasm')
      .then((m) => m.default({ locateFile: () => wasmUrl }))
      .then((J) => { Jolt = J; return J; })
      .catch((e) => { console.warn('Jolt indisponible, ragdolls simples :', e && e.message); return null; });
  }
  return loading;
}
export const J = () => Jolt;

export class BodyWorld {
  constructor(game) {
    this.game = game;
    this.ready = false;
    this.users = new Set(); // active ragdolls (things that need stepping)
    this.blocks = new Map(); // "bx,bz" → [body ids]
    this.cars = new Map(); // vehicle → { body, seen }
    this.acc = 0;
    this.grid = null;
    this.wait = 2; // seconds of play before fetching the engine
  }

  init(J) {
    const settings = new J.JoltSettings();
    settings.mMaxBodies = 4096;
    settings.mMaxBodyPairs = 8192;
    settings.mMaxContactConstraints = 4096;
    const objectFilter = new J.ObjectLayerPairFilterTable(2);
    objectFilter.EnableCollision(L_STATIC, L_MOVING);
    objectFilter.EnableCollision(L_MOVING, L_MOVING);
    const bp = new J.BroadPhaseLayerInterfaceTable(2, 2);
    bp.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_MOVING, new J.BroadPhaseLayer(1));
    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = bp;
    settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, objectFilter, 2);
    this.jolt = new J.JoltInterface(settings);
    J.destroy(settings);
    this.system = this.jolt.GetPhysicsSystem();
    this.bi = this.system.GetBodyInterface();
    this.system.SetGravity(new J.Vec3(0, -9.81, 0));
    this.tmpV = new J.Vec3(0, 0, 0);
    this.tmpR = new J.RVec3(0, 0, 0);
    this.tmpQ = new J.Quat(0, 0, 0, 1);
    // The ground: one wide slab under the whole city.
    this.addStaticBox(0, -0.5, 0, 2000, 0.5, 2000, 0.9);
    this.ready = true;
  }

  addStaticBox(x, y, z, hx, hy, hz, friction = 0.8) {
    const J = Jolt;
    const he = new J.Vec3(hx, hy, hz), at = new J.RVec3(x, y, z);
    const shape = new J.BoxShape(he, 0.02);
    const s = new J.BodyCreationSettings(shape, at, J.Quat.prototype.sIdentity(), J.EMotionType_Static, L_STATIC);
    s.mFriction = friction;
    s.mRestitution = 0.05;
    const body = this.bi.CreateBody(s);
    J.destroy(s); J.destroy(he); J.destroy(at);
    if (!body || !J.getPointer(body)) return null; // (the engine is full: no wall here)
    const id = body.GetID();
    this.bi.AddBody(id, J.EActivation_DontActivate);
    return new J.BodyID(id.GetIndexAndSequenceNumber());
  }

  // Walls and obstacles of the grid within r of (x, z), built once per block.
  ensureStatics(x, z, r = 6) {
    if (!this.ready) return;
    const g = this.game.grid;
    if (g !== this.grid) this.resetStatics(g);
    const b0x = Math.floor((x - r - g.minX) / BLOCK), b1x = Math.floor((x + r - g.minX) / BLOCK);
    const b0z = Math.floor((z - r - g.minZ) / BLOCK), b1z = Math.floor((z + r - g.minZ) / BLOCK);
    for (let bz = b0z; bz <= b1z; bz++) {
      for (let bx = b0x; bx <= b1x; bx++) {
        const key = bx + ',' + bz;
        if (this.blocks.has(key)) continue;
        const ids = [];
        for (let iz = bz * BLOCK; iz < bz * BLOCK + BLOCK; iz++) {
          let run = -1, runT = -1;
          for (let ix = bx * BLOCK; ix <= bx * BLOCK + BLOCK; ix++) {
            const t = ix < bx * BLOCK + BLOCK ? g.typeI(ix, iz) : -1;
            const wall = Grid.blocks(t) ? t : -1;
            if (wall !== runT) {
              if (runT >= 0) {
                // Buildings and the river edge: tall. Trunks, parapets: waist high.
                const hgt = runT === T.OBST ? 1.0 : 24;
                const x0 = g.minX + run, x1 = g.minX + ix;
                const id = this.addStaticBox((x0 + x1) / 2, hgt / 2, g.minZ + iz + 0.5, (x1 - x0) / 2, hgt / 2, 0.5, 0.6);
                if (id) ids.push(id);
              }
              run = ix; runT = wall;
            }
          }
        }
        this.blocks.set(key, ids);
      }
    }
  }

  resetStatics(g) {
    for (const ids of this.blocks.values()) for (const id of ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
    this.blocks.clear();
    this.grid = g;
  }

  // Cars near the bodies, as kinematic shapes that follow the game's cars.
  syncCars(dt) {
    const J = Jolt, g = this.game;
    const near = [];
    for (const u of this.users) near.push(u.x, u.z);
    for (const p of this.watch || []) near.push(p.x, p.z);
    for (const v of g.vehicles) {
      if (v.isBoat || v.removed) continue;
      let close = false;
      for (let i = 0; i < near.length; i += 2) {
        if (Math.abs(v.x - near[i]) < 14 && Math.abs(v.z - near[i + 1]) < 14) { close = true; break; }
      }
      let c = this.cars.get(v);
      if (!close) { if (c && --c.ttl <= 0) this.dropCar(v); continue; }
      const y = v.y || 0;
      this.tmpR.Set(v.x, y, v.z);
      const hh = v.heading / 2;
      this.tmpQ.Set(0, Math.sin(hh), 0, Math.cos(hh));
      if (!c) {
        const id = this.carBody(v);
        if (!id) continue;
        c = { id, ttl: 0 };
        this.cars.set(v, c);
      } else {
        this.bi.MoveKinematic(c.id, this.tmpR, this.tmpQ, dt);
      }
      c.ttl = 90;
    }
    for (const v of this.cars.keys()) if (v.removed || !g.vehicles.includes(v)) this.dropCar(v);
  }

  // A car: the body up to the waistline, the cabin above, rounded off by
  // a sloping bonnet so that what it hits goes up and over.
  carBody(v) {
    const J = Jolt, d = v.def;
    const hw = v.halfW, hl = v.halfL, H = d.hgt;
    const cs = new J.StaticCompoundShapeSettings();
    const q0 = J.Quat.prototype.sIdentity();
    // (the Jolt values made here are copied in, then freed)
    const tmp = [];
    const V = (x, y, z) => { const v = new J.Vec3(x, y, z); tmp.push(v); return v; };
    const Q = (x, y, z, w) => { const q = new J.Quat(x, y, z, w); tmp.push(q); return q; };
    if (d.bike) {
      cs.AddShape(V(0, 0.55, 0), q0, new J.BoxShapeSettings(V(Math.max(0.2, hw * 0.6), 0.35, hl * 0.9), 0.05), 0);
    } else if (d.van) {
      cs.AddShape(V(0, (0.25 + H) / 2, 0), q0, new J.BoxShapeSettings(V(hw, (H - 0.25) / 2, hl), 0.08), 0);
    } else {
      const waist = H * 0.55, lo = 0.25;
      cs.AddShape(V(0, (lo + waist) / 2, 0), q0, new J.BoxShapeSettings(V(hw, (waist - lo) / 2, hl), 0.08), 0);
      // Cabin behind a raked windscreen: a body on the bonnet slides up it.
      const cab = (d.cabin ? d.cabin[0] : 0.5) * hl, off = (d.cabin ? d.cabin[1] : 0) * hl;
      const zf = -off + cab, a = 0.62, L = (H - waist) / Math.sin(a), zt = zf - L * Math.cos(a), zb = -off - cab;
      if (zt - zb > 0.2) cs.AddShape(V(0, (waist + H) / 2, (zt + zb) / 2), q0, new J.BoxShapeSettings(V(hw * 0.9, (H - waist) / 2, (zt - zb) / 2), 0.08), 0);
      const qw = Q(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
      cs.AddShape(V(0, waist + (L / 2) * Math.sin(a) - 0.04, zf - (L / 2) * Math.cos(a)), qw, new J.BoxShapeSettings(V(hw * 0.9, 0.06, L / 2), 0.03), 0);
      // The bonnet's leading edge, tipped back: legs are swept, the body folds over.
      const ab = -0.55, qa = Q(Math.sin(ab / 2), 0, 0, Math.cos(ab / 2));
      cs.AddShape(V(0, waist - 0.12, hl - 0.22), qa, new J.BoxShapeSettings(V(hw * 0.98, 0.14, 0.3), 0.05), 0);
    }
    const shape = cs.Create().Get();
    J.destroy(cs);
    const hh = v.heading / 2;
    const at = new J.RVec3(v.x, v.y || 0, v.z), rot = Q(0, Math.sin(hh), 0, Math.cos(hh));
    const s = new J.BodyCreationSettings(shape, at, rot, J.EMotionType_Kinematic, L_MOVING);
    s.mFriction = 0.2;
    s.mRestitution = 0.15;
    const body = this.bi.CreateBody(s);
    J.destroy(s); J.destroy(at);
    for (const t of tmp) J.destroy(t);
    if (!body || !J.getPointer(body)) return null;
    const id = body.GetID();
    this.bi.AddBody(id, J.EActivation_Activate);
    return new J.BodyID(id.GetIndexAndSequenceNumber());
  }

  dropCar(v) {
    const c = this.cars.get(v);
    if (!c) return;
    this.bi.RemoveBody(c.id);
    this.bi.DestroyBody(c.id);
    Jolt.destroy(c.id);
    this.cars.delete(v);
  }

  // Once a game step: cars follow, then the world moves on at 60 Hz.
  // Should the engine ever fail, the game goes on with the point ragdolls
  // (ragdoll.js) rather than stop on the error frame after frame.
  update(dt) {
    if (this.broken) return;
    try {
      this.step(dt);
    } catch (e) {
      this.broken = true;
      this.ready = false;
      for (const u of [...this.users]) { u.rag = null; u.asleep = u.posed = true; }
      this.users.clear();
      console.error('Physique désactivée :', e && e.message ? e.message : e);
    }
  }

  step(dt) {
    if (!this.ready) {
      if (this.wait > 0 && (this.wait -= dt) <= 0) loadJolt().then((J) => { if (J && !this.broken) this.init(J); });
      return;
    }
    if (!this.users.size) {
      if (this.cars.size) for (const v of [...this.cars.keys()]) this.dropCar(v);
      // Nobody falling: the walls built round the last ones go too (they
      // would pile up over the city otherwise).
      if (this.blocks.size) this.resetStatics(this.grid);
      this.acc = 0;
      return;
    }
    for (const u of this.users) this.ensureStatics(u.x, u.z);
    this.acc = Math.min(this.acc + dt, STEP * 4);
    let n = 0;
    while (this.acc >= STEP) { this.acc -= STEP; n++; }
    if (!n) return;
    this.syncCars(STEP * n);
    for (const u of this.users) u.preStep && u.preStep(STEP * n);
    // Fast cars: more collision passes, so nothing passes through a limb.
    let vmax = 0;
    for (const v of this.cars.keys()) vmax = Math.max(vmax, v.speed || 0);
    this.jolt.Step(STEP * n, Math.min(8, Math.max(n, Math.ceil((vmax * STEP * n) / 0.12))));
  }
}
