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
import { CarDynamics } from './carDynamics.js';
import { reliefPull } from '../world/relief.js';

// Layers: the city; bodies (ragdolls, knocked props); cars in the vehicle
// simulation; cars the arcade model moves (kinematic). The last two never
// meet in the engine: collideVehicles settles them, so a simulated car is
// not stopped dead by a scooter it cannot push.
export const L_STATIC = 0, L_MOVING = 1, L_CAR = 2, L_KIN = 3;
// And a helicopter's wreck (heliCrash.js), which may come down on a roof:
// it meets the buildings at their real heights (L_ROOF: columns raised from
// world.roofTops round it, and a ground of their own) and not the walls of
// the grid, which stand 24 m high for whatever runs in the street.
export const L_ROOF = 4, L_WRECK = 5;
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

// One collision shape per vehicle type, built once and kept (a reference
// is held so bodies coming and going never free it).
const SHAPES = new Map();
export function carShape(v, dynamic = false) {
  const J = Jolt, d = v.def;
  let sh = SHAPES.get(v.type);
  if (sh) return dynamic ? sh.dyn : sh.kin;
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
    cs.AddShape(V(0, (0.3 + H) / 2, 0), q0, new J.BoxShapeSettings(V(hw, (H - 0.3) / 2, hl), 0.08), 0);
  } else {
    const waist = H * 0.55, lo = 0.28;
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
  cs.AddRef();
  const kin = cs.Create().Get();
  kin.AddRef();
  // Driven by Jolt, the weight sits low (engine, floor pan, axles): the
  // same shape with its centre of mass moved down and a little forward.
  const com = kin.GetCenterOfMass();
  const comY = d.bus ? 1.0 : d.van ? 0.85 : 0.5;
  const os = new J.OffsetCenterOfMassShapeSettings(V(-com.GetX(), comY - com.GetY(), 0.06 * hl - com.GetZ()), cs);
  const dyn = os.Create().Get();
  dyn.AddRef();
  J.destroy(os);
  cs.Release();
  for (const t of tmp) J.destroy(t);
  SHAPES.set(v.type, { kin, dyn });
  return dynamic ? dyn : kin;
}

export class BodyWorld {
  constructor(game) {
    this.game = game;
    this.ready = false;
    this.users = new Set(); // active ragdolls (things that need stepping)
    this.blocks = new Map(); // "bx,bz" → { ids: [body ids], t: last used }
    this.clock = 0;
    this.lastN = 1;
    this.dyn = null; // cars driven by the engine (carDynamics.js)
    this.manageT = 0;
    this.cars = new Map(); // vehicle → { body, seen }
    this.acc = 0;
    this.grid = null;
    this.wait = 2; // seconds of play before fetching the engine
  }

  init(J) {
    const settings = new J.JoltSettings();
    settings.mMaxBodies = 8192;
    settings.mMaxBodyPairs = 16384;
    settings.mMaxContactConstraints = 8192;
    const objectFilter = new J.ObjectLayerPairFilterTable(6);
    objectFilter.EnableCollision(L_STATIC, L_MOVING);
    objectFilter.EnableCollision(L_STATIC, L_CAR);
    objectFilter.EnableCollision(L_MOVING, L_MOVING);
    objectFilter.EnableCollision(L_MOVING, L_CAR);
    objectFilter.EnableCollision(L_MOVING, L_KIN);
    objectFilter.EnableCollision(L_CAR, L_CAR);
    objectFilter.EnableCollision(L_ROOF, L_WRECK);
    for (const l of [L_MOVING, L_CAR, L_KIN, L_WRECK]) objectFilter.EnableCollision(L_WRECK, l);
    const bp = new J.BroadPhaseLayerInterfaceTable(6, 2);
    bp.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_MOVING, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_CAR, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_KIN, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_ROOF, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_WRECK, new J.BroadPhaseLayer(1));
    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = bp;
    settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, objectFilter, 6);
    this.jolt = new J.JoltInterface(settings);
    J.destroy(settings);
    this.system = this.jolt.GetPhysicsSystem();
    this.bi = this.system.GetBodyInterface();
    this.system.SetGravity(new J.Vec3(0, -9.81, 0));
    this.tmpV = new J.Vec3(0, 0, 0);
    this.tmpR = new J.RVec3(0, 0, 0);
    this.tmpQ = new J.Quat(0, 0, 0, 1);
    // The ground: one wide slab under the whole city.
    this.groundId = this.addStaticBox(0, -0.5, 0, 2000, 0.5, 2000, 0.9);
    this.dyn = new CarDynamics(this);
    this.ready = true;
  }

  addStaticBox(x, y, z, hx, hy, hz, friction = 0.8, layer = L_STATIC) {
    const J = Jolt;
    const he = new J.Vec3(hx, hy, hz), at = new J.RVec3(x, y, z);
    const shape = new J.BoxShape(he, 0.02);
    const s = new J.BodyCreationSettings(shape, at, J.Quat.prototype.sIdentity(), J.EMotionType_Static, layer);
    s.mFriction = friction;
    s.mRestitution = 0.05;
    const body = this.bi.CreateBody(s);
    J.destroy(s); J.destroy(he); J.destroy(at);
    if (!body || !J.getPointer(body)) return null; // (the engine is full: no wall here)
    const id = body.GetID();
    this.bi.AddBody(id, J.EActivation_DontActivate);
    return new J.BodyID(id.GetIndexAndSequenceNumber());
  }

  // Walls and obstacles of the grid within r of (x, z), built once per
  // block: runs of cells along x, merged with the same run in the rows
  // below into rectangles (fewer bodies). Blocks nobody has come near for a
  // few seconds are taken down again (evictStatics).
  ensureStatics(x, z, r = 6) {
    if (!this.ready) return;
    const g = this.game.grid;
    if (g !== this.grid) this.resetStatics(g);
    const b0x = Math.floor((x - r - g.minX) / BLOCK), b1x = Math.floor((x + r - g.minX) / BLOCK);
    const b0z = Math.floor((z - r - g.minZ) / BLOCK), b1z = Math.floor((z + r - g.minZ) / BLOCK);
    for (let bz = b0z; bz <= b1z; bz++) {
      for (let bx = b0x; bx <= b1x; bx++) {
        const key = bx + ',' + bz;
        const had = this.blocks.get(key);
        if (had) { had.t = this.clock; continue; }
        const ids = [];
        // (cells held only by knockable street furniture are left out: each
        // item there gets a shape of its own size, systems/debris.js)
        const skip = this.looseCells && g === this.game.world.grid ? this.looseCells : null;
        let open = new Map(); // "x0,x1,type" → { z0 } rectangles still growing
        const emit = (k, rect, z1) => {
          const [x0, x1, t] = k.split(',').map(Number);
          const hgt = t === T.OBST ? 1.4 : 24; // trunks, parapets, bollards: chest high
          const id = this.addStaticBox(g.minX + (x0 + x1) / 2, hgt / 2, g.minZ + (rect.z0 + z1) / 2, (x1 - x0) / 2, hgt / 2, (z1 - rect.z0) / 2, 0.6);
          if (id) ids.push(id);
        };
        for (let iz = bz * BLOCK; iz <= bz * BLOCK + BLOCK; iz++) {
          const row = new Map();
          if (iz < bz * BLOCK + BLOCK) {
            let run = -1, runT = -1;
            for (let ix = bx * BLOCK; ix <= bx * BLOCK + BLOCK; ix++) {
              const t = ix < bx * BLOCK + BLOCK ? g.typeI(ix, iz) : -1;
              const wall = Grid.blocks(t) && !(skip && t === T.OBST && skip.has(iz * g.w + ix)) ? t : -1;
              if (wall !== runT) {
                if (runT >= 0) {
                  const k = run + ',' + ix + ',' + runT;
                  row.set(k, open.get(k) || { z0: iz });
                }
                run = ix; runT = wall;
              }
            }
          }
          for (const [k, rect] of open) if (!row.has(k)) emit(k, rect, iz);
          open = row;
        }
        if (skip && this.itemStatics) this.itemStatics(g.minX + bx * BLOCK, g.minZ + bz * BLOCK, BLOCK, ids);
        // (the kerb stones along the surveyed lines, systems/kerbBumps.js)
        if (this.kerbStatics && g === this.game.world.grid) this.kerbStatics(g.minX + bx * BLOCK, g.minZ + bz * BLOCK, BLOCK, ids);
        this.blocks.set(key, { ids, t: this.clock });
      }
    }
  }

  // The grid changed at (x, z) (an obstacle knocked away): the block is
  // built again from the grid the next time someone comes near.
  dropStaticsAt(x, z) {
    const g = this.game.grid;
    if (!this.ready || g !== this.grid) return;
    const key = Math.floor((x - g.minX) / BLOCK) + ',' + Math.floor((z - g.minZ) / BLOCK);
    const b = this.blocks.get(key);
    if (!b) return;
    for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
    this.blocks.delete(key);
  }

  evictStatics() {
    for (const [key, b] of this.blocks) {
      if (this.clock - b.t < 4) continue;
      for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
      this.blocks.delete(key);
    }
  }

  resetStatics(g) {
    for (const b of this.blocks.values()) for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
    this.blocks.clear();
    this.grid = g;
  }

  // Cars near the bodies, as kinematic shapes that follow the game's cars.
  syncCars(dt) {
    const J = Jolt, g = this.game;
    const near = [];
    for (const u of this.users) near.push(u.x, u.z);
    for (const p of this.watch || []) near.push(p.x, p.z);
    if (this.loose) for (const p of this.loose) near.push(p.x, p.z);
    if (this.wrecks) for (const p of this.wrecks) near.push(p.x, p.z);
    // (and the trams' modules: systems/tram.js, after the cars)
    const tm = g.tram && g.tram.mods.length ? g.tram.mods : null, nv = g.vehicles.length, nAll = nv + (tm ? tm.length : 0);
    for (let k = 0; k < nAll; k++) {
      const v = k < nv ? g.vehicles[k] : tm[k - nv];
      if (v.isBoat || v.removed || v.dyn || v.towBy || v.plunge) continue;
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
    for (const v of this.cars.keys()) if (v.removed || v.dyn || (!v.def.tram && !g.vehicles.includes(v))) this.dropCar(v);
  }

  // A car: the body up to the waistline, the cabin above, rounded off by
  // a sloping bonnet so that what it hits goes up and over. The same shape
  // serves the cars that follow the game (kinematic, here) and the ones
  // Jolt drives itself (carDynamics.js).
  carBody(v) {
    const J = Jolt;
    const shape = carShape(v);
    const hh = v.heading / 2;
    const at = new J.RVec3(v.x, v.y || 0, v.z), rot = new J.Quat(0, Math.sin(hh), 0, Math.cos(hh));
    const s = new J.BodyCreationSettings(shape, at, rot, J.EMotionType_Kinematic, L_KIN);
    s.mFriction = 0.2;
    s.mRestitution = 0.15;
    const body = this.bi.CreateBody(s);
    J.destroy(s); J.destroy(at); J.destroy(rot);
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
      if (this.dyn) for (const v of [...this.dyn.cars.keys(), ...this.dyn.props.keys()]) { v.dyn = null; v.q = null; v.y = 0; v.chassis.position.set(0, 0, 0); v.sync(); }
      this.users.clear();
      if (this.loose) this.loose.clear();
      if (this.wrecks) this.wrecks.clear();
      console.error('Physique désactivée :', e && e.message ? e.message : e);
    }
  }

  // The slopes (relief.js). The engine's ground is one level slab; the city
  // is drawn bent over the relief. What a slope does to whatever moves on
  // it, gravity pulling it downhill, is given here: every moving dynamic
  // body over the relief (cars on their wheels, wrecks, scooters lying,
  // knocked furniture, ragdolls) gains the speed a frictionless slope would
  // give it, and its tyres, brakes and contacts hold it as they would: a
  // car left in neutral rolls back down, a braked one stays, a bin on its
  // side rolls away, a box on a street's gradient keeps still.
  slopes(dt) {
    if (this.game.interior) return;
    const Jl = Jolt, bi = this.bi, ids = this.activeIds || (this.activeIds = new Jl.BodyIDVector());
    const a = this.pull || (this.pull = [0, 0]);
    ids.clear();
    this.system.GetActiveBodies(Jl.EBodyType_RigidBody, ids);
    for (let i = 0, n = ids.size(); i < n; i++) {
      const id = ids.at(i);
      if (bi.GetMotionType(id) !== Jl.EMotionType_Dynamic) continue;
      const p = bi.GetPosition(id);
      if (!reliefPull(p.GetX(), p.GetZ(), a)) continue;
      this.tmpV.Set(a[0] * dt, 0, a[1] * dt);
      bi.AddLinearVelocity(id, this.tmpV);
    }
  }

  step(dt) {
    if (!this.ready) {
      if (this.wait > 0 && (this.wait -= dt) <= 0) loadJolt().then((J) => { if (J && !this.broken) this.init(J); });
      return;
    }
    this.clock += dt;
    const dyn = this.dyn, pv = this.game.player.vehicle;
    if ((this.manageT -= dt) <= 0 || (pv && !pv.isBoat && (pv.def.bike ? pv.dyn : !pv.dyn))) { this.manageT = 0.25; dyn.manage(); }
    if (!this.users.size && !dyn.cars.size && !dyn.props.size && !(this.loose && this.loose.size) && !(this.wrecks && this.wrecks.size)) {
      if (this.cars.size) for (const v of [...this.cars.keys()]) this.dropCar(v);
      // Nobody falling: the walls built round the last ones go too (they
      // would pile up over the city otherwise).
      if (this.blocks.size) this.resetStatics(this.grid);
      this.acc = 0;
      return;
    }
    for (const u of this.users) this.ensureStatics(u.x, u.z);
    if (this.loose) for (const u of this.loose) this.ensureStatics(u.x, u.z, 3 + u.r);
    for (const v of dyn.cars.keys()) this.ensureStatics(v.x, v.z, 4 + Math.min(25, v.speed * 0.4));
    if ((this.evictT = (this.evictT || 0) - dt) <= 0) { this.evictT = 1; this.evictStatics(); }
    this.acc = Math.min(this.acc + dt, STEP * 4);
    let n = 0;
    while (this.acc >= STEP) { this.acc -= STEP; n++; }
    if (!n) { dyn.apply(this.acc / STEP, this.lastN); return; }
    this.syncCars(STEP * n);
    for (const u of this.users) u.preStep && u.preStep(STEP * n);
    dyn.weather();
    dyn.pre(n);
    this.slopes(STEP * n);
    // Fast cars: more collision passes, so nothing passes through a limb.
    let vmax = 0;
    for (const v of this.cars.keys()) vmax = Math.max(vmax, v.speed || 0);
    if (this.users.size) for (const v of dyn.cars.keys()) vmax = Math.max(vmax, v.speed || 0);
    // (cars on wheels want two passes a step: the clutch, wheels and tyres
    // form a stiff system that judders at one)
    this.jolt.Step(STEP * n, Math.min(8, Math.max(dyn.cars.size ? 2 * n : n, Math.ceil((vmax * STEP * n) / 0.12))));
    dyn.post(n);
    this.lastN = n;
    dyn.apply(this.acc / STEP, n);
  }
}
