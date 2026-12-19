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
import { WATER_Y, PARAPET_TOP, isWater } from '../world/riverScene.js';
import { crushed, outlineOf } from '../entities/crushOutline.js';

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
// The rivers. The city's ground is one slab at street level (L_GROUND):
// over the Rhône and the Saône there is nothing under it but the water,
// 6.6 m down. A body that goes over a water cell (a ragdoll's part, a
// knocked bin, a scooter lying) passes to L_WET, which does not meet the
// slab: it falls, the water holds it up (buoyancy, the current) or lets it
// sink. What a wet body meets beside the walls and parapets: the land as
// solid columns down to the river bed, the bridge decks as thin slabs over
// it, and the bed (L_SHORE, built round it on demand, shoreAt). The water
// cells stay walls for the cars the engine drives (L_RIVERWALL): a car's
// plunge is systems/plunge.js's.
export const L_GROUND = 6, L_WET = 7, L_SHORE = 8, L_RIVERWALL = 9;
const NL = 10;
const BED = WATER_Y - 5.2; // (the river's bed under the quais, as plunge.js)
const PARAPET = 7; // (a parapet cell: an obstacle along the water, waist high)
// How a body floats (Jolt's buoyancy: 1 = as dense as water, more floats).
// The parts of a person: the chest (the lungs) holds the body up, face
// down; legs and arms hang.
const RAG_BUOY = [1.15, 1.7, 1.0, 0.9, 0.9, 0.9, 0.9, 0.95, 0.9, 0.95, 0.9];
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

// A crushed car's own shape (entities/crushOutline.js): the boxes of its
// body as its crashes left them, its weight where the whole car's is (the
// same centre of mass, so the wheels, the mass and the inertia stay as
// they were). Kept on the car (v.jShape) until its crush changes again;
// null for a car that is whole (it uses its type's shape).
export function crushedShape(v, dynamic = false) {
  const J = Jolt;
  const s = v.jShape;
  if (s && s.F === v.crushF && s.R === v.crushR && s.S === v.sideCrush && s.T === v.roofCrush) return dynamic ? s.dyn : s.kin;
  releaseCrushed(v);
  const boxes = v.def.bike ? null : outlineOf(v);
  if (!boxes || !boxes.length) return null;
  const cs = new J.StaticCompoundShapeSettings();
  const tmp = [];
  const V = (x, y, z) => { const o = new J.Vec3(x, y, z); tmp.push(o); return o; };
  for (const b of boxes) {
    const q = new J.Quat(Math.sin(b.rx / 2), 0, 0, Math.cos(b.rx / 2));
    tmp.push(q);
    cs.AddShape(V(b.x, b.y, b.z), q, new J.BoxShapeSettings(V(b.hx, b.hy, b.hz), b.r), 0);
  }
  cs.AddRef();
  const kin = cs.Create().Get();
  kin.AddRef();
  // (the weight where the whole car of this type has it: carShape)
  // (by-value returns are the engine's temporaries: read at once)
  const w0 = carShape(v, true).GetCenterOfMass(), wx = w0.GetX(), wy = w0.GetY(), wz = w0.GetZ();
  const c0 = kin.GetCenterOfMass(), cx = c0.GetX(), cy = c0.GetY(), cz = c0.GetZ();
  const os = new J.OffsetCenterOfMassShapeSettings(V(wx - cx, wy - cy, wz - cz), cs);
  const dyn = os.Create().Get();
  dyn.AddRef();
  J.destroy(os);
  cs.Release();
  for (const t of tmp) J.destroy(t);
  v.jShape = { F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush, kin, dyn };
  return dynamic ? dyn : kin;
}

// (the car's own shape given up: the bodies using it keep their own hold)
export function releaseCrushed(v) {
  const s = v.jShape;
  if (!s) return;
  s.kin.Release(); s.dyn.Release();
  v.jShape = null;
}

// The shape a car meets the world with: its type's, or its own once crushed.
export function shapeOf(v, dynamic = false) {
  return (crushed(v) && !v.def.bike && crushedShape(v, dynamic)) || carShape(v, dynamic);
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
    const objectFilter = new J.ObjectLayerPairFilterTable(NL);
    objectFilter.EnableCollision(L_STATIC, L_MOVING);
    objectFilter.EnableCollision(L_STATIC, L_CAR);
    objectFilter.EnableCollision(L_MOVING, L_MOVING);
    objectFilter.EnableCollision(L_MOVING, L_CAR);
    objectFilter.EnableCollision(L_MOVING, L_KIN);
    objectFilter.EnableCollision(L_CAR, L_CAR);
    objectFilter.EnableCollision(L_ROOF, L_WRECK);
    for (const l of [L_MOVING, L_CAR, L_KIN, L_WRECK]) objectFilter.EnableCollision(L_WRECK, l);
    objectFilter.EnableCollision(L_GROUND, L_MOVING);
    objectFilter.EnableCollision(L_GROUND, L_CAR);
    for (const l of [L_STATIC, L_MOVING, L_CAR, L_KIN, L_WET, L_SHORE]) objectFilter.EnableCollision(L_WET, l);
    objectFilter.EnableCollision(L_RIVERWALL, L_CAR);
    const bp = new J.BroadPhaseLayerInterfaceTable(NL, 2);
    bp.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_MOVING, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_CAR, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_KIN, new J.BroadPhaseLayer(1));
    bp.MapObjectToBroadPhaseLayer(L_ROOF, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_WRECK, new J.BroadPhaseLayer(1));
    for (const l of [L_GROUND, L_SHORE, L_RIVERWALL]) bp.MapObjectToBroadPhaseLayer(l, new J.BroadPhaseLayer(0));
    bp.MapObjectToBroadPhaseLayer(L_WET, new J.BroadPhaseLayer(1));
    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = bp;
    settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, objectFilter, NL);
    this.jolt = new J.JoltInterface(settings);
    J.destroy(settings);
    this.system = this.jolt.GetPhysicsSystem();
    this.bi = this.system.GetBodyInterface();
    this.system.SetGravity(new J.Vec3(0, -9.81, 0));
    this.tmpV = new J.Vec3(0, 0, 0);
    this.tmpR = new J.RVec3(0, 0, 0);
    this.tmpQ = new J.Quat(0, 0, 0, 1);
    // The ground: one wide slab under the whole city (not under the rivers:
    // L_GROUND, which what is in the water does not meet).
    this.groundId = this.addStaticBox(0, -0.5, 0, 2000, 0.5, 2000, 0.9, L_GROUND);
    this.shore = new Map(); // "bx,bz" → { ids, t }: the land, decks and bed round what is in a river
    this.wet = new Map(); // owner (ragdoll, piece, scooter) → { t, splash }
    this.dyn = new CarDynamics(this);
    this.ready = true;
  }

  addStaticBox(x, y, z, hx, hy, hz, friction = 0.8, layer = L_STATIC, heading = 0) {
    const J = Jolt;
    const he = new J.Vec3(hx, hy, hz), at = new J.RVec3(x, y, z);
    const shape = new J.BoxShape(he, 0.02);
    const rot = heading ? new J.Quat(0, Math.sin(heading / 2), 0, Math.cos(heading / 2)) : null;
    const s = new J.BodyCreationSettings(shape, at, rot || J.Quat.prototype.sIdentity(), J.EMotionType_Static, layer);
    s.mFriction = friction;
    s.mRestitution = 0.05;
    const body = this.bi.CreateBody(s);
    J.destroy(s); J.destroy(he); J.destroy(at);
    if (rot) J.destroy(rot);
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
        const town = g === this.game.world.grid;
        // (and the trunks: round posts at their girth, systems/treeFall.js)
        const trees = town && this.treeCells && this.treeStatics ? this.treeCells : null;
        let open = new Map(); // "x0,x1,type" → { z0 } rectangles still growing
        const emit = (k, rect, z1) => {
          const [x0, x1, t] = k.split(',').map(Number);
          // (trunks, bollards: chest high; a quai's parapet as it stands;
          // the water: a wall for the driven cars only)
          const hgt = t === T.OBST ? 1.4 : t === PARAPET ? PARAPET_TOP : 24;
          const id = this.addStaticBox(g.minX + (x0 + x1) / 2, hgt / 2, g.minZ + (rect.z0 + z1) / 2, (x1 - x0) / 2, hgt / 2, (z1 - rect.z0) / 2, 0.6, t === T.WATER ? L_RIVERWALL : L_STATIC);
          if (id) ids.push(id);
        };
        for (let iz = bz * BLOCK; iz <= bz * BLOCK + BLOCK; iz++) {
          const row = new Map();
          if (iz < bz * BLOCK + BLOCK) {
            let run = -1, runT = -1;
            for (let ix = bx * BLOCK; ix <= bx * BLOCK + BLOCK; ix++) {
              const t = ix < bx * BLOCK + BLOCK ? g.typeI(ix, iz) : -1;
              let wall = Grid.blocks(t) && !(skip && t === T.OBST && skip.has(iz * g.w + ix)) && !(trees && t === T.OBST && trees.has(iz * g.w + ix)) ? t : -1;
              if (wall === T.OBST && town && (g.typeI(ix + 1, iz) === T.WATER || g.typeI(ix - 1, iz) === T.WATER || g.typeI(ix, iz + 1) === T.WATER || g.typeI(ix, iz - 1) === T.WATER)) wall = PARAPET;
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
        if (trees) this.treeStatics(g.minX + bx * BLOCK, g.minZ + bz * BLOCK, BLOCK, ids);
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
    this.dropShore(false);
    for (const [key, b] of this.blocks) {
      if (this.clock - b.t < 4) continue;
      for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
      this.blocks.delete(key);
    }
  }

  resetStatics(g) {
    for (const b of this.blocks.values()) for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
    this.blocks.clear();
    this.dropShore(true);
    this.grid = g;
  }

  // What a body in a river meets below the street (L_SHORE), per 8 m block
  // within r of (x, z): the land as columns from the bed up to the street,
  // a bridge's deck (land on the grid, water under it) as a slab, the bed
  // under the water cells. Runs of cells merged into rectangles, as above.
  shoreAt(x, z, r = 3) {
    const g = this.grid;
    const b0x = Math.floor((x - r - g.minX) / BLOCK), b1x = Math.floor((x + r - g.minX) / BLOCK);
    const b0z = Math.floor((z - r - g.minZ) / BLOCK), b1z = Math.floor((z + r - g.minZ) / BLOCK);
    for (let bz = b0z; bz <= b1z; bz++) {
      for (let bx = b0x; bx <= b1x; bx++) {
        const key = bx + ',' + bz;
        const had = this.shore.get(key);
        if (had) { had.t = this.clock; continue; }
        const ids = [];
        const emit = (k, z0, z1) => {
          const [x0, x1, t] = k.split(',').map(Number);
          // 0: land, 1: a deck over the water, 2: the bed
          const top = t === 2 ? BED : 0, bot = t === 0 ? BED - 1 : t === 1 ? -1.2 : BED - 1;
          const id = this.addStaticBox(g.minX + (x0 + x1) / 2, (top + bot) / 2, g.minZ + (z0 + z1) / 2, (x1 - x0) / 2, (top - bot) / 2, (z1 - z0) / 2, 0.6, L_SHORE);
          if (id) ids.push(id);
        };
        let open = new Map();
        for (let iz = bz * BLOCK; iz <= bz * BLOCK + BLOCK; iz++) {
          const row = new Map();
          if (iz < bz * BLOCK + BLOCK) {
            let run = -1, runT = -1;
            for (let ix = bx * BLOCK; ix <= bx * BLOCK + BLOCK; ix++) {
              let t = -1;
              if (ix < bx * BLOCK + BLOCK) {
                const c = g.typeI(ix, iz);
                t = c === T.WATER ? 2 : isWater(g.minX + ix + 0.5, g.minZ + iz + 0.5) ? 1 : 0;
              }
              if (t !== runT) {
                if (runT >= 0) { const k = run + ',' + ix + ',' + runT; row.set(k, open.get(k) || { z0: iz }); }
                run = ix; runT = t;
              }
            }
          }
          for (const [k, rect] of open) if (!row.has(k)) emit(k, rect.z0, iz);
          open = row;
        }
        this.shore.set(key, { ids, t: this.clock });
      }
    }
  }

  // What else stands in the rivers (riverScene.js layout): the bridges'
  // piers from the bed to the deck, the moored péniches (hull, deck house)
  // and the pontoons; built once, the first time something is in the water.
  riverHulls() {
    if (this.hulls) return;
    this.hulls = [];
    const L = this.game.river && this.game.river.layout;
    if (!L) return;
    const box = (o, y0, y1, hw, hl) => {
      const id = this.addStaticBox(o.x, (y0 + y1) / 2, o.z, hw, (y1 - y0) / 2, hl, 0.6, L_SHORE, o.heading);
      if (id) this.hulls.push(id);
    };
    for (const p of L.piers) box(p, BED - 1, -1.0, p.halfW, p.halfL);
    for (const o of L.obstacles) {
      const top = WATER_Y + 1.05;
      box(o, top - 2.4, top, o.halfW, o.halfL);
      if (o.kind === 'peniche') box(o, top, top + 2.2, Math.max(0.5, o.halfW - 0.75), o.halfL * 0.62);
    }
    for (const d of L.docks) box(d, WATER_Y + 0.2, WATER_Y + 0.57, d.halfW, d.halfL);
  }

  dropShore(all) {
    for (const [key, b] of this.shore) {
      if (!all && this.clock - b.t < 4) continue;
      for (const id of b.ids) { this.bi.RemoveBody(id); this.bi.DestroyBody(id); Jolt.destroy(id); }
      this.shore.delete(key);
    }
  }

  // Before each step: the bodies that went over a river pass to the water
  // (L_WET) and back, the water holds them up or lets them sink, drags them
  // and carries them down with the current; the first touch splashes.
  // The ragdolls (their parts one by one: half over the edge, the half over
  // the water falls and pulls the rest), the knocked pieces of furniture
  // (debris.js: rec.buoy) and the scooters lying (carDynamics props).
  water(dt) {
    const g = this.game;
    if (g.interior || this.grid !== g.world.grid) { if (this.wet.size) this.wet.clear(); return; }
    for (const u of this.users) {
      if (!u.rag || !u.ids) continue;
      for (let i = 0; i < u.ids.length; i++) this.wetBody(u.ids[i], u, RAG_BUOY[i] ?? 1, dt, 70 / 11);
    }
    if (this.loose) for (const r of this.loose) this.wetBody(r.id, r, r.buoy ?? 0.5, dt, r.m);
    for (const [v, r] of this.dyn.props) {
      if (this.wetBody(r.id, r, 0.55, dt, r.mass) && r.cur.y < WATER_Y - 1) {
        // (gone to the bottom: the scooter is the river's)
        if ((r.sunk = (r.sunk || 0) + dt) > 4 && !v.removed) g.removeVehicle(v);
      }
    }
    for (const [o, w] of this.wet) if (this.clock - w.t > 2) this.wet.delete(o);
  }

  // One body: true while it is in a river.
  wetBody(id, owner, buoy, dt, m) {
    const Jl = Jolt, bi = this.bi, grid = this.grid;
    const p = bi.GetPosition(id);
    const x = p.GetX(), y = p.GetY(), z = p.GetZ();
    const lay = bi.GetObjectLayer(id);
    if (lay === L_MOVING) {
      if (grid.type(x, z) !== T.WATER) return false;
      bi.SetObjectLayer(id, L_WET);
      bi.ActivateBody(id);
      this.riverHulls();
    } else if (lay === L_WET) {
      // (back over the street, above it: dry again)
      if (y > -0.1 && grid.type(x, z) !== T.WATER) { bi.SetObjectLayer(id, L_MOVING); return false; }
    } else return false;
    this.shoreAt(x, z, 2);
    let w = this.wet.get(owner);
    if (!w) { w = { t: this.clock, splash: false }; this.wet.set(owner, w); }
    w.t = this.clock;
    const river = this.game.river;
    const surf = WATER_Y + (river ? river.wave(x, z) : 0);
    if (y > surf + 1.6) return true;
    const lv = bi.GetLinearVelocity(id), vy = lv.GetY();
    // The first touch of the water: a splash as hard as the fall.
    if (!w.splash && y < surf + 0.3) {
      w.splash = true;
      const k = Math.min(2.5, Math.max(0.4, -vy / 4) * Math.min(1.5, Math.sqrt(m / 40)));
      if (river) river.splash(x, z, k);
      owner.splashed = this.clock;
    }
    // (the current, once per body a step: the same for all its parts)
    // (and the wind's drift of what floats: some 3 % of the wind over the
    // water for flotsam riding high, a body awash a little over 1 %)
    if (w.ft !== this.clock) {
      w.ft = this.clock; w.fl = river ? river.flowAt(x, z) : { x: 0, z: 0 };
      const W = this.game.waves;
      if (W && W.on) {
        const wo = W.windOver(x, z, this.windO || (this.windO = { x: 0, z: 0, u: 0 })), k = owner.rag ? 0.012 : 0.03;
        w.fl = { x: w.fl.x + wo.x * k, z: w.fl.z + wo.z * k };
      }
    }
    const fl = w.fl;
    const sp = this.tmpR2 || (this.tmpR2 = new Jl.RVec3(0, 0, 0));
    sp.Set(x, surf, z);
    const up = this.upV || (this.upV = new Jl.Vec3(0, 1, 0));
    const fv = this.flowV || (this.flowV = new Jl.Vec3(0, 0, 0));
    fv.Set(fl.x, 0, fl.z);
    const gv = this.gravV || (this.gravV = new Jl.Vec3(0, -9.81, 0));
    bi.ApplyBuoyancyImpulse(id, sp, up, buoy, 0.6, 0.08, fv, gv, dt);
    return true;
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
        c = { id, ttl: 0, shape: shapeOf(v), F: v.crushF, R: v.crushR, S: v.sideCrush, T: v.roofCrush };
        this.cars.set(v, c);
      } else {
        // (crushed since: its own shape, Jolt keeping its hold on the old)
        if (v.crushF !== c.F || v.crushR !== c.R || v.sideCrush !== c.S || v.roofCrush !== c.T) {
          c.F = v.crushF; c.R = v.crushR; c.S = v.sideCrush; c.T = v.roofCrush;
          const sh = shapeOf(v);
          if (sh !== c.shape) { this.bi.SetShape(c.id, sh, false, Jolt.EActivation_Activate); c.shape = sh; }
        }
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
    const shape = shapeOf(v);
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
      if (this.blocks.size || this.shore.size) this.resetStatics(this.grid);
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
    this.water(STEP * n);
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
